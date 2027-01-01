/**
 * Admin UI helpers for per-day multi-day booking payment history.
 * Ledger often stores one shared booking_charge on Day 1; other visits need a
 * visit-scoped "Visit Charge" line for clarity (display only).
 */

export type MultiDayPaymentLike = {
  id: string;
  appointment_id?: string | null;
  payment_type?: string | null;
  direction?: string | null;
  amount_usd?: number | null;
  currency?: string | null;
  payment_intent_id?: string | null;
  refund_id?: string | null;
  policy_snapshot?: unknown;
  meta?: any;
  created_at?: string | null;
  _fromLinkedAppointment?: boolean;
};

function isBookingCharge(p: MultiDayPaymentLike): boolean {
  return p.direction === 'charge' && p.payment_type === 'booking_charge';
}

/** Prefer a real shared booking_charge row (usually Day 1 / full PI). */
export function findSharedBookingCharge(
  payments: MultiDayPaymentLike[]
): MultiDayPaymentLike | null {
  const charges = (payments || []).filter(isBookingCharge);
  if (!charges.length) return null;
  return [...charges].sort(
    (a, b) => Number(b.amount_usd || 0) - Number(a.amount_usd || 0)
  )[0];
}

/**
 * History rows for one multi-day visit tab:
 * - keep this visit's real rows
 * - if no own booking_charge, add a synthetic Visit Charge = this visit amount
 */
export function buildPerDayVisitHistoryRows<T extends MultiDayPaymentLike>(opts: {
  visitId: string;
  visitAmountUsd: number;
  visitPayments: T[];
  groupBookingChargeUsd: number;
  sharedCharge?: T | null;
  groupPayments?: T[];
}): T[] {
  const visitId = String(opts.visitId || '');
  if (!visitId) return [];

  const own = [...(opts.visitPayments || [])];
  const hasOwnBookingCharge = own.some(isBookingCharge);
  const visitAmount = Number(opts.visitAmountUsd || 0);
  const groupCharge = Number(opts.groupBookingChargeUsd || 0);

  if (!hasOwnBookingCharge && visitAmount > 0.009 && groupCharge > 0.009) {
    const shared =
      opts.sharedCharge ||
      findSharedBookingCharge(opts.groupPayments || []) ||
      null;
    own.unshift({
      ...(shared || {}),
      id: `synthetic-visit-charge-${visitId}`,
      appointment_id: visitId,
      payment_type: 'booking_charge',
      direction: 'charge',
      amount_usd: visitAmount,
      currency: (shared as any)?.currency || 'usd',
      payment_intent_id: shared?.payment_intent_id || null,
      refund_id: null,
      policy_snapshot: null,
      meta: {
        synthetic_visit_share: true,
        shared_booking_usd: groupCharge,
      },
      created_at:
        shared?.created_at || new Date().toISOString(),
    } as T);
  }

  return own.sort(
    (a, b) =>
      new Date(String(a.created_at || 0)).getTime() -
      new Date(String(b.created_at || 0)).getTime()
  );
}

/** Label booking_charge as Visit Charge on per-day multi-day visit tabs. */
export function getPerDayHistoryChargeLabel(
  payment: MultiDayPaymentLike,
  opts: { isPerDayMultiVisit: boolean; visitAmountUsd: number }
): string | null {
  if (!opts.isPerDayMultiVisit) return null;
  if (!isBookingCharge(payment)) return null;
  if (payment._fromLinkedAppointment) return null;
  if (Number(opts.visitAmountUsd || 0) <= 0.009) return null;
  return 'Visit Charge';
}

/** Display amount for a booking_charge on a per-day visit (cap full PI to visit). */
export function getPerDayHistoryChargeAmount(
  payment: MultiDayPaymentLike,
  opts: { isPerDayMultiVisit: boolean; visitAmountUsd: number }
): number {
  const raw = Number(payment.amount_usd || 0);
  const visitAmount = Number(opts.visitAmountUsd || 0);
  if (
    opts.isPerDayMultiVisit &&
    !payment._fromLinkedAppointment &&
    isBookingCharge(payment) &&
    visitAmount > 0.009 &&
    raw > visitAmount + 0.05
  ) {
    return visitAmount;
  }
  return raw;
}

export type MultiDayBookingChargeNote = {
  visitNumber: number;
  totalVisits: number;
  totalFormatted: string;
};

export function buildMultiDayBookingChargeNote(opts: {
  visitNumber: number;
  totalVisits: number;
  cumulativeBookingChargeUsd: number;
  formatMoney: (usd: number) => string;
}): MultiDayBookingChargeNote | null {
  const visitNumber = Math.max(1, Math.floor(Number(opts.visitNumber) || 1));
  const totalVisits = Math.max(visitNumber, Math.floor(Number(opts.totalVisits) || 1));
  const total = Number(opts.cumulativeBookingChargeUsd || 0);
  if (totalVisits < 2 || total <= 0.009) return null;
  return {
    visitNumber,
    totalVisits,
    totalFormatted: opts.formatMoney(total),
  };
}
