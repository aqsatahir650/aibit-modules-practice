import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import defaultConfig from '../../../config/default.config.json';
import defaultTheme from '../../../config/default.theme.json';
import { validateFrontendFeatures } from '../../feature-registry.js';
import { createBookingApiClient } from '../api/bookingApiClient.js';
import { deepMergeTheme, themeToCssVariables } from '../theme/themeEngine.js';

const BookingContext = createContext(null);
const EMPTY_OBJECT = Object.freeze({});
const EMPTY_ARRAY = Object.freeze([]);

function deepMergeConfig(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = deepMergeConfig(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function BookingProvider({
  children,
  apiClient: injectedApiClient = null,
  apiBaseUrl = null,
  config: propConfig = EMPTY_OBJECT,
  features: propFeatures = null,
  theme: propTheme = null,
  labels: propLabels = null,
  components: propComponents = EMPTY_OBJECT,
  permissions = EMPTY_ARRAY,
  className = '',
  style = EMPTY_OBJECT,
}) {
  const apiClient = useMemo(() => {
    if (injectedApiClient) {
        return injectedApiClient;
    }

    if (!apiBaseUrl) {
        throw new Error(
            'BookingProvider requires an apiBaseUrl or an injected apiClient.'
        );
    }

    return createBookingApiClient({
        baseURL: apiBaseUrl
    });

}, [injectedApiClient, apiBaseUrl]);

  const [config, setConfig] = useState(() =>
    deepMergeConfig(defaultConfig, {
      ...propConfig,
      ...(propFeatures ? { features: propFeatures } : {}),
      ...(propLabels ? { labels: propLabels } : {}),
    })
  );
  const [theme, setTheme] = useState(() => deepMergeTheme(defaultTheme, propTheme || {}));
  const [toasts, setToasts] = useState([]);
  const [configLoading, setConfigLoading] = useState(false);
  const [apiError, setApiError] = useState(null);

  const notify = useCallback((message, type = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const refreshConfigAndTheme = useCallback(async () => {
    setConfigLoading(true);
    setApiError(null);
    try {
      const [cfgRes, thmRes] = await Promise.all([apiClient.get('/config'), apiClient.get('/theme')]);
      const remoteCfg = cfgRes?.data?.data || {};
      const remoteThm = thmRes?.data?.data || {};
      setConfig((prev) =>
        deepMergeConfig(prev, {
          ...remoteCfg,
          ...(propFeatures ? { features: { ...(remoteCfg.features || {}), ...propFeatures } } : {}),
          ...(propLabels ? { labels: { ...(remoteCfg.labels || {}), ...propLabels } } : {}),
        })
      );
      if (!propTheme) {
        setTheme(deepMergeTheme(defaultTheme, remoteThm));
      }
    } catch (err) {
      setApiError(err?.message || 'Unable to load booking configuration from API.');
    } finally {
      setConfigLoading(false);
    }
  }, [apiClient, propFeatures, propLabels, propTheme]);

  useEffect(() => {
    refreshConfigAndTheme();
  }, [refreshConfigAndTheme]);

  // Keep prop overrides reactive
  useEffect(() => {
    if (propTheme) setTheme(deepMergeTheme(defaultTheme, propTheme));
  }, [propTheme]);

  useEffect(() => {
    if (propFeatures || propLabels || propConfig) {
      setConfig((prev) =>
        deepMergeConfig(prev, {
          ...propConfig,
          ...(propFeatures ? { features: propFeatures } : {}),
          ...(propLabels ? { labels: propLabels } : {}),
        })
      );
    }
  }, [propConfig, propFeatures, propLabels]);

  const features = useMemo(() => validateFrontendFeatures(config.features || {}), [config.features]);
  const cssVars = useMemo(() => themeToCssVariables(theme), [theme]);
  const labels = config.labels || defaultConfig.labels;
  const regional = config.regional || defaultConfig.regional;

  const isFeatureEnabled = useCallback((id) => Boolean(features[id]), [features]);

  const updateRuntimeConfig = useCallback(
    async (patch) => {
      const next = deepMergeConfig(config, patch);
      setConfig(next);
      try {
        const res = await apiClient.put('/settings', patch);
        if (res?.data?.data) setConfig(deepMergeConfig(defaultConfig, res.data.data));
        notify('Settings saved', 'success');
      } catch (err) {
        notify(err.message || 'Failed to save settings', 'error');
        throw err;
      }
    },
    [apiClient, config, notify]
  );

  const updateRuntimeTheme = useCallback(
    async (nextThemePatch, persist = false) => {
      const merged = deepMergeTheme(theme, nextThemePatch);
      setTheme(merged);
      if (persist) {
        try {
          const res = await apiClient.put('/theme', merged);
          if (res?.data?.data) setTheme(deepMergeTheme(defaultTheme, res.data.data));
          notify('Theme saved', 'success');
        } catch (err) {
          notify(err.message || 'Failed to save theme', 'error');
          throw err;
        }
      }
    },
    [apiClient, notify, theme]
  );

  const resetRuntimeTheme = useCallback(async () => {
    try {
      const res = await apiClient.post('/theme/reset');
      setTheme(deepMergeTheme(defaultTheme, res?.data?.data || defaultTheme));
      notify('Theme reset to default', 'info');
    } catch (err) {
      notify(err.message || 'Failed to reset theme', 'error');
    }
  }, [apiClient, notify]);

  const value = useMemo(
    () => ({
        apiClient,
        config,
      setConfig,
      features,
      isFeatureEnabled,
      theme,
      setTheme,
      labels,
      regional,
      components: propComponents,
      permissions,
      configLoading,
      apiError,
      refreshConfigAndTheme,
      updateRuntimeConfig,
      updateRuntimeTheme,
      resetRuntimeTheme,
      notify,
    }),
    [
      apiClient, config, features,
      isFeatureEnabled, theme, labels, regional, propComponents, permissions,
      configLoading, apiError, refreshConfigAndTheme, updateRuntimeConfig,
      updateRuntimeTheme, resetRuntimeTheme, notify,
  ]
  );

  const isDark = theme.mode === 'dark';

  return (
    <BookingContext.Provider value={value}>
      <div
        className={`aibit-booking ${isDark ? 'dark' : ''} ${className}`}
        dir={regional.direction || 'ltr'}
        style={{
          ...cssVars,
          ...style,
          backgroundColor: 'var(--booking-background)',
          color: 'var(--booking-text)',
          fontFamily: 'var(--booking-font-family)',
          fontSize: 'var(--booking-font-size)',
          lineHeight: 'var(--booking-line-height)',
        }}
      >
        {children}
        {toasts.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm"
          >
            {toasts.map((t) => (
              <div
                key={t.id}
                className="px-4 py-3 text-sm font-medium border shadow-lg transition-all"
                style={{
                  backgroundColor: 'var(--booking-surface)',
                  color: 'var(--booking-text)',
                  borderColor:
                    t.type === 'error'
                      ? 'var(--booking-danger)'
                      : t.type === 'success'
                        ? 'var(--booking-success)'
                        : 'var(--booking-border)',
                  borderRadius: 'var(--booking-card-radius)',
                  boxShadow: 'var(--booking-modal-shadow)',
                }}
              >
                {t.message}
              </div>
            ))}
          </div>
        )}
      </div>
    </BookingContext.Provider>
  );
}

export function useBookingContext() {
  const ctx = useContext(BookingContext);
  if (!ctx) {
    throw new Error('useBookingContext must be used inside a <BookingProvider>.');
  }
  return ctx;
}
