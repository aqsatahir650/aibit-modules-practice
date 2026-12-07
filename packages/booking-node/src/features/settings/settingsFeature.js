import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import {
  DEFAULT_THEME,
  deepMerge,
  normalizeAndValidateConfig,
  validateThemeConfig,
} from '../../core/config/configManager.js';

export function createSettingsService({ db, developerConfig = {}, featureRegistry, auditLog }) {
  async function getConfig(tenantId = 'default') {
    const [rows] = await db.query(
      'SELECT config_json, version FROM booking_settings WHERE tenant_id = ?',
      [tenantId]
    );
    const dbConfig = rows.length
      ? (typeof rows[0].config_json === 'string' ? JSON.parse(rows[0].config_json) : rows[0].config_json)
      : {};
    const merged = deepMerge(developerConfig || {}, dbConfig || {});
    const normalized = normalizeAndValidateConfig(merged);
    // Authoritative feature flags from backend registry cannot be bypassed
    normalized.features = { ...normalized.features, ...featureRegistry.features };
    return normalized;
  }

  async function updateSettings(tenantId = 'default', patch, actor) {
    const current = await getConfig(tenantId);
    // Prevent administrators from overriding developer-locked feature flags
    const safePatch = { ...patch };
    delete safePatch.features;

    const nextConfig = normalizeAndValidateConfig(deepMerge(current, safePatch));
    nextConfig.features = { ...featureRegistry.features };

    await db.query(
      `INSERT INTO booking_settings (tenant_id, version, config_json, updated_by)
       VALUES (?, 1, ?, ?)
       ON DUPLICATE KEY UPDATE version = version + 1, config_json = VALUES(config_json), updated_by = VALUES(updated_by)`,
      [tenantId, JSON.stringify(nextConfig), actor?.id || 'admin']
    );

    await auditLog?.log(tenantId, 'settings.updated', 'settings', tenantId, current, nextConfig, actor);
    return nextConfig;
  }

  async function getTheme(tenantId = 'default') {
    const [rows] = await db.query(
      'SELECT theme_json, version FROM booking_theme_settings WHERE tenant_id = ?',
      [tenantId]
    );
    if (!rows.length) return DEFAULT_THEME;
    const raw = typeof rows[0].theme_json === 'string' ? JSON.parse(rows[0].theme_json) : rows[0].theme_json;
    return validateThemeConfig(raw, developerConfig?.lockedThemeProperties || []);
  }

  async function updateTheme(tenantId = 'default', rawTheme, actor) {
    const current = await getTheme(tenantId);
    const locked = developerConfig?.lockedThemeProperties || [];
    const validated = validateThemeConfig(deepMerge(current, rawTheme), locked);

    await db.query(
      `INSERT INTO booking_theme_settings (tenant_id, version, theme_json, updated_by)
       VALUES (?, 1, ?, ?)
       ON DUPLICATE KEY UPDATE version = version + 1, theme_json = VALUES(theme_json), updated_by = VALUES(updated_by)`,
      [tenantId, JSON.stringify(validated), actor?.id || 'admin']
    );
    await auditLog?.log(tenantId, 'theme.updated', 'theme', tenantId, current, validated, actor);
    return validated;
  }

  async function resetTheme(tenantId = 'default', actor) {
    const validated = validateThemeConfig(DEFAULT_THEME, developerConfig?.lockedThemeProperties || []);
    await db.query(
      `INSERT INTO booking_theme_settings (tenant_id, version, theme_json, updated_by)
       VALUES (?, 1, ?, ?)
       ON DUPLICATE KEY UPDATE version = version + 1, theme_json = VALUES(theme_json), updated_by = VALUES(updated_by)`,
      [tenantId, JSON.stringify(validated), actor?.id || 'admin']
    );
    await auditLog?.log(tenantId, 'theme.reset', 'theme', tenantId, null, validated, actor);
    return validated;
  }

  return { getConfig, updateSettings, getTheme, updateTheme, resetTheme };
}

export function createSettingsRouter({ settingsService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.get('/config', async (req, res, next) => {
    try {
      const config = await settingsService.getConfig(req.bookingTenantId || 'default');
      res.json({
        success: true,
        data: {
          ...config,
          manifest: featureRegistry.manifest,
        },
      });
    } catch (err) { next(err); }
  });

  router.get('/settings', authGuard.requirePermission(PERMISSIONS.MANAGE_SETTINGS), async (req, res, next) => {
    try {
      const data = await settingsService.getConfig(req.bookingTenantId || 'default');
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.put('/settings', authGuard.requirePermission(PERMISSIONS.MANAGE_SETTINGS), async (req, res, next) => {
    try {
      const data = await settingsService.updateSettings(req.bookingTenantId || 'default', req.body, req.bookingActor);
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.get('/theme', async (req, res, next) => {
    try {
      const data = await settingsService.getTheme(req.bookingTenantId || 'default');
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.put(
    '/theme',
    featureRegistry.requireFeature('themeCustomizer'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_THEMES),
    async (req, res, next) => {
      try {
        const data = await settingsService.updateTheme(req.bookingTenantId || 'default', req.body, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.post(
    '/theme/reset',
    featureRegistry.requireFeature('themeCustomizer'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_THEMES),
    async (req, res, next) => {
      try {
        const data = await settingsService.resetTheme(req.bookingTenantId || 'default', req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
