/**
 * Resolve what to show in Payment ID / Payment Reference cells.
 * Own PAY-… when present; otherwise shared group/PI ref; otherwise a clear reason.
 */

export type PaymentIdDisplayKind = 'id' | 'message';

export type PaymentIdDisplay = {
  kind: PaymentIdDisplayKind;
  /** PAY-… id, or human-readable reason when kind === 'message' */
  value: string;
  /** True when value comes from a sibling visit / shared PaymentIntent */
  shared?: boolean;
};

/** Payment ID row badge: package / multi-day / single-visit booking. */
export type PaymentBookingKind = 'package' | 'multi-day' | 'single-service';

export type PaymentBookingKindBadge = {
  kind: PaymentBookingKind;
  label: string;
};

/**
 * Classify a payments-table row for the small Payment ID badge.
 * Package (offer) > Multi-day (`group_booking_id` siblings) > Single Service.
 * sharedVisitCount must come from group_booking_id peers only — never a reschedule chain.
 */
export function resolvePaymentBookingKind(opts: {
  isPackageRow?: boolean;
  offerId?: string | null;
  groupBookingId?: string | null;
  /** Visits sharing the same group_booking_id (including self) */
  sharedVisitCount?: number;
}): PaymentBookingKindBadge {
  const offerId = String(opts.offerId || '').trim();
  const groupId = String(opts.groupBookingId || '').trim();
  const sharedCount = Math.max(0, Number(opts.sharedVisitCount || 0));

  if (opts.isPackageRow || (offerId && groupId)) {
    return { kind: 'package', label: 'Package' };
  }
  // Require a real group id so reschedule chains (shared PI, no group) stay Single Service.
  if (groupId && sharedCount > 1) {
    return { kind: 'multi-day', label: 'Multi-visit' };
  }
  return { kind: 'single-service', label: 'Single Service' };
}

type PaymentIdAppt = {
  id?: string | null;
  payment_reference_id?: string | null;
  payment_status?: string | null;
  payment_method?: string | null;
  payment_intent_id?: string | null;
  group_booking_id?: string | null;
};

function trimRef(raw: unknown): string | null {
  const s = String(raw || '').trim();
  return s || null;
}

function isPaidLike(status: string | null | undefined): boolean {
  const s = String(status || '').toLowerCase();
  return (
    s === 'paid' ||
    s === 'partial' ||
    s === 'partially_refunded' ||
    s === 'refunded' ||
    s === 'collected'
  );
}

/**
 * Find a PAY-… on another visit in the same multi-day / package group.
 * Only `group_booking_id` — never PaymentIntent (reschedule chains reuse the same PI).
 */
export function findSharedPaymentReferenceId(
  appt: PaymentIdAppt,
  peers: PaymentIdAppt[]
): string | null {
  const selfId = String(appt.id || '');
  const groupId = trimRef(appt.group_booking_id);
  if (!groupId) return null;

  for (const peer of peers) {
    if (!peer || String(peer.id || '') === selfId) continue;
    if (trimRef(peer.group_booking_id) !== groupId) continue;
    const ref = trimRef(peer.payment_reference_id);
    if (ref) return ref;
  }

  return null;
}

/**
 * True multi-day / per-day siblings that share `group_booking_id` with `appt`.
 * Sorted by date/time. Empty when not a multi-visit group.
 *
 * Never groups by PaymentIntent alone — reschedule replacements keep the same PI
 * and must stay a Linked/Moved story, not Multi-day.
 */
export function resolveSharedPaymentGroupVisits<T extends PaymentIdAppt>(
  appt: T | null | undefined,
  catalog: T[] = []
): T[] {
  if (!appt?.id) return [];
  const selfId = String(appt.id);
  const groupId = trimRef(appt.group_booking_id);
  if (!groupId) return [];

  const visits = (catalog || []).filter((peer) => {
    if (!peer?.id) return false;
    if (String(peer.id) === selfId) return true;
    return trimRef(peer.group_booking_id) === groupId;
  });
  if (visits.length < 2) return [];

  return [...visits].sort((a, b) => {
    const da = `${(a as any).appointment_date || ''}T${
      (a as any).appointment_time || (a as any).start_time || ''
    }`;
    const db = `${(b as any).appointment_date || ''}T${
      (b as any).appointment_time || (b as any).start_time || ''
    }`;
    return da.localeCompare(db);
  });
}

/**
 * Display value for Payment ID column / Payment Reference field.
 */
export function resolvePaymentIdDisplay(
  appt: PaymentIdAppt | null | undefined,
  peers: PaymentIdAppt[] = []
): PaymentIdDisplay {
  if (!appt) {
    return { kind: 'message', value: 'No Payment ID Assigned' };
  }

  const own = trimRef(appt.payment_reference_id);
  if (own) {
    return { kind: 'id', value: own };
  }

  const shared = findSharedPaymentReferenceId(appt, peers);
  if (shared) {
    return { kind: 'id', value: shared, shared: true };
  }

  const method = String(appt.payment_method || 'cash').toLowerCase();
  const status = String(appt.payment_status || '').toLowerCase();

  if (!isPaidLike(status)) {
    return { kind: 'message', value: 'No Payment ID Assigned' };
  }

  if (method === 'cash') {
    return { kind: 'message', value: 'Cash · no PAY ID' };
  }

  if (method === 'card') {
    return { kind: 'message', value: 'Card · no PAY ID' };
  }

  return { kind: 'message', value: 'Paid · no PAY ID' };
}
