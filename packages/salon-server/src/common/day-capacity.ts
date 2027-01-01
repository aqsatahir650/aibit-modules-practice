import type { Knex } from "knex";
import { errors } from "./errors/app-error.js";
import { weekdayIndex, weekdayKey } from "./time.js";

export type DayCapacityDayInput = { dayNumber: number; date: string };
export type DayCapacityServiceInput = {
  serviceId: string;
  dayNumber: number;
  durationMinutes?: number;
};

export type DayCapacityDayResult = {
  dayNumber: number;
  date: string;
  usedMinutes: number;
  openMinutes: number;
  remainingMinutes: number;
  overCapacity: boolean;
};

export type DayCapacityResult = {
  ok: boolean;
  overCapacity: boolean;
  days: DayCapacityDayResult[];
  message: string | null;
};

function timeToMinutesLocal(value: string): number {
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

export type SalonDayHoursWindow = {
  /** Minutes from midnight for open (inclusive). */
  openMinutes: number;
  /** Minutes from midnight for close (exclusive of after-hours). */
  closeMinutes: number;
  /** True when day is OFF / closed / unusable. */
  isClosed: boolean;
};

function parseDayHoursWindow(raw: unknown): SalonDayHoursWindow {
  const closed: SalonDayHoursWindow = { openMinutes: 0, closeMinutes: 0, isClosed: true };
  if (!raw) return closed;
  if (typeof raw === "object") {
    const obj = raw as {
      open?: string | null;
      close?: string | null;
      start?: string | null;
      end?: string | null;
      start_time?: string | null;
      end_time?: string | null;
      enabled?: boolean;
      is_off?: boolean;
      isOff?: boolean;
    };
    if (obj.enabled === false || obj.is_off === true || obj.isOff === true) return closed;
    const start = obj.open || obj.start || obj.start_time;
    const end = obj.close || obj.end || obj.end_time;
    if (!start || !end) return closed;
    const openMinutes = timeToMinutesLocal(String(start));
    const closeMinutes = timeToMinutesLocal(String(end));
    if (!(closeMinutes > openMinutes)) return closed;
    return { openMinutes, closeMinutes, isClosed: false };
  }
  if (typeof raw === "string") {
    const s = raw.trim().toUpperCase();
    if (!s || s === "OFF" || s === "CLOSED") return closed;
    const [startRaw = "", endRaw = ""] = s.split("-");
    if (!startRaw || !endRaw) return closed;
    const openMinutes = timeToMinutesLocal(startRaw.trim());
    const closeMinutes = timeToMinutesLocal(endRaw.trim());
    if (!(closeMinutes > openMinutes)) return closed;
    return { openMinutes, closeMinutes, isClosed: false };
  }
  return closed;
}

function parseWindowMinutes(raw: unknown): number {
  const win = parseDayHoursWindow(raw);
  if (win.isClosed) return 0;
  return Math.max(0, win.closeMinutes - win.openMinutes);
}

function dayHoursCandidates(
  businessHours: Record<string, unknown>,
  date: string
): unknown[] {
  if (!businessHours || typeof businessHours !== "object") return [];
  const named = weekdayKey(date); // sun..sat
  const idx = weekdayIndex(date); // 0..6
  const longNames = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ] as const;
  const long = longNames[idx];
  return [
    businessHours[named],
    businessHours[String(idx)],
    businessHours[idx as unknown as string],
    long ? businessHours[long] : undefined,
    long ? businessHours[long.slice(0, 3)] : undefined,
  ];
}

export function parseSalonBusinessHours(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw || "{}");
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === "object") return raw as Record<string, unknown>;
  return {};
}

/** Open/close clock for a calendar date (YYYY-MM-DD) in salon business_hours. */
export function salonHoursWindowForDate(
  businessHours: Record<string, unknown>,
  date: string
): SalonDayHoursWindow {
  for (const raw of dayHoursCandidates(businessHours, date)) {
    if (raw !== undefined && raw !== null) {
      return parseDayHoursWindow(raw);
    }
  }
  return { openMinutes: 0, closeMinutes: 0, isClosed: true };
}

/** Open minutes for a specific calendar date (YYYY-MM-DD), not the shortest weekday. */
export function openMinutesForDate(businessHours: Record<string, unknown>, date: string): number {
  const win = salonHoursWindowForDate(businessHours, date);
  if (win.isClosed) return 0;
  return Math.max(0, win.closeMinutes - win.openMinutes);
}

export function formatDurationHours(minutes: number): string {
  const h = minutes / 60;
  if (Number.isInteger(h)) return `${h}h`;
  const fixed = h.toFixed(1);
  return `${fixed.endsWith(".0") ? String(Math.round(h)) : fixed}h`;
}

function normalizeDate(date: string): string {
  return String(date || "").trim().slice(0, 10);
}

/**
 * Evaluate customer-chosen multi-day service split against salon open hours per date.
 * Offer packages should not call this (admin-defined day plans).
 */
export async function evaluateDurationSplit(
  db: Knex,
  input: {
    salonId: string;
    services: DayCapacityServiceInput[];
    days: DayCapacityDayInput[];
    /** When set, capacity check is skipped (offer packages). */
    offerId?: string | null;
  },
): Promise<DayCapacityResult> {
  if (input.offerId) {
    return { ok: true, overCapacity: false, days: [], message: null };
  }

  const salon = await db("salons").where({ id: input.salonId }).whereNull("deleted_at").first();
  if (!salon) throw errors.notFound("Salon not found");

  const businessHours = parseSalonBusinessHours(salon.business_hours);
  const daysIn = [...input.days]
    .map((d) => ({
      dayNumber: Math.max(1, Number(d.dayNumber) || 1),
      date: normalizeDate(d.date),
    }))
    .filter((d) => d.date);

  if (!daysIn.length) {
    return {
      ok: false,
      overCapacity: true,
      days: [],
      message: "At least one day with a date is required",
    };
  }
  if (!input.services?.length) {
    return {
      ok: false,
      overCapacity: true,
      days: [],
      message: "At least one service is required",
    };
  }

  const serviceIds = [...new Set(input.services.map((s) => String(s.serviceId)).filter(Boolean))];
  const catalog = await db("services").whereIn("id", serviceIds).select("id", "duration_minutes", "name");
  const durationById = new Map(
    catalog.map((s) => [String(s.id), Number(s.duration_minutes) || 0]),
  );

  for (const id of serviceIds) {
    if (!durationById.has(id)) {
      throw errors.validation(`Unknown service ${id}`);
    }
  }

  const usedByDay = new Map<number, number>();
  for (const svc of input.services) {
    const day = Math.max(1, Number(svc.dayNumber) || 1);
    const mins =
      svc.durationMinutes != null && Number.isFinite(Number(svc.durationMinutes))
        ? Math.max(0, Number(svc.durationMinutes))
        : durationById.get(String(svc.serviceId)) || 0;
    usedByDay.set(day, (usedByDay.get(day) || 0) + mins);
  }

  const dayByNumber = new Map<number, string>();
  for (const d of daysIn) {
    if (!dayByNumber.has(d.dayNumber)) dayByNumber.set(d.dayNumber, d.date);
  }

  // Services pointing at a day not listed in days[]
  for (const dayNum of usedByDay.keys()) {
    if (!dayByNumber.has(dayNum)) {
      return {
        ok: false,
        overCapacity: true,
        days: [],
        message: `Day ${dayNum} has services but no date was provided. Add that day or move the services.`,
      };
    }
  }

  const results: DayCapacityDayResult[] = [];
  let firstMessage: string | null = null;

  const sortedDays = [...dayByNumber.entries()].sort((a, b) => a[0] - b[0]);
  for (const [dayNumber, date] of sortedDays) {
    const usedMinutes = usedByDay.get(dayNumber) || 0;
    const openMinutes = openMinutesForDate(businessHours, date);
    const overCapacity = usedMinutes > openMinutes || (usedMinutes > 0 && openMinutes <= 0);
    const remainingMinutes = Math.max(0, openMinutes - usedMinutes);
    results.push({
      dayNumber,
      date,
      usedMinutes,
      openMinutes,
      remainingMinutes,
      overCapacity,
    });

    if (!firstMessage) {
      if (usedMinutes <= 0) {
        firstMessage = `Day ${dayNumber} has no services assigned. Move a service onto this day or remove it.`;
      } else if (openMinutes <= 0) {
        firstMessage = `Day ${dayNumber} is closed on ${date}. Choose another date or move services to an open day.`;
      } else if (usedMinutes > openMinutes) {
        firstMessage =
          `Day ${dayNumber} exceeds salon hours (needs ${formatDurationHours(usedMinutes)}, ` +
          `salon open ${formatDurationHours(openMinutes)} on ${date}). Move a service to another day.`;
      }
    }
  }

  // Single service that cannot fit the open window of its assigned day
  if (!firstMessage) {
    for (const svc of input.services) {
      const day = Math.max(1, Number(svc.dayNumber) || 1);
      const date = dayByNumber.get(day);
      if (!date) continue;
      const openMinutes = openMinutesForDate(businessHours, date);
      const mins =
        svc.durationMinutes != null && Number.isFinite(Number(svc.durationMinutes))
          ? Math.max(0, Number(svc.durationMinutes))
          : durationById.get(String(svc.serviceId)) || 0;
      if (mins > openMinutes) {
        firstMessage =
          `A selected service needs ${formatDurationHours(mins)} but the salon is only open ` +
          `${formatDurationHours(openMinutes)} on ${date}. This service cannot fit on that day.`;
        break;
      }
    }
  }

  const overCapacity = results.some((d) => d.overCapacity) || Boolean(firstMessage);
  return {
    ok: !overCapacity,
    overCapacity,
    days: results,
    message: firstMessage,
  };
}

/** Validate one visit day (current create API: one appointment = one day). */
export async function assertNonOfferDayCapacity(
  db: Knex,
  input: {
    salonId: string;
    appointmentDate: string;
    offerId?: string | null;
    services: Array<{ id: string; duration_minutes?: number }>;
  },
): Promise<void> {
  if (input.offerId) return;
  const result = await evaluateDurationSplit(db, {
    salonId: input.salonId,
    offerId: null,
    days: [{ dayNumber: 1, date: input.appointmentDate }],
    services: input.services.map((s) => ({
      serviceId: String(s.id),
      dayNumber: 1,
      durationMinutes: s.duration_minutes,
    })),
  });
  if (!result.ok) {
    throw errors.validation(result.message || "Selected services exceed salon hours for this day");
  }
}
