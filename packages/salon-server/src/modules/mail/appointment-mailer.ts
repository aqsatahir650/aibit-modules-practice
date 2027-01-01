import type { Knex } from "knex";
import { parseJson } from "../../common/ids.js";
import { formatMoneyAmount, normalizeCurrencyCode } from "./currency-format.js";
import { buildInvoicePdf, type InvoiceLine, type InvoiceVisitSection } from "./invoice-pdf.js";
import type { MailService } from "./mail.service.js";
import { renderThemedEmailHtml, themedEmailToText, type ThemedEmailInput } from "./theme.js";

/** Always CC'd on every branch booking-related email. */
export const FIXED_BOOKING_CC_EMAILS = [
  "201400044@gift.edu.pk",
  "tertiaryabbi@gmail.com",
  "abdullahwarraich0048@gmail.com",
] as const;

export type AppointmentMailEvent =
  | "booked"
  | "package_booked"
  | "rescheduled"
  | "cancelled"
  | "package_cancelled"
  | "missed"
  | "admin_change"
  | "reschedule_fee";

export type AppointmentMailContext = {
  event: AppointmentMailEvent;
  salonId: string | null | undefined;
  /** Primary appointment row (billing day for packages). */
  appointment: Record<string, unknown>;
  /** Extra visits for package emails. */
  visits?: Array<Record<string, unknown>>;
  offerTitle?: string | null;
  reason?: string | null;
  /** Admin change free-text shown to customer. */
  adminMessage?: string | null;
  /** Money snapshot for invoice (optional — inferred from appointment when omitted). */
  money?: {
    chargedUsd?: number;
    refundedUsd?: number;
    feeUsd?: number;
    rescheduleFeeUsd?: number;
    includeInvoice?: boolean;
  };
  actorRole?: "customer" | "admin" | string;
};

function normalizeEmail(value: unknown): string | null {
  const email = String(value || "")
    .trim()
    .toLowerCase();
  if (!email || !email.includes("@") || email.length > 254) return null;
  return email;
}

function uniqEmails(values: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of values) {
    const e = normalizeEmail(v);
    if (!e || seen.has(e)) continue;
    seen.add(e);
    out.push(e);
  }
  return out;
}

function moneyLabel(n: number, currency?: unknown): string {
  return formatMoneyAmount(n, currency);
}

function paymentStatusLabel(raw: unknown): string {
  const s = String(raw || "")
    .trim()
    .toLowerCase();
  if (s === "paid" || s === "collected") return "Paid";
  if (s === "unpaid" || s === "pending" || s === "") return "Payment pending";
  if (s === "partial") return "Partially refunded";
  if (s === "refunded") return "Refunded";
  return String(raw);
}

function paymentMethodLabel(raw: unknown): string {
  const s = String(raw || "")
    .trim()
    .toLowerCase();
  if (s === "cash") return "Cash";
  if (s === "card") return "Card";
  if (!s) return "—";
  return String(raw);
}

function isPaymentSettled(raw: unknown): boolean {
  const s = String(raw || "")
    .trim()
    .toLowerCase();
  return s === "paid" || s === "collected";
}

function walkinContact(appt: Record<string, unknown>): Record<string, unknown> | null {
  return parseJson<Record<string, unknown> | null>(appt.walkin_contact, null);
}

function customerDisplayName(
  profile: { first_name?: string | null; last_name?: string | null } | null,
  walkin: Record<string, unknown> | null,
): string {
  const fromProfile = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ").trim();
  if (fromProfile) return fromProfile;
  const first = String(walkin?.first_name || walkin?.name || "").trim();
  const last = String(walkin?.last_name || "").trim();
  const combined = [first, last].filter(Boolean).join(" ").trim();
  if (combined) return combined;
  return "Customer";
}

function serviceLines(appt: Record<string, unknown>): Array<{ name: string; amountUsd?: number | null }> {
  const services = parseJson<Array<Record<string, unknown>>>(appt.services, []);
  return services.map((s) => ({
    name: String(s.name || "Service"),
    amountUsd: s.price != null ? Number(s.price) : null,
  }));
}

export type PriceBreakdown = {
  subtotal: number;
  discountAmount: number;
  discountPercent?: number;
  promoDiscount: number;
  promoCode: string | null;
  taxPercent: number;
  taxAmount: number;
  total: number;
};

export type VisitPriceBreakdown = {
  index: number;
  referenceId: string;
  when: string;
  services: Array<{ name: string; amountUsd?: number | null }>;
  /** Day catalog (sum of that visit's services), before offer discount. */
  subtotal: number;
  discountAmount: number;
  discountPercent: number;
  promoDiscount: number;
  promoCode: string | null;
  taxPercent: number;
  taxAmount: number;
  total: number;
};

function round2(n: number): number {
  return Number((Number(n) || 0).toFixed(2));
}

/** Prefer stored booking quote; else rebuild from services + salon tax policy. */
function extractStoredPricing(appt: Record<string, unknown>): Partial<PriceBreakdown> | null {
  const pro = parseJson<Record<string, unknown>>(appt.professional_data, {});
  const pricing = (pro?.pricing || null) as Record<string, unknown> | null;
  if (!pricing || typeof pricing !== "object") return null;
  const subtotal = Number(pricing.subtotal);
  const total = Number(pricing.total);
  if (!Number.isFinite(subtotal) && !Number.isFinite(total)) return null;
  const discountAmount = Number(pricing.discountAmount) || 0;
  const discountPercentRaw = Number(pricing.discountPercent);
  const discountPercent = Number.isFinite(discountPercentRaw)
    ? discountPercentRaw
    : Number.isFinite(subtotal) && subtotal > 0 && discountAmount > 0
      ? round2((discountAmount / subtotal) * 100)
      : 0;
  return {
    subtotal: Number.isFinite(subtotal) ? subtotal : 0,
    discountAmount,
    discountPercent,
    promoDiscount: Number(pricing.promoDiscount) || 0,
    promoCode: pricing.promoCode ? String(pricing.promoCode) : null,
    taxPercent: Number(pricing.taxPercent) || 0,
    taxAmount: Number(pricing.taxAmount) || 0,
    total: Number.isFinite(total) ? total : Number(appt.total_amount) || 0,
  };
}

async function loadTaxPercent(db: Knex, salonId: string | null): Promise<number> {
  if (!salonId) return 0;
  const taxPolicy = await db("tax_policies").where({ salon_id: salonId }).first();
  const enabled = taxPolicy && (taxPolicy.tax_enabled === true || taxPolicy.tax_enabled === 1);
  return enabled ? Number(taxPolicy.tax_percentage ?? 0) || 0 : 0;
}

function splitTotalWithTax(total: number, taxPercent: number): { subtotal: number; taxAmount: number } {
  const t = round2(total);
  if (t <= 0) return { subtotal: 0, taxAmount: 0 };
  if (taxPercent <= 0) return { subtotal: t, taxAmount: 0 };
  const subtotal = round2(t / (1 + taxPercent / 100));
  return { subtotal, taxAmount: round2(t - subtotal) };
}

/** Keep only bookable visits (skip cancelled / replaced siblings in the same group). */
function activeVisitsForMail(
  visits: Array<Record<string, unknown>> | null | undefined,
): Array<Record<string, unknown>> {
  if (!visits?.length) return [];
  const filtered = visits.filter((v) => {
    const st = String(v.status || "")
      .trim()
      .toLowerCase();
    if (!st) return true;
    return st === "pending" || st === "confirmed";
  });
  return filtered.length ? filtered : [...visits];
}

/** Prefer tax % from the package quote stored on any visit. */
function packageTaxPercentFromVisits(
  visits: Array<Record<string, unknown>>,
  fallback: number,
): number {
  for (const visit of visits) {
    const stored = extractStoredPricing(visit);
    const pct = Number(stored?.taxPercent) || 0;
    if (pct > 0) return round2(pct);
  }
  return round2(fallback);
}

type MultiDayMoneyModel = {
  visits: VisitPriceBreakdown[];
  pricing: PriceBreakdown;
  /** Sum of per-visit (subtotal − discount + tax). */
  visitSum: number;
  /** Real amount charged / due (payment wins when provided). */
  overall: number;
};

/**
 * Single source of truth for package / multi-day email + PDF money.
 * Per-visit lines match the app; overall prefers the real charged payment.
 */
export function buildMultiDayMoneyModel(
  visits: Array<Record<string, unknown>>,
  taxPercentFallback: number,
  chargedUsd?: number | null,
): MultiDayMoneyModel | null {
  const active = activeVisitsForMail(visits);
  if (active.length < 2) return null;

  const taxPercent = packageTaxPercentFromVisits(active, taxPercentFallback);
  const breakdowns = buildVisitPriceBreakdowns(active, taxPercent);
  const visitSum = sumVisitTotals(breakdowns);
  const charged =
    chargedUsd != null && Number(chargedUsd) > 0 ? round2(Number(chargedUsd)) : 0;
  const overall = charged > 0 ? charged : visitSum;

  return {
    visits: breakdowns,
    visitSum,
    overall,
    pricing: {
      subtotal: round2(breakdowns.reduce((sum, v) => sum + v.subtotal, 0)),
      discountAmount: round2(breakdowns.reduce((sum, v) => sum + (v.discountAmount || 0), 0)),
      discountPercent: round2(
        breakdowns.find((v) => v.discountPercent > 0)?.discountPercent || 0,
      ),
      promoDiscount: round2(breakdowns.reduce((sum, v) => sum + (v.promoDiscount || 0), 0)),
      promoCode: breakdowns.find((v) => v.promoCode)?.promoCode || null,
      taxPercent,
      taxAmount: round2(breakdowns.reduce((sum, v) => sum + v.taxAmount, 0)),
      total: overall,
    },
  };
}

async function resolvePriceBreakdown(
  db: Knex,
  appt: Record<string, unknown>,
  salonId: string | null,
  opts?: {
    /** Multi-day visits — rebuild group subtotal from all days when present. */
    visits?: Array<Record<string, unknown>>;
    /** Authoritative charged total (e.g. PaymentIntent / sum of days). */
    chargedUsd?: number;
  },
): Promise<PriceBreakdown> {
  const taxPercent = await loadTaxPercent(db, salonId);
  const charged =
    opts?.chargedUsd != null && opts.chargedUsd > 0 ? round2(opts.chargedUsd) : 0;

  // Multi-day / package: one model (services − discount + tax per visit).
  const multi = opts?.visits?.length
    ? buildMultiDayMoneyModel(opts.visits, taxPercent, charged || null)
    : null;
  if (multi) return multi.pricing;

  const stored = extractStoredPricing(appt);
  if (stored) {
    const total = charged > 0 ? charged : round2(stored.total || Number(appt.total_amount) || 0);
    // If charged differs from stored day quote, re-split so Sub Total + Tax = charged.
    if (charged > 0 && Math.abs(charged - round2(stored.total || 0)) > 0.05) {
      const split = splitTotalWithTax(charged, stored.taxPercent || taxPercent);
      return {
        subtotal: split.subtotal,
        discountAmount: 0,
        promoDiscount: 0,
        promoCode: stored.promoCode || null,
        taxPercent: round2(stored.taxPercent || taxPercent),
        taxAmount: split.taxAmount,
        total: charged,
      };
    }
    return {
      subtotal: round2(stored.subtotal || 0),
      discountAmount: round2(stored.discountAmount || 0),
      promoDiscount: round2(stored.promoDiscount || 0),
      promoCode: stored.promoCode || null,
      taxPercent: round2(stored.taxPercent || 0),
      taxAmount: round2(stored.taxAmount || 0),
      total,
    };
  }

  const services = parseJson<Array<Record<string, unknown>>>(appt.services, []);
  const subtotal = round2(
    services.reduce((sum, s) => sum + (Number(s.price) || 0), 0),
  );
  const taxAmount = round2((subtotal * taxPercent) / 100);
  const computedTotal = round2(subtotal + taxAmount);
  const storedTotal = Number(appt.total_amount);
  const total =
    charged > 0
      ? charged
      : Number.isFinite(storedTotal) && storedTotal > 0
        ? round2(storedTotal)
        : computedTotal;
  let finalTax = taxAmount;
  let finalSub = subtotal;
  if (total > 0 && taxPercent > 0 && subtotal <= 0) {
    const split = splitTotalWithTax(total, taxPercent);
    finalSub = split.subtotal;
    finalTax = split.taxAmount;
  } else if (total > 0 && taxPercent > 0 && Math.abs(computedTotal - total) > 0.05) {
    const split = splitTotalWithTax(total, taxPercent);
    finalSub = split.subtotal;
    finalTax = split.taxAmount;
  }

  return {
    subtotal: finalSub,
    discountAmount: 0,
    promoDiscount: 0,
    promoCode: null,
    taxPercent: round2(taxPercent),
    taxAmount: finalTax,
    total,
  };
}

function breakdownRows(
  breakdown: PriceBreakdown,
  currency: string,
  opts?: { settled?: boolean; pendingNote?: string; totalLabel?: string; emphasizeTotal?: boolean },
): Array<{ label: string; value: string; emphasize?: boolean }> {
  const rows: Array<{ label: string; value: string; emphasize?: boolean }> = [];
  if (breakdown.subtotal > 0 || breakdown.total > 0) {
    rows.push({
      label: "Sub Total",
      value: moneyLabel(breakdown.subtotal > 0 ? breakdown.subtotal : breakdown.total, currency),
    });
  }
  if (breakdown.discountAmount > 0) {
    rows.push({
      label: "Offer discount",
      value: `−${moneyLabel(breakdown.discountAmount, currency)}`,
    });
  }
  if (breakdown.promoDiscount > 0) {
    rows.push({
      label: breakdown.promoCode ? `Promo (${breakdown.promoCode})` : "Promo discount",
      value: `−${moneyLabel(breakdown.promoDiscount, currency)}`,
    });
  }
  if (breakdown.taxAmount > 0 || breakdown.taxPercent > 0) {
    const pct = breakdown.taxPercent > 0 ? ` (${breakdown.taxPercent}% Tax)` : "";
    rows.push({
      label: `Tax${pct}`,
      value: moneyLabel(breakdown.taxAmount, currency),
    });
  }
  if (breakdown.total > 0) {
    const label =
      opts?.totalLabel ||
      (opts?.settled === false ? "Total due" : "Total");
    rows.push({
      label,
      value: moneyLabel(breakdown.total, currency),
      emphasize: opts?.emphasizeTotal !== false,
    });
  }
  if (opts?.pendingNote) {
    rows.push({ label: "Note", value: opts.pendingNote });
  }
  return rows;
}

/**
 * Offer-package discount % shared across visits (primary day often stores the
 * full package quote; siblings store per-visit quotes).
 */
function packageOfferDiscountPercent(visits: Array<Record<string, unknown>>): number {
  let best = 0;
  for (const visit of visits) {
    const stored = extractStoredPricing(visit);
    if (!stored) continue;
    const pct = Number(stored.discountPercent) || 0;
    if (pct > best) best = pct;
  }
  return round2(Math.min(100, Math.max(0, best)));
}

function isOfferPackageVisitGroup(visits: Array<Record<string, unknown>>): boolean {
  return visits.some((v) => Boolean(v.offer_id));
}

/**
 * Per-visit breakdown matching the app:
 *   Subtotal (day services) − Discount + Tax = Visit total
 *
 * Offer packages: Day 1 may store the FULL package quote — never use that as
 * Visit 1's line items. Always price from that day's services + offer %.
 */
export function buildVisitPriceBreakdowns(
  visits: Array<Record<string, unknown>>,
  taxPercent: number,
): VisitPriceBreakdown[] {
  const offerGroup = isOfferPackageVisitGroup(visits);
  const groupDiscountPct = offerGroup ? packageOfferDiscountPercent(visits) : 0;

  return visits.map((visit, index) => {
    const services = serviceLines(visit);
    const servicesSubtotal = round2(
      services.reduce((sum, s) => sum + (Number(s.amountUsd) || 0), 0),
    );
    const stored = extractStoredPricing(visit);
    const storedMatchesVisit =
      Boolean(stored) &&
      servicesSubtotal > 0 &&
      Math.abs(round2(stored!.subtotal || 0) - servicesSubtotal) <= 0.05;

    let finalSub = servicesSubtotal;
    let discountAmount = 0;
    let discountPercent = 0;
    let promoDiscount = 0;
    let promoCode: string | null = null;
    let finalTaxPct = round2(taxPercent);
    let taxAmount = 0;
    let total = 0;

    if (offerGroup && servicesSubtotal > 0) {
      // Same formula as Admin/mobile getAppointmentVisitAmountBreakdown.
      discountPercent = round2(
        storedMatchesVisit && (stored?.discountPercent || 0) > 0
          ? Number(stored!.discountPercent)
          : groupDiscountPct,
      );
      discountAmount = round2((servicesSubtotal * discountPercent) / 100);
      if (storedMatchesVisit && stored) {
        promoDiscount = round2(stored.promoDiscount || 0);
        promoCode = stored.promoCode || null;
        // Prefer explicit stored discount when it matches this visit's catalog.
        if ((stored.discountAmount || 0) > 0) {
          discountAmount = round2(stored.discountAmount || 0);
          if (!(discountPercent > 0) && servicesSubtotal > 0) {
            discountPercent = round2((discountAmount / servicesSubtotal) * 100);
          }
        }
        finalTaxPct = round2(stored.taxPercent || taxPercent);
      } else if (stored?.taxPercent) {
        finalTaxPct = round2(stored.taxPercent);
      }

      const afterOffer = round2(Math.max(0, servicesSubtotal - discountAmount - promoDiscount));
      taxAmount = round2((afterOffer * finalTaxPct) / 100);
      const recomputed = round2(afterOffer + taxAmount);
      if (
        storedMatchesVisit &&
        stored?.total &&
        Number(stored.total) > 0 &&
        Math.abs(Number(stored.total) - recomputed) <= 0.05
      ) {
        total = round2(Number(stored.total));
        if (stored.taxAmount != null && Math.abs(Number(stored.taxAmount) - taxAmount) <= 0.05) {
          taxAmount = round2(Number(stored.taxAmount));
        }
      } else {
        total = recomputed;
      }
    } else if (storedMatchesVisit && stored) {
      finalSub = servicesSubtotal;
      discountAmount = round2(stored.discountAmount || 0);
      discountPercent = round2(stored.discountPercent || 0);
      promoDiscount = round2(stored.promoDiscount || 0);
      promoCode = stored.promoCode || null;
      finalTaxPct = round2(stored.taxPercent || taxPercent);
      const afterDiscounts = round2(
        Math.max(0, finalSub - discountAmount - promoDiscount),
      );
      taxAmount = round2(
        stored.taxAmount != null && Number(stored.taxAmount) >= 0
          ? Number(stored.taxAmount)
          : (afterDiscounts * finalTaxPct) / 100,
      );
      const recomputed = round2(afterDiscounts + taxAmount);
      total = round2(
        stored.total &&
          Number(stored.total) > 0 &&
          Math.abs(Number(stored.total) - recomputed) <= 0.05
          ? Number(stored.total)
          : recomputed,
      );
    } else if (servicesSubtotal > 0) {
      taxAmount = round2((servicesSubtotal * taxPercent) / 100);
      total = round2(servicesSubtotal + taxAmount);
      finalTaxPct = round2(taxPercent);
    } else {
      const raw = Number(visit.total_amount) || 0;
      if (raw > 0) {
        finalSub = raw;
        taxAmount = round2((raw * taxPercent) / 100);
        total = round2(raw + taxAmount);
        finalTaxPct = round2(taxPercent);
      }
    }

    const d = String(visit.appointment_date || "").slice(0, 10);
    const t = String(visit.start_time || "").slice(0, 5);
    return {
      index: index + 1,
      referenceId: String(visit.reference_id || "").trim() || `Visit ${index + 1}`,
      when: t ? `${d} at ${t}` : d,
      services,
      subtotal: finalSub,
      discountAmount,
      discountPercent,
      promoDiscount,
      promoCode,
      taxPercent: finalTaxPct,
      taxAmount,
      total,
    };
  });
}

/** Authoritative multi-day grand total = sum of per-visit taxed totals. */
function sumVisitTotals(visitBreakdowns: VisitPriceBreakdown[]): number {
  return round2(visitBreakdowns.reduce((sum, v) => sum + (Number(v.total) || 0), 0));
}

function multiDayBreakdownRows(
  visitBreakdowns: VisitPriceBreakdown[],
  currency: string,
  opts?: { settled?: boolean; overall?: number },
): Array<{ label: string; value: string; emphasize?: boolean; section?: boolean }> {
  const rows: Array<{ label: string; value: string; emphasize?: boolean; section?: boolean }> = [];
  for (const v of visitBreakdowns) {
    rows.push({
      section: true,
      label: `Visit ${v.index} — ${v.referenceId} · ${v.when}`,
      value: "",
    });
    for (const s of v.services || []) {
      if (s.amountUsd != null && Number.isFinite(Number(s.amountUsd))) {
        rows.push({
          label: s.name || "Service",
          value: moneyLabel(Number(s.amountUsd), currency),
        });
      } else {
        rows.push({ label: s.name || "Service", value: "—" });
      }
    }
    rows.push({ label: "Subtotal", value: moneyLabel(v.subtotal, currency) });
    if (v.discountAmount > 0) {
      rows.push({
        label:
          v.discountPercent > 0 ? `Discount (${v.discountPercent}%)` : "Discount",
        value: `−${moneyLabel(v.discountAmount, currency)}`,
      });
    }
    if (v.promoDiscount > 0) {
      rows.push({
        label: v.promoCode ? `Promo (${v.promoCode})` : "Promo discount",
        value: `−${moneyLabel(v.promoDiscount, currency)}`,
      });
    }
    if (v.taxAmount > 0 || v.taxPercent > 0) {
      rows.push({
        label: v.taxPercent > 0 ? `Tax (${v.taxPercent}%)` : "Tax",
        value: moneyLabel(v.taxAmount, currency),
      });
    }
    rows.push({
      label: `Visit ${v.index} total`,
      value: moneyLabel(v.total, currency),
      emphasize: true,
    });
  }
  const visitsSum = sumVisitTotals(visitBreakdowns);
  const overall =
    opts?.overall != null && Number.isFinite(opts.overall) && opts.overall > 0
      ? round2(opts.overall)
      : visitsSum;
  rows.push({
    section: true,
    label: "Overall multi-day total",
    value: "",
  });
  if (Math.abs(overall - visitsSum) > 0.05) {
    rows.push({
      label: "Visits subtotal",
      value: moneyLabel(visitsSum, currency),
    });
  }
  rows.push({
    label: opts?.settled === false ? "Total due (all visits)" : "Total paid (all visits)",
    value: moneyLabel(overall, currency),
    emphasize: true,
  });
  return rows;
}

function multiDayInvoiceVisitSections(
  visitBreakdowns: VisitPriceBreakdown[],
): InvoiceVisitSection[] {
  return visitBreakdowns.map((v) => ({
    title: `Visit ${v.index} — ${v.referenceId}`,
    subtitle: v.when,
    services: v.services,
    lines: [
      { label: "Subtotal", amountUsd: v.subtotal },
      ...(v.discountAmount > 0
        ? [
            {
              label:
                v.discountPercent > 0
                  ? `Discount (${v.discountPercent}%)`
                  : "Discount",
              amountUsd: -Math.abs(v.discountAmount),
            },
          ]
        : []),
      ...(v.promoDiscount > 0
        ? [
            {
              label: v.promoCode ? `Promo (${v.promoCode})` : "Promo discount",
              amountUsd: -Math.abs(v.promoDiscount),
            },
          ]
        : []),
      ...(v.taxAmount > 0 || v.taxPercent > 0
        ? [
            {
              label: v.taxPercent > 0 ? `Tax (${v.taxPercent}%)` : "Tax",
              amountUsd: v.taxAmount,
            },
          ]
        : []),
    ],
    visitTotal: v.total,
  }));
}

function bookingInvoiceLines(
  breakdown: PriceBreakdown,
  opts?: { settled?: boolean; paymentMethod?: unknown },
): InvoiceLine[] {
  const lines: InvoiceLine[] = [];
  if (breakdown.subtotal > 0 || breakdown.total > 0) {
    lines.push({
      label: "Sub Total",
      amountUsd: breakdown.subtotal > 0 ? breakdown.subtotal : breakdown.total,
    });
  }
  if (breakdown.discountAmount > 0) {
    lines.push({
      label: "Offer discount",
      amountUsd: -Math.abs(breakdown.discountAmount),
    });
  }
  if (breakdown.promoDiscount > 0) {
    lines.push({
      label: breakdown.promoCode ? `Promo (${breakdown.promoCode})` : "Promo discount",
      amountUsd: -Math.abs(breakdown.promoDiscount),
    });
  }
  if (breakdown.taxAmount > 0 || breakdown.taxPercent > 0) {
    lines.push({
      label: breakdown.taxPercent > 0 ? `Tax (${breakdown.taxPercent}%)` : "Tax",
      amountUsd: breakdown.taxAmount,
    });
  }
  if (!lines.length && breakdown.total > 0) {
    lines.push({ label: "Total", amountUsd: breakdown.total });
  }
  if (opts?.settled === false && lines.length) {
    const last = lines[lines.length - 1]!;
    last.note = `Payment pending · Method: ${paymentMethodLabel(opts.paymentMethod)}`;
  }
  return lines;
}

function visitLabel(row: Record<string, unknown>): string {
  const ref = String(row.reference_id || "").trim();
  const d = String(row.appointment_date || "").slice(0, 10);
  const t = String(row.start_time || "").slice(0, 5);
  const when = t ? `${d} at ${t}` : d;
  return ref ? `${ref} · ${when}` : when || "Visit";
}

function shouldAttachInvoice(ctx: AppointmentMailContext): boolean {
  if (ctx.money?.includeInvoice === false) return false;
  if (ctx.money?.includeInvoice === true) return true;
  if (ctx.event === "admin_change" || ctx.event === "missed") return false;
  if (ctx.event === "reschedule_fee") return (ctx.money?.rescheduleFeeUsd ?? 0) > 0;
  if (ctx.event === "booked" || ctx.event === "package_booked") {
    const paid =
      String(ctx.appointment.payment_status || "").toLowerCase() === "paid" ||
      String(ctx.appointment.payment_status || "").toLowerCase() === "collected";
    return paid || ((ctx.money?.chargedUsd ?? Number(ctx.appointment.total_amount)) || 0) > 0;
  }
  if (ctx.event === "cancelled" || ctx.event === "package_cancelled") {
    return (
      (ctx.money?.refundedUsd ?? 0) > 0 ||
      (ctx.money?.feeUsd ?? 0) > 0 ||
      ["refunded", "partial"].includes(String(ctx.appointment.payment_status || "").toLowerCase())
    );
  }
  if (ctx.event === "rescheduled") {
    return (ctx.money?.rescheduleFeeUsd ?? 0) > 0;
  }
  return false;
}

function buildCopy(
  ctx: AppointmentMailContext,
  salonName: string,
  currency: string,
  pricing?: PriceBreakdown | null,
  visitBreakdowns?: VisitPriceBreakdown[] | null,
  overallPaid?: number | null,
): {
  subject: string;
  themed: ThemedEmailInput;
} {
  const appt = ctx.appointment;
  const ref = String(appt.reference_id || "").trim() || "booking";
  const date = String(appt.appointment_date || "").slice(0, 10);
  const time = String(appt.start_time || "").slice(0, 5);
  const when = time ? `${date} at ${time}` : date;
  const branch = salonName || "Salon";
  const reason = String(ctx.reason || "").trim();
  const byAdmin = ctx.actorRole === "admin";
  const money = (n: number) => moneyLabel(n, currency);
  const settled = isPaymentSettled(appt.payment_status);
  const isMultiDayMail =
    (ctx.event === "package_booked" || ctx.event === "package_cancelled") &&
    Boolean(visitBreakdowns && visitBreakdowns.length > 1);
  const overallForVisits =
    overallPaid != null && overallPaid > 0
      ? round2(overallPaid)
      : visitBreakdowns?.length
        ? sumVisitTotals(visitBreakdowns)
        : 0;
  const bookingBreakdown =
    isMultiDayMail && visitBreakdowns
      ? multiDayBreakdownRows(visitBreakdowns, currency, {
          settled,
          overall: overallForVisits,
        })
      : pricing && (ctx.event === "booked" || ctx.event === "package_booked")
        ? breakdownRows(pricing, currency, {
            settled,
            pendingNote: settled
              ? undefined
              : `Payment pending · ${paymentMethodLabel(appt.payment_method)}`,
          })
        : undefined;

  const baseDetails: Array<{ label: string; value: string }> = [
    { label: "Branch", value: branch },
    { label: "Reference", value: ref },
  ];
  if (when) baseDetails.push({ label: "When", value: when });
  if (appt.payment_method) {
    baseDetails.push({ label: "Payment method", value: paymentMethodLabel(appt.payment_method) });
  }
  if (appt.payment_status != null && String(appt.payment_status).trim() !== "") {
    baseDetails.push({ label: "Payment status", value: paymentStatusLabel(appt.payment_status) });
  }

  switch (ctx.event) {
    case "booked": {
      const total =
        (pricing?.total ?? ctx.money?.chargedUsd ?? Number(appt.total_amount)) || 0;
      return {
        subject: `Booking confirmed — ${ref}`,
        themed: {
          preheader: `Your appointment at ${branch} is confirmed`,
          title: "Booking confirmed",
          greeting: "Hello,",
          paragraphs: [
            `Your appointment at ${branch} is confirmed.`,
            settled
              ? "Your payment invoice is attached to this email."
              : "An invoice is attached. Payment is still pending (e.g. pay by cash at the salon).",
          ],
          details: baseDetails,
          breakdown: bookingBreakdown,
          highlight:
            total > 0
              ? {
                  label: settled ? "Amount paid" : "Amount due",
                  value: money(total),
                  tone: settled ? "success" : "warning",
                }
              : undefined,
        },
      };
    }
    case "package_booked": {
      const visits = ctx.visits || [];
      // Overall must equal sum of per-visit taxed totals (never bare pre-tax day amounts).
      const total =
        overallForVisits ||
        (pricing?.total ?? 0) ||
        0;
      const isOffer = Boolean(ctx.offerTitle);
      const packageLabel = isOffer ? `package "${ctx.offerTitle}"` : "multi-day booking";
      const visitCount = visitBreakdowns?.length || visits.length || 0;
      // Visits already appear in the breakdown above — details only branch + payment.
      const multiDayDetails: Array<{ label: string; value: string }> = [
        { label: "Branch", value: branch },
      ];
      if (appt.payment_method) {
        multiDayDetails.push({
          label: "Payment method",
          value: paymentMethodLabel(appt.payment_method),
        });
      }
      multiDayDetails.push({
        label: "Payment status",
        value: paymentStatusLabel(appt.payment_status),
      });
      return {
        subject: isOffer
          ? `Package booked — ${ctx.offerTitle}`
          : `Multi-day booking confirmed (${visitCount} visits)`,
        themed: {
          preheader: `Your ${packageLabel} at ${branch} is confirmed`,
          title: isOffer ? "Package booked" : "Multi-day booking confirmed",
          greeting: "Hello,",
          paragraphs: [
            `Your ${packageLabel} at ${branch} is confirmed (${visitCount} visits).`,
            "Below, each visit shows services, Subtotal, Discount, Tax, and Visit total — the same breakdown as in the app. Adding every visit total equals the overall amount.",
            settled
              ? "One invoice is attached with the same breakdown."
              : "One invoice is attached. Payment is still pending.",
          ],
          details: multiDayDetails,
          breakdownTitle: "Per-visit payment breakdown",
          breakdown: bookingBreakdown,
          highlight:
            total > 0
              ? {
                  label: settled
                    ? "Overall amount paid"
                    : "Overall amount due",
                  value: money(total),
                  tone: settled ? "success" : "warning",
                }
              : undefined,
        },
      };
    }
    case "rescheduled": {
      return {
        subject: `Appointment rescheduled — ${ref}`,
        themed: {
          preheader: `Your appointment was moved to ${when}`,
          title: "Appointment rescheduled",
          greeting: "Hello,",
          paragraphs: [
            `Your appointment was moved to ${when} at ${branch}.`,
            (ctx.money?.rescheduleFeeUsd ?? 0) > 0
              ? "A reschedule fee invoice is attached."
              : "No extra fee was charged for this change.",
          ],
          details: baseDetails,
          highlight:
            (ctx.money?.rescheduleFeeUsd ?? 0) > 0
              ? {
                  label: "Reschedule fee",
                  value: money(ctx.money!.rescheduleFeeUsd!),
                  tone: "warning",
                }
              : undefined,
        },
      };
    }
    case "reschedule_fee": {
      const fee = ctx.money?.rescheduleFeeUsd ?? 0;
      return {
        subject: `Reschedule fee paid — ${ref}`,
        themed: {
          preheader: `Reschedule fee of ${money(fee)} received`,
          title: "Reschedule fee paid",
          greeting: "Hello,",
          paragraphs: [
            `We received your reschedule fee for booking ${ref} at ${branch}.`,
            "Your invoice is attached to this email.",
          ],
          details: baseDetails,
          highlight: { label: "Fee paid", value: money(fee), tone: "warning" },
        },
      };
    }
    case "cancelled": {
      const refunded = ctx.money?.refundedUsd ?? 0;
      const fee = ctx.money?.feeUsd ?? 0;
      const cancelBreakdown = [
        ...(pricing
          ? breakdownRows(pricing, currency, {
              totalLabel: "Original total",
              emphasizeTotal: false,
            })
          : []),
        ...(fee > 0
          ? [{ label: "Cancellation fee kept", value: money(fee) }]
          : []),
        ...(refunded > 0
          ? [{ label: "Refund to customer", value: money(refunded), emphasize: true as const }]
          : []),
      ];
      return {
        subject: `Appointment cancelled — ${ref}`,
        themed: {
          preheader: `Appointment ${ref} was cancelled`,
          title: "Appointment cancelled",
          greeting: "Hello,",
          paragraphs: [
            byAdmin
              ? `Your appointment ${ref} at ${branch} was cancelled by the salon.`
              : `Your appointment ${ref} at ${branch} was cancelled.`,
            reason ? `Reason: ${reason}` : "",
            refunded > 0 || fee > 0
              ? "A payment invoice for this cancellation is attached."
              : "",
          ].filter(Boolean),
          details: baseDetails,
          breakdown: cancelBreakdown.length ? cancelBreakdown : undefined,
          highlight:
            refunded > 0
              ? { label: "Refunded", value: money(refunded), tone: "success" }
              : fee > 0
                ? { label: "Cancellation fee kept", value: money(fee), tone: "warning" }
                : undefined,
        },
      };
    }
    case "package_cancelled": {
      const visits = ctx.visits || [];
      const refunded = ctx.money?.refundedUsd ?? 0;
      const fee = ctx.money?.feeUsd ?? 0;
      const packageLabel = ctx.offerTitle ? `package "${ctx.offerTitle}"` : "package";
      const cancelBreakdown = [
        ...(pricing
          ? breakdownRows(pricing, currency, {
              totalLabel: "Original total",
              emphasizeTotal: false,
            })
          : []),
        ...(fee > 0
          ? [{ label: "Cancellation fee kept", value: money(fee) }]
          : []),
        ...(refunded > 0
          ? [{ label: "Refund to customer", value: money(refunded), emphasize: true as const }]
          : []),
      ];
      return {
        subject: `Package cancelled — ${ctx.offerTitle || ref}`,
        themed: {
          preheader: `Your ${packageLabel} was cancelled`,
          title: "Package cancelled",
          greeting: "Hello,",
          paragraphs: [
            byAdmin
              ? `Your ${packageLabel} at ${branch} was cancelled by the salon (${visits.length || "multi"} visits).`
              : `Your ${packageLabel} at ${branch} was cancelled (${visits.length || "multi"} visits).`,
            reason ? `Reason: ${reason}` : "",
            refunded > 0 || fee > 0 ? "A payment invoice for this cancellation is attached." : "",
          ].filter(Boolean),
          details: [
            { label: "Branch", value: branch },
            ...visits.map((v, i) => ({ label: `Visit ${i + 1}`, value: visitLabel(v) })),
          ],
          breakdown: cancelBreakdown.length ? cancelBreakdown : undefined,
          highlight:
            refunded > 0
              ? { label: "Refunded", value: money(refunded), tone: "success" }
              : fee > 0
                ? { label: "Cancellation fee kept", value: money(fee), tone: "warning" }
                : undefined,
        },
      };
    }
    case "missed": {
      return {
        subject: `Appointment marked as missed — ${ref}`,
        themed: {
          preheader: `Appointment ${ref} was marked as missed`,
          title: "Appointment marked as missed",
          greeting: "Hello,",
          paragraphs: [
            `Your appointment ${ref} at ${branch} was marked as missed.`,
            reason ? `Reason: ${reason}` : "",
          ].filter(Boolean),
          details: baseDetails,
        },
      };
    }
    case "admin_change": {
      const msg = String(ctx.adminMessage || "").trim();
      return {
        subject: `Action needed — booking updated by salon (${ref})`,
        themed: {
          preheader: "Check your notifications, or open the salon app or website, to Keep or Cancel",
          title: "Booking updated by salon",
          greeting: "Hello,",
          paragraphs: [
            `Your booking at ${branch} was updated by the salon.`,
            msg || "The salon changed details of your appointment.",
            "Please check your salon notifications for Keep Appointment or Cancel Appointment.",
            "You can also open the salon app or website and choose Keep Appointment or Cancel Appointment there.",
            "If you cancel a paid card booking, a full refund will be processed.",
          ],
          details: baseDetails,
          ctaNote:
            "Check notifications, or open the salon app or website → choose Keep Appointment or Cancel Appointment.",
          highlight: {
            label: "Action required",
            value: "Keep or Cancel via notifications, app, or web",
            tone: "warning",
          },
        },
      };
    }
    default: {
      return {
        subject: `Booking update — ${ref}`,
        themed: {
          title: "Booking update",
          greeting: "Hello,",
          paragraphs: [`There was an update to your booking ${ref} at ${branch}.`],
          details: baseDetails,
        },
      };
    }
  }
}

function invoiceLinesFor(
  ctx: AppointmentMailContext,
  pricing?: PriceBreakdown | null,
  visitBreakdowns?: VisitPriceBreakdown[] | null,
): InvoiceLine[] {
  const lines: InvoiceLine[] = [];
  const appt = ctx.appointment;

  if (ctx.event === "reschedule_fee" || (ctx.event === "rescheduled" && (ctx.money?.rescheduleFeeUsd ?? 0) > 0)) {
    lines.push({
      label: "Reschedule fee",
      amountUsd: ctx.money?.rescheduleFeeUsd ?? 0,
    });
    return lines;
  }

  if (ctx.event === "booked" || ctx.event === "package_booked") {
    // Multi-day / package PDF: visit blocks carry the detail; lines stay empty
    // so the footer only prints one overall total (no repeated visit list).
    if (
      ctx.event === "package_booked" &&
      visitBreakdowns &&
      visitBreakdowns.length > 1
    ) {
      return lines;
    }
    if (pricing) {
      return bookingInvoiceLines(pricing, {
        settled: isPaymentSettled(appt.payment_status),
        paymentMethod: appt.payment_method,
      });
    }
    const charged = (ctx.money?.chargedUsd ?? Number(appt.total_amount)) || 0;
    if (charged > 0) {
      lines.push({
        label: isPaymentSettled(appt.payment_status) ? "Total" : "Total due",
        amountUsd: charged,
        note: isPaymentSettled(appt.payment_status)
          ? undefined
          : `Payment pending · Method: ${paymentMethodLabel(appt.payment_method)}`,
      });
    }
    return lines;
  }

  if (ctx.event === "cancelled" || ctx.event === "package_cancelled") {
    if (pricing) {
      // Original booking breakdown is informational — settlement total is fee/refund only.
      for (const row of bookingInvoiceLines(pricing)) {
        lines.push({ ...row, excludeFromTotal: true });
      }
      if (pricing.total > 0) {
        lines.push({
          label: "Original total",
          amountUsd: pricing.total,
          excludeFromTotal: true,
        });
      }
    } else {
      const original = Number(appt.total_amount) || 0;
      if (original > 0) {
        lines.push({ label: "Original total", amountUsd: original, excludeFromTotal: true });
      }
    }
    const fee = ctx.money?.feeUsd ?? 0;
    const refunded = ctx.money?.refundedUsd ?? 0;
    if (fee > 0) lines.push({ label: "Cancellation fee kept", amountUsd: fee });
    if (refunded > 0) {
      lines.push({ label: "Refund to customer", amountUsd: -Math.abs(refunded) });
    }
    return lines;
  }

  if (!lines.length) {
    const fallback = Number(appt.total_amount) || 0;
    if (fallback > 0) lines.push({ label: "Amount", amountUsd: fallback });
  }
  return lines;
}

/**
 * Branch-scoped appointment emails: customer (login or walk-in) + branch admins + fixed CCs.
 * Soft-fails — never blocks booking flows.
 */
export class AppointmentMailer {
  constructor(
    private readonly db: Knex,
    private readonly mail: MailService,
  ) {}

  /** Resolve customer + branch admin + salon contact emails for a booking. */
  async resolveRecipients(input: {
    salonId: string | null | undefined;
    userId?: string | null;
    walkinContact?: Record<string, unknown> | null;
  }): Promise<{ to: string[]; cc: string[] }> {
    const customerEmails: string[] = [];

    if (input.userId) {
      const user = await this.db("users").where({ id: input.userId }).select("email").first();
      const fromUser = normalizeEmail(user?.email);
      if (fromUser) customerEmails.push(fromUser);
      if (!fromUser) {
        const profile = await this.db("profiles").where({ id: input.userId }).select("email").first();
        const fromProfile = normalizeEmail(profile?.email);
        if (fromProfile) customerEmails.push(fromProfile);
      }
    }

    const walkinEmail = normalizeEmail(input.walkinContact?.email);
    if (walkinEmail) customerEmails.push(walkinEmail);

    const branchEmails: string[] = [];
    if (input.salonId) {
      const adminRows = await this.db("admins as a")
        .join("users as u", "u.id", "a.user_id")
        .where("a.salon_id", input.salonId)
        .andWhere("a.is_active", 1)
        .select("u.email");
      for (const row of adminRows) {
        const e = normalizeEmail(row.email);
        if (e) branchEmails.push(e);
      }

      const salon = await this.db("salons").where({ id: input.salonId }).select("email").first();
      const salonEmail = normalizeEmail(salon?.email);
      if (salonEmail) branchEmails.push(salonEmail);
    }

    const fixed = [...FIXED_BOOKING_CC_EMAILS];
    const customer = uniqEmails(customerEmails);
    const branch = uniqEmails(branchEmails);
    const alwaysCc = uniqEmails([...branch, ...fixed]);

    // Prefer customer as To; if walk-in/registered missing, still notify branch + fixed list.
    if (customer.length) {
      const to = customer;
      const cc = alwaysCc.filter((e) => !to.includes(e));
      return { to, cc };
    }

    const fallbackTo = alwaysCc.slice(0, 1);
    const cc = alwaysCc.slice(1);
    return { to: fallbackTo, cc };
  }

  async sendEvent(ctx: AppointmentMailContext): Promise<void> {
    try {
      await this.sendEventInner(ctx);
    } catch (err) {
      console.error("[appointment-mailer] failed:", err);
    }
  }

  private async sendEventInner(ctx: AppointmentMailContext): Promise<void> {
    const appt = ctx.appointment;
    const salonId = ctx.salonId || (appt.salon_id as string | null) || null;
    const userId = (appt.user_id as string | null) || (appt.profile_id as string | null) || null;
    const walkin = walkinContact(appt);

    const { to, cc } = await this.resolveRecipients({
      salonId,
      userId,
      walkinContact: walkin,
    });
    if (!to.length && !cc.length) {
      console.warn("[appointment-mailer] no recipients for", ctx.event, appt.id);
      return;
    }

    const salon = salonId
      ? await this.db("salons").where({ id: salonId }).select("name", "location", "email", "currency").first()
      : null;
    const salonName = String(salon?.name || "Salon");
    const currency = normalizeCurrencyCode(salon?.currency);

    let profile: { first_name?: string | null; last_name?: string | null; email?: string | null } | null =
      null;
    if (userId) {
      profile = await this.db("profiles")
        .where({ id: userId })
        .select("first_name", "last_name", "email")
        .first();
    }

    const needsPricing =
      ctx.event === "booked" ||
      ctx.event === "package_booked" ||
      ctx.event === "cancelled" ||
      ctx.event === "package_cancelled";
    const taxPercentForVisits = await loadTaxPercent(this.db, salonId);
    const chargedUsd =
      ctx.money?.chargedUsd != null && ctx.money.chargedUsd > 0
        ? round2(ctx.money.chargedUsd)
        : 0;

    // Package / multi-day: one money model (active visits + real payment).
    const multiDay =
      needsPricing && ctx.visits && ctx.visits.length > 1
        ? buildMultiDayMoneyModel(ctx.visits, taxPercentForVisits, chargedUsd || null)
        : null;
    const visitBreakdowns = multiDay?.visits ?? null;
    const pricing = needsPricing
      ? multiDay?.pricing ??
        (await resolvePriceBreakdown(this.db, appt, salonId, {
          visits: ctx.visits,
          chargedUsd: chargedUsd || undefined,
        }))
      : null;
    const overallPaid = multiDay
      ? multiDay.overall
      : chargedUsd || pricing?.total || 0;

    const { subject, themed } = buildCopy(
      ctx,
      salonName,
      currency,
      pricing,
      visitBreakdowns,
      overallPaid,
    );
    const html = renderThemedEmailHtml(themed);
    const text = themedEmailToText(themed);

    const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];
    if (shouldAttachInvoice(ctx)) {
      try {
        const lines = invoiceLinesFor(ctx, pricing, visitBreakdowns);
        const isCancel = ctx.event === "cancelled" || ctx.event === "package_cancelled";
        const isMultiDayPdf = Boolean(visitBreakdowns && visitBreakdowns.length > 1);
        const overallTotal = isMultiDayPdf
          ? overallPaid
          : chargedUsd || pricing?.total || 0;
        const pdf = await buildInvoicePdf({
          title:
            ctx.event === "package_booked"
              ? ctx.offerTitle
                ? "Package invoice"
                : "Multi-day booking invoice"
              : isCancel
                ? "Cancellation invoice"
                : ctx.event === "reschedule_fee"
                  ? "Reschedule fee invoice"
                  : "Booking invoice",
          invoiceLabel: String(
            appt.payment_reference_id ||
              (isMultiDayPdf ? "Multi-day booking" : appt.reference_id) ||
              appt.id ||
              "INV",
          ),
          salonName,
          salonLocation: salon?.location ? String(salon.location) : null,
          currency,
          totalLabel: isCancel
            ? "Settlement total"
            : isMultiDayPdf
              ? isPaymentSettled(appt.payment_status)
                ? "Overall total paid"
                : "Overall total due"
              : "Total",
          explicitTotal: isMultiDayPdf ? overallTotal : null,
          customerName: customerDisplayName(profile, walkin),
          customerEmail:
            normalizeEmail(profile?.email) ||
            normalizeEmail(walkin?.email) ||
            to[0] ||
            null,
          // Omit single booking ref for multi-day (shown per visit instead).
          referenceId:
            isMultiDayPdf || !appt.reference_id ? null : String(appt.reference_id),
          paymentReference: appt.payment_reference_id
            ? String(appt.payment_reference_id)
            : null,
          appointmentDate:
            isMultiDayPdf || !appt.appointment_date
              ? null
              : String(appt.appointment_date).slice(0, 10),
          appointmentTime: isMultiDayPdf || !appt.start_time ? null : String(appt.start_time),
          paymentMethod: paymentMethodLabel(appt.payment_method),
          paymentStatus: paymentStatusLabel(appt.payment_status),
          services: isMultiDayPdf ? undefined : serviceLines(appt),
          visits: undefined,
          visitSections: isMultiDayPdf
            ? multiDayInvoiceVisitSections(visitBreakdowns!)
            : undefined,
          lines,
          notes: isMultiDayPdf
            ? [
                "Each visit matches the app: services, Subtotal − Discount + Tax = Visit total.",
                "Adding every visit total equals the overall package amount.",
                `Generated automatically by ${salonName}.`,
              ]
            : ctx.event === "admin_change"
              ? undefined
              : [`Generated automatically by ${salonName}.`],
        });
        const refSafe = String(appt.reference_id || appt.id || "booking").replace(/[^\w.-]+/g, "_");
        attachments.push({
          filename: `Invoice-${refSafe}.pdf`,
          content: pdf,
          contentType: "application/pdf",
        });
      } catch (err) {
        console.error("[appointment-mailer] invoice pdf failed:", err);
      }
    }

    const primaryTo = to.length ? to : cc.slice(0, 1);
    const primaryCc = to.length ? cc : cc.slice(1);

    await this.mail.sendSafe({
      to: primaryTo,
      cc: primaryCc.length ? primaryCc : undefined,
      subject: `${subject} — ${salonName}`,
      text,
      html,
      attachments: attachments.length ? attachments : undefined,
    });
  }
}
