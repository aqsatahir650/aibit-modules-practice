import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ValidationError } from '../errors/AppError.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultConfigPath = path.resolve(__dirname, '../../../config/default.config.json');

const defaultThemePath = path.resolve(__dirname, '../../../config/default.theme.json');

export const DEFAULT_CONFIG = JSON.parse(fs.readFileSync(defaultConfigPath, 'utf8'));
export const DEFAULT_THEME = JSON.parse(fs.readFileSync(defaultThemePath, 'utf8'));

const SAFE_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|hsla?\([^)]+\))$/;
const SAFE_DIMENSION_RE = /^(\d+(\.\d+)?(px|rem|em|%)|auto)$/;

export function deepMerge(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    return base;
  }
  const output = { ...base };
  for (const [key, val] of Object.entries(override)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (val && typeof val === 'object' && !Array.isArray(val) && base[key] && typeof base[key] === 'object' && !Array.isArray(base[key])) {
      output[key] = deepMerge(base[key], val);
    } else if (val !== undefined) {
      output[key] = val;
    }
  }
  return output;
}

export function normalizeAndValidateConfig(rawConfig) {
  const merged = deepMerge(DEFAULT_CONFIG, rawConfig || {});
  const errors = [];

  if (merged.module !== 'booking') {
    errors.push('config.module must equal "booking".');
  }

  // Reconcile adminApproval feature and booking.confirmationMode consistently
  if (merged.features?.adminApproval === true && merged.booking?.confirmationMode === 'automatic') {
    merged.booking.confirmationMode = 'manual';
  } else if (merged.features?.adminApproval === false && merged.booking?.confirmationMode === 'manual') {
    merged.features.adminApproval = true;
  }

  const b = merged.booking;
  if (b.slotIntervalMinutes < 5 || b.slotIntervalMinutes > 240) {
    errors.push('booking.slotIntervalMinutes must be between 5 and 240.');
  }
  if (b.minimumDurationMinutes > b.maximumDurationMinutes) {
    errors.push('booking.minimumDurationMinutes cannot exceed maximumDurationMinutes.');
  }
  if (b.defaultDurationMinutes < b.minimumDurationMinutes || b.defaultDurationMinutes > b.maximumDurationMinutes) {
    errors.push('booking.defaultDurationMinutes must be between min and max duration.');
  }
  if (b.bufferBeforeMinutes < 0 || b.bufferAfterMinutes < 0) {
    errors.push('Buffer minutes cannot be negative.');
  }
  if (b.maximumAdvanceDays < 1 || b.maximumAdvanceDays > 730) {
    errors.push('booking.maximumAdvanceDays must be between 1 and 730.');
  }

  // Validate IANA timezone
  try {
    Intl.DateTimeFormat('en-US', { timeZone: merged.regional.timezone });
  } catch {
    errors.push(`Invalid regional.timezone "${merged.regional.timezone}".`);
  }

  if (errors.length > 0) {
    throw new ValidationError('Invalid booking configuration.', errors);
  }

  return merged;
}

export function validateThemeConfig(rawTheme, lockedProperties = []) {
  const merged = deepMerge(DEFAULT_THEME, rawTheme || {});
  const errors = [];

  for (const [k, v] of Object.entries(merged.colors || {})) {
    if (typeof v !== 'string' || !SAFE_COLOR_RE.test(v.trim())) {
      errors.push(`Invalid color token "${k}": ${v}`);
    }
  }

  for (const [k, v] of Object.entries(merged.radius || {})) {
    if (typeof v !== 'string' || !SAFE_DIMENSION_RE.test(v.trim())) {
      errors.push(`Invalid radius token "${k}": ${v}`);
    }
  }

  if (merged.branding?.logoUrl) {
    try {
      const parsed = new URL(merged.branding.logoUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        errors.push('branding.logoUrl must use http or https.');
      }
    } catch {
      if (!merged.branding.logoUrl.startsWith('/')) {
        errors.push('branding.logoUrl must be a valid http(s) URL or relative path.');
      }
    }
  }

  // Prevent arbitrary code or CSS injection in fontFamily
  if (/[{};<>]/.test(merged.typography?.fontFamily || '') || /[{};<>]/.test(merged.typography?.headingFontFamily || '')) {
    errors.push('Invalid characters in fontFamily.');
  }

  if (errors.length > 0) {
    throw new ValidationError('Invalid theme configuration.', errors);
  }

  // Enforce developer-locked properties
  if (Array.isArray(lockedProperties) && lockedProperties.length > 0) {
    for (const pathStr of lockedProperties) {
      const parts = pathStr.split('.');
      let defCursor = DEFAULT_THEME;
      let targetCursor = merged;
      for (let i = 0; i < parts.length - 1; i++) {
        defCursor = defCursor?.[parts[i]];
        targetCursor = targetCursor?.[parts[i]];
      }
      const last = parts[parts.length - 1];
      if (defCursor && targetCursor && defCursor[last] !== undefined) {
        targetCursor[last] = defCursor[last];
      }
    }
  }

  return merged;
}
