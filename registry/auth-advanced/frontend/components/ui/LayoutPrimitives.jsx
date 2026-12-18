import React from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useThemeContext } from '../../context/ThemeContext.jsx';

/** @param {{ title?: string, subtitle?: string }} props */
export function AuthHeader({ title, subtitle }) {
  const { clientConfig, serverConfig } = useAuthContext();
  const { theme } = useThemeContext();
  const brandName = theme.brandName || serverConfig?.branding?.name || clientConfig.theme.brandName;
  const logoUrl = theme.logoUrl || serverConfig?.branding?.logoUrl || '';

  return (
    <div className={styles.header}>
      <div className={styles.brandRow}>
        {logoUrl ? <img src={logoUrl} alt={brandName} className={styles.brandLogo} referrerPolicy="no-referrer" /> : null}
        <span className={styles.brandName}>{brandName}</span>
      </div>
      {title ? <h1 className={styles.title}>{title}</h1> : null}
      {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
    </div>
  );
}

/** @param {{ children?: any }} props */
export function AuthFooter({ children }) {
  return <div className={styles.footer}>{children}</div>;
}

/** @param {{ wide?: boolean, children?: any }} props */
export function AuthCard({ wide = false, children }) {
  return <div className={`${styles.card} ${wide ? styles.cardWide : ''}`}>{children}</div>;
}

/** @param {{ layout?: string | null, children?: any }} props */
export function AuthLayout({ layout = null, children }) {
  const { theme } = useThemeContext();
  const mode = layout || theme.layout || 'centered';

  if (mode === 'split') {
    return (
      <div className={styles.layoutSplit}>
        <aside className={styles.splitAside}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, fontFamily: 'var(--ua-font-display)' }}>
              {theme.brandName || 'Universal Auth'}
            </div>
          </div>
          <div>
            <h2 style={{ fontSize: 28, fontWeight: 700, margin: '0 0 12px', fontFamily: 'var(--ua-font-display)' }}>
              {theme.illustrationTitle}
            </h2>
            <p style={{ margin: 0, opacity: 0.82, maxWidth: 400 }}>{theme.illustrationSubtitle}</p>
          </div>
          <div style={{ fontSize: 12, opacity: 0.7 }}>
            Cookie-secured JWT sessions · Argon2id · WebAuthn
          </div>
        </aside>
        <main className={styles.splitMain}>{children}</main>
      </div>
    );
  }

  const classMap = {
    centered: styles.layoutCentered,
    minimal: styles.layoutMinimal,
    compact: styles.layoutCompact,
    embedded: styles.layoutEmbedded,
  };

  return <div className={`${styles.layoutContainer} ${classMap[mode] || styles.layoutCentered}`}>{children}</div>;
}
