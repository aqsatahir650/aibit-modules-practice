import defaultTheme from '../../../config/default.theme.json';
import themePresetsData from '../../../config/theme-presets.json';

export const THEME_PRESETS = themePresetsData.presets;
export const DEFAULT_THEME = defaultTheme;

export function deepMergeTheme(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') {
      out[k] = deepMergeTheme(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function themeToCssVariables(theme) {
  const t = deepMergeTheme(DEFAULT_THEME, theme || {});
  const c = t.colors || {};
  const ty = t.typography || {};
  const sp = t.spacing || {};
  const r = t.radius || {};
  const sh = t.shadows || {};
  const ly = t.layout || {};
  const comp = t.components || {};

  return {
    '--booking-primary': c.primary,
    '--booking-primary-hover': c.primaryHover,
    '--booking-secondary': c.secondary,
    '--booking-accent': c.accent,
    '--booking-background': c.background,
    '--booking-surface': c.surface,
    '--booking-surface-muted': c.surfaceMuted,
    '--booking-text': c.text,
    '--booking-text-secondary': c.textSecondary,
    '--booking-border': c.border,
    '--booking-success': c.success,
    '--booking-warning': c.warning,
    '--booking-danger': c.danger,
    '--booking-info': c.info,
    '--booking-font-family': ty.fontFamily,
    '--booking-heading-font-family': ty.headingFontFamily,
    '--booking-mono-font-family': ty.monoFontFamily || '"JetBrains Mono", ui-monospace, monospace',
    '--booking-font-size': ty.baseFontSize,
    '--booking-small-font-size': ty.smallFontSize,
    '--booking-heading-font-size': ty.headingFontSize,
    '--booking-font-weight-normal': String(ty.fontWeightNormal ?? 400),
    '--booking-font-weight-medium': String(ty.fontWeightMedium ?? 500),
    '--booking-font-weight-bold': String(ty.fontWeightBold ?? 700),
    '--booking-line-height': String(ty.lineHeight ?? 1.5),
    '--booking-spacing-xs': sp.xs,
    '--booking-spacing-sm': sp.sm,
    '--booking-spacing-md': sp.md,
    '--booking-spacing-lg': sp.lg,
    '--booking-spacing-xl': sp.xl,
    '--booking-button-radius': r.button,
    '--booking-input-radius': r.input,
    '--booking-card-radius': r.card,
    '--booking-modal-radius': r.modal,
    '--booking-badge-radius': r.badge,
    '--booking-card-shadow': sh.card,
    '--booking-modal-shadow': sh.modal,
    '--booking-sidebar-width': ly.sidebarWidth,
    '--booking-header-height': ly.headerHeight,
    '--booking-content-max-width': ly.contentMaxWidth,
    '--booking-content-padding': ly.contentPadding,
    '--booking-btn-height': comp.button?.height || '40px',
    '--booking-btn-weight': String(comp.button?.fontWeight || 500),
    '--booking-input-height': comp.input?.height || '42px',
    '--booking-table-row-height': comp.table?.rowHeight || '48px',
    '--booking-calendar-event-radius': comp.calendar?.eventRadius || '6px',
  };
}
