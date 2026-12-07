import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import { NotFoundError, ValidationError } from '../../core/errors/AppError.js';
import { assertPositiveInt } from '../../core/validation/validators.js';

export function createServicesService({ db, auditLog }) {
  async function listCategories(tenantId = 'default') {
    const [rows] = await db.query(
      'SELECT * FROM booking_service_categories WHERE tenant_id = ? AND is_active = 1 ORDER BY sort_order ASC, name ASC',
      [tenantId]
    );
    return rows;
  }

  async function createCategory(tenantId = 'default', data, actor) {
    if (!data?.name?.trim()) throw new ValidationError('Category name is required.');
    const slug = (data.slug || data.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const [res] = await db.query(
      `INSERT INTO booking_service_categories (tenant_id, name, slug, description, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [tenantId, data.name.trim(), slug, data.description || null, Number(data.sort_order || 0)]
    );
    const [rows] = await db.query('SELECT * FROM booking_service_categories WHERE id = ?', [res.insertId]);
    await auditLog?.log(tenantId, 'category.created', 'service_category', res.insertId, null, rows[0], actor);
    return rows[0];
  }

  async function listServices(tenantId = 'default', { includeInactive = false, categoryId = null } = {}) {
    let sql = `
      SELECT s.*, c.name AS category_name
      FROM booking_services s
      LEFT JOIN booking_service_categories c ON s.category_id = c.id
      WHERE s.tenant_id = ?
    `;
    const params = [tenantId];
    if (!includeInactive) {
      sql += ' AND s.is_active = 1';
    }
    if (categoryId) {
      sql += ' AND s.category_id = ?';
      params.push(Number(categoryId));
    }
    sql += ' ORDER BY s.id ASC';
    const [services] = await db.query(sql, params);
    const [links] = await db.query(
      `SELECT rs.service_id, rs.resource_id FROM booking_resource_services rs
       JOIN booking_services s ON s.id = rs.service_id WHERE s.tenant_id = ?`,
      [tenantId]
    );
    const linkMap = new Map();
    for (const l of links) {
      if (!linkMap.has(l.service_id)) linkMap.set(l.service_id, []);
      linkMap.get(l.service_id).push(l.resource_id);
    }
    return services.map((s) => ({
      ...s,
      resource_ids: linkMap.get(s.id) || [],
    }));
  }

  async function getServiceById(tenantId = 'default', id) {
    const numId = assertPositiveInt(id, 'service id');
    const [rows] = await db.query(
      `SELECT s.*, c.name AS category_name FROM booking_services s
       LEFT JOIN booking_service_categories c ON s.category_id = c.id
       WHERE s.id = ? AND s.tenant_id = ?`,
      [numId, tenantId]
    );
    if (!rows.length) throw new NotFoundError('Service not found.');
    const [links] = await db.query(
      'SELECT resource_id FROM booking_resource_services WHERE service_id = ?',
      [numId]
    );
    return { ...rows[0], resource_ids: links.map((l) => l.resource_id) };
  }

  async function createService(tenantId = 'default', data, actor) {
    if (!data?.name?.trim()) throw new ValidationError('Service name is required.');
    const duration = assertPositiveInt(data.duration_minutes || 60, 'duration_minutes');
    const priceMinor = Math.max(0, Math.round(Number(data.price_minor_units ?? 0)));

    const created = await db.withTransaction(async (tx) => {
      const [res] = await tx.query(
        `INSERT INTO booking_services
          (tenant_id, category_id, name, description, duration_minutes, min_duration_minutes, max_duration_minutes,
           price_minor_units, currency, buffer_before_minutes, buffer_after_minutes, capacity, booking_mode, rules_override, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          data.category_id || null,
          data.name.trim(),
          data.description || null,
          duration,
          data.min_duration_minutes ? Number(data.min_duration_minutes) : null,
          data.max_duration_minutes ? Number(data.max_duration_minutes) : null,
          priceMinor,
          String(data.currency || 'PKR').slice(0, 3).toUpperCase(),
          data.buffer_before_minutes !== undefined && data.buffer_before_minutes !== null && data.buffer_before_minutes !== ''
            ? Number(data.buffer_before_minutes) : null,
          data.buffer_after_minutes !== undefined && data.buffer_after_minutes !== null && data.buffer_after_minutes !== ''
            ? Number(data.buffer_after_minutes) : null,
          Math.max(1, Number(data.capacity || 1)),
          data.booking_mode || null,
          data.rules_override ? JSON.stringify(data.rules_override) : null,
          data.is_active === false ? 0 : 1,
        ]
      );
      if (Array.isArray(data.resource_ids)) {
        for (const rId of data.resource_ids) {
          await tx.query(
            'INSERT IGNORE INTO booking_resource_services (resource_id, service_id) VALUES (?, ?)',
            [Number(rId), res.insertId]
          );
        }
      }
      return res.insertId;
    });

    const service = await getServiceById(tenantId, created);
    await auditLog?.log(tenantId, 'service.created', 'service', created, null, service, actor);
    return service;
  }

  async function updateService(tenantId = 'default', id, data, actor) {
    const existing = await getServiceById(tenantId, id);
    await db.withTransaction(async (tx) => {
      await tx.query(
        `UPDATE booking_services SET
          category_id = ?, name = ?, description = ?, duration_minutes = ?,
          min_duration_minutes = ?, max_duration_minutes = ?, price_minor_units = ?,
          currency = ?, buffer_before_minutes = ?, buffer_after_minutes = ?,
          capacity = ?, booking_mode = ?, rules_override = ?, is_active = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          data.category_id !== undefined ? data.category_id : existing.category_id,
          data.name !== undefined ? String(data.name).trim() : existing.name,
          data.description !== undefined ? data.description : existing.description,
          data.duration_minutes !== undefined ? assertPositiveInt(data.duration_minutes, 'duration_minutes') : existing.duration_minutes,
          data.min_duration_minutes !== undefined ? data.min_duration_minutes : existing.min_duration_minutes,
          data.max_duration_minutes !== undefined ? data.max_duration_minutes : existing.max_duration_minutes,
          data.price_minor_units !== undefined ? Math.max(0, Math.round(Number(data.price_minor_units))) : existing.price_minor_units,
          data.currency !== undefined ? String(data.currency).slice(0, 3).toUpperCase() : existing.currency,
          data.buffer_before_minutes !== undefined ? data.buffer_before_minutes : existing.buffer_before_minutes,
          data.buffer_after_minutes !== undefined ? data.buffer_after_minutes : existing.buffer_after_minutes,
          data.capacity !== undefined ? Math.max(1, Number(data.capacity)) : existing.capacity,
          data.booking_mode !== undefined ? data.booking_mode : existing.booking_mode,
          data.rules_override !== undefined
            ? (data.rules_override ? JSON.stringify(data.rules_override) : null)
            : (existing.rules_override ? JSON.stringify(existing.rules_override) : null),
          data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
          existing.id,
          tenantId,
        ]
      );
      if (Array.isArray(data.resource_ids)) {
        await tx.query('DELETE FROM booking_resource_services WHERE service_id = ?', [existing.id]);
        for (const rId of data.resource_ids) {
          await tx.query(
            'INSERT IGNORE INTO booking_resource_services (resource_id, service_id) VALUES (?, ?)',
            [Number(rId), existing.id]
          );
        }
      }
    });
    const updated = await getServiceById(tenantId, existing.id);
    await auditLog?.log(tenantId, 'service.updated', 'service', existing.id, existing, updated, actor);
    return updated;
  }

  async function removeOrDeactivateService(tenantId = 'default', id, actor) {
    const existing = await getServiceById(tenantId, id);
    const [refRows] = await db.query(
      'SELECT COUNT(*) AS cnt FROM booking_reservations WHERE service_id = ? AND tenant_id = ?',
      [existing.id, tenantId]
    );
    const hasBookings = Number(refRows[0]?.cnt || 0) > 0;
    if (hasBookings) {
      await db.query('UPDATE booking_services SET is_active = 0 WHERE id = ? AND tenant_id = ?', [existing.id, tenantId]);
      await auditLog?.log(tenantId, 'service.deactivated', 'service', existing.id, existing, { is_active: 0 }, actor);
      return { id: existing.id, deactivated: true, deleted: false };
    }
    await db.query('DELETE FROM booking_services WHERE id = ? AND tenant_id = ?', [existing.id, tenantId]);
    await auditLog?.log(tenantId, 'service.deleted', 'service', existing.id, existing, null, actor);
    return { id: existing.id, deactivated: false, deleted: true };
  }

  return {
    listCategories,
    createCategory,
    listServices,
    getServiceById,
    createService,
    updateService,
    removeOrDeactivateService,
  };
}

export function createServicesRouter({ servicesService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.get('/categories', featureRegistry.requireFeature('serviceManagement'), async (req, res, next) => {
    try {
      const tenantId = req.bookingTenantId || 'default';
      const data = await servicesService.listCategories(tenantId);
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.post(
    '/categories',
    featureRegistry.requireFeature('serviceManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_SERVICES),
    async (req, res, next) => {
      try {
        const data = await servicesService.createCategory(req.bookingTenantId || 'default', req.body, req.bookingActor);
        res.status(201).json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.get('/', featureRegistry.requireFeature('serviceManagement'), async (req, res, next) => {
    try {
      const includeInactive = req.query.includeInactive === 'true';
      const data = await servicesService.listServices(req.bookingTenantId || 'default', {
        includeInactive,
        categoryId: req.query.categoryId,
      });
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.get('/:id', featureRegistry.requireFeature('serviceManagement'), async (req, res, next) => {
    try {
      const data = await servicesService.getServiceById(req.bookingTenantId || 'default', req.params.id);
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.post(
    '/',
    featureRegistry.requireFeature('serviceManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_SERVICES),
    async (req, res, next) => {
      try {
        const data = await servicesService.createService(req.bookingTenantId || 'default', req.body, req.bookingActor);
        res.status(201).json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.put(
    '/:id',
    featureRegistry.requireFeature('serviceManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_SERVICES),
    async (req, res, next) => {
      try {
        const data = await servicesService.updateService(req.bookingTenantId || 'default', req.params.id, req.body, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.delete(
    '/:id',
    featureRegistry.requireFeature('serviceManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_SERVICES),
    async (req, res, next) => {
      try {
        const data = await servicesService.removeOrDeactivateService(req.bookingTenantId || 'default', req.params.id, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
