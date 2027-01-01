import { SupportStatus } from './SupportStatusBadge';
import { cn } from '@/lib/utils';

const STATUS_TABS: Array<{ label: string; value: SupportStatus | 'all' }> = [
  { label: 'All', value: 'all' },
  { label: 'Pending', value: 'pending' },
  { label: 'In Progress', value: 'in_progress' },
  { label: 'Resolved', value: 'resolved' },
  { label: 'Closed', value: 'closed' },
];

interface SupportFiltersProps {
  status: SupportStatus | 'all';
  onStatusChange: (value: SupportStatus | 'all') => void;
}

export function SupportFilters({ status, onStatusChange }: SupportFiltersProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
      <div className="inline-flex flex-wrap gap-1 sm:gap-1.5 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] p-1">
        {STATUS_TABS.map((tab) => {
          const active = status === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => onStatusChange(tab.value)}
              className={cn(
                'px-2.5 sm:px-3 py-1.5 text-[10px] sm:text-xs font-medium rounded-lg transition-colors',
                active
                  ? 'bg-[var(--admin-blue)] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-white hover:text-[var(--admin-blue-strong)]'
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
