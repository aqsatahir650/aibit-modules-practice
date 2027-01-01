/** Shared helpers for cancel / reschedule / missed fee collection UI. */

export type PolicyFeeCollection = 'outstanding' | 'collected' | 'waived';

export function parsePaymentMeta(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function getPolicyFeeCollectionStatus(payment: {
  collection_status?: string | null;
  collected_via?: string | null;
  meta?: unknown;
}): PolicyFeeCollection {
  const raw = String(payment.collection_status || '').toLowerCase().trim();
  if (raw === 'outstanding') return 'outstanding';
  if (raw === 'waived') return 'waived';
  if (raw === 'collected') return 'collected';

  const meta = parsePaymentMeta(payment.meta);
  if (meta.waived === true || String(payment.collected_via || '').toLowerCase() === 'waive') {
    return 'waived';
  }
  // Legacy settled ledger rows
  return 'collected';
}

export function isWaivedPolicyFee(payment: {
  collection_status?: string | null;
  collected_via?: string | null;
  meta?: unknown;
}): boolean {
  return getPolicyFeeCollectionStatus(payment) === 'waived';
}

export function getWaiveReason(payment: { meta?: unknown }): string | null {
  const meta = parsePaymentMeta(payment.meta);
  const reason = String(meta.waive_reason || meta.waived_reason || '').trim();
  return reason || null;
}

export function getWaiveAt(payment: {
  collected_at?: string | null;
  meta?: unknown;
}): string | null {
  const meta = parsePaymentMeta(payment.meta);
  const fromMeta = String(meta.waived_at || meta.waive_at || '').trim();
  if (fromMeta) return fromMeta;
  const collectedAt = String(payment.collected_at || '').trim();
  return collectedAt || null;
}

export function policyFeeBaseLabel(paymentType: string | null | undefined): string {
  if (paymentType === 'cancellation_fee') return 'Cancellation Fee';
  if (paymentType === 'missed_fee') return 'Missed Fee';
  if (paymentType === 'reschedule_fee') return 'Reschedule Fee';
  return paymentType || 'Fee';
}

export function policyFeeTypeLabel(
  paymentType: string | null | undefined,
  collection: PolicyFeeCollection,
  opts?: { paidAsOutstandingDues?: boolean }
): string {
  const base = policyFeeBaseLabel(paymentType);
  if (collection === 'outstanding') return `${base} (Due)`;
  if (collection === 'waived') return `${base} (Waived)`;
  if (opts?.paidAsOutstandingDues) return `${base} (Outstanding dues paid)`;
  if (paymentType === 'cancellation_fee' || paymentType === 'missed_fee') {
    return `${base} (Retained)`;
  }
  return base;
}

const OUTSTANDING_COLLECT_VIAS = new Set([
  'cash_desk',
  'card',
  'customer_card',
]);

/**
 * True when this policy fee was created as cash outstanding dues and later collected
 * (desk / customer card), as opposed to card retention at cancel/miss time.
 */
export function wasPaidAsOutstandingDues(payment: {
  payment_type?: string | null;
  collection_status?: string | null;
  collected_via?: string | null;
  collected_at?: string | null;
  meta?: unknown;
}): boolean {
  const type = String(payment.payment_type || '');
  if (
    type !== 'reschedule_fee' &&
    type !== 'cancellation_fee' &&
    type !== 'missed_fee'
  ) {
    return false;
  }
  if (getPolicyFeeCollectionStatus(payment) !== 'collected') return false;

  const meta = parsePaymentMeta(payment.meta);
  if (meta.outstanding === true || meta.collected === true) return true;

  const via = String(payment.collected_via || meta.collected_via || '')
    .toLowerCase()
    .trim();
  if (OUTSTANDING_COLLECT_VIAS.has(via)) return true;

  // Had a later collect timestamp distinct from create-time ledger settle.
  return Boolean(String(payment.collected_at || '').trim() && via && via !== 'ledger' && via !== 'card_retention');
}

/** When outstanding dues were paid (prefer collected_at). */
export function getOutstandingDuesPaidAt(payment: {
  collected_at?: string | null;
  meta?: unknown;
}): string | null {
  const collectedAt = String(payment.collected_at || '').trim();
  if (collectedAt) return collectedAt;
  const meta = parsePaymentMeta(payment.meta);
  const fromMeta = String(meta.collected_at || '').trim();
  return fromMeta || null;
}

export function outstandingDuesPaidViaLabel(payment: {
  collected_via?: string | null;
  meta?: unknown;
}): string | null {
  const meta = parsePaymentMeta(payment.meta);
  const via = String(payment.collected_via || meta.collected_via || '')
    .toLowerCase()
    .trim();
  if (via === 'cash_desk') return 'Cash desk';
  if (via === 'customer_card') return 'Customer card';
  if (via === 'card') return 'Card';
  return via ? via.replace(/_/g, ' ') : null;
}
