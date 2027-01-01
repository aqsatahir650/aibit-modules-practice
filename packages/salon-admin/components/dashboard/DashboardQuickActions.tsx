'use client';

import Link from 'next/link';
import {
  MonitorSmartphone,
  Store,
  Users,
  Scissors,
  Tag,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSalon } from '@/lib/salon-context';
import { useSolutionConfig } from '@/lib/solution-config';

type QuickAction = {
  label: string;
  href: string;
  icon: LucideIcon;
  hqOnly?: boolean;
  feature?: string;
  multiOnly?: boolean;
};

const ACTIONS: QuickAction[] = [
  {
    label: 'Walk-In / POS',
    href: '/dashboard/pos',
    icon: MonitorSmartphone,
    feature: 'salon.pos',
  },
  {
    label: 'Manage Branches',
    href: '/dashboard/branches',
    icon: Store,
    hqOnly: true,
    multiOnly: true,
    feature: 'salon.multibranch',
  },
  {
    label: 'Manage Professionals',
    href: '/dashboard/professionals',
    icon: Users,
  },
  {
    label: 'Manage Services',
    href: '/dashboard/services',
    icon: Scissors,
  },
  {
    label: 'Manage Offers',
    href: '/dashboard/offers',
    icon: Tag,
    feature: 'salon.packages',
  },
];

export function DashboardQuickActions() {
  const { isHQ } = useSalon();
  const { isEnabled, branchMode } = useSolutionConfig();

  const visibleActions = ACTIONS.filter((action) => {
    if (action.hqOnly && !isHQ) return false;
    if (action.multiOnly && (branchMode === 'single' || !isEnabled('salon.multibranch'))) return false;
    if (action.feature && !isEnabled(action.feature)) return false;
    return true;
  });

  return (
    <section
      aria-labelledby="dashboard-quick-actions-heading"
      className="min-w-0 rounded-xl border border-[var(--admin-border)] bg-white shadow-sm"
    >
      <div className="flex flex-col gap-0.5 border-b border-slate-100 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4">
        <h2
          id="dashboard-quick-actions-heading"
          className="text-sm font-semibold tracking-tight text-slate-900 sm:text-[15px]"
        >
          Quick Actions
        </h2>
        <p className="text-xs text-slate-500 sm:text-right">
          Jump to everyday salon tasks
        </p>
      </div>
      <div className="px-3 py-3 sm:px-4">
        <div className="flex gap-2 overflow-x-auto pb-0.5 scrollbar-hide">
          {visibleActions.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.href}
                href={action.href}
                className={cn(
                  'group inline-flex min-w-[8.5rem] flex-1 flex-shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-all sm:min-w-0',
                  'border-[var(--admin-border)] bg-slate-50/80 text-slate-700',
                  'hover:border-[var(--admin-blue)]/40 hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-blue)] focus-visible:ring-offset-1'
                )}
              >
                <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-white text-[var(--admin-blue)] shadow-sm group-hover:bg-white">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="truncate">{action.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
