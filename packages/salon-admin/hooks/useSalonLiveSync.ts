'use client';

import { useEffect, useRef } from 'react';
import { isEventsConnected, subscribeEvents } from '@/lib/api-client';
import { useSalon } from '@/lib/salon-context';

export type SalonLiveTable = 'appointments' | 'appointment_payments';

export type SalonLiveEvent = {
  table: SalonLiveTable;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  /** Row id from the changed table */
  id: string | null;
  /** Always the related appointment id when known */
  appointmentId: string | null;
  salonId: string | null;
};

export const SALON_DATA_CHANGED_EVENT = 'salon-data-changed';

/** Local signal after admin create/adjust — coalesces with realtime via the same debounce. */
export function notifySalonDataChanged() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SALON_DATA_CHANGED_EVENT));
}

type Options = {
  enabled?: boolean;
  tables?: SalonLiveTable[];
  /** Called once after debounce with the batched events (empty for manual/visibility kicks). */
  onEvents: (events: SalonLiveEvent[]) => void;
  debounceMs?: number;
  /** Rare fallback poll only if realtime never connects (ms). Default 3 minutes. */
  fallbackPollMs?: number;
};

/**
 * Live salon data sync via EventSource, with polling fallback.
 * Debounces bursts into one callback.
 */
export function useSalonLiveSync({
  enabled = true,
  tables = ['appointments', 'appointment_payments'],
  onEvents,
  debounceMs = 600,
  fallbackPollMs = 180_000,
}: Options) {
  const { salonId, viewingAll, salonReady } = useSalon();
  const onEventsRef = useRef(onEvents);
  onEventsRef.current = onEvents;

  const pendingRef = useRef<SalonLiveEvent[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFlushRef = useRef(0);

  useEffect(() => {
    if (!enabled || !salonReady) return;

    const scopedSalonId = !viewingAll && salonId ? salonId : null;
    let pollInterval: ReturnType<typeof setInterval> | null = null;
    let subscribed = false;
    let disposed = false;

    const clearTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const flush = () => {
      clearTimer();
      const batch = pendingRef.current;
      pendingRef.current = [];
      lastFlushRef.current = Date.now();
      onEventsRef.current(batch);
    };

    const scheduleFlush = () => {
      clearTimer();
      timerRef.current = setTimeout(flush, debounceMs);
    };

    const kick = () => {
      pendingRef.current.push({
        table: tables[0] || 'appointments',
        eventType: 'UPDATE',
        id: null,
        appointmentId: null,
        salonId: scopedSalonId,
      });
      scheduleFlush();
    };

    const startFallbackPoll = () => {
      if (pollInterval || disposed) return;
      pollInterval = setInterval(() => {
        if (document.hidden) return;
        kick();
      }, fallbackPollMs);
    };

    const stopFallbackPoll = () => {
      if (!pollInterval) return;
      clearInterval(pollInterval);
      pollInterval = null;
    };

    const unsubscribe = subscribeEvents((type) => {
      if (type === 'ready' || type === 'connected') {
        subscribed = true;
        stopFallbackPoll();
        return;
      }
      kick();
    });

    const fallbackTimer = window.setTimeout(() => {
      if (!disposed && !subscribed && !isEventsConnected()) startFallbackPoll();
    }, 12_000);

    const onVisible = () => {
      if (document.hidden) return;
      if (Date.now() - lastFlushRef.current < 15_000) return;
      kick();
    };

    const onManual = () => {
      kick();
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(SALON_DATA_CHANGED_EVENT, onManual);

    return () => {
      disposed = true;
      clearTimer();
      stopFallbackPoll();
      window.clearTimeout(fallbackTimer);
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(SALON_DATA_CHANGED_EVENT, onManual);
    };
  }, [enabled, salonReady, salonId, viewingAll, debounceMs, fallbackPollMs, tables.join('|')]);
}
