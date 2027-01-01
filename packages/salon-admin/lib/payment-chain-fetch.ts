import { getRescheduleHints, getRescheduledFromId } from '@/lib/payment-status';
import {
  buildRescheduleMaps,
  expandPaymentLookupIds,
  type RevenueAppointment,
} from '@/lib/revenue-metrics';

export type ChainAppointment = RevenueAppointment & {
  id: string;
  payments?: any[];
  appointment_payments?: any[];
  reference_id?: string | null;
  payment_reference_id?: string | null;
  status?: string | null;
  group_booking_id?: string | null;
  total_amount?: number | null;
  [key: string]: unknown;
};

export type ChainPaymentTx = {
  id?: string;
  appointment_id?: string;
  payment_type?: string | null;
  direction?: string | null;
  amount_usd?: number | null;
  payment_intent_id?: string | null;
  policy_snapshot?: unknown;
  meta?: unknown;
  created_at?: string;
  [key: string]: unknown;
};

export function paymentsFromAppointment(apt: ChainAppointment | null | undefined): ChainPaymentTx[] {
  if (!apt) return [];
  const rows = (apt.payments || apt.appointment_payments || []) as ChainPaymentTx[];
  return Array.isArray(rows) ? rows : [];
}

/**
 * Walk tip → ancestors via rescheduled_from_id / [RESCHEDULED_FROM:…] until none.
 * Returns tip-first: [tip, parent, grandparent, …].
 */
export async function fetchRescheduleChainAppointments(
  startId: string,
  fetchAppointment: (id: string) => Promise<ChainAppointment | null>
): Promise<ChainAppointment[]> {
  const chain: ChainAppointment[] = [];
  const seen = new Set<string>();
  let currentId: string | null = startId;

  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const apt = await fetchAppointment(currentId);
    if (!apt?.id) break;
    chain.push(apt);
    const hints = getRescheduleHints(apt as any);
    const parentId = getRescheduledFromId((apt as any).notes, hints) || null;
    currentId = parentId && !seen.has(parentId) ? parentId : null;
  }

  return chain;
}

function bookingChargeKey(p: ChainPaymentTx): string {
  const pi = String(p.payment_intent_id || '').trim();
  if (pi) return `pi:${pi}`;
  return `amt:${Number(p.amount_usd || 0).toFixed(2)}`;
}

/**
 * Tip payments + ancestors; dedupe duplicate booking_charge by payment_intent_id.
 */
export function mergeChainLedger(chainTipFirst: ChainAppointment[]): {
  tipPayments: ChainPaymentTx[];
  ancestorPayments: ChainPaymentTx[];
  allPayments: ChainPaymentTx[];
  ancestorGroups: Array<{ appointment: ChainAppointment; payments: ChainPaymentTx[] }>;
} {
  const tip = chainTipFirst[0];
  const tipPayments = paymentsFromAppointment(tip);
  const ancestorGroups = chainTipFirst.slice(1).map((appointment) => ({
    appointment,
    payments: paymentsFromAppointment(appointment),
  }));
  const ancestorPayments = ancestorGroups.flatMap((g) => g.payments);

  const tipBookingKeys = new Set(
    tipPayments
      .filter((p) => p.direction === 'charge' && p.payment_type === 'booking_charge')
      .map(bookingChargeKey)
  );

  const ancestorDeduped = ancestorPayments.filter((p) => {
    if (p.direction !== 'charge' || p.payment_type !== 'booking_charge') return true;
    return !tipBookingKeys.has(bookingChargeKey(p));
  });

  // Prefer ancestor booking first (original charge), then tip-only rows, then other ancestor txs
  const ancestorBooking = ancestorDeduped.filter(
    (p) => p.direction === 'charge' && p.payment_type === 'booking_charge'
  );
  const ancestorOther = ancestorDeduped.filter(
    (p) => !(p.direction === 'charge' && p.payment_type === 'booking_charge')
  );
  const tipWithoutDupBooking = tipPayments.filter((p) => {
    if (p.direction !== 'charge' || p.payment_type !== 'booking_charge') return true;
    // Keep tip booking only if ancestors don't already have the same PI
    const key = bookingChargeKey(p);
    return !ancestorBooking.some((a) => bookingChargeKey(a) === key);
  });

  const allPayments = [...ancestorBooking, ...tipWithoutDupBooking, ...ancestorOther];

  return {
    tipPayments,
    ancestorPayments: ancestorDeduped,
    allPayments,
    ancestorGroups,
  };
}

/**
 * Expand maps; fetch missing ancestors (cap ~20) so 2+ hop fees aren't missing
 * when only "today" rows are loaded.
 */
export async function resolveFullPaymentLookupIds(
  seedIds: string[],
  knownAppointments: RevenueAppointment[],
  fetchAppointment: (id: string) => Promise<ChainAppointment | null>
): Promise<string[]> {
  const maps = buildRescheduleMaps(knownAppointments);
  let ids = expandPaymentLookupIds(seedIds, maps);
  const known = new Set(knownAppointments.map((a) => a.id));
  const missing = ids.filter((id) => !known.has(id));
  const cap = 20;
  let fetched = 0;

  for (const id of missing) {
    if (fetched >= cap) break;
    const apt = await fetchAppointment(id);
    fetched += 1;
    if (!apt?.id) continue;
    knownAppointments.push(apt as RevenueAppointment);
    // Re-expand after discovering new links
    const refreshed = buildRescheduleMaps(knownAppointments);
    ids = expandPaymentLookupIds(seedIds, refreshed);
  }

  // Also walk notes-only chains when maps miss a hop
  for (const seed of seedIds) {
    if (fetched >= cap) break;
    const chain = await fetchRescheduleChainAppointments(seed, fetchAppointment);
    fetched += chain.length;
    for (const apt of chain) {
      if (!known.has(apt.id)) {
        knownAppointments.push(apt as RevenueAppointment);
        known.add(apt.id);
      }
    }
  }

  const finalMaps = buildRescheduleMaps(knownAppointments);
  return expandPaymentLookupIds(seedIds, finalMaps);
}
