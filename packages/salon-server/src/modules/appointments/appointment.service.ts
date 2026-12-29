import type { Knex } from "knex";
import { toPublicAssetUrl } from "../../common/assets.js";
import {
  assertNonOfferDayCapacity,
  parseSalonBusinessHours,
  salonHoursWindowForDate,
} from "../../common/day-capacity.js";
import {
  buildDiagnosticsSummary,
  buildProfessionalDiagnostics,
  clockToMinutes,
  computeFreeWindows,
  generateSlotsFromFreeWindows,
  intersectShiftWithSalon,
  minutesToClock,
  type AvailabilityDiagnostics,
  type MinuteInterval,
  type ProfessionalDiagnostics,
  type UserBusyInterval,
} from "../../common/availability-diagnostics.js";
import { errors } from "../../common/errors/app-error.js";
import { newId, parseJson } from "../../common/ids.js";
import { mysqlUtcDateTimeToIso } from "../../common/mysql-datetime.js";
import { parsePagination } from "../../common/pagination.js";
import { applyAppointmentListFilters, listAdminLedger } from "./admin-ledger.js";
import { assertNotPastCutoff, computeFee, computeMissedFee } from "../../common/policies.js";
import {
  buildPriceQuote,
  expectedChargeCentsForAppointment,
  quoteFromAppointmentServices,
  quoteGroupBookingFromAppointments,
  recordPromoRedemption,
} from "../../common/pricing.js";
import {
  computePackageRetainedAmountUsd,
  feeBaseAmountUsd,
  isCardPaymentCollected,
  isOfferPackageAppointment,
  resolvePackageSettlementStatus,
  visitShareBreakdown,
  type SettlementAppointmentLike,
} from "../../common/package-settlement.js";
import { assertStatusTransition, isTerminalStatus } from "../../common/status-machine.js";
import { assertCompleteProfile } from "../../common/validation-rules.js";
import {
  addMinutesToTime,
  hoursUntilAppointment,
  normalizeAppointmentStatus,
  rangesOverlap,
  resolveScheduleDay,
  timeToMinutes,
  zonedNowParts,
} from "../../common/time.js";
import {
  MAX_OFFER_WINDOW_DAYS,
  PAYMENT_HOLD_TTL_MINUTES,
  SAME_DAY_LEAD_MINUTES,
  SLOT_STEP_MINUTES,
} from "../../config/constants.js";
import type { Actor } from "../auth/auth.types.js";
import { AppointmentMailer } from "../mail/appointment-mailer.js";
import { NotificationService } from "../notifications/notification.service.js";
import {
  PaymentService,
} from "../payments/payment.service.js";
import { OutstandingFeesService } from "../payments/outstanding-fees.js";
import type { MainBookingService } from "./main-booking.service.js";
import { ReferenceService } from "../shared/reference.service.js";

function parseRescheduleCountFromNotes(notes: string | null | undefined): number {
  const match = String(notes || "").match(/\[RESCHEDULE_COUNT:(\d+)\]/i);
  if (!match?.[1]) return 0;
  const n = parseInt(match[1], 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function parseRescheduledFromId(notes: string | null | undefined): string | null {
  const match = String(notes || "").match(/\[RESCHEDULED_FROM:([0-9a-f-]{36})\]/i);
  return match?.[1] ? match[1].trim() : null;
}

/** Merge singular + plural exclude IDs into a unique list (availability / busy queries). */
export function normalizeExcludeAppointmentIds(
  ...parts: Array<string | string[] | null | undefined>
): string[] {
  const out = new Set<string>();
  for (const part of parts) {
    if (part == null || part === "") continue;
    if (Array.isArray(part)) {
      for (const id of part) {
        const s = String(id || "").trim();
        if (s) out.add(s);
      }
    } else {
      const s = String(part).trim();
      if (s) out.add(s);
    }
  }
  return [...out];
}

/** Offer packages = whole-package manage; multi-day / by-service (no offer) = per day. */
export type PackageManageMode = "all" | "per_day" | null;

export function resolvePackageManageMode(input: {
  offer_id?: string | null;
  group_booking_id?: string | null;
}): PackageManageMode {
  if (!input.group_booking_id) return null;
  return input.offer_id ? "all" : "per_day";
}

/** Effective reschedule count: DB column and/or web notes tag (cancel+create path). */
function effectiveRescheduleCount(appt: {
  reschedule_count?: number | string | null;
  notes?: string | null;
}): number {
  const fromCol = Number(appt?.reschedule_count) || 0;
  const fromNotes = parseRescheduleCountFromNotes(appt?.notes);
  return Math.max(fromCol, fromNotes);
}

export type BookedService = {
  id: string;
  name?: string;
  duration_minutes?: number;
  price?: number;
  professional_id?: string;
  professional_name?: string;
  professional?: { id: string; name?: string; role?: string; image_url?: string | null };
  /** Optional per-service schedule (schedule-by-service with gaps). */
  scheduled_start_time?: string | null;
  scheduled_end_time?: string | null;
};

/** Stamp services onto a timeline. Honors explicit start/end so gaps are preserved. */
function stampServiceSchedule<T extends BookedService>(
  services: T[],
  fallbackStart: string,
): Array<T & { scheduled_start_time: string; scheduled_end_time: string; duration_minutes: number }> {
  let cursor = normalizeTime(fallbackStart);
  return services.map((service) => {
    const durationMinutes = Number(service.duration_minutes || 30);
    const explicitStart = service.scheduled_start_time
      ? normalizeTime(String(service.scheduled_start_time))
      : null;
    const segmentStart = explicitStart || cursor;
    const explicitEnd = service.scheduled_end_time
      ? normalizeTime(String(service.scheduled_end_time))
      : null;
    const segmentEnd = explicitEnd || addMinutesToTime(segmentStart, durationMinutes);
    if (timeToMinutes(segmentEnd) <= timeToMinutes(segmentStart)) {
      throw errors.validation("Service end time must be after start time");
    }
    cursor = segmentEnd;
    return {
      ...service,
      duration_minutes: durationMinutes,
      scheduled_start_time: segmentStart,
      scheduled_end_time: segmentEnd,
    };
  });
}

function scheduleBounds(
  stamped: Array<{ scheduled_start_time: string; scheduled_end_time: string; duration_minutes?: number }>,
): { start: string; end: string; duration: number } {
  const starts = stamped.map((s) => String(s.scheduled_start_time)).sort();
  const ends = stamped.map((s) => String(s.scheduled_end_time)).sort();
  const duration = stamped.reduce((sum, s) => sum + Number(s.duration_minutes || 0), 0);
  return {
    start: starts[0]!,
    end: ends[ends.length - 1]!,
    duration,
  };
}

export type BookingSource = "pos" | "customer" | "admin";

const BOOKING_SOURCES = new Set<BookingSource>(["pos", "customer", "admin"]);

export function resolveBookingSource(
  actor: Actor,
  explicit?: string | null,
  inherited?: string | null,
): BookingSource {
  const normalize = (value: string | null | undefined): BookingSource | null => {
    const raw = String(value || "")
      .trim()
      .toLowerCase();
    return BOOKING_SOURCES.has(raw as BookingSource) ? (raw as BookingSource) : null;
  };

  const fromClient = normalize(explicit);
  if (fromClient) {
    // Customers can only create customer-sourced bookings.
    if (actor.role === "customer") return "customer";
    // Admins must not spoof customer channel.
    if (fromClient === "customer") return "admin";
    return fromClient;
  }

  const fromPrior = normalize(inherited);
  if (fromPrior) return fromPrior;

  return actor.role === "customer" ? "customer" : "admin";
}

export type CreateAppointmentInput = {
  actor: Actor;
  salonId: string;
  appointmentDate: string;
  startTime: string;
  services: BookedService[];
  professionalId?: string;
  paymentMethod: "cash" | "card" | "other";
  offerId?: string | null;
  groupBookingId?: string | null;
  notes?: string;
  walkinContact?: Record<string, unknown> | null;
  isPaymentHold?: boolean;
  paymentIntentId?: string | null;
  /** Client total amount: used in multi-day package booking to distinguish primary charging day (>0) vs sibling days (0) */
  totalAmount?: number;
  customerUserId?: string | null;
  promoCode?: string | null;
  /** When replacing an existing booking (reschedule/reassign), ignore its segments for overlap checks. */
  excludeAppointmentId?: string | null;
  /**
   * Admin desk collection (POS / front desk): mark paid without Stripe PaymentIntent.
   * Ignored when paymentIntentId is present or actor is not admin.
   */
  markCollected?: boolean;
  /** Where the booking was created: pos | customer | admin */
  bookingSource?: BookingSource | string | null;
};

export class AppointmentService {
  constructor(
    private readonly db: Knex,
    private readonly references: ReferenceService,
    private readonly payments: PaymentService,
    private readonly notifications: NotificationService,
    private readonly appointmentMailer?: AppointmentMailer,
    private readonly outstandingFees?: OutstandingFeesService,
    private readonly mainBookings?: MainBookingService,
  ) {}

  /** Load group siblings (including self) for visit-share / fee-base math. */
  private async loadSettlementSiblings(
    appt: SettlementAppointmentLike,
  ): Promise<SettlementAppointmentLike[]> {
    const groupId = String(appt.group_booking_id || "").trim();
    if (!groupId) return [appt];
    const rows = await this.db("appointments").where({ group_booking_id: groupId });
    return rows.length ? rows : [appt];
  }

  private async resolveFeeBaseForAppointment(
    appt: SettlementAppointmentLike,
  ): Promise<{
    amount: number;
    visitShare: number;
    breakdown: ReturnType<typeof visitShareBreakdown>;
    siblings: SettlementAppointmentLike[];
  }> {
    const siblings = await this.loadSettlementSiblings(appt);
    const salonTax = appt.salon_id
      ? await this.db("tax_policies").where({ salon_id: appt.salon_id }).first()
      : null;
    const taxEnabled =
      salonTax && (salonTax.tax_enabled === true || salonTax.tax_enabled === 1);
    const taxPercent = taxEnabled ? Number(salonTax.tax_percentage ?? 0) || 0 : 0;
    const opts = { siblings, taxPercent };
    const breakdown = visitShareBreakdown(appt, opts);
    return {
      amount: feeBaseAmountUsd(appt, opts),
      visitShare: breakdown.totalUsd,
      breakdown,
      siblings,
    };
  }

  /**
   * Admin collects cash for a visit without changing appointment status.
   * Offer packages collect that visit's share (not Day-1 full package total).
   */
  async markCashCollected(actor: Actor, id: string) {
    if (actor.role !== "admin") throw errors.forbidden();
    const appt = await this.db("appointments").where({ id }).first();
    if (!appt) throw errors.notFound("Appointment not found");
    if (actor.adminType !== "super_admin" && (!actor.salonId || actor.salonId !== appt.salon_id)) {
      throw errors.forbidden();
    }
    if (String(appt.payment_method || "").toLowerCase() !== "cash") {
      throw errors.business("Only cash appointments can be marked collected this way");
    }
    if (String(appt.payment_status || "").toLowerCase() === "paid") {
      return this.getById(actor, id);
    }
    if (["cancelled", "no_show"].includes(String(appt.status))) {
      throw errors.business("Cannot collect payment for a cancelled or missed appointment");
    }

    const { amount } = await this.resolveFeeBaseForAppointment(appt);
    if (amount <= 0.009) {
      throw errors.business("Nothing to collect for this visit");
    }

    await this.db("appointments").where({ id }).update({
      payment_status: "paid",
      updated_at: this.db.fn.now(),
    });

    const existingCharge = await this.db("appointment_payments")
      .where({
        appointment_id: id,
        payment_type: "booking_charge",
        direction: "charge",
      })
      .first();
    if (!existingCharge) {
      await this.payments.recordLedger({
        appointmentId: id,
        userId: appt.user_id || null,
        paymentType: "booking_charge",
        direction: "charge",
        amountUsd: amount,
        meta: {
          collected_via: "admin_cash_collect",
          payment_method: "cash",
          visit_share_usd: amount,
          group_booking_id: appt.group_booking_id || null,
          walkin: Boolean(!appt.user_id && appt.walkin_contact),
        },
      });
    }

    void this.appointmentMailer?.sendEvent({
      event: "booked",
      salonId: appt.salon_id,
      appointment: {
        ...(appt as Record<string, unknown>),
        payment_status: "paid",
        payment_method: "cash",
        total_amount: amount,
      },
      actorRole: actor.role,
      money: {
        chargedUsd: amount,
        includeInvoice: true,
      },
    });

    return this.getById(actor, id);
  }

  async list(actor: Actor, query: Record<string, unknown>, salonScope: string | null) {
    const { page, pageSize, offset } = parsePagination(query);
    const q = applyAppointmentListFilters(this.db("appointments"), actor, query, salonScope);
    const totalRow = await q.clone().count({ c: "*" }).first();
    const sortDir = String(query.sortDir || "").toLowerCase() === "asc" ? "asc" : "desc";
    const items = await q.clone().orderBy("appointment_date", sortDir).orderBy("start_time", sortDir).limit(pageSize).offset(offset);
    return { items: await this.decorateAppointments(items), page, pageSize, total: Number(totalRow?.c ?? 0) };
  }

  /** Admin tables: one page of deal blocks, with sibling visits included for the current page only. */
  async listLedger(actor: Actor, query: Record<string, unknown>, salonScope: string | null) {
    return listAdminLedger(this.db, actor, query, salonScope, (rows) => this.decorateAppointments(rows));
  }

  /**
   * Lightweight admin KPI/tab counts for a date window.
   * Uses SQL aggregates only — no row decoration / full ledger download.
   * `from` bounds the catalog (history start through future when `to` omitted).
   */
  async summary(actor: Actor, query: Record<string, unknown>, salonScope: string | null) {
    const today = String(query.today || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const from = query.from != null && String(query.from).trim() !== "" ? String(query.from).slice(0, 10) : null;
    const to = query.to != null && String(query.to).trim() !== "" ? String(query.to).slice(0, 10) : null;
    const nowClock = String(query.nowTime || "").trim() || (() => {
      const d = new Date();
      return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:00`;
    })();

    let q = this.db("appointments");
    if (actor.role === "customer") q = q.where({ user_id: actor.userId });
    else if (salonScope) q = q.where({ salon_id: salonScope });
    if (query.userId) q = q.andWhere({ user_id: String(query.userId) });
    if (from) q = q.andWhere("appointment_date", ">=", from);
    if (to) q = q.andWhere("appointment_date", "<=", to);

    // Match list(): hide abandoned holds / in-flight payment holds.
    q = q.where((builder) => {
      builder
        .whereNull("cancellation_reason")
        .orWhereNotIn("cancellation_reason", ["payment_abandoned", "hold_expired"]);
    });
    q = q.where((builder) => {
      builder.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
    });

    const terminal = ["cancelled", "completed", "no_show", "missed"];
    const row = await q
      .clone()
      .select(
        this.db.raw("COUNT(*) as total"),
        this.db.raw(
          "SUM(CASE WHEN appointment_date = ? AND status NOT IN (?, ?, ?, ?) THEN 1 ELSE 0 END) as today_count",
          [today, ...terminal],
        ),
        this.db.raw(
          "SUM(CASE WHEN appointment_date > ? AND status NOT IN (?, ?, ?, ?) THEN 1 ELSE 0 END) as upcoming_count",
          [today, ...terminal],
        ),
        this.db.raw(
          `SUM(CASE WHEN appointment_date < ? OR (appointment_date <= ? AND status IN (?, ?, ?, ?)) THEN 1 ELSE 0 END) as past_count`,
          [today, today, ...terminal],
        ),
        this.db.raw(
          `SUM(CASE WHEN status IN ('confirmed','pending')
            AND (rescheduled_to_id IS NULL OR rescheduled_to_id = '')
            AND (cancellation_reason IS NULL OR cancellation_reason <> 'rescheduled')
            AND (
              appointment_date < ?
              OR (
                appointment_date = ?
                AND COALESCE(NULLIF(end_time,''), NULLIF(start_time,''), '00:00:00') <= ?
              )
            )
            THEN 1 ELSE 0 END) as needs_status_count`,
          [today, today, nowClock],
        ),
        this.db.raw(
          `SUM(CASE WHEN status IN ('confirmed','pending')
            AND (rescheduled_to_id IS NULL OR rescheduled_to_id = '')
            AND (cancellation_reason IS NULL OR cancellation_reason <> 'rescheduled')
            THEN 1 ELSE 0 END) as confirmed_count`,
        ),
        this.db.raw(
          `SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_count`,
        ),
        this.db.raw(
          `SUM(CASE WHEN status IN ('cancelled','no_show','missed')
            OR (rescheduled_to_id IS NOT NULL AND rescheduled_to_id <> '')
            OR cancellation_reason = 'rescheduled'
            THEN 1 ELSE 0 END) as cancelled_or_voided_count`,
        ),
        this.db.raw(
          `SUM(CASE WHEN (payment_status IS NULL OR payment_status = '' OR LOWER(payment_status) = 'unpaid')
            AND status NOT IN ('cancelled','no_show','missed')
            THEN 1 ELSE 0 END) as pending_payment_count`,
        ),
      )
      .first();

    const n = (v: unknown) => Number(v ?? 0) || 0;
    return {
      from,
      to,
      today,
      total: n(row?.total),
      todayCount: n(row?.today_count),
      upcomingCount: n(row?.upcoming_count),
      pastCount: n(row?.past_count),
      needsStatusCount: n(row?.needs_status_count),
      confirmed: n(row?.confirmed_count),
      completed: n(row?.completed_count),
      pendingPayment: n(row?.pending_payment_count),
      cancelledOrVoided: n(row?.cancelled_or_voided_count),
    };
  }

  async getById(actor: Actor, id: string) {
    const row = await this.db("appointments").where({ id }).first();
    if (!row) throw errors.notFound("Appointment not found");
    this.assertCanRead(actor, row);
    const payments = await this.payments.listForAppointment(id);
    const [decorated] = await this.decorateAppointments([row]);
    return { ...decorated, segments: decorated.appointment_segments ?? [], payments };
  }

  /**
   * Professional availability for a date.
   * Additive fields (effectiveStart/End, diagnostics) never remove existing keys.
   * Overlap rule: half-open [start,end) — equal endpoints do not conflict.
   */
  async availability(input: {
    date: string;
    professionalIds: string[];
    salonId?: string;
    durationMinutes?: number;
    /** @deprecated Prefer excludeAppointmentIds; still supported for single-visit reschedule. */
    excludeAppointmentId?: string;
    /** All appointment IDs to ignore (e.g. every package visit being rescheduled). */
    excludeAppointmentIds?: string[];
    /**
     * When true, also return `slotDetails` with available/reason for UI grey-out.
     * Existing `slots` string[] stays available-only (booked + cart conflicts excluded).
     */
    includeSlotDetails?: boolean;
    /**
     * This customer's other cart time blocks on the date (never blocks other customers).
     * Overlaps are marked CART_CONFLICT in slotDetails and omitted from `slots`.
     */
    cartConflicts?: Array<{ startTime: string; endTime: string; cartItemId: string }>;
    /**
     * Customer busy intervals (any branch). When applyUserBusyToSlots is true,
     * overlapping starts are omitted from `slots` (personalized empty UI).
     */
    userBusyIntervals?: UserBusyInterval[];
    /** Subtract userBusyIntervals from selectable slots (opt-in; default false for BC). */
    applyUserBusyToSlots?: boolean;
    /** Build diagnostics payload (free windows, empty reasons, best alternative). */
    includeDiagnostics?: boolean;
    /**
     * When includeDiagnostics and selected cannot fit, scan other active salon pros.
     * Requires salonId. Scoped to professionalIds when false.
     */
    suggestAlternatives?: boolean;
  }): Promise<
    | Array<Record<string, unknown>>
    | {
        professionals: Array<Record<string, unknown>>;
        diagnostics?: AvailabilityDiagnostics;
      }
  > {
    const requestedIds = (input.professionalIds || []).filter(Boolean);
    const wantDiagnostics = Boolean(input.includeDiagnostics);
    const suggestAlternatives = Boolean(input.suggestAlternatives) && wantDiagnostics;
    const applyUserBusy = Boolean(input.applyUserBusyToSlots);
    const userBusyRaw = input.userBusyIntervals || [];

    let professionalIds = [...requestedIds];
    if (suggestAlternatives && input.salonId) {
      const salonPros: Array<{ id: string }> = await this.db("professionals")
        .where({ salon_id: input.salonId, is_active: 1 })
        .select("id");
      const seen = new Set(professionalIds);
      for (const row of salonPros) {
        if (!seen.has(row.id)) {
          seen.add(row.id);
          professionalIds.push(row.id);
        }
      }
    }
    if (!professionalIds.length) {
      return wantDiagnostics ? { professionals: [], diagnostics: undefined } : [];
    }

    const schedules = await this.db("professional_schedules").whereIn(
      "professional_id",
      professionalIds,
    );
    const proRows: Array<{ id: string; name: string | null; is_active: number | boolean | string }> =
      await this.db("professionals").whereIn("id", professionalIds).select("id", "name", "is_active");
    const proMeta = new Map(proRows.map((p) => [String(p.id), p]));

    const excludeIds = normalizeExcludeAppointmentIds(
      input.excludeAppointmentId,
      input.excludeAppointmentIds,
    );
    const busy = await this.getBusyIntervals(input.date, professionalIds, excludeIds);
    const duration = Math.max(
      SLOT_STEP_MINUTES,
      Number(input.durationMinutes ?? SLOT_STEP_MINUTES),
    );
    const requestedDurationMinutes =
      input.durationMinutes != null && Number.isFinite(Number(input.durationMinutes))
        ? Number(input.durationMinutes)
        : null;

    let salonTz: string | null = null;
    let salonOpenMin: number | null = null;
    let salonCloseMin: number | null = null;
    let salonClosed = false;
    if (input.salonId) {
      const salon = await this.db("salons")
        .where({ id: input.salonId })
        .select("timezone", "business_hours")
        .first();
      salonTz = (salon?.timezone as string | null | undefined) || null;
      const hours = parseSalonBusinessHours(salon?.business_hours);
      const win = salonHoursWindowForDate(hours, input.date);
      salonClosed = win.isClosed;
      if (!win.isClosed) {
        salonOpenMin = win.openMinutes;
        salonCloseMin = win.closeMinutes;
      }
    }

    const zoned = zonedNowParts(salonTz);
    const leadCutoff =
      input.date === zoned.dateIso ? zoned.minutes + SAME_DAY_LEAD_MINUTES : -Infinity;
    const cartConflicts = input.cartConflicts || [];
    const wantDetails = Boolean(input.includeSlotDetails);

    const userBusyMinutes: MinuteInterval[] = userBusyRaw
      .map((u) => {
        const start = clockToMinutes(u.start || u.start_time || "");
        const end = clockToMinutes(u.end || u.end_time || "");
        if (start == null || end == null || !(end > start)) return null;
        return { start, end };
      })
      .filter((x): x is MinuteInterval => Boolean(x));

    const slotUserBusy = applyUserBusy ? userBusyMinutes : [];
    const diagPros: ProfessionalDiagnostics[] = [];

    const professionals = professionalIds.map((professionalId) => {
      const meta = proMeta.get(professionalId);
      const proInactive =
        meta != null &&
        (meta.is_active === 0 || meta.is_active === false || meta.is_active === "0");
      const scheduleRow = schedules.find((s) => s.professional_id === professionalId);
      const schedule = parseJson<{ is_active?: boolean; days?: Record<string, any> }>(
        scheduleRow?.schedule,
        {},
      );
      const day = resolveScheduleDay(schedule, input.date);
      const open = day.open && !proInactive;
      const proBusyRows = busy.filter((b) => b.professional_id === professionalId);
      const proBusyMinutes: MinuteInterval[] = proBusyRows
        .map((b) => {
          const start = timeToMinutes(String(b.start_time));
          const end = timeToMinutes(String(b.end_time));
          if (!(end > start)) return null;
          return { start, end };
        })
        .filter((x): x is MinuteInterval => Boolean(x));

      const shiftStartMin =
        day.open && day.start ? timeToMinutes(normalizeTime(day.start)) : null;
      const shiftEndMin = day.open && day.end ? timeToMinutes(normalizeTime(day.end)) : null;
      const breaks: MinuteInterval[] = (day.breaks || []).map((b) => ({
        start: timeToMinutes(normalizeTime(b.start)),
        end: timeToMinutes(normalizeTime(b.end)),
      }));

      const intersected = intersectShiftWithSalon({
        shiftStartMin,
        shiftEndMin,
        salonOpenMin,
        salonCloseMin,
        salonClosed: Boolean(input.salonId) && salonClosed,
      });

      const effectiveStartMin = intersected.effectiveStartMin;
      const effectiveEndMin = intersected.effectiveEndMin;
      const effectiveClosed = intersected.salonClosed;

      const slots: string[] = [];
      const slotDetails: Array<{
        start: string;
        end: string;
        available: boolean;
        reason: "BOOKED" | "CART_CONFLICT" | "OUTSIDE_HOURS" | null;
        conflictCartItemId: string | null;
      }> = [];

      // Selectable slots use salon∩pro when salonId provided; otherwise pro shift (legacy).
      const windowStart =
        input.salonId && effectiveStartMin != null ? effectiveStartMin : shiftStartMin;
      const windowEnd = input.salonId && effectiveEndMin != null ? effectiveEndMin : shiftEndMin;

      if (open && !effectiveClosed && windowStart != null && windowEnd != null) {
        const freeForSlots = computeFreeWindows({
          effectiveStartMin: windowStart,
          effectiveEndMin: windowEnd,
          leadCutoffMin: leadCutoff === -Infinity ? Number.NEGATIVE_INFINITY : leadCutoff,
          breaks,
          proBusy: proBusyMinutes,
          userBusy: slotUserBusy,
        });

        // Cart conflicts still applied per-slot (customer-specific draft holds).
        const candidateStarts = generateSlotsFromFreeWindows(
          freeForSlots,
          duration,
          SLOT_STEP_MINUTES,
        );
        for (const startLabel of candidateStarts) {
          const t = timeToMinutes(`${startLabel}:00`);
          const slotEnd = t + duration;
          const endHh = String(Math.floor(slotEnd / 60)).padStart(2, "0");
          const endMm = String(slotEnd % 60).padStart(2, "0");
          const endLabel = `${endHh}:${endMm}`;

          const cartHit = cartConflicts.find((c) => {
            const cs = timeToMinutes(normalizeTime(c.startTime));
            const ce = timeToMinutes(normalizeTime(c.endTime));
            return t < ce && cs < slotEnd;
          });
          if (cartHit) {
            if (wantDetails) {
              slotDetails.push({
                start: startLabel,
                end: endLabel,
                available: false,
                reason: "CART_CONFLICT",
                conflictCartItemId: cartHit.cartItemId,
              });
            }
            continue;
          }

          slots.push(startLabel);
          if (wantDetails) {
            slotDetails.push({
              start: startLabel,
              end: endLabel,
              available: true,
              reason: null,
              conflictCartItemId: null,
            });
          }
        }

        // Grey-out details for booked / outside when requested (optional UI).
        if (wantDetails && windowStart != null && windowEnd != null) {
          for (let t = windowStart; t + duration <= windowEnd; t += SLOT_STEP_MINUTES) {
            if (t < leadCutoff) continue;
            const hh = String(Math.floor(t / 60)).padStart(2, "0");
            const mm = String(t % 60).padStart(2, "0");
            const startLabel = `${hh}:${mm}`;
            if (slots.includes(startLabel)) continue;
            if (slotDetails.some((d) => d.start === startLabel)) continue;
            const slotEnd = t + duration;
            const endHh = String(Math.floor(slotEnd / 60)).padStart(2, "0");
            const endMm = String(slotEnd % 60).padStart(2, "0");
            const endLabel = `${endHh}:${endMm}`;
            const overlapsBreak = breaks.some((b) => t < b.end && b.start < slotEnd);
            const overlapsBusy = proBusyMinutes.some((b) => t < b.end && b.start < slotEnd);
            const overlapsUser = slotUserBusy.some((b) => t < b.end && b.start < slotEnd);
            slotDetails.push({
              start: startLabel,
              end: endLabel,
              available: false,
              reason: overlapsBreak || overlapsUser ? "OUTSIDE_HOURS" : overlapsBusy ? "BOOKED" : "OUTSIDE_HOURS",
              conflictCartItemId: null,
            });
          }
        }
      }

      const row: Record<string, unknown> = {
        professionalId,
        open,
        start: day.start,
        end: day.end,
        busy: proBusyRows,
        slots,
        ...(wantDetails ? { slotDetails } : {}),
        slotStepMinutes: SLOT_STEP_MINUTES,
        sameDayLeadMinutes: SAME_DAY_LEAD_MINUTES,
      };

      // Additive effective window (salon ∩ pro when salonId set).
      if (effectiveStartMin != null && effectiveEndMin != null && !effectiveClosed) {
        row.effectiveStart = minutesToClock(effectiveStartMin).slice(0, 5);
        row.effectiveEnd = minutesToClock(effectiveEndMin).slice(0, 5);
      } else if (shiftStartMin != null && shiftEndMin != null && !input.salonId) {
        row.effectiveStart = minutesToClock(shiftStartMin).slice(0, 5);
        row.effectiveEnd = minutesToClock(shiftEndMin).slice(0, 5);
      } else {
        row.effectiveStart = null;
        row.effectiveEnd = null;
      }

      if (wantDiagnostics) {
        diagPros.push(
          buildProfessionalDiagnostics({
            professionalId,
            professionalName: meta?.name != null ? String(meta.name) : null,
            proInactive: Boolean(proInactive),
            proOpen: day.open,
            shiftStartMin,
            shiftEndMin,
            effectiveStartMin: effectiveClosed ? null : effectiveStartMin,
            effectiveEndMin: effectiveClosed ? null : effectiveEndMin,
            salonClosed: effectiveClosed,
            breaks,
            proBusy: proBusyMinutes,
            userBusy: userBusyMinutes,
            leadCutoffMin: leadCutoff === -Infinity ? Number.NEGATIVE_INFINITY : leadCutoff,
            requestedDurationMinutes,
            slotsCount: slots.length,
          }),
        );
      }

      return row;
    });

    // Response professionals: when alternatives were scanned, still return requested first
    // (full list kept in diagnostics). Callers that only asked for selected pros keep BC.
    const responseProfessionals = suggestAlternatives
      ? professionals.filter((p) => requestedIds.includes(String(p.professionalId)))
      : professionals;

    if (!wantDiagnostics) {
      return responseProfessionals;
    }

    const selectedId = requestedIds[0] || null;
    const selectedDiag =
      diagPros.find((p) => p.professionalId === selectedId) || diagPros[0] || null;
    const summary = buildDiagnosticsSummary({
      selected: selectedDiag,
      allPros: diagPros,
      userBusy: userBusyMinutes,
      salonCloseMin,
      leadCutoffMin: leadCutoff === -Infinity ? Number.NEGATIVE_INFINITY : leadCutoff,
      requestedDurationMinutes,
    });

    const diagnostics: AvailabilityDiagnostics = {
      date: input.date,
      requestedDurationMinutes,
      salonOpen: salonOpenMin != null ? minutesToClock(salonOpenMin) : null,
      salonClose: salonCloseMin != null ? minutesToClock(salonCloseMin) : null,
      userBusy: userBusyRaw.map((u) => ({
        start: u.start || u.start_time || "",
        end: u.end || u.end_time || "",
        appointmentId: u.appointmentId ?? u.appointment_id ?? null,
        referenceId: u.referenceId ?? null,
        professionalId: u.professionalId ?? null,
        professionalName: u.professionalName ?? null,
      })),
      selectedProfessionalId: selectedId,
      professionals: diagPros,
      summary,
    };

    return { professionals: responseProfessionals, diagnostics };
  }

  /**
   * Bookings that appear in Appointments and may block customer rebooking.
   * Must stay aligned with list() filters (no payment holds / abandoned holds).
   */
  private applyVisibleActiveAppointmentFilter(q: Knex.QueryBuilder, alias = "") {
    const col = (name: string) => (alias ? `${alias}.${name}` : name);
    return q
      .whereIn(col("status"), ["pending", "confirmed"])
      .andWhere((b) => b.where(col("is_payment_hold"), 0).orWhereNull(col("is_payment_hold")))
      .andWhere((b) =>
        b
          .whereNull(col("cancellation_reason"))
          .orWhereNotIn(col("cancellation_reason"), ["payment_abandoned", "hold_expired"]),
      );
  }

  /**
   * Professional slot occupancy: visible actives + short-lived in-flight payment holds.
   * Abandoned/expired holds never occupy a slot.
   */
  private applyProfessionalBusyAppointmentFilter(q: Knex.QueryBuilder) {
    return q
      .whereIn("a.status", ["pending", "confirmed"])
      .andWhere((qb) => {
        qb.where("a.is_payment_hold", 0)
          .orWhereNull("a.is_payment_hold")
          .orWhere((inner) => {
            inner.where("a.is_payment_hold", 1).andWhere(
              "a.created_at",
              ">",
              this.db.raw(`DATE_SUB(NOW(), INTERVAL ${PAYMENT_HOLD_TTL_MINUTES} MINUTE)`),
            );
          });
      })
      .andWhere((b) =>
        b
          .whereNull("a.cancellation_reason")
          .orWhereNotIn("a.cancellation_reason", ["payment_abandoned", "hold_expired"]),
      );
  }

  async getBusyIntervals(
    date: string,
    professionalIds: string[],
    excludeAppointmentIds?: string | string[] | null,
  ) {
    await this.purgeExpiredPaymentHolds();
    if (professionalIds.length === 0) return [];
    const excludeIds = normalizeExcludeAppointmentIds(excludeAppointmentIds);
    let q = this.db("appointment_segments as s")
      .join("appointments as a", "a.id", "s.appointment_id")
      .where("s.appointment_date", date)
      .whereIn("s.professional_id", professionalIds);
    q = this.applyProfessionalBusyAppointmentFilter(q);
    if (excludeIds.length) q = q.whereNotIn("s.appointment_id", excludeIds);
    return q.select("s.professional_id", "s.start_time", "s.end_time", "s.appointment_id");
  }

  /**
   * Card checkout reserves a slot with a temporary appointment row (is_payment_hold=1).
   * If the customer never pays, that row must not remain as a cancelled "booking".
   * Hard-delete expired / abandoned holds so they never show in admin or customer lists.
   */
  async purgeExpiredPaymentHolds() {
    await this.db("appointments")
      .where({ is_payment_hold: 1 })
      .andWhere("created_at", "<=", this.db.raw(`DATE_SUB(NOW(), INTERVAL ${PAYMENT_HOLD_TTL_MINUTES} MINUTE)`))
      .del();
    await this.db("appointments")
      .whereIn("cancellation_reason", ["payment_abandoned", "hold_expired"])
      .del();
  }

  async create(input: CreateAppointmentInput) {
    await this.purgeExpiredPaymentHolds();
    if (input.services.length === 0) throw errors.validation("At least one service is required");
    const salon = await this.db("salons").where({ id: input.salonId }).whereNull("deleted_at").first();
    if (!salon) throw errors.notFound("Salon not found");
    if (salon.is_active === 0 || salon.is_active === false || salon.is_active === "0") {
      throw errors.business("This branch is hidden and not available for booking");
    }

    const ownerId = input.actor.role === "admin" ? input.customerUserId ?? null : input.actor.userId;
    if (input.actor.role !== "admin" && !ownerId) throw errors.unauthorized();

    if (input.actor.role !== "admin" && ownerId) {
      const profile = await this.db("profiles").where({ id: ownerId }).first();
      if (!profile) throw errors.validation("Complete your profile before booking");
      assertCompleteProfile({
        first_name: profile.first_name,
        last_name: profile.last_name,
        email: profile.email || input.actor.email,
        mobile: profile.mobile,
        date_of_birth: profile.date_of_birth,
        gender: profile.gender,
        country_code: profile.country_code,
      });
    }

    // Soft-limit gate: after N appointments with unpaid cash fees, block NEW bookings
    // (reschedule replacements still allowed — they carry RESCHEDULED_FROM in notes).
    const isRescheduleReplacement = Boolean(parseRescheduledFromId(input.notes));
    if (!isRescheduleReplacement && ownerId && this.outstandingFees) {
      await this.outstandingFees.assertCanCreateBooking(ownerId);
    }

    await this.assertBookingDateAllowed(input.appointmentDate, input.offerId ?? null, input.salonId);

    const quote = await quoteFromAppointmentServices(
      this.db,
      input.salonId,
      input.services,
      input.offerId,
      input.promoCode,
      ownerId,
    );

    if (input.offerId) {
      const offer = await this.db("hero_offers").where({ id: input.offerId }).first();
      if (offer) {
        const methods = String(offer.payment_methods || "both");
        if (methods !== "both" && methods !== input.paymentMethod) {
          throw errors.business(`This offer only allows ${methods} payment`);
        }
      }
    }

    const catalogById = new Map(quote.lines.map((l) => [l.serviceId, l]));
    const hydratedServices = input.services.map((s) => {
      const line = catalogById.get(String(s.id));
      if (!line) throw errors.validation(`Unknown service ${s.id}`);
      return {
        ...s,
        id: String(s.id),
        name: line.name,
        duration_minutes: line.duration_minutes,
        price: line.unitPrice,
        scheduled_start_time: s.scheduled_start_time ?? null,
        scheduled_end_time: s.scheduled_end_time ?? null,
      };
    });

    // Non-offer only: each create/hold day must fit that date's salon open hours.
    // Offer packages use admin-defined day plans — skip. Preview the full multi-day
    // plan via POST /api/v1/appointments/duration-split-preview before checkout.
    await assertNonOfferDayCapacity(this.db, {
      salonId: input.salonId,
      appointmentDate: input.appointmentDate,
      offerId: input.offerId ?? null,
      services: hydratedServices.map((s) => ({
        id: String(s.id),
        duration_minutes: Number(s.duration_minutes) || 0,
      })),
    });

    // Honor per-service times when provided (schedule-by-service with gaps).
    // Otherwise services remain back-to-back from appointment startTime.
    const scheduledPreview = stampServiceSchedule(hydratedServices, input.startTime);
    const { start, end, duration } = scheduleBounds(scheduledPreview);
    await this.assertNotPastLead(input.appointmentDate, start, input.salonId);
    // Canonical money: server quote.total (tax-in when tax is on).
    // Never trust website/app checkout totals for a normal new booking.
    let totalAmount = quote.total;
    let finalQuote = quote;

    // Offer package sibling days are billed on the primary visit — keep $0 here.
    if (input.offerId && input.groupBookingId) {
      const clientTotal = input.totalAmount != null ? Number(input.totalAmount) : null;
      if (clientTotal === 0) {
        totalAmount = 0;
        finalQuote = {
          ...quote,
          total: 0,
          payNowAmount: 0,
          payAtVenueAmount: 0,
        };
      }
      // Primary day: keep day quote for insert; syncGroupPrimaryPackageTotal aligns package total after.
    }

    let primaryPro: string | undefined = input.professionalId ?? hydratedServices[0]?.professional_id;
    if (!primaryPro) {
      primaryPro =
        (await this.pickBestProfessional(
          input.salonId,
          input.appointmentDate,
          start,
          duration,
          hydratedServices[0]?.id,
        )) ?? undefined;
    }
    if (!primaryPro) throw errors.validation("A professional is required");

    for (const service of hydratedServices) {
      const proId = String(service.professional_id || primaryPro);
      await this.assertProfessionalCanDoService(proId, String(service.id));
    }

    const status = input.isPaymentHold ? "pending" : "confirmed";

    // Web/mobile cancel+create reschedule: lineage from notes and/or explicit exclude.
    const notesStr = input.notes ?? null;
    const rescheduledFromId = parseRescheduledFromId(notesStr);
    /** Appointment being replaced — must not count as user/pro overlap against itself. */
    const excludeAppointmentId =
      (input.excludeAppointmentId || rescheduledFromId || null) as string | null;

    let rescheduleCountForRow = parseRescheduleCountFromNotes(notesStr);
    let notesForInsert = notesStr;
    let groupBookingId = input.groupBookingId ?? null;
    let offerId = input.offerId ?? null;
    let paymentMethod = input.paymentMethod;
    let paymentIntentId = input.paymentIntentId ?? null;
    let inheritedBookingSource: string | null = null;
    let carriedPaymentStatus: string | null = null;
    /** Only set on reschedule replace — never from a normal client checkout total. */
    let carriedTotalAmount: number | null = null;
    const isRescheduleReplace = Boolean(excludeAppointmentId);

    if (rescheduledFromId || input.excludeAppointmentId) {
      const sourceId = rescheduledFromId || String(input.excludeAppointmentId);
      const source = await this.db("appointments").where({ id: sourceId }).first();
      if (source) {
        if (input.actor.role === "customer" && source.user_id && source.user_id !== input.actor.userId) {
          throw errors.forbidden();
        }
        // Multi-day per_day: never drop the group when replacing one day.
        if (source.group_booking_id) {
          groupBookingId = String(source.group_booking_id);
        }
        if (input.offerId === undefined) {
          offerId = source.offer_id ?? null;
        }
        if (!paymentIntentId && source.payment_intent_id) {
          paymentIntentId = String(source.payment_intent_id);
        }
        // Carry the source visit's stored chargeable total (already tax-in when tax applies).
        carriedTotalAmount = Number(source.total_amount) || 0;
        carriedPaymentStatus = String(source.payment_status || "unpaid");
        paymentMethod = (source.payment_method as "cash" | "card" | "other") || paymentMethod;
        if (source.booking_source) inheritedBookingSource = String(source.booking_source);

        if (rescheduledFromId) {
          const sourceCount = effectiveRescheduleCount(source);
          const nextCount = Math.max(rescheduleCountForRow || sourceCount + 1, sourceCount + 1);
          const policy = await this.db("reschedule_policies").where({ salon_id: input.salonId }).first();
          const maxEnabled =
            policy?.max_reschedules_enabled === 1 || policy?.max_reschedules_enabled === true;
          if (
            maxEnabled &&
            sourceCount >= Number(policy?.max_reschedules ?? 0) &&
            input.actor.role !== "admin"
          ) {
            throw errors.business("Maximum reschedules reached");
          }
          rescheduleCountForRow = nextCount;
          if (!/\[RESCHEDULE_COUNT:\d+\]/i.test(String(notesForInsert || ""))) {
            notesForInsert = notesForInsert
              ? `${notesForInsert}\n[RESCHEDULE_COUNT:${nextCount}]`
              : `[RESCHEDULED_FROM:${rescheduledFromId}]\n[RESCHEDULE_COUNT:${nextCount}]`;
          } else {
            notesForInsert = String(notesForInsert).replace(
              /\[RESCHEDULE_COUNT:\d+\]/i,
              `[RESCHEDULE_COUNT:${nextCount}]`,
            );
          }
        }
      }
    }

    // Reschedule replace only — do not let client totals overwrite quote on new books.
    if (isRescheduleReplace && carriedTotalAmount != null) {
      totalAmount = carriedTotalAmount;
    }

    const adminDeskCollect =
      Boolean(input.markCollected) &&
      !paymentIntentId &&
      !input.isPaymentHold &&
      input.actor.role === "admin";

    // Admin desk manual discount (below server quote) — only when collecting at desk.
    if (
      adminDeskCollect &&
      !isRescheduleReplace &&
      totalAmount > 0.009 &&
      input.totalAmount != null &&
      Number.isFinite(Number(input.totalAmount))
    ) {
      const deskTotal = Math.max(0, Number(input.totalAmount));
      if (deskTotal + 0.009 < totalAmount) {
        totalAmount = deskTotal;
        finalQuote = {
          ...finalQuote,
          total: deskTotal,
          payNowAmount: deskTotal,
          payAtVenueAmount: 0,
        };
      }
    }

    const paymentStatus =
      isRescheduleReplace && carriedPaymentStatus
        ? carriedPaymentStatus
        : paymentMethod === "card" && !input.isPaymentHold && paymentIntentId
          ? "paid"
          : adminDeskCollect
            ? "paid"
            : "unpaid";

    // New card booking only — reschedule carries an existing PaymentIntent (do not re-validate amount).
    if (paymentIntentId && paymentStatus === "paid" && !isRescheduleReplace) {
      const intent = await this.payments.retrieveIntent(paymentIntentId);
      const statusOk = intent.status === "succeeded" || (this.payments.allowsTestPayments() && String(paymentIntentId).startsWith("pi_test_"));
      if (!statusOk) throw errors.business("Payment has not succeeded");
      let expectedCents = Math.round(totalAmount * 100);
      if (groupBookingId) {
        const promoFromPi =
          String((intent as { metadata?: Record<string, string> }).metadata?.promo_code || "").trim() ||
          input.promoCode ||
          null;
        expectedCents = await expectedChargeCentsForAppointment(
          this.db,
          {
            total_amount: totalAmount,
            group_booking_id: groupBookingId,
            salon_id: input.salonId,
            offer_id: offerId ?? null,
            user_id: ownerId,
            services: hydratedServices,
          },
          { promoCode: promoFromPi, userId: ownerId },
        );
      }
      const intentAmount = Number((intent as { amount?: number }).amount ?? 0);
      if (Math.abs(intentAmount - expectedCents) > 1) {
        throw errors.business("Payment amount does not match booking total");
      }
    }

    const feeRefundSource = excludeAppointmentId;
    try {
    const created = await this.db.transaction(async (trx) => {
      const staffIds = [
        ...new Set(
          [primaryPro, ...hydratedServices.map((service) => service.professional_id)]
            .filter(Boolean)
            .map((id) => String(id)),
        ),
      ];
      const staffRows = staffIds.length
        ? await trx("professionals").whereIn("id", staffIds).forUpdate().select("id", "name", "role", "image_url", "salon_id", "is_active")
        : [];
      for (const staff of staffRows) {
        if (staff.salon_id && staff.salon_id !== input.salonId) {
          throw errors.validation("Professional does not belong to this salon");
        }
        if (staff.is_active === 0) throw errors.business("Professional is inactive");
      }
      const staffById = new Map(staffRows.map((row) => [String(row.id), row]));

      const stampedServices = stampServiceSchedule(hydratedServices, input.startTime).map((service) => {
        const professionalId = String(service.professional_id || primaryPro);
        const staff = staffById.get(professionalId);
        return {
          ...service,
          professional_id: professionalId,
          professional_name: staff?.name ?? service.professional_name,
          professional: staff
            ? { id: staff.id, name: staff.name, role: staff.role, image_url: staff.image_url }
            : service.professional,
        };
      });
      const bounds = scheduleBounds(stampedServices);

      for (const service of stampedServices) {
        await this.assertNoOverlap(
          trx,
          String(service.professional_id),
          input.appointmentDate,
          String(service.scheduled_start_time),
          String(service.scheduled_end_time),
          excludeAppointmentId || undefined,
        );
      }

      await this.assertNoCustomerTimeOverlap(trx, {
        salonId: input.salonId,
        date: input.appointmentDate,
        start: bounds.start,
        end: bounds.end,
        userId: ownerId,
        walkinContact: input.walkinContact || null,
        excludeAppointmentId: excludeAppointmentId || undefined,
      });

      const ref = await this.references.next("appointment", trx);
      const payRef =
        paymentIntentId || paymentStatus === "paid"
          ? await this.references.next("payment", trx)
          : null;
      const id = newId();
      const primaryStaff = staffById.get(String(primaryPro));
      const appointment = {
        id,
        user_id: ownerId,
        profile_id: ownerId,
        professional_id: primaryPro,
        salon_id: input.salonId,
        offer_id: offerId ?? null,
        group_booking_id: groupBookingId ?? null,
        appointment_date: input.appointmentDate,
        start_time: bounds.start,
        appointment_time: bounds.start,
        end_time: bounds.end,
        total_amount: totalAmount,
        duration_minutes: bounds.duration,
        services: JSON.stringify(stampedServices),
        professional_data: JSON.stringify({
          primary: primaryStaff
            ? { id: primaryStaff.id, name: primaryStaff.name, role: primaryStaff.role, image_url: primaryStaff.image_url }
            : { id: primaryPro },
          professionals: staffRows.map((row) => ({
            id: row.id,
            name: row.name,
            role: row.role,
            image_url: row.image_url,
          })),
          // Always persist the same money snapshot used for total_amount
          pricing: finalQuote,
        }),
        walkin_contact: input.walkinContact ? JSON.stringify(input.walkinContact) : null,
        status,
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        booking_source: resolveBookingSource(
          input.actor,
          input.bookingSource ?? null,
          inheritedBookingSource,
        ),
        payment_intent_id: paymentIntentId ?? null,
        notes: notesForInsert,
        rescheduled_from_id: rescheduledFromId || excludeAppointmentId,
        reschedule_count: rescheduleCountForRow || 0,
        is_payment_hold: input.isPaymentHold ? 1 : 0,
        appointment_number: ref.number,
        year: ref.year,
        month: ref.month,
        reference_id: ref.referenceId,
        payment_number: payRef?.number ?? null,
        payment_reference_id: payRef?.referenceId ?? null,
      };
      await trx("appointments").insert(appointment);
      await trx("appointment_segments").insert(
        stampedServices.map((service) => ({
          id: newId(),
          appointment_id: id,
          professional_id: service.professional_id,
          appointment_date: input.appointmentDate,
          start_time: service.scheduled_start_time,
          end_time: service.scheduled_end_time,
          duration_minutes: Number(service.duration_minutes),
        })),
      );

      // Paid ledger in the same transaction — walk-in desk collect uses user_id NULL
      // (never appointment id). Failure rolls back the booking so the slot stays free.
      if (paymentStatus === "paid" && (ownerId || adminDeskCollect) && !isRescheduleReplace) {
        const existingCharge = paymentIntentId
          ? await trx("appointment_payments")
              .where({
                payment_intent_id: paymentIntentId,
                payment_type: "booking_charge",
                direction: "charge",
              })
              .first()
          : null;
        if (!existingCharge) {
          await this.payments.recordLedger(
            {
              appointmentId: id,
              userId: ownerId ?? null,
              paymentType: "booking_charge",
              direction: "charge",
              amountUsd: totalAmount,
              paymentIntentId: paymentIntentId,
              meta: {
                quote: finalQuote,
                collected_via: adminDeskCollect ? "admin_desk" : "payment_intent",
                payment_method: paymentMethod,
                walkin: Boolean(!ownerId && input.walkinContact),
              },
            },
            trx,
          );
        }
      }
      return appointment;
    });

    // Offer packages only: Day 1 holds full package total; siblings stay 0.
    // Multi-day / by-service (no offer): each day keeps its own services quote.
    // Skip sync when replacing a single day — do not reshuffle sibling totals.
    if (groupBookingId && offerId && !isRescheduleReplace) {
      const synced = await this.syncGroupPrimaryPackageTotal(groupBookingId, {
        promoCode: input.promoCode ?? null,
        userId: ownerId,
      });
      if (synced && created.id === synced.primaryId) {
        // Admin desk (POS) may pass a manual-discounted billing total — keep it after package sync.
        const deskTotal =
          input.actor.role === "admin" && input.totalAmount != null && Number.isFinite(Number(input.totalAmount))
            ? Math.max(0, Number(input.totalAmount))
            : null;
        const keepDeskDiscount =
          deskTotal != null && deskTotal + 0.009 < Number(synced.total);
        const finalTotal = keepDeskDiscount ? deskTotal : synced.total;
        if (Number(created.total_amount) !== finalTotal) {
          await this.db("appointments").where({ id: created.id }).update({ total_amount: finalTotal });
        }
        created.total_amount = finalTotal;
        if (synced.quote) {
          finalQuote = synced.quote;
          const proData = parseJson<Record<string, unknown>>(created.professional_data, {});
          created.professional_data = JSON.stringify({
            ...proData,
            pricing: {
              ...synced.quote,
              ...(keepDeskDiscount
                ? { deskDiscountedTotal: finalTotal, originalPackageTotal: synced.total }
                : {}),
            },
          });
          await this.db("appointments").where({ id: created.id }).update({
            professional_data: created.professional_data,
          });
        }
      }
    }

    // Cancel+create path (notes tag): close ONLY the source day — never siblings in the group.
    // Official POST …/reschedule closes via `reschedule()` after create.
    if (rescheduledFromId && String(rescheduledFromId) !== String(created.id)) {
      await this.closeAppointmentForReschedule(String(rescheduledFromId), String(created.id), {
        rescheduleCount: rescheduleCountForRow || 1,
        actorRole: input.actor.role === "customer" ? "customer" : "admin",
      });
    }

    // Parent booking: BUN-… (Multi-visit / Package) or SING-… (single-day).
    // Single reschedule must reuse the source SING — never mint a new SING per move.
    if (this.mainBookings && !input.isPaymentHold) {
      try {
        let main = null as Awaited<
          ReturnType<NonNullable<typeof this.mainBookings>["ensureForSingle"]>
        >;
        if (groupBookingId) {
          main = await this.mainBookings.ensureForGroup({
            groupBookingId: String(groupBookingId),
            offerId: offerId ?? null,
            salonId: input.salonId,
            userId: ownerId,
            force: true,
          });
        } else if (rescheduledFromId) {
          main = await this.mainBookings.ensureForSingleReschedule({
            sourceAppointmentId: String(rescheduledFromId),
            newAppointmentId: String(created.id),
            salonId: input.salonId,
            userId: ownerId,
          });
        } else {
          main = await this.mainBookings.ensureForSingle({
            appointmentId: String(created.id),
            salonId: input.salonId,
            userId: ownerId,
          });
        }
        if (main?.id) {
          await this.db("appointments").where({ id: created.id }).update({ main_id: main.id });
          (created as any).main_id = main.id;
          (created as any).main_reference_id = main.reference_id;
          (created as any).main_booking_type = main.booking_type;
        }
      } catch (err) {
        console.error("[main-booking] ensure parent failed:", err);
        // One retry via unified helper (handles group race / partial attach).
        try {
          const retry = await this.mainBookings.ensureForAppointment(String(created.id));
          if (retry?.id) {
            (created as any).main_id = retry.id;
            (created as any).main_reference_id = retry.reference_id;
            (created as any).main_booking_type = retry.booking_type;
          }
        } catch (retryErr) {
          console.error("[main-booking] ensure parent retry failed:", retryErr);
        }
      }
    }

    // Offer package OR plain multi-day group → one consolidated notify (not one per visit).
    const isGroupBook =
      Boolean(groupBookingId) && !input.isPaymentHold && !isRescheduleReplace;
    const isOfferPackageBook = isGroupBook && Boolean(offerId);
    if (isGroupBook) {
      await this.maybeNotifyGroupBooked(String(groupBookingId), offerId ? String(offerId) : null);
    } else if (ownerId && !input.isPaymentHold && !isRescheduleReplace) {
      await this.notifications.createCustomer({
        userId: ownerId,
        title: "Appointment booked",
        body: `Your appointment on ${input.appointmentDate} at ${start} is confirmed.`,
        type: "appointment_booked",
        relatedId: created.id,
        salonId: input.salonId,
      });
    }
    // Payment holds are temporary slot locks — do not notify admin until paid/confirmed
    // Group books: admin+email come from maybeNotifyGroupBooked (skip per-day spam).
    if (!input.isPaymentHold && !isRescheduleReplace && !isGroupBook) {
      await this.notifications.createAdmin({
        salonId: input.salonId,
        type: "new_booking",
        title: "New booking",
        message: `Appointment ${created.reference_id} created`,
        relatedId: created.id,
        relatedType: "appointment",
        metadata: { salon_id: input.salonId },
      });
      void this.appointmentMailer?.sendEvent({
        event: "booked",
        salonId: input.salonId,
        appointment: created as Record<string, unknown>,
        actorRole: input.actor.role,
        money: {
          chargedUsd: Number((created as { total_amount?: number }).total_amount) || 0,
          // Paid or unpaid (e.g. cash pending) — PDF shows payment status on the invoice.
          includeInvoice: Number((created as { total_amount?: number }).total_amount) > 0,
        },
      });
    } else if (!input.isPaymentHold && isRescheduleReplace) {
      if (ownerId) {
        await this.notifications.createCustomer({
          userId: ownerId,
          title: "Appointment rescheduled",
          body: `Your appointment was moved to ${input.appointmentDate} at ${start}.`,
          type: "appointment_rescheduled",
          relatedId: created.id,
          salonId: input.salonId,
        });
      }
      await this.notifications.createAdmin({
        salonId: input.salonId,
        type: "appointment_rescheduled",
        title: "Appointment rescheduled",
        message: `Appointment ${created.reference_id} moved to ${input.appointmentDate} at ${start}`,
        relatedId: created.id,
        relatedType: "appointment",
        metadata: { salon_id: input.salonId, previous_id: rescheduledFromId ?? null },
      });
      void this.appointmentMailer?.sendEvent({
        event: "rescheduled",
        salonId: input.salonId,
        appointment: created as Record<string, unknown>,
        actorRole: input.actor.role,
      });
    }

    if (paymentStatus === "paid" && ownerId && finalQuote.promoId && !isRescheduleReplace) {
      await recordPromoRedemption(this.db, {
        promoId: finalQuote.promoId,
        userId: ownerId,
        appointmentId: created.id,
      });
    }

    // Auto-set preferred salon on first customer book when missing
    if (ownerId && input.actor.role !== "admin") {
      const profile = await this.db("profiles").where({ id: ownerId }).first();
      if (profile && !profile.preferred_salon_id) {
        await this.db("profiles").where({ id: ownerId }).update({ preferred_salon_id: input.salonId });
      }
    }

    const [decorated] = await this.decorateAppointments([created]);
    return { ...(decorated as Record<string, unknown>), quote: finalQuote, id: created.id };
    } catch (err) {
      if (feeRefundSource) {
        await this.refundUnconsumedRescheduleFees(String(feeRefundSource));
      }
      throw err;
    }
  }

  async confirmHold(actor: Actor, id: string, paymentIntentId: string) {
    const appt = await this.requireOwned(actor, id);

    // Idempotent: already confirmed with this PaymentIntent
    if (
      String(appt.status) === "confirmed" &&
      String(appt.payment_intent_id || "") === String(paymentIntentId) &&
      String(appt.payment_status) === "paid"
    ) {
      return this.getById(actor, id);
    }

    const intent = await this.payments.retrieveIntent(paymentIntentId);
    const statusOk =
      intent.status === "succeeded" ||
      (this.payments.allowsTestPayments() && String(paymentIntentId).startsWith("pi_test_"));
    if (!statusOk) throw errors.business("Payment has not succeeded");

    const promoFromPi =
      String((intent as { metadata?: Record<string, string> }).metadata?.promo_code || "").trim() || null;
    const expectedCents = await expectedChargeCentsForAppointment(this.db, appt, {
      promoCode: promoFromPi,
      userId: appt.user_id ?? actor.userId,
    });
    const intentAmount = Number((intent as { amount?: number }).amount ?? 0);
    if (Math.abs(intentAmount - expectedCents) > 1) {
      throw errors.business("Payment amount does not match booking total");
    }
    const chargedAmountUsd = expectedCents / 100;

    const isHold = Number(appt.is_payment_hold) === 1;
    const wasAbandonedHold =
      String(appt.status) === "cancelled" &&
      (String(appt.cancellation_reason || "") === "hold_expired" ||
        String(appt.cancellation_reason || "") === "payment_abandoned" ||
        String(appt.notes || "").includes("[PAYMENT_HOLD]"));

    // Payment already succeeded: always convert to a paid booking (never punish a charged customer).
    // Do NOT use JS Date(created_at) for TTL — dateStrings without Z are timezone-unsafe and
    // falsely expire holds immediately (e.g. PKT vs UTC). Slot TTL is enforced only for unpaid
    // holds via getBusyIntervals / list filters using MySQL NOW().
    if (!isHold && !wasAbandonedHold) {
      throw errors.business("Appointment is not a payment hold");
    }

    // Restore segments if a prior expire/abandon deleted them (preserve per-service gaps)
    const segmentCount = await this.db("appointment_segments").where({ appointment_id: id }).count({ c: "*" }).first();
    if (Number((segmentCount as { c?: number })?.c ?? 0) === 0) {
      const services = parseJson<BookedService[]>(appt.services, []);
      const stamped = stampServiceSchedule(services, String(appt.start_time));
      const rows = stamped.map((service) => ({
        id: newId(),
        appointment_id: id,
        professional_id: String(service.professional_id || appt.professional_id),
        appointment_date: appt.appointment_date,
        start_time: service.scheduled_start_time,
        end_time: service.scheduled_end_time,
        duration_minutes: Number(service.duration_minutes),
      }));
      if (rows.length) await this.db("appointment_segments").insert(rows);
    }

    const payRef = await this.references.next("payment");
    const cleanedNotes = String(appt.notes || "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && line !== "[PAYMENT_HOLD]")
      .join("\n");

    const manageMode = resolvePackageManageMode({
      offer_id: appt.offer_id,
      group_booking_id: appt.group_booking_id,
    });
    // Offer package: store full group charge on the confirmed (billing) day.
    // Per-day groups: keep this visit's own total; PI already covers the sum of days.
    const confirmedTotalAmount =
      manageMode === "all" ? chargedAmountUsd : Number(appt.total_amount) || chargedAmountUsd;

    await this.db("appointments").where({ id }).update({
      is_payment_hold: 0,
      status: "confirmed",
      payment_status: "paid",
      payment_method: "card",
      payment_intent_id: paymentIntentId,
      payment_number: payRef.number,
      payment_reference_id: payRef.referenceId,
      total_amount: confirmedTotalAmount,
      cancellation_reason: null,
      cancelled_at: null,
      notes: cleanedNotes || null,
    });
    if (appt.user_id) {
      await this.payments.recordLedger({
        appointmentId: id,
        userId: appt.user_id,
        paymentType: "booking_charge",
        direction: "charge",
        amountUsd: chargedAmountUsd,
        paymentIntentId,
      });
    }
    // Any multi-day / package group: one consolidated notify after siblings are confirmed.
    const isGroupConfirm = Boolean(appt.group_booking_id);

    if (!isGroupConfirm && appt.user_id) {
      await this.notifications.createCustomer({
        userId: appt.user_id,
        title: "Appointment booked",
        body: `Your appointment on ${appt.appointment_date} at ${appt.start_time} is confirmed.`,
        type: "appointment_booked",
        relatedId: id,
        salonId: appt.salon_id,
      });
    }

    // Card bookings start as payment holds (no admin notify). Notify once payment is confirmed.
    // Multi-day / offer groups: consolidated notify after siblings (skip per-day email).
    if (!isGroupConfirm) {
      await this.notifications.createAdmin({
        salonId: appt.salon_id,
        type: "new_booking",
        title: "New booking",
        message: `Appointment ${appt.reference_id} created`,
        relatedId: id,
        relatedType: "appointment",
        metadata: { salon_id: appt.salon_id },
      });
      void this.appointmentMailer?.sendEvent({
        event: "booked",
        salonId: appt.salon_id,
        appointment: {
          ...appt,
          payment_status: "paid",
          payment_method: "card",
          payment_intent_id: paymentIntentId,
          payment_number: payRef.number,
          payment_reference_id: payRef.referenceId,
          total_amount: confirmedTotalAmount,
        },
        actorRole: actor.role,
        money: {
          chargedUsd: chargedAmountUsd,
          includeInvoice: true,
        },
      });
    }

    // If part of a multi-day group booking, confirm sibling payment holds too
    if (appt.group_booking_id) {
      const siblingHolds = await this.db("appointments")
        .where({ group_booking_id: appt.group_booking_id })
        .whereNot({ id })
        .andWhere((b) => b.where({ is_payment_hold: 1 }).orWhere({ status: "pending" }));

      for (const sibling of siblingHolds) {
        const segCount = await this.db("appointment_segments")
          .where({ appointment_id: sibling.id })
          .count({ c: "*" })
          .first();
        if (Number((segCount as { c?: number })?.c ?? 0) === 0) {
          const siblingServices = parseJson<BookedService[]>(sibling.services, []);
          const stampedSiblings = stampServiceSchedule(siblingServices, String(sibling.start_time));
          const sibRows = stampedSiblings.map((service) => ({
            id: newId(),
            appointment_id: sibling.id,
            professional_id: String(service.professional_id || sibling.professional_id),
            appointment_date: sibling.appointment_date,
            start_time: service.scheduled_start_time,
            end_time: service.scheduled_end_time,
            duration_minutes: Number(service.duration_minutes),
          }));
          if (sibRows.length) await this.db("appointment_segments").insert(sibRows);
        }

        const sibCleanNotes = String(sibling.notes || "")
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line && line !== "[PAYMENT_HOLD]")
          .join("\n");

        await this.db("appointments").where({ id: sibling.id }).update({
          is_payment_hold: 0,
          status: "confirmed",
          payment_status: "paid",
          payment_method: "card",
          payment_intent_id: paymentIntentId,
          // Offer siblings stay $0; per-day siblings keep their own day totals.
          ...(manageMode === "all" ? { total_amount: 0 } : {}),
          cancellation_reason: null,
          cancelled_at: null,
          notes: sibCleanNotes || null,
        });
      }

      if (manageMode === "all" && appt.group_booking_id) {
        await this.syncGroupPrimaryPackageTotal(String(appt.group_booking_id), {
          userId: appt.user_id ?? actor.userId,
        });
      }

      // One email for the whole group (offer package OR plain multi-day).
      await this.maybeNotifyGroupBooked(
        String(appt.group_booking_id),
        appt.offer_id ? String(appt.offer_id) : null,
        {
          force: true,
          chargedUsd: chargedAmountUsd,
          paymentNumber: payRef.number,
          paymentReferenceId: payRef.referenceId,
          paymentIntentId,
        },
      );
    }

    // Card holds skip SING/BUN on create — attach parent now that the booking is confirmed.
    if (this.mainBookings) {
      try {
        await this.mainBookings.ensureForAppointment(id);
      } catch (err) {
        console.error("[main-booking] ensure parent after confirmHold failed:", err);
      }
    }

    return this.getById(actor, id);
  }

  async confirmRescheduleFee(actor: Actor, id: string, paymentIntentId: string) {
    const appt = await this.requireOwned(actor, id);
    const intent = await this.payments.retrieveIntent(paymentIntentId);
    const statusOk =
      intent.status === "succeeded" ||
      (this.payments.allowsTestPayments() && String(paymentIntentId).startsWith("pi_test_"));
    if (!statusOk) throw errors.business("Payment has not succeeded");

    const amountUsd = (Number((intent as { amount?: number }).amount) || 0) / 100;
    const policy = await this.db("reschedule_policies").where({ salon_id: appt.salon_id }).first();
    const feePercentage = policy?.fee_percentage ? Number(policy.fee_percentage) : null;

    if (!appt.user_id) throw errors.business("Appointment has no user to record fee against");

    const result = await this.payments.recordRescheduleFeeCharge({
      appointmentId: id,
      userId: appt.user_id,
      amountUsd: amountUsd > 0 ? amountUsd : 0,
      paymentIntentId,
      meta: {
        fee_percentage: feePercentage,
        reason: "reschedule_inside_window",
        source: "confirm_reschedule_fee",
      },
    });

    if (result.recorded || amountUsd > 0) {
      void this.appointmentMailer?.sendEvent({
        event: "reschedule_fee",
        salonId: appt.salon_id,
        appointment: appt as Record<string, unknown>,
        actorRole: actor.role,
        money: {
          rescheduleFeeUsd: result.amountUsd ?? amountUsd,
          includeInvoice: true,
        },
      });
    }

    return { success: true, recorded: result.recorded, amountUsd: result.amountUsd };
  }

  async cancel(
    actor: Actor,
    id: string,
    reason?: string,
    applyPolicy = true,
    opts?: { fromGroupCancel?: boolean },
  ) {
    const appt = await this.requireOwned(actor, id, true);
    // Legacy soft-cancelled checkout noise: delete the row instead of keeping it
    if (appt.status === "cancelled") {
      const reasonCode = String(appt.cancellation_reason || "");
      if (
        reasonCode === "payment_abandoned" ||
        reasonCode === "hold_expired" ||
        String(appt.notes || "").includes("[PAYMENT_HOLD]")
      ) {
        await this.db("appointments").where({ id }).del();
        return {
          id,
          status: "removed",
          fee: { feeAmount: 0, refundAmount: 0, inWindow: false },
          refund: null,
          silent: true,
          removed: true,
        };
      }
      return {
        id,
        status: "cancelled",
        fee: { feeAmount: 0, refundAmount: 0, inWindow: false },
        refund: null,
        silent: true,
        alreadyCancelled: true,
      };
    }
    if (appt.status === "completed") throw errors.business("Completed appointments cannot be cancelled");
    if (appt.status === "no_show") throw errors.business("No-show appointments cannot be cancelled");

    // Unpaid card hold: customer closed Stripe / abandoned pay — delete, do not store a cancelled booking
    if (Number(appt.is_payment_hold) === 1) {
      await this.db("appointments").where({ id }).del();
      return {
        id,
        status: "removed",
        fee: { feeAmount: 0, refundAmount: 0, inWindow: false },
        refund: null,
        silent: true,
        removed: true,
      };
    }

    if (appt.offer_id) {
      const offer = await this.db("hero_offers").where({ id: appt.offer_id }).first();
      if (offer && offer.allow_cancel === 0 && actor.role !== "admin") {
        throw errors.business("This offer does not allow cancellation");
      }
    }

    const hours = hoursUntilAppointment(String(appt.appointment_date), String(appt.start_time));
    const policy = await this.db("cancellation_policies").where({ salon_id: appt.salon_id }).first();

    // Closing an old slot during reschedule: no cancel fee, no refund (payment stays on the new appointment).
    const reasonNorm = String(reason || "").toLowerCase().trim();
    const isRescheduleClose =
      reasonNorm === "rescheduled" ||
      reasonNorm === "closed_for_reschedule" ||
      reasonNorm.includes("[closed_for_reschedule]") ||
      String(appt.notes || "").toLowerCase().includes("[closed_for_reschedule]");
    // Customer declined an admin date/staff change → full refund, no cancel fee.
    const isAdminChangeDeclined = reasonNorm === "admin_change_declined";

    const manageMode = resolvePackageManageMode({
      offer_id: appt.offer_id,
      group_booking_id: appt.group_booking_id,
    });

    // Offer packages: cancel whole group only while siblings are still open.
    // `fromGroupCancel` bypasses this so cancelGroup can close each visit.
    if (manageMode === "all" && !isRescheduleClose && !opts?.fromGroupCancel) {
      const openSiblings = await this.db("appointments")
        .where({ group_booking_id: appt.group_booking_id })
        .whereNot({ id })
        .whereIn("status", ["pending", "confirmed"]);
      if (openSiblings.length > 0) {
        throw errors.business(
          "Offer packages must be cancelled as a whole. Use POST /api/v1/appointments/group/:groupId/cancel",
        );
      }
    }

    // Extra safety: if another active appointment carries this PaymentIntent outside
    // this group (web cancel+create reschedule), never refund on this close.
    // Same-group / offer-package siblings each settle their own visit share.
    let paymentCarriedToNewAppointment = false;
    if (!isRescheduleClose && appt.payment_intent_id) {
      const sibling = await this.db("appointments")
        .where({ payment_intent_id: appt.payment_intent_id })
        .whereNot({ id })
        .whereIn("status", ["confirmed", "pending"])
        .first();
      if (sibling) {
        const sameGroup =
          Boolean(appt.group_booking_id) &&
          String(sibling.group_booking_id || "") === String(appt.group_booking_id);
        if (!sameGroup) {
          paymentCarriedToNewAppointment = true;
        }
      }
    }
    const skipCancelMoney = isRescheduleClose || paymentCarriedToNewAppointment;

    if (!applyPolicy && !skipCancelMoney && !isAdminChangeDeclined && actor.role !== "admin") {
      throw errors.forbidden("Only admins can waive cancellation policy");
    }

    try {
      if (applyPolicy && !skipCancelMoney && !isAdminChangeDeclined && actor.role !== "admin") {
        assertNotPastCutoff(policy, hours);
      }
    } catch {
      throw errors.business("This appointment can no longer be cancelled");
    }

    const feeBase = await this.resolveFeeBaseForAppointment(appt);
    const amount = feeBase.amount;
    const isCardPaid = isCardPaymentCollected(appt, feeBase.siblings);
    // Cash / unpaid never gets a Stripe refund — keep fee.refundAmount at 0 so clients
    // do not show "refund on the way" from fee alone.
    const fee = skipCancelMoney
      ? { feeAmount: 0, refundAmount: 0, inWindow: false }
      : isAdminChangeDeclined
        ? { feeAmount: 0, refundAmount: isCardPaid ? amount : 0, inWindow: true }
        : applyPolicy
          ? computeFee(policy, amount, hours)
          : { feeAmount: 0, refundAmount: isCardPaid ? amount : 0, inWindow: false };
    let refund: {
      refundId: string | null;
      refundAmount: number;
      refundAmountUsd?: number;
      status?: string | null;
    } | null = null;
    let actualRefundUsd = 0;
    if (!skipCancelMoney && isCardPaid) {
      const cents = Math.round(fee.refundAmount * 100);
      if (cents > 0) {
        refund = await this.payments.refund(appt.payment_intent_id, cents);
        actualRefundUsd =
          refund.refundAmountUsd != null
            ? Number(refund.refundAmountUsd)
            : Number(((refund.refundAmount || 0) / 100).toFixed(2));
        // Keep fee math authoritative for retention; only refund amount may be PI-capped.
        if (actualRefundUsd > 0.009) {
          fee.refundAmount = actualRefundUsd;
        } else {
          refund = null;
        }
      }
    }

    await this.db.transaction(async (trx) => {
      const closeTag = "[CLOSED_FOR_RESCHEDULE]";
      const prevNotes = String(appt.notes || "");
      const nextNotes =
        skipCancelMoney && !prevNotes.includes(closeTag)
          ? prevNotes
            ? `${prevNotes}\n${closeTag}`
            : closeTag
          : prevNotes || null;
      await trx("appointments").where({ id }).update({
        status: "cancelled",
        cancelled_at: trx.fn.now(),
        cancellation_reason: skipCancelMoney ? reasonNorm || "rescheduled" : reason ?? null,
        admin_cancellation_reason: actor.role === "admin" ? reason ?? null : null,
        // payment_status after customer cancel (card + Stripe refund):
        //   fee kept → "partial"; full refund → "refunded"; no refund → leave as-is (usually "paid")
        payment_status: skipCancelMoney
          ? appt.payment_method === "card" &&
            appt.payment_intent_id &&
            String(appt.payment_status) !== "refunded"
            ? "paid"
            : appt.payment_status
          : refund
            ? fee.feeAmount > 0
              ? "partial"
              : "refunded"
            : appt.payment_status,
        ...(skipCancelMoney ? { can_be_rescheduled: 0, notes: nextNotes } : {}),
      });
      await trx("appointment_segments").where({ appointment_id: id }).del();
    });

    if (appt.user_id) {
      // Always attribute refund/fee to THIS visit's amount (per_day multi-day safe).
      const visitLedgerMeta = {
        visit_amount_usd: amount,
        group_booking_id: appt.group_booking_id || null,
        package_manage_mode: manageMode,
        source: "cancel",
        used_visit_share: feeBase.breakdown.usedVisitShare,
      };
      if (refund?.refundId) {
        await this.payments.recordLedger({
          appointmentId: id,
          userId: appt.user_id,
          paymentType: "refund",
          direction: "refund",
          amountUsd: actualRefundUsd > 0.009 ? actualRefundUsd : fee.refundAmount,
          paymentIntentId: appt.payment_intent_id,
          refundId: refund.refundId,
          policySnapshot: policy,
          meta: visitLedgerMeta,
        });
      }
      if (fee.feeAmount > 0) {
        // Card paid: fee retained from payment → collected. Cash/unpaid: outstanding at venue.
        const isCardPaidCancel = isCardPaymentCollected(appt, feeBase.siblings);
        await this.payments.recordLedger({
          appointmentId: id,
          userId: appt.user_id,
          paymentType: "cancellation_fee",
          direction: "charge",
          amountUsd: fee.feeAmount,
          policySnapshot: policy,
          meta: {
            ...visitLedgerMeta,
            payment_method: appt.payment_method || null,
            used_visit_share: feeBase.breakdown.usedVisitShare,
          },
          collectionStatus: isCardPaidCancel ? "collected" : "outstanding",
          collectedVia: isCardPaidCancel ? "card_retention" : null,
        });
      }
      // Group/package cancel emits one consolidated notification in `cancelGroup`.
      if (!skipCancelMoney && !opts?.fromGroupCancel) {
        const reasonText = String(reason || "").trim();
        await this.notifications.createCustomer({
          userId: appt.user_id,
          title: "Appointment cancelled",
          body: reasonText
            ? `Appointment ${appt.reference_id} was cancelled. Reason: ${reasonText}`
            : `Appointment ${appt.reference_id} was cancelled.`,
          type: "appointment_cancelled",
          relatedId: id,
          salonId: appt.salon_id,
        });
      }
    }

    if (!skipCancelMoney && !opts?.fromGroupCancel) {
      const reasonText = String(reason || "").trim();
      const byAdmin = actor.role === "admin";
      await this.notifications.createAdmin({
        salonId: appt.salon_id,
        type: "appointment_cancelled",
        title: byAdmin ? "Appointment cancelled by salon" : "Appointment cancelled by customer",
        message: reasonText
          ? `Appointment ${appt.reference_id} was cancelled. Reason: ${reasonText}`
          : `Appointment ${appt.reference_id} was cancelled.`,
        relatedId: id,
        relatedType: "appointment",
        metadata: { salon_id: appt.salon_id, cancelled_by: byAdmin ? "admin" : "customer" },
      });
      void this.appointmentMailer?.sendEvent({
        event: "cancelled",
        salonId: appt.salon_id,
        appointment: appt as Record<string, unknown>,
        reason: reasonText,
        actorRole: actor.role,
        money: {
          refundedUsd: fee.refundAmount || 0,
          feeUsd: fee.feeAmount || 0,
          includeInvoice: Boolean(refund?.refundId) || fee.feeAmount > 0,
        },
      });
    }

    return {
      id,
      status: "cancelled",
      fee,
      refund,
      refunded: Boolean(refund?.refundId),
      payment_method: appt.payment_method,
      payment_status: refund?.refundId
        ? fee.feeAmount > 0
          ? "partial"
          : "refunded"
        : appt.payment_status,
    };
  }

  async reschedule(actor: Actor, id: string, input: { appointmentDate: string; startTime: string; professionalId?: string }) {
    const existing = await this.requireOwned(actor, id, true);
    if (isTerminalStatus(existing.status) && existing.status !== "cancelled") {
      throw errors.business("This appointment cannot be rescheduled");
    }
    if (existing.rescheduled_to_id) throw errors.business("This appointment was already rescheduled");
    if (existing.can_be_rescheduled === 0) throw errors.business("This appointment cannot be rescheduled");

    if (existing.offer_id) {
      const offer = await this.db("hero_offers").where({ id: existing.offer_id }).first();
      if (offer && offer.allow_reschedule === 0 && actor.role !== "admin") {
        throw errors.business("This offer does not allow rescheduling");
      }
    }

    const policy = await this.db("reschedule_policies").where({ salon_id: existing.salon_id }).first();
    const hours = hoursUntilAppointment(String(existing.appointment_date), String(existing.start_time));
    if (actor.role !== "admin") {
      try {
        assertNotPastCutoff(policy, hours);
      } catch {
        throw errors.business("This appointment can no longer be rescheduled");
      }
    }
    if (
      actor.role !== "admin" &&
      (policy?.max_reschedules_enabled === 1 || policy?.max_reschedules_enabled === true) &&
      effectiveRescheduleCount(existing) >= Number(policy.max_reschedules)
    ) {
      throw errors.business("Maximum reschedules reached");
    }

    const previousPrimary = String(existing.professional_id || "");
    const nextPrimary = String(input.professionalId ?? existing.professional_id ?? "");
    const services = parseJson<BookedService[]>(existing.services, []).map((service) => {
      // When admin/customer picks a new primary pro, move only that prior primary's
      // service segments — keep other multi-pro staff assignments intact.
      if (
        nextPrimary &&
        previousPrimary &&
        nextPrimary !== previousPrimary &&
        String(service.professional_id || previousPrimary) === previousPrimary
      ) {
        return {
          ...service,
          professional_id: nextPrimary,
          professional_name: undefined,
          professional: service.professional
            ? { ...service.professional, id: nextPrimary }
            : { id: nextPrimary },
        };
      }
      return service;
    });

    const nextCount = effectiveRescheduleCount(existing) + 1;
    const lineageNotes = [
      String(existing.notes || "").trim(),
      `[RESCHEDULED_FROM:${id}]`,
      `[RESCHEDULE_COUNT:${nextCount}]`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const created = await this.create({
        actor,
        salonId: existing.salon_id,
        appointmentDate: input.appointmentDate,
        startTime: input.startTime,
        services,
        professionalId: nextPrimary || existing.professional_id,
        paymentMethod: existing.payment_method,
        offerId: existing.offer_id,
        // Force same multi-day / package group — never create an orphan day.
        groupBookingId: existing.group_booking_id,
        notes: lineageNotes,
        paymentIntentId: existing.payment_intent_id,
        totalAmount: Number(existing.total_amount) || 0,
        customerUserId: existing.user_id,
        // Keep walk-in identity so same-day checks still apply when user_id is null.
        walkinContact: parseJson<Record<string, unknown> | null>(existing.walkin_contact, null),
        // Old booking still exists until closed — don't treat it as a conflict
        // (same date/time + different professional must succeed).
        excludeAppointmentId: id,
      });

      // create() already closed the source when RESCHEDULED_FROM was present; ensure linkage.
      await this.closeAppointmentForReschedule(id, String((created as { id: string }).id), {
        rescheduleCount: nextCount,
        actorRole: actor.role === "customer" ? "customer" : "admin",
      });

      const row = await this.db("appointments").where({ id: (created as { id: string }).id }).first();
      const [fresh] = row ? await this.decorateAppointments([row]) : [created];
      return { previousId: id, appointment: fresh || created };
    } catch (err) {
      // Fee PaymentIntent succeeded but slot replace failed → refund the reschedule fee.
      // (create() may already have attempted this — refund helper is idempotent.)
      await this.refundUnconsumedRescheduleFees(id);
      throw err;
    }
  }

  /** Admin adjusted date/staff — notify customer with Keep / Cancel choice. */
  async notifyAdminChange(
    actor: Actor,
    appointmentId: string,
    input: { message: string; title?: string },
  ) {
    if (actor.role !== "admin") throw errors.forbidden();
    const appt = await this.db("appointments").where({ id: appointmentId }).first();
    if (!appt) throw errors.notFound("Appointment not found");
    if (actor.adminType !== "super_admin" && (!actor.salonId || actor.salonId !== appt.salon_id)) {
      throw errors.forbidden();
    }
    const userId = appt.user_id || appt.profile_id;
    const reasonText = String(input.message || "").trim();
    if (!reasonText) throw errors.validation("Message to customer is required");

    const body = [
      "Your salon booking was updated by the salon.",
      "",
      reasonText,
      "",
      "Please choose Keep Appointment or Cancel Appointment from this notification.",
      "You can also open the salon app or website to respond.",
      "If you cancel a paid card booking, a full refund will be processed.",
    ].join("\n");

    let notificationId: string | null = null;
    if (userId) {
      const notification = await this.notifications.createCustomer({
        userId: String(userId),
        salonId: appt.salon_id ?? null,
        title: input.title || "Booking updated by salon",
        body,
        type: "appointment_reassignment",
        relatedId: appointmentId,
        data: {
          source: "admin_adjust_appointment",
          allow_customer_cancel: true,
          appointment_id: appointmentId,
          reason: reasonText,
        },
      });
      notificationId = notification.id;
    }

    // Email registered customer or walk-in contact (branch + fixed CCs always included).
    void this.appointmentMailer?.sendEvent({
      event: "admin_change",
      salonId: appt.salon_id,
      appointment: appt as Record<string, unknown>,
      adminMessage: reasonText,
      actorRole: "admin",
      money: { includeInvoice: false },
    });

    if (!userId && !notificationId) {
      const walkin = parseJson<Record<string, unknown> | null>(appt.walkin_contact, null);
      if (!walkin?.email) return { sent: false, reason: "no_customer" as const };
      return { sent: true as const, notificationId: null, emailedWalkin: true as const };
    }

    return { sent: true as const, notificationId };
  }

  /**
   * Admin-only: modify an existing appointment in place (same id).
   * Does NOT cancel/create, does NOT bump reschedule_count / RESCHEDULED_FROM tags.
   * Customer self-reschedule continues to use `reschedule()`.
   */
  async adminAdjust(
    actor: Actor,
    id: string,
    input: {
      appointmentDate?: string;
      startTime?: string;
      /** New primary / replacement professional */
      professionalId?: string;
      /** When set (e.g. deactivate), only remap services/segments for this professional */
      replaceProfessionalId?: string;
      services?: BookedService[];
      notesAppend?: string;
    },
  ) {
    if (actor.role !== "admin") throw errors.forbidden();
    await this.purgeExpiredPaymentHolds();
    const existing = await this.requireOwned(actor, id, true);
    const status = String(existing.status || "").toLowerCase();
    if (["cancelled", "completed", "no_show"].includes(status)) {
      throw errors.business("This appointment cannot be modified");
    }
    if (existing.rescheduled_to_id) {
      throw errors.business("This appointment was already replaced by a later booking");
    }

    const date = String(input.appointmentDate || existing.appointment_date).slice(0, 10);
    const start = normalizeTime(
      String(input.startTime || existing.start_time || existing.appointment_time || "09:00"),
    );

    const previousPrimary = String(existing.professional_id || "");
    const replaceFrom = input.replaceProfessionalId ? String(input.replaceProfessionalId) : null;
    const replaceTo = input.professionalId ? String(input.professionalId) : null;

    let services: BookedService[] = Array.isArray(input.services) && input.services.length
      ? input.services.map((s) => ({ ...s }))
      : parseJson<BookedService[]>(existing.services, []).map((s) => ({ ...s }));

    if (replaceFrom && replaceTo && replaceFrom !== replaceTo) {
      services = services.map((service) => {
        if (String(service.professional_id || previousPrimary) === replaceFrom) {
          return {
            ...service,
            professional_id: replaceTo,
            professional_name: undefined,
            professional: service.professional
              ? { ...service.professional, id: replaceTo }
              : { id: replaceTo },
          };
        }
        return service;
      });
    } else if (replaceTo && !input.services?.length && previousPrimary && replaceTo !== previousPrimary) {
      services = services.map((service) => {
        if (String(service.professional_id || previousPrimary) === previousPrimary) {
          return {
            ...service,
            professional_id: replaceTo,
            professional_name: undefined,
            professional: service.professional
              ? { ...service.professional, id: replaceTo }
              : { id: replaceTo },
          };
        }
        return service;
      });
    }

    if (!services.length) throw errors.validation("Appointment has no services to update");

    const quote = await quoteFromAppointmentServices(
      this.db,
      existing.salon_id,
      services,
      existing.offer_id,
      null,
      existing.user_id,
    );
    const catalogById = new Map(quote.lines.map((l) => [l.serviceId, l]));

    // Keep existing primary unless we are replacing that specific professional.
    // Multi-pro: deactivating a secondary pro must not steal primary from another staff member.
    let nextPrimary = previousPrimary || String(services[0]?.professional_id || "");
    if (replaceFrom && replaceTo) {
      if (previousPrimary === replaceFrom) {
        nextPrimary = replaceTo;
      }
    } else if (replaceTo) {
      nextPrimary = replaceTo;
    }
    if (!nextPrimary) {
      nextPrimary = String(services[0]?.professional_id || existing.professional_id || "");
    }

    const staffIds = [
      ...new Set(
        [nextPrimary, ...services.map((s) => s.professional_id)]
          .filter(Boolean)
          .map((x) => String(x)),
      ),
    ];
    const staffRows = staffIds.length
      ? await this.db("professionals")
          .whereIn("id", staffIds)
          .select("id", "name", "role", "image_url", "salon_id", "is_active")
      : [];
    const staffById = new Map(staffRows.map((row) => [String(row.id), row]));

    for (const staff of staffRows) {
      if (staff.salon_id && staff.salon_id !== existing.salon_id) {
        throw errors.validation("Professional does not belong to this salon");
      }
      // Allow keeping an already-assigned inactive pro on other segments; block NEW inactive assignees.
      if (
        staff.is_active === 0 &&
        String(staff.id) === replaceTo
      ) {
        throw errors.business("Professional is inactive");
      }
    }

    for (const service of services) {
      const proId = String(service.professional_id || nextPrimary);
      await this.assertProfessionalCanDoService(proId, String(service.id));
    }

    const stampedServices = stampServiceSchedule(
      services.map((service) => {
        const line = catalogById.get(String(service.id));
        const professionalId = String(service.professional_id || nextPrimary);
        const staff = staffById.get(professionalId);
        return {
          ...service,
          id: String(service.id),
          name: line?.name || service.name,
          duration_minutes: Number(service.duration_minutes || line?.duration_minutes || 30),
          price: line?.unitPrice ?? service.price,
          professional_id: professionalId,
          professional_name: staff?.name ?? service.professional_name,
          professional: staff
            ? { id: staff.id, name: staff.name, role: staff.role, image_url: staff.image_url }
            : service.professional || { id: professionalId },
        };
      }),
      start,
    );
    const { end, duration } = scheduleBounds(stampedServices);
    const primaryStaff = staffById.get(String(nextPrimary));

    await this.db.transaction(async (trx) => {
      for (const service of stampedServices) {
        await this.assertNoOverlap(
          trx,
          String(service.professional_id),
          date,
          String(service.scheduled_start_time),
          String(service.scheduled_end_time),
          id,
        );
      }
      const existingWalkin = parseJson<Record<string, unknown> | null>(
        existing.walkin_contact,
        null,
      );
      await this.assertNoCustomerTimeOverlap(trx, {
        salonId: String(existing.salon_id),
        date,
        start,
        end,
        userId: existing.user_id ? String(existing.user_id) : null,
        walkinContact: existingWalkin,
        excludeAppointmentId: id,
      });

      const prevNotes = String(existing.notes || "");
      const append = String(input.notesAppend || "").trim();
      const nextNotes = append
        ? prevNotes
          ? `${prevNotes}\n${append}`
          : append
        : prevNotes || null;

      const existingProData = parseJson<Record<string, unknown>>(existing.professional_data, {});
      await trx("appointments").where({ id }).update({
        appointment_date: date,
        start_time: start,
        appointment_time: start,
        end_time: end,
        duration_minutes: duration,
        professional_id: nextPrimary,
        services: JSON.stringify(stampedServices),
        professional_data: JSON.stringify({
          ...existingProData,
          primary: primaryStaff
            ? {
                id: primaryStaff.id,
                name: primaryStaff.name,
                role: primaryStaff.role,
                image_url: primaryStaff.image_url,
              }
            : { id: nextPrimary },
          original:
            (existingProData as any).original ||
            (existingProData as any).primary || {
              id: existing.professional_id,
            },
          professionals: staffRows.map((row) => ({
            id: row.id,
            name: row.name,
            role: row.role,
            image_url: row.image_url,
          })),
          professionalIds: staffRows.map((row) => row.id),
        }),
        notes: nextNotes,
        updated_at: trx.fn.now(),
      });

      await trx("appointment_segments").where({ appointment_id: id }).del();
      if (stampedServices.length) {
        await trx("appointment_segments").insert(
          stampedServices.map((service) => ({
            id: newId(),
            appointment_id: id,
            professional_id: service.professional_id,
            appointment_date: date,
            start_time: service.scheduled_start_time,
            end_time: service.scheduled_end_time,
            duration_minutes: Number(service.duration_minutes),
          })),
        );
      }
    });

    return this.getById(actor, id);
  }

  async updateStatus(
    actor: Actor,
    id: string,
    status: string,
    reason?: string | null,
    opts?: { notifyCustomer?: boolean },
  ) {
    if (actor.role !== "admin") throw errors.forbidden();
    const next = normalizeAppointmentStatus(status);
    const appt = await this.db("appointments").where({ id }).first();
    if (!appt) throw errors.notFound("Appointment not found");
    if (actor.adminType !== "super_admin" && (!actor.salonId || actor.salonId !== appt.salon_id)) {
      throw errors.forbidden();
    }
    if (appt.rescheduled_to_id) {
      throw errors.business("Reschedule source appointments are locked");
    }
    // Idempotent: already at target status (e.g. package sibling after primary cancel)
    if (String(appt.status) === next) {
      return this.getById(actor, id);
    }
    assertStatusTransition(String(appt.status), next, { isAdmin: true });

    const trimmedReason = String(reason || "").trim() || null;
    const isCancelLike = next === "cancelled" || next === "no_show";
    if (isCancelLike && !trimmedReason) {
      throw errors.validation("A cancellation reason is required");
    }
    const notifyCustomer = opts?.notifyCustomer !== false;

    // Missed fee: card retain/refund + cash outstanding (mirrors cancel money path).
    let missedMoney: {
      feeAmount: number;
      refundAmount: number;
      refund: { refundId: string } | null;
      policy: Record<string, unknown> | null;
      amount: number;
      siblings: SettlementAppointmentLike[];
    } | null = null;
    if (next === "no_show") {
      const feeBase = await this.resolveFeeBaseForAppointment(appt);
      const amount = feeBase.amount;
      const policy =
        (await this.db("missed_policies").where({ salon_id: appt.salon_id }).first()) || null;
      const fee = computeMissedFee(policy, amount);
      const isCardPaid = isCardPaymentCollected(appt, feeBase.siblings);
      let refund: { refundId: string } | null = null;
      let refundAmount = fee.refundAmount;
      if (isCardPaid && fee.refundAmount > 0.009) {
        const cents = Math.round(fee.refundAmount * 100);
        if (cents > 0) {
          const stripeRefund = await this.payments.refund(appt.payment_intent_id, cents);
          const actual =
            stripeRefund.refundAmountUsd != null
              ? Number(stripeRefund.refundAmountUsd)
              : Number(((stripeRefund.refundAmount || 0) / 100).toFixed(2));
          if (stripeRefund.refundId && actual > 0.009) {
            refund = { refundId: stripeRefund.refundId };
            refundAmount = actual;
          }
        }
      }
      missedMoney = {
        feeAmount: fee.feeAmount,
        refundAmount,
        refund,
        policy,
        amount,
        siblings: feeBase.siblings,
      };
    }

    await this.db("appointments").where({ id }).update({
      status: next,
      updated_at: this.db.fn.now(),
      ...(isCancelLike
        ? {
            cancellation_reason: trimmedReason,
            admin_cancellation_reason: trimmedReason,
            ...(next === "cancelled" ? { cancelled_at: this.db.fn.now() } : {}),
          }
        : {}),
      ...(missedMoney?.refund
        ? {
            payment_status:
              missedMoney.feeAmount > 0.009 ? "partial" : "refunded",
          }
        : {}),
    });
    if (isCancelLike) {
      await this.db("appointment_segments").where({ appointment_id: id }).del();
    }

    if (missedMoney && missedMoney.feeAmount > 0.009) {
      const isCardPaidMissed = isCardPaymentCollected(appt, missedMoney.siblings);
      const visitLedgerMeta = {
        visit_amount_usd: missedMoney.amount,
        group_booking_id: appt.group_booking_id || null,
        source: "missed",
      };
      if (missedMoney.refund) {
        await this.payments.recordLedger({
          appointmentId: id,
          userId: appt.user_id || null,
          paymentType: "refund",
          direction: "refund",
          amountUsd: missedMoney.refundAmount,
          paymentIntentId: appt.payment_intent_id,
          refundId: missedMoney.refund.refundId,
          policySnapshot: missedMoney.policy,
          meta: visitLedgerMeta,
        });
      }
      await this.payments.recordLedger({
        appointmentId: id,
        userId: appt.user_id || null,
        paymentType: "missed_fee",
        direction: "charge",
        amountUsd: missedMoney.feeAmount,
        policySnapshot: missedMoney.policy,
        meta: {
          ...visitLedgerMeta,
          payment_method: appt.payment_method || null,
        },
        collectionStatus: isCardPaidMissed ? "collected" : "outstanding",
        collectedVia: isCardPaidMissed ? "card_retention" : null,
      });
    }

    // Cash completed ≠ collected. Admin marks paid separately via markCashCollected
    // so Visit 1 can stay Outstanding while remaining visits are cancelled/rescheduled.
    if (isCancelLike && notifyCustomer && appt.user_id) {
      const isMissed = next === "no_show";
      await this.notifications.createCustomer({
        userId: appt.user_id,
        title: isMissed ? "Appointment marked as missed" : "Appointment cancelled",
        body: isMissed
          ? `Appointment ${appt.reference_id} was marked as missed.${trimmedReason ? ` Reason: ${trimmedReason}` : ""}`
          : `Appointment ${appt.reference_id} was cancelled.${trimmedReason ? ` Reason: ${trimmedReason}` : ""}`,
        type: isMissed ? "appointment_missed" : "appointment_cancelled",
        relatedId: id,
        salonId: appt.salon_id,
      });
    }
    await this.notifications.createAdmin({
      salonId: appt.salon_id,
      type: "status_change",
      title: "Appointment updated",
      message: `Appointment ${appt.reference_id} is now ${next}`,
      relatedId: id,
      relatedType: "appointment",
      metadata: { salon_id: appt.salon_id, status: next },
    });
    if (isCancelLike && notifyCustomer) {
      const isMissed = next === "no_show";
      void this.appointmentMailer?.sendEvent({
        event: isMissed ? "missed" : "cancelled",
        salonId: appt.salon_id,
        appointment: appt as Record<string, unknown>,
        reason: trimmedReason,
        actorRole: actor.role,
        money: { includeInvoice: false },
      });
    }
    return this.getById(actor, id);
  }

  async cancelPreview(actor: Actor, id: string) {
    const appt = await this.requireOwned(actor, id);
    const hours = hoursUntilAppointment(String(appt.appointment_date), String(appt.start_time));
    const policy = await this.db("cancellation_policies").where({ salon_id: appt.salon_id }).first();
    const feeBase = await this.resolveFeeBaseForAppointment(appt);
    const amount = feeBase.amount;
    let cutoffBlocked = false;
    try {
      assertNotPastCutoff(policy, hours);
    } catch {
      cutoffBlocked = true;
    }
    let offerBlocks = false;
    if (appt.offer_id) {
      const offer = await this.db("hero_offers").where({ id: appt.offer_id }).first();
      if (offer && offer.allow_cancel === 0) offerBlocks = true;
    }
    const fee = computeFee(policy, amount, hours);
    const isCardPaid = isCardPaymentCollected(appt, feeBase.siblings);
    return {
      appointmentId: id,
      hoursUntil: hours,
      cutoffBlocked,
      offerBlocks,
      canCancel:
        !cutoffBlocked &&
        !offerBlocks &&
        hours > 0 &&
        !["cancelled", "completed", "no_show"].includes(String(appt.status)),
      fee,
      policy,
      totalAmount: amount,
      visitShareAmount: feeBase.visitShare,
      ledgerTotalAmount: Number(appt.total_amount) || 0,
      usedVisitShare: feeBase.breakdown.usedVisitShare,
      isOfferPackage: isOfferPackageAppointment(appt),
      paymentMethod: appt.payment_method || null,
      /** Card paid/partial (incl. shared package PI): refund path. Else outstanding fee. */
      collectionMode: isCardPaid ? "card_retention" : fee.feeAmount > 0.009 ? "outstanding" : "none",
    };
  }

  /**
   * Aggregated cancel preview for every still-open visit in an offer package / group.
   * Used when Admin cancels remaining visits after some are already completed.
   */
  async cancelGroupPreview(actor: Actor, groupBookingId: string) {
    const rows = await this.db("appointments")
      .where({ group_booking_id: groupBookingId })
      .whereIn("status", ["pending", "confirmed"]);
    if (!rows.length) throw errors.notFound("No open appointments in this package");
    await this.requireOwned(actor, rows[0].id, true);

    const allSiblings = await this.db("appointments").where({ group_booking_id: groupBookingId });
    const policy =
      (await this.db("cancellation_policies").where({ salon_id: rows[0].salon_id }).first()) || null;
    const salonTax = await this.db("tax_policies").where({ salon_id: rows[0].salon_id }).first();
    const taxEnabled =
      salonTax && (salonTax.tax_enabled === true || salonTax.tax_enabled === 1);
    const taxPercent = taxEnabled ? Number(salonTax.tax_percentage ?? 0) || 0 : 0;

    let feeAmount = 0;
    let refundAmount = 0;
    let totalAmount = 0;
    const visits: Array<Record<string, unknown>> = [];
    for (const row of rows) {
      const hours = hoursUntilAppointment(String(row.appointment_date), String(row.start_time));
      const amount = feeBaseAmountUsd(row, { siblings: allSiblings, taxPercent });
      const fee = computeFee(policy, amount, hours);
      const isCardPaid = isCardPaymentCollected(row, allSiblings);
      feeAmount += fee.feeAmount;
      refundAmount += isCardPaid ? fee.refundAmount : 0;
      totalAmount += amount;
      visits.push({
        appointmentId: row.id,
        referenceId: row.reference_id,
        hoursUntil: hours,
        totalAmount: amount,
        fee,
        collectionMode: isCardPaid ? "card_retention" : fee.feeAmount > 0.009 ? "outstanding" : "none",
      });
    }

    const packageStatus = resolvePackageSettlementStatus(allSiblings);
    const hoursUntil = visits.reduce((min, v) => {
      const h = Number(v.hoursUntil);
      if (!Number.isFinite(h)) return min;
      return min == null ? h : Math.min(min, h);
    }, null as number | null);
    return {
      groupBookingId,
      openVisitCount: rows.length,
      packageStatus,
      /** Soonest open visit — drives cutoff / window messaging in Admin dialog. */
      hoursUntil: hoursUntil ?? 0,
      totalAmount: Number(totalAmount.toFixed(2)),
      fee: {
        feeAmount: Number(feeAmount.toFixed(2)),
        refundAmount: Number(refundAmount.toFixed(2)),
        feePercentage: Number(policy?.fee_percentage ?? 0) || 0,
        inWindow: visits.some((v) => Boolean((v.fee as { inWindow?: boolean })?.inWindow)),
      },
      policy,
      visits,
      retainedIfCancelledUsd: computePackageRetainedAmountUsd({
        visits: allSiblings.filter((v) => String(v.status) === "completed"),
        siblings: allSiblings,
        policyFeesUsd: feeAmount,
        taxPercent,
      }),
    };
  }

  async missedPreview(actor: Actor, id: string) {
    const appt = await this.requireOwned(actor, id);
    const policy =
      (await this.db("missed_policies").where({ salon_id: appt.salon_id }).first()) || null;
    const feeBase = await this.resolveFeeBaseForAppointment(appt);
    const amount = feeBase.amount;
    const fee = computeMissedFee(policy, amount);
    const isCardPaid = isCardPaymentCollected(appt, feeBase.siblings);
    return {
      appointmentId: id,
      canMarkMissed: !["cancelled", "completed", "no_show"].includes(String(appt.status)),
      fee,
      policy,
      totalAmount: amount,
      visitShareAmount: feeBase.visitShare,
      ledgerTotalAmount: Number(appt.total_amount) || 0,
      usedVisitShare: feeBase.breakdown.usedVisitShare,
      paymentMethod: appt.payment_method || null,
      paymentStatus: appt.payment_status || null,
      /** Card: fee retained + remainder refunded. Cash/unpaid: fee becomes outstanding due. */
      collectionMode: isCardPaid ? "card_retention" : fee.feeAmount > 0.009 ? "outstanding" : "none",
    };
  }

  async reschedulePreview(actor: Actor, id: string) {
    const appt = await this.requireOwned(actor, id);
    const hours = hoursUntilAppointment(String(appt.appointment_date), String(appt.start_time));
    const policy = await this.db("reschedule_policies").where({ salon_id: appt.salon_id }).first();
    const feeBase = await this.resolveFeeBaseForAppointment(appt);
    const amount = feeBase.amount;
    let cutoffBlocked = false;
    try {
      assertNotPastCutoff(policy, hours);
    } catch {
      cutoffBlocked = true;
    }
    let offerBlocks = false;
    if (appt.offer_id) {
      const offer = await this.db("hero_offers").where({ id: appt.offer_id }).first();
      if (offer && offer.allow_reschedule === 0) offerBlocks = true;
    }
    const maxEnabled = policy?.max_reschedules_enabled === 1 || policy?.max_reschedules_enabled === true;
    const rescheduleCount = effectiveRescheduleCount(appt);
    const maxReached = maxEnabled && rescheduleCount >= Number(policy?.max_reschedules ?? 0);
    const fee = computeFee(policy, amount, hours);
    // Fee is charged on every reschedule inside the policy window (not once-per-chain).
    return {
      appointmentId: id,
      hoursUntil: hours,
      cutoffBlocked,
      offerBlocks,
      maxReached,
      rescheduleCount,
      canReschedule:
        !cutoffBlocked &&
        !offerBlocks &&
        !maxReached &&
        hours > 0 &&
        appt.can_be_rescheduled !== 0 &&
        !appt.rescheduled_to_id &&
        !["cancelled", "completed", "no_show"].includes(String(appt.status)),
      fee,
      feeAlreadyPaid: false,
      feeAlreadyPaidMessage: null,
      policy,
      totalAmount: amount,
      visitShareAmount: feeBase.visitShare,
      ledgerTotalAmount: Number(appt.total_amount) || 0,
      usedVisitShare: feeBase.breakdown.usedVisitShare,
      isOfferPackage: isOfferPackageAppointment(appt),
    };
  }

  async hasRecentRescheduleFee(_appointmentId: string, _withinHours = 24) {
    // Kept for API compatibility; fee-every-reschedule means this is always false.
    return false;
  }

  private async getOfferTitle(offerId: string | null | undefined): Promise<string | null> {
    if (!offerId) return null;
    const offer = await this.db("hero_offers").where({ id: offerId }).select("title").first();
    const title = offer?.title != null ? String(offer.title).trim() : "";
    return title || null;
  }

  /**
   * Emit a single customer+admin booking notification for a multi-day group
   * (offer package OR plain multi-day). Uses offer.total_days when set; `force`
   * skips the count check (card confirm after siblings are already written).
   */
  private async maybeNotifyGroupBooked(
    groupBookingId: string,
    offerId: string | null,
    opts?: {
      force?: boolean;
      chargedUsd?: number;
      paymentNumber?: number | null;
      paymentReferenceId?: string | null;
      paymentIntentId?: string | null;
    },
  ) {
    let offerTitle = "";
    let expected = 0;
    if (offerId) {
      const offer = await this.db("hero_offers").where({ id: offerId }).select("title", "total_days").first();
      offerTitle = offer?.title != null ? String(offer.title).trim() : "";
      expected = Number(offer?.total_days) || 0;
    }

    const visits = await this.db("appointments")
      .where({ group_booking_id: groupBookingId })
      .where({ is_payment_hold: 0 })
      .whereIn("status", ["pending", "confirmed"]);

    if (!opts?.force) {
      if (expected > 0 && visits.length < expected) return;
      // Plain multi-day (no offer): wait until at least 2 visits exist.
      if (expected <= 0 && visits.length < 2) return;
    }
    if (!visits.length) return;
    // Force path with a lone visit is a normal single book — don't send "package" copy.
    if (opts?.force && visits.length < 2 && !offerId) {
      const only = visits[0];
      if (only.user_id) {
        await this.notifications.createCustomer({
          userId: String(only.user_id),
          title: "Appointment booked",
          body: `Your appointment on ${only.appointment_date} at ${only.start_time} is confirmed.`,
          type: "appointment_booked",
          relatedId: only.id,
          salonId: only.salon_id,
        });
      }
      await this.notifications.createAdmin({
        salonId: only.salon_id,
        type: "new_booking",
        title: "New booking",
        message: `Appointment ${only.reference_id} created`,
        relatedId: only.id,
        relatedType: "appointment",
        metadata: { salon_id: only.salon_id },
      });
      const charged =
        opts.chargedUsd != null && opts.chargedUsd > 0
          ? opts.chargedUsd
          : Number(only.total_amount) || 0;
      void this.appointmentMailer?.sendEvent({
        event: "booked",
        salonId: only.salon_id,
        appointment: {
          ...(only as Record<string, unknown>),
          payment_status: "paid",
          payment_method: only.payment_method || "card",
          payment_number: opts.paymentNumber ?? only.payment_number,
          payment_reference_id: opts.paymentReferenceId ?? only.payment_reference_id,
          payment_intent_id: opts.paymentIntentId ?? only.payment_intent_id,
        },
        money: { chargedUsd: charged, includeInvoice: charged > 0 },
      });
      return;
    }

    const billing =
      [...visits].sort((a, b) => Number(b.total_amount || 0) - Number(a.total_amount || 0))[0] || visits[0];

    // Idempotent: skip if this group already got a package_book notification.
    if (billing.user_id) {
      const recent = await this.db("notifications")
        .where({ user_id: billing.user_id, type: "appointment_booked" })
        .whereRaw("created_at >= DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 HOUR)")
        .orderBy("created_at", "desc")
        .limit(20);
      const already = recent.some((row) => {
        const raw = row.data;
        const parsed =
          typeof raw === "string"
            ? (() => {
                try {
                  return JSON.parse(raw);
                } catch {
                  return null;
                }
              })()
            : raw;
        return (
          parsed &&
          typeof parsed === "object" &&
          (parsed as { source?: string; group_booking_id?: string }).source === "package_book" &&
          String((parsed as { group_booking_id?: string }).group_booking_id || "") === groupBookingId
        );
      });
      if (already) return;
    }

    const chronological = [...visits].sort((a, b) => {
      const da = `${String(a.appointment_date || "")} ${String(a.start_time || "")}`;
      const db = `${String(b.appointment_date || "")} ${String(b.start_time || "")}`;
      return da.localeCompare(db);
    });
    const visitCount = chronological.length;
    const referenceIds = chronological
      .map((r) => String(r.reference_id || "").trim())
      .filter(Boolean);
    const refsLabel = referenceIds.length ? referenceIds.join(", ") : `${visitCount} visits`;
    const visitsPhrase =
      visitCount === 1 ? `1 visit: ${refsLabel}` : `${visitCount} visits: ${refsLabel}`;
    const packageLabel = offerTitle
      ? `package "${offerTitle}"`
      : "multi-day booking";
    const scheduleBits = chronological.map((r) => {
      const d = String(r.appointment_date || "").slice(0, 10);
      const t = String(r.start_time || "").slice(0, 5);
      return t ? `${d} at ${t}` : d;
    });
    const scheduleLine = scheduleBits.length ? ` Schedule: ${scheduleBits.join("; ")}.` : "";
    const body = `Your ${packageLabel} is confirmed (${visitsPhrase}).${scheduleLine}`;
    const userId = billing.user_id || chronological.find((r) => r.user_id)?.user_id;
    const salonId = billing.salon_id ?? chronological[0].salon_id ?? null;
    const relatedId = String(billing.id);

    // Tax-inclusive group total for email/invoice.
    // Offer packages: Day 1 ledger holds the FULL package total — do not also add
    // sibling pricing.total (that double-counts). Plain multi-day: sum each day's quote.
    const visitsTaxInclusiveSum = chronological.reduce((sum, r) => {
      const pro = parseJson<Record<string, unknown>>(r.professional_data, {});
      const pricing = (pro?.pricing || null) as Record<string, unknown> | null;
      const quoted = pricing?.total != null ? Number(pricing.total) : NaN;
      if (Number.isFinite(quoted) && quoted > 0) return sum + quoted;
      const services = parseJson<Array<{ price?: number }>>(r.services, []);
      const sub = services.reduce((s, x) => s + (Number(x.price) || 0), 0);
      return sum + (sub > 0 ? sub : Number(r.total_amount) || 0);
    }, 0);
    const primaryPackageTotal = Number(billing.total_amount) || 0;
    const chargedUsd =
      opts?.chargedUsd != null && opts.chargedUsd > 0
        ? opts.chargedUsd
        : offerId && primaryPackageTotal > 0
          ? primaryPackageTotal
          : visitsTaxInclusiveSum > 0
            ? visitsTaxInclusiveSum
            : primaryPackageTotal;

    if (userId) {
      await this.notifications.createCustomer({
        userId: String(userId),
        salonId,
        title: offerTitle ? "Package booked" : "Multi-day booking confirmed",
        body,
        type: "appointment_booked",
        relatedId,
        data: {
          source: "package_book",
          group_booking_id: groupBookingId,
          offer_id: offerId,
          offer_title: offerTitle || null,
          visit_count: visitCount,
          reference_ids: referenceIds,
          appointment_ids: chronological.map((r) => String(r.id)),
        },
      });
    }

    await this.notifications.createAdmin({
      salonId,
      type: "new_booking",
      title: offerTitle ? "New package booking" : "New multi-day booking",
      message: offerTitle
        ? `Package "${offerTitle}" booked (${visitsPhrase})`
        : `Multi-day booking confirmed (${visitsPhrase})`,
      relatedId,
      relatedType: "appointment",
      metadata: {
        salon_id: salonId,
        group_booking_id: groupBookingId,
        offer_id: offerId,
        offer_title: offerTitle || null,
        visit_count: visitCount,
        reference_ids: referenceIds,
      },
    });

    void this.appointmentMailer?.sendEvent({
      event: "package_booked",
      salonId,
      appointment: {
        ...(billing as Record<string, unknown>),
        // Prefer full group charge for invoice/email totals.
        total_amount: chargedUsd,
        payment_status: billing.payment_status || "paid",
        payment_number: opts?.paymentNumber ?? billing.payment_number,
        payment_reference_id: opts?.paymentReferenceId ?? billing.payment_reference_id,
        payment_intent_id: opts?.paymentIntentId ?? billing.payment_intent_id,
      },
      visits: chronological as Array<Record<string, unknown>>,
      offerTitle: offerTitle || null,
      money: {
        chargedUsd,
        includeInvoice: chargedUsd > 0,
      },
    });
  }

  /**
   * Authoritative multi-day total: quote every service on every sibling hold,
   * store that on the primary (billing) day, keep siblings at 0.
   */
  private async syncGroupPrimaryPackageTotal(
    groupBookingId: string,
    opts?: { promoCode?: string | null; userId?: string | null },
  ): Promise<{ primaryId: string; total: number; quote: Awaited<ReturnType<typeof quoteGroupBookingFromAppointments>> } | null> {
    const rows = await this.db("appointments").where({ group_booking_id: groupBookingId });
    if (!rows.length) return null;

    // Full multi-day quote: every sibling services[] entry (duplicates included)
    const quote = await quoteGroupBookingFromAppointments(this.db, {
      appointments: rows,
      salonId: rows[0].salon_id,
      offerId: rows.find((r) => r.offer_id)?.offer_id ?? null,
      promoCode: opts?.promoCode,
      userId: opts?.userId ?? rows[0].user_id ?? null,
    });
    if (!quote) return null;

    // Prefer existing billing day (total > 0); else earliest appointment date
    const sorted = [...rows].sort((a, b) => {
      const da = String(a.appointment_date);
      const db = String(b.appointment_date);
      if (da !== db) return da.localeCompare(db);
      return String(a.start_time).localeCompare(String(b.start_time));
    });
    const primary =
      rows.find((r) => Number(r.total_amount) > 0) || sorted[0];
    if (!primary?.id) return null;

    // Keep total_amount and embedded pricing snapshot aligned (Appointments parent card / fee UI)
    const primaryProData = parseJson<Record<string, unknown>>(primary.professional_data, {});
    await this.db("appointments").where({ id: primary.id }).update({
      total_amount: quote.total,
      professional_data: JSON.stringify({
        ...primaryProData,
        pricing: quote,
      }),
    });
    await this.db("appointments")
      .where({ group_booking_id: groupBookingId })
      .whereNot({ id: primary.id })
      .update({ total_amount: 0 });

    return { primaryId: String(primary.id), total: quote.total, quote };
  }

  async cancelGroup(actor: Actor, groupBookingId: string, reason?: string, applyPolicy = true) {
    const rows = await this.db("appointments")
      .where({ group_booking_id: groupBookingId })
      .whereIn("status", ["pending", "confirmed"]);
    if (!rows.length) throw errors.notFound("No open appointments in this package");
    await this.requireOwned(actor, rows[0].id, true);

    const manageMode = resolvePackageManageMode({
      offer_id: rows.find((r) => r.offer_id)?.offer_id ?? null,
      group_booking_id: groupBookingId,
    });

    // Each open visit settles its own visit share (offer packages no longer dump
    // the full package total onto Day 1 only). Chronological order keeps notices tidy.
    const ordered = [...rows].sort((a, b) => {
      const da = `${String(a.appointment_date || "")} ${String(a.start_time || "")}`;
      const db = `${String(b.appointment_date || "")} ${String(b.start_time || "")}`;
      return da.localeCompare(db);
    });

    const results: Array<Awaited<ReturnType<AppointmentService["cancel"]>>> = [];
    for (const row of ordered) {
      results.push(await this.cancel(actor, row.id, reason, applyPolicy, { fromGroupCancel: true }));
    }

    const cancelledVisits = ordered.filter((_, i) => {
      const r = results[i] as { status?: string; silent?: boolean; removed?: boolean } | undefined;
      return r && r.status === "cancelled" && !r.silent && !r.removed;
    });
    if (cancelledVisits.length > 0) {
      const reasonText = String(reason || "").trim();
      const visitCount = cancelledVisits.length;
      const chronological = [...cancelledVisits].sort((a, b) => {
        const da = `${String(a.appointment_date || "")} ${String(a.start_time || "")}`;
        const db = `${String(b.appointment_date || "")} ${String(b.start_time || "")}`;
        return da.localeCompare(db);
      });
      const referenceIds = chronological
        .map((r) => String(r.reference_id || "").trim())
        .filter(Boolean);
      const refsLabel = referenceIds.length ? referenceIds.join(", ") : `${visitCount} visits`;
      const visitsPhrase =
        visitCount === 1 ? `1 visit: ${refsLabel}` : `${visitCount} visits: ${refsLabel}`;
      const offerId = cancelledVisits.find((r) => r.offer_id)?.offer_id ?? rows.find((r) => r.offer_id)?.offer_id;
      const offerTitle = await this.getOfferTitle(offerId ? String(offerId) : null);
      const packageLabel = offerTitle ? `package "${offerTitle}"` : "package appointment";
      const body = reasonText
        ? `Your ${packageLabel} was cancelled (${visitsPhrase}). Reason: ${reasonText}`
        : `Your ${packageLabel} was cancelled (${visitsPhrase}).`;
      const billing =
        [...cancelledVisits].sort((a, b) => Number(b.total_amount || 0) - Number(a.total_amount || 0))[0] ||
        cancelledVisits[0];
      const userId = billing.user_id || cancelledVisits.find((r) => r.user_id)?.user_id;
      const salonId = billing.salon_id ?? cancelledVisits[0].salon_id ?? null;
      const relatedId = String(billing.id);
      const byAdmin = actor.role === "admin";

      if (userId) {
        await this.notifications.createCustomer({
          userId: String(userId),
          salonId,
          title: "Package cancelled",
          body,
          type: "appointment_cancelled",
          relatedId,
          data: {
            source: "package_cancel",
            group_booking_id: groupBookingId,
            offer_id: offerId ? String(offerId) : null,
            offer_title: offerTitle,
            visit_count: visitCount,
            reference_ids: referenceIds,
            appointment_ids: cancelledVisits.map((r) => String(r.id)),
          },
        });
      }

      await this.notifications.createAdmin({
        salonId,
        type: "appointment_cancelled",
        title: byAdmin ? "Package cancelled by salon" : "Package cancelled by customer",
        message: body,
        relatedId,
        relatedType: "appointment",
        metadata: {
          salon_id: salonId,
          cancelled_by: byAdmin ? "admin" : "customer",
          group_booking_id: groupBookingId,
          offer_id: offerId ? String(offerId) : null,
          offer_title: offerTitle,
          visit_count: visitCount,
          reference_ids: referenceIds,
        },
      });

      const moneyAgg = results.reduce(
        (acc, raw) => {
          const r = raw as {
            fee?: { feeAmount?: number; refundAmount?: number };
            refund?: unknown;
          };
          acc.feeUsd += Number(r.fee?.feeAmount || 0);
          acc.refundedUsd += Number(r.fee?.refundAmount || 0);
          if (r.refund) acc.hadRefund = true;
          return acc;
        },
        { feeUsd: 0, refundedUsd: 0, hadRefund: false },
      );

      void this.appointmentMailer?.sendEvent({
        event: "package_cancelled",
        salonId,
        appointment: billing as Record<string, unknown>,
        visits: chronological as Array<Record<string, unknown>>,
        offerTitle,
        reason: reasonText,
        actorRole: actor.role,
        money: {
          feeUsd: moneyAgg.feeUsd,
          refundedUsd: moneyAgg.refundedUsd,
          includeInvoice: moneyAgg.hadRefund || moneyAgg.feeUsd > 0 || moneyAgg.refundedUsd > 0,
        },
      });
    }

    return {
      groupBookingId,
      package_manage_mode: manageMode,
      cancelled: results.length,
      results,
    };
  }

  private async assertBookingDateAllowed(date: string, offerId: string | null, salonId: string) {
    const salon = await this.db("salons").where({ id: salonId }).select("timezone").first();
    const zoned = zonedNowParts((salon?.timezone as string | null | undefined) || null);
    const todayIso = zoned.dateIso;
    if (date < todayIso) throw errors.validation("Cannot book in the past");

    const maxDate = new Date();
    maxDate.setUTCDate(maxDate.getUTCDate() + MAX_OFFER_WINDOW_DAYS);
    const maxIso = maxDate.toISOString().slice(0, 10);

    if (offerId) {
      const offer = await this.db("hero_offers").where({ id: offerId, salon_id: salonId }).first();
      if (!offer) throw errors.notFound("Offer not found");
      if (offer.starts_at && date < String(offer.starts_at).slice(0, 10)) {
        throw errors.business("Date is before offer start");
      }
      if (offer.ends_at && date > String(offer.ends_at).slice(0, 10)) {
        throw errors.business("Date is after offer end");
      }
    }
    if (date > maxIso) throw errors.business(`Bookings cannot be more than ${MAX_OFFER_WINDOW_DAYS} days ahead`);
  }

  private async assertNotPastLead(date: string, start: string, salonId: string) {
    const salon = await this.db("salons").where({ id: salonId }).select("timezone").first();
    const zoned = zonedNowParts((salon?.timezone as string | null | undefined) || null);
    if (date < zoned.dateIso) {
      throw errors.business(`Please book at least ${SAME_DAY_LEAD_MINUTES} minutes in advance`);
    }
    if (date === zoned.dateIso) {
      const startMin = timeToMinutes(normalizeTime(start));
      if (startMin < zoned.minutes + SAME_DAY_LEAD_MINUTES) {
        throw errors.business(`Please book at least ${SAME_DAY_LEAD_MINUTES} minutes in advance`);
      }
    }
  }

  private async assertProfessionalCanDoService(professionalId: string, serviceId: string) {
    const pro = await this.db("professionals").where({ id: professionalId }).first();
    if (!pro) throw errors.notFound("Professional not found");
    const service = await this.db("services").where({ id: serviceId }).first();
    if (!service) throw errors.validation("Service not found");

    const specs = await this.db("professional_specializations").where({ professional_id: professionalId });
    const excluded = new Set<string>();
    for (const spec of specs) {
      for (const id of parseJson<string[]>(spec.excluded_service_ids, [])) {
        excluded.add(String(id));
      }
    }
    // Legacy: also honor professionals.excluded_service_ids if present
    for (const id of parseJson<string[]>(pro.excluded_service_ids, [])) {
      excluded.add(String(id));
    }
    if (excluded.has(String(serviceId))) {
      throw errors.business("This professional cannot perform the selected service");
    }

    if (service?.category_id && specs.length > 0) {
      const ok = specs.some((s) => String(s.category_id) === String(service.category_id));
      if (!ok) {
        throw errors.business("This professional does not specialize in the selected service category");
      }
    }
  }

  private async pickBestProfessional(
    salonId: string,
    date: string,
    start: string,
    durationMinutes: number,
    serviceId?: string,
  ): Promise<string | null> {
    let pros = await this.db("professionals").where({ salon_id: salonId, is_active: 1 });
    if (serviceId) {
      const filtered = [];
      for (const p of pros) {
        try {
          await this.assertProfessionalCanDoService(p.id, serviceId);
          filtered.push(p);
        } catch {
          // skip
        }
      }
      pros = filtered;
    }
    const end = addMinutesToTime(start, durationMinutes);
    for (const pro of pros) {
      try {
        await this.assertNoOverlap(this.db, pro.id, date, start, end);
        return pro.id;
      } catch {
        // try next
      }
    }
    return pros[0]?.id ?? null;
  }

  async cancelOpenForUser(actor: Actor, userId: string, applyPolicy = true) {
    const open = await this.db("appointments")
      .where({ user_id: userId })
      .whereIn("status", ["pending", "confirmed"])
      .andWhere("appointment_date", ">=", new Date().toISOString().slice(0, 10));
    const results = [];
    for (const row of open) {
      results.push(await this.cancel(actor, row.id, "customer_deactivated", applyPolicy));
    }
    return { cancelled: results.length, results };
  }

  private async assertNoOverlap(
    trx: Knex | Knex.Transaction,
    professionalId: string,
    date: string,
    start: string,
    end: string,
    excludeAppointmentId?: string,
  ) {
    let q = trx("appointment_segments as s")
      .join("appointments as a", "a.id", "s.appointment_id")
      .where("s.professional_id", professionalId)
      .andWhere("s.appointment_date", date)
      .forUpdate();
    q = this.applyProfessionalBusyAppointmentFilter(q);
    if (excludeAppointmentId) q = q.andWhereNot("s.appointment_id", excludeAppointmentId);
    const rows = await q.select("s.start_time", "s.end_time", "a.reference_id");
    const hit = rows.find((row) =>
      rangesOverlap(start, end, String(row.start_time), String(row.end_time)),
    );
    if (hit) {
      const ref = hit.reference_id ? ` (${hit.reference_id})` : "";
      throw errors.conflict(`This professional is already booked for that time${ref}`);
    }
  }

  /**
   * Close exactly one appointment replaced by a reschedule.
   * Never touches siblings in the same group_booking_id (multi-day per_day safe).
   */
  private async closeAppointmentForReschedule(
    sourceId: string,
    newId: string,
    opts?: { rescheduleCount?: number; actorRole?: "customer" | "admin" },
  ) {
    const source = await this.db("appointments").where({ id: sourceId }).first();
    if (!source) return;

    // Durable, display-only marker for Appointment Details ("Rescheduled By").
    // Does not change payment / status / refund behavior.
    const actorTag =
      opts?.actorRole === "customer"
        ? "[RESCHEDULED_BY:customer]"
        : opts?.actorRole === "admin"
          ? "[RESCHEDULED_BY:admin]"
          : null;
    const prevNotes = String(source.notes || "");
    const nextNotes =
      actorTag && !/\[RESCHEDULED_BY:(customer|admin)\]/i.test(prevNotes)
        ? prevNotes
          ? `${prevNotes}\n${actorTag}`
          : actorTag
        : prevNotes || null;

    if (String(source.rescheduled_to_id || "") === String(newId) && source.status === "cancelled") {
      // Already closed for this replacement — still ensure new row carries group/payment.
      if (nextNotes && nextNotes !== prevNotes) {
        await this.db("appointments").where({ id: sourceId }).update({ notes: nextNotes });
      }
      await this.db("appointments").where({ id: newId }).update({
        rescheduled_from_id: sourceId,
        group_booking_id: source.group_booking_id,
        main_id: source.main_id || null,
        offer_id: source.offer_id,
        payment_method: source.payment_method,
        payment_status: source.payment_status,
        payment_intent_id: source.payment_intent_id,
        total_amount: source.total_amount,
        reschedule_count: opts?.rescheduleCount ?? effectiveRescheduleCount(source) + 1,
        last_rescheduled_at: this.db.fn.now(),
      });
      if (this.mainBookings) {
        if (source.group_booking_id) {
          await this.mainBookings.ensureForGroup({
            groupBookingId: String(source.group_booking_id),
            offerId: source.offer_id,
            salonId: source.salon_id,
            userId: source.user_id,
            force: true,
          });
        } else {
          await this.mainBookings.ensureForSingleReschedule({
            sourceAppointmentId: String(sourceId),
            newAppointmentId: String(newId),
            salonId: source.salon_id,
            userId: source.user_id,
          });
        }
      }
      await this.maybeRecordCashRescheduleOutstandingFee(source, newId);
      return;
    }

    await this.db.transaction(async (trx) => {
      await trx("appointments").where({ id: sourceId }).update({
        status: "cancelled",
        cancelled_at: trx.fn.now(),
        cancellation_reason: "rescheduled",
        rescheduled_to_id: newId,
        can_be_rescheduled: 0,
        ...(nextNotes && nextNotes !== prevNotes ? { notes: nextNotes } : {}),
        payment_status:
          source.payment_method === "card" &&
          source.payment_intent_id &&
          String(source.payment_status) !== "refunded"
            ? "paid"
            : source.payment_status,
      });
      await trx("appointment_segments").where({ appointment_id: sourceId }).del();
      await trx("appointments").where({ id: newId }).update({
        rescheduled_from_id: sourceId,
        reschedule_count: opts?.rescheduleCount ?? effectiveRescheduleCount(source) + 1,
        last_rescheduled_at: this.db.fn.now(),
        group_booking_id: source.group_booking_id,
        main_id: source.main_id || null,
        offer_id: source.offer_id,
        payment_method: source.payment_method,
        payment_status: source.payment_status,
        payment_intent_id: source.payment_intent_id,
        total_amount: source.total_amount,
      });
    });
    if (this.mainBookings) {
      if (source.group_booking_id) {
        await this.mainBookings.ensureForGroup({
          groupBookingId: String(source.group_booking_id),
          offerId: source.offer_id,
          salonId: source.salon_id,
          userId: source.user_id,
          force: true,
        });
      } else {
        await this.mainBookings.ensureForSingleReschedule({
          sourceAppointmentId: String(sourceId),
          newAppointmentId: String(newId),
          salonId: source.salon_id,
          userId: source.user_id,
        });
      }
    }
    await this.maybeRecordCashRescheduleOutstandingFee(source, newId);
  }

  /**
   * Cash / pay-at-venue: policy reschedule fee cannot be Stripe-charged.
   * Record it as outstanding on the replacement appointment (visible + collectable).
   * Skips when a card reschedule fee was already collected on the source.
   */
  private async maybeRecordCashRescheduleOutstandingFee(source: any, newAppointmentId: string) {
    if (!this.outstandingFees) return;
    const userId = source?.user_id ? String(source.user_id) : "";
    if (!userId) return;
    if (String(source.payment_method || "") === "card") {
      // Card path collects via Stripe before replace — do not create cash outstanding.
      return;
    }

    const alreadyPaid = await this.db("appointment_payments")
      .where({
        appointment_id: String(source.id),
        payment_type: "reschedule_fee",
        direction: "charge",
      })
      .where(function () {
        this.where("collection_status", "collected").orWhereNotNull("payment_intent_id");
      })
      .first();
    if (alreadyPaid) return;

    const policy = await this.db("reschedule_policies").where({ salon_id: source.salon_id }).first();
    const hours = hoursUntilAppointment(String(source.appointment_date), String(source.start_time));
    const feeBase = await this.resolveFeeBaseForAppointment(source);
    const fee = computeFee(policy, feeBase.amount, hours);
    if (!fee?.feeAmount || fee.feeAmount <= 0) return;

    await this.outstandingFees.recordOutstandingFee({
      appointmentId: String(newAppointmentId),
      userId,
      paymentType: "reschedule_fee",
      amountUsd: fee.feeAmount,
      policySnapshot: policy,
      meta: {
        reason: "cash_reschedule_fee",
        source_appointment_id: String(source.id),
        fee_percentage: policy?.fee_percentage ?? null,
        visit_share_usd: feeBase.visitShare,
        used_visit_share: feeBase.breakdown.usedVisitShare,
      },
    });
  }

  /** Refund reschedule-fee charges that were paid but the replace did not complete. */
  private async refundUnconsumedRescheduleFees(appointmentId: string) {
    try {
      const charges = await this.db("appointment_payments")
        .where({
          appointment_id: appointmentId,
          payment_type: "reschedule_fee",
          direction: "charge",
        })
        .whereNotNull("payment_intent_id");

      for (const charge of charges) {
        const pi = String(charge.payment_intent_id || "");
        if (!pi) continue;
        const alreadyRefunded = await this.db("appointment_payments")
          .where({ payment_intent_id: pi, direction: "refund" })
          .first();
        if (alreadyRefunded) continue;

        const amountUsd = Number(charge.amount_usd) || 0;
        if (amountUsd <= 0) continue;

        const refund = await this.payments.refund(pi, Math.round(amountUsd * 100));
        if (charge.user_id) {
          await this.payments.recordLedger({
            appointmentId,
            userId: String(charge.user_id),
            paymentType: "refund",
            direction: "refund",
            amountUsd,
            paymentIntentId: pi,
            refundId: refund.refundId,
            meta: { reason: "reschedule_failed", source: "auto_refund_reschedule_fee" },
          });
        }
      }
    } catch {
      // Do not mask the original reschedule/create error.
    }
  }

  /**
   * Customer busy intervals for a date across ALL branches (registered customer
   * cannot be in two salons at once). Used by availability slot filtering.
   */
  async getUserBusyIntervals(
    userId: string,
    date: string,
    excludeAppointmentIds?: string | string[] | null,
  ) {
    await this.purgeExpiredPaymentHolds();
    const excludeIds = normalizeExcludeAppointmentIds(excludeAppointmentIds);
    let q = this.db("appointments as a")
      .leftJoin("professionals as p", "p.id", "a.professional_id")
      .leftJoin("salons as s", "s.id", "a.salon_id")
      .where({ "a.user_id": userId, "a.appointment_date": date });
    q = this.applyVisibleActiveAppointmentFilter(q, "a");
    if (excludeIds.length) q = q.whereNotIn("a.id", excludeIds);
    const rows = await q.select(
      "a.id",
      "a.salon_id",
      "a.reference_id",
      "a.professional_id",
      "a.start_time",
      "a.end_time",
      "a.appointment_time",
      "a.duration_minutes",
      "p.name as professional_name",
      "s.name as salon_name",
    );
    return rows.map((row) => {
      const start = normalizeTime(String(row.start_time || row.appointment_time || "00:00:00"));
      let end = row.end_time ? normalizeTime(String(row.end_time)) : "";
      if (!end || end === start) {
        const duration = Math.max(0, Number(row.duration_minutes) || 0);
        if (duration > 0) {
          end = addMinutesToTime(start, duration);
        } else {
          end = start;
        }
      }
      const appointmentId = String(row.id);
      const professionalId = row.professional_id ? String(row.professional_id) : null;
      const professionalName = row.professional_name ? String(row.professional_name) : null;
      const referenceId = row.reference_id ? String(row.reference_id) : null;
      const salonName = row.salon_name ? String(row.salon_name) : null;
      // Keep legacy snake_case; add camelCase for diagnostics clients.
      return {
        appointment_id: appointmentId,
        salon_id: row.salon_id,
        salon_name: salonName,
        start_time: start,
        end_time: end,
        appointmentId,
        referenceId,
        salonName,
        professionalId,
        professionalName,
        start,
        end,
      };
    });
  }

  /** Digits only — for matching walk-in / CRM phones across formatting. */
  private phoneDigits(raw: unknown): string {
    return String(raw || "").replace(/\D/g, "");
  }

  private phonesMatch(a: string, b: string): boolean {
    if (!a || !b) return false;
    if (a === b) return true;
    // Allow country-code / leading-zero variance on the national tail
    const short = a.length <= b.length ? a : b;
    const long = a.length <= b.length ? b : a;
    return short.length >= 7 && long.endsWith(short);
  }

  private customerOverlapMessage(
    date: string,
    hit: {
      reference_id?: unknown;
      salon_name?: unknown;
      start_time?: unknown;
      end_time?: unknown;
    },
  ) {
    const ref = hit.reference_id ? ` (${String(hit.reference_id)})` : "";
    const salon = hit.salon_name ? ` at ${String(hit.salon_name)}` : "";
    const time = hit.start_time
      ? ` ${String(hit.start_time).slice(0, 5)}${
          hit.end_time ? `–${String(hit.end_time).slice(0, 5)}` : ""
        }`
      : "";
    return `This customer already has an overlapping appointment on ${date}${time}${salon}${ref}. Choose another time or manage that booking in Appointments (check other branches if needed).`;
  }

  /**
   * Find an overlapping booking for this customer window.
   * CRM: any salon. Walk-in: same salon by phone/email.
   */
  private async findCustomerTimeOverlapHit(
    trx: Knex | Knex.Transaction,
    opts: {
      salonId: string;
      date: string;
      start: string;
      end: string;
      userId?: string | null;
      walkinContact?: Record<string, unknown> | null;
      excludeAppointmentId?: string;
    },
  ): Promise<{
    id?: unknown;
    reference_id?: unknown;
    salon_name?: unknown;
    start_time?: unknown;
    end_time?: unknown;
  } | null> {
    // Callers purge expired holds before opening the booking transaction.
    const date = String(opts.date || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const start = String(opts.start || "");
    const end = String(opts.end || "");
    if (!start || !end) return null;

    const overlapsExisting = (row: { start_time?: unknown; end_time?: unknown }) =>
      rangesOverlap(start, end, String(row.start_time || ""), String(row.end_time || ""));

    if (opts.userId) {
      let q = trx("appointments as a")
        .leftJoin("salons as s", "s.id", "a.salon_id")
        .where({ "a.user_id": opts.userId, "a.appointment_date": date });
      q = this.applyVisibleActiveAppointmentFilter(q, "a");
      if (opts.excludeAppointmentId) q = q.andWhereNot("a.id", opts.excludeAppointmentId);
      const rows = await q.select(
        "a.id",
        "a.reference_id",
        "a.start_time",
        "a.end_time",
        "s.name as salon_name",
      );
      return rows.find(overlapsExisting) || null;
    }

    const phone = this.phoneDigits(opts.walkinContact?.phone);
    const email = String(opts.walkinContact?.email || "")
      .trim()
      .toLowerCase();
    if (phone.length < 7 && !email) return null;

    let q = trx("appointments as a")
      .leftJoin("salons as s", "s.id", "a.salon_id")
      .where({ "a.salon_id": opts.salonId, "a.appointment_date": date })
      .whereNotNull("a.walkin_contact");
    q = this.applyVisibleActiveAppointmentFilter(q, "a");
    if (opts.excludeAppointmentId) q = q.andWhereNot("a.id", opts.excludeAppointmentId);
    const rows = await q.select(
      "a.id",
      "a.reference_id",
      "a.walkin_contact",
      "a.start_time",
      "a.end_time",
      "s.name as salon_name",
    );

    for (const row of rows) {
      const wc = parseJson<Record<string, unknown>>(row.walkin_contact, {});
      const rowPhone = this.phoneDigits(wc.phone);
      const rowEmail = String(wc.email || "")
        .trim()
        .toLowerCase();
      const phoneHit = phone.length >= 7 && this.phonesMatch(phone, rowPhone);
      const emailHit = Boolean(email && rowEmail && email === rowEmail);
      if ((phoneHit || emailHit) && overlapsExisting(row)) return row;
    }
    return null;
  }

  /**
   * Same customer may book multiple times on one day, but times must not overlap.
   * Registered customers: any salon (cannot be in two places at once).
   * Walk-ins: same salon, matched by phone (preferred) or email.
   */
  private async assertNoCustomerTimeOverlap(
    trx: Knex | Knex.Transaction,
    opts: {
      salonId: string;
      date: string;
      start: string;
      end: string;
      userId?: string | null;
      walkinContact?: Record<string, unknown> | null;
      excludeAppointmentId?: string;
    },
  ) {
    const date = String(opts.date || "").slice(0, 10);
    const hit = await this.findCustomerTimeOverlapHit(trx, opts);
    if (hit) throw errors.conflict(this.customerOverlapMessage(date, hit));
  }

  /**
   * Desk POS: list this customer's busy windows for a date (CRM = all branches).
   * Used to hide overlapping start times on Date & Time.
   */
  async listCustomerBusyForDesk(input: {
    actor: Actor;
    date: string;
    salonId: string;
    customerUserId?: string | null;
    walkinContact?: Record<string, unknown> | null;
    excludeAppointmentId?: string | null;
  }) {
    if (input.actor.role !== "admin") throw errors.forbidden();
    const date = String(input.date || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw errors.validation("Invalid date");
    }

    if (input.customerUserId) {
      return this.getUserBusyIntervals(
        input.customerUserId,
        date,
        input.excludeAppointmentId || null,
      );
    }

    const phone = this.phoneDigits(input.walkinContact?.phone);
    const email = String(input.walkinContact?.email || "")
      .trim()
      .toLowerCase();
    if (phone.length < 7 && !email) return [];

    await this.purgeExpiredPaymentHolds();
    let q = this.db("appointments as a")
      .leftJoin("salons as s", "s.id", "a.salon_id")
      .where({ "a.salon_id": input.salonId, "a.appointment_date": date })
      .whereNotNull("a.walkin_contact");
    q = this.applyVisibleActiveAppointmentFilter(q, "a");
    if (input.excludeAppointmentId) q = q.andWhereNot("a.id", input.excludeAppointmentId);
    const rows = await q.select(
      "a.id",
      "a.salon_id",
      "a.reference_id",
      "a.walkin_contact",
      "a.start_time",
      "a.end_time",
      "a.appointment_time",
      "a.duration_minutes",
      "s.name as salon_name",
    );

    const out: Array<Record<string, unknown>> = [];
    for (const row of rows) {
      const wc = parseJson<Record<string, unknown>>(row.walkin_contact, {});
      const rowPhone = this.phoneDigits(wc.phone);
      const rowEmail = String(wc.email || "")
        .trim()
        .toLowerCase();
      const phoneHit = phone.length >= 7 && this.phonesMatch(phone, rowPhone);
      const emailHit = Boolean(email && rowEmail && email === rowEmail);
      if (!phoneHit && !emailHit) continue;

      const start = normalizeTime(String(row.start_time || row.appointment_time || "00:00:00"));
      let end = row.end_time ? normalizeTime(String(row.end_time)) : "";
      if (!end || end === start) {
        const duration = Math.max(0, Number(row.duration_minutes) || 0);
        end = duration > 0 ? addMinutesToTime(start, duration) : start;
      }
      const appointmentId = String(row.id);
      const referenceId = row.reference_id ? String(row.reference_id) : null;
      const salonName = row.salon_name ? String(row.salon_name) : null;
      out.push({
        appointment_id: appointmentId,
        salon_id: row.salon_id,
        salon_name: salonName,
        start_time: start,
        end_time: end,
        appointmentId,
        referenceId,
        salonName,
        start,
        end,
      });
    }
    return out;
  }

  /**
   * Desk POS preview: same overlap rule + catalog durations as create.
   * Returns conflict without throwing so Date & Time can block early.
   */
  async checkCustomerVisitOverlap(input: {
    actor: Actor;
    salonId: string;
    appointmentDate: string;
    startTime: string;
    services: Array<{
      id: string;
      scheduled_start_time?: string | null;
      scheduled_end_time?: string | null;
    }>;
    customerUserId?: string | null;
    walkinContact?: Record<string, unknown> | null;
    excludeAppointmentId?: string | null;
  }): Promise<{
    ok: boolean;
    window: { start: string; end: string; durationMinutes: number } | null;
    message: string | null;
    conflict: {
      appointmentId: string | null;
      referenceId: string | null;
      salonName: string | null;
      start: string | null;
      end: string | null;
    } | null;
  }> {
    if (input.actor.role !== "admin") throw errors.forbidden();
    const date = String(input.appointmentDate || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw errors.validation("Invalid appointment date");
    }
    if (!input.services?.length) {
      return { ok: true, window: null, message: null, conflict: null };
    }

    const ids = [...new Set(input.services.map((s) => String(s.id)).filter(Boolean))];
    const catalogRows = await this.db("services")
      .whereIn("id", ids)
      .select("id", "name", "duration_minutes");
    const byId = new Map(catalogRows.map((r) => [String(r.id), r]));
    const hydrated = input.services.map((s) => {
      const row = byId.get(String(s.id));
      if (!row) throw errors.validation(`Unknown service ${s.id}`);
      return {
        id: String(s.id),
        name: String(row.name || "Service"),
        duration_minutes: Number(row.duration_minutes) || 30,
        scheduled_start_time: s.scheduled_start_time ?? null,
        scheduled_end_time: s.scheduled_end_time ?? null,
      };
    });

    const stamped = stampServiceSchedule(hydrated, input.startTime);
    const bounds = scheduleBounds(stamped);
    const hit = await this.findCustomerTimeOverlapHit(this.db, {
      salonId: input.salonId,
      date,
      start: bounds.start,
      end: bounds.end,
      userId: input.customerUserId || null,
      walkinContact: input.walkinContact || null,
      excludeAppointmentId: input.excludeAppointmentId || undefined,
    });

    if (!hit) {
      return {
        ok: true,
        window: {
          start: bounds.start,
          end: bounds.end,
          durationMinutes: bounds.duration,
        },
        message: null,
        conflict: null,
      };
    }

    return {
      ok: false,
      window: {
        start: bounds.start,
        end: bounds.end,
        durationMinutes: bounds.duration,
      },
      message: this.customerOverlapMessage(date, hit),
      conflict: {
        appointmentId: hit.id ? String(hit.id) : null,
        referenceId: hit.reference_id ? String(hit.reference_id) : null,
        salonName: hit.salon_name ? String(hit.salon_name) : null,
        start: hit.start_time ? String(hit.start_time).slice(0, 5) : null,
        end: hit.end_time ? String(hit.end_time).slice(0, 5) : null,
      },
    };
  }

  private async requireOwned(actor: Actor, id: string, _write = false) {
    const row = await this.db("appointments").where({ id }).first();
    if (!row) throw errors.notFound("Appointment not found");
    if (actor.role === "admin") {
      if (actor.adminType !== "super_admin" && (!actor.salonId || actor.salonId !== row.salon_id)) {
        throw errors.forbidden();
      }
      return row;
    }
    if (row.user_id !== actor.userId) throw errors.forbidden();
    return row;
  }

  private async decorateAppointments(rows: Array<Record<string, unknown>>) {
    if (rows.length === 0) return rows;
    const ids = [
      ...new Set(
        rows
          .map((row) => String(row.user_id || row.profile_id || ""))
          .filter(Boolean),
      ),
    ];
    const appointmentIds = rows.map((row) => String(row.id || "")).filter(Boolean);
    // Offer packages: load full sibling sets so visit_share_usd uses package offer%/tax
    // even when Day 2+ rows are decorated alone (getById / sparse list pages).
    const offerGroupIds = [
      ...new Set(
        rows
          .filter((row) => Boolean(row.offer_id) && Boolean(row.group_booking_id))
          .map((row) => String(row.group_booking_id))
          .filter(Boolean),
      ),
    ];
    const [profiles, segments, offerSiblingRows] = await Promise.all([
      ids.length
        ? this.db("profiles")
            .whereIn("id", ids)
            .select(
              "id",
              "first_name",
              "last_name",
              "email",
              "mobile",
              "country_code",
              "profile_image_url",
              "reference_id",
              "role",
            )
        : Promise.resolve([]),
      appointmentIds.length
        ? this.db("appointment_segments").whereIn("appointment_id", appointmentIds)
        : Promise.resolve([]),
      offerGroupIds.length
        ? this.db("appointments")
            .whereIn("group_booking_id", offerGroupIds)
            .select(
              "id",
              "salon_id",
              "offer_id",
              "group_booking_id",
              "total_amount",
              "status",
              "services",
              "professional_data",
              "payment_status",
              "payment_method",
              "payment_intent_id",
            )
        : Promise.resolve([]),
    ]);
    const siblingsByGroup = new Map<string, SettlementAppointmentLike[]>();
    for (const sib of offerSiblingRows as SettlementAppointmentLike[]) {
      const gid = String(sib.group_booking_id || "");
      if (!gid) continue;
      const list = siblingsByGroup.get(gid) || [];
      list.push(sib);
      siblingsByGroup.set(gid, list);
    }
    const parsedRows = rows.map((row) => ({
      row,
      services: parseJson<any[]>(row.services, Array.isArray(row.services) ? row.services : []),
      professionalData: parseJson(row.professional_data, row.professional_data),
    }));
    const staffIds = [
      ...new Set(
        [
          ...segments.map((segment) => String(segment.professional_id || "")),
          ...rows.map((row) => String(row.professional_id || "")),
          ...parsedRows.flatMap(({ services }) =>
            (Array.isArray(services) ? services : []).flatMap((service) => [
              String(service?.professional_id || ""),
              String(service?.professional?.id || ""),
              String(service?.selectedProfessional?.id || ""),
            ]),
          ),
        ].filter(Boolean),
      ),
    ];
    const staffRows = staffIds.length
      ? await this.db("professionals").whereIn("id", staffIds).select("id", "name", "role", "image_url")
      : [];
    const byId = new Map(
      profiles.map((profile) => [
        String(profile.id),
        {
          ...profile,
          profile_image_url:
            toPublicAssetUrl(profile.profile_image_url) ?? profile.profile_image_url,
        },
      ]),
    );
    const staffById = new Map(
      staffRows.map((staff) => [
        String(staff.id),
        {
          ...staff,
          image_url: toPublicAssetUrl(staff.image_url) ?? staff.image_url,
        },
      ]),
    );
    const segsByAppt = new Map<string, Array<Record<string, unknown>>>();
    for (const segment of segments) {
      const key = String(segment.appointment_id);
      const staff = staffById.get(String(segment.professional_id));
      const decoratedSegment = {
        ...segment,
        professional_name: staff?.name ?? null,
        professional_role: staff?.role ?? null,
        professional_image: staff?.image_url ?? null,
      };
      const list = segsByAppt.get(key) || [];
      list.push(decoratedSegment);
      segsByAppt.set(key, list);
    }

    const mainIds = [
      ...new Set(
        rows
          .map((row) => String(row.main_id || "").trim())
          .filter(Boolean),
      ),
    ];
    const mainById =
      this.mainBookings && mainIds.length
        ? await this.mainBookings.mapByIds(mainIds)
        : new Map();

    return parsedRows.map(({ row, services, professionalData }) => {
      const customerId = String(row.user_id || row.profile_id || "");
      const hydratedServices = (Array.isArray(services) ? services : []).map((service) => {
        const professionalId = String(
          service?.professional_id ||
            service?.professional?.id ||
            service?.selectedProfessional?.id ||
            "",
        );
        const staff = professionalId ? staffById.get(professionalId) : null;
        if (!staff) return service;
        return {
          ...service,
          professional_id: professionalId || service?.professional_id,
          professional_name: service?.professional_name || staff.name,
          professional: service?.professional?.name
            ? service.professional
            : { id: staff.id, name: staff.name, role: staff.role, image_url: staff.image_url },
        };
      });
      const listedProfessionals = staffRows
        .filter(
          (staff) =>
            hydratedServices.some((service) => String(service?.professional_id || "") === String(staff.id)) ||
            String(row.professional_id || "") === String(staff.id),
        )
        .map((staff) => ({ id: staff.id, name: staff.name, role: staff.role, image_url: staff.image_url }));
      const primaryStaff = staffById.get(String(row.professional_id || ""));
      const nextProfessionalData =
        professionalData && typeof professionalData === "object"
          ? {
              ...professionalData,
              primary:
                (professionalData as { primary?: { name?: string } }).primary?.name || !primaryStaff
                  ? (professionalData as { primary?: unknown }).primary
                  : { id: primaryStaff.id, name: primaryStaff.name, role: primaryStaff.role, image_url: primaryStaff.image_url },
              professionals:
                Array.isArray((professionalData as { professionals?: unknown[] }).professionals) &&
                (professionalData as { professionals: { name?: string }[] }).professionals.some((pro) => pro?.name)
                  ? (professionalData as { professionals: unknown[] }).professionals
                  : listedProfessionals,
            }
          : professionalData;
      const apptSegs = segsByAppt.get(String(row.id)) ?? [];
      const sortedSegs = [...apptSegs].sort((a, b) =>
        String(a.start_time || "").localeCompare(String(b.start_time || "")),
      );
      let hasGaps = false;
      for (let i = 1; i < sortedSegs.length; i += 1) {
        const prevEnd = String(sortedSegs[i - 1].end_time || "");
        const nextStart = String(sortedSegs[i].start_time || "");
        if (prevEnd && nextStart && prevEnd.slice(0, 5) !== nextStart.slice(0, 5)) {
          // allow 1 minute tolerance via string compare of HH:MM only; true gap if end < start chronologically
          const pe = timeToMinutes(normalizeTime(prevEnd));
          const ns = timeToMinutes(normalizeTime(nextStart));
          if (ns - pe > 1) hasGaps = true;
        }
      }
      const wallStart =
        sortedSegs[0]?.start_time ||
        row.start_time ||
        row.appointment_time ||
        null;
      const wallEnd =
        sortedSegs[sortedSegs.length - 1]?.end_time ||
        row.end_time ||
        null;
      const durationSum = sortedSegs.reduce(
        (sum, seg) => sum + (Number(seg.duration_minutes) || 0),
        0,
      );

      const package_manage_mode = resolvePackageManageMode({
        offer_id: row.offer_id as string | null | undefined,
        group_booking_id: row.group_booking_id as string | null | undefined,
      });
      const mainId = String(row.main_id || "").trim();
      const mainRow = mainId ? mainById.get(mainId) : null;
      const main_booking = mainRow
        ? {
            id: mainRow.id,
            reference_id: mainRow.reference_id,
            booking_type: mainRow.booking_type,
            manage_mode: mainRow.manage_mode,
            group_booking_id: mainRow.group_booking_id,
            offer_id: mainRow.offer_id,
            label:
              mainRow.booking_type === "package"
                ? "Package"
                : mainRow.booking_type === "single"
                  ? "Single"
                  : "Multi-visit",
          }
        : null;

      const groupId = String(row.group_booking_id || "");
      const settlementSiblings =
        package_manage_mode === "all" && groupId
          ? siblingsByGroup.get(groupId) || [row as SettlementAppointmentLike]
          : [row as SettlementAppointmentLike];
      const shareOpts = { siblings: settlementSiblings };
      const shareBreakdown = visitShareBreakdown(row as SettlementAppointmentLike, shareOpts);
      return {
        ...row,
        // Expose UTC timestamps as ISO-8601 so Admin/Website Metadata renders local time correctly.
        created_at: mysqlUtcDateTimeToIso(row.created_at) ?? row.created_at,
        updated_at: mysqlUtcDateTimeToIso(row.updated_at) ?? row.updated_at,
        cancelled_at: row.cancelled_at
          ? mysqlUtcDateTimeToIso(row.cancelled_at) ?? row.cancelled_at
          : row.cancelled_at,
        services: hydratedServices,
        professional_data: nextProfessionalData,
        walkin_contact: parseJson(row.walkin_contact, row.walkin_contact),
        appointment_segments: apptSegs,
        profiles: customerId ? byId.get(customerId) ?? null : null,
        package_manage_mode,
        main_booking,
        main_reference_id: main_booking?.reference_id ?? null,
        main_booking_type: main_booking?.booking_type ?? null,
        /** Visit share for offer packages / fee base for policy math (clients should prefer this over raw total_amount for Day 2+). */
        visit_share_usd: shareBreakdown.totalUsd,
        fee_base_usd: feeBaseAmountUsd(row as SettlementAppointmentLike, shareOpts),
        display_meta: {
          hasGaps,
          wallClockStart: wallStart,
          wallClockEnd: wallEnd,
          durationSum: durationSum || Number(row.duration_minutes) || 0,
          packageManageMode: package_manage_mode,
          visitShareUsd: shareBreakdown.totalUsd,
          usedVisitShare: shareBreakdown.usedVisitShare,
        },
      };
    });
  }

  private assertCanRead(actor: Actor, row: { user_id: string | null; salon_id: string | null }) {
    if (actor.role === "admin") {
      if (actor.adminType !== "super_admin" && (!actor.salonId || actor.salonId !== row.salon_id)) {
        throw errors.forbidden();
      }
      return;
    }
    if (row.user_id !== actor.userId) throw errors.forbidden();
  }
}

function normalizeTime(value: string): string {
  return value.length === 5 ? `${value}:00` : value;
}
