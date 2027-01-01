'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import tokens from '../styles/tokens.module.css';
import common from '../styles/common.module.css';
import { RouterAdapterProvider } from '../adapters/RouterAdapterContext.jsx';
import { resolveBookingEnv } from '../adapters/envAdapter.js';
import { createBookingAuthAdapter } from '../adapters/authAdapter.js';
import { createBookingApiClient } from '../services/bookingApiClient.js';
import { OverlayThemeProvider } from '../components/ui/OverlayPortal.jsx';

const BookingContext = createContext(null);

/**
 * @param {{
 *   children: any,
 *   apiBaseUrl?: string,
 *   routerAdapter?: any,
 *   authAdapter?: any,
 *   initialTheme?: 'light' | 'dark',
 *   themeTokens?: Record<string, string> | null,
 *   routes?: Record<string, string>,
 * }} props
 */
export function BookingProvider({
  children,
  apiBaseUrl,
  routerAdapter,
  authAdapter,
  initialTheme = 'light',
  themeTokens = null,
  routes = {
    book: '/',
    myBookings: '/bookings',
    staff: '/staff',
    admin: '/admin',
  },
}) {
  const env = resolveBookingEnv({ apiBaseUrl });
  const auth = useMemo(() => createBookingAuthAdapter(authAdapter || {}), [authAdapter]);
  const api = useMemo(
    () =>
      createBookingApiClient({
        apiBaseUrl: env.apiBaseUrl,
        getHeaders: () => auth.getHeaders(),
      }),
    [env.apiBaseUrl, auth]
  );

  const [theme, setTheme] = useState(initialTheme);
  const [config, setConfig] = useState(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState(null);
  const [configErrorStatus, setConfigErrorStatus] = useState(null);
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((message, type = 'info') => {
    const id = `${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const refreshConfig = useCallback(async (params = {}) => {
    const silent = Boolean(params?.silent);
    if (!silent) {
      setLoadingConfig(true);
      setConfigError(null);
      setConfigErrorStatus(null);
    }
    try {
      const data = await api.getPublicConfig({
        branchId: params?.branchId,
        presetKey: params?.presetKey,
      });
      setConfig(data);
    } catch (err) {
      setConfigError(err.message);
      setConfigErrorStatus(err.status || null);
    } finally {
      if (!silent) setLoadingConfig(false);
    }
  }, [api]);

  useEffect(() => {
    refreshConfig();
  }, [refreshConfig]);

  useEffect(() => {
    setTheme(initialTheme);
  }, [initialTheme]);

  const inlineThemeStyle = useMemo(() => {
    const style = {};
    const bt = config?.brandingTheme?.tokens_json || config?.brandingTheme?.tokens || config?.brandingTheme || null;
    const isHex = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
    if (bt && typeof bt === 'object') {
      const c = bt.colors || {};
      const ty = bt.typography || {};
      const ap = bt.appearance || {};
      if (isHex(c.primary)) style['--ub-primary'] = c.primary;
      if (isHex(c.secondary)) style['--ub-secondary'] = c.secondary;
      if (isHex(c.accent)) style['--ub-accent'] = c.accent;
      if (isHex(c.success)) style['--ub-success'] = c.success;
      if (isHex(c.warning)) style['--ub-warning'] = c.warning;
      if (isHex(c.error)) style['--ub-danger'] = c.error;
      // Only override surface/bg/text/border when active theme mode matches branding mode
      // so the user's light/dark toggle remains visually legible.
      if (!bt.mode || bt.mode === 'system' || bt.mode === theme) {
        if (isHex(c.background)) style['--ub-bg'] = c.background;
        if (isHex(c.surface)) style['--ub-surface'] = c.surface;
        if (isHex(c.text)) style['--ub-text'] = c.text;
        if (isHex(c.mutedText)) style['--ub-text-muted'] = c.mutedText;
        if (isHex(c.border)) style['--ub-border'] = c.border;
      }
      if (typeof ty.fontFamily === 'string' && !/[<>]/.test(ty.fontFamily)) {
        style['--ub-font-body'] = ty.fontFamily;
      }
      if (typeof ty.headingFamily === 'string' && !/[<>]/.test(ty.headingFamily)) {
        style['--ub-font-display'] = ty.headingFamily;
      }
      if (Number.isFinite(Number(ap.buttonRadiusPx))) {
        style['--ub-radius-sm'] = `${Math.max(0, Math.min(28, Number(ap.buttonRadiusPx)))}px`;
      }
      if (Number.isFinite(Number(ap.cardRadiusPx))) {
        style['--ub-radius-md'] = `${Math.max(0, Math.min(28, Number(ap.cardRadiusPx)))}px`;
      }
      if (Number.isFinite(Number(ap.inputRadiusPx))) {
        style['--ub-input-radius'] = `${Math.max(0, Math.min(24, Number(ap.inputRadiusPx)))}px`;
      }
    }
    if (themeTokens) {
      if (themeTokens.primaryColor) style['--ub-primary'] = themeTokens.primaryColor;
      if (themeTokens.accentColor) style['--ub-accent'] = themeTokens.accentColor;
      if (themeTokens.radiusMd) style['--ub-radius-md'] = themeTokens.radiusMd;
    }
    return Object.keys(style).length > 0 ? style : undefined;
  }, [themeTokens, config?.brandingTheme, theme]);

  const value = useMemo(
    () => ({
      api,
      apiBaseUrl: env.apiBaseUrl,
      auth,
      config,
      loadingConfig,
      configError,
      configErrorStatus,
      refreshConfig,
      theme,
      setTheme,
      notify,
      routes,
    }),
    [api, env.apiBaseUrl, auth, config, loadingConfig, configError, configErrorStatus, refreshConfig, theme, notify, routes]
  );

  return (
    <RouterAdapterProvider adapter={routerAdapter}>
      <BookingContext.Provider value={value}>
        <OverlayThemeProvider theme={theme} themeStyle={inlineThemeStyle}>
          <div className={tokens.ubRoot} data-ub-theme={theme} style={inlineThemeStyle}>
            {children}
          {toasts.length > 0 && (
            <div className={common.toastStack} role="status" aria-live="polite">
              {toasts.map((t) => (
                <div
                  key={t.id}
                  className={`${common.toast} ${
                    t.type === 'error' ? common.toastError : t.type === 'success' ? common.toastSuccess : ''
                  }`}
                >
                  {t.message}
                </div>
              ))}
            </div>
          )}
          </div>
        </OverlayThemeProvider>
      </BookingContext.Provider>
    </RouterAdapterProvider>
  );
}

export function useBookingContext() {
  const ctx = useContext(BookingContext);
  if (!ctx) throw new Error('useBookingContext must be used inside <BookingProvider>.');
  return ctx;
}
