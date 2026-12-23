import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DEFAULT_ADMIN_THEME } from '../config/adminConfig.js';
import styles from '../styles/admin.module.css';

const AdminThemeContext = createContext(/** @type {any} */ (null));

/**
 * @param {{ initialTheme?: any, children?: any }} props
 */
export function AdminThemeProvider({ initialTheme = DEFAULT_ADMIN_THEME, children }) {
  const [theme, setThemeState] = useState(() => ({
    ...DEFAULT_ADMIN_THEME,
    ...(initialTheme || {}),
    tokens: { ...DEFAULT_ADMIN_THEME.tokens, ...(initialTheme?.tokens || {}) },
  }));
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    if (!initialTheme) return;
    setThemeState((prev) => ({
      ...prev,
      ...initialTheme,
      tokens: { ...(prev.tokens || {}), ...(initialTheme.tokens || {}) },
    }));
  }, [initialTheme]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(mq.matches);
    const onChange = (event) => setSystemDark(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const setAdminTheme = useCallback((patch) => {
    setThemeState((prev) => ({
      ...prev,
      ...patch,
      tokens: { ...(prev.tokens || {}), ...(patch?.tokens || {}) },
    }));
  }, []);

  const resolvedMode = useMemo(() => {
    if (theme.mode === 'system') {
      return systemDark ? 'dark' : 'light';
    }
    return theme.mode === 'dark' ? 'dark' : 'light';
  }, [theme.mode, systemDark]);

  const value = useMemo(
    () => ({ theme, resolvedMode, setAdminTheme }),
    [theme, resolvedMode, setAdminTheme],
  );

  return (
    <AdminThemeContext.Provider value={value}>
      <div
        className={styles.uaAdminRoot}
        data-ua-admin-theme={resolvedMode}
        dir={theme.dir || 'ltr'}
        style={theme.tokens || undefined}
      >
        {children}
      </div>
    </AdminThemeContext.Provider>
  );
}

/** @returns {any} */
export function useAdminThemeContext() {
  const ctx = useContext(AdminThemeContext);
  if (!ctx) throw new Error('useAdminTheme must be used inside AdminThemeProvider or AuthAdminProvider.');
  return ctx;
}
