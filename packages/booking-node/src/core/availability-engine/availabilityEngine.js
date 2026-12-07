/**
 * Timezone-aware UTC conversion and dynamic time-slot availability engine.
 * Works purely with standard Intl.DateTimeFormat (supports DST and arbitrary IANA timezones).
 */

function getTimeZoneOffsetMs(utcDate, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(utcDate);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  const asUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second);
  return asUtc - utcDate.getTime();
}

export function zonedDateTimeToUtc(dateStr, timeStr, timeZone) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const naiveUtc = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
  const offset1 = getTimeZoneOffsetMs(naiveUtc, timeZone);
  const candidate = new Date(naiveUtc.getTime() - offset1);
  // Second pass handles DST boundary transitions accurately
  const offset2 = getTimeZoneOffsetMs(candidate, timeZone);
  return new Date(naiveUtc.getTime() - offset2);
}

export function formatUtcInTimeZone(utcDate, timeZone) {
  const d = new Date(utcDate);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    timeStr: `${hour}:${map.minute}`,
  };
}

export function getDayOfWeekInTimeZone(dateStr, timeZone) {
  const noonUtc = zonedDateTimeToUtc(dateStr, '12:00', timeZone);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(noonUtc);
  const map = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[weekday];
}

function timeToMinutes(t) {
  const [h, m] = String(t).slice(0, 5).split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function calculateAvailableSlotsForResource({
  dateStr,
  service,
  resource,
  workingWindows = [],
  breaks = [],
  blockedDates = [],
  existingReservations = [],
  rules = {},
  timeZone = 'UTC',
  now = new Date(),
  excludeBookingId = null,
}) {
  const durationMinutes = Number(service.duration_minutes || rules.defaultDurationMinutes || 60);
  const slotInterval = Number(rules.slotIntervalMinutes || 30);
  const bufferBefore = Number(rules.bufferBeforeMinutes || 0);
  const bufferAfter = Number(rules.bufferAfterMinutes || 0);
  const minAdvanceMs = Number(rules.minimumAdvanceMinutes || 0) * 60 * 1000;
  const maxAdvanceDays = Number(rules.maximumAdvanceDays || 90);
  const capacity = Math.max(1, Number(resource.capacity || service.capacity || 1));

  // Check date bounds in business timezone
  const todayLocal = formatUtcInTimeZone(now, timeZone).dateStr;
  if (!rules.allowPastBooking && dateStr < todayLocal) {
    return [];
  }
  if (!rules.allowSameDayBooking && dateStr === todayLocal) {
    return [];
  }

  const maxDateUtc = new Date(now.getTime() + maxAdvanceDays * 24 * 60 * 60 * 1000);
  const maxLocalDate = formatUtcInTimeZone(maxDateUtc, timeZone).dateStr;
  if (dateStr > maxLocalDate) {
    return [];
  }

  // Check full-day closures or partial blocked intervals
  const partialBlocks = [];
  for (const blk of blockedDates) {
    if (!blk.start_time || !blk.end_time) {
      return []; // Full-day holiday / closure
    }
    partialBlocks.push({
      startMin: timeToMinutes(blk.start_time),
      endMin: timeToMinutes(blk.end_time),
    });
  }

  // Resource-specific windows override business-wide defaults if present
  const resourceWindows = workingWindows.filter((w) => w.resource_id === resource.id);
  const effectiveWindows = resourceWindows.length > 0
    ? resourceWindows
    : workingWindows.filter((w) => w.resource_id === null || w.resource_id === undefined);

  const activeWindows = effectiveWindows.filter((w) => Boolean(w.is_available));
  if (activeWindows.length === 0) {
    return [];
  }

  const breakIntervals = breaks.map((b) => ({
    startMin: timeToMinutes(b.start_time),
    endMin: timeToMinutes(b.end_time),
  }));

  const blockingStatuses = new Set(['confirmed']);
  if (rules.pendingReservesAvailability !== false) {
    blockingStatuses.add('pending');
  }

  const occupiedIntervals = existingReservations
    .filter((r) => {
      if (excludeBookingId && Number(r.id) === Number(excludeBookingId)) return false;
      if (!blockingStatuses.has(r.status)) return false;
      if (r.status === 'pending' && r.pending_expires_at && new Date(r.pending_expires_at) <= now) {
        return false;
      }
      return true;
    })
    .map((r) => {
      const startMs = new Date(r.start_at).getTime() - Number(r.buffer_before_minutes || 0) * 60000;
      const endMs = new Date(r.end_at).getTime() + Number(r.buffer_after_minutes || 0) * 60000;
      return { startMs, endMs };
    });

  const slots = [];
  const earliestAllowedMs = now.getTime() + minAdvanceMs;

  for (const win of activeWindows) {
    const winStartMin = timeToMinutes(win.start_time);
    const winEndMin = timeToMinutes(win.end_time);

    for (let startMin = winStartMin; startMin + durationMinutes <= winEndMin; startMin += slotInterval) {
      const endMin = startMin + durationMinutes;

      // Check break overlap (service interval cannot overlap breaks)
      const hitsBreak = breakIntervals.some((b) => startMin < b.endMin && endMin > b.startMin);
      if (hitsBreak) continue;

      // Check partial blocked date overlap
      const hitsBlock = partialBlocks.some((b) => startMin < b.endMin && endMin > b.startMin);
      if (hitsBlock) continue;

      const startAtUtc = zonedDateTimeToUtc(dateStr, minutesToTime(startMin), timeZone);
      const endAtUtc = new Date(startAtUtc.getTime() + durationMinutes * 60000);

      if (startAtUtc.getTime() < earliestAllowedMs) continue;

      const effectiveStartMs = startAtUtc.getTime() - bufferBefore * 60000;
      const effectiveEndMs = endAtUtc.getTime() + bufferAfter * 60000;

      const overlappingCount = occupiedIntervals.filter(
        (occ) => effectiveStartMs < occ.endMs && effectiveEndMs > occ.startMs
      ).length;

      if (overlappingCount < capacity) {
        slots.push({
          resourceId: resource.id,
          resourceName: resource.name,
          startTime: minutesToTime(startMin),
          endTime: minutesToTime(endMin),
          startAtUtc: startAtUtc.toISOString(),
          endAtUtc: endAtUtc.toISOString(),
          remainingCapacity: capacity - overlappingCount,
        });
      }
    }
  }

  return slots;
}
