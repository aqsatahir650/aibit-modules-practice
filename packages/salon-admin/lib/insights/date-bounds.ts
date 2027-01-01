/**
 * Ensure custom From ≤ To (yyyy-MM-dd compares lexicographically).
 * Used by the Date Range UI and by getPeriodRange so inverted picks can't poison KPIs.
 */
export function orderCustomDateBounds(
  customStart?: string,
  customEnd?: string
): { start: string; end: string } | null {
  const start = String(customStart || '').trim();
  const end = String(customEnd || '').trim();
  if (!start || !end) return null;
  return start <= end ? { start, end } : { start: end, end: start };
}
