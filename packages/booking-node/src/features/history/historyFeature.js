import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import { assertPositiveInt } from '../../core/validation/validators.js';

export function createHistoryService({ db, featureRegistry }) {
  async function logAudit(tenantId = 'default', actionType, entityType, entityId, previousValue, newValue, actor) {
    if (!featureRegistry.isEnabled('auditHistory')) return;
    try {
      await db.query(
        `INSERT INTO booking_audit_logs (tenant_id, action_type, entity_type, entity_id, previous_value, new_value, actor_id, actor_role)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          actionType,
          entityType,
          entityId !== null && entityId !== undefined ? String(entityId) : null,
          previousValue ? JSON.stringify(previousValue) : null,
          newValue ? JSON.stringify(newValue) : null,
          actor?.id ? String(actor.id) : 'system',
          actor?.role ? String(actor.role) : 'system',
        ]
      );
    } catch (err) {
      console.error('[AuditLog Error]', err?.message || err);
    }
  }

  async function getBookingHistory(tenantId = 'default', bookingId) {
    const id = assertPositiveInt(bookingId, 'booking id');
    const [statusRows] = await db.query(
      'SELECT * FROM booking_status_history WHERE tenant_id = ? AND booking_id = ? ORDER BY created_at ASC',
      [tenantId, id]
    );
    const [rescheduleRows] = await db.query(
      'SELECT * FROM booking_reschedule_history WHERE tenant_id = ? AND booking_id = ? ORDER BY created_at ASC',
      [tenantId, id]
    );
    return { statusHistory: statusRows, rescheduleHistory: rescheduleRows };
  }

  async function listAuditLogs(tenantId = 'default', { page = 1, pageSize = 25, actionType = null } = {}) {
    const limit = Math.min(100, Math.max(1, Number(pageSize)));
    const offset = (Math.max(1, Number(page)) - 1) * limit;
    let where = 'WHERE tenant_id = ?';
    const params = [tenantId];
    if (actionType) {
      where += ' AND action_type = ?';
      params.push(actionType);
    }
    const [countRows] = await db.query(`SELECT COUNT(*) AS total FROM booking_audit_logs ${where}`, params);
    const [rows] = await db.query(
      `SELECT * FROM booking_audit_logs ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    return { items: rows, total: Number(countRows[0]?.total || 0), page: Number(page), pageSize: limit };
  }

  return { log: logAudit, getBookingHistory, listAuditLogs };
}

export function createHistoryRouter({ historyService, bookingsService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.get(
    '/bookings/:id/history',
    featureRegistry.requireFeature('bookingHistory'),
    async (req, res, next) => {
      try {
        const tenantId = req.bookingTenantId || 'default';
        await bookingsService.authorizeBookingAccess(tenantId, req.params.id, req);
        const data = await historyService.getBookingHistory(tenantId, req.params.id);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.get(
    '/audit-logs',
    featureRegistry.requireFeature('auditHistory'),
    authGuard.requirePermission(PERMISSIONS.VIEW_REPORTS),
    async (req, res, next) => {
      try {
        const data = await historyService.listAuditLogs(req.bookingTenantId || 'default', {
          page: req.query.page || 1,
          pageSize: req.query.pageSize || 25,
          actionType: req.query.actionType || null,
        });
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
