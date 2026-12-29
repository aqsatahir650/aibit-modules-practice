/**
 * Normalize active flags from MySQL/API payloads.
 * Treats false / 0 / "0" as inactive; null/undefined default to active.
 * Matches existing Admin checks (offers, POS, professionals).
 */
export function isFlagActive(value: unknown): boolean {
  if (value === false || value === 0 || value === '0') return false;
  return true;
}
