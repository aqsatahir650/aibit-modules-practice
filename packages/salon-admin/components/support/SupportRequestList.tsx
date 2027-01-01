import { Card, CardContent } from '@/components/ui/card';
import { SupportStatus, SupportStatusBadge } from './SupportStatusBadge';
import { formatDistanceToNow } from 'date-fns';
import { Building2, LifeBuoy, Mail, Phone } from 'lucide-react';

export interface SupportRequest {
  id: string;
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  note: string;
  status: SupportStatus;
  admin_comment: string | null;
  created_at: string;
  updated_at: string | null;
  salon_id?: string | null;
  salon_name?: string | null;
  reference_id?: string | null;
}

interface SupportRequestListProps {
  requests: SupportRequest[];
  onSelect: (request: SupportRequest) => void;
  loading?: boolean;
  emptyMessage?: string;
  selectedId?: string | null;
}

export function SupportRequestList({
  requests,
  onSelect,
  loading,
  emptyMessage,
  selectedId,
}: SupportRequestListProps) {
  if (loading) {
    return (
      <div className="py-10 text-center text-xs sm:text-sm text-slate-500">
        Loading support requests…
      </div>
    );
  }

  if (!requests.length) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--admin-border)] bg-[var(--admin-canvas)] px-4 py-10 text-center">
        <LifeBuoy className="mx-auto mb-2 h-7 w-7 text-[var(--admin-blue)]/40" />
        <p className="text-xs sm:text-sm font-medium text-slate-600">
          {emptyMessage ||
            'No support requests yet. Once clients submit the form, they will appear here for follow-up.'}
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 sm:gap-3">
      {requests.map((req) => {
        const fullName = `${req.first_name || ''} ${req.last_name || ''}`.trim() || 'Unknown';
        return (
          <Card
            key={req.id}
            data-support-id={req.id}
            className={`border shadow-sm hover:border-[var(--admin-blue)]/35 hover:shadow-md transition cursor-pointer h-full flex flex-col overflow-hidden ${
              selectedId === req.id
                ? 'border-[var(--admin-blue)] bg-[var(--admin-blue-soft)]'
                : 'border-[var(--admin-border)]'
            }`}
            onClick={() => onSelect(req)}
          >
            <CardContent className="p-3.5 sm:p-4 flex flex-col gap-2.5 flex-1">
              <div className="flex items-start justify-between gap-2 sm:gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                      {fullName}
                    </p>
                    {(req as any).reference_id && (
                      <span className="text-[9px] text-slate-400 font-mono shrink-0">
                        {(req as any).reference_id}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5">
                    Submitted{' '}
                    {(() => {
                      const d = req.created_at ? new Date(req.created_at) : null;
                      return d && !Number.isNaN(d.getTime())
                        ? formatDistanceToNow(d, { addSuffix: true })
                        : 'just now';
                    })()}
                  </p>
                </div>
                <SupportStatusBadge status={req.status} />
              </div>

              <p className="text-xs sm:text-sm text-slate-700 line-clamp-2">{req.note}</p>

              <div className="inline-flex items-center gap-1 text-[10px] sm:text-xs text-slate-600 bg-[var(--admin-canvas)] border border-[var(--admin-border)] rounded-lg px-1.5 py-0.5 w-fit max-w-full">
                <Building2 className="h-2.5 w-2.5 sm:h-3 sm:w-3 flex-shrink-0 text-[var(--admin-blue)]" />
                <span className="truncate">{req.salon_name || 'Unassigned branch'}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-4 text-[10px] sm:text-xs text-slate-600">
                {req.email && (
                  <span className="inline-flex items-center gap-1 truncate max-w-full">
                    <Mail className="h-2.5 w-2.5 sm:h-3 sm:w-3 flex-shrink-0 text-[var(--admin-blue)]" />
                    <span className="truncate">{req.email}</span>
                  </span>
                )}
                {req.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-2.5 w-2.5 sm:h-3 sm:w-3 flex-shrink-0 text-[var(--admin-blue)]" />
                    {req.phone}
                  </span>
                )}
              </div>

              {req.admin_comment && (
                <div className="mt-1 pt-2 border-t border-[var(--admin-border)] space-y-1">
                  <p className="text-[10px] sm:text-xs font-medium uppercase tracking-wide text-[var(--admin-muted)]">
                    Admin Comment
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-700 leading-snug whitespace-pre-wrap line-clamp-2">
                    {req.admin_comment}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
