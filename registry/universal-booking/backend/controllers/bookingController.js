import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import { validatePositiveInt } from '../validation/schemas.js';
import { generateIcsCalendar } from '../utils/ics.js';
import { matchesBookingPresetScope } from '../utils/presetIsolation.js';

export function createBookingController({ repos, bookingService, moduleSettings = {} }) {
  async function getActivePresetKey(tenantId) {
    const dbSettings = await repos.core.getSettings(tenantId);
    return dbSettings.industryPreset?.value || moduleSettings.industryPreset || 'multi-domain';
  }

  async function assertBookingAccess(req, booking) {
    const ctx = req.bookingAuth;
    if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');

    const isAdminOrStaff = (await ctx.hasRole(['admin', 'super_admin', 'branch_admin', 'branch_manager', 'receptionist', 'moderator', 'staff'])) || (await ctx.hasPermission('booking:read_all'));
    if (isAdminOrStaff) {
      const branchAllowed = await ctx.canAccessBranch(booking.branch_id);
      if (!branchAllowed) {
        throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this branch.');
      }
      const presetKey = req.query?.presetKey
        ? String(req.query.presetKey).trim()
        : await getActivePresetKey(ctx.tenantId);
      if (!matchesBookingPresetScope(booking, presetKey)) {
        throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
      }
      return true;
    }

    if (ctx.customerId && booking.external_customer_id && String(booking.external_customer_id) === String(ctx.customerId)) {
      return true;
    }

    const guestToken = req.headers['x-booking-guest-token'] || req.query.guestToken;
    if (guestToken) {
      const verified = await bookingService.verifyGuestAccess(ctx.tenantId, { token: guestToken });
      if (Number(verified.id) === Number(booking.id)) return true;
    }

    throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'You are not authorized to access this booking.');
  }

  async function createHold(req, res, next) {
    try {
      const hold = await bookingService.createHold(req.bookingAuth.tenantId, {
        ...req.body,
        customerId: req.bookingAuth.customerId,
      });
      res.status(201).json({ success: true, data: hold });
    } catch (err) {
      next(err);
    }
  }

  async function replaceHold(req, res, next) {
    try {
      const hold = await bookingService.replaceHold(req.bookingAuth.tenantId, {
        ...req.body,
        customerId: req.bookingAuth.customerId,
      });
      res.status(200).json({ success: true, data: hold });
    } catch (err) {
      next(err);
    }
  }

  async function releaseHold(req, res, next) {
    try {
      const result = await bookingService.releaseHold(req.bookingAuth.tenantId, req.params.holdToken);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async function createBooking(req, res, next) {
    try {
      const idempotencyKey = req.headers['idempotency-key'] || req.body.idempotencyKey || null;
      const result = await bookingService.createBooking(req.bookingAuth.tenantId, req.body, {
        actorUserId: req.bookingAuth.customerId || req.bookingAuth.user?.id || null,
        actorRole: 'customer',
        customerId: req.bookingAuth.customerId,
        idempotencyKey,
      });
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async function getBookingById(req, res, next) {
    try {
      const id = validatePositiveInt(req.params.id, 'bookingId');
      const booking = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
      await assertBookingAccess(req, booking);
      res.json({ success: true, data: booking });
    } catch (err) {
      next(err);
    }
  }

  async function downloadBookingIcs(req, res, next) {
    try {
      const id = validatePositiveInt(req.params.id, 'bookingId');
      const booking = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
      await assertBookingAccess(req, booking);
      const ics = generateIcsCalendar(
        [
          {
            ...booking,
            booking_number: booking.reference_code,
            start_utc: booking.start_at,
            end_utc: booking.end_at,
            customer_name: `${booking.customer_first_name || ''} ${booking.customer_last_name || ''}`.trim(),
            items: (booking.items || []).map((i) => ({
              service_name: i.service_name_snapshot,
              start_utc: i.start_at,
              end_utc: i.end_at,
            })),
          },
        ],
        { calendarName: `Booking ${booking.reference_code}` }
      );
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="booking-${booking.reference_code}.ics"`);
      res.send(ics);
    } catch (err) {
      next(err);
    }
  }

  async function listMyNotifications(req, res, next) {
    try {
      const userId = req.bookingAuth.customerId || req.bookingAuth.user?.id;
      if (!userId || !repos.core.listInAppNotifications) {
        return res.json({ success: true, data: [] });
      }
      const list = await repos.core.listInAppNotifications(req.bookingAuth.tenantId, userId, {
        unreadOnly: req.query.unreadOnly === 'true',
        limit: Number(req.query.limit || 30),
      });
      res.json({ success: true, data: list });
    } catch (err) {
      next(err);
    }
  }

  async function markMyNotificationRead(req, res, next) {
    try {
      const userId = req.bookingAuth.customerId || req.bookingAuth.user?.id;
      const notifId = validatePositiveInt(req.params.id, 'notificationId');
      if (repos.core.markNotificationRead) {
        await repos.core.markNotificationRead(req.bookingAuth.tenantId, userId, notifId);
      }
      res.json({ success: true, data: { read: true } });
    } catch (err) {
      next(err);
    }
  }

  async function listMyBookings(req, res, next) {
    try {
      const result = await repos.booking.listBookings(req.bookingAuth.tenantId, {
        externalCustomerId: req.bookingAuth.customerId,
        status: req.query.status || undefined,
        search: req.query.search || undefined,
        page: req.query.page || 1,
        limit: req.query.limit || 20,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async function rescheduleBooking(req, res, next) {
    try {
      const id = validatePositiveInt(req.params.id, 'bookingId');
      const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
      await assertBookingAccess(req, existing);

      const isAdmin = await req.bookingAuth.hasRole(['admin', 'super_admin', 'branch_admin', 'staff', 'branch_manager']);
      const updated = await bookingService.rescheduleBooking(req.bookingAuth.tenantId, id, {
        itemId: req.body.itemId || null,
        newStartAt: req.body.newStartAt,
        newStaffId: req.body.newStaffId || null,
        newResourceIds: req.body.newResourceIds || [],
        reason: req.body.reason || null,
        actorUserId: req.bookingAuth.customerId || req.bookingAuth.user?.id || null,
        actorRole: isAdmin ? 'staff' : 'customer',
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async function cancelBooking(req, res, next) {
    try {
      const id = validatePositiveInt(req.params.id, 'bookingId');
      const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
      await assertBookingAccess(req, existing);

      const isAdmin = await req.bookingAuth.hasRole(['admin', 'super_admin', 'branch_admin', 'staff', 'branch_manager']);
      const result = await bookingService.cancelBooking(req.bookingAuth.tenantId, id, {
        itemId: req.body.itemId || null,
        reason: req.body.reason || 'Customer requested cancellation',
        actorUserId: req.bookingAuth.customerId || req.bookingAuth.user?.id || null,
        actorRole: isAdmin ? 'staff' : 'customer',
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async function getCancellationPreview(req, res, next) {
    try {
      const id = validatePositiveInt(req.params.id, 'bookingId');
      const booking = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
      await assertBookingAccess(req, booking);
      const preview = await bookingService.getCancellationPreview(req.bookingAuth.tenantId, id);
      res.json({ success: true, data: preview });
    } catch (err) {
      next(err);
    }
  }

  async function getBookingInvoice(req, res, next) {
    try {
      const id = validatePositiveInt(req.params.id, 'bookingId');
      const booking = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
      await assertBookingAccess(req, booking);
      const branch = booking.branch_id
        ? await repos.branch.getBranchById(req.bookingAuth.tenantId, booking.branch_id).catch(() => null)
        : null;
      const ledgerEntries = repos.ledger?.listEntries
        ? await repos.ledger.listEntries(req.bookingAuth.tenantId, { bookingId: booking.id, limit: 100 }).catch(() => [])
        : [];
      const totalMinor = Number(booking.total_minor || 0);
      const cancelFeeMinor = Number(booking.cancellation_fee_minor || 0);
      const paidMinor = Number(booking.paid_minor || 0);
      const refundedMinor = Number(booking.refunded_minor || 0);
      const waivedMinor = Number(booking.waived_fee_minor || 0);
      const isCancelledOrNoShow = ['cancelled', 'rejected', 'no_show'].includes(booking.status);
      const basisMinor = isCancelledOrNoShow ? cancelFeeMinor : totalMinor;
      const outstandingDueMinor = Math.max(0, basisMinor - paidMinor - waivedMinor);

      res.json({
        success: true,
        data: {
          invoiceNumber: `INV-${booking.reference_code || booking.id}`,
          issuedAt: booking.created_at,
          bookingId: booking.id,
          referenceCode: booking.reference_code,
          status: booking.status,
          paymentStatus: booking.payment_status,
          refundStatus: booking.refund_status || 'none',
          currency: booking.currency || branch?.currency || 'USD',
          branch: branch ? { id: branch.id, name: branch.name, address: [branch.address_line1, branch.city, branch.state].filter(Boolean).join(', ') } : null,
          customer: {
            name: `${booking.customer_first_name || ''} ${booking.customer_last_name || ''}`.trim(),
            email: booking.customer_email,
            phone: booking.customer_phone || '',
          },
          items: (booking.items || []).map((it) => ({
            id: it.id,
            serviceName: it.service_name_snapshot,
            startAt: it.start_at,
            endAt: it.end_at,
            durationMinutes: it.duration_minutes,
            quantity: it.quantity || 1,
            unitPriceMinor: Number(it.unit_price_minor || 0),
            lineTotalMinor: Number(it.line_total_minor || 0),
            paymentAllocationMinor: Number(it.payment_allocation_minor || 0),
            paidAllocationMinor: Number(it.paid_allocation_minor || 0),
            refundAllocationMinor: Number(it.refund_allocation_minor || 0),
            status: it.status,
          })),
          totals: {
            subtotalMinor: Number(booking.subtotal_minor || 0),
            discountMinor: Number(booking.discount_minor || 0),
            feeMinor: Number(booking.fee_minor || 0),
            taxMinor: Number(booking.tax_minor || 0),
            tipMinor: Number(booking.tip_minor || 0),
            totalMinor,
            cancellationFeeMinor: cancelFeeMinor,
            paidMinor,
            refundedMinor,
            waivedMinor,
            outstandingDueMinor,
            depositDueMinor: Number(booking.deposit_due_minor || 0),
          },
          pricingBreakdown: booking.pricing_snapshot_json || null,
          ledgerEntries,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async function verifyGuest(req, res, next) {
    try {
      const result = await bookingService.verifyGuestAccess(req.bookingAuth.tenantId, {
        token: req.body.token || req.query.token || null,
        referenceCode: req.body.referenceCode || null,
        email: req.body.email || null,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  return {
    createHold,
    replaceHold,
    releaseHold,
    createBooking,
    getBookingById,
    downloadBookingIcs,
    listMyNotifications,
    markMyNotificationRead,
    listMyBookings,
    rescheduleBooking,
    cancelBooking,
    getCancellationPreview,
    getBookingInvoice,
    verifyGuest,
  };
}
