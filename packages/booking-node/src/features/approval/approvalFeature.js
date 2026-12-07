import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';
import { ValidationError } from '../../core/errors/AppError.js';

export function createApprovalService({ bookingsService }) {
  async function approveBooking(tenantId = 'default', bookingId, actor, reason = 'Approved by administrator') {
    const booking = await bookingsService.getBookingById(tenantId, bookingId);
    if (booking.status !== 'pending') {
      throw new ValidationError('Only pending bookings can be approved.');
    }
    return bookingsService.updateBookingStatus(tenantId, booking.id, 'confirmed', reason, actor);
  }

  async function rejectBooking(tenantId = 'default', bookingId, actor, reason = 'Rejected by administrator') {
    const booking = await bookingsService.getBookingById(tenantId, bookingId);
    if (booking.status !== 'pending') {
      throw new ValidationError('Only pending bookings can be rejected.');
    }
    return bookingsService.updateBookingStatus(tenantId, booking.id, 'rejected', reason, actor);
  }

  return { approveBooking, rejectBooking };
}

export function createApprovalRouter({ approvalService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.post(
    '/:id/approve',
    featureRegistry.requireFeature('adminApproval'),
    authGuard.requirePermission(PERMISSIONS.APPROVE),
    async (req, res, next) => {
      try {
        const data = await approvalService.approveBooking(
          req.bookingTenantId || 'default',
          req.params.id,
          req.bookingActor,
          req.body?.reason
        );
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.post(
    '/:id/reject',
    featureRegistry.requireFeature('adminApproval'),
    authGuard.requirePermission(PERMISSIONS.APPROVE),
    async (req, res, next) => {
      try {
        const data = await approvalService.rejectBooking(
          req.bookingTenantId || 'default',
          req.params.id,
          req.bookingActor,
          req.body?.reason
        );
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
