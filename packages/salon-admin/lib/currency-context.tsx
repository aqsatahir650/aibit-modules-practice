'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api } from '@/lib/api-client';
import { useSalon } from '@/lib/salon-context';
import {
  buildReportingFx,
  convertCurrencyAmount,
  loadStoredUnitsPerUsd,
  mergeUnitsPerUsd,
  normalizeFxCurrency,
  saveStoredUnitsPerUsd,
  type ReportingFx,
} from '@/lib/fx';

const LEDGER_LS_KEY = 'timeless_salon_ledger_currency_v1';

interface CurrencyContextType {
  selectedCurrency: string;
  /** Denomination of stored branch amounts (stable across display flips). */
  ledgerCurrency: string;
  setSelectedCurrency: (currency: string) => Promise<boolean>;
  /** Correct stored-amount denomination without rewriting money rows. */
  setLedgerCurrency: (currency: string) => Promise<boolean>;
  exchangeRates: Record<string, number> | null;
  unitsPerUsd: Record<string, number>;
  setUnitsPerUsd: (next: Record<string, number>) => void;
  loading: boolean;
  /**
   * UI display helper: convert stored ledger amounts → selected display currency.
   * Identity when currencies match, or when All-Branches totals are already FX'd.
   */
  convertFromUSD: (amount: number) => number;
  convertToUSD: (amount: number, fromCurrency?: string) => number;
  convertAmount: (amount: number, fromCurrency: string, toCurrency: string) => number;
  formatCurrency: (amount: number, currency?: string) => string;
  getCurrencySymbol: (currency?: string) => string;
  reportingFx: ReportingFx | null;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

function normalizeCurrency(input: string | null | undefined): string {
  return normalizeFxCurrency(input);
}

function toNumber(amount: number): number {
  const n = Number(amount);
  return Number.isFinite(n) ? n : 0;
}

function readLedgerMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LEDGER_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLedgerMap(map: Record<string, string>) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(LEDGER_LS_KEY, JSON.stringify(map));
}

function rememberLedger(salonId: string, currency: string) {
  if (!salonId) return;
  const map = readLedgerMap();
  if (map[salonId]) return;
  map[salonId] = normalizeCurrency(currency);
  writeLedgerMap(map);
}

function resolveLedgerCurrency(opts: {
  salonId: string | null;
  dbLedger?: string | null;
  displayCurrency: string;
}): string {
  const fromDb = normalizeCurrency(opts.dbLedger || '');
  if (opts.dbLedger) return fromDb;
  if (opts.salonId) {
    const fromLs = readLedgerMap()[opts.salonId];
    if (fromLs) return normalizeCurrency(fromLs);
  }
  return normalizeCurrency(opts.displayCurrency);
}

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [selectedCurrency, setSelectedCurrencyState] = useState<string>('USD');
  const [unitsPerUsd, setUnitsPerUsdState] = useState<Record<string, number>>(() =>
    typeof window === 'undefined' ? mergeUnitsPerUsd(null) : loadStoredUnitsPerUsd()
  );
  const [loading, setLoading] = useState(true);
  const salonIdRef = useRef<string | null>(null);
  const viewingAllRef = useRef(false);
  const { selectedSalon, salons, salonReady, viewingAll, reloadSalons } = useSalon();

  useEffect(() => {
    viewingAllRef.current = viewingAll;
  }, [viewingAll]);

  useEffect(() => {
    setUnitsPerUsdState(loadStoredUnitsPerUsd());
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function init(): Promise<void> {
      if (!salonReady) return;
      try {
        const salon = selectedSalon || salons[0] || null;
        salonIdRef.current = viewingAll ? null : salon?.id ?? null;
        if (!cancelled) {
          const display = normalizeCurrency(salon?.currency);
          setSelectedCurrencyState(display);
          if (salon?.id && salon.ledger_currency) {
            rememberLedger(salon.id, String(salon.ledger_currency));
          } else if (salon?.id && salon.currency) {
            // Seed LS only when DB ledger missing — first freeze.
            rememberLedger(salon.id, String(salon.currency));
          }
        }
      } catch (err: any) {
        console.warn('Failed to load salon currency, defaulting to USD:', err?.message ?? err);
        if (!cancelled) {
          salonIdRef.current = null;
          setSelectedCurrencyState('USD');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void init();

    return () => {
      cancelled = true;
    };
  }, [salonReady, selectedSalon, salons, viewingAll]);

  const ledgerCurrency = useMemo(() => {
    if (viewingAll) {
      // Reporting currency for All-Branches labels; rollups use reportingFx.
      return normalizeCurrency(selectedCurrency);
    }
    return resolveLedgerCurrency({
      salonId: selectedSalon?.id || null,
      dbLedger: selectedSalon?.ledger_currency,
      displayCurrency: selectedCurrency,
    });
  }, [viewingAll, selectedSalon, selectedCurrency]);

  const setSelectedCurrency = async (currency: string): Promise<boolean> => {
    const next = normalizeCurrency(currency);
    const prev = selectedCurrency;
    if (next === prev) return true;

    // Never bulk-update every salon from the "All branches" scope.
    if (viewingAllRef.current || !salonIdRef.current) {
      return false;
    }

    const salonId = salonIdRef.current;
    const existingLedger = resolveLedgerCurrency({
      salonId,
      dbLedger: selectedSalon?.ledger_currency,
      displayCurrency: prev,
    });

    // Freeze amount denomination to the currency used before this display flip.
    rememberLedger(salonId, existingLedger === prev ? prev : existingLedger);
    const ledgerToPersist =
      selectedSalon?.ledger_currency &&
      normalizeCurrency(selectedSalon.ledger_currency) !== prev
        ? normalizeCurrency(selectedSalon.ledger_currency)
        : prev;

    setSelectedCurrencyState(next);

    try {
      await api.updateSalon(salonId, {
        currency: next,
        // Keep / set ledger so later loads convert correctly.
        ledger_currency: ledgerToPersist,
      });
      await reloadSalons();
      return true;
    } catch (err: any) {
      console.error('Failed to save salon currency, reverting:', err?.message ?? err);
      setSelectedCurrencyState(prev);
      return false;
    }
  };

  const setLedgerCurrency = async (currency: string): Promise<boolean> => {
    const next = normalizeCurrency(currency);
    if (viewingAllRef.current || !salonIdRef.current) return false;
    const salonId = salonIdRef.current;
    try {
      await api.updateSalon(salonId, { ledger_currency: next });
      const map = readLedgerMap();
      map[salonId] = next;
      writeLedgerMap(map);
      await reloadSalons();
      return true;
    } catch (err: any) {
      console.error('Failed to save ledger currency:', err?.message ?? err);
      return false;
    }
  };

  const setUnitsPerUsd = useCallback((next: Record<string, number>) => {
    const merged = mergeUnitsPerUsd(next);
    setUnitsPerUsdState(merged);
    saveStoredUnitsPerUsd(merged);
  }, []);

  /**
   * Convert stored ledger amount → selected display currency for UI.
   * All-Branches: totals already converted via reportingFx → identity.
   */
  function convertFromUSD(amount: number): number {
    const value = toNumber(amount);
    if (viewingAllRef.current || viewingAll) return value;
    return convertCurrencyAmount(value, ledgerCurrency, selectedCurrency, unitsPerUsd);
  }

  function convertToUSD(amount: number, fromCurrency?: string): number {
    return convertCurrencyAmount(
      toNumber(amount),
      fromCurrency || selectedCurrency,
      'USD',
      unitsPerUsd
    );
  }

  function convertAmount(amount: number, fromCurrency: string, toCurrency: string): number {
    return convertCurrencyAmount(toNumber(amount), fromCurrency, toCurrency, unitsPerUsd);
  }

  const reportingFx = useMemo(
    () =>
      buildReportingFx({
        enabled: viewingAll,
        reportingCurrency: selectedCurrency,
        salons,
        unitsPerUsd,
      }),
    [viewingAll, selectedCurrency, salons, unitsPerUsd]
  );

  function formatCurrency(amount: number, currency?: string): string {
    const curr = currency || selectedCurrency;
    const value = toNumber(amount);

    try {
      const currencyToLocale: Record<string, string> = {
        USD: 'en-US',
        PKR: 'en-PK',
        GBP: 'en-GB',
        EUR: 'de-DE',
        JPY: 'ja-JP',
        CNY: 'zh-CN',
        INR: 'en-IN',
        CAD: 'en-CA',
        AUD: 'en-AU',
      };

      const locale = currencyToLocale[curr] || 'en-US';

      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: curr,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);
    } catch {
      return `${getCurrencySymbol(curr)}${value.toFixed(2)}`;
    }
  }

  function getCurrencySymbol(currency?: string): string {
    const curr = currency || selectedCurrency;
    const symbols: Record<string, string> = {
      USD: '$',
      PKR: 'Rs',
      GBP: '£',
      EUR: '€',
      JPY: '¥',
      CNY: '¥',
      INR: '₹',
      CAD: 'C$',
      AUD: 'A$',
    };

    return symbols[curr] || curr;
  }

  return (
    <CurrencyContext.Provider
      value={{
        selectedCurrency,
        ledgerCurrency,
        setSelectedCurrency,
        setLedgerCurrency,
        exchangeRates: unitsPerUsd,
        unitsPerUsd,
        setUnitsPerUsd,
        loading,
        convertFromUSD,
        convertToUSD,
        convertAmount,
        formatCurrency,
        getCurrencySymbol,
        reportingFx,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const context = useContext(CurrencyContext);
  if (context === undefined) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return context;
}

export function useReportingFx(): ReportingFx | null {
  return useCurrency().reportingFx;
}
