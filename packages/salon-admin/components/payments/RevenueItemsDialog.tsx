'use client';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export type RevenuePresentRow = {
  id: string;
  kind: 'visit_collection' | 'collected_fee';
  amountLabel: string;
  amountUsd: number;
  paymentId: string;
  bookingId: string;
  customerName: string;
  serviceLabel: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rows: RevenuePresentRow[];
  visitCollectionsLabel: string;
  collectedFeesLabel: string;
  totalLabel: string;
  itemCount: number;
};

export function RevenueItemsDialog({
  open,
  onOpenChange,
  rows,
  visitCollectionsLabel,
  collectedFeesLabel,
  totalLabel,
  itemCount,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        allowOutsideClose
        className="max-w-2xl max-h-[88vh] flex flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] text-left space-y-1">
          <DialogTitle className="text-base sm:text-lg text-slate-900">
            Revenue items
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm text-slate-500">
            Only collected money that builds Total Revenue. Pending / due rows are excluded.
          </DialogDescription>
        </DialogHeader>

        <div className="px-4 sm:px-5 py-3 grid grid-cols-3 gap-2 border-b border-[var(--admin-border)] bg-[var(--admin-canvas)]/50">
          <div className="min-w-0">
            <p className="text-[10px] text-slate-500 truncate">Visit collections</p>
            <p className="text-sm font-semibold tabular-nums text-slate-800 truncate">
              {visitCollectionsLabel}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] text-slate-500 truncate">Collected fees</p>
            <p className="text-sm font-semibold tabular-nums text-slate-800 truncate">
              {collectedFeesLabel}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] text-slate-500 truncate">Total ({itemCount})</p>
            <p className="text-sm font-bold tabular-nums text-emerald-700 truncate">
              {totalLabel}
            </p>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2 sm:px-3 py-2">
          {rows.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-10">
              No collected revenue items yet.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {rows.map((row, index) => (
                <li
                  key={`${row.kind}-${row.id}`}
                  className="rounded-lg border border-[var(--admin-border)] bg-white px-3 py-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                          #{index + 1}
                        </span>
                        <Badge
                          variant="outline"
                          className={cn(
                            'h-5 px-1.5 py-0 text-[9px] font-medium leading-none',
                            row.kind === 'visit_collection'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-violet-50 text-violet-700 border-violet-200'
                          )}
                        >
                          {row.kind === 'visit_collection'
                            ? 'Visit collection'
                            : 'Collected fee'}
                        </Badge>
                        {row.paymentId ? (
                          <span className="font-mono text-[10px] text-slate-500 truncate">
                            {row.paymentId}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[13px] font-medium text-slate-800 truncate">
                        {row.customerName}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {row.bookingId}
                        {row.serviceLabel ? ` · ${row.serviceLabel}` : ''}
                      </p>
                    </div>
                    <p className="text-sm font-bold tabular-nums text-emerald-700 flex-shrink-0">
                      {row.amountLabel}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-[var(--admin-border)] bg-emerald-50/70 flex items-center justify-between gap-3">
          <p className="text-xs text-slate-600">
            Sum of listed items = Total Revenue
          </p>
          <p className="text-sm font-bold tabular-nums text-emerald-800">{totalLabel}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
