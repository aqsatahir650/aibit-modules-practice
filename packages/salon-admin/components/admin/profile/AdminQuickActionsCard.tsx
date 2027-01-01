import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CalendarCheck, Users, CreditCard, Settings, ArrowUpRight } from 'lucide-react';

const ACTIONS = [
  {
    label: 'Manage Appointments',
    description: 'Review calendar, statuses, and payment info',
    href: '/dashboard/appointments',
    icon: CalendarCheck,
  },
  {
    label: 'Customer Hub',
    description: 'View registered and walk-in customers',
    href: '/dashboard/customers',
    icon: Users,
  },
  {
    label: 'Payments & Revenue',
    description: 'Track cash vs card settlements',
    href: '/dashboard/payments',
    icon: CreditCard,
  },
  {
    label: 'Salon Settings',
    description: 'Update salon profile, timings, and policies',
    href: '/dashboard/salon/profile',
    icon: Settings,
  },
];

export function AdminQuickActionsCard() {
  return (
    <Card className="border-[var(--admin-border)] shadow-sm h-full">
      <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
        <CardTitle className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
          Quick Actions
        </CardTitle>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          Jump directly into routine admin workflows.
        </p>
      </CardHeader>
      <CardContent className="px-4 sm:px-5 py-4 space-y-2.5">
        {ACTIONS.map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.href}
              href={action.href}
              className="group flex items-center gap-3 rounded-xl border border-[var(--admin-border)] bg-white px-3 py-3 transition-all hover:border-[var(--admin-blue)]/35 hover:bg-[var(--admin-blue-soft)]/30 hover:shadow-sm"
            >
              <div className="h-9 w-9 rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex items-center justify-center shrink-0">
                <Icon className="h-4 w-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-900">{action.label}</p>
                <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                  {action.description}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs font-semibold text-[var(--admin-blue-strong)] hover:bg-white shrink-0"
                tabIndex={-1}
              >
                Open
                <ArrowUpRight className="ml-1 h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Button>
            </Link>
          );
        })}
      </CardContent>
    </Card>
  );
}
