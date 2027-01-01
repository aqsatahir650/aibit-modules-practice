export const SLOT_GRID_MINUTES = 15;
export const SAME_DAY_LEAD_MINUTES = 30;

export type BusyRange = {
  start: number;
  end: number;
  appointmentId?: string | null;
};

export type DayHours = {
  isOff: boolean;
  startMinutes: number;
  endMinutes: number;
  breaks: Array<{ start: number; end: number }>;
};

export type SegmentNeed = {
  professionalId: string;
  duration: number;
  offset: number;
};

export type BookableSlot = {
  start: string;
  end: string;
  display: string;
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function timeToMinutes(value?: string | null): number {
  if (!value) return NaN;
  const [h = '0', m = '0'] = String(value).split(':');
  const hours = Number(h);
  const minutes = Number(m);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return NaN;
  return hours * 60 + minutes;
}

export function minutesToClock(total: number): string {
  const normalized = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
  return `${pad(Math.floor(normalized / 60))}:${pad(normalized % 60)}`;
}

export function minutesToTime(total: number): string {
  return `${minutesToClock(total)}:00`;
}

export function formatClock(value: string): string {
  try {
    return new Date(`2000-01-01T${value}`).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return value;
  }
}

export function formatClockRange(startMinutes: number, endMinutes: number): string {
  return `${formatClock(minutesToClock(startMinutes))} – ${formatClock(minutesToClock(endMinutes))}`;
}

export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart;
}

function lookupDaySchedule(days: Record<string | number, any> | undefined, dateIso: string) {
  if (!days) return null;
  const dayOfWeek = new Date(`${dateIso}T00:00:00`).getDay();
  return (
    days[String(dayOfWeek)] ||
    days[dayOfWeek] ||
    (dayOfWeek === 0 ? days['7'] || days[7] : null) ||
    null
  );
}

function lookupDateException(schedule: any, dateIso: string): any | null {
  const bags = [schedule?.exceptions, schedule?.date_exceptions, schedule?.dates, schedule?.overrides];
  for (const bag of bags) {
    if (!bag) continue;
    if (Array.isArray(bag)) {
      const match = bag.find((row: any) => String(row?.date || row?.day || '').slice(0, 10) === dateIso);
      if (match) return match;
      continue;
    }
    if (typeof bag === 'object') {
      const match = bag[dateIso] || bag[dateIso.replace(/-/g, '/')];
      if (match) return match;
    }
  }
  return null;
}

function parseHoursFromBlock(block: any): DayHours {
  if (!block || block.is_off || block.enabled === false || block.closed === true) {
    return { isOff: true, startMinutes: 0, endMinutes: 0, breaks: [] };
  }

  const start = timeToMinutes(block.start_time || block.start || block.open);
  const end = timeToMinutes(block.end_time || block.end || block.close);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
    return { isOff: true, startMinutes: 0, endMinutes: 0, breaks: [] };
  }

  const rawBreaks: any[] = block.breaks || [];
  const breaks = rawBreaks
    .map((brk) => ({
      start: timeToMinutes(brk?.start || brk?.start_time),
      end: timeToMinutes(brk?.end || brk?.end_time),
    }))
    .filter((brk) => !Number.isNaN(brk.start) && !Number.isNaN(brk.end) && brk.end > brk.start);

  return { isOff: false, startMinutes: start, endMinutes: end, breaks };
}

export function resolveDayHours(schedule: any, dateIso: string): DayHours {
  if (!schedule || schedule.is_active === false) {
    return { isOff: true, startMinutes: 0, endMinutes: 0, breaks: [] };
  }

  const exception = lookupDateException(schedule, dateIso);
  if (exception) return parseHoursFromBlock(exception);

  return parseHoursFromBlock(lookupDaySchedule(schedule.days, dateIso));
}

export function leadCutoffMinutes(dateIso: string, now = new Date()): number | null {
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (dateIso !== today) return null;
  return now.getHours() * 60 + now.getMinutes() + SAME_DAY_LEAD_MINUTES;
}

/** Earliest allowed start for today — never in the past, regardless of policy override. */
export function pastCutoffMinutes(dateIso: string, now = new Date()): number | null {
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (dateIso !== today) return null;
  return now.getHours() * 60 + now.getMinutes();
}

export function slotValidationReason(args: {
  dateIso: string;
  startMinutes: number;
  segments: SegmentNeed[];
  schedulesByPro: Record<string, any>;
  busyByPro: Record<string, BusyRange[]>;
  customerBusy: BusyRange[];
  excludeAppointmentId?: string | null;
  skipLeadTime?: boolean;
  now?: Date;
}): string | null {
  const {
    dateIso,
    startMinutes,
    segments,
    schedulesByPro,
    busyByPro,
    customerBusy,
    excludeAppointmentId,
    skipLeadTime,
    now,
  } = args;

  if (!segments.length) return 'Assign a professional for each service.';
  if (segments.some((seg) => !seg.professionalId || !seg.duration)) {
    return 'Each service needs a professional and a duration.';
  }

  const spanEnd = Math.max(
    ...segments.map((seg) => startMinutes + (seg.offset || 0) + seg.duration)
  );

  const pastCutoff = pastCutoffMinutes(dateIso, now);
  if (pastCutoff != null && startMinutes < pastCutoff) {
    return 'Start time cannot be in the past.';
  }

  if (!skipLeadTime) {
    const cutoff = leadCutoffMinutes(dateIso, now);
    if (cutoff != null && startMinutes < cutoff) {
      return `Same-day starts must be at least ${SAME_DAY_LEAD_MINUTES} minutes from now.`;
    }
  }

  for (const seg of segments) {
    const hours = resolveDayHours(schedulesByPro[seg.professionalId], dateIso);
    if (hours.isOff) return 'Specialist is not working on this day.';

    const segStart = startMinutes + seg.offset;
    const segEnd = segStart + seg.duration;
    if (segStart < hours.startMinutes || segEnd > hours.endMinutes) {
      return 'Start plus duration must finish before close.';
    }
    if (hours.breaks.some((brk) => rangesOverlap(segStart, segEnd, brk.start, brk.end))) {
      return 'This time falls in a break.';
    }

    const busy = busyByPro[seg.professionalId] || [];
    const conflict = busy.some(
      (range) =>
        range.appointmentId !== excludeAppointmentId &&
        rangesOverlap(segStart, segEnd, range.start, range.end)
    );
    if (conflict) return 'This specialist already has a booking in that window.';
  }

  const customerConflict = customerBusy.some(
    (range) =>
      range.appointmentId !== excludeAppointmentId &&
      rangesOverlap(startMinutes, spanEnd, range.start, range.end)
  );
  if (customerConflict) return 'This customer already has another booking at that time.';

  return null;
}

export function generateValidStartSlots(args: {
  dateIso: string;
  segments: SegmentNeed[];
  schedulesByPro: Record<string, any>;
  busyByPro: Record<string, BusyRange[]>;
  customerBusy: BusyRange[];
  excludeAppointmentId?: string | null;
  skipLeadTime?: boolean;
  now?: Date;
}): BookableSlot[] {
  const { dateIso, segments } = args;
  if (!dateIso || !segments.length) return [];

  const spanMinutes = Math.max(...segments.map((seg) => (seg.offset || 0) + seg.duration));
  if (!spanMinutes) return [];

  const slots: BookableSlot[] = [];
  for (let start = 0; start + spanMinutes <= 24 * 60; start += SLOT_GRID_MINUTES) {
    const reason = slotValidationReason({ ...args, startMinutes: start });
    if (reason) continue;
    slots.push({
      start: minutesToClock(start),
      end: minutesToClock(start + spanMinutes),
      display: formatClockRange(start, start + spanMinutes),
    });
  }
  return slots;
}

export function isUniqueSlotError(error: { code?: string; message?: string } | null | undefined): boolean {
  const message = String(error?.message || '').toLowerCase();
  return (
    error?.code === '23505' ||
    message.includes('already booked') ||
    message.includes('idx_appointment_segments') ||
    message.includes('duplicate key')
  );
}
