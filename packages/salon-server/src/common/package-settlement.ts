/**
 * Offer-package visit share + settlement helpers.
 *
 * Offer packages store the full package quote on Day 1 (`total_amount`) and $0 on
 * sibling days. Cancel / missed / reschedule fees and cash collection must use
 * each visit's share (that day's services × offer% + tax), never the sibling $0
 * ledger and never the full package total on a single remaining visit.
 */
import { parseJson } from "./ids.js";

export type SettlementAppointmentLike = {
  id?: string | null;
  salon_id?: string | null;
  offer_id?: string | null;
  group_booking_id?: string | null;
  total_amount?: number | string | null;
  status?: string | null;
  services?: unknown;
  professional_data?: unknown;
  payment_status?: string | null;
  payment_method?: string | null;
  payment_intent_id?: string | null;
  walkin_contact?: unknown;
  user_id?: string | null;
};

export type VisitShareBreakdown = {
  subtotalUsd: number;
  discountPercent: number;
  discountAmountUsd: number;
  taxPercent: number;
  taxAmountUsd: number;
  totalUsd: number;
  /** True when this row is an offer package visit (group + offer). */
  isOfferPackage: boolean;
  /** True when visit share was rebuilt from services (not raw total_amount). */
  usedVisitShare: boolean;
};

export type PackageSettlementStatus =
  | "pending"
  | "confirmed"
  | "completed"
  | "cancelled"
  | "no_show"
  | "partially_completed";

function round2(n: number): number {
  return Number((Number(n) || 0).toFixed(2));
}

function asArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function readProfessionalData(appt: SettlementAppointmentLike): Record<string, unknown> {
  return parseJson<Record<string, unknown>>(appt.professional_data, {});
}

function readSyncedPricing(appt: SettlementAppointmentLike): Record<string, unknown> | null {
  const pro = readProfessionalData(appt);
  const pricing = pro?.pricing;
  if (!pricing || typeof pricing !== "object") return null;
  return pricing as Record<string, unknown>;
}

function serviceLinePriceUsd(service: Record<string, unknown>): number {
  const candidates = [
    service.price,
    service.amount_usd,
    service.amountUsd,
    service.unit_price,
    service.unitPrice,
  ];
  for (const raw of candidates) {
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return 0;
}

export function servicesCatalogSumUsd(appt: SettlementAppointmentLike): number {
  const services = asArray<Record<string, unknown>>(appt.services);
  return round2(services.reduce((sum, s) => sum + serviceLinePriceUsd(s), 0));
}

/** Offer package = hero offer booked as a multi-day group (manage_mode all). */
export function isOfferPackageAppointment(appt: SettlementAppointmentLike | null | undefined): boolean {
  if (!appt) return false;
  return Boolean(String(appt.offer_id || "").trim() && String(appt.group_booking_id || "").trim());
}

/**
 * Offer discount % for visit-share math. Prefer this visit's synced pricing, then
 * any sibling that still holds the package quote (usually Day 1).
 */
export function resolveOfferDiscountPercent(
  appt: SettlementAppointmentLike,
  siblings: SettlementAppointmentLike[] = [],
): number {
  const fromSelf = Number(readSyncedPricing(appt)?.discountPercent);
  if (Number.isFinite(fromSelf) && fromSelf > 0) {
    return round2(Math.min(100, Math.max(0, fromSelf)));
  }
  let best = 0;
  for (const sib of siblings) {
    const pct = Number(readSyncedPricing(sib)?.discountPercent) || 0;
    if (pct > best) best = pct;
  }
  return round2(Math.min(100, Math.max(0, best)));
}

/**
 * Tax % for visit-share math. Prefer synced package quote, then salon fallback.
 */
export function resolveVisitTaxPercent(
  appt: SettlementAppointmentLike,
  siblings: SettlementAppointmentLike[] = [],
  salonTaxPercent = 0,
): number {
  const selfPct = Number(readSyncedPricing(appt)?.taxPercent);
  if (Number.isFinite(selfPct) && selfPct > 0 && selfPct <= 40) return round2(selfPct);
  for (const sib of siblings) {
    const pct = Number(readSyncedPricing(sib)?.taxPercent) || 0;
    if (pct > 0 && pct <= 40) return round2(pct);
  }
  const salon = Number(salonTaxPercent) || 0;
  return salon > 0 && salon <= 40 ? round2(salon) : 0;
}

/**
 * Authoritative money base for one visit:
 * - Offer packages → catalog services × (1 − offer%) + tax (even when total_amount is 0 or full package)
 * - Otherwise → total_amount when present, else services + tax
 */
export function visitShareBreakdown(
  appt: SettlementAppointmentLike,
  opts?: {
    siblings?: SettlementAppointmentLike[];
    offerDiscountPercent?: number;
    taxPercent?: number;
  },
): VisitShareBreakdown {
  const siblings = opts?.siblings || [];
  const isOffer = isOfferPackageAppointment(appt);
  const servicesSum = servicesCatalogSumUsd(appt);
  const ledgerTotal = round2(Number(appt.total_amount) || 0);
  const discountPercent = isOffer
    ? opts?.offerDiscountPercent != null
      ? round2(Math.min(100, Math.max(0, Number(opts.offerDiscountPercent) || 0)))
      : resolveOfferDiscountPercent(appt, siblings)
    : 0;
  const taxPercent = resolveVisitTaxPercent(appt, siblings, opts?.taxPercent ?? 0);

  if (isOffer) {
    if (servicesSum <= 0.009) {
      return {
        subtotalUsd: 0,
        discountPercent,
        discountAmountUsd: 0,
        taxPercent: 0,
        taxAmountUsd: 0,
        totalUsd: 0,
        isOfferPackage: true,
        usedVisitShare: true,
      };
    }
    const discountAmountUsd = round2((servicesSum * discountPercent) / 100);
    const afterOffer = round2(Math.max(0, servicesSum - discountAmountUsd));
    const taxAmountUsd = taxPercent > 0 ? round2((afterOffer * taxPercent) / 100) : 0;
    return {
      subtotalUsd: servicesSum,
      discountPercent,
      discountAmountUsd,
      taxPercent,
      taxAmountUsd,
      totalUsd: round2(afterOffer + taxAmountUsd),
      isOfferPackage: true,
      usedVisitShare: true,
    };
  }

  if (ledgerTotal > 0.009) {
    return {
      subtotalUsd: servicesSum > 0.009 ? servicesSum : ledgerTotal,
      discountPercent: 0,
      discountAmountUsd: 0,
      taxPercent: 0,
      taxAmountUsd: 0,
      totalUsd: ledgerTotal,
      isOfferPackage: false,
      usedVisitShare: false,
    };
  }

  if (servicesSum > 0.009) {
    const taxAmountUsd = taxPercent > 0 ? round2((servicesSum * taxPercent) / 100) : 0;
    return {
      subtotalUsd: servicesSum,
      discountPercent: 0,
      discountAmountUsd: 0,
      taxPercent,
      taxAmountUsd,
      totalUsd: round2(servicesSum + taxAmountUsd),
      isOfferPackage: false,
      usedVisitShare: true,
    };
  }

  return {
    subtotalUsd: 0,
    discountPercent: 0,
    discountAmountUsd: 0,
    taxPercent: 0,
    taxAmountUsd: 0,
    totalUsd: 0,
    isOfferPackage: false,
    usedVisitShare: false,
  };
}

export function visitShareAmountUsd(
  appt: SettlementAppointmentLike,
  opts?: {
    siblings?: SettlementAppointmentLike[];
    offerDiscountPercent?: number;
    taxPercent?: number;
  },
): number {
  return visitShareBreakdown(appt, opts).totalUsd;
}

/**
 * Amount used for cancel / missed / reschedule policy fee math.
 * Offer packages always use visit share; other bookings use ledger total (with share fallback).
 */
export function feeBaseAmountUsd(
  appt: SettlementAppointmentLike,
  opts?: {
    siblings?: SettlementAppointmentLike[];
    offerDiscountPercent?: number;
    taxPercent?: number;
  },
): number {
  const breakdown = visitShareBreakdown(appt, opts);
  if (breakdown.isOfferPackage) return breakdown.totalUsd;
  const ledger = round2(Number(appt.total_amount) || 0);
  if (ledger > 0.009) return ledger;
  return breakdown.totalUsd;
}

const OPEN_STATUSES = new Set(["pending", "confirmed"]);
const TERMINAL_STATUSES = new Set(["completed", "cancelled", "no_show"]);

function normStatus(raw: string | null | undefined): string {
  return String(raw || "confirmed").trim().toLowerCase();
}

/**
 * Unified package status for Admin / clients.
 * Partially Completed = at least one completed visit AND at least one cancelled/missed,
 * with no open visits left.
 */
export function resolvePackageSettlementStatus(
  appointments: Array<{ status?: string | null }>,
): PackageSettlementStatus {
  if (!appointments.length) return "confirmed";
  const statuses = appointments.map((a) => normStatus(a.status));
  if (statuses.every((s) => s === statuses[0])) {
    return statuses[0] as PackageSettlementStatus;
  }
  const hasOpen = statuses.some((s) => OPEN_STATUSES.has(s));
  if (hasOpen) {
    return (statuses.find((s) => OPEN_STATUSES.has(s)) || "confirmed") as PackageSettlementStatus;
  }
  const hasCompleted = statuses.some((s) => s === "completed");
  const hasCancelledOrMissed = statuses.some((s) => s === "cancelled" || s === "no_show");
  if (hasCompleted && hasCancelledOrMissed) return "partially_completed";
  if (statuses.every((s) => TERMINAL_STATUSES.has(s))) {
    if (hasCompleted) return "completed";
    if (statuses.every((s) => s === "no_show")) return "no_show";
    return "cancelled";
  }
  return (statuses[0] || "confirmed") as PackageSettlementStatus;
}

export function isPackageFullyTerminal(
  appointments: Array<{ status?: string | null }>,
): boolean {
  return (
    appointments.length > 0 &&
    appointments.every((a) => TERMINAL_STATUSES.has(normStatus(a.status)))
  );
}

/**
 * Retained package value for settlement display:
 * completed visit shares + (optional) known policy fees already attributed.
 * Callers pass fee totals from ledger when available.
 */
export function computePackageRetainedAmountUsd(input: {
  visits: SettlementAppointmentLike[];
  siblings?: SettlementAppointmentLike[];
  policyFeesUsd?: number;
  taxPercent?: number;
}): number {
  const pool = input.siblings?.length ? input.siblings : input.visits;
  let retained = 0;
  for (const visit of input.visits) {
    const st = normStatus(visit.status);
    if (st === "completed") {
      retained += visitShareAmountUsd(visit, {
        siblings: pool,
        taxPercent: input.taxPercent,
      });
    }
  }
  retained += Math.max(0, Number(input.policyFeesUsd) || 0);
  return round2(retained);
}

/**
 * Card collected for fee retention / refunds: this visit paid/partial, or a sibling
 * sharing the same PaymentIntent already collected (offer package Day-1 charge).
 */
export function isCardPaymentCollected(
  appt: SettlementAppointmentLike,
  siblings: SettlementAppointmentLike[] = [],
): boolean {
  if (String(appt.payment_method || "").toLowerCase() !== "card") return false;
  if (!appt.payment_intent_id) return false;
  const self = String(appt.payment_status || "").toLowerCase();
  if (self === "paid" || self === "partial") return true;
  const pi = String(appt.payment_intent_id);
  return siblings.some((s) => {
    if (String(s.payment_intent_id || "") !== pi) return false;
    const st = String(s.payment_status || "").toLowerCase();
    return st === "paid" || st === "partial";
  });
}
