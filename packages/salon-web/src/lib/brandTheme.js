/** Timeless purple — must match mobile / admin Default. */
export const DEFAULT_BRAND_COLORS = {
  primary: '#8B5CF6',
  primaryDark: '#6D28D9',
  primaryDarkAlt: '#7C3AED',
  primarySoft: '#F3E8FF',
  primaryMuted: '#EDE9FE',
  onPrimary: '#FFFFFF',
  tabActive: '#8B5CF6',
  tabInactive: '#6B7280',
  tabInactiveMain: '#000000',
  tabBarBackground: '#FFFFFF',
  appointmentAccent: '#8B5CF6',
  link: '#8B5CF6',
  loader: '#8B5CF6',
  chipSelectedBg: '#F3E8FF',
  chipSelectedText: '#6D28D9',
  focusBorder: '#8B5CF6',
  cartBackground: '#F5F3FF',
  cartBorder: '#EDE9FE',
}

export function resolveBrandColors(payload) {
  if (payload?.mode === 'custom' && payload?.colors && typeof payload.colors === 'object') {
    return { ...DEFAULT_BRAND_COLORS, ...payload.colors }
  }
  if (payload?.resolved && typeof payload.resolved === 'object') {
    return { ...DEFAULT_BRAND_COLORS, ...payload.resolved }
  }
  return { ...DEFAULT_BRAND_COLORS }
}

/** Apply every admin token as a CSS variable (system-wide). */
export function applyBrandCssVars(colors) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const c = { ...DEFAULT_BRAND_COLORS, ...(colors || {}) }

  const map = {
    '--brand-primary': c.primary,
    '--brand-primary-dark': c.primaryDark,
    '--brand-primary-dark-alt': c.primaryDarkAlt || c.primaryDark,
    '--brand-primary-soft': c.primarySoft,
    '--brand-primary-muted': c.primaryMuted,
    '--brand-on-primary': c.onPrimary,
    '--brand-link': c.link,
    '--brand-loader': c.loader,
    '--brand-focus': c.focusBorder,
    '--brand-chip-bg': c.chipSelectedBg,
    '--brand-chip-text': c.chipSelectedText,
    '--brand-appointment-accent': c.appointmentAccent,
    '--brand-tab-active': c.tabActive,
    '--brand-tab-inactive': c.tabInactive,
    '--brand-tab-inactive-main': c.tabInactiveMain,
    '--brand-tab-bar-bg': c.tabBarBackground,
    '--brand-cart-bg': c.cartBackground || '#F5F3FF',
    '--brand-cart-border': c.cartBorder || '#EDE9FE',
  }

  Object.entries(map).forEach(([key, value]) => {
    if (value) root.style.setProperty(key, value)
  })
}
