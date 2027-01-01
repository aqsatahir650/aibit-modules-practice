/** Format amounts using the branch salon currency (matches Admin currency display). */

const CURRENCY_LOCALES: Record<string, string> = {
  USD: "en-US",
  PKR: "en-PK",
  GBP: "en-GB",
  EUR: "de-DE",
  JPY: "ja-JP",
  CNY: "zh-CN",
  INR: "en-IN",
  CAD: "en-CA",
  AUD: "en-AU",
  AED: "en-AE",
  SAR: "en-SA",
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  PKR: "Rs",
  GBP: "£",
  EUR: "€",
  JPY: "¥",
  CNY: "¥",
  INR: "₹",
  CAD: "C$",
  AUD: "A$",
  AED: "AED ",
  SAR: "SAR ",
};

export function normalizeCurrencyCode(raw: unknown): string {
  const code = String(raw || "USD")
    .trim()
    .toUpperCase();
  return code || "USD";
}

export function getCurrencySymbol(currency?: unknown): string {
  const curr = normalizeCurrencyCode(currency);
  return CURRENCY_SYMBOLS[curr] || `${curr} `;
}

/** Symbol-only style: numeric value unchanged; currency code from salon. */
export function formatMoneyAmount(amount: number, currency?: unknown): string {
  const curr = normalizeCurrencyCode(currency);
  const value = Number(amount) || 0;
  try {
    const locale = CURRENCY_LOCALES[curr] || "en-US";
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: curr,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${getCurrencySymbol(curr)}${value.toFixed(2)}`;
  }
}
