'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Card, CardContent } from '@/components/ui/card';
import { SupportFilters } from '@/components/support/SupportFilters';
import { SupportRequest, SupportRequestList } from '@/components/support/SupportRequestList';
import { SupportStatus } from '@/components/support/SupportStatusBadge';
import { SupportRequestDetailSheet } from '@/components/support/SupportRequestDetailSheet';
import { api, asList } from '@/lib/api-client';
import { useToast } from '@/hooks/use-toast';
import { useSalon, useScopedSalonId } from '@/lib/salon-context';
import type { AdminSalon } from '@/lib/salon-context';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';

const STATUS_ORDER: SupportStatus[] = ['pending', 'in_progress', 'resolved', 'closed'];

function salonNameForRequest(
  request: SupportRequest,
  salons: AdminSalon[]
): string | null {
  if (request.salon_name?.trim()) return request.salon_name.trim();
  const match = salons.find((salon) => salon.id === request.salon_id);
  if (!match) return null;
  return match.city ? `${match.name} · ${match.city}` : match.name;
}

function withSalonLabels(rows: SupportRequest[], salons: AdminSalon[]): SupportRequest[] {
  return rows.map((row) => ({
    ...row,
    salon_name: salonNameForRequest(row, salons),
  }));
}

async function attachSalonFromAppointments(rows: SupportRequest[]): Promise<SupportRequest[]> {
  const missingUserIds = [
    ...new Set(
      rows
        .filter((row) => !row.salon_id && row.user_id)
        .map((row) => row.user_id)
        .filter(Boolean)
    ),
  ];
  if (missingUserIds.length === 0) return rows;

  const latestByUser = new Map<string, string>();
  await Promise.all(
    missingUserIds.map(async (userId) => {
      try {
        const page = asList<any>(
          await api.appointments({ page: 1, pageSize: 1, userId: userId! })
        );
        const salonId = page[0]?.salon_id as string | undefined;
        if (userId && salonId) latestByUser.set(userId, salonId);
      } catch {
        /* ignore */
      }
    })
  );

  return rows.map((row) =>
    row.salon_id || !row.user_id
      ? row
      : { ...row, salon_id: latestByUser.get(row.user_id) || row.salon_id }
  );
}

export default function SupportPage() {
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const { salonId, salonReady, viewingAll, selectedSalon, salons } = useSalon();
  const scopedSalonId = useScopedSalonId();
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [loading, setLoading] = useState(true);
  useSignalPageReady(salonReady && !loading);
  const [statusFilter, setStatusFilter] = useState<SupportStatus | 'all'>('all');
  const [selectedRequest, setSelectedRequest] = useState<SupportRequest | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const supportLinkOpenedRef = useRef<string | null>(null);
  const supportLinkInflightRef = useRef<string | null>(null);

  useEffect(() => {
    if (!salonReady) return;
    fetchRequests();
  }, [salonReady, salonId, viewingAll]);

  async function fetchRequests() {
    try {
      if (requests.length === 0) setLoading(true);
      let rows = asList<SupportRequest>(
        await api.support(scopedSalonId, {
          page: 1,
          pageSize: 100,
          status: statusFilter === 'all' ? undefined : statusFilter,
        }),
      );
      const supportPayload = await api.support(scopedSalonId, { page: 1, pageSize: 100 });
      const supportTotal = Number((supportPayload as { total?: number })?.total || rows.length);
      for (let page = 2; rows.length < supportTotal && page <= 40; page += 1) {
        const next = asList<SupportRequest>(await api.support(scopedSalonId, { page, pageSize: 100 }));
        if (!next.length) break;
        rows = rows.concat(next);
        if (next.length < 100) break;
      }
      if (!viewingAll && salonId) {
        rows = rows.filter((row) => !row.salon_id || row.salon_id === salonId);
      }
      setRequests(withSalonLabels(rows, salons));
      setLoading(false);

      rows = await attachSalonFromAppointments(rows);
      if (!viewingAll && salonId) {
        rows = rows.filter((row) => !row.salon_id || row.salon_id === salonId);
      }
      setRequests(withSalonLabels(rows, salons));
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err.message || 'Failed to load support requests.',
        variant: 'destructive',
      });
      setLoading(false);
    }
  }

  const filteredRequests = useMemo(() => {
    return requests
      .filter((req): req is SupportRequest => Boolean(req))
      .filter((req) => {
        if (statusFilter !== 'all' && req.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const aIndex = STATUS_ORDER.indexOf(a.status);
        const bIndex = STATUS_ORDER.indexOf(b.status);
        return aIndex - bIndex || (b.created_at || '').localeCompare(a.created_at || '');
      });
  }, [requests, statusFilter]);

  // Open the exact support request from a notification, even when it is outside the loaded pages.
  useEffect(() => {
    const deepLinkId = searchParams?.get('support_id')?.trim() || '';
    if (!deepLinkId) {
      supportLinkOpenedRef.current = null;
      return;
    }
    if (!salonReady || loading) return;
    if (supportLinkOpenedRef.current === deepLinkId || supportLinkInflightRef.current === deepLinkId) return;

    const openRequest = (request: SupportRequest) => {
      setStatusFilter('all');
      setRequests((prev) => (prev.some((row) => row.id === request.id) ? prev : [request, ...prev]));
      setSelectedRequest(request);
      setDetailOpen(true);
      supportLinkOpenedRef.current = deepLinkId;
    };

    const match = requests.find((req) => req.id === deepLinkId);
    if (match) {
      openRequest(match);
      return;
    }

    let cancelled = false;
    supportLinkInflightRef.current = deepLinkId;
    void api
      .support(scopedSalonId, { id: deepLinkId, page: 1, pageSize: 1 })
      .then((payload) => {
        if (cancelled) return;
        const found = asList<SupportRequest>(payload).find((row) => row.id === deepLinkId);
        if (!found) {
          toast({
            title: 'Support request not found',
            description: 'This notification does not point to a support request you can open.',
            variant: 'destructive',
          });
          return;
        }
        openRequest(withSalonLabels([found], salons)[0]);
      })
      .catch((err: { message?: string }) => {
        if (cancelled) return;
        toast({
          title: 'Support request not found',
          description: err.message || 'This notification does not point to a support request you can open.',
          variant: 'destructive',
        });
      })
      .finally(() => {
        if (supportLinkInflightRef.current === deepLinkId) supportLinkInflightRef.current = null;
      });

    return () => {
      cancelled = true;
    };
  }, [searchParams, requests, loading, salonReady, scopedSalonId, salons, toast]);

  useEffect(() => {
    if (!detailOpen || !selectedRequest?.id) return;
    const timer = window.setTimeout(() => {
      document
        .querySelector(`[data-support-id="${selectedRequest.id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [detailOpen, selectedRequest?.id, filteredRequests]);

  async function handleStatusChange(id: string, status: SupportStatus, comment?: string) {
    try {
      setUpdatingStatusId(id);
      
      const currentRequest = requests.find((req) => req.id === id);
      if (currentRequest && (currentRequest.status === 'resolved' || currentRequest.status === 'closed')) {
        toast({
          title: 'Status Locked',
          description: 'Cannot change status of resolved or closed requests.',
          variant: 'destructive',
        });
        return;
      }

      const updateData: any = { status };
      if (comment !== undefined) {
        updateData.admin_comment = comment || null;
      }

      const data = await api.updateSupport(id, {
        status,
        adminComment: comment,
      });

      // Demo updates return only patched fields — always merge onto the existing row
      const nextRow: SupportRequest = withSalonLabels(
        [
          {
            ...(currentRequest as SupportRequest),
            ...(data && typeof data === 'object' ? (data as SupportRequest) : {}),
            ...updateData,
            id,
            created_at:
              (data as SupportRequest | null)?.created_at ||
              currentRequest?.created_at ||
              new Date().toISOString(),
          },
        ],
        salons
      )[0];

      setRequests((prev) =>
        prev
          .filter(Boolean)
          .map((req) => (req.id === id ? nextRow : req))
      );
      if (selectedRequest && selectedRequest.id === id) {
        setSelectedRequest(nextRow);
      }
      
      const commentText = comment ? ' with comment' : '';
      toast({ 
        title: 'Status updated', 
        description: `Marked as ${status.replace('_', ' ')}${commentText}` 
      });

      // Notify any listeners (e.g. sidebar badges) to refresh support counts immediately
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('support-count-refresh'));
      }
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err.message || 'Unable to update status.',
        variant: 'destructive',
      });
    } finally {
      setUpdatingStatusId(null);
    }
  }

  const openDetail = (request: SupportRequest) => {
    setSelectedRequest(request);
    setDetailOpen(true);
  };

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
            Support Inbox
          </h1>
          <p className="text-sm text-slate-500">
            Track customer issues submitted from the client app and update their status.
            {viewingAll
              ? ' Showing tickets from all branches.'
              : selectedSalon
                ? ` Showing tickets for ${selectedSalon.name}.`
                : ''}
          </p>
        </div>

        <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Filters</h2>
                <p className="text-xs text-slate-500 mt-0.5">Narrow tickets by status</p>
              </div>
              <SupportFilters status={statusFilter} onStatusChange={setStatusFilter} />
            </div>
          </div>
        </Card>

        <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                  Support Requests
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {filteredRequests.length} ticket{filteredRequests.length === 1 ? '' : 's'}
                </p>
              </div>
            </div>
          </div>
          <CardContent className="px-4 sm:px-5 py-4 sm:py-5">
            <SupportRequestList
              requests={filteredRequests}
              onSelect={openDetail}
              loading={loading}
              selectedId={detailOpen ? selectedRequest?.id || null : null}
              emptyMessage={
                viewingAll
                  ? 'No support requests yet. Once clients submit the form, they will appear here for follow-up.'
                  : `No support requests for ${selectedSalon?.name || 'this branch'}.`
              }
            />
          </CardContent>
        </Card>
      </div>

      <SupportRequestDetailSheet
        open={detailOpen}
        onOpenChange={setDetailOpen}
        request={selectedRequest}
        onStatusChange={handleStatusChange}
      />
    </DashboardLayout>
  );
}

