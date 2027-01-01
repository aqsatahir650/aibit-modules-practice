import {
  derivePaymentState,
  getRescheduleHints,
  isRescheduleTargetAppointment,
  isRescheduleSourceAppointment,
  getRescheduledFromId,
  isRevenueEligible,
} from '@/lib/payment-status';
import { applyReportingFx, type ReportingFx } from '@/lib/fx';

export type { ReportingFx };

export type RevenueAppointment = {
  id: string;
  /** Required for All-Branches FX rollups; ignored for single-branch. */
  salon_id?: string | null;
  status?: string | null;
  payment_status?: string | null;
  payment_method?: string | null;
  total_amount?: number | null;
  notes?: string | null;
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
  group_booking_id?: string | null;
  payment_intent_id?: string | null;
  payment_reference_id?: string | null;
  offer_id?: string | null;
};

/**
 * Multi-day / shared-PAY groups where each visit has its own amount but one card charge.
 * When `useVisitShare` is true, revenue = each visit's total_amount, minus that visit's
 * refunds when present (Salon keeps) — never the full shared ledger on one row.
 */
export type SharedPaymentMaps = {
  /** appointmentId → group key (only when group has 2+ members) */
  groupKeyById: Record<string, string>;
  /** group key → member appointment ids */
  membersByKey: Record<string, string[]>;
  /** group key → use per-visit amounts instead of full ledger on one sibling */
  useVisitShareByKey: Record<string, boolean>;
};

function trimSharedKeyPart(raw: unknown): string {
  return String(raw || '').trim();
}

/**
 * Candidate key for true multi-day / package shared charges.
 * Only `group_booking_id` — never PaymentIntent or PAY alone.
 * Reschedule chains reuse the same PI and must not share this key.
 */
export function getSharedPaymentCandidateKey(
  apt: Pick<
    RevenueAppointment,
    'group_booking_id' | 'payment_intent_id' | 'payment_reference_id'
  >
): string | null {
  const groupId = trimSharedKeyPart(apt.group_booking_id);
  if (groupId) return `group:${groupId}`;
  return null;
}

/**
 * Build shared-payment maps from the appointment catalog in view.
 * Only multi-day / package groups (`group_booking_id` with 2+ members).
 * Single-visit and reschedule-chain rows stay on the normal ledger path.
 */
export function buildSharedPaymentMaps(
  appointments: RevenueAppointment[]
): SharedPaymentMaps {
  const buckets = new Map<string, string[]>();
  const byId = new Map<string, RevenueAppointment>();

  for (const apt of appointments || []) {
    if (!apt?.id) continue;
    byId.set(apt.id, apt);
    const key = getSharedPaymentCandidateKey(apt);
    if (!key) continue;
    const list = buckets.get(key) || [];
    list.push(apt.id);
    buckets.set(key, list);
  }

  const groupKeyById: Record<string, string> = {};
  const membersByKey: Record<string, string[]> = {};
  const useVisitShareByKey: Record<string, boolean> = {};

  for (const [key, ids] of buckets) {
    const unique = [...new Set(ids)];
    if (unique.length < 2) continue;
    membersByKey[key] = unique;
    let positiveTotals = 0;
    for (const id of unique) {
      groupKeyById[id] = key;
      if (Number(byId.get(id)?.total_amount || 0) > 0.009) positiveTotals += 1;
    }
    // 2+ visits with real amounts → count each visit once (never ledger + sibling amount).
    useVisitShareByKey[key] = positiveTotals >= 2;
  }

  return { groupKeyById, membersByKey, useVisitShareByKey };
}

export function usesSharedVisitShareRevenue(
  appointmentId: string,
  sharedMaps?: SharedPaymentMaps | null
): boolean {
  if (!sharedMaps) return false;
  const key = sharedMaps.groupKeyById[appointmentId];
  if (!key) return false;
  return Boolean(sharedMaps.useVisitShareByKey[key]);
}

export type PaymentTx = {
  appointment_id: string;
  payment_type?: string | null;
  direction?: string | null;
  amount_usd?: number | null;
  /** outstanding | collected | waived — legacy null/undefined treated as collected */
  collection_status?: string | null;
};

export type TxTotals = {
  charged: number;
  refunded: number;
};

export type PolicyFeeCollectionSums = {
  outstandingUsd: number;
  collectedUsd: number;
  waivedUsd: number;
};

const POLICY_FEE_TYPES = new Set(['reschedule_fee', 'cancellation_fee', 'missed_fee']);

function normalizeCollectionStatus(raw: unknown): 'outstanding' | 'collected' | 'waived' {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'outstanding') return 'outstanding';
  if (s === 'waived') return 'waived';
  // Missing status = historical settled ledger row
  return 'collected';
}

export function isPolicyFeeCharge(tx: Pick<PaymentTx, 'payment_type' | 'direction'>): boolean {
  return (
    tx.direction === 'charge' && POLICY_FEE_TYPES.has(String(tx.payment_type || ''))
  );
}

/** Sum cancel/reschedule policy fees by collection_status (cash outstanding dues). */
export function sumPolicyFeesByCollection(
  txs: Array<Pick<PaymentTx, 'payment_type' | 'direction' | 'amount_usd' | 'collection_status'>>
): PolicyFeeCollectionSums {
  let outstandingUsd = 0;
  let collectedUsd = 0;
  let waivedUsd = 0;
  for (const tx of txs || []) {
    if (!isPolicyFeeCharge(tx)) continue;
    const amount = Math.abs(Number(tx.amount_usd || 0));
    if (amount <= 0.009) continue;
    const status = normalizeCollectionStatus(tx.collection_status);
    if (status === 'outstanding') outstandingUsd += amount;
    else if (status === 'waived') waivedUsd += amount;
    else collectedUsd += amount;
  }
  return {
    outstandingUsd: Math.round(outstandingUsd * 100) / 100,
    collectedUsd: Math.round(collectedUsd * 100) / 100,
    waivedUsd: Math.round(waivedUsd * 100) / 100,
  };
}

export function sumPolicyFeesForAppointment(
  appointmentId: string,
  paymentTransactionsMap: Record<string, PaymentTx[]>
): PolicyFeeCollectionSums {
  return sumPolicyFeesByCollection(paymentTransactionsMap[appointmentId] || []);
}

export type RescheduleMaps = {
  sourceToTarget: Record<string, string>;
  targetToSource: Record<string, string>;
};

export function buildTxTotalsMap(txs: PaymentTx[]): Record<string, TxTotals> {
  const map: Record<string, TxTotals> = {};
  txs.forEach((tx) => {
    const id = tx.appointment_id;
    if (!id) return;
    if (!map[id]) map[id] = { charged: 0, refunded: 0 };
    if (tx.direction === 'charge' && tx.payment_type === 'booking_charge') {
      map[id].charged += Number(tx.amount_usd || 0);
    }
    // Policy fees count toward charged/revenue only when collected (not outstanding/waived).
    if (
      tx.direction === 'charge' &&
      (tx.payment_type === 'reschedule_fee' ||
        tx.payment_type === 'cancellation_fee' ||
        tx.payment_type === 'missed_fee') &&
      normalizeCollectionStatus(tx.collection_status) === 'collected'
    ) {
      map[id].charged += Number(tx.amount_usd || 0);
    }
    if (tx.direction === 'refund') {
      map[id].refunded += Number(tx.amount_usd || 0);
    }
  });
  return map;
}

/**
 * Collected cancel/reschedule fees on appointments that are not visit-revenue-eligible
 * (e.g. cancelled cash with dues later collected) must still count in Total Revenue.
 */
export function getCollectedPolicyFeesOutsideVisitRevenue(
  appointments: RevenueAppointment[],
  paymentTransactionsMap: Record<string, PaymentTx[]>,
  totalsMap: Record<string, TxTotals>,
  maps: RescheduleMaps,
  sharedMaps?: SharedPaymentMaps | null,
  reportingFx?: ReportingFx | null
): number {
  return buildTotalRevenueLedger(
    appointments,
    paymentTransactionsMap,
    totalsMap,
    maps,
    sharedMaps,
    reportingFx
  ).collectedFeesUsd;
}

/** One line that contributes to Payments → Total Revenue. */
export type TotalRevenueLedgerItem = {
  appointmentId: string;
  /** Visit collection already includes any fees absorbed in charged totals. */
  kind: 'visit_collection' | 'collected_fee';
  amountUsd: number;
};

export type TotalRevenueLedger = {
  items: TotalRevenueLedgerItem[];
  visitCollectionsUsd: number;
  collectedFeesUsd: number;
  totalUsd: number;
};

/**
 * Exact itemized ledger behind Total Revenue.
 * Same rules as visit revenue + collected fees outside visits — no double count.
 */
export function buildTotalRevenueLedger(
  appointments: RevenueAppointment[],
  paymentTransactionsMap: Record<string, PaymentTx[]>,
  totalsMap: Record<string, TxTotals>,
  maps: RescheduleMaps,
  sharedMaps?: SharedPaymentMaps | null,
  /** All-Branches only: convert each branch-local amount into HQ reporting currency. */
  reportingFx?: ReportingFx | null
): TotalRevenueLedger {
  const items: TotalRevenueLedgerItem[] = [];
  let visitCollectionsUsd = 0;
  let collectedFeesUsd = 0;

  for (const apt of appointments || []) {
    if (!apt?.id || isRescheduleSource(apt.id, maps)) continue;

    const visitRevenue = getRevenueAmountForAppointment(
      apt,
      totalsMap,
      maps,
      sharedMaps,
      reportingFx
    );
    if (visitRevenue > 0.009) {
      const amountUsd = Math.round(visitRevenue * 100) / 100;
      items.push({
        appointmentId: apt.id,
        kind: 'visit_collection',
        amountUsd,
      });
      visitCollectionsUsd += amountUsd;
      continue;
    }

    const fees = sumPolicyFeesForAppointment(apt.id, paymentTransactionsMap);
    if (fees.collectedUsd > 0.009) {
      const amountUsd =
        Math.round(applyReportingFx(fees.collectedUsd, apt.salon_id, reportingFx) * 100) / 100;
      items.push({
        appointmentId: apt.id,
        kind: 'collected_fee',
        amountUsd,
      });
      collectedFeesUsd += amountUsd;
    }
  }

  visitCollectionsUsd = Math.round(visitCollectionsUsd * 100) / 100;
  collectedFeesUsd = Math.round(collectedFeesUsd * 100) / 100;
  items.sort((a, b) => b.amountUsd - a.amountUsd);
  return {
    items,
    visitCollectionsUsd,
    collectedFeesUsd,
    totalUsd: Math.round((visitCollectionsUsd + collectedFeesUsd) * 100) / 100,
  };
}

export function buildRescheduleMaps(appointments: RevenueAppointment[]): RescheduleMaps {
  const sourceToTarget: Record<string, string> = {};
  const targetToSource: Record<string, string> = {};

  appointments.forEach((apt) => {
    const hints = getRescheduleHints(apt);
    if (isRescheduleTargetAppointment(apt.notes, hints)) {
      const sourceId = getRescheduledFromId(apt.notes, hints);
      if (sourceId) {
        sourceToTarget[sourceId] = apt.id;
        targetToSource[apt.id] = sourceId;
      }
    }
    if (apt.rescheduled_to_id) {
      const targetId = String(apt.rescheduled_to_id).trim();
      if (targetId) {
        sourceToTarget[apt.id] = targetId;
        targetToSource[targetId] = apt.id;
      }
    }
  });

  return { sourceToTarget, targetToSource };
}

export function isRescheduleSource(appointmentId: string, maps: RescheduleMaps): boolean {
  return appointmentId in maps.sourceToTarget;
}

/**
 * Walk back through every reschedule ancestor (C → B → A).
 * Includes `appointmentId` itself. Safe for non-rescheduled rows (returns [id]).
 */
export function collectRescheduleChainIds(
  appointmentId: string,
  targetToSource: Record<string, string>
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  let current: string | undefined = appointmentId;
  while (current && !seen.has(current)) {
    seen.add(current);
    ids.push(current);
    current = targetToSource[current];
  }
  return ids;
}

/** Payment rows for this appointment plus every reschedule ancestor. */
export function collectChainPaymentRecords<T>(
  appointmentId: string,
  targetToSource: Record<string, string>,
  paymentTransactionsMap: Record<string, T[]>
): T[] {
  return collectRescheduleChainIds(appointmentId, targetToSource).flatMap(
    (id) => paymentTransactionsMap[id] || []
  );
}

/** Sum charges + refunds across the full reschedule chain (tip keeps full history). */
export function resolveEffectiveTxTotals(
  apt: RevenueAppointment,
  totalsMap: Record<string, TxTotals>,
  maps: RescheduleMaps
): TxTotals {
  const chainIds = collectRescheduleChainIds(apt.id, maps.targetToSource);
  let charged = 0;
  let refunded = 0;
  for (const id of chainIds) {
    const tx = totalsMap[id] || { charged: 0, refunded: 0 };
    charged += tx.charged;
    refunded += tx.refunded;
  }
  return { charged, refunded };
}

/**
 * Shared multi-day revenue for one visit row.
 * Base is always this visit's total_amount (never the full shared PI charge).
 * If this visit has refunds, revenue = Salon keeps (visit amount − visit refunds).
 */
function getSharedVisitShareRevenueAmount(
  visitAmount: number,
  tx: TxTotals
): number {
  const amount = Number(visitAmount || 0);
  if (amount <= 0) return 0;
  const refunded = Number(tx.refunded || 0);
  if (refunded > 0.009) {
    return Math.max(0, amount - refunded);
  }
  return amount;
}

export function getRevenueAmountForAppointment(
  apt: RevenueAppointment,
  totalsMap: Record<string, TxTotals>,
  maps: RescheduleMaps,
  sharedMaps?: SharedPaymentMaps | null,
  /** All-Branches only — omit for single-branch (no FX). */
  reportingFx?: ReportingFx | null
): number {
  if (isRescheduleSource(apt.id, maps)) return 0;

  const status = apt.status || null;
  const dbPaymentStatus = apt.payment_status || null;
  const paymentMethod = (apt.payment_method || 'cash').toLowerCase();
  const totalAmount = Number(apt.total_amount || 0);
  const paymentState = derivePaymentState(status, dbPaymentStatus, paymentMethod);
  const visitShare = usesSharedVisitShareRevenue(apt.id, sharedMaps);
  const tx = resolveEffectiveTxTotals(apt, totalsMap, maps);

  let local = 0;

  // For COLLECTED and PARTIALLY_REFUNDED, always count net retained amount.
  if (isRevenueEligible(paymentState)) {
    // Shared multi-day: count each visit once; subtract that visit's refunds when present.
    // Never use the full group ledger on one sibling (that double-counts).
    if (visitShare) {
      local = getSharedVisitShareRevenueAmount(totalAmount, tx);
    } else if (tx.charged > 0) {
      local = Math.max(0, tx.charged - tx.refunded);
    } else {
      local = totalAmount > 0 ? totalAmount : 0;
    }
    return applyReportingFx(local, apt.salon_id, reportingFx);
  }

  // Special case: DB stores 'refunded' even when only a PARTIAL refund was issued
  // (e.g. a 50% cancellation policy keeps half). Check actual transaction records —
  // if charged > refunded > 0, the salon retained the difference, which IS revenue.
  if (paymentState === 'REFUNDED') {
    if (visitShare) {
      // Visit-scoped retain only when this visit has refunds (partial keep).
      // No visit refund rows → fully gone / nothing to attribute here.
      if (tx.refunded <= 0.009) return 0;
      local = getSharedVisitShareRevenueAmount(totalAmount, tx);
      return applyReportingFx(local, apt.salon_id, reportingFx);
    }
    // Group ledger lives on one visit — only that row can report retained revenue.
    if (tx.charged > 0 && tx.refunded > 0 && tx.refunded < tx.charged) {
      local = Math.max(0, tx.charged - tx.refunded);
      return applyReportingFx(local, apt.salon_id, reportingFx);
    }
    // Fully refunded (or no tx data): salon keeps nothing
    return 0;
  }

  return 0;
}

export function getRefundAmountForAppointment(
  apt: RevenueAppointment,
  totalsMap: Record<string, TxTotals>,
  maps: RescheduleMaps,
  sharedMaps?: SharedPaymentMaps | null,
  reportingFx?: ReportingFx | null
): number {
  if (isRescheduleSource(apt.id, maps)) return 0;

  const status = apt.status || null;
  const dbPaymentStatus = apt.payment_status || null;
  const paymentMethod = (apt.payment_method || 'cash').toLowerCase();
  const totalAmount = Number(apt.total_amount || 0);
  const paymentState = derivePaymentState(status, dbPaymentStatus, paymentMethod);
  if (paymentState !== 'REFUNDED' && paymentState !== 'PARTIALLY_REFUNDED') return 0;

  const tx = resolveEffectiveTxTotals(apt, totalsMap, maps);
  let local = 0;
  if (tx.refunded > 0) local = tx.refunded;
  else if (tx.charged > 0) local = tx.charged;
  else if (usesSharedVisitShareRevenue(apt.id, sharedMaps) && tx.charged <= 0) {
    // Shared multi-day: refund ledger is on the charged visit — don't invent
    // a full visit-amount refund on siblings with no ledger rows.
    return 0;
  } else {
    local = totalAmount;
  }
  return applyReportingFx(local, apt.salon_id, reportingFx);
}

export type PaymentLedgerSummary = {
  bookingCharge: number;
  rescheduleFee: number;
  /** Collected or legacy reschedule/cancel fees (settled). */
  outstandingDues: number;
  totalPaid: number;
  totalRefunded: number;
  cancellationRetained: number;
  adminKeeps: number;
  hasRefund: boolean;
  hasRescheduleFee: boolean;
  hasOutstandingDues: boolean;
};

function roundMoney2(n: number): number {
  return Number((Number(n) || 0).toFixed(2));
}

/** Ledger math for a flat list of payment rows (chain or single visit). */
export function summarizePaymentLedger(
  records: Array<{
    payment_type?: string | null;
    direction?: string | null;
    amount_usd?: number | null;
    collection_status?: string | null;
  }>
): PaymentLedgerSummary {
  let bookingCharge = 0;
  let rescheduleFee = 0;
  let outstandingDues = 0;
  let totalRefunded = 0;
  let cancellationRetained = 0;

  for (const p of records || []) {
    const amount = Math.abs(Number(p.amount_usd || 0));
    if (p.direction === 'charge' && p.payment_type === 'booking_charge') {
      bookingCharge += amount;
    } else if (p.direction === 'charge' && p.payment_type === 'reschedule_fee') {
      if (normalizeCollectionStatus(p.collection_status) === 'outstanding') {
        outstandingDues += amount;
      } else if (normalizeCollectionStatus(p.collection_status) !== 'waived') {
        rescheduleFee += amount;
      }
    } else if (
      p.direction === 'charge' &&
      (p.payment_type === 'cancellation_fee' || p.payment_type === 'missed_fee')
    ) {
      if (normalizeCollectionStatus(p.collection_status) === 'outstanding') {
        outstandingDues += amount;
      } else if (normalizeCollectionStatus(p.collection_status) === 'collected') {
        // Card retain or cash dues later collected — settled fee.
        cancellationRetained += amount;
      }
      // waived: ignore for paid/unpaid display totals
    } else if (p.direction === 'refund') {
      totalRefunded += amount;
    }
  }

  let totalPaid = roundMoney2(bookingCharge + rescheduleFee);
  // Some cancel flows store refund + retained fee without a booking_charge row
  // (e.g. per-day multi-day cancel). Reconstruct paid so Salon Keeps is not negative.
  if (totalPaid <= 0.009 && (totalRefunded > 0.009 || cancellationRetained > 0.009)) {
    totalPaid = roundMoney2(totalRefunded + cancellationRetained);
  }
  const adminKeeps = roundMoney2(totalPaid - totalRefunded);

  return {
    bookingCharge: roundMoney2(bookingCharge),
    rescheduleFee: roundMoney2(rescheduleFee),
    outstandingDues: roundMoney2(outstandingDues),
    totalPaid,
    totalRefunded: roundMoney2(totalRefunded),
    cancellationRetained: roundMoney2(cancellationRetained),
    adminKeeps,
    hasRefund: totalRefunded > 0.009,
    hasRescheduleFee: rescheduleFee > 0.009,
    hasOutstandingDues: outstandingDues > 0.009,
  };
}

/**
 * Per-day multi-day visit tab: refund / fee / salon keeps vs THIS visit amount.
 * Never use the full shared booking_charge as "paid" for a single cancelled day.
 */
export function summarizeSharedMultiDayVisitPayment(opts: {
  visitAmountUsd: number;
  visitPayments: Array<{
    payment_type?: string | null;
    direction?: string | null;
    amount_usd?: number | null;
  }>;
}): PaymentLedgerSummary {
  const visitAmount = roundMoney2(opts.visitAmountUsd);
  const visitLedger = summarizePaymentLedger(opts.visitPayments || []);

  // Paid allocation for this day = visit quote (siblings share one PI / booking_charge).
  let totalPaid = visitAmount;
  if (totalPaid <= 0.009 && visitLedger.totalPaid > 0.009) {
    totalPaid = visitLedger.totalPaid;
  }

  const totalRefunded = visitLedger.totalRefunded;
  const cancellationRetained =
    visitLedger.cancellationRetained > 0.009
      ? visitLedger.cancellationRetained
      : totalRefunded > 0.009 && totalPaid > totalRefunded
        ? roundMoney2(totalPaid - totalRefunded)
        : 0;
  const adminKeeps = roundMoney2(Math.max(0, totalPaid - totalRefunded));

  return {
    bookingCharge: totalPaid,
    rescheduleFee: visitLedger.rescheduleFee,
    outstandingDues: visitLedger.outstandingDues,
    totalPaid,
    totalRefunded,
    cancellationRetained,
    adminKeeps,
    hasRefund: totalRefunded > 0.009,
    hasRescheduleFee: visitLedger.rescheduleFee > 0.009,
    hasOutstandingDues: visitLedger.hasOutstandingDues,
  };
}

export function summarizePaymentChain(
  appointmentId: string,
  targetToSource: Record<string, string>,
  paymentTransactionsMap: Record<string, PaymentTx[]>
): PaymentLedgerSummary {
  return summarizePaymentLedger(
    collectChainPaymentRecords(appointmentId, targetToSource, paymentTransactionsMap)
  );
}

/** All chain ancestor IDs (including seeds) for payment fetches. */
export function expandPaymentLookupIds(
  seedIds: string[],
  maps: RescheduleMaps
): string[] {
  const out = new Set<string>();
  for (const seed of seedIds) {
    if (!seed) continue;
    for (const id of collectRescheduleChainIds(seed, maps.targetToSource)) {
      out.add(id);
    }
  }
  return [...out];
}

/** Booking line settlement for Amount column (Paid / Due / Voided). */
export type BookingSettlement = 'paid' | 'due' | 'voided' | 'none';

/**
 * Amount column fee lines:
 * - Typed collected fees: `rescheduleFeePaid` / `cancellationFeePaid` / `missedFeePaid`
 * - Typed outstanding: `rescheduleFee` / `cancellationFee` / `missedFee`
 * - `paidDues` kept as legacy sum of collected policy fees
 * - `bookingSettlement` drives "Booking · Paid|Due" labels
 */
export type PaymentAmountBadgeMode =
  | { mode: 'reschedule-moved'; targetPaymentRefId: string | null; targetReferenceId: string | null }
  | {
      mode: 'reschedule';
      bookingCharge: number;
      bookingSettlement?: BookingSettlement;
      /** Outstanding reschedule fee */
      rescheduleFee: number;
      cancellationFee?: number;
      missedFee?: number;
      rescheduleFeePaid?: number;
      cancellationFeePaid?: number;
      missedFeePaid?: number;
      paidDues?: number;
      outstandingDues?: number;
    }
  | {
      mode: 'breakdown';
      bookingCharge: number;
      bookingSettlement?: BookingSettlement;
      rescheduleFee: number;
      cancellationFee?: number;
      missedFee?: number;
      rescheduleFeePaid?: number;
      cancellationFeePaid?: number;
      missedFeePaid?: number;
      paidDues?: number;
      outstandingDues?: number;
      totalRefunded: number;
      adminKeeps: number;
      /** List label for the charge line (Visit vs Booking). */
      chargeLabel?: string;
    }
  | {
      mode: 'single';
      totalAmount: number;
      bookingSettlement?: BookingSettlement;
      rescheduleFee?: number;
      cancellationFee?: number;
      missedFee?: number;
      rescheduleFeePaid?: number;
      cancellationFeePaid?: number;
      missedFeePaid?: number;
      paidDues?: number;
      outstandingDues?: number;
      /** Alias of paidDues for older call sites. */
      collectedDues?: number;
    };

function resolveBookingSettlement(
  apt: RevenueAppointment,
  displayBookingUsd: number,
  ledgerBookingChargeUsd: number
): BookingSettlement {
  if (displayBookingUsd <= 0.009) return 'none';
  const paymentState = derivePaymentState(
    apt.status || null,
    apt.payment_status || null,
    apt.payment_method || 'cash'
  );
  if (
    paymentState === 'VOIDED' ||
    paymentState === 'NO_PAYMENT_REQUIRED' ||
    paymentState === 'REFUNDED'
  ) {
    return 'voided';
  }
  if (paymentState === 'COLLECTED' || paymentState === 'PARTIALLY_REFUNDED') {
    return 'paid';
  }
  if (ledgerBookingChargeUsd > 0.009) return 'paid';
  return 'due';
}

/** True when Amount column should render PaymentAmountBadges (not a plain money cell). */
export function paymentBadgesNeedStack(badges: PaymentAmountBadgeMode): boolean {
  if (badges.mode !== 'single') return true;
  const paid =
    (badges as { paidDues?: number; collectedDues?: number }).paidDues ||
    (badges as { collectedDues?: number }).collectedDues ||
    0;
  const typedPaid =
    Number((badges as { rescheduleFeePaid?: number }).rescheduleFeePaid || 0) +
    Number((badges as { cancellationFeePaid?: number }).cancellationFeePaid || 0) +
    Number((badges as { missedFeePaid?: number }).missedFeePaid || 0);
  const settlement = (badges as { bookingSettlement?: BookingSettlement }).bookingSettlement;
  // Show Paid/Due labels whenever settlement is known or any fee lines exist.
  if (settlement === 'paid' || settlement === 'due' || settlement === 'voided') {
    return (
      paid > 0.009 ||
      typedPaid > 0.009 ||
      (badges.outstandingDues || 0) > 0.009 ||
      (badges.rescheduleFee || 0) > 0.009 ||
      (badges.cancellationFee || 0) > 0.009 ||
      (badges.missedFee || 0) > 0.009 ||
      Number(badges.totalAmount || 0) > 0.009
    );
  }
  return (
    paid > 0.009 ||
    typedPaid > 0.009 ||
    (badges.outstandingDues || 0) > 0.009 ||
    (badges.rescheduleFee || 0) > 0.009 ||
    (badges.cancellationFee || 0) > 0.009 ||
    (badges.missedFee || 0) > 0.009
  );
}

/**
 * Amount column must show the visit/booking quote even when only a policy fee
 * has been charged so far (cash booking still unpaid).
 */
export function resolveDisplayBookingCharge(
  visitAmountUsd: number,
  ledgerBookingChargeUsd: number
): number {
  const ledger = Number(ledgerBookingChargeUsd || 0);
  if (ledger > 0.009) return roundMoney2(ledger);
  const visit = Number(visitAmountUsd || 0);
  return visit > 0.009 ? roundMoney2(visit) : 0;
}

/** Typed policy-fee sums for Amount / details labels (reschedule / cancel / missed). */
export function sumPolicyFeesByType(
  txs: Array<Pick<PaymentTx, 'payment_type' | 'direction' | 'amount_usd' | 'collection_status'>>
): {
  rescheduleCollected: number;
  rescheduleOutstanding: number;
  cancellationCollected: number;
  cancellationOutstanding: number;
  missedCollected: number;
  missedOutstanding: number;
} {
  let rescheduleCollected = 0;
  let rescheduleOutstanding = 0;
  let cancellationCollected = 0;
  let cancellationOutstanding = 0;
  let missedCollected = 0;
  let missedOutstanding = 0;

  for (const tx of txs || []) {
    if (!isPolicyFeeCharge(tx)) continue;
    const amount = Math.abs(Number(tx.amount_usd || 0));
    if (amount <= 0.009) continue;
    const status = normalizeCollectionStatus(tx.collection_status);
    if (status === 'waived') continue;
    const type = String(tx.payment_type || '');
    if (type === 'reschedule_fee') {
      if (status === 'outstanding') rescheduleOutstanding += amount;
      else rescheduleCollected += amount;
    } else if (type === 'cancellation_fee') {
      if (status === 'outstanding') cancellationOutstanding += amount;
      else cancellationCollected += amount;
    } else if (type === 'missed_fee') {
      if (status === 'outstanding') missedOutstanding += amount;
      else missedCollected += amount;
    }
  }

  return {
    rescheduleCollected: roundMoney2(rescheduleCollected),
    rescheduleOutstanding: roundMoney2(rescheduleOutstanding),
    cancellationCollected: roundMoney2(cancellationCollected),
    cancellationOutstanding: roundMoney2(cancellationOutstanding),
    missedCollected: roundMoney2(missedCollected),
    missedOutstanding: roundMoney2(missedOutstanding),
  };
}

/**
 * Self-explanatory amount badges for list rows.
 * Never uses "Fee = booking − refund" as a primary label.
 * Always pairs booking/visit amount with any policy fees on the chain.
 * `rescheduledToMeta` is keyed by **source** appointment id.
 */
export function getPaymentAmountBadges(
  apt: RevenueAppointment & {
    notes?: string | null;
    status?: string | null;
    total_amount?: number | null;
    offer_id?: string | null;
  },
  paymentTransactionsMap: Record<string, PaymentTx[]>,
  maps: RescheduleMaps,
  rescheduledToMeta?: Record<
    string,
    { paymentReferenceId?: string | null; referenceId?: string | null }
  >
): PaymentAmountBadgeMode {
  const notes = (apt.notes || '') as string;
  const apptStatus = (apt.status || '') as string;
  const hints = getRescheduleHints(apt);
  const sourceMeta = rescheduledToMeta?.[apt.id];

  const isMovedSource =
    Boolean(maps.sourceToTarget[apt.id]) ||
    Boolean(sourceMeta) ||
    (isRescheduleSourceAppointment(notes, apptStatus, hints) &&
      !isRescheduleTargetAppointment(notes, hints));

  if (isMovedSource) {
    return {
      mode: 'reschedule-moved',
      targetPaymentRefId: sourceMeta?.paymentReferenceId ?? null,
      targetReferenceId: sourceMeta?.referenceId ?? null,
    };
  }

  const summary = summarizePaymentChain(apt.id, maps.targetToSource, paymentTransactionsMap);
  const visitAmount = Number(apt.total_amount || 0);
  const ownPayments = paymentTransactionsMap[apt.id] || [];
  const chainPayments = collectChainPaymentRecords(
    apt.id,
    maps.targetToSource,
    paymentTransactionsMap
  );
  const feeTypes = sumPolicyFeesByType(chainPayments);
  const displayBooking = resolveDisplayBookingCharge(visitAmount, summary.bookingCharge);
  /** Collected policy fees → legacy Paid pool + typed Paid lines. */
  const paidDues = roundMoney2(
    feeTypes.rescheduleCollected +
      feeTypes.cancellationCollected +
      feeTypes.missedCollected
  );
  const outstandingReschedule = feeTypes.rescheduleOutstanding;
  const outstandingCancellation = feeTypes.cancellationOutstanding;
  const outstandingMissed = feeTypes.missedOutstanding;
  const outstandingDues = roundMoney2(
    outstandingReschedule + outstandingCancellation + outstandingMissed
  );
  const hasAnyPolicyFee = paidDues > 0.009 || outstandingDues > 0.009;
  const feeFields = {
    rescheduleFee: outstandingReschedule,
    cancellationFee: outstandingCancellation,
    missedFee: outstandingMissed,
    rescheduleFeePaid:
      feeTypes.rescheduleCollected > 0.009 ? feeTypes.rescheduleCollected : undefined,
    cancellationFeePaid:
      feeTypes.cancellationCollected > 0.009 ? feeTypes.cancellationCollected : undefined,
    missedFeePaid: feeTypes.missedCollected > 0.009 ? feeTypes.missedCollected : undefined,
    paidDues: paidDues > 0.009 ? paidDues : undefined,
    outstandingDues,
  };

  // Per-day multi-day: ledger booking_charge is the full shared PI — scope badges to visit.
  const sharedGroupChargeOnVisit =
    !String((apt as { offer_id?: string | null }).offer_id || '').trim() &&
    Boolean(String(apt.group_booking_id || '').trim()) &&
    visitAmount > 0.009 &&
    summary.bookingCharge > visitAmount + 0.05;

  if (summary.hasRefund || (sharedGroupChargeOnVisit && ownPayments.some((p) => p.direction === 'refund'))) {
    if (sharedGroupChargeOnVisit) {
      const scoped = summarizeSharedMultiDayVisitPayment({
        visitAmountUsd: visitAmount,
        visitPayments: ownPayments,
      });
      return {
        mode: 'breakdown',
        bookingCharge: scoped.bookingCharge,
        bookingSettlement: resolveBookingSettlement(apt, scoped.bookingCharge, scoped.bookingCharge),
        ...feeFields,
        outstandingDues: outstandingDues || scoped.outstandingDues,
        totalRefunded: scoped.totalRefunded,
        adminKeeps: scoped.adminKeeps,
        chargeLabel: 'Visit',
      };
    }
    {
      const bookingCharge = resolveDisplayBookingCharge(visitAmount, summary.bookingCharge);
      return {
        mode: 'breakdown',
        bookingCharge,
        bookingSettlement: resolveBookingSettlement(apt, bookingCharge, summary.bookingCharge),
        ...feeFields,
        totalRefunded: summary.totalRefunded,
        adminKeeps: summary.adminKeeps,
      };
    }
  }

  if (
    isRescheduleTargetAppointment(notes, hints) &&
    (displayBooking > 0.009 || hasAnyPolicyFee)
  ) {
    // Multi-day reschedule target: chain ledger is the FULL group PI ($19k), not this visit.
    // Always show this visit's amount (same as its sibling day rows) — permanently.
    if (sharedGroupChargeOnVisit) {
      if (hasAnyPolicyFee) {
        return {
          mode: 'breakdown',
          bookingCharge: visitAmount,
          bookingSettlement: resolveBookingSettlement(apt, visitAmount, summary.bookingCharge),
          ...feeFields,
          totalRefunded: 0,
          adminKeeps: visitAmount,
          chargeLabel: 'Visit',
        };
      }
      return {
        mode: 'single',
        totalAmount: visitAmount,
        bookingSettlement: resolveBookingSettlement(apt, visitAmount, summary.bookingCharge),
        ...feeFields,
      };
    }
    return {
      mode: 'reschedule',
      bookingCharge: displayBooking,
      bookingSettlement: resolveBookingSettlement(apt, displayBooking, summary.bookingCharge),
      ...feeFields,
    };
  }

  // Cancelled / voided visit with only outstanding or collected dues left to show.
  if (visitAmount <= 0.009 && hasAnyPolicyFee) {
    return {
      mode: 'single',
      totalAmount: 0,
      bookingSettlement: 'none' as const,
      ...feeFields,
      collectedDues: paidDues > 0.009 ? paidDues : undefined,
    };
  }

  // Normal booking: always show visit amount + any policy fees on the chain.
  return {
    mode: 'single',
    totalAmount: visitAmount,
    bookingSettlement: resolveBookingSettlement(apt, visitAmount, summary.bookingCharge),
    ...feeFields,
    collectedDues: paidDues > 0.009 ? paidDues : undefined,
  };
}
