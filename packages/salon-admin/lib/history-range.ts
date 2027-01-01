import { format, startOfDay, subDays } from 'date-fns';

/** Supported rolling history windows for admin list/KPI pages. */
export const HISTORY_RANGE_OPTIONS = [
  { months: 1, days: 30, label: '1 month' },
  { months: 3, days: 90, label: '3 months' },
  { months: 6, days: 180, label: '6 months' },
  { months: 12, days: 365, label: '12 months' },
  { months: 24, days: 730, label: '24 months' },
] as const;

export type HistoryRangeMonths = (typeof HISTORY_RANGE_OPTIONS)[number]['months'];

export const DEFAULT_HISTORY_MONTHS: HistoryRangeMonths = 1;

const STORAGE_KEY = 'tt_admin_history_months';

export function daysForHistoryMonths(months: number): number {
  const match = HISTORY_RANGE_OPTIONS.find((o) => o.months === months);
  return match?.days ?? 30;
}

export function historyStartDate(months: number = DEFAULT_HISTORY_MONTHS, now = new Date()): string {
  return format(subDays(startOfDay(now), daysForHistoryMonths(months)), 'yyyy-MM-dd');
}

export function historyRangeLabel(months: number): string {
  return HISTORY_RANGE_OPTIONS.find((o) => o.months === months)?.label || `${months} months`;
}

/** Smallest history window that still includes `dateYmd`, without shrinking the current window. */
export function historyMonthsCoveringDate(
  dateYmd: string,
  current: HistoryRangeMonths,
  now = new Date()
): HistoryRangeMonths {
  const date = String(dateYmd || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return current;
  const target = startOfDay(new Date(`${date}T00:00:00`));
  if (Number.isNaN(target.getTime()) || target >= startOfDay(now)) return current;
  const days = Math.max(0, Math.round((startOfDay(now).getTime() - target.getTime()) / 86_400_000));
  if (daysForHistoryMonths(current) >= days) return current;
  const match = HISTORY_RANGE_OPTIONS.find((option) => option.days >= days);
  return match?.months ?? 24;
}

export function readStoredHistoryMonths(): HistoryRangeMonths {
  if (typeof window === 'undefined') return DEFAULT_HISTORY_MONTHS;
  try {
    const raw = Number(window.localStorage.getItem(STORAGE_KEY));
    if (HISTORY_RANGE_OPTIONS.some((o) => o.months === raw)) {
      return raw as HistoryRangeMonths;
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_HISTORY_MONTHS;
}

export function persistHistoryMonths(months: HistoryRangeMonths): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(months));
  } catch {
    /* ignore */
  }
}
