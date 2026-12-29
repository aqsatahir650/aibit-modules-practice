import type { Knex } from "knex";
import { errors } from "./errors/app-error.js";
import { PAY_NOW_PERCENT, PROMO_CODES } from "../config/constants.js";
import { newId, parseJson } from "./ids.js";

export type QuoteLine = {
  serviceId: string;
  name: string;
  duration_minutes: number;
  unitPrice: number;
  lineTotal: number;
  discountEligible: boolean;
};

export type PriceQuote = {
  subtotal: number;
  discountAmount: number;
  discountPercent: number;
  discountEligibleSubtotal: number;
  promoCode: string | null;
  promoDiscount: number;
  taxAmount: number;
  taxPercent: number;
  total: number;
  /** Amount to charge online when using pay-now split */
  payNowAmount: number;
  /** Remainder for venue */
  payAtVenueAmount: number;
  payNowPercent: number;
  currency: string;
  lines: QuoteLine[];
  offerId: string | null;
  salonId: string;
  promoId?: string | null;
};

function round2(n: number): number {
  return Number(n.toFixed(2));
}

/**
 * Normalize service IDs for quoting: trim empties, preserve order and multiplicity.
 * Duplicate IDs (same service on multiple package days/lines) must each remain.
 */
export function normalizeServiceIdsPreservingMultiplicity(ids: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const raw of ids) {
    const id = String(raw ?? "").trim();
    if (id) out.push(id);
  }
  return out;
}

/** Sync fallback used by unit tests / when DB promos unavailable */
export function resolvePromo(code: string | null | undefined): { code: string; amountUsd: number } | null {
  if (!code) return null;
  const normalized = String(code).trim().toUpperCase();
  const hit = PROMO_CODES.find((p) => p.code === normalized);
  if (!hit) throw errors.validation("Invalid promo code");
  return { code: hit.code, amountUsd: hit.amountUsd };
}

export async function resolvePromoFromDb(
  db: Knex,
  code: string | null | undefined,
  userId?: string | null,
): Promise<{ id: string | null; code: string; amountUsd: number } | null> {
  if (!code) return null;
  const normalized = String(code).trim().toUpperCase();
  try {
    const row = await db("promos").where({ code: normalized, is_active: 1 }).first();
    if (row) {
      const now = Date.now();
      if (row.starts_at && new Date(row.starts_at).getTime() > now) throw errors.business("Promo is not active yet");
      if (row.ends_at && new Date(row.ends_at).getTime() < now) throw errors.business("Promo has expired");
      if (userId && row.max_redemptions_per_user != null) {
        const used = await db("promo_redemptions").where({ promo_id: row.id, user_id: userId }).count({ c: "*" }).first();
        if (Number(used?.c ?? 0) >= Number(row.max_redemptions_per_user)) {
          throw errors.business("Promo already redeemed");
        }
      }
      return { id: String(row.id), code: String(row.code), amountUsd: Number(row.amount_usd) };
    }
  } catch (err) {
    // If promos table missing (pre-migration), fall through to constants
    if ((err as { code?: string })?.code === "ER_NO_SUCH_TABLE") {
      const fallback = resolvePromo(normalized);
      return fallback ? { id: null, ...fallback } : null;
    }
    throw err;
  }
  // Fallback to hardcoded catalog for backwards compatibility
  const fallback = resolvePromo(normalized);
  return fallback ? { id: null, ...fallback } : null;
}

export async function recordPromoRedemption(
  db: Knex,
  input: { promoId: string | null | undefined; userId: string; appointmentId?: string | null },
) {
  if (!input.promoId) return;
  try {
    await db("promo_redemptions").insert({
      id: newId(),
      promo_id: input.promoId,
      user_id: input.userId,
      appointment_id: input.appointmentId ?? null,
    });
  } catch {
    // ignore duplicate / missing table
  }
}

export async function buildPriceQuote(
  db: Knex,
  input: {
    salonId: string;
    serviceIds: string[];
    offerId?: string | null;
    promoCode?: string | null;
    userId?: string | null;
  },
): Promise<PriceQuote> {
  // Preserve multiplicity: [A, A] must produce two quote lines (package days / cart lines).
  const serviceIds = normalizeServiceIdsPreservingMultiplicity(input.serviceIds);
  if (!serviceIds.length) throw errors.validation("At least one service is required");

  const salon = await db("salons").where({ id: input.salonId }).whereNull("deleted_at").first();
  if (!salon) throw errors.notFound("Salon not found");

  // whereIn returns unique rows — Set is only for DB fetch/validation, never for pricing lines
  const uniqueServiceIds = new Set(serviceIds);
  const services = await db("services").whereIn("id", [...uniqueServiceIds]).andWhere({ is_active: 1 });
  if (services.length !== uniqueServiceIds.size) {
    throw errors.validation("One or more services are invalid or inactive");
  }
  for (const service of services) {
    if (service.salon_id && String(service.salon_id) !== String(input.salonId)) {
      throw errors.validation(`Service ${service.name} does not belong to this salon`);
    }
  }
  const byId = new Map(services.map((s) => [String(s.id), s]));

  let discountPercent = 0;
  let offerId: string | null = input.offerId ?? null;
  let eligibleIds: Set<string> | null = null;

  if (offerId) {
    const offer = await db("hero_offers").where({ id: offerId, salon_id: input.salonId }).first();
    if (!offer) throw errors.notFound("Offer not found");
    if (!offer.is_active) throw errors.business("Offer is not active");
    if (offer.ends_at && new Date(offer.ends_at) < new Date()) {
      throw errors.business("Offer has expired");
    }
    discountPercent = Math.min(100, Math.max(0, Number(offer.discount_percent ?? 0)));
    const links = await db("hero_offer_services").where({ offer_id: offerId }).select("service_id");
    eligibleIds = new Set(links.map((l) => String(l.service_id)));
    // If offer has no linked services, treat all quoted services as eligible (legacy)
    if (eligibleIds.size === 0) eligibleIds = null;
  }

  const lines: QuoteLine[] = serviceIds.map((id) => {
    const service = byId.get(id)!;
    const unitPrice = Number(service.price_from ?? 0);
    if (unitPrice <= 0) throw errors.validation(`Service ${service.name} has invalid price`);
    const discountEligible = !eligibleIds || eligibleIds.has(id);
    return {
      serviceId: id,
      name: String(service.name),
      duration_minutes: Number(service.duration_minutes),
      unitPrice,
      lineTotal: unitPrice,
      discountEligible,
    };
  });

  const subtotal = round2(lines.reduce((sum, line) => sum + line.lineTotal, 0));
  const discountEligibleSubtotal = round2(
    lines.filter((l) => l.discountEligible).reduce((sum, line) => sum + line.lineTotal, 0),
  );
  const discountAmount = round2((discountEligibleSubtotal * discountPercent) / 100);
  const afterOffer = round2(Math.max(0, subtotal - discountAmount));

  let promoCode: string | null = null;
  let promoDiscount = 0;
  let promoId: string | null = null;
  if (input.promoCode) {
    const promo = await resolvePromoFromDb(db, input.promoCode, input.userId);
    if (promo) {
      promoCode = promo.code;
      promoId = promo.id;
      promoDiscount = round2(Math.min(afterOffer, promo.amountUsd));
    }
  }

  const taxable = round2(Math.max(0, afterOffer - promoDiscount));
  const taxPolicy = await db("tax_policies").where({ salon_id: input.salonId }).first();
  const taxEnabled = taxPolicy && (taxPolicy.tax_enabled === true || taxPolicy.tax_enabled === 1);
  const taxPercent = taxEnabled ? Number(taxPolicy.tax_percentage ?? 0) : 0;
  const taxAmount = round2((taxable * taxPercent) / 100);
  const total = round2(taxable + taxAmount);
  const payNowAmount = round2((total * PAY_NOW_PERCENT) / 100);
  const payAtVenueAmount = round2(Math.max(0, total - payNowAmount));

  return {
    subtotal,
    discountAmount,
    discountPercent,
    discountEligibleSubtotal,
    promoCode,
    promoDiscount,
    taxAmount,
    taxPercent,
    total,
    payNowAmount,
    payAtVenueAmount,
    payNowPercent: PAY_NOW_PERCENT,
    currency: String(salon.currency || "USD").toLowerCase(),
    lines,
    offerId,
    salonId: input.salonId,
    promoId,
  };
}

export async function quoteFromAppointmentServices(
  db: Knex,
  salonId: string,
  servicePayload: Array<{ id: string }>,
  offerId?: string | null,
  promoCode?: string | null,
  userId?: string | null,
): Promise<PriceQuote> {
  return buildPriceQuote(db, {
    salonId,
    // Preserve duplicate service lines within a single day's payload
    serviceIds: servicePayload.map((s) => String(s.id)),
    offerId,
    promoCode,
    userId,
  });
}

/**
 * Service IDs from one or more appointment `services` JSON payloads.
 * Preserves multiplicity so duplicate package lines are each priced.
 */
export function collectServiceIdsFromAppointments(
  rows: Array<{ services?: unknown }>,
): string[] {
  const ids: string[] = [];
  for (const row of rows) {
    const services = parseJson<Array<{ id?: string; service_id?: string }>>(
      row.services,
      Array.isArray(row.services) ? (row.services as Array<{ id?: string; service_id?: string }>) : [],
    );
    for (const service of services) {
      // Do not dedupe — each sibling-day / cart line must be priced
      ids.push(String(service?.id || service?.service_id || ""));
    }
  }
  return normalizeServiceIdsPreservingMultiplicity(ids);
}

/**
 * Authoritative multi-day / group package quote:
 * price every service stored on sibling holds (all days), not Day 1 alone.
 */
export async function quoteGroupBookingFromAppointments(
  db: Knex,
  input: {
    appointments: Array<{
      services?: unknown;
      salon_id?: string | null;
      offer_id?: string | null;
    }>;
    salonId?: string | null;
    offerId?: string | null;
    promoCode?: string | null;
    userId?: string | null;
  },
): Promise<PriceQuote | null> {
  if (!input.appointments.length) return null;
  const serviceIds = collectServiceIdsFromAppointments(input.appointments);
  if (!serviceIds.length) return null;

  const salonId =
    String(input.salonId || input.appointments.find((a) => a.salon_id)?.salon_id || "").trim();
  if (!salonId) return null;

  const offerId =
    input.offerId ??
    input.appointments.find((a) => a.offer_id)?.offer_id ??
    null;

  return buildPriceQuote(db, {
    salonId,
    serviceIds,
    offerId,
    promoCode: input.promoCode,
    userId: input.userId,
  });
}

/** Expected charge in cents for an appointment (group-aware). */
export async function expectedChargeCentsForAppointment(
  db: Knex,
  appt: {
    id?: string;
    total_amount?: number | string | null;
    group_booking_id?: string | null;
    salon_id?: string | null;
    offer_id?: string | null;
    user_id?: string | null;
    services?: unknown;
  },
  opts?: { promoCode?: string | null; userId?: string | null },
): Promise<number> {
  const fallback = Math.round(Number(appt.total_amount || 0) * 100);
  if (!appt.group_booking_id) return fallback;

  const siblings = await db("appointments").where({ group_booking_id: appt.group_booking_id });
  const rows = siblings.length ? siblings : [appt];
  const quote = await quoteGroupBookingFromAppointments(db, {
    appointments: rows,
    salonId: appt.salon_id,
    offerId: appt.offer_id,
    promoCode: opts?.promoCode,
    userId: opts?.userId ?? appt.user_id ?? null,
  });
  if (quote) return Math.round(quote.total * 100);

  const groupTotal = rows.reduce((sum, row) => sum + Number(row.total_amount || 0), 0);
  return Math.round(groupTotal * 100);
}
