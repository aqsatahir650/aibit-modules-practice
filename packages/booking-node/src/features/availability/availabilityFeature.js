import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import {
  calculateAvailableSlotsForResource,
  getDayOfWeekInTimeZone,
  zonedDateTimeToUtc,
} from '../../core/availability-engine/availabilityEngine.js';
import { resolveEffectiveBookingRules } from '../../core/booking-rules/bookingRulesService.js';
import { BOOKING_EVENTS } from '../../core/events/eventBus.js';
import { NotFoundError, ValidationError } from '../../core/errors/AppError.js';
import { assertPositiveInt, assertValidDateStr, assertValidTimeStr } from '../../core/validation/validators.js';

export function createAvailabilityService({ db, getConfig, eventBus, auditLog }) {
  async function listSchedules(tenantId = 'default', resourceId = null) {
    let sql = 'SELECT * FROM booking_resource_availability WHERE tenant_id = ?';
    const params = [tenantId];
    if (resourceId === 'business') {
      sql += ' AND resource_id IS NULL';
    } else if (resourceId) {
      sql += ' AND (resource_id = ? OR resource_id IS NULL)';
      params.push(Number(resourceId));
    }
    sql += ' ORDER BY resource_id IS NOT NULL, day_of_week ASC, start_time ASC';
    const [windows] = await db.query(sql, params);
    const [breaks] = await db.query(
      'SELECT * FROM booking_resource_breaks WHERE tenant_id = ? ORDER BY day_of_week ASC, start_time ASC',
      [tenantId]
    );
    return { windows, breaks };
  }

  async function createScheduleWindow(tenantId = 'default', data, actor) {
    const dayOfWeek = Number(data.day_of_week);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      throw new ValidationError('day_of_week must be between 0 (Sunday) and 6 (Saturday).');
    }
    const startTime = assertValidTimeStr(data.start_time, 'start_time');
    const endTime = assertValidTimeStr(data.end_time, 'end_time');
    if (startTime >= endTime) throw new ValidationError('start_time must be before end_time.');

    const [res] = await db.query(
      `INSERT INTO booking_resource_availability
        (tenant_id, resource_id, day_of_week, start_time, end_time, is_available, effective_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        tenantId,
        data.resource_id ? Number(data.resource_id) : null,
        dayOfWeek,
        `${startTime}:00`,
        `${endTime}:00`,
        data.is_available === false ? 0 : 1,
        data.effective_date || null,
      ]
    );
    const [rows] = await db.query('SELECT * FROM booking_resource_availability WHERE id = ?', [res.insertId]);
    await auditLog?.log(tenantId, 'availability.created', 'availability', res.insertId, null, rows[0], actor);
    await eventBus?.emitAfterCommit(BOOKING_EVENTS.AVAILABILITY_CHANGED, { tenantId, schedule: rows[0] });
    return rows[0];
  }

  async function updateScheduleWindow(tenantId = 'default', id, data, actor) {
    const numId = assertPositiveInt(id, 'availability id');
    const [existingRows] = await db.query(
      'SELECT * FROM booking_resource_availability WHERE id = ? AND tenant_id = ?',
      [numId, tenantId]
    );
    if (!existingRows.length) throw new NotFoundError('Availability window not found.');
    const existing = existingRows[0];

    const startTime = data.start_time ? `${assertValidTimeStr(data.start_time, 'start_time')}:00` : existing.start_time;
    const endTime = data.end_time ? `${assertValidTimeStr(data.end_time, 'end_time')}:00` : existing.end_time;
    if (startTime >= endTime) throw new ValidationError('start_time must be before end_time.');

    await db.query(
      `UPDATE booking_resource_availability SET day_of_week = ?, start_time = ?, end_time = ?, is_available = ?, effective_date = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        data.day_of_week !== undefined ? Number(data.day_of_week) : existing.day_of_week,
        startTime,
        endTime,
        data.is_available !== undefined ? (data.is_available ? 1 : 0) : existing.is_available,
        data.effective_date !== undefined ? data.effective_date : existing.effective_date,
        numId,
        tenantId,
      ]
    );
    const [rows] = await db.query('SELECT * FROM booking_resource_availability WHERE id = ?', [numId]);
    await auditLog?.log(tenantId, 'availability.updated', 'availability', numId, existing, rows[0], actor);
    await eventBus?.emitAfterCommit(BOOKING_EVENTS.AVAILABILITY_CHANGED, { tenantId, schedule: rows[0] });
    return rows[0];
  }

  async function createBreakWindow(tenantId = 'default', data, actor) {
    const dayOfWeek = Number(data.day_of_week);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      throw new ValidationError('day_of_week must be between 0 and 6.');
    }
    const startTime = assertValidTimeStr(data.start_time, 'start_time');
    const endTime = assertValidTimeStr(data.end_time, 'end_time');
    if (startTime >= endTime) throw new ValidationError('Break start_time must be before end_time.');

    const [res] = await db.query(
      `INSERT INTO booking_resource_breaks (tenant_id, resource_id, day_of_week, start_time, end_time, label)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [tenantId, data.resource_id ? Number(data.resource_id) : null, dayOfWeek, `${startTime}:00`, `${endTime}:00`, data.label || 'Break']
    );
    const [rows] = await db.query('SELECT * FROM booking_resource_breaks WHERE id = ?', [res.insertId]);
    await auditLog?.log(tenantId, 'break.created', 'availability_break', res.insertId, null, rows[0], actor);
    await eventBus?.emitAfterCommit(BOOKING_EVENTS.AVAILABILITY_CHANGED, { tenantId, breakWindow: rows[0] });
    return rows[0];
  }

  async function deleteBreakWindow(tenantId = 'default', id, actor) {
    const numId = assertPositiveInt(id, 'break id');
    await db.query('DELETE FROM booking_resource_breaks WHERE id = ? AND tenant_id = ?', [numId, tenantId]);
    await auditLog?.log(tenantId, 'break.deleted', 'availability_break', numId, null, null, actor);
    await eventBus?.emitAfterCommit(BOOKING_EVENTS.AVAILABILITY_CHANGED, { tenantId, deletedBreakId: numId });
    return { deleted: true, id: numId };
  }

  async function getAvailableSlots(tenantId = 'default', { serviceId, resourceId = null, date, excludeBookingId = null }) {
    const sId = assertPositiveInt(serviceId, 'serviceId');
    const dateStr = assertValidDateStr(date, 'date');
    const config = await getConfig(tenantId);
    const timeZone = config.regional?.timezone || 'UTC';

    const [services] = await db.query(
      'SELECT * FROM booking_services WHERE id = ? AND tenant_id = ? AND is_active = 1',
      [sId, tenantId]
    );
    if (!services.length) throw new NotFoundError('Active service not found.');
    const service = services[0];

    let resourcesQuery = `
      SELECT r.* FROM booking_resources r
      WHERE r.tenant_id = ? AND r.is_active = 1
        AND EXISTS (SELECT 1 FROM booking_resource_services rs WHERE rs.resource_id = r.id AND rs.service_id = ?)
    `;
    const resParams = [tenantId, sId];
    if (resourceId) {
      resourcesQuery += ' AND r.id = ?';
      resParams.push(assertPositiveInt(resourceId, 'resourceId'));
    }
    const [resources] = await db.query(resourcesQuery, resParams);
    if (!resources.length) {
      return { date: dateStr, timezone: timeZone, slots: [] };
    }

    const dow = getDayOfWeekInTimeZone(dateStr, timeZone);
    const dayStartUtc = zonedDateTimeToUtc(dateStr, '00:00', timeZone);
    const dayEndUtc = new Date(dayStartUtc.getTime() + 36 * 60 * 60 * 1000); // generous window for buffers & DST

    const [windows] = await db.query(
      `SELECT * FROM booking_resource_availability
       WHERE tenant_id = ? AND ((effective_date = ?) OR (effective_date IS NULL AND day_of_week = ?))`,
      [tenantId, dateStr, dow]
    );
    const [breaks] = await db.query(
      'SELECT * FROM booking_resource_breaks WHERE tenant_id = ? AND day_of_week = ?',
      [tenantId, dow]
    );
    const [blockedDates] = await db.query(
      `SELECT * FROM booking_blocked_dates
       WHERE tenant_id = ? AND (block_date = ? OR (is_recurring_yearly = 1 AND DATE_FORMAT(block_date, '%m-%d') = DATE_FORMAT(?, '%m-%d')))`,
      [tenantId, dateStr, dateStr]
    );

    const resourceIds = resources.map((r) => r.id);
    const [reservations] = await db.query(
      `SELECT * FROM booking_reservations
       WHERE tenant_id = ? AND resource_id IN (?) AND status IN ('confirmed', 'pending')
         AND start_at < ? AND end_at > ?`,
      [tenantId, resourceIds, dayEndUtc, new Date(dayStartUtc.getTime() - 12 * 60 * 60 * 1000)]
    );

    const allSlots = [];
    for (const resource of resources) {
      const rules = resolveEffectiveBookingRules({ config, service, resource });
      const resWindows = windows.filter((w) => w.resource_id === null || w.resource_id === resource.id);
      const resBreaks = breaks.filter((b) => b.resource_id === null || b.resource_id === resource.id);
      const resBlocked = blockedDates.filter((b) => b.resource_id === null || b.resource_id === resource.id);
      const resBookings = reservations.filter((b) => b.resource_id === resource.id);

      const slots = calculateAvailableSlotsForResource({
        dateStr,
        service,
        resource,
        workingWindows: resWindows,
        breaks: resBreaks,
        blockedDates: resBlocked,
        existingReservations: resBookings,
        rules,
        timeZone,
        excludeBookingId,
      });
      allSlots.push(...slots);
    }

    allSlots.sort((a, b) => a.startTime.localeCompare(b.startTime) || a.resourceId - b.resourceId);
    return { date: dateStr, timezone: timeZone, slots: allSlots };
  }

  return {
    listSchedules,
    createScheduleWindow,
    updateScheduleWindow,
    createBreakWindow,
    deleteBreakWindow,
    getAvailableSlots,
  };
}

export function createAvailabilityRouter({ availabilityService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.get('/slots', featureRegistry.requireFeature('availabilityManagement'), async (req, res, next) => {
    try {
      const data = await availabilityService.getAvailableSlots(req.bookingTenantId || 'default', {
        serviceId: req.query.serviceId,
        resourceId: req.query.resourceId || null,
        date: req.query.date,
        excludeBookingId: req.query.excludeBookingId || null,
      });
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.get('/', featureRegistry.requireFeature('availabilityManagement'), async (req, res, next) => {
    try {
      const data = await availabilityService.listSchedules(req.bookingTenantId || 'default', req.query.resourceId || null);
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.post(
    '/',
    featureRegistry.requireFeature('availabilityManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_AVAILABILITY),
    async (req, res, next) => {
      try {
        const data = await availabilityService.createScheduleWindow(req.bookingTenantId || 'default', req.body, req.bookingActor);
        res.status(201).json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.put(
    '/:id',
    featureRegistry.requireFeature('availabilityManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_AVAILABILITY),
    async (req, res, next) => {
      try {
        const data = await availabilityService.updateScheduleWindow(req.bookingTenantId || 'default', req.params.id, req.body, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.post(
    '/breaks',
    featureRegistry.requireFeature('availabilityManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_AVAILABILITY),
    async (req, res, next) => {
      try {
        const data = await availabilityService.createBreakWindow(req.bookingTenantId || 'default', req.body, req.bookingActor);
        res.status(201).json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.delete(
    '/breaks/:id',
    featureRegistry.requireFeature('availabilityManagement'),
    authGuard.requirePermission(PERMISSIONS.MANAGE_AVAILABILITY),
    async (req, res, next) => {
      try {
        const data = await availabilityService.deleteBreakWindow(req.bookingTenantId || 'default', req.params.id, req.bookingActor);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
