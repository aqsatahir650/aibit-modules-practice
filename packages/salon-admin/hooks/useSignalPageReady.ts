'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { signalPageReady } from '@/lib/page-transition';

/**
 * Tell the dashboard shell the current page has finished its initial load
 * so the full-screen PreparingDashboard overlay can dismiss.
 *
 * A short grace period avoids racing pages that set loading=true in a
 * following effect on the same navigation.
 *
 * @param resetKey Optional key (e.g. insights ?view=) so query-only
 *                 navigations also re-arm the ready signal.
 */
export function useSignalPageReady(ready: boolean, resetKey?: string) {
  const pathname = usePathname();
  const key = resetKey ?? pathname;
  const seenNotReady = useRef(false);

  useEffect(() => {
    seenNotReady.current = false;
  }, [key]);

  useEffect(() => {
    if (!ready) {
      seenNotReady.current = true;
      return;
    }

    const delayMs = seenNotReady.current ? 0 : 120;
    const timer = window.setTimeout(() => {
      signalPageReady();
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [ready, key]);
}
