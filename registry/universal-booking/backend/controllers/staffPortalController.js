import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import { BOOKING_STATUS } from '../config/statusMachine.js';
import { validatePositiveInt } from '../validation/schemas.js';

export function createStaffPortalController({ repos, bookingService, operationsService = null, settings = {} }) {
  async function resolveStaffRecord(req) {
    const tenantId = req.bookingAuth.tenantId;
    const extId = req.bookingAuth.staffExternalId;
    const explicitStaffId = req.query.staffId || req.body?.staffId;
    const isBranchOrAdmin = await req.bookingAuth.hasRole(['admin', 'super_admin', 'branch_admin', 'branch_manager']);

    if (explicitStaffId && isBranchOrAdmin) {
      const list = await repos.staff.listStaff(tenantId, { activeOnly: false });
      const target = list.find((s) => Number(s.id) === Number(explicitStaffId)) || null;
      if (!target) return null;
      const allowedBranchIds = typeof req.bookingAuth.getAllowedBranchIds === 'function' ? req.bookingAuth.getAllowedBranchIds() : null;
      if (allowedBranchIds !== null) {
        const staffBranches = Array.isArray(target.branchIds) ? target.branchIds.map(Number) : [];
        if (!staffBranches.some((bid) => allowedBranchIds.includes(bid))) {
          throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this staff member.');
        }
      }
      return target;
    }
    const staff = extId ? await repos.staff.getStaffByExternalUser(tenantId, extId) : null;
    if (!staff && isBranchOrAdmin) {
      const allowedBranchIds = typeof req.bookingAuth.getAllowedBranchIds === 'function' ? req.bookingAuth.getAllowedBranchIds() : null;
      const list = await repos.staff.listStaff(tenantId, { activeOnly: true });
      if (allowedBranchIds !== null) {
        return list.find((s) => (s.branchIds || []).some((bid) => allowedBranchIds.includes(Number(bid)))) || null;
      }
      return list[0] || null;
    }
    return staff;
  }

  async function getSchedule(req, res, next) {
    try {
      const staff = await resolveStaffRecord(req);
      if (!staff) {
        return res.json({ success: true, data: { staff: null, appointments: [] } });
      }
      const allowedBranchIds = typeof req.bookingAuth.getAllowedBranchIds === 'function' ? req.bookingAuth.getAllowedBranchIds() : null;
      const list = await repos.booking.listBookings(req.bookingAuth.tenantId, {
        staffId: staff.id,
        branchIds: allowedBranchIds,
        fromDate: req.query.fromDate || undefined,
        toDate: req.query.toDate || undefined,
        page: req.query.page || 1,
        limit: req.query.limit || 50,
      });
      return res.json({
        success: true,
        data: {
          staff,
          appointments: list.items,
          total: list.total,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function updateAppointmentStatus(req, res, next) {
    try {
      const bookingId = validatePositiveInt(req.params.bookingId, 'bookingId');
      const targetStatus = req.body.status;
      const allowedStaffStatuses = [
        BOOKING_STATUS.WAITING,
        BOOKING_STATUS.CHECKED_IN,
        BOOKING_STATUS.IN_PROGRESS,
        BOOKING_STATUS.COMPLETED,
        BOOKING_STATUS.NO_SHOW,
      ];
      if (!allowedStaffStatuses.includes(targetStatus)) {
        throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Unsupported staff status transition.');
      }

      const staff = await resolveStaffRecord(req);
      const isBranchOrAdmin = await req.bookingAuth.hasRole(['admin', 'super_admin', 'branch_admin', 'branch_manager']);
      const booking = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
      if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
      const branchAllowed = await req.bookingAuth.canAccessBranch(booking.branch_id);
      const isAssigned = staff && (booking.items || []).some((i) => Number(i.staff_id) === Number(staff.id));
      if (!branchAllowed) {
        throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this branch.');
      }
      if (!isBranchOrAdmin && !isAssigned) {
        throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Staff can only update assigned appointments.');
      }

      const updated = await bookingService.transitionStatus(req.bookingAuth.tenantId, bookingId, targetStatus, {
        actorUserId: req.bookingAuth.user?.id || null,
        actorRole: 'staff',
        reason: req.body.reason || `Marked ${targetStatus} by staff`,
      });
      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async function updateItemNotes(req, res, next) {
    try {
      const bookingId = validatePositiveInt(req.params.bookingId, 'bookingId');
      const itemId = validatePositiveInt(req.params.itemId, 'itemId');
      const staff = await resolveStaffRecord(req);
      const isBranchOrAdmin = await req.bookingAuth.hasRole(['admin', 'super_admin', 'branch_admin', 'branch_manager']);
      const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
      if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
      const branchAllowed = await req.bookingAuth.canAccessBranch(existing.branch_id);
      if (!branchAllowed) {
        throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this branch.');
      }
      const targetItem = (existing.items || []).find((i) => Number(i.id) === Number(itemId));
      if (!targetItem) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking item not found.');
      if (!isBranchOrAdmin && (!staff || Number(targetItem.staff_id) !== Number(staff.id))) {
        throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Staff can only update notes on assigned visit items.');
      }
      await repos.booking.updateItemStatusAndNotes(bookingId, itemId, {
        staffNotes: String(req.body.notes || ''),
      });
      const booking = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
      res.json({ success: true, data: booking });
    } catch (err) {
      next(err);
    }
  }

  async function requestTimeOff(req, res, next) {
    try {
      const staff = await resolveStaffRecord(req);
      if (!staff) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Staff profile not found.');
      const id = await repos.staff.addTimeOff(staff.id, {
        ...req.body,
        status: (await req.bookingAuth.hasRole(['admin', 'super_admin'])) ? 'approved' : 'pending',
      });
      res.status(201).json({ success: true, data: { id } });
    } catch (err) {
      next(err);
    }
  }

  async function getSummary(req, res, next) {
    try {
      const staff = await resolveStaffRecord(req);
      if (!staff) {
        return res.json({
          success: true,
          data: { total: 0, upcoming: 0, waiting: 0, inProgress: 0, completed: 0, noShow: 0 },
        });
      }
      const allowedBranchIds = typeof req.bookingAuth.getAllowedBranchIds === 'function' ? req.bookingAuth.getAllowedBranchIds() : null;
      const list = await repos.booking.listBookings(req.bookingAuth.tenantId, {
        staffId: staff.id,
        branchIds: allowedBranchIds,
        limit: 100,
      });
      const dbSettings = (await repos.core.getSettings(req.bookingAuth.tenantId)) || {};
      const commissionEnabled = Boolean(dbSettings.staffCommissionEnabled?.value ?? settings.staffCommissionEnabled ?? false);
      const commissionBps = Number(dbSettings.staffCommissionDefaultBps?.value ?? settings.staffCommissionDefaultBps ?? 0);
      const items = list.items || [];
      const completedRevenueMinor = items
        .filter((b) => b.status === 'completed')
        .reduce((sum, b) => sum + Number(b.total_minor || 0), 0);
      const estimatedCommissionMinor = commissionEnabled ? Math.round((completedRevenueMinor * commissionBps) / 10000) : 0;
      return res.json({
        success: true,
        data: {
          staffName: staff.display_name,
          total: items.length,
          upcoming: items.filter((b) => ['confirmed', 'pending', 'rescheduled'].includes(b.status)).length,
          waiting: items.filter((b) => ['waiting', 'checked_in'].includes(b.status)).length,
          inProgress: items.filter((b) => b.status === 'in_progress').length,
          completed: items.filter((b) => b.status === 'completed').length,
          noShow: items.filter((b) => b.status === 'no_show').length,
          commissionEnabled,
          commissionBps,
          completedRevenueMinor,
          estimatedCommissionMinor,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function updateItemStatus(req, res, next) {
    try {
      const bookingId = validatePositiveInt(req.params.bookingId, 'bookingId');
      const itemId = validatePositiveInt(req.params.itemId, 'itemId');
      const staff = await resolveStaffRecord(req);
      const isBranchOrAdmin = await req.bookingAuth.hasRole(['admin', 'super_admin', 'branch_admin', 'branch_manager']);
      const booking = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
      if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
      const branchAllowed = await req.bookingAuth.canAccessBranch(booking.branch_id);
      if (!branchAllowed) {
        throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this branch.');
      }
      const targetItem = (booking.items || []).find((i) => Number(i.id) === Number(itemId));
      if (!targetItem) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking item not found.');
      if (!isBranchOrAdmin && (!staff || Number(targetItem.staff_id) !== Number(staff.id))) {
        throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Staff can only update assigned visit items.');
      }
      const updated = await operationsService.updateVisitItemStatus(req.bookingAuth.tenantId, bookingId, itemId, {
        status: req.body.status,
        staffNotes: req.body.notes,
        actorUserId: req.bookingAuth.user?.id || null,
        actorRole: 'staff',
        reason: req.body.reason || null,
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  return {
    getSchedule,
    updateAppointmentStatus,
    updateItemNotes,
    updateItemStatus,
    requestTimeOff,
    getSummary,
  };
}
