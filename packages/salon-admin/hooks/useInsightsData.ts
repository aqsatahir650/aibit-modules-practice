'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { subscribeEvents } from '@/lib/api-client';
import { useCurrency } from '@/lib/currency-context';
import { useSalon, useScopedQuery } from '@/lib/salon-context';
import { computeInsights, getPeriodRange, getPreviousPeriodRange } from '@/lib/insights/compute';
import { addDays, format, subDays, subMonths } from 'date-fns';
import { fetchInsightsDataset } from '@/lib/insights/fetch';
import { getPageSnapshot, pageSnapshotKey, setPageSnapshot } from '@/lib/page-snapshot-cache';
import type {
  InsightsComputed,
  InsightsDataset,
  InsightsFilters,
  InsightsPeriod,
} from '@/lib/insights/types';

const LIVE_EVENTS = new Set([
  'catalog.changed',
  'support.changed',
  'notification.created',
  'admin_notification.created',
]);

export function useInsightsData(period: InsightsPeriod, filters: InsightsFilters) {
  const { salonReady, salonId, viewingAll, salons } = useSalon();
  const withSalon = useScopedQuery();
  const { convertFromUSD, formatCurrency, reportingFx } = useCurrency();
  // v3: true all-history fetch (no 365-day cut) + exhaustive pagination.
  const snapKey = pageSnapshotKey('insights-dataset-v4', viewingAll ? undefined : salonId);
  const initialSnap = getPageSnapshot<InsightsDataset>(snapKey);
  const [dataset, setDataset] = useState<InsightsDataset | null>(() => initialSnap || null);
  const [loading, setLoading] = useState(() => !initialSnap);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(() => (initialSnap ? Date.now() : null));
  const [live, setLive] = useState(false);
  const requestIdRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasDatasetRef = useRef(Boolean(initialSnap));
  const loadRef = useRef<(opts?: { soft?: boolean }) => Promise<void>>(async () => undefined);

  const salonNameById = useMemo(
    () => Object.fromEntries(salons.map((salon) => [salon.id, salon.name])),
    [salons]
  );

  const formatMoney = useCallback(
    (amount: number) => formatCurrency(convertFromUSD(amount)),
    [convertFromUSD, formatCurrency]
  );

  const load = useCallback(
    async (opts?: { soft?: boolean }) => {
      if (!salonReady) return;
      const soft = Boolean(opts?.soft && hasDatasetRef.current) || hasDatasetRef.current;
      const requestId = ++requestIdRef.current;
      if (soft) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        // Do not wipe global GET cache — that made other admin tabs feel slow after visiting Insights
        const now = new Date();
        const range = getPeriodRange(period, now, filters);
        const previous = getPreviousPeriodRange(period, now, filters);
        const fromDate = period === 'all'
          ? subMonths(now, 24)
          : previous?.start && range?.start
            ? new Date(Math.min(previous.start.getTime(), range.start.getTime(), subDays(now, 180).getTime()))
            : subDays(now, 180);
        const rangeEnd = range?.end && range.end.getTime() > now.getTime() ? range.end : now;
        const toDate = period === 'all' ? addDays(now, 365) : rangeEnd;
        const next = await fetchInsightsDataset(withSalon, viewingAll ? undefined : salonId || undefined, {
          from: format(fromDate, 'yyyy-MM-dd'),
          to: format(toDate, 'yyyy-MM-dd'),
        });
        if (requestId !== requestIdRef.current) return;
        hasDatasetRef.current = true;
        setDataset(next);
        setPageSnapshot(snapKey, next);
        setLastUpdatedAt(Date.now());
      } catch (err: any) {
        if (requestId !== requestIdRef.current) return;
        console.error('Failed to load insights', err);
        setError(err?.message || 'Failed to load insights');
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [salonReady, withSalon, salonId, viewingAll, snapKey, period, filters]
  );

  loadRef.current = load;

  useEffect(() => {
    void load({ soft: hasDatasetRef.current });
  }, [load]);

  useEffect(() => {
    const scheduleReload = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        void loadRef.current({ soft: true });
      }, 800);
    };

    const unsubscribe = subscribeEvents((type) => {
      if (type === 'connected' || type === 'ready') {
        setLive(true);
        return;
      }
      if (!LIVE_EVENTS.has(type)) return;
      setLive(true);
      scheduleReload();
    });

    const poll = setInterval(() => {
      void loadRef.current({ soft: true });
    }, 60_000);

    return () => {
      unsubscribe();
      clearInterval(poll);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const data = useMemo<InsightsComputed | null>(() => {
    if (!dataset) return null;
    return computeInsights(dataset, period, formatMoney, salonNameById, filters, reportingFx);
  }, [dataset, filters, formatMoney, period, salonNameById, reportingFx]);

  return {
    data,
    loading,
    refreshing,
    error,
    reload: () => load({ soft: hasDatasetRef.current }),
    salons,
    live,
    lastUpdatedAt,
  };
}
