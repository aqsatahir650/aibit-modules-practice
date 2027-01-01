import { Badge } from '@/components/ui/badge';

export type SupportStatus = 'pending' | 'in_progress' | 'resolved' | 'closed';

const STATUS_STYLES: Record<SupportStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border border-amber-200',
  in_progress:
    'bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border border-[var(--admin-blue)]/25',
  resolved: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
  closed: 'bg-slate-100 text-slate-700 border border-slate-200',
};

const STATUS_LABELS: Record<SupportStatus, string> = {
  pending: 'Pending',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

export function SupportStatusBadge({ status }: { status: SupportStatus }) {
  return (
    <Badge
      className={`${STATUS_STYLES[status]} px-2 sm:px-2.5 py-0.5 text-[10px] sm:text-xs font-medium`}
      variant="secondary"
    >
      {STATUS_LABELS[status]}
    </Badge>
  );
}
