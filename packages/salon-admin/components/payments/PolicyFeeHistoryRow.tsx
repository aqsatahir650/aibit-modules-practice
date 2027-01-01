'use client';

import { format } from 'date-fns';
import { ArrowDownCircle, ArrowUpCircle, Ban, Lock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  getOutstandingDuesPaidAt,
  getPolicyFeeCollectionStatus,
  getWaiveAt,
  getWaiveReason,
  outstandingDuesPaidViaLabel,
  policyFeeBaseLabel,
  policyFeeTypeLabel,
  wasPaidAsOutstandingDues,
} from '@/lib/policy-fee-display';
import { cn } from '@/lib/utils';

type PaymentLike = {
  id: string;
  payment_type?: string | null;
  direction?: string | null;
  amount_usd?: number | null;
  created_at?: string | null;
  collection_status?: string | null;
  collected_at?: string | null;
  collected_via?: string | null;
  meta?: unknown;
};

type Props = {
  payment: PaymentLike;
  formatMoney: (usd: number) => string;
  /** Optional override for the title line (e.g. per-day visit charge label). */
  titleOverride?: string | null;
  linkedHint?: string | null;
  extraHint?: string | null;
  className?: string;
  /** Extra control next to the amount badge (e.g. expand chevron). */
  trailing?: React.ReactNode;
  children?: React.ReactNode;
};

/**
 * Payment / appointment history row for booking charges, refunds, and policy fees.
 * Waived policy fees use slate (not green) and show waive time + reason.
 * Fees collected from outstanding dues show paid date/time explicitly.
 */
export function PolicyFeeHistoryRow({
  payment,
  formatMoney,
  titleOverride,
  linkedHint,
  extraHint,
  className,
  trailing,
  children,
}: Props) {
  const isCharge = payment.direction === 'charge';
  const isPolicyFee =
    payment.payment_type === 'reschedule_fee' ||
    payment.payment_type === 'cancellation_fee' ||
    payment.payment_type === 'missed_fee';
  const collection = isPolicyFee
    ? getPolicyFeeCollectionStatus(payment)
    : 'collected';
  const isWaived = isPolicyFee && collection === 'waived';
  const isOutstanding = isPolicyFee && collection === 'outstanding';
  const paidAsOutstandingDues =
    isPolicyFee && !isWaived && !isOutstanding && wasPaidAsOutstandingDues(payment);
  const isRetained =
    isPolicyFee &&
    !isWaived &&
    !isOutstanding &&
    !paidAsOutstandingDues &&
    (payment.payment_type === 'cancellation_fee' || payment.payment_type === 'missed_fee');

  const title =
    titleOverride ||
    (isPolicyFee
      ? policyFeeTypeLabel(payment.payment_type, collection, {
          paidAsOutstandingDues,
        })
      : payment.payment_type === 'refund'
        ? 'Refund to Customer'
        : payment.payment_type === 'booking_charge'
          ? 'Booking Charge'
          : String(payment.payment_type || 'Payment'));

  const waiveReason = isWaived ? getWaiveReason(payment) : null;
  const waiveAt = isWaived ? getWaiveAt(payment) : null;
  const duesPaidAt = paidAsOutstandingDues ? getOutstandingDuesPaidAt(payment) : null;
  const duesPaidVia = paidAsOutstandingDues
    ? outstandingDuesPaidViaLabel(payment)
    : null;
  const amount = Math.abs(Number(payment.amount_usd || 0));

  const shellClass = isWaived
    ? 'border-[var(--admin-border)] bg-[var(--admin-canvas)]/80'
    : paidAsOutstandingDues
      ? 'border-emerald-200 bg-emerald-50/40'
      : isRetained
        ? 'border-amber-200 bg-amber-50/40'
        : linkedHint
          ? 'border-purple-100 bg-purple-50/30'
          : 'border-[var(--admin-border)] bg-white';

  const amountBadgeClass = isWaived
    ? 'bg-slate-100 text-slate-700 border border-[var(--admin-border)]'
    : isOutstanding
      ? 'bg-violet-100 text-violet-800 border border-violet-200'
      : isRetained
        ? 'bg-amber-100 text-amber-800 border-amber-200'
        : isCharge
          ? 'bg-green-100 text-green-800'
          : 'bg-red-100 text-red-800';

  const timestampIso = duesPaidAt || payment.created_at || null;

  return (
    <div className={cn('rounded-md border p-3 space-y-2', shellClass, className)}>
      {linkedHint ? (
        <p className="text-[10px] text-purple-500 font-medium -mb-1">{linkedHint}</p>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isWaived ? (
            <Ban className="h-4 w-4 text-slate-400 shrink-0" aria-hidden />
          ) : isRetained ? (
            <Lock className="h-4 w-4 text-amber-500 shrink-0" aria-hidden />
          ) : isCharge ? (
            <ArrowUpCircle
              className={cn(
                'h-4 w-4 shrink-0',
                isOutstanding ? 'text-violet-500' : 'text-green-500'
              )}
              aria-hidden
            />
          ) : (
            <ArrowDownCircle className="h-4 w-4 text-red-500 shrink-0" aria-hidden />
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-900">{title}</p>
            <p className="text-xs text-slate-500">
              {timestampIso
                ? format(new Date(timestampIso), 'MMM d, yyyy h:mm a')
                : '—'}
              {paidAsOutstandingDues && duesPaidAt ? (
                <span className="text-emerald-700"> · paid</span>
              ) : null}
            </p>
            {extraHint ? (
              <p className="text-[10px] text-slate-500 mt-0.5">{extraHint}</p>
            ) : null}
            {isRetained ? (
              <p className="text-[10px] text-amber-600 mt-0.5">
                Portion kept from this visit — not an extra charge
              </p>
            ) : null}
            {isOutstanding ? (
              <p className="text-[10px] text-violet-600 mt-0.5">
                Outstanding due — collect or waive from the customer profile
              </p>
            ) : null}
            {paidAsOutstandingDues && !duesPaidAt ? (
              <p className="text-[10px] text-emerald-700 mt-0.5">
                Paid as outstanding dues
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge
            variant={
              isWaived || isRetained || isOutstanding
                ? 'outline'
                : isCharge
                  ? 'default'
                  : 'destructive'
            }
            className={cn('text-xs tabular-nums', amountBadgeClass)}
          >
            {isWaived || isRetained ? '' : isCharge ? '+' : '-'}
            {formatMoney(amount)}
          </Badge>
          {trailing}
        </div>
      </div>

      {paidAsOutstandingDues ? (
        <div className="rounded-md border border-emerald-200 bg-white px-2.5 py-2 space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
            Outstanding dues paid
          </p>
          <p className="text-xs text-slate-700">
            {policyFeeBaseLabel(payment.payment_type)} was paid as outstanding dues
            {duesPaidAt
              ? ` on ${format(new Date(duesPaidAt), 'MMM d, yyyy h:mm a')}`
              : ''}
            .
          </p>
          {duesPaidVia ? (
            <p className="text-xs text-slate-600">
              <span className="text-slate-500">Collected via:</span> {duesPaidVia}
            </p>
          ) : null}
          {payment.created_at &&
          duesPaidAt &&
          String(payment.created_at) !== String(duesPaidAt) ? (
            <p className="text-[10px] text-slate-500">
              Fee recorded{' '}
              {format(new Date(payment.created_at), 'MMM d, yyyy h:mm a')}
            </p>
          ) : null}
        </div>
      ) : null}

      {isWaived ? (
        <div className="rounded-md border border-slate-200 bg-white px-2.5 py-2 space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Waived off
          </p>
          {waiveAt ? (
            <p className="text-xs text-slate-700">
              <span className="text-slate-500">When:</span>{' '}
              {format(new Date(waiveAt), 'MMM d, yyyy h:mm a')}
            </p>
          ) : null}
          {waiveReason ? (
            <p className="text-xs text-slate-700">
              <span className="text-slate-500">Reason:</span> {waiveReason}
            </p>
          ) : (
            <p className="text-xs text-slate-500 italic">No reason recorded</p>
          )}
        </div>
      ) : null}

      {children}
    </div>
  );
}
