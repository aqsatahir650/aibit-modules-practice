import React, { createContext, useContext, useMemo, useState, useEffect } from 'react';
import styles from '../styles/auth.module.css';

const ThemeContext = createContext(/** @type {any} */ (null));

/** @param {{ initialTheme?: any, children?: any }} props */
export function ThemeProvider({ initialTheme = {}, children }) {
  const [theme, setTheme] = useState(initialTheme);
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(mq.matches);
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedMode = theme.mode === 'system' ? (systemDark ? 'dark' : 'light') : (theme.mode || 'light');

  const inlineStyle = useMemo(() => {
    const vars = {};
    for (const [key, value] of Object.entries(theme.tokens || {})) {
      if (value !== undefined && value !== null && value !== '') {
        const cssVar = key.startsWith('--ua-') ? key : `--ua-${key}`;
        vars[cssVar] = value;
      }
    }
    return vars;
  }, [theme.tokens]);

  const value = useMemo(
    () => ({
      theme,
      resolvedMode,
      setTheme: (patch) => setTheme((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) })),
    }),
    [theme, resolvedMode],
  );

  return (
    <ThemeContext.Provider value={value}>
      <div
        className={styles.uaRoot}
        data-ua-theme={resolvedMode}
        dir={theme.dir || 'ltr'}
        style={inlineStyle}
      >
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

/** @returns {any} */
export function useThemeContext() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useAuthTheme must be used inside AuthProvider.');
  return ctx;
}
