'use client';

import { CalendarDays, CheckCircle2, Clock3, XCircle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

type AppointmentsStatsRowProps = {
  total: number;
  confirmed: number;
  completed: number;
  pendingPayment: number;
  cancelledOrVoided: number;
};

const STATS = [
  {
    key: 'total',
    label: 'Total Appointments',
    icon: CalendarDays,
    tone: 'bg-violet-50 text-violet-600',
    valueClass: 'text-violet-700',
  },
  {
    key: 'confirmed',
    label: 'Confirmed',
    icon: CheckCircle2,
    tone: 'bg-emerald-50 text-emerald-600',
    valueClass: 'text-emerald-700',
  },
  {
    key: 'completed',
    label: 'Completed',
    icon: CheckCircle2,
    tone: 'bg-sky-50 text-sky-600',
    valueClass: 'text-sky-700',
  },
  {
    key: 'pendingPayment',
    label: 'Pending Payment',
    icon: Clock3,
    tone: 'bg-amber-50 text-amber-600',
    valueClass: 'text-amber-700',
  },
  {
    key: 'cancelledOrVoided',
    label: 'Cancelled / Voided',
    icon: XCircle,
    tone: 'bg-rose-50 text-rose-600',
    valueClass: 'text-rose-700',
  },
] as const;

export function AppointmentsStatsRow({
  total,
  confirmed,
  completed,
  pendingPayment,
  cancelledOrVoided,
}: AppointmentsStatsRowProps) {
  const values = { total, confirmed, completed, pendingPayment, cancelledOrVoided };

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5 sm:gap-3">
      {STATS.map((stat) => {
        const Icon = stat.icon;
        return (
          <Card
            key={stat.key}
            className="border-[var(--admin-border)] shadow-sm bg-white overflow-hidden"
          >
            <CardContent className="p-3 sm:p-3.5 flex items-center gap-3">
              <div
                className={`h-9 w-9 sm:h-10 sm:w-10 rounded-full flex items-center justify-center flex-shrink-0 ${stat.tone}`}
              >
                <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
              <div className="min-w-0">
                <p
                  className={`text-xl sm:text-2xl font-bold leading-none tabular-nums ${stat.valueClass}`}
                >
                  {values[stat.key]}
                </p>
                <p className="text-[11px] sm:text-xs font-medium text-slate-500 truncate mt-1">
                  {stat.label}
                </p>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
