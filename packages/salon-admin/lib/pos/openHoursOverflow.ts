/**
 * Detect when selected POS services exceed a salon day's open hours
 * and pack them into Day 1 / Day 2 / … (website openHoursOverflow parity).
 */

import {
  formatMinutesAsDuration,
  getDayOpenCapacity,
  openWindowMinutes,
  type BusinessHoursByWeekday,
} from '@/lib/offer-booking-rules';
import { POS_DATA } from './data';
import type { OrderLine } from './types';

/** Fallback when salon hours are missing (matches typical 9 AM–5 PM). */
export const DEFAULT_OPEN_MINUTES = 8 * 60;

export type PackedServiceLine = OrderLine & {
  day_number: number;
  durationMinutes: number;
  name: string;
};

/**
 * Open minutes used for overflow checks.
 * - With a selected booking date → that day's hours only
 * - Before a date is chosen → longest open weekday
 */
export function getRepresentativeOpenMinutes(
  businessHours: BusinessHoursByWeekday,
  dateIso: string | null = null
): number {
  if (dateIso && /^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    const cap = getDayOpenCapacity(businessHours, dateIso);
    if (cap.isClosed) return 0;
    return cap.availableMinutes > 0 ? cap.availableMinutes : 0;
  }

  let max = 0;
  for (let day = 0; day <= 6; day += 1) {
    const mins = openWindowMinutes(businessHours[day]);
    if (mins > max) max = mins;
  }
  return max > 0 ? max : DEFAULT_OPEN_MINUTES;
}

export function serviceDurationMinutes(serviceId: string): number {
  const svc = POS_DATA.services.find((s) => s.id === serviceId);
  const mins = Number(svc?.duration) || 0;
  return mins > 0 ? mins : 60;
}

export function sumLinesDurationMinutes(lines: OrderLine[] = []): number {
  return (lines || []).reduce((sum, l) => sum + serviceDurationMinutes(l.serviceId), 0);
}

export function buildOverflowMessage(
  totalMinutes: number,
  openMinutes: number,
  totalDays: number,
  options: { hasSelectedDate?: boolean } = {}
): string {
  const need = formatMinutesAsDuration(totalMinutes);
  const open = formatMinutesAsDuration(openMinutes);
  const days = Math.max(2, Number(totalDays) || 2);
  const openPhrase = options.hasSelectedDate
    ? `but the salon is only open ${open} on the selected day.`
    : `but the salon's longest open day is only ${open}.`;
  return `These services need about ${need}, ${openPhrase} You can book them across ${days} days.`;
}

/**
 * Greedy pack: keep adding services to the current day while they fit.
 * A single service longer than openMinutes still gets its own day.
 */
export function packLinesIntoDays(
  lines: OrderLine[] = [],
  openMinutes: number
): { lines: PackedServiceLine[]; totalDays: number; dayDurations: number[] } {
  const list = Array.isArray(lines) ? lines : [];
  const open = Math.max(1, Math.floor(Number(openMinutes) || 0));
  if (list.length === 0) return { lines: [], totalDays: 1, dayDurations: [] };

  let dayNumber = 1;
  let dayUsed = 0;
  const dayDurations: number[] = [];
  const packed: PackedServiceLine[] = list.map((line) => {
    const dur = serviceDurationMinutes(line.serviceId);
    const name = POS_DATA.services.find((s) => s.id === line.serviceId)?.name || 'Service';
    if (dayUsed > 0 && dayUsed + dur > open) {
      dayDurations[dayNumber - 1] = dayUsed;
      dayNumber += 1;
      dayUsed = 0;
    }
    dayUsed += dur;
    return {
      ...line,
      proId: null,
      preferredProId: null,
      preferenceMode: null,
      day_number: dayNumber,
      durationMinutes: dur,
      name,
    };
  });
  dayDurations[dayNumber - 1] = dayUsed;

  return {
    lines: packed,
    totalDays: dayNumber,
    dayDurations,
  };
}

export type DurationOverflowPlan = {
  needed: true;
  totalMinutes: number;
  openMinutes: number;
  totalDays: number;
  lines: PackedServiceLine[];
  message: string;
};

export function evaluateDurationOverflow(
  lines: OrderLine[],
  businessHours: BusinessHoursByWeekday,
  options: { date?: string | null; existingMultiDay?: boolean } = {}
): DurationOverflowPlan | null {
  const list = Array.isArray(lines) ? lines : [];
  if (list.length === 0) return null;
  if (options.existingMultiDay) return null;

  const hasSelectedDate = Boolean(options.date && /^\d{4}-\d{2}-\d{2}$/.test(options.date));
  const openMinutes =
    getRepresentativeOpenMinutes(businessHours, hasSelectedDate ? options.date! : null) ||
    DEFAULT_OPEN_MINUTES;

  const totalMinutes = sumLinesDurationMinutes(list);
  if (totalMinutes <= openMinutes) return null;

  const packed = packLinesIntoDays(list, openMinutes);
  const totalDays = Math.max(2, packed.totalDays);

  return {
    needed: true,
    totalMinutes,
    openMinutes,
    totalDays,
    lines: packed.lines,
    message: buildOverflowMessage(totalMinutes, openMinutes, totalDays, { hasSelectedDate }),
  };
}
