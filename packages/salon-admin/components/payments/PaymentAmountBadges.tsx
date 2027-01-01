'use client';

import type {
  BookingSettlement,
  PaymentAmountBadgeMode,
} from '@/lib/revenue-metrics';
import { cn } from '@/lib/utils';

type Props = {
  badges: PaymentAmountBadgeMode;
  formatMoney: (usd: number) => string;
  /** Kept for callers; text stack uses one compact size. */
  size?: 'xs' | 'sm';
  className?: string;
};

type Tone = 'blue' | 'purple' | 'red' | 'green' | 'slate' | 'amber';

/** Colored text only — no pill, no background, no border, no icons. */
const TONE_CLASS: Record<Tone, string> = {
  blue: 'text-blue-700',
  purple: 'text-violet-700',
  red: 'text-rose-700',
  green: 'text-emerald-700',
  slate: 'text-slate-500',
  amber: 'text-amber-700',
};

function AmountText({
  label,
  amount,
  tone,
  className,
}: {
  label: string;
  amount?: string;
  tone: Tone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex flex-col items-center justify-center gap-0.5 text-center leading-tight tabular-nums bg-transparent border-0 p-0 rounded-none',
        'text-[11px]',
        TONE_CLASS[tone],
        className
      )}
    >
      <span className="font-medium">{label}</span>
      {amount ? <span className="font-normal">{amount}</span> : null}
    </span>
  );
}

function bookingLabel(base: string, settlement?: BookingSettlement): {
  label: string;
  tone: Tone;
} {
  if (settlement === 'paid') return { label: `${base} · Paid`, tone: 'green' };
  if (settlement === 'due') return { label: `${base} · Due`, tone: 'amber' };
  if (settlement === 'voided') return { label: `${base} · Voided`, tone: 'slate' };
  return { label: base, tone: 'blue' };
}

type FeeLineProps = {
  /** Sum of collected policy fees → fallback "Paid" line when typed paid missing. */
  paidDues?: number;
  rescheduleFee?: number;
  cancellationFee?: number;
  missedFee?: number;
  rescheduleFeePaid?: number;
  cancellationFeePaid?: number;
  missedFeePaid?: number;
  outstandingDues?: number;
  /** Legacy alias when paidDues is absent. */
  collectedDues?: number;
  formatMoney: (usd: number) => string;
};

/**
 * Amount column fee lines — each type shows Paid and/or Due explicitly.
 */
function PolicyFeeLines({
  paidDues,
  rescheduleFee,
  cancellationFee,
  missedFee,
  rescheduleFeePaid,
  cancellationFeePaid,
  missedFeePaid,
  outstandingDues,
  collectedDues,
  formatMoney,
}: FeeLineProps) {
  const lines: Array<{ label: string; amount: number; tone: Tone }> = [];

  const pushTyped = (
    name: string,
    paidAmt?: number,
    dueAmt?: number
  ) => {
    if ((paidAmt || 0) > 0.009) {
      lines.push({ label: `${name} · Paid`, amount: Number(paidAmt), tone: 'green' });
    }
    if ((dueAmt || 0) > 0.009) {
      lines.push({ label: `${name} · Due`, amount: Number(dueAmt), tone: 'amber' });
    }
  };

  pushTyped('Reschedule fee', rescheduleFeePaid, rescheduleFee);
  pushTyped('Cancellation fee', cancellationFeePaid, cancellationFee);
  pushTyped('Missed fee', missedFeePaid, missedFee);

  const typedPaid =
    Number(rescheduleFeePaid || 0) +
    Number(cancellationFeePaid || 0) +
    Number(missedFeePaid || 0);
  const typedOutstanding =
    Number(rescheduleFee || 0) +
    Number(cancellationFee || 0) +
    Number(missedFee || 0);

  const legacyPaid = Number(paidDues || collectedDues || 0);
  if (legacyPaid > 0.009 && typedPaid <= 0.009) {
    lines.push({ label: 'Fee · Paid', amount: legacyPaid, tone: 'green' });
  }
  if ((outstandingDues || 0) > 0.009 && typedOutstanding <= 0.009) {
    lines.push({
      label: 'Outstanding · Due',
      amount: Number(outstandingDues),
      tone: 'amber',
    });
  }

  return (
    <>
      {lines.map((line) => (
        <AmountText
          key={line.label}
          label={line.label}
          amount={formatMoney(line.amount)}
          tone={line.tone}
        />
      ))}
    </>
  );
}

function feePropsFromBadges(badges: Exclude<PaymentAmountBadgeMode, { mode: 'reschedule-moved' }>) {
  return {
    paidDues: (badges as { paidDues?: number }).paidDues,
    collectedDues: (badges as { collectedDues?: number }).collectedDues,
    rescheduleFee: badges.rescheduleFee,
    cancellationFee: badges.cancellationFee,
    missedFee: badges.missedFee,
    rescheduleFeePaid: (badges as { rescheduleFeePaid?: number }).rescheduleFeePaid,
    cancellationFeePaid: (badges as { cancellationFeePaid?: number }).cancellationFeePaid,
    missedFeePaid: (badges as { missedFeePaid?: number }).missedFeePaid,
    outstandingDues: badges.outstandingDues,
  };
}

/**
 * Amount column breakdown as colored text stacks (label + amount).
 * Each money line shows Paid / Due so admins don't guess from Payment Status alone.
 */
export function PaymentAmountBadges({
  badges,
  formatMoney,
  className,
}: Props) {
  const stackClass = cn('flex flex-col gap-1.5 items-center', className);

  if (badges.mode === 'reschedule-moved') {
    return (
      <div className={stackClass}>
        <AmountText label="Moved" tone="slate" className="line-through" />
        {badges.targetPaymentRefId ? (
          <AmountText
            label="→"
            amount={badges.targetPaymentRefId}
            tone="purple"
            className="font-mono"
          />
        ) : null}
      </div>
    );
  }

  if (badges.mode === 'reschedule') {
    const booking = bookingLabel('Booking', badges.bookingSettlement);
    return (
      <div className={stackClass}>
        {badges.bookingCharge > 0.009 ? (
          <AmountText
            label={booking.label}
            amount={formatMoney(badges.bookingCharge)}
            tone={booking.tone}
          />
        ) : null}
        <PolicyFeeLines {...feePropsFromBadges(badges)} formatMoney={formatMoney} />
      </div>
    );
  }

  if (badges.mode === 'breakdown') {
    const base = badges.chargeLabel || 'Booking';
    const booking = bookingLabel(base, badges.bookingSettlement);
    return (
      <div className={stackClass}>
        {badges.bookingCharge > 0.009 ? (
          <AmountText
            label={booking.label}
            amount={formatMoney(badges.bookingCharge)}
            tone={booking.tone}
          />
        ) : null}
        <PolicyFeeLines {...feePropsFromBadges(badges)} formatMoney={formatMoney} />
        {badges.totalRefunded > 0.009 ? (
          <AmountText
            label="Refund"
            amount={formatMoney(badges.totalRefunded)}
            tone="red"
          />
        ) : null}
        <AmountText
          label="Salon keeps"
          amount={formatMoney(badges.adminKeeps)}
          tone="green"
        />
      </div>
    );
  }

  if (badges.mode === 'single') {
    const hasVisit = (badges.totalAmount || 0) > 0.009;
    const paid = Number(badges.paidDues || badges.collectedDues || 0);
    const typedPaid =
      Number(badges.rescheduleFeePaid || 0) +
      Number(badges.cancellationFeePaid || 0) +
      Number(badges.missedFeePaid || 0);
    const hasFees =
      paid > 0.009 ||
      typedPaid > 0.009 ||
      (badges.rescheduleFee || 0) > 0.009 ||
      (badges.cancellationFee || 0) > 0.009 ||
      (badges.missedFee || 0) > 0.009 ||
      (badges.outstandingDues || 0) > 0.009;
    if (!hasVisit && !hasFees) return null;
    const booking = bookingLabel('Booking', badges.bookingSettlement);
    return (
      <div className={stackClass}>
        {hasVisit ? (
          <AmountText
            label={booking.label}
            amount={formatMoney(badges.totalAmount)}
            tone={booking.tone}
          />
        ) : null}
        <PolicyFeeLines {...feePropsFromBadges(badges)} formatMoney={formatMoney} />
      </div>
    );
  }

  return null;
}
