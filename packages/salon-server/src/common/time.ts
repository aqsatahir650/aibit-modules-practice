const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export function addMinutesToTime(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  const wrapped = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
  const hh = String(Math.floor(wrapped / 60)).padStart(2, "0");
  const mm = String(wrapped % 60).padStart(2, "0");
  return `${hh}:${mm}:00`;
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** Calendar date + clock minutes in an IANA timezone (fallback: local machine). */
export function zonedNowParts(
  timeZone?: string | null,
  now = new Date(),
): { dateIso: string; minutes: number } {
  const tz = String(timeZone || "").trim() || undefined;
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = Object.fromEntries(
      fmt.formatToParts(now).filter((p) => p.type !== "literal").map((p) => [p.type, p.value]),
    );
    const dateIso = `${parts.year}-${parts.month}-${parts.day}`;
    const minutes = Number(parts.hour) * 60 + Number(parts.minute);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateIso) && Number.isFinite(minutes)) {
      return { dateIso, minutes };
    }
  } catch {
    /* invalid tz — fall through */
  }
  return {
    dateIso: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
    minutes: now.getHours() * 60 + now.getMinutes(),
  };
}

export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return timeToMinutes(aStart) < timeToMinutes(bEnd) && timeToMinutes(bStart) < timeToMinutes(aEnd);
}

export function hoursUntilAppointment(date: string, time: string, now = new Date()): number {
  const iso = `${date}T${time.length === 5 ? `${time}:00` : time}`;
  const target = new Date(iso);
  return (target.getTime() - now.getTime()) / 3_600_000;
}

export function weekdayKey(date: string): (typeof WEEKDAYS)[number] {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** 0=Sunday … 6=Saturday — matches seed/admin schedules keyed as "0"…"6". */
export function weekdayIndex(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Normalize professional schedule day across stored shapes:
 * - keys: "sun"/"mon"/… or "0"…"6"
 * - times: start/end or start_time/end_time (or open/close)
 * - enabled: optional; default open when start+end exist and not is_off
 */
export function resolveScheduleDay(
  schedule: {
    is_active?: boolean;
    days?: Record<string, any>;
  } | null | undefined,
  date: string,
): { open: boolean; start: string | null; end: string | null; breaks: Array<{ start: string; end: string }> } {
  if (!schedule || schedule.is_active === false) {
    return { open: false, start: null, end: null, breaks: [] };
  }
  const days = schedule.days || {};
  const named = weekdayKey(date);
  const idx = weekdayIndex(date);
  const raw =
    days[named] ||
    days[String(idx)] ||
    days[idx as unknown as string] ||
    null;
  if (!raw || typeof raw !== "object") {
    return { open: false, start: null, end: null, breaks: [] };
  }
  const start = raw.start || raw.start_time || raw.open || null;
  const end = raw.end || raw.end_time || raw.close || null;
  const explicitlyOff =
    raw.enabled === false || raw.is_off === true || raw.isOff === true;
  const open = !explicitlyOff && Boolean(start && end);
  const breaksRaw = Array.isArray(raw.breaks) ? raw.breaks : [];
  const breaks = breaksRaw
    .map((b: any) => {
      if (Array.isArray(b) && b.length >= 2) {
        return { start: String(b[0]), end: String(b[1]) };
      }
      return {
        start: String(b?.start || b?.start_time || ""),
        end: String(b?.end || b?.end_time || ""),
      };
    })
    .filter((b: { start: string; end: string }) => b.start && b.end);
  return { open, start: start ? String(start) : null, end: end ? String(end) : null, breaks };
}

export function currentYearMonth(now = new Date()) {
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
}

export function normalizeAppointmentStatus(status: string): string {
  const value = status.toLowerCase();
  if (value === "missed") return "no_show";
  if (value === "upcoming") return "confirmed";
  return value;
}
