import type { Knex } from "knex";
import { errors } from "../../common/errors/app-error.js";
import { newId, parseJson, randomToken } from "../../common/ids.js";
import { mysqlUtcDateTimeToIso } from "../../common/mysql-datetime.js";
import { buildPriceQuote } from "../../common/pricing.js";
import {
  addMinutesToTime,
  rangesOverlap,
  resolveScheduleDay,
  timeToMinutes,
} from "../../common/time.js";
import type { Actor } from "../auth/auth.types.js";
import type { AppointmentService, BookedService } from "../appointments/appointment.service.js";
import type {
  CartDaySelection,
  CartErrorCode,
  CartItemError,
  CartItemPayload,
  CartItemView,
  CartOfferPolicySnapshot,
  CartPricingSnapshot,
  CartServiceLine,
  CartTimeBlock,
  CartValidateItemResult,
  CartView,
} from "./cart.types.js";

function hhmm(value: string | null | undefined): string {
  const raw = String(value || "").trim();
  if (!raw) return "00:00";
  const m = raw.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return "00:00";
  return `${String(m[1]).padStart(2, "0")}:${m[2]}`;
}

function withSeconds(value: string): string {
  const t = hhmm(value);
  return t.length === 5 ? `${t}:00` : t;
}

function isTruthyFlag(v: unknown): boolean {
  return v === true || v === 1 || v === "1";
}

function round2(n: number): number {
  return Number(Number(n).toFixed(2));
}

function normalizeServiceLine(raw: Partial<CartServiceLine> & Record<string, unknown>): CartServiceLine {
  const serviceId = String(raw.serviceId ?? raw.service_id ?? "").trim();
  const professionalIdRaw = raw.professionalId ?? raw.professional_id;
  const professionalId =
    professionalIdRaw == null || professionalIdRaw === ""
      ? null
      : String(professionalIdRaw).trim();
  const date = String(raw.date ?? "").slice(0, 10);
  const startTime = hhmm(String(raw.startTime ?? raw.start_time ?? ""));
  const endTimeRaw = raw.endTime ?? raw.end_time;
  const durationMinutes = Math.max(
    1,
    Number(raw.durationMinutes ?? raw.duration_minutes ?? 30) || 30,
  );
  const endTime = endTimeRaw
    ? hhmm(String(endTimeRaw))
    : hhmm(addMinutesToTime(withSeconds(startTime), durationMinutes));
  return {
    serviceId,
    professionalId,
    allowAnyProfessional: Boolean(raw.allowAnyProfessional ?? raw.allow_any_professional ?? false),
    date,
    startTime,
    endTime,
    dayNumber: Math.max(1, Number(raw.dayNumber ?? raw.day_number ?? 1) || 1),
    durationMinutes,
    priceSnapshot: round2(Number(raw.priceSnapshot ?? raw.price_snapshot ?? 0) || 0),
  };
}

function normalizeDaySelection(
  raw: Partial<CartDaySelection> & Record<string, unknown>,
): CartDaySelection {
  return {
    dayNumber: Math.max(1, Number(raw.dayNumber ?? raw.day_number ?? 1) || 1),
    date: String(raw.date ?? "").slice(0, 10),
    startTime: hhmm(String(raw.startTime ?? raw.start_time ?? "")),
    endTime: hhmm(String(raw.endTime ?? raw.end_time ?? "")),
  };
}

function normalizePayload(body: Record<string, unknown>, salonIdFallback?: string): CartItemPayload {
  const bookingType = String(body.bookingType ?? body.booking_type ?? "normal") as CartItemPayload["bookingType"];
  const salonId = String(body.salonId ?? body.salon_id ?? salonIdFallback ?? "").trim();
  const offerIdRaw = body.offerId ?? body.offer_id;
  const offerId =
    offerIdRaw == null || offerIdRaw === "" ? null : String(offerIdRaw).trim();
  const schedulingMode = String(
    body.schedulingMode ?? body.scheduling_mode ?? "continuous",
  ) as CartItemPayload["schedulingMode"];
  const manageRaw = body.packageManageMode ?? body.package_manage_mode;
  const packageManageMode =
    manageRaw == null || manageRaw === ""
      ? null
      : (String(manageRaw) as NonNullable<CartItemPayload["packageManageMode"]>);

  const servicesRaw = Array.isArray(body.services) ? body.services : [];
  const services = servicesRaw.map((s) => normalizeServiceLine(s as any));

  const daysRaw = body.daySelections ?? body.day_selections;
  const daySelections = Array.isArray(daysRaw)
    ? daysRaw.map((d) => normalizeDaySelection(d as any))
    : null;

  const pricingRaw = (body.pricingSnapshot ?? body.pricing_snapshot ?? null) as Record<
    string,
    unknown
  > | null;
  const pricingSnapshot: CartPricingSnapshot | null = pricingRaw
    ? {
        currency: String(pricingRaw.currency ?? "USD"),
        subtotal: round2(Number(pricingRaw.subtotal ?? 0) || 0),
        discount: round2(Number(pricingRaw.discount ?? 0) || 0),
        tax: round2(Number(pricingRaw.tax ?? 0) || 0),
        total: round2(Number(pricingRaw.total ?? 0) || 0),
      }
    : null;

  const policyRaw = (body.offerPolicySnapshot ?? body.offer_policy_snapshot ?? null) as Record<
    string,
    unknown
  > | null;
  let offerPolicySnapshot: CartOfferPolicySnapshot | null = null;
  if (policyRaw) {
    const methodsRaw = policyRaw.paymentMethods ?? policyRaw.payment_methods ?? ["cash", "card"];
    const methods = (Array.isArray(methodsRaw) ? methodsRaw : [methodsRaw])
      .map((m) => String(m).toLowerCase())
      .filter((m): m is "cash" | "card" => m === "cash" || m === "card");
    offerPolicySnapshot = {
      allowCancel: Boolean(policyRaw.allowCancel ?? policyRaw.allow_cancel ?? true),
      allowReschedule: Boolean(policyRaw.allowReschedule ?? policyRaw.allow_reschedule ?? true),
      paymentMethods: methods.length ? methods : ["cash", "card"],
    };
  }

  return {
    bookingType:
      bookingType === "multi_day" || bookingType === "offer" || bookingType === "normal"
        ? bookingType
        : "normal",
    salonId,
    offerId,
    schedulingMode: schedulingMode === "per_service" ? "per_service" : "continuous",
    packageManageMode:
      packageManageMode === "all" || packageManageMode === "per_day" ? packageManageMode : null,
    services,
    daySelections,
    pricingSnapshot,
    offerPolicySnapshot,
  };
}

function itemError(
  code: CartErrorCode,
  message: string,
  extra?: Partial<CartItemError>,
): CartItemError {
  return { code, message, field: null, serviceId: null, dayNumber: null, ...extra };
}

function fingerprintItem(item: CartItemPayload): string {
  const services = [...item.services]
    .map(
      (s) =>
        `${s.serviceId}|${s.professionalId || ""}|${s.date}|${s.startTime}|${s.endTime}|${s.dayNumber}`,
    )
    .sort()
    .join(";");
  return `${item.bookingType}|${item.salonId}|${item.offerId || ""}|${services}`;
}

export class CartService {
  constructor(
    private readonly db: Knex,
    private readonly appointments: AppointmentService,
  ) {}

  private readGuestToken(headers: Record<string, unknown> | undefined): string | null {
    if (!headers) return null;
    const raw = headers["x-guest-cart-token"] ?? headers["X-Guest-Cart-Token"];
    const token = typeof raw === "string" ? raw.trim() : "";
    return token || null;
  }

  /** Issue a new opaque guest cart token (client stores and resends as X-Guest-Cart-Token). */
  issueGuestToken(): string {
    return randomToken(24);
  }

  private async getOrCreateCart(opts: {
    salonId: string;
    userId?: string | null;
    guestToken?: string | null;
    createGuestIfMissing?: boolean;
  }): Promise<{ cart: Record<string, unknown>; guestToken: string | null; created: boolean }> {
    const salonId = String(opts.salonId || "").trim();
    if (!salonId) throw errors.validation("salon_id is required");

    const salon = await this.db("salons").where({ id: salonId }).whereNull("deleted_at").first();
    if (!salon) throw errors.notFound("Salon not found");

    if (opts.userId) {
      let cart = await this.db("booking_carts").where({ user_id: opts.userId, salon_id: salonId }).first();
      if (!cart) {
        const id = newId();
        try {
          await this.db("booking_carts").insert({
            id,
            user_id: opts.userId,
            guest_token: null,
            salon_id: salonId,
          });
        } catch (err: any) {
          // Parallel first-add race on unique (user_id, salon_id).
          if (err?.code !== "ER_DUP_ENTRY") throw err;
        }
        cart = await this.db("booking_carts").where({ user_id: opts.userId, salon_id: salonId }).first();
        return { cart: cart!, guestToken: null, created: true };
      }
      return { cart, guestToken: null, created: false };
    }

    let guestToken = opts.guestToken?.trim() || null;
    if (!guestToken) {
      if (!opts.createGuestIfMissing) throw errors.unauthorized("Guest cart token or login required");
      guestToken = this.issueGuestToken();
    }

    let cart = await this.db("booking_carts").where({ guest_token: guestToken, salon_id: salonId }).first();
    if (!cart) {
      const id = newId();
      try {
        await this.db("booking_carts").insert({
          id,
          user_id: null,
          guest_token: guestToken,
          salon_id: salonId,
        });
      } catch (err: any) {
        // Race: another request created the same guest/salon cart.
        if (err?.code !== "ER_DUP_ENTRY") throw err;
      }
      cart = await this.db("booking_carts").where({ guest_token: guestToken, salon_id: salonId }).first();
      return { cart: cart!, guestToken, created: true };
    }
    return { cart, guestToken, created: false };
  }

  private async loadItems(cartId: string): Promise<CartItemView[]> {
    const rows = await this.db("booking_cart_items").where({ cart_id: cartId }).orderBy("created_at", "asc");
    return rows.map((row) => this.toItemView(row));
  }

  private toItemView(row: Record<string, any>): CartItemView {
    const services = parseJson<any[]>(row.services, []).map((s) => normalizeServiceLine(s));
    const daySelections = parseJson<any[] | null>(row.day_selections, null);
    const pricing = parseJson<Record<string, unknown> | null>(row.pricing_snapshot, null);
    const policy = parseJson<Record<string, unknown> | null>(row.offer_policy_snapshot, null);
    return {
      id: String(row.id),
      bookingType: row.booking_type,
      salonId: String(row.salon_id),
      offerId: row.offer_id ? String(row.offer_id) : null,
      schedulingMode: row.scheduling_mode || "continuous",
      packageManageMode: row.package_manage_mode || null,
      services,
      daySelections: Array.isArray(daySelections)
        ? daySelections.map((d) => normalizeDaySelection(d))
        : null,
      pricingSnapshot: pricing
        ? {
            currency: String(pricing.currency ?? "USD"),
            subtotal: round2(Number(pricing.subtotal ?? 0) || 0),
            discount: round2(Number(pricing.discount ?? 0) || 0),
            tax: round2(Number(pricing.tax ?? 0) || 0),
            total: round2(Number(pricing.total ?? 0) || 0),
          }
        : null,
      offerPolicySnapshot: policy
        ? {
            allowCancel: Boolean(policy.allowCancel ?? policy.allow_cancel ?? true),
            allowReschedule: Boolean(policy.allowReschedule ?? policy.allow_reschedule ?? true),
            paymentMethods: (() => {
              const raw = policy.paymentMethods ?? policy.payment_methods;
              const list = Array.isArray(raw) ? raw : ["cash", "card"];
              return list
                .map((m) => String(m).toLowerCase())
                .filter((m): m is "cash" | "card" => m === "cash" || m === "card");
            })(),
          }
        : null,
      createdAt: mysqlUtcDateTimeToIso(row.created_at) || String(row.created_at),
      updatedAt: mysqlUtcDateTimeToIso(row.updated_at) || String(row.updated_at),
    };
  }

  private toCartView(cart: Record<string, any>, items: CartItemView[], guestToken: string | null): CartView {
    return {
      id: String(cart.id),
      salonId: String(cart.salon_id),
      userId: cart.user_id ? String(cart.user_id) : null,
      guestToken: cart.guest_token ? String(cart.guest_token) : guestToken,
      items,
      createdAt: mysqlUtcDateTimeToIso(cart.created_at) || String(cart.created_at),
      updatedAt: mysqlUtcDateTimeToIso(cart.updated_at) || String(cart.updated_at),
    };
  }

  private assertBasicShape(payload: CartItemPayload) {
    if (!payload.salonId) throw errors.validation("salon_id is required");
    if (!payload.services.length) throw errors.validation("At least one service is required");
    if (payload.bookingType === "offer" && !payload.offerId) {
      throw errors.validation("offer_id is required for offer cart items");
    }
    for (const s of payload.services) {
      if (!s.serviceId) throw errors.validation("service_id is required on each service");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date)) {
        throw errors.validation("Each service requires a valid date (YYYY-MM-DD)");
      }
      if (!s.startTime || !s.endTime) {
        throw errors.validation("Each service requires start_time and end_time");
      }
      if (timeToMinutes(withSeconds(s.endTime)) <= timeToMinutes(withSeconds(s.startTime))) {
        throw errors.validation("Service end_time must be after start_time");
      }
      if (!s.allowAnyProfessional && !s.professionalId) {
        throw errors.validation("professional_id is required unless allow_any_professional is true");
      }
    }
    if (payload.bookingType === "multi_day") {
      const days = payload.daySelections?.length
        ? payload.daySelections
        : [...new Map(payload.services.map((s) => [s.dayNumber, s])).values()].map((s) => ({
            dayNumber: s.dayNumber,
            date: s.date,
            startTime: s.startTime,
            endTime: s.endTime,
          }));
      if (days.length < 1) throw errors.validation("multi_day items require day_selections or dated services");
    }
  }

  async getCart(input: {
    salonId: string;
    actor?: Actor | null;
    headers?: Record<string, unknown>;
  }): Promise<CartView> {
    const userId = input.actor?.role === "customer" ? input.actor.userId : null;
    const guestToken = userId ? null : this.readGuestToken(input.headers);
    const { cart, guestToken: token } = await this.getOrCreateCart({
      salonId: input.salonId,
      userId,
      guestToken,
      createGuestIfMissing: !userId,
    });
    const items = await this.loadItems(String(cart.id));
    return this.toCartView(cart, items, token);
  }

  async addItem(input: {
    actor?: Actor | null;
    headers?: Record<string, unknown>;
    body: Record<string, unknown>;
  }): Promise<CartView> {
    const payload = normalizePayload(input.body);
    this.assertBasicShape(payload);

    const userId = input.actor?.role === "customer" ? input.actor.userId : null;
    const guestToken = userId ? null : this.readGuestToken(input.headers);
    const { cart, guestToken: token } = await this.getOrCreateCart({
      salonId: payload.salonId,
      userId,
      guestToken,
      createGuestIfMissing: !userId,
    });

    // Light checks only — never lock slots.
    if (payload.salonId !== String(cart.salon_id)) {
      throw errors.validation("Cart item salon does not match cart salon");
    }

    const id = newId();
    const manageMode =
      payload.packageManageMode ??
      (payload.bookingType === "offer" ? "all" : payload.bookingType === "multi_day" ? "per_day" : null);

    const pricingSnapshot =
      (await this.tryLivePricingSnapshot(payload, userId)) || payload.pricingSnapshot || null;
    const offerPolicySnapshot =
      payload.offerPolicySnapshot ||
      (payload.offerId ? await this.tryOfferPolicySnapshot(payload.offerId) : null);

    await this.db("booking_cart_items").insert({
      id,
      cart_id: cart.id,
      booking_type: payload.bookingType,
      salon_id: payload.salonId,
      offer_id: payload.offerId,
      scheduling_mode: payload.schedulingMode || "continuous",
      package_manage_mode: manageMode,
      services: JSON.stringify(payload.services),
      day_selections: payload.daySelections ? JSON.stringify(payload.daySelections) : null,
      pricing_snapshot: pricingSnapshot ? JSON.stringify(pricingSnapshot) : null,
      offer_policy_snapshot: offerPolicySnapshot ? JSON.stringify(offerPolicySnapshot) : null,
    });
    await this.db("booking_carts").where({ id: cart.id }).update({ updated_at: this.db.fn.now() });

    const items = await this.loadItems(String(cart.id));
    return this.toCartView(cart, items, token);
  }

  async updateItem(input: {
    itemId: string;
    actor?: Actor | null;
    headers?: Record<string, unknown>;
    body: Record<string, unknown>;
  }): Promise<CartView> {
    const row = await this.db("booking_cart_items").where({ id: input.itemId }).first();
    if (!row) throw errors.notFound("Cart item not found");
    const cart = await this.db("booking_carts").where({ id: row.cart_id }).first();
    if (!cart) throw errors.notFound("Cart not found");
    this.assertCartAccess(cart, input.actor, input.headers);

    const current = this.toItemView(row);
    const body = input.body;
    const mergedBody: Record<string, unknown> = {
      bookingType: current.bookingType,
      salonId: current.salonId,
      offerId: current.offerId,
      schedulingMode: current.schedulingMode,
      packageManageMode: current.packageManageMode,
      pricingSnapshot: current.pricingSnapshot,
      offerPolicySnapshot: current.offerPolicySnapshot,
      ...body,
      services: body.services ?? current.services,
      daySelections: body.daySelections ?? body.day_selections ?? current.daySelections,
    };

    // Targeted patch helpers: update professional/time on a single service line.
    if (body.serviceId || body.service_id) {
      const targetServiceId = String(body.serviceId ?? body.service_id);
      const dayNumber =
        body.dayNumber != null || body.day_number != null
          ? Number(body.dayNumber ?? body.day_number)
          : null;
      mergedBody.services = current.services.map((s) => {
        if (s.serviceId !== targetServiceId) return s;
        if (dayNumber != null && s.dayNumber !== dayNumber) return s;
        const nextProfessionalId =
          body.professionalId !== undefined
            ? (body.professionalId as string | null)
            : body.professional_id !== undefined
              ? (body.professional_id as string | null)
              : s.professionalId;
        const nextAllowAny =
          body.allowAnyProfessional !== undefined
            ? Boolean(body.allowAnyProfessional)
            : body.allow_any_professional !== undefined
              ? Boolean(body.allow_any_professional)
              : s.allowAnyProfessional;
        return normalizeServiceLine({
          ...s,
          professionalId: nextProfessionalId,
          allowAnyProfessional: nextAllowAny,
          date: body.date != null ? String(body.date) : s.date,
          startTime:
            body.startTime != null
              ? String(body.startTime)
              : body.start_time != null
                ? String(body.start_time)
                : s.startTime,
          endTime:
            body.endTime != null
              ? String(body.endTime)
              : body.end_time != null
                ? String(body.end_time)
                : s.endTime,
          durationMinutes:
            body.durationMinutes != null
              ? Number(body.durationMinutes)
              : body.duration_minutes != null
                ? Number(body.duration_minutes)
                : s.durationMinutes,
        });
      });
    }

    const payload = normalizePayload(mergedBody as Record<string, unknown>, String(cart.salon_id));
    this.assertBasicShape(payload);
    if (payload.salonId !== String(cart.salon_id)) {
      throw errors.validation("Cannot move cart item to a different salon");
    }

    const manageMode =
      payload.packageManageMode ??
      (payload.bookingType === "offer" ? "all" : payload.bookingType === "multi_day" ? "per_day" : null);

    const userId = input.actor?.role === "customer" ? input.actor.userId : null;
    const pricingSnapshot =
      (await this.tryLivePricingSnapshot(payload, userId)) || payload.pricingSnapshot || null;
    const offerPolicySnapshot =
      payload.offerPolicySnapshot ||
      (payload.offerId ? await this.tryOfferPolicySnapshot(payload.offerId) : null);

    await this.db("booking_cart_items")
      .where({ id: input.itemId })
      .update({
        booking_type: payload.bookingType,
        offer_id: payload.offerId,
        scheduling_mode: payload.schedulingMode || "continuous",
        package_manage_mode: manageMode,
        services: JSON.stringify(payload.services),
        day_selections: payload.daySelections ? JSON.stringify(payload.daySelections) : null,
        pricing_snapshot: pricingSnapshot ? JSON.stringify(pricingSnapshot) : null,
        offer_policy_snapshot: offerPolicySnapshot ? JSON.stringify(offerPolicySnapshot) : null,
      });
    await this.db("booking_carts").where({ id: cart.id }).update({ updated_at: this.db.fn.now() });

    const items = await this.loadItems(String(cart.id));
    const guestToken = cart.guest_token ? String(cart.guest_token) : this.readGuestToken(input.headers);
    return this.toCartView(cart, items, guestToken);
  }

  private async tryLivePricingSnapshot(
    payload: CartItemPayload,
    userId?: string | null,
  ): Promise<CartPricingSnapshot | null> {
    try {
      const quote = await buildPriceQuote(this.db, {
        salonId: payload.salonId,
        serviceIds: payload.services.map((s) => s.serviceId),
        offerId: payload.offerId,
        userId: userId ?? null,
      });
      return {
        currency: (quote.currency || "usd").toUpperCase(),
        subtotal: quote.subtotal,
        discount: quote.discountAmount,
        tax: quote.taxAmount,
        total: quote.total,
      };
    } catch {
      return null;
    }
  }

  private async tryOfferPolicySnapshot(offerId: string): Promise<CartOfferPolicySnapshot | null> {
    const offer = await this.db("hero_offers").where({ id: offerId }).first();
    if (!offer) return null;
    const methods = String(offer.payment_methods || "both");
    const paymentMethods: Array<"cash" | "card"> =
      methods === "cash" ? ["cash"] : methods === "card" ? ["card"] : ["cash", "card"];
    return {
      allowCancel: isTruthyFlag(offer.allow_cancel ?? 1),
      allowReschedule: isTruthyFlag(offer.allow_reschedule ?? 1),
      paymentMethods,
    };
  }

  async removeItem(input: {
    itemId: string;
    actor?: Actor | null;
    headers?: Record<string, unknown>;
  }): Promise<CartView> {
    const row = await this.db("booking_cart_items").where({ id: input.itemId }).first();
    if (!row) throw errors.notFound("Cart item not found");
    const cart = await this.db("booking_carts").where({ id: row.cart_id }).first();
    if (!cart) throw errors.notFound("Cart not found");
    this.assertCartAccess(cart, input.actor, input.headers);
    await this.db("booking_cart_items").where({ id: input.itemId }).del();
    await this.db("booking_carts").where({ id: cart.id }).update({ updated_at: this.db.fn.now() });
    const items = await this.loadItems(String(cart.id));
    const guestToken = cart.guest_token ? String(cart.guest_token) : this.readGuestToken(input.headers);
    return this.toCartView(cart, items, guestToken);
  }

  async clearCart(input: {
    salonId: string;
    actor?: Actor | null;
    headers?: Record<string, unknown>;
  }): Promise<CartView> {
    const userId = input.actor?.role === "customer" ? input.actor.userId : null;
    const guestToken = userId ? null : this.readGuestToken(input.headers);
    const { cart, guestToken: token } = await this.getOrCreateCart({
      salonId: input.salonId,
      userId,
      guestToken,
      createGuestIfMissing: false,
    });
    await this.db("booking_cart_items").where({ cart_id: cart.id }).del();
    await this.db("booking_carts").where({ id: cart.id }).update({ updated_at: this.db.fn.now() });
    return this.toCartView(cart, [], token);
  }

  /**
   * Merge guest cart into authenticated user cart for the same salon.
   * Policy: keep both items unless exact duplicate fingerprint.
   */
  async merge(input: {
    actor: Actor;
    salonId: string;
    guestToken?: string | null;
    headers?: Record<string, unknown>;
  }): Promise<CartView> {
    if (input.actor.role !== "customer") throw errors.forbidden("Only customers can merge carts");
    const guestToken =
      (input.guestToken || "").trim() || this.readGuestToken(input.headers) || null;
    if (!guestToken) throw errors.validation("guest_token is required to merge");

    const { cart: userCart } = await this.getOrCreateCart({
      salonId: input.salonId,
      userId: input.actor.userId,
    });
    const guestCart = await this.db("booking_carts")
      .where({ guest_token: guestToken, salon_id: input.salonId })
      .first();

    if (!guestCart || String(guestCart.id) === String(userCart.id)) {
      const items = await this.loadItems(String(userCart.id));
      return this.toCartView(userCart, items, null);
    }

    const userItems = await this.loadItems(String(userCart.id));
    const guestItems = await this.loadItems(String(guestCart.id));
    const existing = new Set(userItems.map((i) => fingerprintItem(i)));

    for (const item of guestItems) {
      if (existing.has(fingerprintItem(item))) {
        await this.db("booking_cart_items").where({ id: item.id }).del();
        continue;
      }
      await this.db("booking_cart_items").where({ id: item.id }).update({ cart_id: userCart.id });
      existing.add(fingerprintItem(item));
    }

    await this.db("booking_carts").where({ id: guestCart.id }).del();
    await this.db("booking_carts").where({ id: userCart.id }).update({ updated_at: this.db.fn.now() });

    const items = await this.loadItems(String(userCart.id));
    return this.toCartView(userCart, items, null);
  }

  /** Time blocks in this owner's cart for availability grey-out. */
  async getCartTimeBlocks(input: {
    salonId: string;
    date: string;
    actor?: Actor | null;
    headers?: Record<string, unknown>;
    excludeCartItemId?: string | null;
  }): Promise<CartTimeBlock[]> {
    const userId = input.actor?.role === "customer" ? input.actor.userId : null;
    const guestToken = userId ? null : this.readGuestToken(input.headers);
    if (!userId && !guestToken) return [];

    let cartQuery = this.db("booking_carts").where({ salon_id: input.salonId });
    cartQuery = userId
      ? cartQuery.andWhere({ user_id: userId })
      : cartQuery.andWhere({ guest_token: guestToken });
    const cart = await cartQuery.first();
    if (!cart) return [];

    const items = await this.loadItems(String(cart.id));
    const date = String(input.date).slice(0, 10);
    const blocks: CartTimeBlock[] = [];
    for (const item of items) {
      if (input.excludeCartItemId && item.id === input.excludeCartItemId) continue;
      for (const s of item.services) {
        if (s.date !== date) continue;
        blocks.push({
          cartItemId: item.id,
          date: s.date,
          startTime: withSeconds(s.startTime),
          endTime: withSeconds(s.endTime),
          professionalId: s.professionalId,
        });
      }
    }
    return blocks;
  }

  async validate(input: {
    salonId: string;
    actor?: Actor | null;
    headers?: Record<string, unknown>;
    itemIds?: string[] | null;
    paymentMethod?: "cash" | "card" | null;
  }): Promise<{
    ok: boolean;
    canCheckoutPartial: boolean;
    items: CartValidateItemResult[];
  }> {
    const userId = input.actor?.role === "customer" ? input.actor.userId : null;
    const guestToken = userId ? null : this.readGuestToken(input.headers);
    const { cart } = await this.getOrCreateCart({
      salonId: input.salonId,
      userId,
      guestToken,
      createGuestIfMissing: false,
    });
    let items = await this.loadItems(String(cart.id));
    if (input.itemIds?.length) {
      const wanted = new Set(input.itemIds);
      items = items.filter((i) => wanted.has(i.id));
    }

    const results: CartValidateItemResult[] = [];
    for (const item of items) {
      results.push(
        await this.validateOneItem(item, items, {
          paymentMethod: input.paymentMethod ?? null,
          userId,
        }),
      );
    }

    const ok = results.length > 0 && results.every((r) => r.ok);
    const canCheckoutPartial = results.some((r) => r.ok);
    return { ok, canCheckoutPartial, items: results };
  }

  private async validateOneItem(
    item: CartItemView,
    allItems: CartItemView[],
    opts: { paymentMethod?: "cash" | "card" | null; userId?: string | null },
  ): Promise<CartValidateItemResult> {
    const errs: CartItemError[] = [];

    const salon = await this.db("salons").where({ id: item.salonId }).whereNull("deleted_at").first();
    if (!salon || !isTruthyFlag(salon.is_active ?? 1)) {
      errs.push(itemError("SALON_MISMATCH", "Salon is unavailable", { field: "salon_id" }));
      return { cartItemId: item.id, ok: false, errors: errs };
    }

    if (!item.services.length) {
      errs.push(itemError("INVALID_CART_ITEM", "Cart item has no services"));
    }

    // Offer checks
    if (item.bookingType === "offer" || item.offerId) {
      if (!item.offerId) {
        errs.push(itemError("INVALID_CART_ITEM", "Offer cart item is missing offer_id", { field: "offer_id" }));
      } else {
        const offer = await this.db("hero_offers").where({ id: item.offerId }).first();
        if (!offer || String(offer.salon_id) !== item.salonId) {
          errs.push(
            itemError("OFFER_INACTIVE", "Offer is not available for this salon", {
              field: "offer_id",
            }),
          );
        } else {
          // Match AppointmentService.create + quote rules:
          // - is_active / campaign ended (ends_at < now) block the offer entirely
          // - starts_at / ends_at window is checked against SELECTED visit dates, not wall-clock now
          //   (a future-dated campaign is bookable when chosen dates fall inside the window)
          if (!isTruthyFlag(offer.is_active)) {
            errs.push(itemError("OFFER_INACTIVE", "Offer is inactive", { field: "offer_id" }));
          }
          if (offer.ends_at && new Date(offer.ends_at).getTime() < Date.now()) {
            // Same gate as buildPriceQuote — expired campaigns cannot be quoted/booked.
            errs.push(itemError("OFFER_EXPIRED", "Offer has expired", { field: "offer_id" }));
          }

          const offerStartDate = offer.starts_at ? String(offer.starts_at).slice(0, 10) : null;
          const offerEndDate = offer.ends_at ? String(offer.ends_at).slice(0, 10) : null;
          const visitDates = [
            ...new Set(
              [
                ...item.services.map((s) => String(s.date || "").slice(0, 10)),
                ...(item.daySelections || []).map((d) => String(d.date || "").slice(0, 10)),
              ].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
            ),
          ];

          for (const date of visitDates) {
            if (offerStartDate && date < offerStartDate) {
              errs.push(
                itemError(
                  "OFFER_INACTIVE",
                  `Selected date is before this offer starts (${offerStartDate})`,
                  { field: "date", dayNumber: item.services.find((s) => s.date === date)?.dayNumber ?? null },
                ),
              );
            }
            if (offerEndDate && date > offerEndDate) {
              errs.push(
                itemError(
                  "OFFER_EXPIRED",
                  `Selected date is after this offer ends (${offerEndDate})`,
                  { field: "date", dayNumber: item.services.find((s) => s.date === date)?.dayNumber ?? null },
                ),
              );
            }
          }

          if (opts.paymentMethod) {
            const methods = String(offer.payment_methods || "both");
            if (methods !== "both" && methods !== opts.paymentMethod) {
              errs.push(
                itemError("INVALID_CART_ITEM", `This offer only allows ${methods} payment`, {
                  field: "offer_id",
                }),
              );
            }
          }
        }
      }
    }

    // Service / professional / slot checks
    for (const s of item.services) {
      const service = await this.db("services").where({ id: s.serviceId }).first();
      if (!service || !isTruthyFlag(service.is_active)) {
        errs.push(
          itemError("SERVICE_INACTIVE", "Service is unavailable", {
            field: "service_id",
            serviceId: s.serviceId,
            dayNumber: s.dayNumber,
          }),
        );
        continue;
      }
      if (service.salon_id && String(service.salon_id) !== item.salonId) {
        errs.push(
          itemError("SALON_MISMATCH", "Service does not belong to this salon", {
            field: "service_id",
            serviceId: s.serviceId,
            dayNumber: s.dayNumber,
          }),
        );
      }

      let professionalId = s.professionalId;
      if (!professionalId && s.allowAnyProfessional) {
        // Defer resolution to checkout; skip inactive check.
      } else if (!professionalId) {
        errs.push(
          itemError("INVALID_CART_ITEM", "Professional is required", {
            field: "professional_id",
            serviceId: s.serviceId,
            dayNumber: s.dayNumber,
          }),
        );
      } else {
        const pro = await this.db("professionals").where({ id: professionalId }).first();
        if (!pro || !isTruthyFlag(pro.is_active)) {
          errs.push(
            itemError("PROFESSIONAL_INACTIVE", "Professional is unavailable", {
              field: "professional_id",
              serviceId: s.serviceId,
              dayNumber: s.dayNumber,
            }),
          );
        } else if (pro.salon_id && String(pro.salon_id) !== item.salonId) {
          errs.push(
            itemError("SALON_MISMATCH", "Professional does not belong to this salon", {
              field: "professional_id",
              serviceId: s.serviceId,
              dayNumber: s.dayNumber,
            }),
          );
        } else {
          // Outside hours / schedule
          const scheduleRow = await this.db("professional_schedules")
            .where({ professional_id: professionalId })
            .first();
          const schedule = parseJson<{ days?: Record<string, any> }>(scheduleRow?.schedule, {});
          const day = resolveScheduleDay(schedule, s.date);
          if (!day.open || !day.start || !day.end) {
            errs.push(
              itemError("SLOT_OUTSIDE_HOURS", "Professional is not working on this date", {
                field: "date",
                serviceId: s.serviceId,
                dayNumber: s.dayNumber,
              }),
            );
          } else {
            const startMin = timeToMinutes(withSeconds(s.startTime));
            const endMin = timeToMinutes(withSeconds(s.endTime));
            const openStart = timeToMinutes(withSeconds(day.start));
            const openEnd = timeToMinutes(withSeconds(day.end));
            if (startMin < openStart || endMin > openEnd) {
              errs.push(
                itemError("SLOT_OUTSIDE_HOURS", "Selected time is outside working hours", {
                  field: "start_time",
                  serviceId: s.serviceId,
                  dayNumber: s.dayNumber,
                }),
              );
            }
          }

          // Real appointment conflicts (cart does not lock)
          const busy = await this.appointments.getBusyIntervals(s.date, [professionalId]);
          const taken = busy.some((b) =>
            rangesOverlap(
              withSeconds(s.startTime),
              withSeconds(s.endTime),
              String(b.start_time),
              String(b.end_time),
            ),
          );
          if (taken) {
            errs.push(
              itemError("SLOT_TAKEN", "This time slot is no longer available", {
                field: "start_time",
                serviceId: s.serviceId,
                dayNumber: s.dayNumber,
              }),
            );
          }
        }
      }
    }

    // Internal cart overlaps (same owner, other items)
    for (const other of allItems) {
      if (other.id === item.id) continue;
      for (const a of item.services) {
        for (const b of other.services) {
          if (a.date !== b.date) continue;
          // Same customer cannot occupy two overlapping times (any pro / any item).
          const timeOverlap = rangesOverlap(
            withSeconds(a.startTime),
            withSeconds(a.endTime),
            withSeconds(b.startTime),
            withSeconds(b.endTime),
          );
          if (timeOverlap) {
            errs.push(
              itemError("CART_INTERNAL_CONFLICT", "Conflicts with another item in your cart", {
                field: "start_time",
                serviceId: a.serviceId,
                dayNumber: a.dayNumber,
              }),
            );
          }
        }
      }
    }

    // Price re-quote
    let pricing: CartValidateItemResult["pricing"];
    try {
      const serviceIds = item.services.map((s) => s.serviceId);
      const quote = await buildPriceQuote(this.db, {
        salonId: item.salonId,
        serviceIds,
        offerId: item.offerId,
        userId: opts.userId ?? null,
      });
      pricing = {
        total: quote.total,
        currency: (quote.currency || "usd").toUpperCase(),
        subtotal: quote.subtotal,
        discount: quote.discountAmount,
        tax: quote.taxAmount,
      };
      const oldTotal = item.pricingSnapshot?.total;
      if (oldTotal != null && Math.abs(Number(oldTotal) - quote.total) > 0.009) {
        errs.push(
          itemError("PRICE_CHANGED", "Price has changed since item was added", {
            field: "pricing_snapshot",
            oldPrice: round2(Number(oldTotal)),
            newPrice: quote.total,
          }),
        );
      }
    } catch (e: any) {
      const msg = String(e?.message || "Unable to quote cart item");
      if (/inactive|invalid/i.test(msg)) {
        errs.push(itemError("SERVICE_INACTIVE", msg, { field: "service_id" }));
      } else if (/expired/i.test(msg)) {
        errs.push(itemError("OFFER_EXPIRED", msg, { field: "offer_id" }));
      } else if (/not active/i.test(msg)) {
        errs.push(itemError("OFFER_INACTIVE", msg, { field: "offer_id" }));
      } else {
        errs.push(itemError("INVALID_CART_ITEM", msg));
      }
    }

    // Deduplicate identical errors
    const seen = new Set<string>();
    const unique = errs.filter((e) => {
      const key = `${e.code}|${e.serviceId}|${e.dayNumber}|${e.field}|${e.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    return {
      cartItemId: item.id,
      ok: unique.length === 0,
      errors: unique,
      pricing,
    };
  }

  async checkout(input: {
    actor: Actor;
    salonId: string;
    itemIds: string[];
    paymentMethod: "cash" | "card";
    paymentIntentId?: string | null;
  }): Promise<{
    ok: boolean;
    booked: Array<{
      cartItemId: string;
      bookingType: string;
      appointmentIds: string[];
      groupBookingId: string | null;
      referenceId: string | null;
      mainBookingId?: string | null;
      paymentHold?: boolean;
    }>;
    failed: Array<{ cartItemId: string; errors: CartItemError[] }>;
  }> {
    if (input.actor.role !== "customer") {
      throw errors.forbidden("Only customers can checkout a booking cart");
    }
    if (!input.itemIds.length) throw errors.validation("item_ids is required");

    const { cart } = await this.getOrCreateCart({
      salonId: input.salonId,
      userId: input.actor.userId,
    });
    const allItems = await this.loadItems(String(cart.id));
    const selected = allItems.filter((i) => input.itemIds.includes(i.id));
    if (!selected.length) throw errors.validation("No matching cart items found");

    const validation = await this.validate({
      salonId: input.salonId,
      actor: input.actor,
      itemIds: selected.map((i) => i.id),
      paymentMethod: input.paymentMethod,
    });
    const byId = new Map(validation.items.map((v) => [v.cartItemId, v]));

    const booked: Array<{
      cartItemId: string;
      bookingType: string;
      appointmentIds: string[];
      groupBookingId: string | null;
      referenceId: string | null;
      mainBookingId?: string | null;
      paymentHold?: boolean;
    }> = [];
    const failed: Array<{ cartItemId: string; errors: CartItemError[] }> = [];

    // Card + single intent only safe for one chargeable selection.
    const cardIntent = input.paymentMethod === "card" ? input.paymentIntentId || null : null;
    if (input.paymentMethod === "card" && cardIntent && selected.length > 1) {
      const validCount = validation.items.filter((v) => v.ok).length;
      if (validCount > 1) {
        throw errors.business(
          "Card checkout with a single payment_intent_id supports one cart item at a time. Checkout items separately, or omit payment_intent_id to create payment holds.",
        );
      }
    }

    for (const item of selected) {
      const result = byId.get(item.id);
      if (!result?.ok) {
        failed.push({ cartItemId: item.id, errors: result?.errors || [itemError("INVALID_CART_ITEM", "Validation failed")] });
        continue;
      }

      try {
        const created = await this.createAppointmentsForItem({
          actor: input.actor,
          item,
          paymentMethod: input.paymentMethod,
          paymentIntentId: cardIntent,
        });
        await this.db("booking_cart_items").where({ id: item.id }).del();
        booked.push({
          cartItemId: item.id,
          bookingType: item.bookingType,
          appointmentIds: created.appointmentIds,
          groupBookingId: created.groupBookingId,
          referenceId: created.referenceId,
          mainBookingId: created.mainBookingId,
          paymentHold: created.paymentHold,
        });
      } catch (e: any) {
        const message = String(e?.message || "Booking failed");
        let code: CartErrorCode = "INVALID_CART_ITEM";
        if (/already booked|overlap|conflict/i.test(message)) code = "SLOT_TAKEN";
        else if (/inactive/i.test(message) && /professional/i.test(message)) code = "PROFESSIONAL_INACTIVE";
        else if (/inactive|invalid/i.test(message) && /service/i.test(message)) code = "SERVICE_INACTIVE";
        else if (/expired/i.test(message)) code = "OFFER_EXPIRED";
        else if (/offer/i.test(message) && /active/i.test(message)) code = "OFFER_INACTIVE";
        failed.push({
          cartItemId: item.id,
          errors: [itemError(code, message, { field: "start_time" })],
        });
      }
    }

    if (booked.length) {
      await this.db("booking_carts").where({ id: cart.id }).update({ updated_at: this.db.fn.now() });
    }

    return {
      ok: failed.length === 0 && booked.length > 0,
      booked,
      failed,
    };
  }

  /**
   * Map one cart item onto existing AppointmentService.create path(s).
   * Offer / multi-day / multi-date normal → shared groupBookingId, one create per day.
   */
  private async createAppointmentsForItem(input: {
    actor: Actor;
    item: CartItemView;
    paymentMethod: "cash" | "card";
    paymentIntentId?: string | null;
  }) {
    const { item, actor, paymentMethod } = input;
    const byDay = new Map<string, CartServiceLine[]>();
    for (const s of item.services) {
      const key = `${s.dayNumber}|${s.date}`;
      const list = byDay.get(key) || [];
      list.push(s);
      byDay.set(key, list);
    }

    const dayEntries = [...byDay.entries()].sort((a, b) => {
      const [dayA, dateA] = a[0].split("|");
      const [dayB, dateB] = b[0].split("|");
      return Number(dayA) - Number(dayB) || String(dateA).localeCompare(String(dateB));
    });

    const needsGroup =
      item.bookingType === "offer" ||
      item.bookingType === "multi_day" ||
      dayEntries.length > 1;
    const groupBookingId = needsGroup ? newId() : null;
    const offerId = item.bookingType === "offer" ? item.offerId : item.offerId || null;

    // Card without intent → payment holds (existing confirm-payment flow).
    const useHold = paymentMethod === "card" && !input.paymentIntentId;

    // Live quote for chargeable total (offer package / single day).
    const quote = await buildPriceQuote(this.db, {
      salonId: item.salonId,
      serviceIds: item.services.map((s) => s.serviceId),
      offerId,
      userId: actor.userId,
    });

    const appointmentIds: string[] = [];
    let referenceId: string | null = null;
    let mainBookingId: string | null = null;

    try {
      for (let i = 0; i < dayEntries.length; i++) {
        const [, services] = dayEntries[i]!;
        const date = services[0]!.date;
        const startTime = services
          .map((s) => s.startTime)
          .sort((a, b) => timeToMinutes(withSeconds(a)) - timeToMinutes(withSeconds(b)))[0]!;

        const bookedServices: BookedService[] = services.map((s) => ({
          id: s.serviceId,
          duration_minutes: s.durationMinutes,
          price: s.priceSnapshot,
          professional_id: s.professionalId || undefined,
          scheduled_start_time: withSeconds(s.startTime),
          scheduled_end_time: withSeconds(s.endTime),
        }));

        // Offer siblings bill $0; primary holds package total. Non-offer multi-day: each day quoted alone.
        let totalAmount: number | undefined;
        if (offerId && groupBookingId) {
          totalAmount = i === 0 ? quote.total : 0;
        }

        const created = await this.appointments.create({
          actor,
          salonId: item.salonId,
          appointmentDate: date,
          startTime: withSeconds(startTime),
          services: bookedServices,
          professionalId: services[0]?.professionalId || undefined,
          paymentMethod,
          offerId,
          groupBookingId,
          isPaymentHold: useHold,
          paymentIntentId: !useHold && i === 0 ? input.paymentIntentId || undefined : undefined,
          totalAmount,
          bookingSource: "customer",
        });

        const apptId = String((created as any).id);
        appointmentIds.push(apptId);
        if (!referenceId) referenceId = (created as any).reference_id || (created as any).referenceId || null;
        if (!mainBookingId) {
          mainBookingId =
            (created as any).main_id ||
            (created as any).mainId ||
            (created as any).main_booking_id ||
            null;
        }
      }
    } catch (err) {
      // Roll back partial multi-day/offer creates for THIS cart item only so checkout failure
      // does not leave orphan day-1 rows while the cart line remains.
      if (appointmentIds.length) {
        try {
          if (groupBookingId) {
            await this.db("appointments").where({ group_booking_id: groupBookingId }).del();
            await this.db("main_bookings").where({ group_booking_id: groupBookingId }).del();
          } else {
            const mains = await this.db("appointments")
              .whereIn("id", appointmentIds)
              .whereNotNull("main_id")
              .select("main_id");
            await this.db("appointments").whereIn("id", appointmentIds).del();
            const mainIds = [...new Set(mains.map((r) => String(r.main_id)).filter(Boolean))];
            if (mainIds.length) await this.db("main_bookings").whereIn("id", mainIds).del();
          }
        } catch {
          // Best-effort cleanup; rethrow original booking error.
        }
      }
      throw err;
    }

    return {
      appointmentIds,
      groupBookingId,
      referenceId,
      mainBookingId,
      paymentHold: useHold,
    };
  }

  private assertCartAccess(
    cart: Record<string, any>,
    actor?: Actor | null,
    headers?: Record<string, unknown>,
  ) {
    if (actor?.role === "customer" && cart.user_id && cart.user_id === actor.userId) return;
    const guestToken = this.readGuestToken(headers);
    if (cart.guest_token && guestToken && cart.guest_token === guestToken) return;
    if (actor?.role === "admin") throw errors.forbidden("Admin cart access is not supported");
    throw errors.forbidden("You do not have access to this cart");
  }
}
