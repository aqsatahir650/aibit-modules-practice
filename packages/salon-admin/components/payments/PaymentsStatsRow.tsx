'use client';

import { useState } from 'react';
import { Banknote, ChevronDown, Clock3, ListOrdered, RotateCcw } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  RevenueItemsDialog,
  type RevenuePresentRow,
} from '@/components/payments/RevenueItemsDialog';

type RevenueBreakdown = {
  visitCollections: string;
  collectedFees: string;
  total: string;
};

type PaymentsStatsRowProps = {
  totalRevenue: string;
  unpaidAmount: string;
  refundedAmount: string;
  /** Optional expandable math for Total Revenue (visit $ + collected fees). */
  revenueBreakdown?: RevenueBreakdown | null;
  /** Itemized collected entries that sum to Total Revenue. */
  revenueItems?: RevenuePresentRow[];
};

const STATS = [
  {
    key: 'totalRevenue',
    label: 'Total Revenue',
    hint: 'Collected bookings + collected fees',
    icon: Banknote,
    tone: 'bg-emerald-50 text-emerald-600',
    valueClass: 'text-emerald-700',
  },
  {
    key: 'unpaidAmount',
    label: 'Unpaid Amount',
    hint: 'Awaiting payment + outstanding fees',
    icon: Clock3,
    tone: 'bg-amber-50 text-amber-600',
    valueClass: 'text-amber-700',
  },
  {
    key: 'refundedAmount',
    label: 'Refunded Amount',
    hint: 'Total refunded',
    icon: RotateCcw,
    tone: 'bg-[var(--admin-blue-soft)] text-[var(--admin-blue)]',
    valueClass: 'text-[var(--admin-blue-strong)]',
  },
] as const;

export function PaymentsStatsRow({
  totalRevenue,
  unpaidAmount,
  refundedAmount,
  revenueBreakdown,
  revenueItems = [],
}: PaymentsStatsRowProps) {
  const values = { totalRevenue, unpaidAmount, refundedAmount };
  const [revenueOpen, setRevenueOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const canExpand = Boolean(revenueBreakdown);
  const canPresent = revenueItems.length > 0 || Boolean(revenueBreakdown);

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
        {STATS.map((stat) => {
          const Icon = stat.icon;
          const isRevenue = stat.key === 'totalRevenue';
          return (
            <Card
              key={stat.key}
              className="border-[var(--admin-border)] shadow-sm bg-white overflow-hidden"
            >
              <CardContent className="p-3 sm:p-3.5">
                <div className="flex items-center gap-3">
                  <div
                    className={`h-9 w-9 sm:h-10 sm:w-10 rounded-xl flex items-center justify-center flex-shrink-0 ${stat.tone}`}
                  >
                    <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1">
                      <p className="text-[10px] sm:text-xs font-medium text-slate-500 truncate">
                        {stat.label}
                      </p>
                      {isRevenue && canExpand ? (
                        <button
                          type="button"
                          onClick={() => setRevenueOpen((v) => !v)}
                          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-emerald-700 hover:bg-emerald-50"
                          aria-expanded={revenueOpen}
                          title="How Total Revenue is built"
                        >
                          How calculated
                          <ChevronDown
                            className={cn(
                              'h-3 w-3 transition-transform',
                              revenueOpen ? 'rotate-180' : ''
                            )}
                          />
                        </button>
                      ) : null}
                    </div>
                    <p
                      className={`text-lg sm:text-xl lg:text-2xl font-bold leading-none mt-0.5 tabular-nums break-words ${stat.valueClass}`}
                    >
                      {values[stat.key]}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-1 truncate">{stat.hint}</p>
                  </div>
                </div>

                {isRevenue && canPresent ? (
                  <div className="mt-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setItemsOpen(true)}
                      className="h-8 w-full sm:w-auto gap-1.5 border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100 hover:text-emerald-900"
                    >
                      <ListOrdered className="h-3.5 w-3.5" />
                      Show revenue items
                    </Button>
                  </div>
                ) : null}

                {isRevenue && canExpand && revenueOpen && revenueBreakdown ? (
                  <div className="mt-3 rounded-lg border border-emerald-100 bg-emerald-50/60 px-3 py-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-[11px] text-slate-600">
                      <span>Visit collections</span>
                      <span className="font-semibold tabular-nums text-slate-800">
                        {revenueBreakdown.visitCollections}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-[11px] text-slate-600">
                      <span>Collected fees (cancel / reschedule / missed)</span>
                      <span className="font-semibold tabular-nums text-slate-800">
                        {revenueBreakdown.collectedFees}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-[11px] font-semibold text-emerald-800 border-t border-emerald-100 pt-1.5">
                      <span>Total Revenue</span>
                      <span className="tabular-nums">{revenueBreakdown.total}</span>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {revenueBreakdown ? (
        <RevenueItemsDialog
          open={itemsOpen}
          onOpenChange={setItemsOpen}
          rows={revenueItems}
          visitCollectionsLabel={revenueBreakdown.visitCollections}
          collectedFeesLabel={revenueBreakdown.collectedFees}
          totalLabel={revenueBreakdown.total}
          itemCount={revenueItems.length}
        />
      ) : null}
    </>
  );
}
