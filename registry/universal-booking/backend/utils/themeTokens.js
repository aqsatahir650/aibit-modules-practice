/**
 * Validated, XSS-safe Design Token & Branding schema shared by Web (Next.js/Vite)
 * and future React Native / Expo mobile targets.
 * Rejects arbitrary CSS/HTML injection and unsafe URL schemes (e.g. javascript:).
 */

export const THEME_SCOPES = ['global', 'customer_booking', 'customer_portal', 'admin', 'staff'];

export const ALLOWED_FONTS = [
  'Inter, system-ui, sans-serif',
  "'Plus Jakarta Sans', system-ui, sans-serif",
  "'DM Sans', system-ui, sans-serif",
  'Georgia, serif',
  'system-ui, -apple-system, sans-serif',
  "'IBM Plex Sans', system-ui, sans-serif",
];

export const DEFAULT_THEME_TOKENS = {
  brandName: 'AiBit Booking',
  logoLightUrl: '',
  logoDarkUrl: '',
  faviconUrl: '',
  mode: 'light', // light | dark | system
  colors: {
    primary: '#0f172a',
    secondary: '#334155',
    accent: '#0d9488',
    background: '#f8fafc',
    surface: '#ffffff',
    text: '#0f172a',
    mutedText: '#64748b',
    border: '#e2e8f0',
    success: '#059669',
    warning: '#d97706',
    error: '#dc2626',
  },
  typography: {
    fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
    headingFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
    baseSizePx: 15,
    headingWeight: 700,
    lineHeight: 1.5,
  },
  appearance: {
    buttonRadiusPx: 8,
    inputRadiusPx: 8,
    cardRadiusPx: 12,
    borderWidthPx: 1,
    shadowLevel: 'subtle', // none | subtle | elevated
    density: 'comfortable', // compact | comfortable | spacious
  },
  layout: {
    sidebarStyle: 'surface', // surface | subtle | dark
    headerStyle: 'bordered', // bordered | elevated | minimal
    navigationStyle: 'grouped', // grouped | flat
    bookingLayout: 'cards', // cards | split | compact
  },
};

export const PREDEFINED_THEMES = [
  {
    id: 'clean-teal',
    name: 'Clinical Teal',
    tokens: { ...DEFAULT_THEME_TOKENS },
  },
  {
    id: 'editorial-slate',
    name: 'Editorial Slate',
    tokens: {
      ...DEFAULT_THEME_TOKENS,
      colors: {
        ...DEFAULT_THEME_TOKENS.colors,
        primary: '#111827',
        accent: '#2563eb',
        background: '#f9fafb',
        surface: '#ffffff',
        text: '#111827',
        mutedText: '#6b7280',
        border: '#e5e7eb',
      },
      appearance: { ...DEFAULT_THEME_TOKENS.appearance, buttonRadiusPx: 6, cardRadiusPx: 10 },
    },
  },
  {
    id: 'warm-atelier',
    name: 'Warm Atelier (Salon / Spa)',
    tokens: {
      ...DEFAULT_THEME_TOKENS,
      colors: {
        ...DEFAULT_THEME_TOKENS.colors,
        primary: '#292524',
        secondary: '#57534e',
        accent: '#b45309',
        background: '#fafaf9',
        surface: '#ffffff',
        text: '#1c1917',
        mutedText: '#78716c',
        border: '#e7e5e4',
      },
      typography: { ...DEFAULT_THEME_TOKENS.typography, headingFamily: 'Georgia, serif' },
      appearance: { ...DEFAULT_THEME_TOKENS.appearance, buttonRadiusPx: 10, cardRadiusPx: 14 },
    },
  },
  {
    id: 'midnight-ops',
    name: 'Midnight Ops (Dark)',
    tokens: {
      ...DEFAULT_THEME_TOKENS,
      mode: 'dark',
      colors: {
        ...DEFAULT_THEME_TOKENS.colors,
        primary: '#f8fafc',
        secondary: '#94a3b8',
        accent: '#14b8a6',
        background: '#090d16',
        surface: '#111827',
        text: '#f1f5f9',
        mutedText: '#94a3b8',
        border: '#1e293b',
      },
      layout: { ...DEFAULT_THEME_TOKENS.layout, sidebarStyle: 'dark' },
    },
  },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function hexToRgb(hex) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const toLin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(rgb.r) + 0.7152 * toLin(rgb.g) + 0.0722 * toLin(rgb.b);
}

/**
 * Computes WCAG 2.1 contrast ratio between two #RRGGBB hex colors.
 */
export function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return Math.round(((bright + 0.05) / (dark + 0.05)) * 100) / 100;
}

export function isSafeAssetUrl(url) {
  if (!url) return true;
  const s = String(url).trim();
  if (!s) return true;
  if (s.startsWith('/') && !s.startsWith('//')) return true;
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Validates and sanitizes theme tokens. Throws descriptive errors on invalid colors,
 * unsafe URLs, or suspicious markup/CSS injection patterns.
 */
export function validateAndSanitizeThemeTokens(input = {}) {
  if (!input || typeof input !== 'object') {
    throw new Error('Theme tokens must be a JSON object.');
  }
  const errors = [];
  const rawStr = JSON.stringify(input);
  if (/<script|javascript:|expression\(|url\s*\(\s*javascript:|@import/i.test(rawStr)) {
    throw new Error('Theme configuration rejected: unsafe markup, CSS, or script directive detected.');
  }

  const brandName = String(input.brandName ?? DEFAULT_THEME_TOKENS.brandName).replace(/[<>]/g, '').trim().slice(0, 80);
  const logoLightUrl = String(input.logoLightUrl ?? '').trim().slice(0, 500);
  const logoDarkUrl = String(input.logoDarkUrl ?? '').trim().slice(0, 500);
  const faviconUrl = String(input.faviconUrl ?? '').trim().slice(0, 500);

  if (!isSafeAssetUrl(logoLightUrl)) errors.push('logoLightUrl must be an http(s) or relative path URL.');
  if (!isSafeAssetUrl(logoDarkUrl)) errors.push('logoDarkUrl must be an http(s) or relative path URL.');
  if (!isSafeAssetUrl(faviconUrl)) errors.push('faviconUrl must be an http(s) or relative path URL.');

  const mode = ['light', 'dark', 'system'].includes(input.mode) ? input.mode : DEFAULT_THEME_TOKENS.mode;

  const colors = {};
  for (const [k, defVal] of Object.entries(DEFAULT_THEME_TOKENS.colors)) {
    const val = input.colors?.[k] ?? defVal;
    if (!HEX_COLOR_RE.test(String(val))) {
      errors.push(`Color "${k}" must be a 6-digit hex code (e.g. ${defVal}).`);
    } else {
      colors[k] = String(val).toLowerCase();
    }
  }

  const typography = {
    fontFamily: ALLOWED_FONTS.includes(input.typography?.fontFamily)
      ? input.typography.fontFamily
      : DEFAULT_THEME_TOKENS.typography.fontFamily,
    headingFamily: ALLOWED_FONTS.includes(input.typography?.headingFamily)
      ? input.typography.headingFamily
      : DEFAULT_THEME_TOKENS.typography.headingFamily,
    baseSizePx: clampNum(input.typography?.baseSizePx, 12, 20, DEFAULT_THEME_TOKENS.typography.baseSizePx),
    headingWeight: clampNum(input.typography?.headingWeight, 500, 800, DEFAULT_THEME_TOKENS.typography.headingWeight),
    lineHeight: clampNum(input.typography?.lineHeight, 1.2, 1.9, DEFAULT_THEME_TOKENS.typography.lineHeight),
  };

  const appearance = {
    buttonRadiusPx: clampNum(input.appearance?.buttonRadiusPx, 0, 28, DEFAULT_THEME_TOKENS.appearance.buttonRadiusPx),
    inputRadiusPx: clampNum(input.appearance?.inputRadiusPx, 0, 24, DEFAULT_THEME_TOKENS.appearance.inputRadiusPx),
    cardRadiusPx: clampNum(input.appearance?.cardRadiusPx, 0, 28, DEFAULT_THEME_TOKENS.appearance.cardRadiusPx),
    borderWidthPx: clampNum(input.appearance?.borderWidthPx, 0, 3, DEFAULT_THEME_TOKENS.appearance.borderWidthPx),
    shadowLevel: ['none', 'subtle', 'elevated'].includes(input.appearance?.shadowLevel)
      ? input.appearance.shadowLevel
      : DEFAULT_THEME_TOKENS.appearance.shadowLevel,
    density: ['compact', 'comfortable', 'spacious'].includes(input.appearance?.density)
      ? input.appearance.density
      : DEFAULT_THEME_TOKENS.appearance.density,
  };

  const layout = {
    sidebarStyle: ['surface', 'subtle', 'dark'].includes(input.layout?.sidebarStyle)
      ? input.layout.sidebarStyle
      : DEFAULT_THEME_TOKENS.layout.sidebarStyle,
    headerStyle: ['bordered', 'elevated', 'minimal'].includes(input.layout?.headerStyle)
      ? input.layout.headerStyle
      : DEFAULT_THEME_TOKENS.layout.headerStyle,
    navigationStyle: ['grouped', 'flat'].includes(input.layout?.navigationStyle)
      ? input.layout.navigationStyle
      : DEFAULT_THEME_TOKENS.layout.navigationStyle,
    bookingLayout: ['cards', 'split', 'compact'].includes(input.layout?.bookingLayout)
      ? input.layout.bookingLayout
      : DEFAULT_THEME_TOKENS.layout.bookingLayout,
  };

  if (errors.length > 0) {
    const err = new Error(errors.join(' '));
    err.validationErrors = errors;
    throw err;
  }

  const contrast = {
    textOnSurface: contrastRatio(colors.text, colors.surface),
    textOnBackground: contrastRatio(colors.text, colors.background),
    mutedOnSurface: contrastRatio(colors.mutedText, colors.surface),
    whiteOnAccent: contrastRatio('#ffffff', colors.accent),
    passesAA: contrastRatio(colors.text, colors.surface) >= 4.5,
  };

  return {
    tokens: { brandName, logoLightUrl, logoDarkUrl, faviconUrl, mode, colors, typography, appearance, layout },
    contrast,
  };
}

/**
 * Converts validated tokens into CSS custom properties safe for React inline style application.
 */
export function themeTokensToCssVars(tokens = DEFAULT_THEME_TOKENS) {
  const t = { ...DEFAULT_THEME_TOKENS, ...(tokens || {}) };
  const c = { ...DEFAULT_THEME_TOKENS.colors, ...(t.colors || {}) };
  const ty = { ...DEFAULT_THEME_TOKENS.typography, ...(t.typography || {}) };
  const ap = { ...DEFAULT_THEME_TOKENS.appearance, ...(t.appearance || {}) };
  return {
    '--ub-primary': c.primary,
    '--ub-secondary': c.secondary,
    '--ub-accent': c.accent,
    '--ub-bg': c.background,
    '--ub-surface': c.surface,
    '--ub-text': c.text,
    '--ub-text-muted': c.mutedText,
    '--ub-border': c.border,
    '--ub-success': c.success,
    '--ub-warning': c.warning,
    '--ub-danger': c.error,
    '--ub-font-body': ty.fontFamily,
    '--ub-font-display': ty.headingFamily,
    '--ub-radius-sm': `${ap.buttonRadiusPx}px`,
    '--ub-radius-md': `${ap.cardRadiusPx}px`,
    '--ub-input-radius': `${ap.inputRadiusPx}px`,
  };
}
