import crypto from 'crypto';
import express from 'express';
import {
  generateGuestOwnershipToken,
  hashGuestToken,
  PERMISSIONS,
  verifyGuestToken,
} from '../../core/authorization/authAdapter.js';
import {
  formatUtcInTimeZone,
  getDayOfWeekInTimeZone,
  zonedDateTimeToUtc,
} from '../../core/availability-engine/availabilityEngine.js';
import { getInitialBookingStatus, resolveEffectiveBookingRules } from '../../core/booking-rules/bookingRulesService.js';
import { BOOKING_EVENTS } from '../../core/events/eventBus.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors/AppError.js';
import {
  assertPositiveInt,
  assertValidDateStr,
  assertValidTimeStr,
  validateCustomFieldValues,
} from '../../core/validation/validators.js';
import { resolveBookingStrategy } from '../../strategies/bookingStrategies.js';

export function generateBookingReference() {
  const year = new Date().getUTCFullYear();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `BK-${year}-${rand}`;
}

export function createBookingsService({
  db,
  getConfig,
  customersService,
  eventBus,
  auditLog,
  authGuard,
  featureRegistry,
  options = {},
}) {
  /**
   * Shared transactional slot verification & conflict prevention.
   * Used by both booking creation and booking rescheduling (zero duplicated conflict logic).
   */
  async function verifyAndLockSlotTx(tx, {
    tenantId,
    serviceId,
    resourceId = null,
    dateStr,
    timeStr,
    requestedDuration = null,
    excludeBookingId = null,
    lockExtraResourceId = null,
    config,
    now = new Date(),
  }) {
    const [svcRows] = await tx.query(
      'SELECT * FROM booking_services WHERE id = ? AND tenant_id = ? AND is_active = 1',
      [serviceId, tenantId]
    );
    if (!svcRows.length) throw new NotFoundError('Selected service is not active or does not exist.');
    const service = svcRows[0];

    let candidateResourceId = resourceId ? Number(resourceId) : null;
    if (!candidateResourceId) {
      const [eligible] = await tx.query(
        `SELECT r.id FROM booking_resources r
         JOIN booking_resource_services rs ON rs.resource_id = r.id
         WHERE r.tenant_id = ? AND r.is_active = 1 AND rs.service_id = ?
         ORDER BY r.id ASC LIMIT 1`,
        [tenantId, serviceId]
      );
      if (!eligible.length) throw new NotFoundError('No active resource is assigned to this service.');
      candidateResourceId = eligible[0].id;
    }

    // Consistent ascending lock ordering when multiple resources are touched (prevents deadlocks)
    const lockIds = [candidateResourceId];
    if (lockExtraResourceId && Number(lockExtraResourceId) !== candidateResourceId) {
      lockIds.push(Number(lockExtraResourceId));
    }
    lockIds.sort((a, b) => a - b);

    let lockedResource = null;
    for (const lid of lockIds) {
      const [rRows] = await tx.query(
        'SELECT * FROM booking_resources WHERE id = ? AND tenant_id = ? FOR UPDATE',
        [lid, tenantId]
      );
      if (lid === candidateResourceId) {
        lockedResource = rRows[0] || null;
      }
    }

    if (!lockedResource || !lockedResource.is_active) {
      throw new NotFoundError('Selected resource is unavailable.');
    }

    const [rsLink] = await tx.query(
      'SELECT 1 FROM booking_resource_services WHERE resource_id = ? AND service_id = ?',
      [candidateResourceId, serviceId]
    );
    if (!rsLink.length) {
      throw new ValidationError('Selected resource does not provide the chosen service.');
    }

    const rules = resolveEffectiveBookingRules({ config, service, resource: lockedResource });
    const strategy = resolveBookingStrategy(rules.mode || service.booking_mode || 'appointment');
    const { durationMinutes, capacity } = strategy.resolveDurationAndCapacity({
      service,
      requestedDuration,
      resource: lockedResource,
    });

    const timeZone = config.regional?.timezone || 'UTC';
    const startAtUtc = zonedDateTimeToUtc(dateStr, timeStr, timeZone);
    const endAtUtc = new Date(startAtUtc.getTime() + durationMinutes * 60000);

    // Date & notice policies
    const todayLocal = formatUtcInTimeZone(now, timeZone).dateStr;
    if (!rules.allowPastBooking && dateStr < todayLocal) {
      throw new ValidationError('Past dates cannot be booked.');
    }
    if (!rules.allowSameDayBooking && dateStr === todayLocal) {
      throw new ValidationError('Same-day bookings are not permitted.');
    }
    const minNoticeMs = Number(rules.minimumAdvanceMinutes || 0) * 60000;
    if (startAtUtc.getTime() < now.getTime() + minNoticeMs) {
      throw new ValidationError(
        `Bookings require at least ${rules.minimumAdvanceMinutes} minutes of advance notice.`
      );
    }
    const maxDays = Number(rules.maximumAdvanceDays || 90);
    const maxDateUtc = new Date(now.getTime() + maxDays * 24 * 60 * 60 * 1000);
    if (dateStr > formatUtcInTimeZone(maxDateUtc, timeZone).dateStr) {
      throw new ValidationError(`Bookings cannot be made more than ${maxDays} days in advance.`);
    }

    // Working hours, breaks, holidays check
    const dow = getDayOfWeekInTimeZone(dateStr, timeZone);
    const [windows] = await tx.query(
      `SELECT * FROM booking_resource_availability
       WHERE tenant_id = ? AND (resource_id = ? OR resource_id IS NULL)
         AND ((effective_date = ?) OR (effective_date IS NULL AND day_of_week = ?))`,
      [tenantId, candidateResourceId, dateStr, dow]
    );
    const resWindows = windows.filter((w) => w.resource_id === candidateResourceId);
    const activeWindows = (resWindows.length > 0 ? resWindows : windows.filter((w) => w.resource_id === null))
      .filter((w) => Boolean(w.is_available));

    const startMin = Number(timeStr.slice(0, 2)) * 60 + Number(timeStr.slice(3, 5));
    const endMin = startMin + durationMinutes;
    const toMin = (t) => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5));

    const insideWorkingWindow = activeWindows.some(
      (w) => startMin >= toMin(w.start_time) && endMin <= toMin(w.end_time)
    );
    if (!insideWorkingWindow) {
      throw new ValidationError('Selected time is outside working hours.');
    }

    const [breaks] = await tx.query(
      `SELECT * FROM booking_resource_breaks
       WHERE tenant_id = ? AND (resource_id = ? OR resource_id IS NULL) AND day_of_week = ?`,
      [tenantId, candidateResourceId, dow]
    );
    if (breaks.some((b) => startMin < toMin(b.end_time) && endMin > toMin(b.start_time))) {
      throw new ValidationError('Selected time overlaps a scheduled break.');
    }

    const [blocked] = await tx.query(
      `SELECT * FROM booking_blocked_dates
       WHERE tenant_id = ? AND (resource_id = ? OR resource_id IS NULL)
         AND (block_date = ? OR (is_recurring_yearly = 1 AND DATE_FORMAT(block_date, '%m-%d') = DATE_FORMAT(?, '%m-%d')))`,
      [tenantId, candidateResourceId, dateStr, dateStr]
    );
    for (const blk of blocked) {
      if (!blk.start_time || !blk.end_time) {
        throw new ValidationError(`Date is closed for bookings: ${blk.title}.`);
      }
      if (startMin < toMin(blk.end_time) && endMin > toMin(blk.start_time)) {
        throw new ValidationError(`Selected time is blocked: ${blk.title}.`);
      }
    }

    // Lock overlapping reservations for this resource
    const bufferBefore = Number(rules.bufferBeforeMinutes || 0);
    const bufferAfter = Number(rules.bufferAfterMinutes || 0);
    const searchStart = new Date(startAtUtc.getTime() - (bufferBefore + 180) * 60000);
    const searchEnd = new Date(endAtUtc.getTime() + (bufferAfter + 180) * 60000);

    const [overlapping] = await tx.query(
      `SELECT id, start_at, end_at, buffer_before_minutes, buffer_after_minutes, status, pending_expires_at
       FROM booking_reservations
       WHERE tenant_id = ? AND resource_id = ? AND status IN ('confirmed', 'pending')
         AND start_at < ? AND end_at > ?
       FOR UPDATE`,
      [tenantId, candidateResourceId, searchEnd, searchStart]
    );

    const effStartMs = startAtUtc.getTime() - bufferBefore * 60000;
    const effEndMs = endAtUtc.getTime() + bufferAfter * 60000;
    const activeConflicts = overlapping.filter((r) => {
      if (excludeBookingId && Number(r.id) === Number(excludeBookingId)) return false;
      if (r.status === 'pending') {
        if (rules.pendingReservesAvailability === false) return false;
        if (r.pending_expires_at && new Date(r.pending_expires_at) <= now) return false;
      }
      const rStart = new Date(r.start_at).getTime() - Number(r.buffer_before_minutes || 0) * 60000;
      const rEnd = new Date(r.end_at).getTime() + Number(r.buffer_after_minutes || 0) * 60000;
      return effStartMs < rEnd && effEndMs > rStart;
    });

    if (activeConflicts.length >= capacity) {
      throw new ConflictError(
        'The selected time slot is no longer available for this resource.',
        { resourceId: candidateResourceId, date: dateStr, time: timeStr }
      );
    }

    return {
      service,
      resource: lockedResource,
      rules,
      durationMinutes,
      bufferBefore,
      bufferAfter,
      startAtUtc,
      endAtUtc,
    };
  }

  async function createBooking(tenantId = 'default', payload, actor = { id: 'guest', role: 'guest' }) {
    const config = await getConfig(tenantId);
    const isCustomer = actor?.role === 'customer';

if (
    isCustomer &&
    (
        actor.id == null ||
        String(actor.id).trim() === '' ||
        !actor.email
    )
) {
    throw new ForbiddenError(
        'Valid authenticated customer identity is required.'
    );
}

const ownerUserId = isCustomer
    ? String(actor.id)
    : null;
    const serviceId = assertPositiveInt(payload.service_id, 'service_id');
    const dateStr = assertValidDateStr(payload.date, 'date');
    const timeStr = assertValidTimeStr(payload.time, 'time');

    if (config.booking?.allowGuestBooking === false && actor?.role === 'guest') {
      throw new ForbiddenError('Guest bookings are disabled. Please sign in to book.');
    }
    if (config.booking?.requireResourceSelection && !payload.resource_id) {
      throw new ValidationError('Please select a resource before booking.');
    }

    // Validate custom fields against active DB definitions
    let validatedCustomFields = [];
    if (featureRegistry.isEnabled('customFields')) {
      const [fieldDefs] = await db.query(
        `SELECT * FROM booking_custom_fields
         WHERE tenant_id = ? AND is_archived = 0 AND is_visible = 1
           AND (service_id IS NULL OR service_id = ?)
         ORDER BY sort_order ASC`,
        [tenantId, serviceId]
      );
      validatedCustomFields = validateCustomFieldValues(fieldDefs, payload.custom_fields || {});
    }

    const result = await db.withTransaction(async (tx) => {
      const customerPayload = {
        ...(payload.customer || {})
    };
    
    // Never accept account ownership from browser input.
    delete customerPayload.external_customer_id;
    delete customerPayload.owner_user_id;
    
    if (isCustomer) {
        customerPayload.email = actor.email;
    }
    
    const customer = await customersService.findOrCreateCustomerTx(
        tx,
        tenantId,
        customerPayload
    );
      const slotInfo = await verifyAndLockSlotTx(tx, {
        tenantId,
        serviceId,
        resourceId: payload.resource_id || null,
        dateStr,
        timeStr,
        requestedDuration: payload.duration_minutes || null,
        config,
      });

      // Enforce per-customer active booking limit
      const maxPerCustomer = Number(customer.max_bookings_override || slotInfo.rules.maxBookingsPerCustomer || 0);
      if (maxPerCustomer > 0) {
        const [custCount] = await tx.query(
          `SELECT COUNT(*) AS cnt FROM booking_reservations
           WHERE tenant_id = ? AND customer_id = ? AND status IN ('confirmed', 'pending') AND end_at > UTC_TIMESTAMP()`,
          [tenantId, customer.id]
        );
        if (Number(custCount[0]?.cnt || 0) >= maxPerCustomer) {
          throw new ValidationError(`Customer has reached the maximum active booking limit (${maxPerCustomer}).`);
        }
      }

      const status = getInitialBookingStatus(slotInfo.rules);
      const pendingExpiresAt =
        status === 'pending' && slotInfo.rules.pendingExpirationMinutes
          ? new Date(Date.now() + Number(slotInfo.rules.pendingExpirationMinutes) * 60000)
          : null;

      const bookingRef = generateBookingReference();
      const guestToken = generateGuestOwnershipToken(bookingRef, customer.email, options);
      const guestTokenHash = hashGuestToken(guestToken);

      const [ins] = await tx.query(
        `INSERT INTO booking_reservations
          (tenant_id, booking_reference, service_id, resource_id, customer_id, location_id,
           start_at, end_at, buffer_before_minutes, buffer_after_minutes, duration_minutes,
price_minor_units, currency, status,
guest_access_token_hash, pending_expires_at,
notes, created_by_actor, owner_user_id
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          bookingRef,
          slotInfo.service.id,
          slotInfo.resource.id,
          customer.id,
          slotInfo.resource.location_id || null,
          slotInfo.startAtUtc,
          slotInfo.endAtUtc,
          slotInfo.bufferBefore,
          slotInfo.bufferAfter,
          slotInfo.durationMinutes,
          slotInfo.service.price_minor_units,
          slotInfo.service.currency,
          status,
          guestTokenHash,
          pendingExpiresAt,
          payload.notes || null,
          actor?.id || 'guest',
          ownerUserId,
        ]
      );

      for (const cf of validatedCustomFields) {
        await tx.query(
          `INSERT INTO booking_custom_field_values
            (tenant_id, booking_id, custom_field_id, field_key, field_label_snapshot, value_text)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [tenantId, ins.insertId, cf.custom_field_id, cf.field_key, cf.field_label_snapshot, cf.value_text]
        );
      }

      await tx.query(
        `INSERT INTO booking_status_history (tenant_id, booking_id, previous_status, new_status, reason, actor_id, actor_role)
         VALUES (?, ?, NULL, ?, 'Booking created', ?, ?)`,
        [tenantId, ins.insertId, status, actor?.id || 'guest', actor?.role || 'guest']
      );

      const eventPayload = {
        bookingId: ins.insertId,
        bookingReference: bookingRef,
        tenantId,
        status,
        serviceId: slotInfo.service.id,
        resourceId: slotInfo.resource.id,
        customerId: customer.id,
        startAt: slotInfo.startAtUtc.toISOString(),
        endAt: slotInfo.endAtUtc.toISOString(),
      };
      await eventBus.recordOutbox(tx, tenantId, BOOKING_EVENTS.CREATED, eventPayload);
      if (status === 'confirmed') {
        await eventBus.recordOutbox(tx, tenantId, BOOKING_EVENTS.CONFIRMED, eventPayload);
      }

      return { bookingId: ins.insertId, guestToken, status, eventPayload };
    });

    const booking = await getBookingById(tenantId, result.bookingId);
    await auditLog?.log(tenantId, 'booking.created', 'booking', booking.id, null, { reference: booking.booking_reference, status: booking.status }, actor);
    await eventBus.emitAfterCommit(BOOKING_EVENTS.CREATED, { ...result.eventPayload, booking });
    if (result.status === 'confirmed') {
      await eventBus.emitAfterCommit(BOOKING_EVENTS.CONFIRMED, { ...result.eventPayload, booking });
    }

    return { ...booking, ownership_token: result.guestToken };
  }

  async function listBookings(tenantId = 'default', filters = {}, actor = null) {
    const page = Math.max(1, Number(filters.page || 1));
    const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize || 10)));
    const offset = (page - 1) * pageSize;

    let where = 'WHERE r.tenant_id = ?';
    const params = [tenantId];

    // Enforce customer isolation if actor is a customer (not admin)
    if (actor?.role === 'customer') {

      if (
          actor.id == null ||
          String(actor.id).trim() === ''
      ) {
          throw new ForbiddenError(
              'Authenticated customer identity is required.'
          );
      }
  
      where += ' AND r.owner_user_id = ?';
  
      params.push(String(actor.id));
  }else if (actor?.role === 'guest') {
      if (filters.reference && filters.token) {
        where += ' AND r.booking_reference = ?';
        params.push(String(filters.reference).trim().toUpperCase());
      } else {
        throw new ForbiddenError('Guest lookup requires both booking reference and verification token.');
      }
    }

    if (filters.status) {
      where += ' AND r.status = ?';
      params.push(filters.status);
    }
    if (filters.serviceId) {
      where += ' AND r.service_id = ?';
      params.push(Number(filters.serviceId));
    }
    if (filters.resourceId) {
      where += ' AND r.resource_id = ?';
      params.push(Number(filters.resourceId));
    }
    if (filters.locationId) {
      where += ' AND r.location_id = ?';
      params.push(Number(filters.locationId));
    }
    if (filters.fromDate) {
      where += ' AND r.start_at >= ?';
      params.push(new Date(`${assertValidDateStr(filters.fromDate, 'fromDate')}T00:00:00Z`));
    }
    if (filters.toDate) {
      where += ' AND r.start_at <= ?';
      params.push(new Date(`${assertValidDateStr(filters.toDate, 'toDate')}T23:59:59Z`));
    }
    if (filters.scope === 'upcoming') {
      where += " AND r.start_at >= UTC_TIMESTAMP() AND r.status IN ('confirmed', 'pending')";
    } else if (filters.scope === 'previous') {
      where += ' AND r.start_at < UTC_TIMESTAMP()';
    }
    if (filters.search && filters.search.trim()) {
      const like = `%${filters.search.trim()}%`;
      where += ' AND (r.booking_reference LIKE ? OR c.full_name LIKE ? OR c.email LIKE ?)';
      params.push(like, like, like);
    }

    const ALLOWED_SORT = {
      start_at: 'r.start_at',
      created_at: 'r.created_at',
      status: 'r.status',
      booking_reference: 'r.booking_reference',
    };
    const sortCol = ALLOWED_SORT[filters.sortBy] || 'r.start_at';
    const sortDir = String(filters.sortOrder || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const baseJoin = `
      FROM booking_reservations r
      JOIN booking_services s ON s.id = r.service_id
      JOIN booking_resources res ON res.id = r.resource_id
      JOIN booking_customers c ON c.id = r.customer_id
      LEFT JOIN booking_locations l ON l.id = r.location_id
    `;

    const [countRows] = await db.query(`SELECT COUNT(*) AS total ${baseJoin} ${where}`, params);
    const [rows] = await db.query(
      `SELECT r.*, s.name AS service_name, res.name AS resource_name,
              c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
              l.name AS location_name
       ${baseJoin}
       ${where}
       ORDER BY ${sortCol} ${sortDir}
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    if (actor?.role === 'guest') {
      const verified = rows.filter((r) => verifyGuestToken(filters.token, r.guest_access_token_hash));
      if (!verified.length) {
        throw new ForbiddenError('Invalid booking reference or verification token.');
      }
      return {
        items: verified.map(({ guest_access_token_hash, ...safe }) => safe),
        total: verified.length,
        page: 1,
        pageSize,
      };
    }

    return {
      items: rows.map(({ guest_access_token_hash, ...safe }) => safe),
      total: Number(countRows[0]?.total || 0),
      page,
      pageSize,
    };
  }

  async function getBookingById(tenantId = 'default', idOrRef) {
    const isNumeric = /^\d+$/.test(String(idOrRef));
    const [rows] = await db.query(
      `SELECT r.*, s.name AS service_name, res.name AS resource_name,
              c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
              l.name AS location_name
       FROM booking_reservations r
       JOIN booking_services s ON s.id = r.service_id
       JOIN booking_resources res ON res.id = r.resource_id
       JOIN booking_customers c ON c.id = r.customer_id
       LEFT JOIN booking_locations l ON l.id = r.location_id
       WHERE r.tenant_id = ? AND ${isNumeric ? 'r.id = ?' : 'r.booking_reference = ?'}`,
      [tenantId, isNumeric ? Number(idOrRef) : String(idOrRef).toUpperCase()]
    );
    if (!rows.length) throw new NotFoundError('Booking not found.');
    const booking = rows[0];
    const [cfValues] = await db.query(
      'SELECT * FROM booking_custom_field_values WHERE booking_id = ?',
      [booking.id]
    );
    const { guest_access_token_hash, ...safe } = booking;
    return { ...safe, _tokenHash: guest_access_token_hash, custom_fields: cfValues };
  }

  async function authorizeBookingAccess(tenantId, idOrRef, req, requiredPermission = PERMISSIONS.READ_OWN) {
    const booking = await getBookingById(tenantId, idOrRef);
    let authResult;
    try {
      authResult = await authGuard.check(PERMISSIONS.READ, req);
    } catch {
      authResult = await authGuard.check(requiredPermission, req);
    }
    const actor = authResult.actor;
    req.bookingActor = actor;

    if (
      (actor.permissions || []).includes(PERMISSIONS.READ)
  ) {
      return booking;
  }
  
  if (actor.role === 'customer') {
  
      if (
          actor.id != null &&
          booking.owner_user_id != null &&
          String(actor.id) === String(booking.owner_user_id)
      ) {
          return booking;
      }
  
      throw new ForbiddenError(
          'You cannot access another customer’s booking.'
      );
  }
  
  if (
      actor.role === 'guest' &&
      booking.owner_user_id == null
  ) {
      const token = req.headers['x-booking-token'];
  
      if (
          token &&
          verifyGuestToken(token, booking._tokenHash)
      ) {
          return booking;
      }
  }
  
  throw new ForbiddenError(
      'You are not authorized to access this booking.'
  );
  }

  async function updateBookingStatus(tenantId = 'default', id, nextStatus, reason = null, actor = null) {
    const config = await getConfig(tenantId);
    const statuses = config.statuses || {};
    if (!statuses[nextStatus]) {
      throw new ValidationError(`Invalid booking status "${nextStatus}".`);
    }

    const updated = await db.withTransaction(async (tx) => {
      const [rows] = await tx.query(
        'SELECT * FROM booking_reservations WHERE id = ? AND tenant_id = ? FOR UPDATE',
        [assertPositiveInt(id, 'booking id'), tenantId]
      );
      if (!rows.length) throw new NotFoundError('Booking not found.');
      const booking = rows[0];

      const allowedTransitions = statuses[booking.status]?.transitions || [];
      if (!allowedTransitions.includes(nextStatus)) {
        throw new ValidationError(`Cannot transition booking from "${booking.status}" to "${nextStatus}".`);
      }

      // If transitioning from non-reserving to confirmed, verify slot availability first
      if (nextStatus === 'confirmed' && booking.status !== 'confirmed') {
        const tz = config.regional?.timezone || 'UTC';
        const local = formatUtcInTimeZone(booking.start_at, tz);
        await verifyAndLockSlotTx(tx, {
          tenantId,
          serviceId: booking.service_id,
          resourceId: booking.resource_id,
          dateStr: local.dateStr,
          timeStr: local.timeStr,
          requestedDuration: booking.duration_minutes,
          excludeBookingId: booking.id,
          config,
        });
      }

      await tx.query(
        `UPDATE booking_reservations SET status = ?, pending_expires_at = NULL,
         cancelled_at = CASE WHEN ? = 'cancelled' THEN UTC_TIMESTAMP() ELSE cancelled_at END,
         cancellation_reason = COALESCE(?, cancellation_reason)
         WHERE id = ?`,
        [nextStatus, nextStatus, nextStatus === 'cancelled' ? reason : null, booking.id]
      );

      await tx.query(
        `INSERT INTO booking_status_history (tenant_id, booking_id, previous_status, new_status, reason, actor_id, actor_role)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [tenantId, booking.id, booking.status, nextStatus, reason || null, actor?.id || 'system', actor?.role || 'system']
      );

      const eventPayload = {
        bookingId: booking.id,
        bookingReference: booking.booking_reference,
        tenantId,
        previousStatus: booking.status,
        status: nextStatus,
        reason,
      };
      await eventBus.recordOutbox(tx, tenantId, BOOKING_EVENTS.STATUS_CHANGED, eventPayload);
      return { previousStatus: booking.status, eventPayload };
    });

    const fullBooking = await getBookingById(tenantId, id);
    await auditLog?.log(tenantId, 'booking.statusChanged', 'booking', id, { status: updated.previousStatus }, { status: nextStatus, reason }, actor);
    await eventBus.emitAfterCommit(BOOKING_EVENTS.STATUS_CHANGED, { ...updated.eventPayload, booking: fullBooking });
    if (nextStatus === 'confirmed') await eventBus.emitAfterCommit(BOOKING_EVENTS.CONFIRMED, { ...updated.eventPayload, booking: fullBooking });
    if (nextStatus === 'completed') await eventBus.emitAfterCommit(BOOKING_EVENTS.COMPLETED, { ...updated.eventPayload, booking: fullBooking });
    if (nextStatus === 'rejected') await eventBus.emitAfterCommit(BOOKING_EVENTS.REJECTED, { ...updated.eventPayload, booking: fullBooking });
    if (nextStatus === 'no_show') await eventBus.emitAfterCommit(BOOKING_EVENTS.NO_SHOW, { ...updated.eventPayload, booking: fullBooking });
    if (nextStatus === 'cancelled') await eventBus.emitAfterCommit(BOOKING_EVENTS.CANCELLED, { ...updated.eventPayload, booking: fullBooking });

    const { _tokenHash, ...clean } = fullBooking;
    return clean;
  }

  return {
    verifyAndLockSlotTx,
    createBooking,
    listBookings,
    getBookingById,
    authorizeBookingAccess,
    updateBookingStatus,
  };
}

export function createBookingsRouter({ bookingsService, featureRegistry, authGuard, exportRouter }) {
  const router = express.Router();

  // Static routes MUST be registered before /:id parameterized routes
  if (exportRouter) {
    router.use('/', exportRouter);
  }

  router.post(
    '/',
    featureRegistry.requireFeature('createBooking'),
    authGuard.requirePermission(PERMISSIONS.CREATE),
    async (req, res, next) => {
      try {
        const data = await bookingsService.createBooking(req.bookingTenantId || 'default', req.body, req.bookingActor);
        res.status(201).json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.get('/', featureRegistry.requireFeature('viewBookings'), async (req, res, next) => {
    try {
      let authResult;
      try {
        authResult = await authGuard.check(PERMISSIONS.READ, req);
      } catch {
        authResult = await authGuard.check(PERMISSIONS.READ_OWN, req);
      }
      const data = await bookingsService.listBookings(
        req.bookingTenantId || 'default',
        req.query,
        authResult.actor
      );
      res.json({ success: true, data });
    } catch (err) { next(err); }
  });

  router.get('/:id', featureRegistry.requireFeature('bookingDetails'), async (req, res, next) => {
    try {
      const booking = await bookingsService.authorizeBookingAccess(
        req.bookingTenantId || 'default',
        req.params.id,
        req
      );
      const { _tokenHash, ...clean } = booking;
      res.json({ success: true, data: clean });
    } catch (err) { next(err); }
  });

  router.patch(
    '/:id/status',
    featureRegistry.requireFeature('bookingDetails'),
    authGuard.requirePermission(PERMISSIONS.UPDATE),
    async (req, res, next) => {
      try {
        const data = await bookingsService.updateBookingStatus(
          req.bookingTenantId || 'default',
          req.params.id,
          req.body.status,
          req.body.reason || null,
          req.bookingActor
        );
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
