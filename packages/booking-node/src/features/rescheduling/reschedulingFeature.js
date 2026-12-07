import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import { canRescheduleAt, resolveEffectiveBookingRules } from '../../core/booking-rules/bookingRulesService.js';
import { BOOKING_EVENTS } from '../../core/events/eventBus.js';
import { NotFoundError, ValidationError } from '../../core/errors/AppError.js';
import { assertValidDateStr, assertValidTimeStr } from '../../core/validation/validators.js';

export function createReschedulingService({ db, getConfig, bookingsService, eventBus, auditLog }) {
  async function rescheduleBooking(tenantId = 'default', bookingId, { date, time, resource_id = null, reason = '', actor } = {}) {
    const dateStr = assertValidDateStr(date, 'date');
    const timeStr = assertValidTimeStr(time, 'time');
    const config = await getConfig(tenantId);

    const existing = await bookingsService.getBookingById(tenantId, bookingId);
    if (!['confirmed', 'pending'].includes(existing.status)) {
      throw new ValidationError(`Bookings in "${existing.status}" status cannot be rescheduled.`);
    }

    const rules = resolveEffectiveBookingRules({ config });
    const isAdmin = actor?.role === 'admin' || (actor?.permissions || []).includes(PERMISSIONS.UPDATE);
    const check = canRescheduleAt({ startAtUtc: existing.start_at, rules, isAdmin });
    if (!check.allowed) {
      throw new ValidationError(check.reason);
    }

    const targetResourceId = resource_id ? Number(resource_id) : existing.resource_id;

    const txResult = await db.withTransaction(async (tx) => {
      const [rows] = await tx.query(
        'SELECT * FROM booking_reservations WHERE id = ? AND tenant_id = ? FOR UPDATE',
        [existing.id, tenantId]
      );
      if (!rows.length) throw new NotFoundError('Booking not found.');
      const lockedBooking = rows[0];

      // Reuses the shared slot verification and conflict-prevention engine
      const slotInfo = await bookingsService.verifyAndLockSlotTx(tx, {
        tenantId,
        serviceId: lockedBooking.service_id,
        resourceId: targetResourceId,
        dateStr,
        timeStr,
        requestedDuration: lockedBooking.duration_minutes,
        excludeBookingId: lockedBooking.id,
        lockExtraResourceId: lockedBooking.resource_id,
        config,
      });

      await tx.query(
        `UPDATE booking_reservations
         SET resource_id = ?, start_at = ?, end_at = ?, buffer_before_minutes = ?, buffer_after_minutes = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          slotInfo.resource.id,
          slotInfo.startAtUtc,
          slotInfo.endAtUtc,
          slotInfo.bufferBefore,
          slotInfo.bufferAfter,
          lockedBooking.id,
          tenantId,
        ]
      );

      await tx.query(
        `INSERT INTO booking_reschedule_history
          (tenant_id, booking_id, previous_resource_id, new_resource_id, previous_start_at, previous_end_at, new_start_at, new_end_at, reason, actor_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          lockedBooking.id,
          lockedBooking.resource_id,
          slotInfo.resource.id,
          lockedBooking.start_at,
          lockedBooking.end_at,
          slotInfo.startAtUtc,
          slotInfo.endAtUtc,
          reason || null,
          actor?.id || 'user',
        ]
      );

      const eventPayload = {
        bookingId: lockedBooking.id,
        bookingReference: lockedBooking.booking_reference,
        tenantId,
        previousStartAt: new Date(lockedBooking.start_at).toISOString(),
        newStartAt: slotInfo.startAtUtc.toISOString(),
        previousResourceId: lockedBooking.resource_id,
        newResourceId: slotInfo.resource.id,
      };
      await eventBus.recordOutbox(tx, tenantId, BOOKING_EVENTS.RESCHEDULED, eventPayload);
      return eventPayload;
    });

    const updated = await bookingsService.getBookingById(tenantId, existing.id);
    await auditLog?.log(tenantId, 'booking.rescheduled', 'booking', existing.id, { start_at: existing.start_at, resource_id: existing.resource_id }, { start_at: updated.start_at, resource_id: updated.resource_id }, actor);
    await eventBus.emitAfterCommit(BOOKING_EVENTS.RESCHEDULED, { ...txResult, booking: updated });
    await eventBus.emitAfterCommit(BOOKING_EVENTS.AVAILABILITY_CHANGED, { tenantId, bookingId: existing.id });

    const { _tokenHash, ...clean } = updated;
    return clean;
  }

  return { rescheduleBooking };
}

export function createReschedulingRouter({ reschedulingService, bookingsService, featureRegistry }) {
  const router = express.Router();

  router.post(
    '/:id/reschedule',
    featureRegistry.requireFeature('rescheduleBooking'),
    async (req, res, next) => {
      try {
        const tenantId = req.bookingTenantId || 'default';
        const booking = await bookingsService.authorizeBookingAccess(tenantId, req.params.id, req, PERMISSIONS.RESCHEDULE);
        const data = await reschedulingService.rescheduleBooking(tenantId, booking.id, {
          date: req.body?.date,
          time: req.body?.time,
          resource_id: req.body?.resource_id || null,
          reason: req.body?.reason || '',
          actor: req.bookingActor,
        });
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
