'use client';

import Link from 'next/link';
import { format } from 'date-fns';
import { ArrowRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useCurrency } from '@/lib/currency-context';
import { cn } from '@/lib/utils';

type UpcomingAppointment = {
  id: string;
  appointment_date: string;
  appointment_time?: string | null;
  total_amount?: number | null;
  status?: string | null;
  professional_name?: string | null;
  customer_name?: string | null;
  notes?: string | null;
  services?: unknown;
  profiles?: {
    first_name: string | null;
    last_name: string | null;
  } | null;
  professional_data?: unknown;
  walkin_contact?: unknown;
};

type TopProfessional = {
  id: string;
  name: string;
  completed: number;
  rating: number;
};

interface DashboardBottomPanelsProps {
  appointments: UpcomingAppointment[];
  professionals: TopProfessional[];
  loading?: boolean;
  totalRevenue: number;
  cancellationLoss: number;
  cashCancellationLoss: number;
  completedJobsCount: number;
}

function parseJson(value: unknown) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function getServicesArray(services: unknown) {
  if (!services) return [];
  const parsed = parseJson(services);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items;
    if (Array.isArray(obj.data)) return obj.data;
    if (Array.isArray(obj.services)) return obj.services;
  }
  return [];
}

function getWalkinContact(appt: UpcomingAppointment) {
  if (appt.walkin_contact && typeof appt.walkin_contact === 'object') {
    return appt.walkin_contact as Record<string, string | null | undefined>;
  }
  const notes = appt.notes;
  if (!notes || typeof notes !== 'string') return null;
  const match = notes.match(/WALKIN_CONTACT:(\{.*\})/);
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1]) as Record<string, string | null | undefined>;
  } catch {
    return null;
  }
}

function getCustomerName(appt: UpcomingAppointment) {
  if (appt.customer_name?.trim()) return appt.customer_name.trim();
  if (appt.profiles) {
    const name = `${appt.profiles.first_name || ''} ${appt.profiles.last_name || ''}`.trim();
    if (name) return name;
  }
  const walkin = getWalkinContact(appt);
  if (walkin) {
    const name = `${walkin.first_name || ''} ${walkin.last_name || ''}`.trim();
    if (name) return name;
    if (walkin.email) return String(walkin.email);
    if (walkin.phone) return String(walkin.phone);
  }
  return 'Customer';
}

function getServiceLabel(services: any[]) {
  if (services.length === 0) return 'Service TBD';
  const primary = services[0]?.service_name || services[0]?.name || 'Service';
  if (services.length === 1) return primary;
  return `${primary} +${services.length - 1} more`;
}

function statusClasses(status?: string | null) {
  const normalized = (status || '').toLowerCase();
  if (normalized === 'confirmed' || normalized === 'pending') {
    return 'bg-blue-50 text-blue-700 border-blue-100';
  }
  if (normalized === 'completed') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-100';
  }
  if (normalized === 'cancelled') {
    return 'bg-rose-50 text-rose-700 border-rose-100';
  }
  if (normalized === 'no_show' || normalized === 'missed') {
    return 'bg-slate-100 text-slate-700 border-slate-200';
  }
  return 'bg-slate-50 text-slate-600 border-slate-200';
}

export function DashboardBottomPanels({
  appointments,
  loading = false,
  totalRevenue,
  cancellationLoss,
  cashCancellationLoss,
  completedJobsCount,
}: DashboardBottomPanelsProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();

  const displayRevenue = convertFromUSD(totalRevenue);
  const displayRefunds = convertFromUSD(cancellationLoss);
  const displayCashLoss = convertFromUSD(cashCancellationLoss);
  const gross = Math.max(displayRevenue + displayRefunds + displayCashLoss, 0.0001);
  const revenueShare = Math.min(100, Math.round((displayRevenue / gross) * 100));
  const refundShare = Math.min(100, Math.round((displayRefunds / gross) * 100));
  const cashLossShare = Math.min(100, Math.max(0, 100 - revenueShare - refundShare));

  const previewAppointments = [...appointments]
    .sort((a, b) => {
      const rank = (status?: string | null) => {
        const value = (status || '').toLowerCase();
        if (value === 'confirmed' || value === 'pending') return 0;
        if (value === 'cancelled') return 2;
        return 1;
      };
      const byStatus = rank(a.status) - rank(b.status);
      if (byStatus !== 0) return byStatus;
      const byDate = String(a.appointment_date || '').localeCompare(String(b.appointment_date || ''));
      if (byDate !== 0) return byDate;
      return String(a.appointment_time || '').localeCompare(String(b.appointment_time || ''));
    })
    .slice(0, 4);

  return (
    <div className="grid h-full min-h-0 grid-cols-5 gap-2 sm:gap-3">
      <Card className="col-span-3 h-full min-h-0 border-[var(--admin-border)] shadow-sm overflow-hidden flex flex-col">
        <CardHeader className="flex flex-row items-center justify-between gap-2 px-3 sm:px-4 pt-2.5 sm:pt-3 pb-1.5 flex-shrink-0">
          <div className="min-w-0">
            <CardTitle className="text-sm sm:text-base text-slate-900">Recent Appointments</CardTitle>
          </div>
          <Button variant="ghost" size="sm" asChild className="h-7 flex-shrink-0 px-2 text-xs text-[var(--admin-blue)]">
            <Link href="/dashboard/appointments?tab=upcoming">
              View all
              <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="px-3 sm:px-4 pb-2.5 sm:pb-3 flex-1 min-h-0 overflow-auto">
          {loading ? (
            <div className="py-6 text-center text-xs text-slate-500">Loading appointments…</div>
          ) : previewAppointments.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--admin-border)] bg-[var(--admin-blue-soft)]/40 px-3 py-6 text-center">
              <p className="text-xs font-medium text-slate-700">No upcoming appointments</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-left">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-500">
                    <th className="pb-1.5 pr-2 font-medium">Client</th>
                    <th className="pb-1.5 pr-2 font-medium">Service</th>
                    <th className="pb-1.5 pr-2 font-medium">When</th>
                    <th className="pb-1.5 pr-2 font-medium">Status</th>
                    <th className="pb-1.5 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewAppointments.map((appt) => {
                    const services = getServicesArray(appt.services);
                    const timeDisplay = appt.appointment_time
                      ? format(new Date(`2000-01-01T${appt.appointment_time}`), 'h:mm a')
                      : '';
                    return (
                      <tr key={appt.id} className="align-middle">
                        <td className="py-1.5 pr-2">
                          <p className="text-xs font-medium text-slate-900 truncate max-w-[120px]">
                            {getCustomerName(appt)}
                          </p>
                        </td>
                        <td className="py-1.5 pr-2 text-xs text-slate-700 truncate max-w-[130px]">
                          {getServiceLabel(services)}
                        </td>
                        <td className="py-1.5 pr-2 whitespace-nowrap text-xs text-slate-700">
                          {format(new Date(appt.appointment_date), 'MMM d')}
                          {timeDisplay ? ` · ${timeDisplay}` : ''}
                        </td>
                        <td className="py-1.5 pr-2">
                          <span
                            className={cn(
                              'inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-medium capitalize',
                              statusClasses(appt.status)
                            )}
                          >
                            {(appt.status || 'unknown').replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-1.5 text-right text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatCurrency(convertFromUSD(Number(appt.total_amount || 0)))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="col-span-2 h-full min-h-0 border-[var(--admin-border)] shadow-sm overflow-hidden flex flex-col">
        <CardHeader className="px-3 sm:px-4 pt-2.5 sm:pt-3 pb-1.5 flex-shrink-0">
          <CardTitle className="text-sm sm:text-base text-slate-900">Revenue Breakdown</CardTitle>
          <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5">
            {loading
              ? 'Updating totals…'
              : `${completedJobsCount} revenue ${completedJobsCount === 1 ? 'transaction' : 'transactions'}`}
          </p>
        </CardHeader>
        <CardContent className="px-3 sm:px-4 pb-2.5 sm:pb-3 flex-1 min-h-0 overflow-auto space-y-2.5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--admin-muted)]">
              Total revenue
            </p>
            <p className="mt-0.5 text-xl font-bold text-slate-900 tabular-nums">
              {loading ? '…' : formatCurrency(displayRevenue)}
            </p>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 flex">
            <div className="h-full bg-[var(--admin-blue)]" style={{ width: `${revenueShare}%` }} />
            <div className="h-full bg-rose-400" style={{ width: `${refundShare}%` }} />
            <div className="h-full bg-amber-400" style={{ width: `${cashLossShare}%` }} />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--admin-border)] bg-[var(--admin-blue-soft)] px-2.5 py-1.5 text-[11px] sm:text-xs">
              <span className="flex items-center gap-2 text-[var(--admin-navy)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--admin-blue)]" />
                Collected revenue
              </span>
              <span className="font-semibold text-[var(--admin-navy)] tabular-nums">
                {loading ? '…' : formatCurrency(displayRevenue)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border border-rose-100 bg-rose-50/80 px-2.5 py-1.5 text-[11px] sm:text-xs">
              <span className="flex items-center gap-2 text-rose-800">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                Refunds (card)
              </span>
              <span className="font-semibold text-rose-900 tabular-nums">
                {loading ? '…' : formatCurrency(displayRefunds)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border border-amber-100 bg-amber-50/80 px-2.5 py-1.5 text-[11px] sm:text-xs">
              <span className="flex items-center gap-2 text-amber-800">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                Lost sales (cash)
              </span>
              <span className="font-semibold text-amber-900 tabular-nums">
                {loading ? '…' : formatCurrency(displayCashLoss)}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
