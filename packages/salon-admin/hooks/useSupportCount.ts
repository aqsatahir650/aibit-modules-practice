'use client';

import { useEffect, useState } from 'react';
import { api, isEventsConnected, subscribeEvents } from '@/lib/api-client';
import { useScopedSalonId } from '@/lib/salon-context';

const CACHE_KEY = 'support_count';

function readCachedCount() {
  if (typeof window === 'undefined') return 0;
  const cached = localStorage.getItem(CACHE_KEY);
  const parsed = cached ? parseInt(cached, 10) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

type Listener = (count: number) => void;
const listeners = new Set<Listener>();
let activeSalonId: string | undefined;
let stopSync: (() => void) | null = null;
let inflight: Promise<void> | null = null;
let latestCount = 0;

function publish(count: number) {
  latestCount = count;
  if (typeof window !== 'undefined') {
    localStorage.setItem(CACHE_KEY, String(count));
  }
  listeners.forEach((listener) => listener(count));
}

async function fetchCount(salonId?: string) {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const data = await api.supportCount(salonId);
      const count = Number(data?.openCount ?? 0);
      publish(Number.isFinite(count) ? count : 0);
    } catch {
      /* badge refresh is background-only */
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function ensureSync(salonId?: string) {
  if (stopSync && activeSalonId === salonId) return;
  stopSync?.();
  activeSalonId = salonId;

  let poll: ReturnType<typeof setInterval> | null = null;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  void fetchCount(salonId);

  const unsubscribe = subscribeEvents((type) => {
    if (type === 'ready' || type === 'connected') {
      if (poll) {
        clearInterval(poll);
        poll = null;
      }
      return;
    }
    if (type === 'support.changed' || type === 'admin_notification.created') {
      void fetchCount(salonId);
    }
  });

  fallbackTimer = setTimeout(() => {
    if (disposed || isEventsConnected() || poll) return;
    poll = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchCount(salonId);
    }, 60_000);
  }, 12_000);

  const onLocal = () => {
    void fetchCount(salonId);
  };
  const onVisible = () => {
    if (!document.hidden) void fetchCount(salonId);
  };

  window.addEventListener('support-count-refresh', onLocal);
  document.addEventListener('visibilitychange', onVisible);

  stopSync = () => {
    disposed = true;
    unsubscribe();
    if (poll) clearInterval(poll);
    if (fallbackTimer) clearTimeout(fallbackTimer);
    window.removeEventListener('support-count-refresh', onLocal);
    document.removeEventListener('visibilitychange', onVisible);
    stopSync = null;
  };
}

export function useSupportCount() {
  const scopedSalonId = useScopedSalonId();
  const [count, setCount] = useState(readCachedCount);

  useEffect(() => {
    const listener: Listener = (next) => setCount(next);
    listeners.add(listener);
    ensureSync(scopedSalonId);
    setCount(latestCount || readCachedCount());
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) stopSync?.();
    };
  }, [scopedSalonId]);

  return count;
}
