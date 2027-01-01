/** Shared rules for offer booking windows, visit duration caps, and payment. */

export type PaymentMethodOption = 'cash' | 'card';

export type DayHoursRange = {
  open: string; // HH:mm
  close: string; // HH:mm
  enabled: boolean;
};

export type BusinessHoursByWeekday = Record<number, DayHoursRange>;

export const MAX_OFFER_VALIDITY_DAYS = 31;

export const WEEKDAY_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const WEEKDAY_KEYS: Array<{
  key: 'sunday' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday';
  day: number;
}> = [
  { key: 'sunday', day: 0 },
  { key: 'monday', day: 1 },
  { key: 'tuesday', day: 2 },
  { key: 'wednesday', day: 3 },
  { key: 'thursday', day: 4 },
  { key: 'friday', day: 5 },
  { key: 'saturday', day: 6 },
];

const DEFAULT_HOURS: BusinessHoursByWeekday = {
  0: { open: '00:00', close: '00:00', enabled: false },
  1: { open: '09:00', close: '17:00', enabled: true },
  2: { open: '09:00', close: '17:00', enabled: true },
  3: { open: '09:00', close: '17:00', enabled: true },
  4: { open: '09:00', close: '17:00', enabled: true },
  5: { open: '09:00', close: '17:00', enabled: true },
  6: { open: '10:00', close: '16:00', enabled: true },
};

export function timeToMinutes(time24: string): number {
  const [hStr, mStr] = (time24 || '00:00').trim().slice(0, 5).split(':');
  return (parseInt(hStr || '0', 10) || 0) * 60 + (parseInt(mStr || '0', 10) || 0);
}

function convertTo24Hour(time12h: string): string | null {
  const str = (time12h || '').trim().toUpperCase();
  const match = str.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (!match) return null;
  let hour = parseInt(match[1], 10);
  const minute = match[2];
  const ampm = match[3];
  if (ampm === 'AM') {
    if (hour === 12) hour = 0;
  } else if (hour !== 12) {
    hour += 12;
  }
  return `${String(hour).padStart(2, '0')}:${minute}`;
}

export function parseBusinessHoursPayload(payload: unknown): BusinessHoursByWeekday {
  let normalized = payload;
  if (typeof payload === 'string') {
    try {
      normalized = JSON.parse(payload);
    } catch {
      normalized = null;
    }
  }
  const parsed: BusinessHoursByWeekday = {};
  for (const { day } of WEEKDAY_KEYS) {
    parsed[day] = { ...DEFAULT_HOURS[day] };
  }
  if (!normalized || typeof normalized !== 'object') return parsed;

  const obj = normalized as Record<string, unknown>;
  for (const { key, day } of WEEKDAY_KEYS) {
    const raw = obj[key] ?? obj[key.slice(0, 3)] ?? obj[String(day)];
    if (
      !raw ||
      typeof raw !== 'string' ||
      raw.trim().toUpperCase() === 'OFF' ||
      raw.trim().toUpperCase() === 'CLOSED'
    ) {
      parsed[day] = { ...parsed[day], enabled: false };
      continue;
    }
    const [startRaw = '', endRaw = ''] = raw.split('-');
    const open = convertTo24Hour(startRaw.trim()) || parsed[day].open;
    const close = convertTo24Hour(endRaw.trim()) || parsed[day].close;
    const openMins = timeToMinutes(open);
    const closeMins = timeToMinutes(close);
    parsed[day] = {
      open,
      close: closeMins > openMins ? close : '23:59',
      enabled: true,
    };
  }
  return parsed;
}

export function openWindowMinutes(hours: DayHoursRange | undefined): number {
  if (!hours?.enabled) return 0;
  const span = timeToMinutes(hours.close) - timeToMinutes(hours.open);
  return span > 0 ? span : 0;
}

/** Shortest open weekday window — soft constraint (warn when visit exceeds this). */
export function shortestOpenDayMinutes(businessHours: BusinessHoursByWeekday): number {
  let shortest = Infinity;
  for (let day = 0; day <= 6; day += 1) {
    const mins = openWindowMinutes(businessHours[day]);
    if (mins > 0 && mins < shortest) shortest = mins;
  }
  return Number.isFinite(shortest) ? shortest : 0;
}

/** Longest open weekday window — hard max (visit must fit at least one open day). */
export function longestOpenDayMinutes(businessHours: BusinessHoursByWeekday): number {
  let longest = 0;
  for (let day = 0; day <= 6; day += 1) {
    const mins = openWindowMinutes(businessHours[day]);
    if (mins > longest) longest = mins;
  }
  return longest;
}

export function formatMinutesAsDuration(minutes: number): string {
  const mins = Math.max(0, Math.round(minutes || 0));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (m === 0) return h === 1 ? '1 hr' : `${h} hr`;
  return `${h}h ${m}m`;
}

export type DayOpenCapacity = {
  weekday: number;
  label: string;
  isClosed: boolean;
  availableMinutes: number;
  open: string;
  close: string;
  rangeLabel: string;
};

function formatHourLabel(hhmm: string): string {
  try {
    return new Date(`2000-01-01T${hhmm}`).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return hhmm;
  }
}

/** Salon open window for a calendar date (local weekday). Closed days are 0 minutes. */
export function getDayOpenCapacity(
  hours: BusinessHoursByWeekday,
  dateIso: string
): DayOpenCapacity {
  const date = parseLocalDate(dateIso);
  const weekday = date ? date.getDay() : new Date(`${dateIso}T12:00:00`).getDay();
  const range = hours[weekday];
  const availableMinutes = openWindowMinutes(range);
  const isClosed = availableMinutes <= 0;
  return {
    weekday,
    label: WEEKDAY_LABELS[weekday],
    isClosed,
    availableMinutes,
    open: range?.open || '',
    close: range?.close || '',
    rangeLabel: isClosed
      ? 'Closed'
      : `${formatHourLabel(range.open)} – ${formatHourLabel(range.close)}`,
  };
}

/** Parse YYYY-MM-DD as a local calendar date (noon avoids DST edge flips). */
export function parseLocalDate(dateStr: string | null | undefined): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map((v) => parseInt(v, 10));
  const date = new Date(y, m - 1, d, 12, 0, 0, 0);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toDateInputValue(value: string | Date | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return formatLocalDate(d);
  }
  return formatLocalDate(value);
}

export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const OFFER_DATE_DISPLAY = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** Pretty local date for offer cards / detail (e.g. Sep 9, 2026). */
export function formatOfferDateLabel(value: string | Date | null | undefined): string {
  if (!value) return '';
  const input = typeof value === 'string' ? toDateInputValue(value) : formatLocalDate(value);
  const date = parseLocalDate(input);
  if (!date) return '';
  return OFFER_DATE_DISPLAY.format(date);
}

/** "Sep 9, 2026 – Oct 10, 2026" or single day / partial. */
export function formatOfferDateRangeLabel(
  startsAt: string | null | undefined,
  endsAt: string | null | undefined
): string | null {
  const start = formatOfferDateLabel(startsAt);
  const end = formatOfferDateLabel(endsAt);
  if (start && end) return start === end ? start : `${start} – ${end}`;
  return start || end || null;
}

export function todayDateInput(): string {
  return formatLocalDate(new Date());
}

export function addDaysToDateInput(dateStr: string, days: number): string {
  const d = parseLocalDate(dateStr);
  if (!d) return '';
  d.setDate(d.getDate() + days);
  return formatLocalDate(d);
}

/** Inclusive span in calendar days (start and end both count). */
export function inclusiveDaySpan(startDateStr: string, endDateStr: string): number | null {
  const start = parseLocalDate(startDateStr);
  const end = parseLocalDate(endDateStr);
  if (!start || !end) return null;
  return Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;
}

/** Max end date for a start date (31 inclusive days → start + 30). */
export function maxEndDateFromStart(startDateStr: string): string {
  return addDaysToDateInput(startDateStr, MAX_OFFER_VALIDITY_DAYS - 1);
}

/**
 * Minimum inclusive calendar days the offer window must cover.
 * Always at least 2 (end after start). Also at least the number of visits
 * so each visit can fall on a different day within the window.
 */
export function minOfferWindowDays(totalVisits: number): number {
  const visits = Math.max(1, Math.min(30, Math.round(totalVisits) || 1));
  return Math.max(2, visits);
}

/** Earliest allowed end date for a start date + visit count. */
export function minEndDateFromStart(startDateStr: string, totalVisits = 1): string {
  const minSpan = minOfferWindowDays(totalVisits);
  return addDaysToDateInput(startDateStr, minSpan - 1);
}

/** Clamp / normalize an end date against start, visits, today, and 31-day max. */
export function clampOfferEndDate(
  startDateStr: string,
  endDateStr: string,
  totalVisits = 1
): string {
  const today = todayDateInput();
  if (!startDateStr) return endDateStr && endDateStr >= today ? endDateStr : '';
  const minEnd = minEndDateFromStart(startDateStr, totalVisits);
  const maxEnd = maxEndDateFromStart(startDateStr);
  let next = endDateStr || minEnd;
  if (next < today) next = today > minEnd ? today : minEnd;
  if (next < minEnd) next = minEnd;
  if (next > maxEnd) next = maxEnd;
  return next;
}

/** Store start of day as ISO for timestamptz columns without shifting calendar date. */
export function startOfLocalDayIso(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  if (!d) throw new Error('Invalid start date');
  return `${dateStr}T00:00:00.000Z`;
}

/** Store end of day as ISO for timestamptz columns without shifting calendar date. */
export function endOfLocalDayIso(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  if (!d) throw new Error('Invalid end date');
  return `${dateStr}T23:59:59.999Z`;
}

export function normalizePaymentMethods(
  methods: unknown,
  fallback: PaymentMethodOption[] = ['cash', 'card']
): PaymentMethodOption[] {
  const list = Array.isArray(methods) ? methods : [];
  const next: PaymentMethodOption[] = [];
  for (const raw of list) {
    const value = String(raw || '').toLowerCase();
    if ((value === 'cash' || value === 'card') && !next.includes(value)) {
      next.push(value);
    }
  }
  return next.length > 0 ? next : [...fallback];
}

export type OfferVisitBudgetStatus = {
  visitNumber: number;
  usedMinutes: number;
  /** Hard max = longest open day. */
  capacityMinutes: number;
  shortestMinutes: number;
  remainingMinutes: number;
  /** Hard fail: cannot fit any open day. */
  overBudget: boolean;
  /** Soft warn: fits some days, but not the shortest open day(s). */
  constrained: boolean;
};

export function buildOfferVisitBudgets(args: {
  totalVisits: number;
  minutesByVisit: Record<number, number>;
  businessHours: BusinessHoursByWeekday;
}): {
  capacityMinutes: number;
  shortestMinutes: number;
  longestMinutes: number;
  visits: OfferVisitBudgetStatus[];
} {
  const shortestMinutes = shortestOpenDayMinutes(args.businessHours);
  const longestMinutes = longestOpenDayMinutes(args.businessHours);
  const capacityMinutes = longestMinutes;
  const totalVisits = Math.max(1, Math.min(30, Math.round(args.totalVisits) || 1));
  const visits: OfferVisitBudgetStatus[] = [];
  for (let visit = 1; visit <= totalVisits; visit += 1) {
    const used = Math.max(0, Math.round(args.minutesByVisit[visit] || 0));
    const overBudget = capacityMinutes > 0 && used > capacityMinutes;
    const constrained =
      capacityMinutes > 0 &&
      shortestMinutes > 0 &&
      used > shortestMinutes &&
      !overBudget;
    visits.push({
      visitNumber: visit,
      usedMinutes: used,
      capacityMinutes,
      shortestMinutes,
      remainingMinutes: capacityMinutes - used,
      overBudget,
      constrained,
    });
  }
  return { capacityMinutes, shortestMinutes, longestMinutes, visits };
}

export function validateOfferDateRange(
  startDate: string,
  endDate: string,
  totalVisits = 1,
  options?: { allowPastWindow?: boolean }
): { ok: true } | { ok: false; message: string } {
  const today = todayDateInput();
  const start = parseLocalDate(startDate);
  const end = parseLocalDate(endDate);
  const visits = Math.max(1, Math.min(30, Math.round(totalVisits) || 1));
  const allowPastWindow = options?.allowPastWindow === true;
  if (!start) {
    return { ok: false, message: 'Choose a start date for this offer.' };
  }
  if (!end) {
    return { ok: false, message: 'Choose an end date for this offer.' };
  }
  if (!allowPastWindow && startDate < today) {
    return { ok: false, message: 'Start date cannot be before today.' };
  }
  if (!allowPastWindow && endDate < today) {
    return { ok: false, message: 'End date cannot be before today.' };
  }
  if (end <= start) {
    return { ok: false, message: 'End date must be after the start date.' };
  }
  const span = inclusiveDaySpan(startDate, endDate);
  if (span == null || span > MAX_OFFER_VALIDITY_DAYS) {
    return {
      ok: false,
      message: `Offer validity cannot exceed ${MAX_OFFER_VALIDITY_DAYS} days from the start date.`,
    };
  }
  const minSpan = minOfferWindowDays(visits);
  if (span < minSpan) {
    return {
      ok: false,
      message:
        visits > 1
          ? `A ${visits}-visit offer needs at least ${minSpan} calendar days between start and end so each visit can be booked on a different day.`
          : 'End date must be after the start date.',
    };
  }
  return { ok: true };
}

export function validateOfferBookingRules(args: {
  startDate: string;
  endDate: string;
  totalVisits: number;
  minutesByVisit: Record<number, number>;
  businessHours: BusinessHoursByWeekday;
  paymentMethods: PaymentMethodOption[];
}): { ok: true } | { ok: false; message: string; focusVisit?: number } {
  // @deprecated — authoritative checks run in platform.saveOffer (assertOfferBookingRules).
  // Kept for optional UX hints only; do not treat as source of truth.
  const dateCheck = validateOfferDateRange(args.startDate, args.endDate, args.totalVisits);
  if (!dateCheck.ok) return dateCheck;

  const methods = normalizePaymentMethods(args.paymentMethods, []);
  if (methods.length === 0) {
    return { ok: false, message: 'Allow at least one payment method (cash or card).' };
  }

  const { capacityMinutes, visits } = buildOfferVisitBudgets({
    totalVisits: args.totalVisits,
    minutesByVisit: args.minutesByVisit,
    businessHours: args.businessHours,
  });

  if (capacityMinutes <= 0) {
    return {
      ok: false,
      message: 'Salon has no open business hours. Set business hours before creating an offer.',
    };
  }

  for (const row of visits) {
    if (row.overBudget) {
      return {
        ok: false,
        message: `Visit ${row.visitNumber} has ${formatMinutesAsDuration(row.usedMinutes)} of services, but no open day is longer than ${formatMinutesAsDuration(row.capacityMinutes)}.`,
        focusVisit: row.visitNumber,
      };
    }
  }

  return { ok: true };
}

export function isDateWithinOfferWindow(
  dateStr: string,
  startsAt: string | null | undefined,
  endsAt: string | null | undefined
): boolean {
  const date = parseLocalDate(dateStr);
  if (!date) return false;
  const startBound = startsAt ? toDateInputValue(startsAt) : null;
  const endBound = endsAt ? toDateInputValue(endsAt) : null;
  const start = startBound ? parseLocalDate(startBound) : null;
  const end = endBound ? parseLocalDate(endBound) : null;
  if (start && date < start) return false;
  if (end && date > end) return false;
  return true;
}

/** Admin card / detail status — matches customer visibility (active + not past ends_at). */
export type OfferVisibilityStatus = 'live' | 'expired' | 'hidden';

export function isOfferActiveFlag(value: unknown): boolean {
  return value !== false && value !== 0 && value !== '0' && value != null && value !== undefined;
}

/** True when ends_at is set and already past (same rule as Website `isOfferLive`). */
export function isOfferEndDatePassed(
  endsAt: string | Date | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!endsAt) return false;
  const ms = endsAt instanceof Date ? endsAt.getTime() : new Date(endsAt).getTime();
  return Number.isFinite(ms) && ms < nowMs;
}

/**
 * Priority: Hidden (toggled off) → Expired (window ended) → Live.
 * Customers only see Live offers.
 */
export function getOfferVisibilityStatus(
  offer: { is_active?: unknown; ends_at?: string | Date | null },
  nowMs: number = Date.now()
): OfferVisibilityStatus {
  if (!isOfferActiveFlag(offer.is_active)) return 'hidden';
  if (isOfferEndDatePassed(offer.ends_at, nowMs)) return 'expired';
  return 'live';
}

export function getOfferVisibilityBadge(status: OfferVisibilityStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'hidden':
      return {
        label: 'Hidden',
        className: 'bg-slate-700 hover:bg-slate-700 text-white border-transparent',
      };
    case 'expired':
      return {
        label: 'Expired',
        className: 'bg-amber-100 hover:bg-amber-100 text-amber-900 border-amber-200',
      };
    default:
      return {
        label: 'Live',
        className: 'bg-emerald-600 hover:bg-emerald-600 text-white border-transparent',
      };
  }
}

/** Bookable if inside offer window. Weekday/slot fit is checked at booking time. */
export function isDateAllowedForOfferDay(args: {
  dateStr: string;
  dayNumber?: number;
  startsAt: string | null | undefined;
  endsAt: string | null | undefined;
}): boolean {
  return isDateWithinOfferWindow(args.dateStr, args.startsAt, args.endsAt);
}
