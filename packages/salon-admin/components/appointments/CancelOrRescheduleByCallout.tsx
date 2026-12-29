'use client';

import type { CancelOrRescheduleByInfo } from '@/lib/payment-status';
import { cn } from '@/lib/utils';

/**
 * Prominent Cancelled By / Rescheduled By block for appointment & payment details.
 * When Admin acted, also surfaces the stored admin reason.
 */
export function CancelOrRescheduleByCallout({
  info,
  className,
}: {
  info: CancelOrRescheduleByInfo;
  className?: string;
}) {
  const isReschedule = info.label === 'Rescheduled By';
  const tone = isReschedule
    ? {
        box: 'border-violet-200 bg-violet-50',
        label: 'text-violet-800',
        badge:
          info.by === 'Admin'
            ? 'border-violet-300 bg-white text-violet-900'
            : info.by === 'Customer'
              ? 'border-sky-300 bg-sky-50 text-sky-900'
              : 'border-slate-300 bg-white text-slate-700',
        reasonLabel: 'text-violet-800',
        reasonText: 'text-violet-950',
      }
    : {
        box: 'border-rose-200 bg-rose-50',
        label: 'text-rose-800',
        badge:
          info.by === 'Admin'
            ? 'border-rose-300 bg-white text-rose-900'
            : info.by === 'Customer'
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : 'border-slate-300 bg-white text-slate-700',
        reasonLabel: 'text-rose-800',
        reasonText: 'text-rose-950',
      };

  return (
    <div className={cn('rounded-lg border px-3.5 py-3 space-y-2.5', tone.box, className)}>
      <div className="flex items-center justify-between gap-3">
        <p className={cn('text-[11px] font-semibold uppercase tracking-wide', tone.label)}>
          {info.label}
        </p>
        <span
          className={cn(
            'inline-flex items-center rounded-md border px-2 py-0.5 text-sm font-semibold tracking-tight',
            tone.badge
          )}
        >
          {info.by}
        </span>
      </div>
      {info.by === 'Admin' && info.adminReason ? (
        <div className="rounded-md border border-black/5 bg-white/70 px-3 py-2">
          <p className={cn('text-[11px] font-semibold uppercase tracking-wide', tone.reasonLabel)}>
            Reason from Admin
          </p>
          <p
            className={cn(
              'mt-1 text-sm font-medium leading-snug whitespace-pre-wrap break-words',
              tone.reasonText
            )}
          >
            {info.adminReason}
          </p>
        </div>
      ) : null}
    </div>
  );
}
