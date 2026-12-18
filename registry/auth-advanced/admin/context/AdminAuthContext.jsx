import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createAdminConfig } from '../config/adminConfig.js';
import { createAdminHttpClient } from '../services/adminHttpClient.js';
import { createAdminServices } from '../services/adminService.js';
import { AdminThemeProvider } from './AdminThemeContext.jsx';

const AdminAuthContext = createContext(/** @type {any} */ (null));

/**
 * Independent Administrative Auth Provider.
 * Can be mounted in a separate Next.js/React admin panel pointing to a shared or dedicated admin backend,
 * OR co-located inside a unified customer+admin application with independent admin theme/branding.
 * @param {{ config?: any, tenantId?: string | null, children?: any }} props
 */
export function AuthAdminProvider({ config: userConfig = {}, tenantId: controlledTenantId = undefined, children }) {
  const adminConfig = useMemo(() => createAdminConfig(userConfig), [userConfig]);
  const [internalTenantId, setInternalTenantId] = useState(adminConfig.tenantId || null);
  const effectiveTenantId = controlledTenantId !== undefined ? controlledTenantId : internalTenantId;
  const tenantRef = useRef(effectiveTenantId);
  tenantRef.current = effectiveTenantId;

  const http = useMemo(
    () =>
      createAdminHttpClient({
        adminApiBaseUrl: adminConfig.adminApiBaseUrl,
        getAccessToken: adminConfig.getAccessToken,
        getTenantId: () => tenantRef.current,
      }),
    [adminConfig.adminApiBaseUrl, adminConfig.getAccessToken],
  );

  const services = useMemo(() => createAdminServices(http), [http]);

  const [status, setStatus] = useState('loading'); // 'loading' | 'authenticated' | 'unauthorized' | 'unauthenticated'
  const [user, setUser] = useState(null);
  const [serverConfig, setServerConfig] = useState(null);
  const [configError, setConfigError] = useState(null);
  const initRef = useRef(false);

  const refreshAdminSession = useCallback(async () => {
    try {
      const cfg = await services.getAdminConfig();
      setServerConfig(cfg);
      setConfigError(null);
    } catch (err) {
      setConfigError(err?.message || 'Unable to reach administrative authentication server.');
    }

    try {
      const meData = await services.getAdminMe();
      setUser(meData.user || null);
      setStatus(meData.user ? 'authenticated' : 'unauthenticated');
      return meData.user || null;
    } catch (err) {
      setUser(null);
      setStatus(err?.status === 403 ? 'unauthorized' : 'unauthenticated');
      return null;
    }
  }, [services]);

  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    refreshAdminSession();
  }, [refreshAdminSession]);

  const features = useMemo(
    () => adminConfig.features || serverConfig?.features || {},
    [adminConfig.features, serverConfig],
  );

  const value = useMemo(
    () => ({
      status,
      isLoading: status === 'loading',
      isAuthenticated: status === 'authenticated',
      isUnauthorized: status === 'unauthorized',
      user,
      tenantId: effectiveTenantId,
      setTenantId: setInternalTenantId,
      serverConfig,
      configError,
      features,
      adminConfig,
      services,
      refreshAdminSession,
    }),
    [
      status,
      user,
      effectiveTenantId,
      serverConfig,
      configError,
      features,
      adminConfig,
      services,
      refreshAdminSession,
    ],
  );

  return (
    <AdminThemeProvider initialTheme={adminConfig.theme}>
      <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>
    </AdminThemeProvider>
  );
}

/** @returns {any} */
export function useAuthAdminContext() {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAuthAdmin must be used inside AuthAdminProvider.');
  return ctx;
}
