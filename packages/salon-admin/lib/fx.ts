/**
 * HQ reporting FX — convert branch-local amounts into a reporting currency.
 *
 * Used ONLY for All-Branches / brand rollups. Single-branch money math stays
 * symbol-only (no conversion). Rates are "units of currency per 1 USD".
 */

export const FX_STORAGE_KEY = 'timeless_fx_units_per_usd';

/** Default: how many units of each currency equal 1 USD. */
export const DEFAULT_UNITS_PER_USD: Record<string, number> = {
  USD: 1,
  PKR: 276.58,
  GBP: 0.79,
  EUR: 0.92,
  JPY: 157,
  CNY: 7.2,
  INR: 83,
  CAD: 1.36,
  AUD: 1.53,
};

export type ReportingFx = {
  reportingCurrency: string;
  currencyBySalonId: Record<string, string>;
  unitsPerUsd: Record<string, number>;
};

export function normalizeFxCurrency(input: string | null | undefined): string {
  const c = String(input || '').trim().toUpperCase();
  return c || 'USD';
}

function toFinite(n: unknown): number {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
}

export function mergeUnitsPerUsd(
  overrides?: Record<string, number> | null
): Record<string, number> {
  const next: Record<string, number> = { ...DEFAULT_UNITS_PER_USD };
  if (overrides) {
    for (const [rawCode, rawRate] of Object.entries(overrides)) {
      const code = normalizeFxCurrency(rawCode);
      const rate = toFinite(rawRate);
      if (rate > 0) next[code] = rate;
    }
  }
  next.USD = 1;
  return next;
}

export function loadStoredUnitsPerUsd(): Record<string, number> {
  if (typeof window === 'undefined') return { ...DEFAULT_UNITS_PER_USD };
  try {
    const raw = window.localStorage.getItem(FX_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_UNITS_PER_USD };
    const parsed = JSON.parse(raw) as Record<string, number>;
    return mergeUnitsPerUsd(parsed);
  } catch {
    return { ...DEFAULT_UNITS_PER_USD };
  }
}

export function saveStoredUnitsPerUsd(units: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  const merged = mergeUnitsPerUsd(units);
  window.localStorage.setItem(FX_STORAGE_KEY, JSON.stringify(merged));
}

/**
 * Convert a local amount from one currency to another using USD as pivot.
 * Same currency → identity. Missing rate → treat as 1 (safe no-op vs wrong FX).
 */
export function convertCurrencyAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  unitsPerUsd: Record<string, number> = DEFAULT_UNITS_PER_USD
): number {
  const value = toFinite(amount);
  if (value === 0) return 0;
  const from = normalizeFxCurrency(fromCurrency);
  const to = normalizeFxCurrency(toCurrency);
  if (from === to) return Number(value.toFixed(2));

  const fromUnits = toFinite(unitsPerUsd[from]) || 1;
  const toUnits = toFinite(unitsPerUsd[to]) || 1;
  if (fromUnits <= 0 || toUnits <= 0) return Number(value.toFixed(2));

  const asUsd = value / fromUnits;
  return Number((asUsd * toUnits).toFixed(2));
}

export function applyReportingFx(
  amount: number,
  salonId: string | null | undefined,
  fx?: ReportingFx | null
): number {
  if (!fx) return toFinite(amount);
  const from = normalizeFxCurrency(
    (salonId && fx.currencyBySalonId[salonId]) || fx.reportingCurrency
  );
  return convertCurrencyAmount(amount, from, fx.reportingCurrency, fx.unitsPerUsd);
}

export function buildReportingFx(opts: {
  enabled: boolean;
  reportingCurrency: string;
  salons: Array<{
    id: string;
    currency?: string | null;
    ledger_currency?: string | null;
  }>;
  unitsPerUsd: Record<string, number>;
}): ReportingFx | null {
  if (!opts.enabled) return null;
  const currencyBySalonId: Record<string, string> = {};
  for (const salon of opts.salons || []) {
    if (!salon?.id) continue;
    // Prefer stable ledger denomination (survives display-currency flips).
    currencyBySalonId[salon.id] = normalizeFxCurrency(
      salon.ledger_currency || salon.currency
    );
  }
  return {
    reportingCurrency: normalizeFxCurrency(opts.reportingCurrency),
    currencyBySalonId,
    unitsPerUsd: mergeUnitsPerUsd(opts.unitsPerUsd),
  };
}
