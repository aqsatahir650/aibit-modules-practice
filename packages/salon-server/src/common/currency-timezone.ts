import { normalizeCurrencyCode } from "../modules/mail/currency-format.js";

/** Fallback IANA zones when salon.timezone is empty — keyed by branch currency. */
const CURRENCY_TIMEZONES: Record<string, string> = {
  USD: "America/New_York",
  PKR: "Asia/Karachi",
  GBP: "Europe/London",
  EUR: "Europe/Berlin",
  AED: "Asia/Dubai",
  SAR: "Asia/Riyadh",
  INR: "Asia/Kolkata",
  CAD: "America/Toronto",
  AUD: "Australia/Sydney",
  JPY: "Asia/Tokyo",
  CNY: "Asia/Shanghai",
};

const DEFAULT_TZ = "Asia/Karachi";

/** Resolve branch local timezone: salon.timezone first, else currency → country zone. */
export function resolveSalonTimezone(opts: {
  timezone?: string | null;
  currency?: string | null;
}): string {
  const explicit = String(opts.timezone || "").trim();
  if (explicit) {
    try {
      // Validate IANA id
      Intl.DateTimeFormat("en-US", { timeZone: explicit }).format(new Date());
      return explicit;
    } catch {
      /* fall through */
    }
  }
  const curr = normalizeCurrencyCode(opts.currency);
  return CURRENCY_TIMEZONES[curr] || DEFAULT_TZ;
}
