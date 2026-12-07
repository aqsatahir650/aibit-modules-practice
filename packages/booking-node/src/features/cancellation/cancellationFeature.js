import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import { canCancelAt, resolveEffectiveBookingRules } from '../../core/booking-rules/bookingRulesService.js';
import { BOOKING_EVENTS } from '../../core/events/eventBus.js';
import { ValidationError } from '../../core/errors/AppError.js';

export function createCancellationService({ db, getConfig, bookingsService, eventBus, auditLog }) {
  async function cancelBooking(tenantId = 'default', bookingId, { reason = '', actor } = {}) {
    const config = await getConfig(tenantId);
    const existing = await bookingsService.getBookingById(tenantId, bookingId);
    if (existing.status === 'cancelled' || existing.status === 'completed' || existing.status === 'rejected') {
      throw new ValidationError(`Booking in "${existing.status}" status cannot be cancelled.`);
    }

    const rules = resolveEffectiveBookingRules({ config });
    const isAdmin = actor?.role === 'admin' || (actor?.permissions || []).includes(PERMISSIONS.UPDATE);
    const check = canCancelAt({ startAtUtc: existing.start_at, rules, isAdmin });
    if (!check.allowed) {
      throw new ValidationError(check.reason);
    }

    const updated = await bookingsService.updateBookingStatus(
      tenantId,
      existing.id,
      'cancelled',
      reason || 'Cancelled by user',
      actor
    );

    await auditLog?.log(tenantId, 'booking.cancelled', 'booking', existing.id, { status: existing.status }, { status: 'cancelled', reason }, actor);
    await eventBus.emitAfterCommit(BOOKING_EVENTS.AVAILABILITY_CHANGED, {
      tenantId,
      resourceId: existing.resource_id,
      bookingId: existing.id,
    });
    return updated;
  }

  return { cancelBooking };
}

export function createCancellationRouter({ cancellationService, bookingsService, featureRegistry }) {
  const router = express.Router();

  router.post(
    '/:id/cancel',
    featureRegistry.requireFeature('cancelBooking'),
    async (req, res, next) => {
      try {
        const tenantId = req.bookingTenantId || 'default';
        const booking = await bookingsService.authorizeBookingAccess(tenantId, req.params.id, req, PERMISSIONS.CANCEL);
        const data = await cancellationService.cancelBooking(tenantId, booking.id, {
          reason: req.body?.reason || '',
          actor: req.bookingActor,
        });
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
