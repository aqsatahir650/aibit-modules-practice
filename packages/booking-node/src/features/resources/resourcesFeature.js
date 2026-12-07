import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import { NotFoundError, ValidationError } from '../../core/errors/AppError.js';
import { assertPositiveInt } from '../../core/validation/validators.js';

export function createResourcesService({ db, auditLog }) {
  async function listResourceTypes(tenantId = 'default') {
    const [rows] = await db.query(
      'SELECT * FROM booking_resource_types WHERE tenant_id = ? AND is_active = 1 ORDER BY id ASC',
      [tenantId]
    );
    return rows;
  }

  async function listResources(tenantId = 'default', { includeInactive = false, serviceId = null } = {}) {
    let sql = `
      SELECT r.*, rt.code AS resource_type_code, rt.label AS resource_type_label, l.name AS location_name
      FROM booking_resources r
      LEFT JOIN booking_resource_types rt ON r.resource_type_id = rt.id
      LEFT JOIN booking_locations l ON r.location_id = l.id
      WHERE r.tenant_id = ?
    `;
    const params = [tenantId];
    if (!includeInactive) {
      sql += ' AND r.is_active = 1';
    }
    if (serviceId) {
      sql += ' AND EXISTS (SELECT 1 FROM booking_resource_services rs WHERE rs.resource_id = r.id AND rs.service_id = ?)';
      params.push(Number(serviceId));
    }
    sql += ' ORDER BY r.id ASC';
    const [resources] = await db.query(sql, params);
    const [links] = await db.query(
      `SELECT rs.resource_id, rs.service_id FROM booking_resource_services rs
       JOIN booking_resources r ON r.id = rs.resource_id WHERE r.tenant_id = ?`,
      [tenantId]
    );
    const linkMap = new Map();
    for (const l of links) {
      if (!linkMap.has(l.resource_id)) linkMap.set(l.resource_id, []);
      linkMap.get(l.resource_id).push(l.service_id);
    }
    return resources.map((r) => ({ ...r, service_ids: linkMap.get(r.id) || [] }));
  }

  async function getResourceById(tenantId = 'default', id) {
    const numId = assertPositiveInt(id, 'resource id');
    const [rows] = await db.query(
      `SELECT r.*, rt.code AS resource_type_code, rt.label AS resource_type_label, l.name AS location_name
       FROM booking_resources r
       LEFT JOIN booking_resource_types rt ON r.resource_type_id = rt.id
       LEFT JOIN booking_locations l ON r.location_id = l.id
       WHERE r.id = ? AND r.tenant_id = ?`,
      [numId, tenantId]
    );
    if (!rows.length) throw new NotFoundError('Resource not found.');
    const [links] = await db.query(
      'SELECT service_id FROM booking_resource_services WHERE resource_id = ?',
      [numId]
    );
    return { ...rows[0], service_ids: links.map((l) => l.service_id) };
  }

  async function createResource(tenantId = 'default', data, actor) {
    if (!data?.name?.trim()) throw new ValidationError('Resource name is required.');
    const createdId = await db.withTransaction(async (tx) => {
      const [res] = await tx.query(
        `INSERT INTO booking_resources
          (tenant_id, resource_type_id, location_id, name, email, description, capacity, rules_override, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          data.resource_type_id || null,
          data.location_id || null,
          data.name.trim(),
          data.email || null,
          data.description || null,
          Math.max(1, Number(data.capacity || 1)),
          data.rules_override ? JSON.stringify(data.rules_override) : null,
          data.is_active === false ? 0 : 1,
        ]
      );
      if (Array.isArray(data.service_ids)) {
        for (const sId of data.service_ids) {
          await tx.query(
            'INSERT IGNORE INTO booking_resource_services (resource_id, service_id) VALUES (?, ?)',
            [res.insertId, Number(sId)]
          );
        }
      }
      return res.insertId;
    });
    const created = await getResourceById(tenantId, createdId);
    await auditLog?.log(tenantId, 'resource.created', 'resource', createdId, null, created, actor);
    return created;
  }

  async function updateResource(tenantId = 'default', id, data, actor) {
    const existing = await getResourceById(tenantId, id);
    await db.withTransaction(async (tx) => {
      await tx.query(
        `UPDATE booking_resources SET
          resource_type_id = ?, location_id = ?, name = ?, email = ?, description = ?,
          capacity = ?, rules_override = ?, is_active = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          data.resource_type_id !== undefined ? data.resource_type_id : existing.resource_type_id,
          data.location_id !== undefined ? data.location_id : existing.location_id,
          data.name !== undefined ? String(data.name).trim() : existing.name,
          data.email !== undefined ? data.email : existing.email,
          data.description !== undefined ? data.description : existing.description,
          data.capacity !== undefined ? Math.max(1, Number(data.capacity)) : existing.capacity,
          data.rules_override !== undefined
            ? (data.rules_override ? JSON.stringify(data.rules_override) : null)
            : (existing.rules_override ? JSON.stringify(existing.rules_override) : null),
          data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
          existing.id,
          tenantId,
        ]
      );
      if (Array.isArray(data.service_ids)) {
        await tx.query('DELETE FROM booking_resource_services WHERE resource_id = ?', [existing.id]);
        for (const sId of data.service_ids) {
          await tx.query(
            'INSERT IGNORE INTO booking_resource_services (resource_id, service_id) VALUES (?, ?)',
            [existing.id, Number(sId)]
          );
        }
      }
    });
    const updated = await getResourceById(tenantId, existing.id);
    await auditLog?.log(tenantId, 'resource.updated', 'resource', existing.id, existing, updated, actor);
    return updated;
  }

  async function removeOrDeactivateResource(tenantId = 'default', id, actor) {
    const existing = await getResourceById(tenantId, id);
    const [refRows] = await db.query(
      'SELECT COUNT(*) AS cnt FROM booking_reservations WHERE resource_id = ? AND tenant_id = ?',
      [existing.id, tenantId]
    );
    if (Number(refRows[0]?.cnt || 0) > 0) {
      await db.query('UPDATE booking_resources SET is_active = 0 WHERE id = ? AND tenant_id = ?', [existing.id, tenantId]);
      await auditLog?.log(tenantId, 'resource.deactivated', 'resource', existing.id, existing, { is_active: 0 }, actor);
      return { id: existing.id, deactivated: true, deleted: false };
    }
    await db.query('DELETE FROM booking_resources WHERE id = ? AND tenant_id = ?', [existing.id, tenantId]);
    await auditLog?.log(tenantId, 'resource.deleted', 'resource', existing.id, existing, null, actor);
    return { id: existing.id, deactivated: false, deleted: true };
  }

  return {
    listResourceTypes,
    listResources,
    getResourceById,
    createResource,
    updateResource,
    removeOrDeactivateResource,
  };
}

export function createResourcesRouter({ resourcesService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.get('/types', featureRegistry.requireFeature('resourceManagement'), async (req, res, next) => {
    try {
      const data = await resourcesService.listResourceTypes(req.bookingTenantId || 'default');
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.get('/', featureRegistry.requireFeature('resourceManagement'), async (req, res, next) => {
    try {
      const data = await resourcesService.listResources(req.bookingTenantId || 'default', {
        includeInactive: req.query.includeInactive === 'true',
        serviceId: req.query.serviceId,
      });
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.get('/:id', featureRegistry.requireFeature('resourceManagement'), async (req, res, next) => {
    try {
      const data = await resourcesService.getResourceById(req.bookingTenantId || 'default', req.params.id);
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.post(
    '/',
    featureRegistry.requireFeature('resourceManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_RESOURCES),
    async (req, res, next) => {
      try {
        const data = await resourcesService.createResource(req.bookingTenantId || 'default', req.body, req.bookingActor);
        res.status(201).json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.put(
    '/:id',
    featureRegistry.requireFeature('resourceManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_RESOURCES),
    async (req, res, next) => {
      try {
        const data = await resourcesService.updateResource(req.bookingTenantId || 'default', req.params.id, req.body, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.delete(
    '/:id',
    featureRegistry.requireFeature('resourceManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_RESOURCES),
    async (req, res, next) => {
      try {
        const data = await resourcesService.removeOrDeactivateResource(req.bookingTenantId || 'default', req.params.id, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
