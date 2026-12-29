'use client';

import { useEffect } from 'react';
import { api } from '@/lib/api-client';
import { useSalon, useScopedSalonId } from '@/lib/salon-context';
import { format, startOfDay } from 'date-fns';
import { historyStartDate, readStoredHistoryMonths } from '@/lib/history-range';

/**
 * Warm API GET cache for common tabs after idle so the next navigation
 * often hits memory cache instead of waiting on the network.
 */
export function DashboardPrefetch() {
  const { salonReady, salonId, viewingAll } = useSalon();
  const scopedSalonId = useScopedSalonId();

  useEffect(() => {
    if (!salonReady) return;

    let cancelled = false;
    const run = () => {
      if (cancelled || typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const today = format(startOfDay(new Date()), 'yyyy-MM-dd');
      const historyStart = historyStartDate(readStoredHistoryMonths());
      // Fire sequentially so we don't saturate the browser's max concurrent HTTP connection limit
      // which would otherwise block Next.js navigation (RSC) requests and cause slow tab switching.
      const runPrefetch = async () => {
        if (cancelled) return;
        await api.services(scopedSalonId, true).catch(() => {});
        await api.professionals(scopedSalonId, true).catch(() => {});
        await api.categories(scopedSalonId).catch(() => {});
        await api.offers(scopedSalonId).catch(() => {});
        await api.appointmentsSummary({ from: historyStart, today }, scopedSalonId).catch(() => {});
        await api.appointments({ page: 1, pageSize: 100, from: today }, scopedSalonId).catch(() => {});
        await api.appointments({ page: 1, pageSize: 100, from: historyStart }, scopedSalonId).catch(() => {});
        await api.customers({ page: 1, pageSize: 100, includeCounts: '1' }, scopedSalonId).catch(() => {});
      };
      void runPrefetch();
    };

    const idle =
      typeof window.requestIdleCallback === 'function'
        ? window.requestIdleCallback(run, { timeout: 2500 })
        : window.setTimeout(run, 1200);

    return () => {
      cancelled = true;
      if (typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        (window as Window & { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(idle as number);
      } else {
        clearTimeout(idle as number);
      }
    };
  }, [salonReady, salonId, viewingAll, scopedSalonId]);

  return null;
}
