import { tbl } from '../utils/tablePrefix.js';
import { parseJsonCol } from './mysqlClient.js';

export function createCoreRepository({ prefix, query }) {
  const T_SETTINGS = tbl(prefix, 'settings');
  const T_POLICIES = tbl(prefix, 'policies');
  const T_FIELDS = tbl(prefix, 'custom_field_definitions');
  const T_AUDIT = tbl(prefix, 'audit_logs');

  return {
    async getSettings(tenantId, conn = null) {
      const rows = await query(
        `SELECT setting_key, setting_value, is_public FROM ${T_SETTINGS} WHERE tenant_id = ?`,
        [tenantId],
        conn
      );
      const map = {};
      for (const r of rows) {
        map[r.setting_key] = {
          value: parseJsonCol(r.setting_value, {}),
          isPublic: Boolean(r.is_public),
        };
      }
      return map;
    },

    async upsertSetting(tenantId, key, value, isPublic = false, updatedBy = null, conn = null) {
      await query(
        `INSERT INTO ${T_SETTINGS} (tenant_id, setting_key, setting_value, is_public, updated_by)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), is_public = VALUES(is_public), updated_by = VALUES(updated_by)`,
        [tenantId, key, JSON.stringify(value), isPublic ? 1 : 0, updatedBy],
        conn
      );
    },

    async getBranchSettings(tenantId, branchId, conn = null) {
      const T_BRANCH_SETTINGS = tbl(prefix, 'branch_settings');
      const rows = await query(
        `SELECT setting_key, setting_value, is_public FROM ${T_BRANCH_SETTINGS} WHERE tenant_id = ? AND branch_id = ?`,
        [tenantId, Number(branchId)],
        conn
      ).catch(() => []);
      const map = {};
      for (const r of rows) {
        map[r.setting_key] = {
          value: parseJsonCol(r.setting_value, {}),
          isPublic: Boolean(r.is_public),
        };
      }
      return map;
    },

    async listBranchSettings(tenantId, branchIds = null, conn = null) {
      const T_BRANCH_SETTINGS = tbl(prefix, 'branch_settings');
      const params = [tenantId];
      let sql = `SELECT branch_id, setting_key, setting_value, is_public FROM ${T_BRANCH_SETTINGS} WHERE tenant_id = ?`;
      if (Array.isArray(branchIds) && branchIds.length > 0) {
        sql += ` AND branch_id IN (${branchIds.map(() => '?').join(',')})`;
        params.push(...branchIds.map(Number));
      }
      const rows = await query(sql, params, conn).catch(() => []);
      const byBranch = {};
      for (const r of rows) {
        const bid = String(r.branch_id);
        if (!byBranch[bid]) byBranch[bid] = {};
        byBranch[bid][r.setting_key] = {
          value: parseJsonCol(r.setting_value, {}),
          isPublic: Boolean(r.is_public),
        };
      }
      return byBranch;
    },

    async upsertBranchSetting(tenantId, branchId, key, value, isPublic = true, updatedBy = null, conn = null) {
      const T_BRANCH_SETTINGS = tbl(prefix, 'branch_settings');
      await query(
        `INSERT INTO ${T_BRANCH_SETTINGS} (tenant_id, branch_id, setting_key, setting_value, is_public, updated_by)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), is_public = VALUES(is_public), updated_by = VALUES(updated_by)`,
        [tenantId, Number(branchId), key, JSON.stringify(value), isPublic ? 1 : 0, updatedBy],
        conn
      );
    },

    async deleteBranchSetting(tenantId, branchId, key, conn = null) {
      const T_BRANCH_SETTINGS = tbl(prefix, 'branch_settings');
      const res = await query(
        `DELETE FROM ${T_BRANCH_SETTINGS} WHERE tenant_id = ? AND branch_id = ? AND setting_key = ?`,
        [tenantId, Number(branchId), key],
        conn
      );
      return Number(res.affectedRows || 0) > 0;
    },

    async listPolicies(tenantId, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_POLICIES} WHERE tenant_id = ? ORDER BY is_default DESC, id ASC`,
        [tenantId],
        conn
      );
      return rows.map((r) => ({
        ...r,
        reminder_intervals_json: parseJsonCol(r.reminder_intervals_json, [24, 1]),
      }));
    },

    async resolvePolicy(tenantId, { branchId = null, serviceId = null } = {}, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_POLICIES}
         WHERE tenant_id = ?
           AND (service_id IS NULL OR service_id = ?)
           AND (branch_id IS NULL OR branch_id = ?)
         ORDER BY (service_id IS NOT NULL) DESC, (branch_id IS NOT NULL) DESC, is_default DESC, id ASC
         LIMIT 1`,
        [tenantId, serviceId, branchId],
        conn
      );
      if (!rows.length) return null;
      const r = rows[0];
      return {
        ...r,
        reminder_intervals_json: parseJsonCol(r.reminder_intervals_json, [24, 1]),
      };
    },

    async savePolicy(tenantId, data, conn = null) {
      if (data.is_default && !data.branch_id && !data.service_id) {
        await query(
          `UPDATE ${T_POLICIES} SET is_default = 0 WHERE tenant_id = ? AND branch_id IS NULL AND service_id IS NULL`,
          [tenantId],
          conn
        );
      }
      const normalizedMode = ['none', 'percentage', 'fixed', 'full'].includes(data.advance_payment_mode)
        ? data.advance_payment_mode
        : 'none';
      const normalizedBase = ['subtotal', 'after_discount', 'after_tax_discount'].includes(data.deposit_calculation_base)
        ? data.deposit_calculation_base
        : 'after_tax_discount';
      if (data.id) {
        await query(
          `UPDATE ${T_POLICIES}
           SET name = ?, branch_id = ?, service_id = ?, auto_confirm = ?, min_notice_minutes = ?,
               max_advance_days = ?, slot_interval_minutes = ?, hold_ttl_seconds = ?,
               allow_reschedule = ?, reschedule_deadline_hours = ?, reschedule_fee_minor = ?, max_reschedules = ?,
               allow_cancellation = ?, cancellation_deadline_hours = ?, refund_deadline_hours = ?,
               late_cancellation_fee_bps = ?, no_show_fee_bps = ?,
               require_cancel_approval = ?, restore_package_credit_on_cancel = ?,
               allow_simultaneous_multi_service = ?, deposit_bps = ?,
               advance_payment_mode = ?, deposit_fixed_minor = ?, deposit_calculation_base = ?,
               deposit_min_minor = ?, deposit_max_minor = ?,
               allow_pay_at_location = ?, allow_cash_for_deposit = ?, deposit_refundable = ?,
               tax_bps = ?, reminder_intervals_json = ?, is_default = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            data.name,
            data.branch_id ?? null,
            data.service_id ?? null,
            data.auto_confirm ? 1 : 0,
            data.min_notice_minutes ?? 60,
            data.max_advance_days ?? 90,
            data.slot_interval_minutes ?? 15,
            data.hold_ttl_seconds ?? 600,
            data.allow_reschedule ? 1 : 0,
            data.reschedule_deadline_hours ?? 12,
            Math.max(0, Math.round(Number(data.reschedule_fee_minor ?? 0))),
            data.max_reschedules ?? 3,
            data.allow_cancellation ? 1 : 0,
            data.cancellation_deadline_hours ?? 24,
            Math.max(0, Math.round(Number(data.refund_deadline_hours ?? 24))),
            Math.max(0, Math.round(Number(data.late_cancellation_fee_bps ?? 0))),
            Math.max(0, Math.round(Number(data.no_show_fee_bps ?? 0))),
            data.require_cancel_approval ? 1 : 0,
            data.restore_package_credit_on_cancel ? 1 : 0,
            data.allow_simultaneous_multi_service ? 1 : 0,
            Math.max(0, Math.round(Number(data.deposit_bps ?? 0))),
            normalizedMode,
            Math.max(0, Math.round(Number(data.deposit_fixed_minor ?? 0))),
            normalizedBase,
            data.deposit_min_minor != null ? Math.max(0, Math.round(Number(data.deposit_min_minor))) : null,
            data.deposit_max_minor != null ? Math.max(0, Math.round(Number(data.deposit_max_minor))) : null,
            data.allow_pay_at_location === false ? 0 : 1,
            data.allow_cash_for_deposit ? 1 : 0,
            data.deposit_refundable === false ? 0 : 1,
            Math.max(0, Math.round(Number(data.tax_bps ?? 0))),
            JSON.stringify(data.reminder_intervals_json || [24, 1]),
            data.is_default ? 1 : 0,
            data.id,
            tenantId,
          ],
          conn
        );
        return data.id;
      }
      const res = await query(
        `INSERT INTO ${T_POLICIES}
         (tenant_id, branch_id, service_id, name, auto_confirm, min_notice_minutes, max_advance_days,
          slot_interval_minutes, hold_ttl_seconds, allow_reschedule, reschedule_deadline_hours, reschedule_fee_minor,
          max_reschedules, allow_cancellation, cancellation_deadline_hours, refund_deadline_hours,
          late_cancellation_fee_bps, no_show_fee_bps,
          require_cancel_approval, restore_package_credit_on_cancel, allow_simultaneous_multi_service,
          deposit_bps, advance_payment_mode, deposit_fixed_minor, deposit_calculation_base,
          deposit_min_minor, deposit_max_minor, allow_pay_at_location, allow_cash_for_deposit, deposit_refundable,
          tax_bps, reminder_intervals_json, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          data.branch_id ?? null,
          data.service_id ?? null,
          data.name || 'Default Policy',
          data.auto_confirm ? 1 : 0,
          data.min_notice_minutes ?? 60,
          data.max_advance_days ?? 90,
          data.slot_interval_minutes ?? 15,
          data.hold_ttl_seconds ?? 600,
          data.allow_reschedule ? 1 : 0,
          data.reschedule_deadline_hours ?? 12,
          Math.max(0, Math.round(Number(data.reschedule_fee_minor ?? 0))),
          data.max_reschedules ?? 3,
          data.allow_cancellation ? 1 : 0,
          data.cancellation_deadline_hours ?? 24,
          Math.max(0, Math.round(Number(data.refund_deadline_hours ?? 24))),
          Math.max(0, Math.round(Number(data.late_cancellation_fee_bps ?? 0))),
          Math.max(0, Math.round(Number(data.no_show_fee_bps ?? 0))),
          data.require_cancel_approval ? 1 : 0,
          data.restore_package_credit_on_cancel ? 1 : 0,
          data.allow_simultaneous_multi_service ? 1 : 0,
          Math.max(0, Math.round(Number(data.deposit_bps ?? 0))),
          normalizedMode,
          Math.max(0, Math.round(Number(data.deposit_fixed_minor ?? 0))),
          normalizedBase,
          data.deposit_min_minor != null ? Math.max(0, Math.round(Number(data.deposit_min_minor))) : null,
          data.deposit_max_minor != null ? Math.max(0, Math.round(Number(data.deposit_max_minor))) : null,
          data.allow_pay_at_location === false ? 0 : 1,
          data.allow_cash_for_deposit ? 1 : 0,
          data.deposit_refundable === false ? 0 : 1,
          Math.max(0, Math.round(Number(data.tax_bps ?? 0))),
          JSON.stringify(data.reminder_intervals_json || [24, 1]),
          data.is_default ? 1 : 0,
        ],
        conn
      );
      return res.insertId;
    },

    async deletePolicy(tenantId, id, conn = null) {
      const res = await query(
        `DELETE FROM ${T_POLICIES} WHERE tenant_id = ? AND id = ?`,
        [tenantId, Number(id)],
        conn
      );
      return Number(res.affectedRows || 0) > 0;
    },

    async listCustomFields(tenantId, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_FIELDS} WHERE tenant_id = ? ORDER BY sort_order ASC, id ASC`,
        [tenantId],
        conn
      );
      return rows.map((r) => ({
        ...r,
        options_json: parseJsonCol(r.options_json, []),
        validation_json: parseJsonCol(r.validation_json, {}),
      }));
    },

    async upsertCustomField(tenantId, field, conn = null) {
      await query(
        `INSERT INTO ${T_FIELDS}
         (tenant_id, field_key, label, field_type, options_json, validation_json, is_required, is_enabled, is_system, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           label = VALUES(label), field_type = VALUES(field_type), options_json = VALUES(options_json),
           validation_json = VALUES(validation_json), is_required = VALUES(is_required),
           is_enabled = VALUES(is_enabled), sort_order = VALUES(sort_order)`,
        [
          tenantId,
          field.field_key,
          field.label,
          field.field_type || 'text',
          JSON.stringify(field.options_json || []),
          JSON.stringify(field.validation_json || {}),
          field.is_required ? 1 : 0,
          field.is_enabled !== false ? 1 : 0,
          field.is_system ? 1 : 0,
          field.sort_order ?? 0,
        ],
        conn
      );
    },

    async appendAuditLog(entry, conn = null) {
      await query(
        `INSERT INTO ${T_AUDIT}
         (tenant_id, branch_id, actor_user_id, actor_role, action, entity_type, entity_id, before_json, after_json, ip_address)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.tenantId || 'default',
          entry.branchId ?? null,
          entry.actorUserId ?? null,
          entry.actorRole ?? null,
          entry.action,
          entry.entityType,
          String(entry.entityId),
          entry.before ? JSON.stringify(entry.before) : null,
          entry.after ? JSON.stringify(entry.after) : null,
          entry.ipAddress ?? null,
        ],
        conn
      );
    },

    async listAuditLogs(tenantId, { limit = 50 } = {}, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_AUDIT} WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?`,
        [tenantId, Number(limit)],
        conn
      );
      return rows.map((r) => ({
        ...r,
        before_json: parseJsonCol(r.before_json, null),
        after_json: parseJsonCol(r.after_json, null),
      }));
    },

    async listCustomPresets(tenantId, conn = null) {
      const T_PRESETS = tbl(prefix, 'business_presets');
      const rows = await query(
        `SELECT * FROM ${T_PRESETS} WHERE tenant_id = ? ORDER BY name ASC`,
        [tenantId],
        conn
      );
      return rows.map((r) => ({
        ...r,
        status: r.status || 'active',
        config_json: parseJsonCol(r.config_json, {}),
      }));
    },

    async saveCustomPreset(tenantId, preset, conn = null) {
      const T_PRESETS = tbl(prefix, 'business_presets');
      const status = ['draft', 'active', 'archived'].includes(preset.status) ? preset.status : 'active';
      await query(
        `INSERT INTO ${T_PRESETS} (tenant_id, preset_key, name, description, is_custom, status, config_json, created_by)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name), description = VALUES(description), status = VALUES(status), config_json = VALUES(config_json)`,
        [
          tenantId,
          preset.presetKey,
          preset.name,
          preset.description || '',
          status,
          JSON.stringify(preset.config || preset),
          preset.createdBy || null,
        ],
        conn
      );
      return { presetKey: preset.presetKey, status };
    },

    async archiveCustomPreset(tenantId, presetKey, conn = null) {
      const T_PRESETS = tbl(prefix, 'business_presets');
      const res = await query(
        `UPDATE ${T_PRESETS} SET status = 'archived' WHERE tenant_id = ? AND preset_key = ? AND is_custom = 1`,
        [tenantId, String(presetKey)],
        conn
      );
      return Number(res.affectedRows || 0) > 0;
    },

    async getThemes(tenantId, conn = null) {
      const T_THEMES = tbl(prefix, 'themes');
      const T_TV = tbl(prefix, 'theme_versions');
      const rows = await query(
        `SELECT * FROM ${T_THEMES} WHERE tenant_id = ? ORDER BY (branch_id IS NULL) DESC, scope ASC, id ASC`,
        [tenantId],
        conn
      ).catch(() => []);
      if (!rows.length) return [];
      const ids = rows.map((r) => r.id);
      const versions = await query(
        `SELECT * FROM ${T_TV} WHERE theme_id IN (${ids.map(() => '?').join(',')}) ORDER BY version DESC`,
        ids,
        conn
      ).catch(() => []);
      return rows.map((r) => ({
        ...r,
        tokens_json: parseJsonCol(r.tokens_json, {}),
        versions: versions
          .filter((v) => v.theme_id === r.id)
          .map((v) => ({ ...v, tokens_json: parseJsonCol(v.tokens_json, {}) })),
      }));
    },

    async saveThemeVersion(tenantId, { scope = 'global', branchId = null, name, tokens, updatedBy = null, note = null }, conn = null) {
      const T_THEMES = tbl(prefix, 'themes');
      const T_TV = tbl(prefix, 'theme_versions');
      const existing = await query(
        `SELECT * FROM ${T_THEMES} WHERE tenant_id = ? AND scope = ? AND branch_id <=> ? LIMIT 1`,
        [tenantId, scope, branchId ?? null],
        conn
      );
      let themeId;
      let nextVersion = 1;
      if (existing.length) {
        themeId = existing[0].id;
        nextVersion = Number(existing[0].version || 0) + 1;
        await query(
          `UPDATE ${T_THEMES} SET name = ?, tokens_json = ?, is_active = 1, version = ?, updated_by = ? WHERE id = ?`,
          [String(name || existing[0].name).slice(0, 120), JSON.stringify(tokens), nextVersion, updatedBy, themeId],
          conn
        );
      } else {
        const res = await query(
          `INSERT INTO ${T_THEMES} (tenant_id, branch_id, scope, name, tokens_json, is_active, version, updated_by)
           VALUES (?, ?, ?, ?, ?, 1, 1, ?)`,
          [tenantId, branchId ?? null, scope, String(name || 'Custom Theme').slice(0, 120), JSON.stringify(tokens), updatedBy],
          conn
        );
        themeId = res.insertId;
      }
      await query(
        `INSERT INTO ${T_TV} (theme_id, tenant_id, version, name, tokens_json, saved_by, note)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [themeId, tenantId, nextVersion, String(name || 'Custom Theme').slice(0, 120), JSON.stringify(tokens), updatedBy, note ? String(note).slice(0, 240) : null],
        conn
      );
      return { id: themeId, version: nextVersion, scope, branch_id: branchId ?? null };
    },

    async rollbackThemeVersion(tenantId, themeId, version, updatedBy = null, conn = null) {
      const T_THEMES = tbl(prefix, 'themes');
      const T_TV = tbl(prefix, 'theme_versions');
      const vers = await query(
        `SELECT * FROM ${T_TV} WHERE theme_id = ? AND tenant_id = ? AND version = ? LIMIT 1`,
        [Number(themeId), tenantId, Number(version)],
        conn
      );
      if (!vers.length) return null;
      const target = vers[0];
      const tokens = parseJsonCol(target.tokens_json, {});
      const cur = await query(`SELECT version FROM ${T_THEMES} WHERE id = ? AND tenant_id = ? LIMIT 1`, [Number(themeId), tenantId], conn);
      const nextVersion = Number(cur[0]?.version || 0) + 1;
      await query(
        `UPDATE ${T_THEMES} SET name = ?, tokens_json = ?, version = ?, updated_by = ? WHERE id = ? AND tenant_id = ?`,
        [target.name, JSON.stringify(tokens), nextVersion, updatedBy, Number(themeId), tenantId],
        conn
      );
      await query(
        `INSERT INTO ${T_TV} (theme_id, tenant_id, version, name, tokens_json, saved_by, note)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [Number(themeId), tenantId, nextVersion, target.name, JSON.stringify(tokens), updatedBy, `Rolled back to v${version}`],
        conn
      );
      return { id: Number(themeId), version: nextVersion, tokens };
    },

    async deleteTheme(tenantId, { scope = 'global', branchId = null } = {}, conn = null) {
      const T_THEMES = tbl(prefix, 'themes');
      const existing = await query(
        `SELECT id FROM ${T_THEMES} WHERE tenant_id = ? AND scope = ? AND branch_id <=> ? LIMIT 1`,
        [tenantId, scope, branchId ?? null],
        conn
      );
      if (!existing.length) return false;
      await query(`DELETE FROM ${T_THEMES} WHERE id = ? AND tenant_id = ?`, [existing[0].id, tenantId], conn);
      return true;
    },

    async getMaterialRefByKey(tenantId, idempotencyKey, conn = null) {
      const T_MR = tbl(prefix, 'booking_item_material_refs');
      const rows = await query(
        `SELECT * FROM ${T_MR} WHERE tenant_id = ? AND idempotency_key = ? LIMIT 1`,
        [tenantId, String(idempotencyKey)],
        conn
      ).catch(() => []);
      if (!rows.length) return null;
      return { ...rows[0], materials_json: parseJsonCol(rows[0].materials_json, []) };
    },

    async listMaterialRefsByBookingItem(tenantId, bookingItemId, conn = null) {
      const T_MR = tbl(prefix, 'booking_item_material_refs');
      const rows = await query(
        `SELECT * FROM ${T_MR} WHERE tenant_id = ? AND booking_item_id = ? ORDER BY created_at DESC`,
        [tenantId, Number(bookingItemId)],
        conn
      ).catch(() => []);
      return rows.map((r) => ({ ...r, materials_json: parseJsonCol(r.materials_json, []) }));
    },

    async upsertMaterialRef(tenantId, data, conn = null) {
      const T_MR = tbl(prefix, 'booking_item_material_refs');
      await query(
        `INSERT INTO ${T_MR}
         (tenant_id, booking_item_id, idempotency_key, external_reservation_id, external_consumption_id, status, materials_json, last_error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           external_reservation_id = COALESCE(VALUES(external_reservation_id), external_reservation_id),
           external_consumption_id = COALESCE(VALUES(external_consumption_id), external_consumption_id),
           status = VALUES(status),
           materials_json = VALUES(materials_json),
           last_error = VALUES(last_error)`,
        [
          tenantId,
          Number(data.booking_item_id),
          String(data.idempotency_key),
          data.external_reservation_id ?? null,
          data.external_consumption_id ?? null,
          data.status || 'pending',
          JSON.stringify(data.materials_json || []),
          data.last_error ? String(data.last_error).slice(0, 400) : null,
        ],
        conn
      );
      return this.getMaterialRefByKey(tenantId, data.idempotency_key, conn);
    },

    async createInAppNotification(entry, conn = null) {
      const T_NOTIF = tbl(prefix, 'in_app_notifications');
      const res = await query(
        `INSERT INTO ${T_NOTIF}
         (tenant_id, recipient_user_id, recipient_role, booking_id, title, message, event_type)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.tenantId || 'default',
          String(entry.recipientUserId),
          entry.recipientRole || 'customer',
          entry.bookingId ?? null,
          String(entry.title).slice(0, 180),
          String(entry.message).slice(0, 600),
          String(entry.eventType || 'booking.event').slice(0, 80),
        ],
        conn
      );
      return { id: res.insertId, ...entry, is_read: 0, created_at: new Date().toISOString() };
    },

    async listInAppNotifications(tenantId, recipientUserId, { unreadOnly = false, limit = 30 } = {}, conn = null) {
      const T_NOTIF = tbl(prefix, 'in_app_notifications');
      const where = unreadOnly
        ? 'WHERE tenant_id = ? AND recipient_user_id = ? AND is_read = 0'
        : 'WHERE tenant_id = ? AND recipient_user_id = ?';
      return query(
        `SELECT * FROM ${T_NOTIF} ${where} ORDER BY created_at DESC LIMIT ?`,
        [tenantId, String(recipientUserId), Number(limit)],
        conn
      );
    },

    async markNotificationRead(tenantId, recipientUserId, notificationId, conn = null) {
      const T_NOTIF = tbl(prefix, 'in_app_notifications');
      await query(
        `UPDATE ${T_NOTIF} SET is_read = 1, read_at = NOW() WHERE id = ? AND tenant_id = ? AND recipient_user_id = ?`,
        [Number(notificationId), tenantId, String(recipientUserId)],
        conn
      );
    },
  };
}
