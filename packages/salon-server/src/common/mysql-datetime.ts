/**
 * Knex/mysql2 uses `timezone: "Z"` + `dateStrings: true`, so DATETIME values are
 * UTC wall-clock strings without a `Z` suffix. Convert them to ISO-8601 with `Z`
 * so clients parse them as UTC and display correctly in local time.
 */
export function mysqlUtcDateTimeToIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? null : value.toISOString();
  }
  const raw = String(value).trim();
  if (!raw) return null;
  if (/[zZ]$/.test(raw) || /[+-]\d{2}:\d{2}$/.test(raw)) {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  // "YYYY-MM-DD HH:mm:ss[.sss]" or "YYYY-MM-DDTHH:mm:ss[.sss]"
  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T");
  const parsed = new Date(`${normalized}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
