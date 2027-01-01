/**
 * Timezone & DST-safe conversion utilities using native Intl.DateTimeFormat.
 * Timed appointments are persisted in UTC; branch business hours use branch timezone.
 */

export function getZonedParts(date, timeZone = 'UTC') {
  const d = date instanceof Date ? date : new Date(date);
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    weekday: 'short',
  });
  const parts = dtf.formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(hour),
    minute: Number(map.minute),
    second: Number(map.second),
    dayOfWeek: weekdayMap[map.weekday] ?? d.getUTCDay(),
    dateStr: `${map.year}-${map.month}-${map.day}`,
    timeStr: `${hour}:${map.minute}`,
  };
}

/**
 * Converts a local date ("YYYY-MM-DD") and time ("HH:MM" or "HH:MM:SS") in an IANA timeZone to a UTC Date.
 * Uses iterative offset resolution so DST transitions are handled accurately.
 */
export function localDateTimeToUtc(dateStr, timeStr, timeZone = 'UTC') {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm, ss = 0] = timeStr.split(':').map(Number);
  const targetMs = Date.UTC(y, m - 1, d, hh, mm, ss, 0);

  let guess = new Date(targetMs);
  for (let i = 0; i < 3; i += 1) {
    const p = getZonedParts(guess, timeZone);
    const zonedMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const diff = targetMs - zonedMs;
    if (diff === 0) break;
    guess = new Date(guess.getTime() + diff);
  }
  return guess;
}

export function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function enumerateDateRange(checkinDate, checkoutDate) {
  const dates = [];
  let cursor = checkinDate;
  let guard = 0;
  while (cursor < checkoutDate && guard < 366) {
    dates.push(cursor);
    cursor = addDaysToDateStr(cursor, 1);
    guard += 1;
  }
  return dates;
}

export function timeToMinutes(timeStr) {
  const [hh, mm] = String(timeStr).split(':').map(Number);
  return hh * 60 + (mm || 0);
}

export function minutesToTime(totalMinutes) {
  const mins = ((totalMinutes % 1440) + 1440) % 1440;
  const hh = String(Math.floor(mins / 60)).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function intervalsOverlap(startA, endA, startB, endB) {
  const a0 = new Date(startA).getTime();
  const a1 = new Date(endA).getTime();
  const b0 = new Date(startB).getTime();
  const b1 = new Date(endB).getTime();
  return a0 < b1 && b0 < a1;
}

export function toMysqlDatetime(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 23).replace('T', ' ');
}

/**
 * Interpret MariaDB DATETIME values as UTC wall-clock timestamps.
 * Naive "YYYY-MM-DD HH:MM:SS" strings are treated as UTC, matching toMysqlDatetime().
 */
export function parseMysqlUtc(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(raw)) {
    return new Date(`${raw.replace(' ', 'T')}Z`);
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function mysqlUtcMs(value) {
  const parsed = parseMysqlUtc(value);
  return parsed ? parsed.getTime() : NaN;
}
