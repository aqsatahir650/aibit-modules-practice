import type { Knex } from "knex";
import bcrypt from "bcryptjs";
import { clampPolicyNumber, assertPassword, assertEmail, assertName } from "../../common/validation-rules.js";
import { buildPriceQuote } from "../../common/pricing.js";
import { toPublicAssetUrl } from "../../common/assets.js";
import { errors } from "../../common/errors/app-error.js";
import { newId, parseJson } from "../../common/ids.js";
import { parsePagination } from "../../common/pagination.js";
import { SUPPORT_STATUSES } from "../../config/constants.js";
import { EventBus } from "../../events/bus.js";
import { NotificationService } from "../notifications/notification.service.js";
import { ReferenceService } from "../shared/reference.service.js";
import {
  DEFAULT_BRAND_COLORS,
  sanitizeCustomColors,
  toThemePayload,
  type BrandThemeMode,
  type BrandThemePayload,
} from "./brand-theme.js";

function favoriteAppointmentFingerprint(data: Record<string, unknown>): string {
  const services = Array.isArray(data.services)
    ? data.services
        .map((s: any) => String(s?.id || s?.serviceId || ""))
        .filter(Boolean)
        .sort()
        .join(",")
    : "";
  const date = String(data.date || data.appointmentDate || data.appointment_date || "").slice(0, 10);
  const timeRaw = data.time as any;
  const time = String(
    timeRaw?.slot || timeRaw?.slotStart || data.startTime || data.start_time || "",
  );
  const pro = String(
    data.professionalId ||
      data.professional_id ||
      (data.professional as any)?.id ||
      (data.specialist as any)?.id ||
      "",
  );
  const salon = String(data.salonId || data.salon_id || "");
  return `${salon}|${pro}|${date}|${time}|${services}`;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function timeToMinutes(value: string): number {
  const str = String(value || "").trim().toUpperCase();
  const match12 = str.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (match12) {
    let hour = parseInt(match12[1], 10);
    const minute = parseInt(match12[2], 10);
    if (match12[3] === "AM" && hour === 12) hour = 0;
    if (match12[3] === "PM" && hour !== 12) hour += 12;
    return hour * 60 + minute;
  }
  const [h, m] = str.split(":").map(Number);
  return (Number(h) || 0) * 60 + (Number(m) || 0);
}

function parseWindowMinutes(raw: unknown): number {
  if (!raw) return 0;
  if (typeof raw === "object") {
    const obj = raw as { open?: string | null; close?: string | null; start?: string | null; end?: string | null; enabled?: boolean };
    if (obj.enabled === false) return 0;
    const start = obj.open || obj.start;
    const end = obj.close || obj.end;
    if (!start || !end) return 0;
    return Math.max(0, timeToMinutes(String(end)) - timeToMinutes(String(start)));
  }
  if (typeof raw === "string") {
    const s = raw.trim().toUpperCase();
    if (!s || s === "OFF" || s === "CLOSED") return 0;
    const [startRaw = "", endRaw = ""] = s.split("-");
    if (!startRaw || !endRaw) return 0;
    return Math.max(0, timeToMinutes(endRaw.trim()) - timeToMinutes(startRaw.trim()));
  }
  return 0;
}

/** Longest open weekday — hard max so a visit must fit at least one open day. */
function longestOpenDayMinutes(businessHours: Record<string, unknown>): number {
  if (!businessHours || typeof businessHours !== "object") return 0;
  const keys = [
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
    "mon", "tue", "wed", "thu", "fri", "sat", "sun",
    "0", "1", "2", "3", "4", "5", "6",
  ];
  let max = 0;
  for (const key of keys) {
    const val = businessHours[key] ?? businessHours[key.toLowerCase()];
    if (val !== undefined) {
      const mins = parseWindowMinutes(val);
      if (mins > max) max = mins;
    }
  }
  return max;
}

export class PlatformService {
  constructor(
    private readonly db: Knex,
    private readonly references: ReferenceService,
    private readonly notifications: NotificationService,
    private readonly events: EventBus,
  ) {}

  async getPolicies(salonId: string) {
    const [cancellation, reschedule, missed, tax] = await Promise.all([
      this.db("cancellation_policies").where({ salon_id: salonId }).first(),
      this.db("reschedule_policies").where({ salon_id: salonId }).first(),
      this.db("missed_policies").where({ salon_id: salonId }).first(),
      this.db("tax_policies").where({ salon_id: salonId }).first(),
    ]);
    return { cancellation, reschedule, missed, tax };
  }

  async savePolicies(salonId: string, body: Record<string, unknown>) {
    if (body.cancellation && typeof body.cancellation === "object") {
      const c = { ...(body.cancellation as Record<string, unknown>) };
      if ("fee_percentage" in c) c.fee_percentage = clampPolicyNumber(c.fee_percentage, 0, 100, 0);
      if ("fee_window_hours" in c) c.fee_window_hours = clampPolicyNumber(c.fee_window_hours, 0, 720, 24);
      if ("cutoff_hours_before" in c) c.cutoff_hours_before = clampPolicyNumber(c.cutoff_hours_before, 0, 720, 0);
      await this.db("cancellation_policies").where({ salon_id: salonId }).update(c);
    }
    if (body.reschedule && typeof body.reschedule === "object") {
      const r = { ...(body.reschedule as Record<string, unknown>) };
      if ("fee_percentage" in r) r.fee_percentage = clampPolicyNumber(r.fee_percentage, 0, 100, 0);
      if ("fee_window_hours" in r) r.fee_window_hours = clampPolicyNumber(r.fee_window_hours, 0, 720, 24);
      if ("cutoff_hours_before" in r) r.cutoff_hours_before = clampPolicyNumber(r.cutoff_hours_before, 0, 720, 0);
      if ("max_reschedules" in r) r.max_reschedules = clampPolicyNumber(r.max_reschedules, 0, 50, 3);
      await this.db("reschedule_policies").where({ salon_id: salonId }).update(r);
    }
    if (body.missed && typeof body.missed === "object") {
      const m = { ...(body.missed as Record<string, unknown>) };
      if ("fee_percentage" in m) m.fee_percentage = clampPolicyNumber(m.fee_percentage, 0, 100, 10);
      delete m.id;
      delete m.salon_id;
      delete m.created_at;
      delete m.updated_at;
      const existing = await this.db("missed_policies").where({ salon_id: salonId }).first();
      if (existing) {
        await this.db("missed_policies").where({ salon_id: salonId }).update(m);
      } else {
        await this.db("missed_policies").insert({
          id: newId(),
          salon_id: salonId,
          fee_policy_enabled: 1,
          fee_percentage: 10,
          ...m,
        });
      }
    }
    if (body.tax && typeof body.tax === "object") {
      const t = { ...(body.tax as Record<string, unknown>) };
      if ("tax_percentage" in t) t.tax_percentage = clampPolicyNumber(t.tax_percentage, 0, 40, 0);
      await this.db("tax_policies").where({ salon_id: salonId }).update(t);
    }
    return this.getPolicies(salonId);
  }

  /**
   * Service ids that may appear on live offers at a salon.
   * Inactive catalog services and HQ services disabled via branch_services are excluded.
   * Appointments are never modified — only offer links / list output.
   */
  private async availableOfferServiceIdsForSalon(
    salonId: string,
    candidateIds: string[],
  ): Promise<Set<string>> {
    const ids = [...new Set(candidateIds.map(String).filter(Boolean))];
    if (!ids.length) return new Set();

    const salon = await this.db("salons").where({ id: salonId }).select("id", "is_hq").first();
    const isHq = Boolean(salon?.is_hq);
    const serviceRows: Array<{ id: string; salon_id: string | null; is_active: number | boolean }> =
      await this.db("services")
        .whereIn("id", ids)
        .select("id", "salon_id", "is_active");

    const enabledBranch = new Set<string>();
    if (!isHq) {
      const rows: Array<{ service_id: string }> = await this.db("branch_services")
        .where({ salon_id: salonId, is_active: 1 })
        .whereIn("service_id", ids)
        .select("service_id");
      for (const r of rows) enabledBranch.add(String(r.service_id));
    }

    const ok = new Set<string>();
    for (const svc of serviceRows) {
      if (Number(svc.is_active) === 0) continue;
      const sid = String(svc.id);
      const owner = svc.salon_id != null ? String(svc.salon_id) : null;
      if (owner && owner === salonId) {
        ok.add(sid);
        continue;
      }
      if (!owner) {
        if (isHq || enabledBranch.has(sid)) ok.add(sid);
      }
    }
    return ok;
  }

  /**
   * Distinct package/booking counts per offer (SQL aggregate — no appointment ledger download).
   */
  async offerBookedCounts(salonId: string | null, from?: string | null) {
    let q = this.db("appointments").whereNotNull("offer_id");
    if (salonId) q = q.andWhere({ salon_id: salonId });
    if (from) q = q.andWhere("appointment_date", ">=", String(from).slice(0, 10));
    q = q.where((builder) => {
      builder
        .whereNull("cancellation_reason")
        .orWhereNotIn("cancellation_reason", ["payment_abandoned", "hold_expired"]);
    });
    q = q.where((builder) => {
      builder.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
    });

    const rows = await q
      .select("offer_id")
      .select(this.db.raw("COUNT(DISTINCT COALESCE(NULLIF(group_booking_id, ''), id)) as c"))
      .groupBy("offer_id");

    const counts: Record<string, number> = {};
    for (const row of rows as Array<{ offer_id: string; c: number | string }>) {
      if (!row?.offer_id) continue;
      counts[String(row.offer_id)] = Number(row.c || 0);
    }
    return { counts, from: from || null };
  }

  async listOffers(salonId: string | null, publicOnly: boolean) {
    let q = this.db("hero_offers");
    // Match booking/pricing: only return offers for the scoped salon.
    // Cross-salon HQ/branch expansion caused "Offer not found" on book.
    if (salonId) q = q.where({ salon_id: salonId });
    if (publicOnly) q = q.andWhere({ is_active: 1 });
    const offers = await q.orderBy("sort_order");
    const ids = offers.map((o) => o.id);
    let links = ids.length ? await this.db("hero_offer_services").whereIn("offer_id", ids) : [];
    const serviceIds = [...new Set(links.map((l) => String(l.service_id)))];
    const serviceRows = serviceIds.length
      ? await this.db("services")
          .whereIn("id", serviceIds)
          .select("id", "name", "price_from", "duration_minutes", "is_active", "salon_id")
      : [];
    const serviceById = new Map(serviceRows.map((s) => [String(s.id), s]));

    // BUG-017: availability map per offer-salon (1 query set per salon, not per offer).
    // Self-heal deletes only (offer_id, service_id) pairs that are stale for THAT salon.
    const offerById = new Map(offers.map((o) => [o.id, o]));
    const availableBySalon = new Map<string, Set<string>>();
    const offerIdsBySalon = new Map<string, string[]>();
    for (const o of offers) {
      const sid = String(salonId || o.salon_id || "");
      if (!sid) continue;
      if (!offerIdsBySalon.has(sid)) offerIdsBySalon.set(sid, []);
      offerIdsBySalon.get(sid)!.push(o.id);
    }
    for (const [sid, offerIds] of offerIdsBySalon) {
      const offerIdSet = new Set(offerIds);
      const candidates = [
        ...new Set(
          links
            .filter((l) => offerIdSet.has(l.offer_id))
            .map((l) => String(l.service_id)),
        ),
      ];
      availableBySalon.set(sid, await this.availableOfferServiceIdsForSalon(sid, candidates));
    }

    const stalePairs: Array<{ offer_id: string; service_id: string }> = [];
    for (const l of links) {
      const offer = offerById.get(l.offer_id);
      if (!offer) continue;
      const sid = String(salonId || offer.salon_id || "");
      if (!sid) continue;
      const available = availableBySalon.get(sid);
      if (available && !available.has(String(l.service_id))) {
        stalePairs.push({ offer_id: l.offer_id, service_id: String(l.service_id) });
      }
    }
    if (stalePairs.length) {
      // Precise delete: never strip a service from another salon's offers.
      await this.db("hero_offer_services")
        .where((builder) => {
          for (const pair of stalePairs) {
            builder.orWhere({ offer_id: pair.offer_id, service_id: pair.service_id });
          }
        })
        .del();
      links = await this.db("hero_offer_services").whereIn("offer_id", ids);
    }

    const decorated = [];
    for (const o of offers) {
      const offerSalonId = String(salonId || o.salon_id || "");
      const available = offerSalonId ? availableBySalon.get(offerSalonId) : null;
      const offerLinks = links.filter((l) => {
        if (l.offer_id !== o.id) return false;
        if (!available) return true;
        return available.has(String(l.service_id));
      });
      const services = offerLinks.map((l) => {
        const svc = serviceById.get(String(l.service_id));
        return {
          ...l,
          service_id: l.service_id,
          id: l.service_id,
          name: svc?.name,
          price_from: svc ? Number(svc.price_from) : 0,
          duration_minutes: svc ? Number(svc.duration_minutes) : 0,
          day_number: l.day_number,
        };
      });
      let pricing = null;
      const sid = salonId || o.salon_id;
      // Preserve multiplicity (same service on multiple visit days) for public offer pricing
      const quoteServiceIds = services.map((s) => String(s.id)).filter(Boolean);
      if (sid && quoteServiceIds.length) {
        try {
          const quote = await buildPriceQuote(this.db, {
            salonId: String(sid),
            serviceIds: quoteServiceIds,
            offerId: o.id,
          });
          pricing = {
            original: quote.subtotal,
            discount: quote.discountAmount,
            discounted: round2(quote.subtotal - quote.discountAmount),
            savings: quote.discountAmount,
            discountPercent: quote.discountPercent,
            taxAmount: quote.taxAmount,
            taxPercent: quote.taxPercent,
            total: quote.total,
            payNowAmount: quote.payNowAmount,
            payAtVenueAmount: quote.payAtVenueAmount,
            payNowPercent: quote.payNowPercent,
            currency: quote.currency,
          };
        } catch {
          pricing = null;
        }
      }
      decorated.push({
        ...o,
        image_url: toPublicAssetUrl(o.image_url) || o.image_url,
        services,
        pricing,
      });
    }
    return decorated;
  }

  private cleanOfferRow(payload: Record<string, unknown>, offerId?: string, opts: { partial?: boolean } = {}) {
    const partial = Boolean(opts.partial);
    const row: Record<string, unknown> = {};
    if (offerId) row.id = offerId;
    else if (payload.id) row.id = payload.id;

    if (payload.salon_id !== undefined) row.salon_id = payload.salon_id;
    if (payload.parent_id !== undefined) row.parent_id = payload.parent_id || null;
    if (payload.title !== undefined) row.title = String(payload.title);
    if (payload.subtitle !== undefined) row.subtitle = payload.subtitle ? String(payload.subtitle) : null;
    if (payload.cta_label !== undefined) row.cta_label = String(payload.cta_label);
    if (payload.image_url !== undefined) row.image_url = String(payload.image_url);
    if (payload.discount_percent !== undefined) row.discount_percent = Number(payload.discount_percent) || 0;
    if (payload.sort_order !== undefined) row.sort_order = Number(payload.sort_order) || 0;
    if (payload.is_active !== undefined) row.is_active = payload.is_active ? 1 : 0;
    if (payload.starts_at !== undefined) row.starts_at = payload.starts_at ? new Date(String(payload.starts_at)) : null;
    if (payload.ends_at !== undefined) row.ends_at = payload.ends_at ? new Date(String(payload.ends_at)) : null;
    if (payload.total_days !== undefined) row.total_days = Number(payload.total_days) || 1;

    if (payload.payment_methods !== undefined) {
      row.payment_methods = String(payload.payment_methods);
    } else if (Array.isArray(payload.allowed_payment_methods)) {
      const arr = payload.allowed_payment_methods as string[];
      row.payment_methods = arr.includes("cash") && arr.includes("card") ? "both" : arr.includes("card") ? "card" : "cash";
    } else if (!partial) {
      row.payment_methods = "both";
    }

    const allowReschedule = payload.allow_reschedule ?? payload.reschedule_allowed;
    if (allowReschedule !== undefined) row.allow_reschedule = allowReschedule ? 1 : 0;

    const allowCancel = payload.allow_cancel ?? payload.cancel_allowed;
    if (allowCancel !== undefined) row.allow_cancel = allowCancel ? 1 : 0;

    const overrideReschedule = payload.override_reschedule_policy ?? payload.reschedule_policy_override;
    if (overrideReschedule !== undefined) row.override_reschedule_policy = overrideReschedule ? 1 : 0;

    const overrideCancel = payload.override_cancel_policy ?? payload.cancel_policy_override;
    if (overrideCancel !== undefined) row.override_cancel_policy = overrideCancel ? 1 : 0;

    return row;
  }

  async saveOffer(
    payload: Record<string, unknown>,
    serviceLinks?: Array<{ serviceId: string; dayNumber?: number }> | null,
    id?: string,
  ) {
    const existing = id ? await this.db("hero_offers").where({ id }).first() : null;
    if (id && !existing) throw errors.notFound("Offer not found");

    const merged: Record<string, unknown> = {
      ...(existing || {}),
      ...payload,
      salon_id: payload.salon_id ?? existing?.salon_id,
      parent_id:
        payload.parent_id !== undefined ? payload.parent_id || null : existing?.parent_id ?? null,
    };

    const linksForRules =
      serviceLinks !== undefined && serviceLinks !== null
        ? serviceLinks
        : id
          ? (
              await this.db("hero_offer_services").where({ offer_id: id }).select("service_id", "day_number")
            ).map((row) => ({
              serviceId: String(row.service_id),
              dayNumber: Number(row.day_number) || 1,
            }))
          : [];

    await this.assertOfferBookingRules(merged, linksForRules);
    const offerId = id ?? newId();

    if (id) {
      const patch = this.cleanOfferRow(payload, offerId, { partial: true });
      delete patch.id;
      if (Object.keys(patch).length) {
        await this.db("hero_offers").where({ id }).update(patch);
      }
    } else {
      const row = this.cleanOfferRow(merged, offerId, { partial: false });
      await this.db("hero_offers").insert(row);
    }

    // Only replace service links when the caller explicitly provided them.
    if (serviceLinks !== undefined && serviceLinks !== null) {
      await this.db("hero_offer_services").where({ offer_id: offerId }).del();
      if (serviceLinks.length) {
        await this.db("hero_offer_services").insert(
          serviceLinks.map((s, index) => ({
            offer_id: offerId,
            service_id: s.serviceId,
            day_number: s.dayNumber ?? 1,
            sort_order: index,
          })),
        );
      }
    }

    const offers = await this.listOffers(String(merged.salon_id), false);
    return offers.find((o) => o.id === offerId);
  }

  /** Authoritative offer window / visit-budget checks (admin UI must not invent these). */
  private async assertOfferBookingRules(
    payload: Record<string, unknown>,
    serviceLinks: Array<{ serviceId: string; dayNumber?: number }>,
  ) {
    const salonId = String(payload.salon_id || "");
    if (!salonId) throw errors.validation("Salon is required for offers");

    const methods = String(
      payload.payment_methods ||
        (Array.isArray(payload.allowed_payment_methods)
          ? (payload.allowed_payment_methods as string[]).includes("cash") &&
            (payload.allowed_payment_methods as string[]).includes("card")
            ? "both"
            : (payload.allowed_payment_methods as string[]).includes("card")
              ? "card"
              : (payload.allowed_payment_methods as string[]).includes("cash")
                ? "cash"
                : ""
          : "both"),
    );
    if (!["cash", "card", "both"].includes(methods)) {
      throw errors.validation("Allow at least one payment method (cash or card).");
    }

    const serviceIds = [...new Set(serviceLinks.map((l) => l.serviceId).filter(Boolean))];
    let linkedServices: Array<{
      id: string;
      duration_minutes: number;
      name?: string;
      is_active?: number | boolean;
      salon_id?: string | null;
    }> = [];
    // BUG-017: any offer that carries services must only link active, branch-enabled ones.
    if (serviceIds.length) {
      linkedServices = await this.db("services")
        .whereIn("id", serviceIds)
        .select("id", "duration_minutes", "name", "is_active", "salon_id");
      if (linkedServices.length !== serviceIds.length) {
        throw errors.validation("One or more selected services were not found");
      }
      const available = await this.availableOfferServiceIdsForSalon(salonId, serviceIds);
      const blocked = linkedServices.filter((s) => !available.has(String(s.id)));
      if (blocked.length) {
        const names = blocked.map((s) => String(s.name || s.id)).join(", ");
        throw errors.validation(
          `These services are inactive or not enabled at this branch and cannot be on the offer: ${names}`,
        );
      }
    }

    // Parent campaign banners are marketing banners that contain child offers;
    // they do not have direct visit durations or child services linked to them.
    if (!payload.parent_id) {
      return;
    }

    const startsAt = payload.starts_at ? new Date(String(payload.starts_at)) : null;
    const endsAt = payload.ends_at ? new Date(String(payload.ends_at)) : null;
    if (startsAt && Number.isNaN(startsAt.getTime())) throw errors.validation("Invalid offer start date");
    if (endsAt && Number.isNaN(endsAt.getTime())) throw errors.validation("Invalid offer end date");
    if (startsAt && endsAt && endsAt.getTime() < startsAt.getTime()) {
      throw errors.validation("Offer end date must be on or after the start date");
    }
    if (startsAt && endsAt) {
      const daySpan = Math.floor((endsAt.getTime() - startsAt.getTime()) / 86_400_000) + 1;
      const visitDays = Math.max(
        1,
        ...serviceLinks.map((l) => Number(l.dayNumber || 1)),
        Number(payload.total_days || 1),
      );
      if (visitDays > 1 && daySpan < visitDays) {
        throw errors.validation(
          `A ${visitDays}-visit offer needs at least ${visitDays} calendar days between start and end.`,
        );
      }
    }

    const salon = await this.db("salons").where({ id: salonId }).first();
    if (!salon) throw errors.validation("Salon not found");
    const hours = typeof salon.business_hours === "string"
      ? JSON.parse(salon.business_hours || "{}")
      : salon.business_hours || {};
    // Hard max = longest open day (must fit at least one open day). Short-day
    // constraints are warnings in admin only; booking checks the chosen date.
    const capacity = longestOpenDayMinutes(hours);
    if (capacity <= 0) {
      throw errors.validation("Salon has no open business hours. Set business hours before creating an offer.");
    }

    if (!serviceIds.length) throw errors.validation("Select at least one service for the offer");
    const durationById = new Map(
      linkedServices.map((s) => [String(s.id), Number(s.duration_minutes) || 0]),
    );
    const minutesByVisit = new Map<number, number>();
    for (const link of serviceLinks) {
      const day = Math.max(1, Number(link.dayNumber || 1));
      minutesByVisit.set(day, (minutesByVisit.get(day) || 0) + (durationById.get(link.serviceId) || 0));
    }
    for (const [visit, used] of minutesByVisit) {
      if (used > capacity) {
        throw errors.validation(
          `Visit ${visit} has ${used} minutes of services, but no open day is longer than ${capacity} minutes.`,
        );
      }
    }
  }

  async deleteOffer(id: string) {
    await this.db("hero_offer_services").where({ offer_id: id }).del();
    await this.db("hero_offers").where({ id }).del();
    return { id, deleted: true };
  }

  async listReviews(salonId?: string | null, includeHidden = false) {
    // Prefer live profiles.profile_image_url; fall back to snapshot on the review row.
    let q = this.db("reviews as r")
      .leftJoin("profiles as p", "p.id", "r.user_id")
      .select("r.*", "p.profile_image_url as profile_image_url");
    if (!includeHidden) q = q.where("r.is_hidden", 0);
    if (salonId) q = q.andWhere("r.salon_id", salonId);
    const rows = await q.orderBy("r.created_at", "desc");
    return rows.map((row: Record<string, unknown>) => {
      const live = row.profile_image_url as string | null | undefined;
      const snapshot = row.reviewer_avatar as string | null | undefined;
      const chosen = live || snapshot || null;
      const { profile_image_url: _drop, ...rest } = row;
      return {
        ...rest,
        reviewer_avatar: toPublicAssetUrl(chosen) ?? chosen,
      };
    });
  }

  async setReviewHidden(
    id: string,
    isHidden: boolean,
    salonId?: string | null,
    actor?: { adminType?: string | null; salonId?: string | null },
  ) {
    const review = await this.db("reviews").where({ id }).first();
    if (!review) throw errors.notFound("Review not found");
    if (actor?.adminType !== "super_admin") {
      const scoped = salonId || actor?.salonId;
      if (!scoped || String(review.salon_id || "") !== String(scoped)) {
        throw errors.forbidden("Cross-branch access denied");
      }
    }
    await this.db("reviews").where({ id }).update({ is_hidden: isHidden ? 1 : 0 });
    if (review.professional_id) await this.refreshProfessionalRating(review.professional_id);
    if (review.salon_id) await this.refreshSalonRating(review.salon_id);
    return this.db("reviews").where({ id }).first();
  }

  async addReview(input: {
    userId: string;
    professionalId: string;
    appointmentId?: string;
    salonId?: string;
    rating: number;
    reviewText?: string;
    reviewerName?: string;
    reviewerAvatar?: string;
    /** When true (admin), appointmentId optional */
    isAdmin?: boolean;
  }) {
    if (input.rating < 1 || input.rating > 5) throw errors.validation("Rating must be 1-5");
    if (!input.reviewText || String(input.reviewText).trim().length < 1) {
      throw errors.validation("Review text is required");
    }
    if (!input.isAdmin && !input.appointmentId) {
      throw errors.validation("A completed appointment is required to leave a review");
    }
    if (input.appointmentId) {
      const appt = await this.db("appointments").where({ id: input.appointmentId }).first();
      if (!appt) throw errors.notFound("Appointment not found");
      if (appt.user_id !== input.userId && !input.isAdmin) throw errors.forbidden();
      if (appt.status !== "completed") throw errors.business("Only completed appointments can be reviewed");
      if (appt.group_booking_id) {
        const siblings = await this.db("appointments").where({ group_booking_id: appt.group_booking_id });
        const active = siblings.filter((s) => !["cancelled"].includes(s.status));
        if (active.some((s) => s.status !== "completed")) {
          throw errors.business("All package visits must be completed before reviewing");
        }
      }
      // One review per customer per professional on a given visit (multi-pro bookings allowed).
      if (!input.professionalId) {
        throw errors.validation("Professional is required to leave a review");
      }
      const existing = await this.db("reviews")
        .where({
          appointment_id: input.appointmentId,
          user_id: input.userId,
          professional_id: input.professionalId,
        })
        .first();
      if (existing) {
        throw errors.conflict("You already reviewed this professional for this appointment");
      }
    }
    let salonId = input.salonId ?? null;
    if (!salonId && input.appointmentId) {
      const appt = await this.db("appointments").where({ id: input.appointmentId }).first();
      salonId = appt?.salon_id ?? null;
    }
    if (!salonId && input.professionalId) {
      const professional = await this.db("professionals").where({ id: input.professionalId }).first();
      salonId = professional?.salon_id ?? null;
    }
    let reviewerAvatar =
      toPublicAssetUrl(input.reviewerAvatar) ??
      (input.reviewerAvatar ? String(input.reviewerAvatar).trim().replace(/\/+$/, "") : null);
    if (!reviewerAvatar) {
      const profile = await this.db("profiles").where({ id: input.userId }).first();
      const fromProfile = profile?.profile_image_url as string | null | undefined;
      reviewerAvatar = toPublicAssetUrl(fromProfile) ?? fromProfile ?? null;
    }
    const ref = await this.references.next("review");
    const row = {
      id: newId(),
      user_id: input.userId,
      professional_id: input.professionalId,
      appointment_id: input.appointmentId ?? null,
      salon_id: salonId,
      rating: input.rating,
      review_text: input.reviewText ?? null,
      reviewer_name: input.reviewerName ?? null,
      reviewer_avatar: reviewerAvatar,
      is_verified: 1,
      is_hidden: 0,
      review_number: ref.number,
      year: ref.year,
      month: ref.month,
      reference_id: ref.referenceId,
    };
    await this.db("reviews").insert(row);
    await this.refreshProfessionalRating(input.professionalId);
    if (salonId) await this.refreshSalonRating(salonId);
    return row;
  }

  async refreshProfessionalRating(professionalId: string) {
    const row = await this.db("reviews").where({ professional_id: professionalId, is_hidden: 0 }).avg({ avg: "rating" }).first();
    await this.db("professionals").where({ id: professionalId }).update({ rating: Number(row?.avg ?? 0).toFixed(2) });
  }

  async refreshSalonRating(salonId: string) {
    const row = await this.db("reviews").where({ salon_id: salonId, is_hidden: 0 }).count({ c: "*" }).avg({ avg: "rating" }).first();
    await this.db("salons").where({ id: salonId }).update({
      rating: Number(row?.avg ?? 0).toFixed(2),
      total_reviews: Number(row?.c ?? 0),
    });
  }

  async toggleFavoriteService(userId: string, serviceId: string, professionalId?: string | null) {
    const existing = await this.db("user_favorite_services").where({ user_id: userId, service_id: serviceId }).first();
    if (existing) {
      await this.db("user_favorite_services").where({ id: existing.id }).del();
      return { favorited: false };
    }
    await this.db("user_favorite_services").insert({
      id: newId(),
      user_id: userId,
      service_id: serviceId,
      professional_id: professionalId ?? null,
    });
    return { favorited: true };
  }

  async toggleFavoriteProfessional(userId: string, professionalId: string) {
    const existing = await this.db("user_favorite_professionals").where({ user_id: userId, professional_id: professionalId }).first();
    if (existing) {
      await this.db("user_favorite_professionals").where({ id: existing.id }).del();
      return { favorited: false };
    }
    await this.db("user_favorite_professionals").insert({ id: newId(), user_id: userId, professional_id: professionalId });
    return { favorited: true };
  }

  async toggleFavoriteAppointment(
    userId: string,
    appointmentId?: string | null,
    appointmentData?: Record<string, unknown> | null,
  ) {
    if (appointmentId) {
      const appt = await this.db("appointments").where({ id: appointmentId }).first();
      if (!appt) throw errors.notFound("Appointment not found");
      if (appt.user_id && appt.user_id !== userId) throw errors.forbidden();

      const existing = await this.db("user_favorite_appointments")
        .where({ user_id: userId, appointment_id: appointmentId })
        .first();
      if (existing) {
        await this.db("user_favorite_appointments").where({ id: existing.id }).del();
        return { favorited: false, id: existing.id };
      }
      const id = newId();
      await this.db("user_favorite_appointments").insert({
        id,
        user_id: userId,
        appointment_id: appointmentId,
        appointment_data: appt
          ? JSON.stringify({
              id: appt.id,
              services: typeof appt.services === "string" ? parseJson(appt.services, []) : appt.services,
              appointment_date: appt.appointment_date,
              start_time: appt.start_time,
              total_amount: appt.total_amount,
              salon_id: appt.salon_id,
              professional_id: appt.professional_id,
            })
          : null,
      });
      return { favorited: true, id };
    }

    if (!appointmentData || typeof appointmentData !== "object") {
      throw errors.validation("appointmentId or appointmentData is required");
    }

    const fingerprint = favoriteAppointmentFingerprint(appointmentData);
    const rows = await this.db("user_favorite_appointments")
      .where({ user_id: userId })
      .whereNull("appointment_id");
    const existing = rows.find((row) => {
      const data = parseJson<Record<string, unknown>>(row.appointment_data, {});
      return String(data._fingerprint || "") === fingerprint;
    });
    if (existing) {
      await this.db("user_favorite_appointments").where({ id: existing.id }).del();
      return { favorited: false, id: existing.id };
    }

    const id = newId();
    await this.db("user_favorite_appointments").insert({
      id,
      user_id: userId,
      appointment_id: null,
      appointment_data: JSON.stringify({ ...appointmentData, _fingerprint: fingerprint }),
    });
    return { favorited: true, id };
  }

  async deleteFavoriteAppointment(userId: string, favoriteId: string) {
    const existing = await this.db("user_favorite_appointments")
      .where({ id: favoriteId, user_id: userId })
      .first();
    if (!existing) {
      // Also allow unfavorite by appointment_id for older clients
      const byAppt = await this.db("user_favorite_appointments")
        .where({ user_id: userId, appointment_id: favoriteId })
        .first();
      if (!byAppt) return { favorited: false };
      await this.db("user_favorite_appointments").where({ id: byAppt.id }).del();
      return { favorited: false };
    }
    await this.db("user_favorite_appointments").where({ id: existing.id }).del();
    return { favorited: false };
  }

  async deleteFavoriteService(userId: string, serviceId: string) {
    await this.db("user_favorite_services").where({ user_id: userId, service_id: serviceId }).del();
    return { favorited: false };
  }

  async deleteFavoriteProfessional(userId: string, professionalId: string) {
    await this.db("user_favorite_professionals").where({ user_id: userId, professional_id: professionalId }).del();
    return { favorited: false };
  }

  async listFavorites(userId: string) {
    const [services, professionals, appointmentRows] = await Promise.all([
      this.db("user_favorite_services").where({ user_id: userId }),
      this.db("user_favorite_professionals").where({ user_id: userId }),
      this.db("user_favorite_appointments").where({ user_id: userId }),
    ]);
    const appointments = appointmentRows.map((row) => ({
      ...row,
      appointment_data: parseJson(row.appointment_data, row.appointment_data),
    }));
    return { services, professionals, appointments };
  }

  /** Admin Insights: customer user ids who saved a service as favorite. */
  async listServiceFavoriters(serviceId: string, salonId?: string | null) {
    const sid = String(serviceId || "").trim();
    if (!sid) return { serviceId: "", userIds: [] as string[], count: 0 };
    const scopeSalon = salonId ? String(salonId).trim() : "";
    const rows = await this.db("user_favorite_services as f")
      .leftJoin("profiles as p", "p.id", "f.user_id")
      .where("f.service_id", sid)
      .modify((qb) => {
        if (scopeSalon) qb.andWhere("p.preferred_salon_id", scopeSalon);
      })
      .select("f.user_id");
    const userIds = Array.from(
      new Set(
        (rows || [])
          .map((row: { user_id?: string }) => String(row.user_id || "").trim())
          .filter(Boolean)
      )
    );
    return { serviceId: sid, userIds, count: userIds.length };
  }

  /** Admin Insights: favorite counts across customers (optional salon scope via preferred salon). */
  async summarizeFavoriteCounts(salonId?: string | null) {
    const scopeSalon = salonId ? String(salonId).trim() : "";
    const serviceQuery = this.db("user_favorite_services as f")
      .leftJoin("profiles as p", "p.id", "f.user_id")
      .modify((qb) => {
        if (scopeSalon) qb.where("p.preferred_salon_id", scopeSalon);
      })
      .groupBy("f.service_id")
      .select("f.service_id")
      .count<{ c: number | string }>({ c: "*" });
    const proQuery = this.db("user_favorite_professionals as f")
      .leftJoin("profiles as p", "p.id", "f.user_id")
      .leftJoin("professionals as pro", "pro.id", "f.professional_id")
      .modify((qb) => {
        if (scopeSalon) {
          qb.where((b) => {
            b.where("p.preferred_salon_id", scopeSalon).orWhere("pro.salon_id", scopeSalon);
          });
        }
      })
      .groupBy("f.professional_id")
      .select("f.professional_id")
      .count<{ c: number | string }>({ c: "*" });
    const [serviceRows, professionalRows] = await Promise.all([serviceQuery, proQuery]);
    const services: Record<string, number> = {};
    const professionals: Record<string, number> = {};
    for (const row of serviceRows || []) {
      const id = String((row as any).service_id || "").trim();
      if (id) services[id] = Number((row as any).c || 0);
    }
    for (const row of professionalRows || []) {
      const id = String((row as any).professional_id || "").trim();
      if (id) professionals[id] = Number((row as any).c || 0);
    }
    return { services, professionals };
  }

  async createSupport(input: {
    userId?: string | null;
    salonId?: string | null;
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    note: string;
  }) {
    const note = String(input.note || "").trim();
    if (note.length < 3) throw errors.validation("Message is required");
    // Logged-out tickets require name + email
    if (!input.userId) {
      assertName(input.firstName || input.lastName, "Name");
      assertEmail(input.email);
    }
    const ref = await this.references.next("support");
    const row = {
      id: newId(),
      user_id: input.userId ?? null,
      salon_id: input.salonId ?? null,
      first_name: input.firstName ?? null,
      last_name: input.lastName ?? null,
      email: input.email ? assertEmail(input.email) : null,
      phone: input.phone ?? null,
      note,
      status: "pending",
      support_number: ref.number,
      year: ref.year,
      month: ref.month,
      reference_id: ref.referenceId,
    };
    await this.db("support_requests").insert(row);
    await this.notifications.createAdmin({
      salonId: input.salonId,
      type: "new_support_request",
      title: "New support request",
      message: note.slice(0, 180),
      relatedId: row.id,
      relatedType: "support_request",
      metadata: { salon_id: input.salonId ?? null },
    });
    this.events.emit("support.changed", { salonId: input.salonId ?? null, id: row.id });
    return row;
  }

  async listSupport(actorUserId: string, isAdmin: boolean, salonId?: string | null, query: Record<string, unknown> = {}) {
    let q = this.db("support_requests");
    if (!isAdmin) q = q.where({ user_id: actorUserId });
    else if (salonId) q = q.where({ salon_id: salonId });
    if (query.id) q = q.andWhere({ id: String(query.id) });
    if (query.status && String(query.status) !== "all") q = q.andWhere({ status: String(query.status) });
    if (query.q) {
      const term = `%${String(query.q).replace(/[%_]/g, "")}%`;
      q = q.andWhere((builder) => {
        builder
          .where("note", "like", term)
          .orWhere("reference_id", "like", term)
          .orWhere("first_name", "like", term)
          .orWhere("last_name", "like", term)
          .orWhere("email", "like", term);
      });
    }
    q = q.orderBy("created_at", "desc");
    if (query.page == null && query.pageSize == null) return q;
    const { page, pageSize, offset } = parsePagination(query);
    const totalRow = await q.clone().clearOrder().count({ c: "*" }).first();
    const items = await q.clone().limit(pageSize).offset(offset);
    return { items, page, pageSize, total: Number((totalRow as { c?: number } | undefined)?.c ?? 0) };
  }

  async countOpenSupport(actorUserId: string, isAdmin: boolean, salonId?: string | null) {
    let q = this.db("support_requests").whereIn("status", ["pending", "in_progress"]);
    if (!isAdmin) q = q.where({ user_id: actorUserId });
    else if (salonId) q = q.where({ salon_id: salonId });
    const row = await q.count("* as count").first();
    return Number((row as { count?: string | number } | undefined)?.count ?? 0);
  }

  async updateSupportStatus(id: string, status: string, adminComment?: string) {
    if (!SUPPORT_STATUSES.includes(status as (typeof SUPPORT_STATUSES)[number])) {
      throw errors.validation("Invalid support status");
    }
    const current = await this.db("support_requests").where({ id }).first();
    if (!current) throw errors.notFound("Support request not found");
    if (["resolved", "closed"].includes(current.status) && status !== current.status) {
      throw errors.business("Resolved or closed tickets cannot move backward");
    }
    await this.db("support_requests").where({ id }).update({ status, admin_comment: adminComment ?? current.admin_comment });
    if (current.user_id) {
      await this.notifications.createCustomer({
        userId: current.user_id,
        title: "Support update",
        body: `Your request ${current.reference_id} is now ${status}.`,
        type: "support_status",
        relatedId: id,
        salonId: current.salon_id,
      });
    }
    const updated = await this.db("support_requests").where({ id }).first();
    this.events.emit("support.changed", { salonId: current.salon_id ?? null, id });
    return updated;
  }

  /**
   * Reject emails already used by any account (customer or admin).
   * Call inside the same transaction as createAdmin when creating a branch.
   */
  async assertAdminEmailAvailable(emailRaw: string, trx?: Knex | Knex.Transaction) {
    const db = trx ?? this.db;
    const email = emailRaw.trim().toLowerCase();
    assertEmail(email);
    const existing = await db("users").where({ email }).first();
    if (!existing) return;
    const profile = await db("profiles").where({ id: existing.id }).first();
    const role = String(profile?.role || "").toLowerCase();
    if (role === "customer" || role === "user" || !role) {
      throw errors.conflict(
        "This email belongs to a customer account. Use a different email for Branch Admin."
      );
    }
    throw errors.conflict(
      "This email is already in use. Use a different email for Branch Admin."
    );
  }

  async createAdmin(
    input: {
      email: string;
      password: string;
      displayName: string;
      adminType: "super_admin" | "admin" | "moderator";
      salonId?: string | null;
      mobile?: string;
      countryCode?: string;
      createdBy: string;
    },
    trx?: Knex | Knex.Transaction
  ) {
    const db = trx ?? this.db;
    assertPassword(input.password);
    const email = input.email.trim().toLowerCase();
    await this.assertAdminEmailAvailable(email, db);
    const userId = newId();
    const parts = input.displayName.trim().split(/\s+/);
    const passwordHash = await bcrypt.hash(input.password, 10);
    const now = new Date();
    await db("users").insert({
      id: userId,
      email,
      password_hash: passwordHash,
      email_verified_at: now,
    });
    await db("profiles").insert({
      id: userId,
      first_name: parts[0] ?? input.displayName,
      last_name: parts.slice(1).join(" ") || null,
      email,
      mobile: input.mobile ?? null,
      country_code: input.countryCode ?? null,
      role: "admin",
      account_status: "active",
    });
    await db("admins").insert({
      id: newId(),
      user_id: userId,
      admin_type: input.adminType,
      salon_id: input.adminType === "super_admin" ? null : input.salonId ?? null,
      mobile: input.mobile ?? null,
      country_code: input.countryCode ?? null,
      created_by: input.createdBy,
      is_active: 1,
      // Moderators start with no modules until HQ grants keys in permissions JSON
      permissions: input.adminType === "moderator" ? JSON.stringify([]) : null,
    });
    return { userId, email, adminType: input.adminType };
  }

  async listAdmins() {
    const admins = await this.db("admins").select("id", "user_id", "admin_type", "salon_id", "is_active", "mobile", "country_code", "created_at");
    const userIds = admins.map((row) => row.user_id).filter(Boolean);
    const users = userIds.length ? await this.db("users").whereIn("id", userIds).select("id", "email") : [];
    const profiles = userIds.length
      ? await this.db("profiles").whereIn("id", userIds).select("id", "first_name", "last_name", "email")
      : [];
    const emails = new Map(users.map((user) => [user.id, user.email]));
    const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
    return admins.map((row) => {
      const profile = profileById.get(row.user_id) as
        | { first_name?: string | null; last_name?: string | null; email?: string | null }
        | undefined;
      return {
        ...row,
        email: emails.get(row.user_id) || profile?.email || null,
        first_name: profile?.first_name ?? null,
        last_name: profile?.last_name ?? null,
      };
    });
  }

  /**
   * HQ sets the login password for the Branch Admin of a selected salon.
   * Caller must prove their own current password. For the HQ salon itself,
   * updates the calling super admin account.
   */
  async setSalonAdminPassword(
    actorUserId: string,
    salonId: string,
    currentPassword: string,
    nextPassword: string
  ) {
    assertPassword(nextPassword);
    if (!currentPassword) throw errors.validation("Current password is required");

    const actorUser = await this.db("users").where({ id: actorUserId }).first();
    if (!actorUser?.password_hash) throw errors.notFound("User not found");
    const actorOk = await bcrypt.compare(currentPassword, actorUser.password_hash);
    if (!actorOk) throw errors.unauthorized("Current password is incorrect");

    const salon = await this.db("salons").where({ id: salonId }).whereNull("deleted_at").first();
    if (!salon) throw errors.notFound("Salon not found");

    let targetUserId: string;
    let targetAdminId: string | null = null;

    if (Number(salon.is_hq) === 1) {
      targetUserId = actorUserId;
    } else {
      const branchAdmin =
        (await this.db("admins")
          .where({ salon_id: salonId, is_active: 1, admin_type: "admin" })
          .orderBy("created_at", "asc")
          .first()) ||
        (await this.db("admins")
          .where({ salon_id: salonId, is_active: 1 })
          .whereNot({ admin_type: "super_admin" })
          .orderBy("created_at", "asc")
          .first());
      if (!branchAdmin?.user_id) {
        throw errors.business(
          "No Branch Admin is assigned to this branch. Add a manager from Branches first."
        );
      }
      targetUserId = String(branchAdmin.user_id);
      targetAdminId = String(branchAdmin.id);
    }

    if (targetUserId === actorUserId && currentPassword === nextPassword) {
      throw errors.validation("New password must be different from current password");
    }

    await this.db("users").where({ id: targetUserId }).update({
      password_hash: await bcrypt.hash(nextPassword, 10),
      password_set_by_user: 1,
    });

    return {
      changed: true,
      salonId,
      salonName: salon.name as string,
      adminId: targetAdminId,
      isHqSalon: Number(salon.is_hq) === 1,
    };
  }

  async updateAdmin(id: string, patch: {
    displayName?: string;
    adminType?: "super_admin" | "admin" | "moderator";
    salonId?: string | null;
    isActive?: boolean;
    mobile?: string;
    countryCode?: string;
    permissions?: string[] | null;
  }) {
    const admin = await this.db("admins").where({ id }).first();
    if (!admin) throw errors.notFound("Admin not found");
    const data: Record<string, unknown> = {};
    if (patch.adminType) data.admin_type = patch.adminType;
    if (patch.salonId !== undefined) data.salon_id = patch.adminType === "super_admin" ? null : patch.salonId;
    if (typeof patch.isActive === "boolean") data.is_active = patch.isActive ? 1 : 0;
    if (patch.mobile !== undefined) data.mobile = patch.mobile;
    if (patch.countryCode !== undefined) data.country_code = patch.countryCode;
    if (patch.permissions !== undefined) {
      data.permissions = patch.permissions == null ? null : JSON.stringify(patch.permissions);
    }
    if (Object.keys(data).length) await this.db("admins").where({ id }).update(data);
    if (patch.displayName) {
      const parts = patch.displayName.trim().split(/\s+/);
      await this.db("profiles").where({ id: admin.user_id }).update({
        first_name: parts[0] ?? patch.displayName,
        last_name: parts.slice(1).join(" ") || null,
      });
    }
    return this.db("admins as a").join("users as u", "u.id", "a.user_id").select("a.*", "u.email").where("a.id", id).first();
  }

  async reports(salonId: string | null, from: string, to: string) {
    let appt = this.db("appointments").whereBetween("appointment_date", [from, to]);
    if (salonId) appt = appt.andWhere({ salon_id: salonId });
    const appointments = await appt;

    // Tip appointments only — moved sources (rescheduled_to_id) are not counted.
    // Also exclude cancelled rows that are reschedule sources via cancellation_reason.
    const revenueAppointments = appointments.filter((a) => {
      if (a.rescheduled_to_id) return false;
      const reason = String(a.cancellation_reason || "").toLowerCase();
      if (a.status === "cancelled" && reason === "rescheduled") return false;
      return true;
    });

    // Include payment rows for tips AND their reschedule ancestors so multi-hop
    // booking_charge / reschedule_fee ledgered on prior visits still counts once.
    const byId = new Map(appointments.map((a) => [String(a.id), a]));
    const tipIds = new Set(revenueAppointments.map((a) => String(a.id)));
    const ancestorIds = new Set<string>();
    const missingParentIds = new Set<string>();

    for (const a of revenueAppointments) {
      let parentId = a.rescheduled_from_id ? String(a.rescheduled_from_id).trim() : "";
      const seen = new Set<string>([String(a.id)]);
      while (parentId && !seen.has(parentId)) {
        seen.add(parentId);
        ancestorIds.add(parentId);
        const parent = byId.get(parentId);
        if (!parent) {
          missingParentIds.add(parentId);
          break;
        }
        parentId = parent.rescheduled_from_id ? String(parent.rescheduled_from_id).trim() : "";
      }
    }

    if (missingParentIds.size > 0) {
      const extras = await this.db("appointments").whereIn("id", [...missingParentIds]);
      for (const row of extras) byId.set(String(row.id), row);
      // Second pass for hops that were outside the date window
      for (const a of revenueAppointments) {
        let parentId = a.rescheduled_from_id ? String(a.rescheduled_from_id).trim() : "";
        const seen = new Set<string>([String(a.id)]);
        while (parentId && !seen.has(parentId)) {
          seen.add(parentId);
          ancestorIds.add(parentId);
          const parent = byId.get(parentId);
          if (!parent) break;
          parentId = parent.rescheduled_from_id ? String(parent.rescheduled_from_id).trim() : "";
        }
      }
    }

    const paymentIds = Array.from(new Set([...tipIds, ...ancestorIds]));
    const payments = paymentIds.length
      ? await this.db("appointment_payments").whereIn("appointment_id", paymentIds)
      : [];

    // cancellation_fee is retained display-only — do NOT add into charged.
    const charged = payments
      .filter(
        (p) =>
          p.direction === "charge" &&
          (p.payment_type === "booking_charge" || p.payment_type === "reschedule_fee"),
      )
      .reduce((sum, p) => sum + Number(p.amount_usd), 0);
    const refunded = payments
      .filter((p) => p.direction === "refund")
      .reduce((sum, p) => sum + Number(p.amount_usd), 0);
    const revenue = Number((charged - refunded).toFixed(2));
    const byStatus = appointments.reduce<Record<string, number>>((acc, a) => {
      acc[a.status] = (acc[a.status] ?? 0) + 1;
      return acc;
    }, {});
    return {
      from,
      to,
      appointmentCount: appointments.length,
      revenueEligibleCount: revenueAppointments.length,
      revenue,
      charged,
      refunded,
      byStatus,
    };
  }

  async professionalPerformance(salonId: string | null, from: string, to: string) {
    let q = this.db("appointments")
      .whereBetween("appointment_date", [from, to])
      .whereNot({ status: "cancelled" })
      .whereNull("rescheduled_to_id");
    if (salonId) q = q.andWhere({ salon_id: salonId });
    const rows = await q.select("professional_id").count({ c: "*" }).sum({ revenue: "total_amount" }).groupBy("professional_id");
    return rows;
  }

  async paginate<T extends object>(table: string, query: Record<string, unknown>, where: T) {
    const { page, pageSize, offset } = parsePagination(query);
    const q = this.db(table).where(where);
    const totalRow = await q.clone().count({ c: "*" }).first();
    const items = await q.clone().limit(pageSize).offset(offset);
    return { items, page, pageSize, total: Number(totalRow?.c ?? 0) };
  }

  /** Global brand theme (not per salon). Public read for app/web. */
  async getBrandTheme(): Promise<BrandThemePayload> {
    try {
      const row = await this.db("app_theme").orderBy("updated_at", "desc").first();
      if (!row) {
        return toThemePayload("default", null);
      }
      const mode: BrandThemeMode = row.mode === "custom" ? "custom" : "default";
      return toThemePayload(mode, parseJson(row.colors, null));
    } catch {
      // Table missing / DB error → purple fallback (never break clients)
      return toThemePayload("default", null);
    }
  }

  async saveBrandTheme(
    actorUserId: string,
    input: { mode: BrandThemeMode; colors?: unknown },
  ): Promise<BrandThemePayload> {
    const mode: BrandThemeMode = input.mode === "custom" ? "custom" : "default";
    const colorsJson =
      mode === "custom" ? JSON.stringify(sanitizeCustomColors(input.colors || {})) : null;

    const existing = await this.db("app_theme").orderBy("updated_at", "desc").first();
    if (existing?.id) {
      await this.db("app_theme").where({ id: existing.id }).update({
        mode,
        colors: colorsJson,
        updated_by: actorUserId,
        updated_at: this.db.fn.now(),
      });
    } else {
      await this.db("app_theme").insert({
        id: newId(),
        mode,
        colors: colorsJson,
        updated_by: actorUserId,
      });
    }
    return this.getBrandTheme();
  }

  async resetBrandTheme(actorUserId: string): Promise<BrandThemePayload> {
    return this.saveBrandTheme(actorUserId, { mode: "default", colors: null });
  }

  getDefaultBrandColors() {
    return { ...DEFAULT_BRAND_COLORS };
  }

  async listThemePresets() {
    try {
      const rows = await this.db("app_theme_presets").orderBy("created_at", "desc");
      return rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        colors: parseJson(r.colors, null),
        createdBy: r.created_by,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
    } catch {
      return [];
    }
  }

  async createThemePreset(actorUserId: string, input: { name: string; colors?: unknown }) {
    if (!input.name || String(input.name).trim().length === 0) {
      throw errors.validation("Theme name is required");
    }
    const sanitizedColors = sanitizeCustomColors(input.colors || {});
    const id = newId();
    await this.db("app_theme_presets").insert({
      id,
      name: String(input.name).trim(),
      colors: JSON.stringify(sanitizedColors),
      created_by: actorUserId,
    });
    const row = await this.db("app_theme_presets").where({ id }).first();
    return {
      id: row.id,
      name: row.name,
      colors: parseJson(row.colors, null),
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async updateThemePreset(id: string, input: { name?: string; colors?: unknown }) {
    const existing = await this.db("app_theme_presets").where({ id }).first();
    if (!existing) throw errors.notFound("Theme preset not found");

    const patch: Record<string, unknown> = {
      updated_at: this.db.fn.now(),
    };
    if (input.name !== undefined) {
      if (!input.name || String(input.name).trim().length === 0) {
        throw errors.validation("Theme name is required");
      }
      patch.name = String(input.name).trim();
    }
    if (input.colors !== undefined) {
      patch.colors = JSON.stringify(sanitizeCustomColors(input.colors || {}));
    }

    await this.db("app_theme_presets").where({ id }).update(patch);
    const row = await this.db("app_theme_presets").where({ id }).first();
    return {
      id: row.id,
      name: row.name,
      colors: parseJson(row.colors, null),
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async deleteThemePreset(id: string) {
    const existing = await this.db("app_theme_presets").where({ id }).first();
    if (!existing) throw errors.notFound("Theme preset not found");
    await this.db("app_theme_presets").where({ id }).del();
    return { deleted: true, id };
  }
}
