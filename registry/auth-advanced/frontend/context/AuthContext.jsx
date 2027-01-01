import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createClientAuthConfig } from '../config/authConfig.js';
import { applyNavigationSettings } from '../utils/navigation.js';
import { createHttpClient } from '../services/httpClient.js';
import { createAuthServices } from '../services/authService.js';
import { ThemeProvider } from './ThemeContext.jsx';
import { RouterAdapterProvider } from './RouterAdapterContext.jsx';

const AuthContext = createContext(/** @type {any} */ (null));

/**
 * @param {{ config?: any, navigationAdapter?: any, children?: any }} props
 */
export function AuthProvider({ config: userConfig = {}, navigationAdapter = null, children }) {
  const [status, setStatus] = useState('loading'); // 'loading' | 'authenticated' | 'unauthenticated'
  const [user, setUser] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [activeTenantId, setActiveTenantId] = useState(null);
  const [serverConfig, setServerConfig] = useState(null);
  const [configError, setConfigError] = useState(null);
  const initStarted = useRef(false);

  const baseClientConfig = useMemo(() => createClientAuthConfig(userConfig), [userConfig]);
  const clientConfig = useMemo(
    () => applyNavigationSettings(baseClientConfig, serverConfig, userConfig),
    [baseClientConfig, serverConfig, userConfig],
  );
  const http = useMemo(() => createHttpClient(clientConfig.apiBaseUrl), [clientConfig.apiBaseUrl]);
  const services = useMemo(() => createAuthServices(http), [http]);

  const restoreSession = useCallback(async () => {
    try {
      const cfg = await services.getConfig();
      setServerConfig(cfg);
      setConfigError(null);
    } catch (err) {
      setConfigError(err?.message || 'Unable to reach authentication server.');
    }

    try {
      const meData = await services.me();
      setUser(meData.user);
      setSessionId(meData.sessionId || null);
      setActiveTenantId(meData.activeTenantId || null);
      setStatus('authenticated');
    } catch {
      setUser(null);
      setSessionId(null);
      setActiveTenantId(null);
      setStatus('unauthenticated');
    }
  }, [services]);

  useEffect(() => {
    if (initStarted.current) return;
    initStarted.current = true;
    restoreSession();
  }, [restoreSession]);

  const refreshUser = useCallback(async () => {
    try {
      const meData = await services.me();
      setUser(meData.user);
      setSessionId(meData.sessionId || null);
      setActiveTenantId(meData.activeTenantId || null);
      setStatus('authenticated');
      return meData.user;
    } catch {
      setUser(null);
      setSessionId(null);
      setActiveTenantId(null);
      setStatus('unauthenticated');
      return null;
    }
  }, [services]);

  const setAuthenticatedUser = useCallback((nextUser) => {
    setUser(nextUser);
    setStatus(nextUser ? 'authenticated' : 'unauthenticated');
  }, []);

  const logout = useCallback(async () => {
    try {
      await services.logout();
    } catch (err) {
      if (err?.status !== 401) {
        throw err;
      }
    }
    setUser(null);
    setSessionId(null);
    setActiveTenantId(null);
    setStatus('unauthenticated');
  }, [services]);

  const t = useCallback(
    (key, fallback = '') => {
      const dict = clientConfig.labels?.[clientConfig.language] || clientConfig.labels?.en || {};
      return dict[key] || fallback || key;
    },
    [clientConfig],
  );

  const value = useMemo(
    () => ({
      status,
      isLoading: status === 'loading',
      isAuthenticated: status === 'authenticated',
      user,
      sessionId,
      activeTenantId,
      setActiveTenantId,
      serverConfig,
      configError,
      features: serverConfig?.features || {},
      clientConfig,
      services,
      t,
      restoreSession,
      refreshUser,
      setAuthenticatedUser,
      logout,
    }),
    [
      status,
      user,
      sessionId,
      activeTenantId,
      serverConfig,
      configError,
      clientConfig,
      services,
      t,
      restoreSession,
      refreshUser,
      setAuthenticatedUser,
      logout,
    ],
  );

  return (
    <RouterAdapterProvider adapter={navigationAdapter}>
      <ThemeProvider initialTheme={clientConfig.theme}>
        <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
      </ThemeProvider>
    </RouterAdapterProvider>
  );
}

/** @returns {any} */
export function useAuthContext() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider.');
  return ctx;
}
