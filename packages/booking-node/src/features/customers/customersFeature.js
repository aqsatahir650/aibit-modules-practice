import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import { NotFoundError, ValidationError } from '../../core/errors/AppError.js';
import { assertPositiveInt, assertValidEmail } from '../../core/validation/validators.js';

export function createCustomersService({ db, auditLog }) {
  async function findOrCreateCustomerTx(tx, tenantId = 'default', payload) {
    if (!payload?.full_name?.trim()) {
      throw new ValidationError('Customer full name is required.');
    }
    const email = assertValidEmail(payload.email, 'customer email');
    const [existing] = await tx.query(
      'SELECT * FROM booking_customers WHERE tenant_id = ? AND email = ? FOR UPDATE',
      [tenantId, email]
    );
    if (existing.length > 0) {
      const cust = existing[0];
      await tx.query(
        `UPDATE booking_customers SET full_name = ?, phone = COALESCE(?, phone), external_customer_id = COALESCE(?, external_customer_id)
         WHERE id = ?`,
        [payload.full_name.trim(), payload.phone || null, payload.external_customer_id || null, cust.id]
      );
      return { ...cust, full_name: payload.full_name.trim(), phone: payload.phone || cust.phone };
    }
    const [res] = await tx.query(
      `INSERT INTO booking_customers (tenant_id, external_customer_id, full_name, email, phone, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        tenantId,
        payload.external_customer_id || null,
        payload.full_name.trim(),
        email,
        payload.phone || null,
        payload.notes || null,
      ]
    );
    const [rows] = await tx.query('SELECT * FROM booking_customers WHERE id = ?', [res.insertId]);
    return rows[0];
  }

  async function listCustomers(tenantId = 'default', { search = '', page = 1, pageSize = 20 } = {}) {
    const offset = (Math.max(1, Number(page)) - 1) * Math.max(1, Number(pageSize));
    const limit = Math.min(100, Math.max(1, Number(pageSize)));
    let where = 'WHERE c.tenant_id = ?';
    const params = [tenantId];
    if (search && search.trim()) {
      const like = `%${search.trim()}%`;
      where += ' AND (c.full_name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)';
      params.push(like, like, like);
    }
    const [countRows] = await db.query(`SELECT COUNT(*) AS total FROM booking_customers c ${where}`, params);
    const [rows] = await db.query(
      `SELECT c.*,
        (SELECT COUNT(*) FROM booking_reservations r WHERE r.customer_id = c.id) AS total_bookings,
        (SELECT MAX(r.start_at) FROM booking_reservations r WHERE r.customer_id = c.id) AS last_booking_at
       FROM booking_customers c
       ${where}
       ORDER BY c.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    return { items: rows, total: Number(countRows[0]?.total || 0), page: Number(page), pageSize: limit };
  }

  async function getCustomerById(tenantId = 'default', id) {
    const numId = assertPositiveInt(id, 'customer id');
    const [rows] = await db.query(
      'SELECT * FROM booking_customers WHERE id = ? AND tenant_id = ?',
      [numId, tenantId]
    );
    if (!rows.length) throw new NotFoundError('Customer not found.');
    const [bookings] = await db.query(
      `SELECT r.*, s.name AS service_name, res.name AS resource_name
       FROM booking_reservations r
       JOIN booking_services s ON s.id = r.service_id
       JOIN booking_resources res ON res.id = r.resource_id
       WHERE r.customer_id = ? AND r.tenant_id = ?
       ORDER BY r.start_at DESC`,
      [numId, tenantId]
    );
    return { ...rows[0], bookings };
  }

  async function updateCustomer(tenantId = 'default', id, data, actor) {
    const existing = await getCustomerById(tenantId, id);
    const nextEmail = data.email ? assertValidEmail(data.email) : existing.email;
    await db.query(
      `UPDATE booking_customers SET full_name = ?, email = ?, phone = ?, notes = ?, max_bookings_override = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        data.full_name !== undefined ? String(data.full_name).trim() : existing.full_name,
        nextEmail,
        data.phone !== undefined ? data.phone : existing.phone,
        data.notes !== undefined ? data.notes : existing.notes,
        data.max_bookings_override !== undefined ? data.max_bookings_override : existing.max_bookings_override,
        existing.id,
        tenantId,
      ]
    );
    const updated = await getCustomerById(tenantId, existing.id);
    await auditLog?.log(tenantId, 'customer.updated', 'customer', existing.id, existing, updated, actor);
    return updated;
  }

  return { findOrCreateCustomerTx, listCustomers, getCustomerById, updateCustomer };
}

export function createCustomersRouter({ customersService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.get(
    '/',
    featureRegistry.requireFeature('customerManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_CUSTOMERS),
    async (req, res, next) => {
      try {
        const data = await customersService.listCustomers(req.bookingTenantId || 'default', {
          search: req.query.search || '',
          page: req.query.page || 1,
          pageSize: req.query.pageSize || 20,
        });
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.get(
    '/:id',
    featureRegistry.requireFeature('customerManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_CUSTOMERS),
    async (req, res, next) => {
      try {
        const data = await customersService.getCustomerById(req.bookingTenantId || 'default', req.params.id);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.put(
    '/:id',
    featureRegistry.requireFeature('customerManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_CUSTOMERS),
    async (req, res, next) => {
      try {
        const data = await customersService.updateCustomer(req.bookingTenantId || 'default', req.params.id, req.body, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
