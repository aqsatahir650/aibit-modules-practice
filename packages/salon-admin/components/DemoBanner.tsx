'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { exitDemoMode, isDemoMode, DEMO_MODE_CHANGE_EVENT, teardownDemoReadSession } from '@/lib/demo';

export function DemoBanner() {
  const router = useRouter();
  const bannerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const sync = () => setVisible(isDemoMode());
    sync();
    window.addEventListener(DEMO_MODE_CHANGE_EVENT, sync);
    return () => window.removeEventListener(DEMO_MODE_CHANGE_EVENT, sync);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('demo-mode-active', visible);

    const root = document.documentElement;

    if (!visible) {
      root.style.setProperty('--demo-banner-height', '0px');
      return () => document.body.classList.remove('demo-mode-active');
    }

    const el = bannerRef.current;
    if (!el) return () => document.body.classList.remove('demo-mode-active');

    const updateHeight = () => {
      root.style.setProperty('--demo-banner-height', `${el.offsetHeight}px`);
    };

    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);

    return () => {
      observer.disconnect();
      root.style.setProperty('--demo-banner-height', '0px');
      document.body.classList.remove('demo-mode-active');
    };
  }, [visible]);

  if (!visible) return null;

  async function handleExit() {
    await teardownDemoReadSession();
    exitDemoMode();
    router.replace('/login');
  }

  return (
    <div
      ref={bannerRef}
      className="demo-banner sticky top-0 left-0 right-0 z-[100] flex flex-wrap items-center justify-center gap-2 sm:gap-3 bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950 shadow-md"
      role="status"
      aria-live="polite"
    >
      <span className="text-center">
        You are in demo mode — CRUD stays in local JSON for this session only (not MySQL/Stripe). Exit clears it.
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-7 shrink-0 border-amber-800 bg-amber-50 text-amber-950 hover:bg-amber-100"
        onClick={handleExit}
      >
        Exit demo
      </Button>
    </div>
  );
}
