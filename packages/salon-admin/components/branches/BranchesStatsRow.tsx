'use client';

import { Building2, CheckCircle2, Clock3, Crown } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

type BranchesStatsRowProps = {
  total: number;
  active: number;
  hq: number;
  hidden: number;
};

const STATS = [
  {
    key: 'total',
    label: 'Total Branches',
    icon: Building2,
    tone: 'bg-[var(--admin-blue-soft)] text-[var(--admin-blue)]',
  },
  {
    key: 'active',
    label: 'Active Branches',
    icon: CheckCircle2,
    tone: 'bg-emerald-50 text-emerald-600',
  },
  {
    key: 'hq',
    label: 'HQ Branch',
    icon: Crown,
    tone: 'bg-slate-100 text-slate-700',
  },
  {
    key: 'hidden',
    label: 'Hidden Branches',
    icon: Clock3,
    tone: 'bg-amber-50 text-amber-600',
  },
] as const;

export function BranchesStatsRow({ total, active, hq, hidden }: BranchesStatsRowProps) {
  const values = { total, active, hq, hidden };

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
      {STATS.map((stat) => {
        const Icon = stat.icon;
        return (
          <Card
            key={stat.key}
            className="border-[var(--admin-border)] shadow-sm bg-white overflow-hidden"
          >
            <CardContent className="p-3 sm:p-3.5 flex items-center gap-3">
              <div
                className={`h-9 w-9 sm:h-10 sm:w-10 rounded-xl flex items-center justify-center flex-shrink-0 ${stat.tone}`}
              >
                <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] sm:text-xs font-medium text-slate-500 truncate">
                  {stat.label}
                </p>
                <p className="text-xl sm:text-2xl font-bold text-slate-900 leading-none mt-0.5 tabular-nums">
                  {values[stat.key]}
                </p>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
