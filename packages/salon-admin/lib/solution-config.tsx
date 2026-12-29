'use client';

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

import { API_URL } from '@/lib/api-url';

const REQUIRED_FEATURES = new Set([
  'salon.runtime',
  'salon.auth.customer',
  'salon.auth.admin',
  'salon.branch.core',
  'salon.catalog',
  'salon.professionals',
  'salon.booking',
  'salon.payments.cash',
  'salon.policies',
]);

type FeatureState = { enabled?: boolean; available?: boolean };
type SolutionConfig = {
  business?: {
    businessName?: string;
    branchMode?: 'single' | 'multi';
    websiteTitle?: string;
    faviconUrl?: string | null;
    logoUrl?: string | null;
    defaultSalonId?: string | null;
  };
  features?: Record<string, FeatureState>;
};

const SolutionConfigContext = createContext<{
  config: SolutionConfig;
  ready: boolean;
  isEnabled: (id: string) => boolean;
  branchMode: 'single' | 'multi';
}>({
  config: {},
  ready: false,
  isEnabled: (id: string) => REQUIRED_FEATURES.has(id),
  branchMode: 'single',
});

export function SolutionConfigProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<SolutionConfig>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    fetch(`${API_URL}/api/v1/solution/config`)
      .then((res) => res.json())
      .then((payload) => {
        if (payload?.data) setConfig(payload.data);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    const name = config.business?.businessName?.trim();
    if (name) document.title = `${name} Admin`;
    const favicon = config.business?.faviconUrl;
    if (favicon) {
      let link = document.querySelector("link[rel='icon']") as HTMLLinkElement | null;
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = favicon;
    }
  }, [config.business?.businessName, config.business?.faviconUrl]);

  const value = useMemo(() => {
    const isEnabled = (id: string) => {
      const state = config.features?.[id];
      if (!state) return REQUIRED_FEATURES.has(id);
      return state.enabled !== false;
    };
    const branchMode: 'single' | 'multi' =
      !ready || config.business?.branchMode === 'single' || !isEnabled('salon.multibranch') ? 'single' : 'multi';
    return { config, ready, isEnabled, branchMode };
  }, [config, ready]);

  return <SolutionConfigContext.Provider value={value}>{children}</SolutionConfigContext.Provider>;
}

export function useSolutionConfig() {
  return useContext(SolutionConfigContext);
}
