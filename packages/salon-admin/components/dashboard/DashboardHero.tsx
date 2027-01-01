'use client';

import { format } from 'date-fns';
import { useAuth } from '@/lib/auth-context';
import { useSalon } from '@/lib/salon-context';

export function DashboardHero() {
  const { profile } = useAuth();
  const { selectedSalon, viewingAll } = useSalon();

  const displayName =
    `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() || 'Admin';

  const contextLine = viewingAll
    ? "Here's what's happening across all branches today."
    : selectedSalon
      ? `Here's what's happening at ${selectedSalon.name} today.`
      : "Here's your salon overview for today.";

  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <div className="min-w-0">
        <h1 className="text-lg sm:text-xl lg:text-2xl font-bold tracking-tight text-slate-900 truncate">
          Welcome back, {displayName}
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 truncate">{contextLine}</p>
      </div>
      <div className="flex-shrink-0 self-start sm:self-auto rounded-lg border border-[var(--admin-border)] bg-white px-2.5 py-1.5 shadow-sm">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--admin-blue)]">
          Today
        </p>
        <p className="text-xs sm:text-sm font-semibold text-slate-900 tabular-nums leading-tight">
          {format(new Date(), 'EEE, MMM d, yyyy')}
        </p>
      </div>
    </div>
  );
}
