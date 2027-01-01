'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import {
  DEMO_CAMPAIGN_ENABLED,
  syncDemoModeFromUrl,
  isDemoMode,
  bootstrapDemoReadSession,
  ensureDemoQueryInUrl,
} from '@/lib/demo';

export function DemoModeBootstrap() {
  const pathname = usePathname();

  useEffect(() => {
    if (!DEMO_CAMPAIGN_ENABLED) return;
    syncDemoModeFromUrl();
    if (isDemoMode()) {
      ensureDemoQueryInUrl();
      void bootstrapDemoReadSession();
    }
  }, [pathname]);

  return null;
}
