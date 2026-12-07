import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import { NotFoundError, ValidationError } from '../../core/errors/AppError.js';
import { assertPositiveInt } from '../../core/validation/validators.js';

const SUPPORTED_FIELD_TYPES = new Set([
  'text', 'textarea', 'email', 'tel', 'number', 'date', 'time',
  'select', 'multiselect', 'radio', 'checkbox', 'boolean', 'url',
]);

export function createCustomFieldsService({ db, auditLog }) {
  async function listFields(tenantId = 'default', { serviceId = null, includeArchived = false } = {}) {
    let sql = 'SELECT * FROM booking_custom_fields WHERE tenant_id = ?';
    const params = [tenantId];
    if (!includeArchived) sql += ' AND is_archived = 0';
    if (serviceId) {
      sql += ' AND (service_id IS NULL OR service_id = ?)';
      params.push(Number(serviceId));
    }
    sql += ' ORDER BY sort_order ASC, id ASC';
    const [rows] = await db.query(sql, params);
    return rows;
  }

  async function createField(tenantId = 'default', data, actor) {
    if (!data?.field_key?.trim() || !/^[a-zA-Z][a-zA-Z0-9_]{1,70}$/.test(data.field_key.trim())) {
      throw new ValidationError('field_key must start with a letter and contain only letters, numbers, or underscores.');
    }
    if (!SUPPORTED_FIELD_TYPES.has(data.field_type)) {
      throw new ValidationError(`Unsupported field_type "${data.field_type}".`);
    }
    if (!data.label?.trim()) {
      throw new ValidationError('Field label is required.');
    }

    const [res] = await db.query(
      `INSERT INTO booking_custom_fields
        (tenant_id, field_key, version, field_type, label, placeholder, help_text, field_group,
         service_id, is_required, is_visible, sort_order, default_value, options_json, validation_json, visibility_rule_json)
       VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tenantId,
        data.field_key.trim(),
        data.field_type,
        data.label.trim(),
        data.placeholder || null,
        data.help_text || null,
        data.field_group || null,
        data.service_id ? Number(data.service_id) : null,
        data.is_required ? 1 : 0,
        data.is_visible === false ? 0 : 1,
        Number(data.sort_order || 0),
        data.default_value !== undefined ? String(data.default_value) : null,
        data.options_json ? JSON.stringify(data.options_json) : null,
        data.validation_json ? JSON.stringify(data.validation_json) : null,
        data.visibility_rule_json ? JSON.stringify(data.visibility_rule_json) : null,
      ]
    );
    const [rows] = await db.query('SELECT * FROM booking_custom_fields WHERE id = ?', [res.insertId]);
    await auditLog?.log(tenantId, 'customField.created', 'custom_field', res.insertId, null, rows[0], actor);
    return rows[0];
  }

  async function updateField(tenantId = 'default', id, data, actor) {
    const numId = assertPositiveInt(id, 'custom field id');
    const [rows] = await db.query(
      'SELECT * FROM booking_custom_fields WHERE id = ? AND tenant_id = ?',
      [numId, tenantId]
    );
    if (!rows.length) throw new NotFoundError('Custom field not found.');
    const existing = rows[0];

    await db.query(
      `UPDATE booking_custom_fields SET
        label = ?, placeholder = ?, help_text = ?, field_group = ?, service_id = ?,
        is_required = ?, is_visible = ?, sort_order = ?, default_value = ?,
        options_json = ?, validation_json = ?, visibility_rule_json = ?, version = version + 1
       WHERE id = ? AND tenant_id = ?`,
      [
        data.label !== undefined ? String(data.label).trim() : existing.label,
        data.placeholder !== undefined ? data.placeholder : existing.placeholder,
        data.help_text !== undefined ? data.help_text : existing.help_text,
        data.field_group !== undefined ? data.field_group : existing.field_group,
        data.service_id !== undefined ? (data.service_id ? Number(data.service_id) : null) : existing.service_id,
        data.is_required !== undefined ? (data.is_required ? 1 : 0) : existing.is_required,
        data.is_visible !== undefined ? (data.is_visible ? 1 : 0) : existing.is_visible,
        data.sort_order !== undefined ? Number(data.sort_order) : existing.sort_order,
        data.default_value !== undefined ? data.default_value : existing.default_value,
        data.options_json !== undefined ? (data.options_json ? JSON.stringify(data.options_json) : null) : (existing.options_json ? JSON.stringify(existing.options_json) : null),
        data.validation_json !== undefined ? (data.validation_json ? JSON.stringify(data.validation_json) : null) : (existing.validation_json ? JSON.stringify(existing.validation_json) : null),
        data.visibility_rule_json !== undefined ? (data.visibility_rule_json ? JSON.stringify(data.visibility_rule_json) : null) : (existing.visibility_rule_json ? JSON.stringify(existing.visibility_rule_json) : null),
        numId,
        tenantId,
      ]
    );
    const [updated] = await db.query('SELECT * FROM booking_custom_fields WHERE id = ?', [numId]);
    await auditLog?.log(tenantId, 'customField.updated', 'custom_field', numId, existing, updated[0], actor);
    return updated[0];
  }

  async function archiveOrDeleteField(tenantId = 'default', id, actor) {
    const numId = assertPositiveInt(id, 'custom field id');
    const [rows] = await db.query('SELECT * FROM booking_custom_fields WHERE id = ? AND tenant_id = ?', [numId, tenantId]);
    if (!rows.length) throw new NotFoundError('Custom field not found.');

    const [refs] = await db.query('SELECT COUNT(*) AS cnt FROM booking_custom_field_values WHERE custom_field_id = ?', [numId]);
    if (Number(refs[0]?.cnt || 0) > 0) {
      await db.query('UPDATE booking_custom_fields SET is_archived = 1, is_visible = 0 WHERE id = ?', [numId]);
      await auditLog?.log(tenantId, 'customField.archived', 'custom_field', numId, rows[0], { is_archived: 1 }, actor);
      return { id: numId, archived: true, deleted: false };
    }
    await db.query('DELETE FROM booking_custom_fields WHERE id = ? AND tenant_id = ?', [numId, tenantId]);
    await auditLog?.log(tenantId, 'customField.deleted', 'custom_field', numId, rows[0], null, actor);
    return { id: numId, archived: false, deleted: true };
  }

  return { listFields, createField, updateField, archiveOrDeleteField };
}

export function createCustomFieldsRouter({ customFieldsService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.get('/', featureRegistry.requireFeature('customFields'), async (req, res, next) => {
    try {
      const data = await customFieldsService.listFields(req.bookingTenantId || 'default', {
        serviceId: req.query.serviceId || null,
        includeArchived: req.query.includeArchived === 'true',
      });
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.post(
    '/',
    featureRegistry.requireFeature('customFields'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_SETTINGS),
    async (req, res, next) => {
      try {
        const data = await customFieldsService.createField(req.bookingTenantId || 'default', req.body, req.bookingActor);
        res.status(201).json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.put(
    '/:id',
    featureRegistry.requireFeature('customFields'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_SETTINGS),
    async (req, res, next) => {
      try {
        const data = await customFieldsService.updateField(req.bookingTenantId || 'default', req.params.id, req.body, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.delete(
    '/:id',
    featureRegistry.requireFeature('customFields'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_SETTINGS),
    async (req, res, next) => {
      try {
        const data = await customFieldsService.archiveOrDeleteField(req.bookingTenantId || 'default', req.params.id, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
