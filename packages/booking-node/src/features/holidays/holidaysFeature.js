import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import { zonedDateTimeToUtc } from '../../core/availability-engine/availabilityEngine.js';
import { BOOKING_EVENTS } from '../../core/events/eventBus.js';
import { NotFoundError, ValidationError } from '../../core/errors/AppError.js';
import { assertPositiveInt, assertValidDateStr, assertValidTimeStr } from '../../core/validation/validators.js';

export function createHolidaysService({ db, getConfig, eventBus, auditLog }) {
  async function listHolidays(tenantId = 'default') {
    const [rows] = await db.query(
      `SELECT b.*, r.name AS resource_name
       FROM booking_blocked_dates b
       LEFT JOIN booking_resources r ON r.id = b.resource_id
       WHERE b.tenant_id = ?
       ORDER BY b.block_date ASC`,
      [tenantId]
    );
    return rows;
  }

  async function findAffectedConfirmedBookings(tenantId, blockDate, startTime, endTime, resourceId, timeZone) {
    const winStart = zonedDateTimeToUtc(blockDate, startTime ? startTime.slice(0, 5) : '00:00', timeZone);
    const winEnd = zonedDateTimeToUtc(blockDate, endTime ? endTime.slice(0, 5) : '23:59', timeZone);
    let sql = `
      SELECT id, booking_reference, start_at, end_at, resource_id
      FROM booking_reservations
      WHERE tenant_id = ? AND status IN ('confirmed', 'pending') AND start_at < ? AND end_at > ?
    `;
    const params = [tenantId, winEnd, winStart];
    if (resourceId) {
      sql += ' AND resource_id = ?';
      params.push(Number(resourceId));
    }
    const [rows] = await db.query(sql, params);
    return rows;
  }

  async function createHoliday(tenantId = 'default', data, actor) {
    const blockDate = assertValidDateStr(data.block_date, 'block_date');
    if (!data.title?.trim()) throw new ValidationError('Holiday title is required.');
    const startTime = data.start_time ? `${assertValidTimeStr(data.start_time, 'start_time')}:00` : null;
    const endTime = data.end_time ? `${assertValidTimeStr(data.end_time, 'end_time')}:00` : null;
    if ((startTime && !endTime) || (!startTime && endTime)) {
      throw new ValidationError('Both start_time and end_time are required for partial closures.');
    }
    if (startTime && endTime && startTime >= endTime) {
      throw new ValidationError('start_time must be before end_time.');
    }

    const config = await getConfig(tenantId);
    const affectedBookings = await findAffectedConfirmedBookings(
      tenantId,
      blockDate,
      startTime,
      endTime,
      data.resource_id || null,
      config.regional?.timezone || 'UTC'
    );

    const [res] = await db.query(
      `INSERT INTO booking_blocked_dates
        (tenant_id, resource_id, block_date, start_time, end_time, title, reason, is_recurring_yearly)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tenantId,
        data.resource_id ? Number(data.resource_id) : null,
        blockDate,
        startTime,
        endTime,
        data.title.trim(),
        data.reason || null,
        data.is_recurring_yearly ? 1 : 0,
      ]
    );
    const [rows] = await db.query('SELECT * FROM booking_blocked_dates WHERE id = ?', [res.insertId]);
    await auditLog?.log(tenantId, 'holiday.created', 'holiday', res.insertId, null, rows[0], actor);
    await eventBus?.emitAfterCommit(BOOKING_EVENTS.AVAILABILITY_CHANGED, { tenantId, holiday: rows[0] });
    return { holiday: rows[0], affectedBookings };
  }

  async function updateHoliday(tenantId = 'default', id, data, actor) {
    const numId = assertPositiveInt(id, 'holiday id');
    const [existingRows] = await db.query(
      'SELECT * FROM booking_blocked_dates WHERE id = ? AND tenant_id = ?',
      [numId, tenantId]
    );
    if (!existingRows.length) throw new NotFoundError('Holiday record not found.');
    const existing = existingRows[0];

    const blockDate = data.block_date ? assertValidDateStr(data.block_date, 'block_date') : existing.block_date;
    await db.query(
      `UPDATE booking_blocked_dates SET resource_id = ?, block_date = ?, start_time = ?, end_time = ?, title = ?, reason = ?, is_recurring_yearly = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        data.resource_id !== undefined ? (data.resource_id ? Number(data.resource_id) : null) : existing.resource_id,
        blockDate,
        data.start_time !== undefined ? (data.start_time ? `${assertValidTimeStr(data.start_time)}:00` : null) : existing.start_time,
        data.end_time !== undefined ? (data.end_time ? `${assertValidTimeStr(data.end_time)}:00` : null) : existing.end_time,
        data.title !== undefined ? String(data.title).trim() : existing.title,
        data.reason !== undefined ? data.reason : existing.reason,
        data.is_recurring_yearly !== undefined ? (data.is_recurring_yearly ? 1 : 0) : existing.is_recurring_yearly,
        numId,
        tenantId,
      ]
    );
    const [rows] = await db.query('SELECT * FROM booking_blocked_dates WHERE id = ?', [numId]);
    await auditLog?.log(tenantId, 'holiday.updated', 'holiday', numId, existing, rows[0], actor);
    await eventBus?.emitAfterCommit(BOOKING_EVENTS.AVAILABILITY_CHANGED, { tenantId, holiday: rows[0] });
    return rows[0];
  }

  async function deleteHoliday(tenantId = 'default', id, actor) {
    const numId = assertPositiveInt(id, 'holiday id');
    const [existingRows] = await db.query(
      'SELECT * FROM booking_blocked_dates WHERE id = ? AND tenant_id = ?',
      [numId, tenantId]
    );
    if (!existingRows.length) throw new NotFoundError('Holiday record not found.');
    await db.query('DELETE FROM booking_blocked_dates WHERE id = ? AND tenant_id = ?', [numId, tenantId]);
    await auditLog?.log(tenantId, 'holiday.deleted', 'holiday', numId, existingRows[0], null, actor);
    await eventBus?.emitAfterCommit(BOOKING_EVENTS.AVAILABILITY_CHANGED, { tenantId, deletedHolidayId: numId });
    return { deleted: true, id: numId };
  }

  return { listHolidays, createHoliday, updateHoliday, deleteHoliday };
}

export function createHolidaysRouter({ holidaysService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.get('/', featureRegistry.requireFeature('holidayManagement'), async (req, res, next) => {
    try {
      const data = await holidaysService.listHolidays(req.bookingTenantId || 'default');
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.post(
    '/',
    featureRegistry.requireFeature('holidayManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_AVAILABILITY),
    async (req, res, next) => {
      try {
        const data = await holidaysService.createHoliday(req.bookingTenantId || 'default', req.body, req.bookingActor);
        res.status(201).json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.put(
    '/:id',
    featureRegistry.requireFeature('holidayManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_AVAILABILITY),
    async (req, res, next) => {
      try {
        const data = await holidaysService.updateHoliday(req.bookingTenantId || 'default', req.params.id, req.body, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.delete(
    '/:id',
    featureRegistry.requireFeature('holidayManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_AVAILABILITY),
    async (req, res, next) => {
      try {
        const data = await holidaysService.deleteHoliday(req.bookingTenantId || 'default', req.params.id, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
