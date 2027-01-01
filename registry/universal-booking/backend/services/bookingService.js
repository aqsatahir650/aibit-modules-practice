import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import { BOOKING_STATUS, LEDGER_ENTRY_TYPES, PAYMENT_STATUS, REFUND_STATUS, canTransitionStatus } from '../config/statusMachine.js';
import {
  generateOpaqueToken,
  generateReferenceCode,
  sha256Hex,
  signGuestToken,
  verifyGuestToken,
} from '../utils/tokens.js';
import { validateCustomerFields } from '../validation/schemas.js';
import { calculateBpsAmount } from '../utils/currency.js';
import { intervalsOverlap, mysqlUtcMs } from '../utils/timezone.js';

export function createBookingService({
  repos,
  availabilityService,
  pricingService,
  operationsService = null,
  features,
  settings,
  paymentProvider,
  notificationOutboxService,
  calendarSyncService,
  guestTokenSecret,
  realtimeEventBus = null,
  integrationEventService = null,
  resolveTenantFeatures = null,
}) {
  const getTenantFeatures = async (tenantId) =>
    resolveTenantFeatures ? (await resolveTenantFeatures(tenantId)) || features : features;

  const readSettingValue = (entry) => {
    if (entry == null) return null;
    if (typeof entry === 'object' && Object.prototype.hasOwnProperty.call(entry, 'value')) {
      return entry.value;
    }
    return entry;
  };

  const resolveActiveIndustryPreset = async (tenantId, conn = null) => {
    try {
      if (repos.core?.getSettings) {
        const dbSettings = await repos.core.getSettings(tenantId, conn);
        const raw = readSettingValue(dbSettings?.industryPreset);
        if (raw && String(raw).trim()) {
          return String(raw).trim();
        }
      }
    } catch {
      // Fall back to module startup settings when tenant settings are unavailable.
    }
    return settings.industryPreset || null;
  };

  async function emitDomainEvent(tenantId, eventType, booking, payload = {}) {
    if (!booking) return;
    const activeFeatures = await getTenantFeatures(tenantId);
    if (integrationEventService && activeFeatures['integration-events'] !== false) {
      try {
        await integrationEventService.emit({
          tenantId,
          branchId: booking.branch_id || null,
          eventName: eventType,
          entityType: 'booking',
          entityId: String(booking.id),
          idempotencyKey: `${eventType}:${booking.id}:${booking.status}:${payload.version || ''}`,
          payload: {
            bookingId: booking.id,
            referenceCode: booking.reference_code,
            branchId: booking.branch_id,
            status: booking.status,
            currency: booking.currency,
            totalMinor: Number(booking.total_minor || 0),
            paidMinor: Number(booking.paid_minor || 0),
            ...payload,
          },
        });
      } catch {
        // optional integration events must never fail booking operations
      }
    }
    if (realtimeEventBus && activeFeatures['realtime-updates']) {
      try {
        realtimeEventBus.publish({
          tenantId,
          branchId: booking.branch_id || null,
          customerId: booking.external_customer_id ? String(booking.external_customer_id) : null,
          audience: 'branch',
          event: eventType,
          data: {
            bookingId: booking.id,
            referenceCode: booking.reference_code,
            branchId: booking.branch_id,
            status: booking.status,
            ...payload,
          },
        });
      } catch {
        // non-blocking realtime broadcast
      }
    }
  }

  async function emitInAppNotification(tenantId, { recipientUserId, recipientRole = 'customer', bookingId, title, message, eventType }) {
    if (!recipientUserId || !repos.core?.createInAppNotification) return;
    const activeFeatures = await getTenantFeatures(tenantId);
    if (!activeFeatures['in-app-notifications']) return;
    try {
      await repos.core.createInAppNotification({
        tenantId,
        recipientUserId: String(recipientUserId),
        recipientRole,
        bookingId,
        title,
        message,
        eventType,
      });
    } catch {
      // non-blocking notification emission
    }
  }

  async function createHold(
    tenantId,
    { branchId, serviceId, staffId = null, resourceId = null, groupSessionId = null, startAt, extraDurationMinutes = 0, quantity = 1, customerId = null }
  ) {
    return repos.withTransaction(async (conn) => {
      await repos.booking.expireStaleHolds(new Date(), conn);
      await repos.booking.lockInventoryForTransaction(
        { staffIds: staffId ? [staffId] : [], resourceIds: resourceId ? [resourceId] : [] },
        conn
      );

      if (groupSessionId && features['group-bookings']) {
        const session = await repos.groups.lockSessionForUpdate(tenantId, groupSessionId, conn);
        if (!session || session.status !== 'scheduled') {
          throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Group session not found.');
        }
        const remaining = Number(session.max_capacity) - Number(session.booked_seats);
        if (remaining < Number(quantity || 1)) {
          throw new BookingError(409, ERROR_CODES.CONFLICT_CAPACITY_EXCEEDED, 'Insufficient seats remaining in group session.');
        }
        const holdToken = generateOpaqueToken(18);
        const expiresAt = new Date(Date.now() + 600 * 1000);
        return repos.booking.createHold(
          {
            tenant_id: tenantId,
            hold_token: holdToken,
            branch_id: session.branch_id,
            service_id: session.service_id,
            staff_id: session.staff_id,
            resource_id: session.resource_id,
            group_session_id: session.id,
            external_customer_id: customerId,
            quantity,
            start_at: session.start_at,
            end_at: session.end_at,
            occupied_start_at: session.start_at,
            occupied_end_at: session.end_at,
            expires_at: expiresAt,
          },
          conn
        );
      }

      const validated = await availabilityService.validateExactWindow(
        tenantId,
        {
          branchId,
          serviceId,
          startAt,
          staffId,
          resourceIds: resourceId ? [resourceId] : [],
          extraDurationMinutes,
          partySize: quantity,
        },
        conn
      );

      const ttlSeconds = Number(validated.policy?.hold_ttl_seconds || 600);
      const holdToken = generateOpaqueToken(18);
      const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

      return repos.booking.createHold(
        {
          tenant_id: tenantId,
          hold_token: holdToken,
          branch_id: branchId,
          service_id: serviceId,
          staff_id: validated.staffId,
          resource_id: validated.resourceIds[0] || null,
          external_customer_id: customerId,
          quantity,
          start_at: validated.occupancy.startAt,
          end_at: validated.occupancy.endAt,
          occupied_start_at: validated.occupancy.occupiedStartAt,
          occupied_end_at: validated.occupancy.occupiedEndAt,
          expires_at: expiresAt,
        },
        conn
      );
    });
  }

  async function releaseHold(tenantId, holdToken) {
    const hold = await repos.booking.getHoldByToken(tenantId, holdToken);
    if (!hold) return { released: false };
    await repos.booking.updateHoldStatus(hold.id, 'released');
    return { released: true };
  }

  /**
   * Atomically replaces an existing slot hold with a new hold.
   * Acquires and validates the replacement hold FIRST (excluding the old hold token
   * so self-overlap never blocks editing), and only releases the old hold after
   * the new hold succeeds. If validation fails, the original hold remains intact.
   */
  async function replaceHold(
    tenantId,
    {
      oldHoldToken = null,
      branchId,
      serviceId,
      staffId = null,
      resourceId = null,
      groupSessionId = null,
      startAt,
      extraDurationMinutes = 0,
      quantity = 1,
      customerId = null,
    }
  ) {
    return repos.withTransaction(async (conn) => {
      await repos.booking.expireStaleHolds(new Date(), conn);
      const oldHold = oldHoldToken ? await repos.booking.getHoldByToken(tenantId, oldHoldToken, conn) : null;
      const lockStaffIds = [...new Set([staffId, oldHold?.staff_id].filter(Boolean))];
      const lockResourceIds = [...new Set([resourceId, oldHold?.resource_id].filter(Boolean))];
      await repos.booking.lockInventoryForTransaction(
        { staffIds: lockStaffIds, resourceIds: lockResourceIds },
        conn
      );

      let newHold;
      if (groupSessionId && features['group-bookings']) {
        const session = await repos.groups.lockSessionForUpdate(tenantId, groupSessionId, conn);
        if (!session || session.status !== 'scheduled') {
          throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Group session not found.');
        }
        const remaining = Number(session.max_capacity) - Number(session.booked_seats);
        if (remaining < Number(quantity || 1)) {
          throw new BookingError(409, ERROR_CODES.CONFLICT_CAPACITY_EXCEEDED, 'Insufficient seats remaining in group session.');
        }
        const holdToken = generateOpaqueToken(18);
        const expiresAt = new Date(Date.now() + 600 * 1000);
        newHold = await repos.booking.createHold(
          {
            tenant_id: tenantId,
            hold_token: holdToken,
            branch_id: session.branch_id,
            service_id: session.service_id,
            staff_id: session.staff_id,
            resource_id: session.resource_id,
            group_session_id: session.id,
            external_customer_id: customerId,
            quantity,
            start_at: session.start_at,
            end_at: session.end_at,
            occupied_start_at: session.start_at,
            occupied_end_at: session.end_at,
            expires_at: expiresAt,
          },
          conn
        );
      } else {
        const validated = await availabilityService.validateExactWindow(
          tenantId,
          {
            branchId,
            serviceId,
            startAt,
            staffId,
            resourceIds: resourceId ? [resourceId] : [],
            extraDurationMinutes,
            partySize: quantity,
            excludeHoldToken: oldHoldToken || null,
          },
          conn
        );

        const ttlSeconds = Number(validated.policy?.hold_ttl_seconds || 600);
        const holdToken = generateOpaqueToken(18);
        const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

        newHold = await repos.booking.createHold(
          {
            tenant_id: tenantId,
            hold_token: holdToken,
            branch_id: branchId,
            service_id: serviceId,
            staff_id: validated.staffId,
            resource_id: validated.resourceIds[0] || null,
            external_customer_id: customerId,
            quantity,
            start_at: validated.occupancy.startAt,
            end_at: validated.occupancy.endAt,
            occupied_start_at: validated.occupancy.occupiedStartAt,
            occupied_end_at: validated.occupancy.occupiedEndAt,
            expires_at: expiresAt,
          },
          conn
        );
      }

      const didReleaseOld = Boolean(oldHold && oldHold.status === 'active');
      if (didReleaseOld) {
        await repos.booking.updateHoldStatus(oldHold.id, 'released', conn);
      }

      return {
        ...newHold,
        replacedHoldToken: didReleaseOld ? oldHoldToken : null,
      };
    });
  }

  async function createBooking(
    tenantId,
    payload,
    { actorUserId = null, actorRole = 'customer', customerId = null, idempotencyKey = null, isWalkIn = false } = {}
  ) {
    if (!customerId && !features['guest-booking'] && !isWalkIn && actorRole === 'customer') {
      throw new BookingError(401, ERROR_CODES.UNAUTHORIZED, 'Guest booking is disabled. Please sign in.');
    }

    const requestHash = sha256Hex(JSON.stringify(payload));
    if (idempotencyKey) {
      const existing = await repos.booking.getIdempotencyRecord(tenantId, 'create_booking', idempotencyKey);
      if (existing) {
        if (existing.request_hash !== requestHash) {
          throw new BookingError(409, ERROR_CODES.CONFLICT_IDEMPOTENCY_MISMATCH, 'Idempotency key reused with different payload.');
        }
        return existing.response_json;
      }
    }

    const branchId = Number(payload.branchId);
    const customFieldConfigs = await repos.core.listCustomFields(tenantId);
    const fieldConfigs = customFieldConfigs.length
      ? customFieldConfigs.map((f) => ({
          key: f.field_key,
          label: f.label,
          type: f.field_type,
          enabled: Boolean(f.is_enabled),
          required: Boolean(f.is_required),
        }))
      : settings.customerFields;
    const customer = validateCustomerFields(payload.customer || {}, fieldConfigs);

    // Optional configurable customer dues restriction (never hardcoded)
    if (!isWalkIn && actorRole === 'customer' && operationsService?.checkCustomerDuesRestriction) {
      const duesCheck = await operationsService.checkCustomerDuesRestriction(tenantId, customer.email, branchId);
      if (duesCheck.restricted) {
        throw new BookingError(
          403,
          ERROR_CODES.CUSTOMER_DUES_RESTRICTED,
          `New online booking is temporarily restricted due to ${duesCheck.unpaidBookings} unpaid balance(s). Please contact front desk to settle dues.`
        );
      }
    }

    const schedulingMode = ['together', 'independent', 'multi_day'].includes(payload.schedulingMode)
      ? payload.schedulingMode
      : 'together';

    const requestedItems = Array.isArray(payload.items) && payload.items.length > 0
      ? payload.items
      : [
          {
            serviceId: payload.serviceId,
            staffId: payload.staffId || null,
            resourceIds: payload.resourceIds || (payload.resourceId ? [payload.resourceId] : []),
            groupSessionId: payload.groupSessionId || null,
            customerPackageId: payload.customerPackageId || null,
            addonIds: payload.addonIds || [],
            variantKey: payload.variantKey || payload.variant_key || null,
            startAt: payload.startAt,
            quantity: payload.participantCount || 1,
          },
        ];

    if (requestedItems.length > 1 && !features['multi-service-booking']) {
      throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Multi-service booking is disabled.');
    }

    const result = await repos.withTransaction(async (conn) => {
      await repos.booking.expireStaleHolds(new Date(), conn);

      // Lock referenced staff & resources upfront to prevent concurrent double-booking
      const staffIdsToLock = requestedItems.map((i) => i.staffId).filter(Boolean);
      const resourceIdsToLock = requestedItems.flatMap((i) => i.resourceIds || []).filter(Boolean);
      await repos.booking.lockInventoryForTransaction({ staffIds: staffIdsToLock, resourceIds: resourceIdsToLock }, conn);

      // If a holdToken was provided, verify it is still valid
      let activeHold = null;
      if (payload.holdToken) {
        activeHold = await repos.booking.getHoldByToken(tenantId, payload.holdToken, conn);
        if (!activeHold || activeHold.status !== 'active' || mysqlUtcMs(activeHold.expires_at) <= Date.now()) {
          throw new BookingError(409, ERROR_CODES.HOLD_EXPIRED, 'Your reservation hold has expired. Please select a new slot.');
        }
      }

      // Compute quote on backend (never trust frontend totals)
      let nightsCount = 1;
      const reqRoomsCount = payload.roomsCount != null ? Math.max(1, Number(payload.roomsCount)) : (requestedItems[0]?.roomsCount ? Math.max(1, Number(requestedItems[0].roomsCount)) : 1);
      const reqAdults = payload.adults != null ? Math.max(1, Number(payload.adults)) : null;
      const reqChildren = payload.children != null ? Math.max(0, Number(payload.children)) : 0;
      const resolvedPartySize = reqAdults != null ? reqAdults + reqChildren : Number(payload.participantCount || 1);

      if (payload.checkinDate && payload.checkoutDate && features['overnight-reservations']) {
        const overnightCheck = await availabilityService.checkOvernightAvailability(
          tenantId,
          {
            branchId,
            serviceId: requestedItems[0].serviceId,
            checkinDate: payload.checkinDate,
            checkoutDate: payload.checkoutDate,
            resourceId: reqRoomsCount === 1 ? (requestedItems[0].resourceIds?.[0] || null) : null,
            partySize: resolvedPartySize,
            adults: reqAdults,
            children: reqAdults != null ? reqChildren : null,
            roomsCount: reqRoomsCount,
          },
          conn
        );
        nightsCount = overnightCheck.nightsCount;
      }

      const quote = await pricingService.calculateQuote(
        tenantId,
        {
          branchId,
          items: requestedItems,
          couponCode: payload.couponCode || null,
          participantCount: resolvedPartySize,
          adults: reqAdults,
          children: reqAdults != null ? reqChildren : null,
          roomsCount: reqRoomsCount,
          checkinDate: payload.checkinDate || null,
          checkoutDate: payload.checkoutDate || null,
          nightsCount,
        },
        conn
      );

      const resolvedItems = [];
      for (let idx = 0; idx < requestedItems.length; idx += 1) {
        const reqItem = requestedItems[idx];
        const lineQuote = quote.lineItems[idx];
        const service = await repos.catalog.getServiceById(tenantId, reqItem.serviceId, conn);

        if (service.delivery_type === 'online' && !features['online-consultations']) {
          throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Online consultations are disabled.');
        }

        // Group booking path
        if (reqItem.groupSessionId && features['group-bookings']) {
          const session = await repos.groups.lockSessionForUpdate(tenantId, reqItem.groupSessionId, conn);
          if (!session || session.status !== 'scheduled') {
            throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Group session not found.');
          }
          const seats = Number(reqItem.quantity || payload.participantCount || 1);
          const remaining = Number(session.max_capacity) - Number(session.booked_seats);
          if (remaining < seats) {
            throw new BookingError(409, ERROR_CODES.CONFLICT_CAPACITY_EXCEEDED, 'Group session is full.');
          }
          await repos.groups.incrementBookedSeats(session.id, seats, conn);
          resolvedItems.push({
            service_id: service.id,
            staff_id: session.staff_id,
            group_session_id: session.id,
            customer_package_id: reqItem.customerPackageId || null,
            service_name_snapshot: service.name,
            booking_mode_snapshot: 'group',
            delivery_type_snapshot: service.delivery_type,
            meeting_url: service.delivery_type !== 'physical' ? `https://meet.example.invalid/${generateReferenceCode('MT')}` : null,
            duration_minutes: Math.round((new Date(session.end_at) - new Date(session.start_at)) / 60000),
            prep_minutes: 0,
            cleanup_minutes: 0,
            buffer_before_minutes: 0,
            buffer_after_minutes: 0,
            start_at: new Date(session.start_at),
            end_at: new Date(session.end_at),
            occupied_start_at: new Date(session.start_at),
            occupied_end_at: new Date(session.end_at),
            quantity: seats,
            unit_price_minor: lineQuote.unitPriceMinor,
            addons_total_minor: lineQuote.addonsTotalMinor,
            line_total_minor: lineQuote.lineTotalMinor,
            currency: quote.currency,
            status: 'confirmed',
            addons_snapshot_json: lineQuote.addons,
            resources: session.resource_id ? [{ resource_id: session.resource_id, quantity: seats }] : [],
          });
          continue;
        }

        // Overnight reservation path
        if (service.booking_mode === 'overnight' && payload.checkinDate && payload.checkoutDate) {
          if (!features['overnight-reservations']) {
            throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Overnight reservations are disabled.');
          }
          const itemRoomsCount = reqItem.roomsCount != null ? Math.max(1, Number(reqItem.roomsCount)) : reqRoomsCount;
          const ov = await availabilityService.checkOvernightAvailability(
            tenantId,
            {
              branchId,
              serviceId: service.id,
              checkinDate: payload.checkinDate,
              checkoutDate: payload.checkoutDate,
              resourceId: itemRoomsCount === 1 ? (reqItem.resourceIds?.[0] || null) : null,
              partySize: resolvedPartySize,
              adults: reqAdults,
              children: reqAdults != null ? reqChildren : null,
              roomsCount: itemRoomsCount,
            },
            conn
          );
          const allocatedResourceIds = Array.isArray(ov.resourceIds) && ov.resourceIds.length > 0
            ? ov.resourceIds
            : ov.resourceId
            ? [ov.resourceId]
            : [];
          resolvedItems.push({
            service_id: service.id,
            staff_id: null,
            group_session_id: null,
            customer_package_id: reqItem.customerPackageId || null,
            service_name_snapshot: service.name,
            booking_mode_snapshot: 'overnight',
            delivery_type_snapshot: 'physical',
            duration_minutes: ov.nightsCount * 1440,
            prep_minutes: 0,
            cleanup_minutes: 0,
            buffer_before_minutes: 0,
            buffer_after_minutes: 0,
            start_at: ov.startAt,
            end_at: ov.endAt,
            occupied_start_at: ov.startAt,
            occupied_end_at: ov.endAt,
            quantity: ov.nightsCount,
            unit_price_minor: lineQuote.unitPriceMinor,
            addons_total_minor: lineQuote.addonsTotalMinor,
            line_total_minor: lineQuote.lineTotalMinor,
            currency: quote.currency,
            status: 'confirmed',
            addons_snapshot_json: lineQuote.addons,
            resources: allocatedResourceIds.map((rid) => ({ resource_id: rid, quantity: 1 })),
          });
          continue;
        }

        // Standard / Staff / Resource / Multi-service appointment validation
        const serviceMode = payload.serviceMode || (service.delivery_type === 'online' ? 'online' : 'in_branch');
        const travelBufferMinutes = serviceMode === 'mobile'
          ? Math.max(0, Number(payload.travelBufferMinutes ?? settings.travelBufferMinutes ?? 20))
          : 0;
        const validated = await availabilityService.validateExactWindow(
          tenantId,
          {
            branchId,
            serviceId: service.id,
            startAt: reqItem.startAt,
            staffId: reqItem.staffId || null,
            resourceIds: reqItem.resourceIds || [],
            extraDurationMinutes: lineQuote.extraDurationMinutes,
            travelBufferMinutes,
            partySize: reqItem.quantity || payload.participantCount || 1,
            excludeHoldToken: payload.holdToken || null,
            allowOutsideNotice: isWalkIn || actorRole === 'admin' || actorRole === 'staff',
            allowOutsideHours: Boolean(isWalkIn || (actorRole === 'admin' && payload.allowOutsideHours === true)),
          },
          conn
        );

        // Lock assigned staff & resource if auto-selected during validation
        await repos.booking.lockInventoryForTransaction(
          { staffIds: validated.staffId ? [validated.staffId] : [], resourceIds: validated.resourceIds },
          conn
        );

        // Check internal overlap between items in the same multi-service booking unless simultaneous or independent/multi_day allowed
        const allowSeparateWindows = schedulingMode === 'independent' || schedulingMode === 'multi_day';
        if (!quote.policySnapshot.allow_simultaneous_multi_service) {
          for (const prev of resolvedItems) {
            if (!allowSeparateWindows && intervalsOverlap(prev.start_at, prev.end_at, validated.occupancy.startAt, validated.occupancy.endAt)) {
              throw new BookingError(
                409,
                ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE,
                'Multi-service items cannot overlap unless simultaneous services are enabled.'
              );
            }
            if (
              validated.staffId &&
              prev.staff_id &&
              Number(validated.staffId) === Number(prev.staff_id) &&
              intervalsOverlap(prev.occupied_start_at, prev.occupied_end_at, validated.occupancy.occupiedStartAt, validated.occupancy.occupiedEndAt)
            ) {
              throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, 'Same staff member has overlapping item windows.');
            }
          }
        }

        resolvedItems.push({
          service_id: service.id,
          staff_id: validated.staffId,
          group_session_id: null,
          customer_package_id: reqItem.customerPackageId || null,
          service_name_snapshot: service.name,
          booking_mode_snapshot: service.booking_mode,
          delivery_type_snapshot: service.delivery_type,
          meeting_url: service.delivery_type !== 'physical' ? `https://meet.example.invalid/${generateReferenceCode('MT')}` : null,
          duration_minutes: validated.occupancy.durationMinutes,
          prep_minutes: Number(service.prep_minutes || 0),
          cleanup_minutes: Number(service.cleanup_minutes || 0),
          buffer_before_minutes: Number(service.buffer_before_minutes || 0),
          buffer_after_minutes: Number(service.buffer_after_minutes || 0),
          start_at: validated.occupancy.startAt,
          end_at: validated.occupancy.endAt,
          occupied_start_at: validated.occupancy.occupiedStartAt,
          occupied_end_at: validated.occupancy.occupiedEndAt,
          quantity: reqItem.quantity || 1,
          unit_price_minor: lineQuote.unitPriceMinor,
          addons_total_minor: lineQuote.addonsTotalMinor,
          line_total_minor: lineQuote.lineTotalMinor,
          currency: quote.currency,
          status: 'confirmed',
          addons_snapshot_json: lineQuote.addons,
          resources: validated.resourceIds.map((rid) => ({ resource_id: rid, quantity: 1 })),
        });
      }

      // Package credit deduction inside the same transaction
      for (const item of resolvedItems) {
        if (item.customer_package_id && features['package-booking']) {
          const cp = await repos.packages.lockCustomerPackageForUpdate(tenantId, item.customer_package_id, conn);
          if (!cp || cp.external_customer_id !== customerId || cp.status !== 'active') {
            throw new BookingError(400, ERROR_CODES.INSUFFICIENT_PACKAGE_CREDITS, 'Invalid or inactive customer package.');
          }
          if (cp.expires_at && mysqlUtcMs(cp.expires_at) <= Date.now()) {
            throw new BookingError(400, ERROR_CODES.INSUFFICIENT_PACKAGE_CREDITS, 'Customer package has expired.');
          }
          const remaining = Number(cp.total_credits) - Number(cp.used_credits) - Number(cp.reserved_credits);
          if (remaining < 1) {
            throw new BookingError(400, ERROR_CODES.INSUFFICIENT_PACKAGE_CREDITS, 'Insufficient package credits.');
          }
        }
      }

      const paymentMode = payload.paymentMode || 'pay_at_location';
      const requiresPrepayment =
        features['payment-integration'] &&
        paymentProvider?.isConfigured &&
        (paymentMode === 'full' || paymentMode === 'deposit') &&
        quote.totalMinor > 0;

      const requiresApproval =
        features['approval-bookings'] &&
        !isWalkIn &&
        (payload.requestApproval === true || settings.bookingModels?.approvalRequired === true);

      const initialStatus = isWalkIn
        ? (payload.initialStatus === BOOKING_STATUS.WAITING ? BOOKING_STATUS.WAITING : BOOKING_STATUS.CHECKED_IN)
        : requiresApproval
        ? BOOKING_STATUS.PENDING_APPROVAL
        : requiresPrepayment
        ? BOOKING_STATUS.AWAITING_PAYMENT
        : quote.policySnapshot.auto_confirm !== 0
        ? BOOKING_STATUS.CONFIRMED
        : BOOKING_STATUS.PENDING;

      const initialPaymentStatus =
        quote.totalMinor === 0
          ? PAYMENT_STATUS.PAID
          : paymentMode === 'pay_at_location'
          ? PAYMENT_STATUS.PAY_AT_LOCATION
          : PAYMENT_STATUS.PENDING;

      const minStart = resolvedItems.reduce((m, i) => (i.start_at < m ? i.start_at : m), resolvedItems[0].start_at);
      const maxEnd = resolvedItems.reduce((m, i) => (i.end_at > m ? i.end_at : m), resolvedItems[0].end_at);

      const branch = await repos.branch.getBranchById(tenantId, branchId, conn);
      const bookingPresetKey =
        (payload.presetKey && String(payload.presetKey).trim()) ||
        (await resolveActiveIndustryPreset(tenantId, conn)) ||
        quote.presetKey ||
        settings.industryPreset ||
        null;
      const referenceCode = generateReferenceCode('BK');

      const resolvedSource = isWalkIn
        ? 'walk_in'
        : payload.source === 'on_demand'
        ? 'on_demand'
        : payload.source || (actorRole === 'receptionist' ? 'receptionist' : actorRole === 'staff' ? 'staff_created' : actorRole === 'admin' ? 'admin_manual' : 'customer_web');

      let queueNumber = payload.queueNumber || null;
      let estimatedWaitMinutes = payload.estimatedWaitMinutes ?? null;
      if (isWalkIn && !queueNumber) {
        const existingToday = await repos.booking.listBookings(tenantId, { branchId, bookingSource: 'walk_in', limit: 200 }, conn);
        const qSeq = (existingToday?.items?.length || 0) + 1;
        queueNumber = `Q-${String(qSeq).padStart(3, '0')}`;
        if (estimatedWaitMinutes === null) {
          const waitingCount = (existingToday?.items || []).filter((b) => b.status === BOOKING_STATUS.WAITING).length;
          estimatedWaitMinutes = initialStatus === BOOKING_STATUS.WAITING ? Math.max(10, waitingCount * 20 + 10) : 0;
        }
      }

      const created = await repos.booking.createBooking(
        {
          tenant_id: tenantId,
          branch_id: branchId,
          reference_code: referenceCode,
          external_customer_id: customerId,
          is_guest: !customerId,
          booking_source: resolvedSource,
          communication_channel: payload.communicationChannel || (isWalkIn ? 'in_person' : 'web'),
          created_by_user_id: actorUserId || null,
          scheduling_mode: schedulingMode,
          queue_number: queueNumber,
          queue_status: isWalkIn ? (initialStatus === BOOKING_STATUS.WAITING ? 'waiting' : 'checked_in') : null,
          estimated_wait_minutes: estimatedWaitMinutes,
          status: initialStatus,
          payment_status: initialPaymentStatus,
          refund_status: REFUND_STATUS.NONE,
          service_mode: payload.serviceMode || 'in_branch',
          service_address: payload.serviceMode === 'mobile' ? String(payload.serviceAddress || '').slice(0, 500) || null : null,
          travel_buffer_minutes: payload.serviceMode === 'mobile' ? Math.max(0, Number(payload.travelBufferMinutes ?? settings.travelBufferMinutes ?? 20)) : 0,
          variant_label: quote.lineItems[0]?.variantLabel || payload.variantLabel || null,
          customer_first_name: customer.firstName,
          customer_last_name: customer.lastName,
          customer_email: customer.email,
          customer_phone: customer.phone,
          customer_snapshot_json: customer,
          custom_fields_json: customer.customFields,
          notes: customer.notes,
          internal_notes: payload.internalNotes || null,
          is_demo: Boolean(payload.isDemo),
          timezone: branch?.timezone || settings.timezone || 'UTC',
          start_at: minStart,
          end_at: maxEnd,
          checkin_date: payload.checkinDate || null,
          checkout_date: payload.checkoutDate || null,
          participant_count: Number(payload.participantCount || 1),
          currency: quote.currency,
          subtotal_minor: quote.subtotalMinor,
          discount_minor: quote.discountMinor,
          tax_minor: quote.taxMinor,
          fee_minor: quote.feeMinor || 0,
          tip_minor: Math.max(0, Math.round(Number(payload.tipMinor || 0))),
          fee_breakdown_json: quote.feeBreakdown || [],
          tax_breakdown_json: quote.taxBreakdown || [],
          total_minor: quote.totalMinor + Math.max(0, Math.round(Number(payload.tipMinor || 0))),
          deposit_due_minor: quote.depositDueMinor,
          paid_minor: 0,
          outstanding_due_minor: quote.totalMinor + Math.max(0, Math.round(Number(payload.tipMinor || 0))),
          cancellation_fee_minor: 0,
          waived_fee_minor: 0,
          refunded_minor: 0,
          coupon_code: quote.coupon?.code || null,
          policy_snapshot_json: quote.policySnapshot,
          preset_key: bookingPresetKey,
          pricing_snapshot_json: {
            ...quote,
            presetKey: bookingPresetKey,
          },
          recurrence_rule_id: payload.recurrenceRuleId || null,
          created_by: actorUserId,
          actor_role: actorRole,
        },
        resolvedItems,
        conn
      );

      // Finalize package redemptions, group participants, coupon redemption, hold conversion
      for (const item of created.items) {
        if (item.customer_package_id && features['package-booking']) {
          await repos.packages.consumeCredits(item.customer_package_id, created.id, 1, conn);
        }
        if (item.group_session_id && features['group-bookings']) {
          await repos.groups.addParticipant(
            {
              group_session_id: item.group_session_id,
              booking_id: created.id,
              external_customer_id: customerId,
              participant_name: `${customer.firstName} ${customer.lastName || ''}`.trim(),
              seats: item.quantity,
            },
            conn
          );
        }
      }
      if (quote.coupon) {
        await repos.discounts.incrementCouponRedemption(quote.coupon.id, conn);
      }
      if (activeHold) {
        await repos.booking.updateHoldStatus(activeHold.id, 'converted', conn);
      }

      // Payment intent creation if payment integration enabled
      let paymentIntent = null;
      if (features['payment-integration'] && quote.totalMinor > 0) {
        const chargeAmount = paymentMode === 'deposit' && quote.depositDueMinor > 0 ? quote.depositDueMinor : quote.totalMinor;
        paymentIntent = await paymentProvider.createPaymentIntent({
          booking: { id: created.id, referenceCode: created.reference_code },
          amountMinor: chargeAmount,
          currency: quote.currency,
          mode: paymentMode,
        });
        await repos.payments.createTransaction(
          {
            tenant_id: tenantId,
            booking_id: created.id,
            provider_name: paymentIntent.providerName,
            provider_intent_id: paymentIntent.providerIntentId,
            payment_mode: paymentMode,
            transaction_type: 'charge',
            amount_minor: chargeAmount,
            currency: quote.currency,
            status: paymentIntent.status === 'pay_at_location' ? 'pending' : paymentIntent.status,
            idempotency_key: idempotencyKey || null,
          },
          conn
        );
      }

      // Generate secure expiring guest verification token if guest booking
      let guestAccessToken = null;
      if (!customerId && features['guest-booking']) {
        guestAccessToken = signGuestToken(
          {
            bookingId: created.id,
            referenceCode: created.reference_code,
            email: customer.email,
            exp: Date.now() + 72 * 3600 * 1000,
          },
          guestTokenSecret
        );
        await repos.booking.saveGuestVerificationToken(
          {
            bookingId: created.id,
            email: customer.email,
            tokenHash: sha256Hex(guestAccessToken),
            expiresAt: new Date(Date.now() + 72 * 3600 * 1000),
          },
          conn
        );
      }

      const responseObj = {
        booking: created,
        paymentIntent,
        guestAccessToken,
      };

      if (idempotencyKey) {
        await repos.booking.saveIdempotencyRecord(tenantId, 'create_booking', idempotencyKey, requestHash, 201, responseObj, 24, conn);
      }

      return responseObj;
    });

    // Post-commit side effects: ledger allocation, notifications & calendar sync
    if (operationsService?.recordBookingCreationLedger) {
      await operationsService.recordBookingCreationLedger(tenantId, result.booking);
      const refreshedBooking = await repos.booking.getBookingById(tenantId, result.booking.id);
      if (refreshedBooking) result.booking = refreshedBooking;
    }
    const postFeatures = await getTenantFeatures(tenantId);
    if (postFeatures['booking-reminders'] && notificationOutboxService) {
      await notificationOutboxService.enqueueBookingLifecycleEvent(
        result.booking.status === BOOKING_STATUS.CONFIRMED ? 'booking.confirmed' : 'booking.created',
        result.booking
      );
      if (result.booking.status === BOOKING_STATUS.CONFIRMED) {
        await notificationOutboxService.scheduleUpcomingReminders(result.booking);
      }
    }
    if (postFeatures['google-calendar'] && calendarSyncService && result.booking.status === BOOKING_STATUS.CONFIRMED) {
      await calendarSyncService.syncBooking(result.booking);
    }
    if (result.booking.external_customer_id) {
      await emitInAppNotification(tenantId, {
        recipientUserId: result.booking.external_customer_id,
        recipientRole: 'customer',
        bookingId: result.booking.id,
        title: result.booking.status === BOOKING_STATUS.PENDING_APPROVAL ? 'Booking request received' : 'Booking confirmed',
        message: `Reference ${result.booking.reference_code} is now ${result.booking.status.replace(/_/g, ' ')}.`,
        eventType: result.booking.status === BOOKING_STATUS.PENDING_APPROVAL ? 'booking.pending_approval' : 'booking.created',
      });
    }

    await emitDomainEvent(tenantId, 'booking.created', result.booking, {
      version: result.booking.created_at || '',
    });

    return result;
  }

  async function transitionStatus(
    tenantId,
    bookingId,
    toStatus,
    { actorUserId = null, actorRole = 'staff', reason = null, override = false } = {}
  ) {
    const statusFeatures = await getTenantFeatures(tenantId);
    let assignmentOverrideUsed = false;
    const updated = await repos.withTransaction(async (conn) => {
      const booking = await repos.booking.getBookingById(tenantId, bookingId, conn);
      if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');

      if (!canTransitionStatus(booking.status, toStatus)) {
        throw new BookingError(
          409,
          ERROR_CODES.INVALID_STATUS_TRANSITION,
          `Cannot transition booking from "${booking.status}" to "${toStatus}".`
        );
      }

      const isOvernightBooking =
        booking.booking_mode === 'overnight' ||
        booking.booking_mode_snapshot === 'overnight' ||
        (booking.items || []).some(
          (it) =>
            it.booking_mode === 'overnight' ||
            it.booking_mode_snapshot === 'overnight' ||
            Boolean(it.checkin_date && it.checkout_date)
        );

      if (isOvernightBooking && toStatus === BOOKING_STATUS.CHECKED_IN) {
        const missingRooms = [];
        for (const item of booking.items || []) {
          if (['cancelled', 'no_show', 'completed'].includes(item.status)) continue;
          const isNightItem =
            item.booking_mode === 'overnight' ||
            item.booking_mode_snapshot === 'overnight' ||
            Boolean(item.checkin_date && item.checkout_date);
          if (!isNightItem) continue;
          const hasResource = Array.isArray(item.resources) && item.resources.length > 0;
          if (!hasResource) {
            missingRooms.push({ itemId: item.id, serviceName: item.service_name_snapshot || 'Room Stay', missing: 'resource' });
          }
        }
        if (missingRooms.length > 0) {
          if (!override || !String(reason || '').trim()) {
            const labels = missingRooms.map((m) => m.serviceName).join(', ');
            throw new BookingError(
              409,
              ERROR_CODES.INVALID_STATUS_TRANSITION,
              `Cannot check in reservation before assigning a room for: ${labels}. Assign a physical room first.`,
              { missingAssignments: missingRooms }
            );
          }
          assignmentOverrideUsed = true;
        }
      }

      if (isOvernightBooking && toStatus === BOOKING_STATUS.COMPLETED && booking.status !== BOOKING_STATUS.CHECKED_IN && booking.status !== BOOKING_STATUS.IN_PROGRESS && booking.status !== BOOKING_STATUS.PARTIALLY_COMPLETED) {
        if (!override || !String(reason || '').trim()) {
          throw new BookingError(
            409,
            ERROR_CODES.INVALID_STATUS_TRANSITION,
            `Cannot check out an overnight reservation from "${booking.status}" before the guest has checked in. Check in the guest first or provide an override reason.`
          );
        }
        assignmentOverrideUsed = true;
      }

      if (toStatus === BOOKING_STATUS.IN_PROGRESS) {
        const missing = [];
        for (const item of booking.items || []) {
          if (['cancelled', 'no_show', 'completed'].includes(item.status)) continue;
          const svc = item.service_id ? await repos.catalog.getServiceById(tenantId, item.service_id, conn) : null;
          const needsStaff = Boolean(svc?.requires_staff && statusFeatures['staff-scheduling'] !== false);
          const needsResource = Boolean(svc?.requires_resource && statusFeatures['resource-management'] !== false);
          const hasStaff = Boolean(item.staff_id);
          const hasResource = Array.isArray(item.resources) && item.resources.length > 0;
          if (needsStaff && !hasStaff) {
            missing.push({ itemId: item.id, serviceName: item.service_name_snapshot || svc?.name || 'Service', missing: 'staff' });
          }
          if (needsResource && !hasResource) {
            missing.push({ itemId: item.id, serviceName: item.service_name_snapshot || svc?.name || 'Service', missing: 'resource' });
          }
        }
        if (missing.length > 0) {
          if (!override || !String(reason || '').trim()) {
            const labels = missing.map((m) => `${m.serviceName} (missing ${m.missing})`).join(', ');
            throw new BookingError(
              409,
              ERROR_CODES.INVALID_STATUS_TRANSITION,
              `Cannot start service before required assignment: ${labels}. Assign the required staff or resource first.`,
              { missingAssignments: missing }
            );
          }
          assignmentOverrideUsed = true;
        }
      }

      await repos.booking.updateBookingStatus(
        tenantId,
        bookingId,
        {
          fromStatus: booking.status,
          toStatus,
          actorUserId,
          actorRole,
          reason,
          cancelledAt: toStatus === BOOKING_STATUS.CANCELLED ? new Date() : null,
          cancellationReason: toStatus === BOOKING_STATUS.CANCELLED ? reason : null,
        },
        conn
      );

      // Keep payment status strictly independent of reservation check-out;
      // mark assigned physical rooms as dirty for housekeeping turnover.
      if (isOvernightBooking && toStatus === BOOKING_STATUS.COMPLETED && repos.core?.upsertSetting) {
        const currentSettings = (await repos.core.getSettings?.(tenantId, conn)) || {};
        const rawHk = currentSettings.roomHousekeeping?.value ?? currentSettings.roomHousekeeping;
        const hkMap = rawHk && typeof rawHk === 'object' ? { ...rawHk } : {};
        let hkChanged = false;
        const nowIso = new Date().toISOString();
        for (const item of booking.items || []) {
          for (const res of item.resources || []) {
            const rid = Number(res.resource_id || res.id);
            if (!rid) continue;
            hkMap[String(rid)] = {
              status: 'dirty',
              updatedAt: nowIso,
              updatedBy: String(actorUserId || 'system'),
              note: `Marked dirty on check-out (${booking.reference_code})`,
              bookingId: booking.id,
            };
            hkChanged = true;
          }
        }
        if (hkChanged) {
          await repos.core.upsertSetting(tenantId, 'roomHousekeeping', hkMap, false, String(actorUserId || 'system'), conn);
        }
      }

      await repos.core.appendAuditLog(
        {
          tenantId,
          branchId: booking.branch_id,
          actorUserId,
          actorRole,
          action: assignmentOverrideUsed ? `booking.status.${toStatus}.override` : `booking.status.${toStatus}`,
          entityType: 'booking',
          entityId: bookingId,
          before: { status: booking.status },
          after: { status: toStatus, reason, ...(assignmentOverrideUsed ? { assignmentOverride: true } : {}) },
        },
        conn
      );

      return repos.booking.getBookingById(tenantId, bookingId, conn);
    });

    if (statusFeatures['booking-reminders'] && notificationOutboxService) {
      const eventMap = {
        [BOOKING_STATUS.CONFIRMED]: 'booking.confirmed',
        [BOOKING_STATUS.REJECTED]: 'booking.rejected',
        [BOOKING_STATUS.COMPLETED]: 'booking.completed',
        [BOOKING_STATUS.NO_SHOW]: 'booking.no_show',
      };
      if (eventMap[toStatus]) {
        await notificationOutboxService.enqueueBookingLifecycleEvent(eventMap[toStatus], updated);
      }
      if (toStatus === BOOKING_STATUS.CONFIRMED) {
        await notificationOutboxService.scheduleUpcomingReminders(updated);
      }
    }
    if (statusFeatures['google-calendar'] && calendarSyncService && toStatus === BOOKING_STATUS.CONFIRMED) {
      await calendarSyncService.syncBooking(updated);
    }
    if (updated.external_customer_id) {
      await emitInAppNotification(tenantId, {
        recipientUserId: updated.external_customer_id,
        recipientRole: 'customer',
        bookingId: updated.id,
        title: `Booking ${toStatus.replace(/_/g, ' ')}`,
        message: `Reference ${updated.reference_code} status changed to ${toStatus.replace(/_/g, ' ')}.`,
        eventType: `booking.${toStatus}`,
      });
    }
    await emitDomainEvent(
      tenantId,
      toStatus === BOOKING_STATUS.COMPLETED ? 'booking.completed' : `booking.${toStatus}`,
      updated,
      { fromStatus: updated.previous_status || null, toStatus }
    );
    return updated;
  }

  async function cancelBooking(
    tenantId,
    bookingId,
    { actorUserId = null, actorRole = 'customer', reason = null, itemId = null } = {}
  ) {
    if (!features['booking-cancellation']) {
      throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Booking cancellation is disabled.');
    }

    const cancelled = await repos.withTransaction(async (conn) => {
      const booking = await repos.booking.getBookingById(tenantId, bookingId, conn);
      if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');

      const policy = booking.policy_snapshot_json || {};
      if (actorRole === 'customer') {
        if (policy.allow_cancellation === 0 || policy.allow_cancellation === false) {
          throw new BookingError(403, ERROR_CODES.POLICY_VIOLATION, 'Cancellations are not permitted by policy.');
        }
      }

      const hoursUntilStart = (new Date(booking.start_at).getTime() - Date.now()) / 3600000;
      const deadlineHours = Number(policy.cancellation_deadline_hours || 0);
      const isLate = hoursUntilStart < deadlineHours;
      const lateFeeMinor = isLate && policy.late_cancellation_fee_bps
        ? calculateBpsAmount(booking.total_minor, policy.late_cancellation_fee_bps)
        : 0;

      // Partial item cancellation
      if (itemId) {
        const targetItem = (booking.items || []).find((i) => Number(i.id) === Number(itemId));
        if (!targetItem) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking item not found.');
        await repos.booking.updateItemStatusAndNotes(booking.id, targetItem.id, { status: 'cancelled' }, conn);
        if (targetItem.group_session_id && features['group-bookings']) {
          await repos.groups.decrementBookedSeats(targetItem.group_session_id, targetItem.quantity, conn);
        }
        if (targetItem.customer_package_id && features['package-booking'] && (!isLate || policy.restore_package_credit_on_cancel)) {
          await repos.packages.restoreCredits(targetItem.customer_package_id, booking.id, 1, conn);
        }
        const activeRemaining = (booking.items || []).filter(
          (i) => Number(i.id) !== Number(itemId) && i.status !== 'cancelled'
        );
        if (activeRemaining.length === 0) {
          await repos.booking.updateBookingStatus(
            tenantId,
            booking.id,
            {
              fromStatus: booking.status,
              toStatus: BOOKING_STATUS.CANCELLED,
              actorUserId,
              actorRole,
              reason: reason || 'All items cancelled',
              cancelledAt: new Date(),
              cancellationReason: reason,
            },
            conn
          );
        }
        return {
          booking: await repos.booking.getBookingById(tenantId, bookingId, conn),
          lateFeeMinor,
        };
      }

      if (!canTransitionStatus(booking.status, BOOKING_STATUS.CANCELLED)) {
        throw new BookingError(409, ERROR_CODES.INVALID_STATUS_TRANSITION, `Cannot cancel booking in status "${booking.status}".`);
      }

      await repos.booking.updateBookingStatus(
        tenantId,
        bookingId,
        {
          fromStatus: booking.status,
          toStatus: BOOKING_STATUS.CANCELLED,
          actorUserId,
          actorRole,
          reason: reason || 'Cancelled',
          cancelledAt: new Date(),
          cancellationReason: reason,
        },
        conn
      );

      for (const item of booking.items || []) {
        if (item.group_session_id && features['group-bookings']) {
          await repos.groups.decrementBookedSeats(item.group_session_id, item.quantity, conn);
        }
        if (item.customer_package_id && features['package-booking'] && (!isLate || policy.restore_package_credit_on_cancel)) {
          await repos.packages.restoreCredits(item.customer_package_id, booking.id, 1, conn);
        }
      }

      // Refund payment if already paid and no full late fee
      if (features['payment-integration'] && Number(booking.paid_minor) > lateFeeMinor) {
        const refundable = Number(booking.paid_minor) - lateFeeMinor;
        const txns = await repos.payments.listByBooking(booking.id, conn);
        const chargeTxn = txns.find((t) => t.transaction_type === 'charge' && t.status === 'succeeded');
        if (chargeTxn && paymentProvider) {
          const refundRes = await paymentProvider.refund({
            providerIntentId: chargeTxn.provider_intent_id,
            amountMinor: refundable,
          });
          await repos.payments.createTransaction(
            {
              tenant_id: tenantId,
              booking_id: booking.id,
              provider_name: refundRes.providerName,
              provider_intent_id: refundRes.refundId,
              payment_mode: chargeTxn.payment_mode,
              transaction_type: refundable < Number(booking.paid_minor) ? 'partial_refund' : 'refund',
              amount_minor: refundable,
              currency: booking.currency,
              status: 'refunded',
            },
            conn
          );
          await repos.booking.updateBookingPaymentStatus(
            tenantId,
            booking.id,
            {
              paymentStatus: refundable < Number(booking.paid_minor) ? PAYMENT_STATUS.PARTIALLY_REFUNDED : PAYMENT_STATUS.REFUNDED,
              paidMinor: Number(booking.paid_minor) - refundable,
            },
            conn
          );
        }
      }

      await repos.core.appendAuditLog(
        {
          tenantId,
          branchId: booking.branch_id,
          actorUserId,
          actorRole,
          action: 'booking.cancelled',
          entityType: 'booking',
          entityId: bookingId,
          before: { status: booking.status },
          after: { status: BOOKING_STATUS.CANCELLED, reason, lateFeeMinor },
        },
        conn
      );

      return {
        booking: await repos.booking.getBookingById(tenantId, bookingId, conn),
        lateFeeMinor,
      };
    });

    if (features['booking-reminders'] && notificationOutboxService) {
      await notificationOutboxService.enqueueBookingLifecycleEvent('booking.cancelled', cancelled.booking);
    }
    if (features['google-calendar'] && calendarSyncService) {
      await calendarSyncService.deleteBookingEvents(cancelled.booking);
    }
    await emitDomainEvent(tenantId, 'booking.cancelled', cancelled.booking, {
      reason: reason || null,
      lateFeeMinor: cancelled.lateFeeMinor || 0,
      itemId: itemId || null,
    });
    return cancelled;
  }

  async function rescheduleBooking(
    tenantId,
    bookingId,
    { itemId = null, newStartAt, newStaffId = null, newResourceIds = [], reason = null, actorUserId = null, actorRole = 'customer' }
  ) {
    if (!features['booking-rescheduling']) {
      throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Rescheduling is disabled.');
    }

    const updated = await repos.withTransaction(async (conn) => {
      const booking = await repos.booking.getBookingById(tenantId, bookingId, conn);
      if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');

      const policy = booking.policy_snapshot_json || {};
      if (actorRole === 'customer') {
        if (policy.allow_reschedule === 0 || policy.allow_reschedule === false) {
          throw new BookingError(403, ERROR_CODES.POLICY_VIOLATION, 'Rescheduling is disabled by policy.');
        }
        if (Number(booking.reschedule_count || 0) >= Number(policy.max_reschedules || 3)) {
          throw new BookingError(403, ERROR_CODES.POLICY_VIOLATION, 'Maximum reschedule limit reached.');
        }
        const hoursUntilStart = (new Date(booking.start_at).getTime() - Date.now()) / 3600000;
        if (hoursUntilStart < Number(policy.reschedule_deadline_hours || 0)) {
          throw new BookingError(403, ERROR_CODES.POLICY_VIOLATION, 'Reschedule deadline has passed.');
        }
      }

      const targetItems = itemId
        ? (booking.items || []).filter((i) => Number(i.id) === Number(itemId))
        : (booking.items || []).filter((i) => i.status !== 'cancelled');
      if (!targetItems.length) {
        throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'No active booking items found to reschedule.');
      }

      // Lock inventory for replacement window BEFORE updating/releasing original
      await repos.booking.lockInventoryForTransaction(
        {
          staffIds: [newStaffId, ...targetItems.map((i) => i.staff_id)].filter(Boolean),
          resourceIds: [...newResourceIds, ...targetItems.flatMap((i) => (i.resources || []).map((r) => r.resource_id))].filter(Boolean),
        },
        conn
      );

      let cursorStartMs = new Date(newStartAt).getTime();
      for (const item of targetItems) {
        const addonExtra = (item.addons_snapshot_json || []).reduce((s, a) => s + Number(a.extraDurationMinutes || 0), 0);
        const validated = await availabilityService.validateExactWindow(
          tenantId,
          {
            branchId: booking.branch_id,
            serviceId: item.service_id,
            startAt: new Date(cursorStartMs),
            staffId: newStaffId ?? item.staff_id,
            resourceIds: newResourceIds.length ? newResourceIds : (item.resources || []).map((r) => r.resource_id),
            extraDurationMinutes: addonExtra,
            partySize: item.quantity || 1,
            excludeBookingId: booking.id,
            allowOutsideNotice: actorRole === 'admin' || actorRole === 'staff',
          },
          conn
        );

        await repos.booking.updateBookingItemSchedule(
          item.id,
          {
            staffId: validated.staffId,
            startAt: validated.occupancy.startAt,
            endAt: validated.occupancy.endAt,
            occupiedStartAt: validated.occupancy.occupiedStartAt,
            occupiedEndAt: validated.occupancy.occupiedEndAt,
            resourceIds: validated.resourceIds,
          },
          conn
        );

        cursorStartMs = validated.occupancy.endAt.getTime();
      }

      await repos.booking.syncBookingWindowFromItems(tenantId, booking.id, { incrementReschedule: true }, conn);
      await repos.core.appendAuditLog(
        {
          tenantId,
          branchId: booking.branch_id,
          actorUserId,
          actorRole,
          action: 'booking.rescheduled',
          entityType: 'booking',
          entityId: bookingId,
          before: { start_at: booking.start_at, end_at: booking.end_at },
          after: { newStartAt, reason },
        },
        conn
      );

      return repos.booking.getBookingById(tenantId, bookingId, conn);
    });

    if (features['booking-reminders'] && notificationOutboxService) {
      await notificationOutboxService.enqueueBookingLifecycleEvent('booking.rescheduled', updated);
      await notificationOutboxService.scheduleUpcomingReminders(updated);
    }
    if (features['google-calendar'] && calendarSyncService) {
      await calendarSyncService.syncBooking(updated);
    }
    await emitDomainEvent(tenantId, 'booking.rescheduled', updated, {
      newStartAt,
      itemId: itemId || null,
    });
    return updated;
  }

  async function verifyGuestAccess(tenantId, { token, referenceCode, email }) {
    if (token) {
      const payload = verifyGuestToken(token, guestTokenSecret);
      if (!payload) throw new BookingError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid or expired verification token.');
      const record = await repos.booking.findValidGuestToken(sha256Hex(token));
      if (!record) throw new BookingError(401, ERROR_CODES.UNAUTHORIZED, 'Verification token expired or revoked.');
      const booking = await repos.booking.getBookingById(tenantId, payload.bookingId);
      if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
      return booking;
    }

    if (referenceCode && email) {
      const booking = await repos.booking.getBookingByReference(tenantId, referenceCode.trim().toUpperCase());
      if (!booking || booking.customer_email.toLowerCase() !== email.trim().toLowerCase()) {
        throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'No matching booking found.');
      }
      const newToken = signGuestToken(
        {
          bookingId: booking.id,
          referenceCode: booking.reference_code,
          email: booking.customer_email,
          exp: Date.now() + 2 * 3600 * 1000,
        },
        guestTokenSecret
      );
      await repos.booking.saveGuestVerificationToken({
        bookingId: booking.id,
        email: booking.customer_email,
        tokenHash: sha256Hex(newToken),
        expiresAt: new Date(Date.now() + 2 * 3600 * 1000),
      });
      return { verificationSent: true, guestAccessToken: newToken };
    }

    throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Verification token or reference + email is required.');
  }

  async function reassignBooking(
    tenantId,
    bookingId,
    { itemId = null, staffId = null, resourceIds = null, actorUserId = null, actorRole = 'admin', reason = null }
  ) {
    return repos.withTransaction(async (conn) => {
      const booking = await repos.booking.getBookingById(tenantId, bookingId, conn);
      if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
      const targetItem = itemId
        ? (booking.items || []).find((i) => Number(i.id) === Number(itemId))
        : (booking.items || []).find((i) => i.status !== 'cancelled');
      if (!targetItem) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Active booking item not found.');

      const nextStaffId = staffId !== undefined && staffId !== null ? Number(staffId) : targetItem.staff_id;
      const nextResourceIds = Array.isArray(resourceIds)
        ? resourceIds.map(Number).filter(Boolean)
        : (targetItem.resources || []).map((r) => r.resource_id);

      const isOvernightItem =
        targetItem.booking_mode === 'overnight' ||
        targetItem.booking_mode_snapshot === 'overnight' ||
        Boolean(targetItem.checkin_date && targetItem.checkout_date);

      if (isOvernightItem) {
        // Validate newly assigned rooms via overnight check (skip when temporarily unassigning room for front-desk reassignment)
        if (nextResourceIds.length > 0 && targetItem.checkin_date && targetItem.checkout_date) {
          for (const rid of nextResourceIds) {
            await availabilityService.checkOvernightAvailability(
              tenantId,
              {
                branchId: booking.branch_id,
                serviceId: targetItem.service_id,
                checkinDate: targetItem.checkin_date,
                checkoutDate: targetItem.checkout_date,
                resourceId: rid,
                partySize: Number(targetItem.party_size || 1),
                excludeBookingId: booking.id,
              },
              conn
            );
          }
        }
      } else {
        await availabilityService.validateExactWindow(
          tenantId,
          {
            branchId: booking.branch_id,
            serviceId: targetItem.service_id,
            startAt: targetItem.start_at,
            staffId: nextStaffId,
            resourceIds: nextResourceIds,
            excludeBookingId: booking.id,
            allowOutsideNotice: true,
          },
          conn
        );
      }

      await repos.booking.updateBookingItemSchedule(
        targetItem.id,
        {
          staffId: nextStaffId,
          startAt: targetItem.start_at,
          endAt: targetItem.end_at,
          occupiedStartAt: targetItem.occupied_start_at,
          occupiedEndAt: targetItem.occupied_end_at,
          resourceIds: nextResourceIds,
        },
        conn
      );

      await repos.core.appendAuditLog(
        {
          tenantId,
          branchId: booking.branch_id,
          actorUserId,
          actorRole,
          action: 'booking.reassigned',
          entityType: 'booking',
          entityId: bookingId,
          before: { staffId: targetItem.staff_id, resourceIds: (targetItem.resources || []).map((r) => r.resource_id) },
          after: { staffId: nextStaffId, resourceIds: nextResourceIds, reason },
        },
        conn
      );

      return repos.booking.getBookingById(tenantId, bookingId, conn);
    });
  }

  async function recordRefund(
    tenantId,
    bookingId,
    { amountMinor, reason = null, method = 'manual', actorUserId = null, actorRole = 'admin' }
  ) {
    return repos.withTransaction(async (conn) => {
      const booking = await repos.booking.getBookingById(tenantId, bookingId, conn);
      if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
      const refundAmount = Math.round(Number(amountMinor ?? booking.paid_minor ?? 0));
      if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
        throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Refund amount must be positive.');
      }

      const txns = await repos.payments.listByBooking(booking.id, conn);
      const refundableMax = Math.max(0, Number(booking.paid_minor || 0));
      if (refundableMax > 0 && refundAmount > refundableMax) {
        throw new BookingError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          `Refund amount (${(refundAmount / 100).toFixed(2)}) exceeds refundable balance (${(refundableMax / 100).toFixed(2)}).`
        );
      }

      let providerName = method || 'manual';
      let providerRefundId = null;
      let status = 'completed';

      const chargeTxn = txns.find((t) => t.transaction_type === 'charge' && t.status === 'succeeded');
      if (chargeTxn && paymentProvider?.isConfigured) {
        const res = await paymentProvider.refund({
          providerIntentId: chargeTxn.provider_intent_id,
          amountMinor: refundAmount,
        });
        providerName = res.providerName || 'configured';
        providerRefundId = res.refundId || null;
        status = 'completed';
      } else {
        status = 'manual';
      }

      const refund = await repos.payments.createRefundRecord(
        {
          tenant_id: tenantId,
          booking_id: booking.id,
          payment_reference: chargeTxn?.provider_intent_id || `REF-${Date.now()}`,
          amount_minor: refundAmount,
          currency: booking.currency || 'USD',
          reason: reason || 'Admin refund recorded',
          status,
          provider: providerName,
          provider_refund_id: providerRefundId,
          processed_by: actorUserId,
        },
        conn
      );

      const newPaid = Math.max(0, Number(booking.paid_minor || 0) - refundAmount);
      const newRefunded = Number(booking.refunded_minor || 0) + refundAmount;
      await repos.booking.updateBookingPaymentStatus(
        tenantId,
        booking.id,
        {
          paymentStatus: newPaid === 0 ? PAYMENT_STATUS.REFUNDED : PAYMENT_STATUS.PARTIALLY_REFUNDED,
          paidMinor: newPaid,
          refundedMinor: newRefunded,
        },
        conn
      );
      if (repos.booking.updateBookingFinancials) {
        await repos.booking.updateBookingFinancials(
          tenantId,
          booking.id,
          {
            refundStatus: newPaid === 0 ? REFUND_STATUS.REFUNDED : REFUND_STATUS.PARTIALLY_REFUNDED,
          },
          conn
        );
      }
      if (repos.ledger?.addEntry) {
        await repos.ledger.addEntry(
          {
            tenant_id: tenantId,
            branch_id: booking.branch_id,
            booking_id: booking.id,
            external_customer_id: booking.external_customer_id,
            customer_email: booking.customer_email,
            entry_type: LEDGER_ENTRY_TYPES.REFUND,
            direction: 'credit',
            amount_minor: refundAmount,
            currency: booking.currency || 'USD',
            reference: providerRefundId || refund.payment_reference || null,
            reason: reason || 'Admin refund recorded',
            actor_user_id: actorUserId,
            actor_role: actorRole,
          },
          conn
        );
      }

      await repos.core.appendAuditLog(
        {
          tenantId,
          branchId: booking.branch_id,
          actorUserId,
          actorRole,
          action: 'booking.refund_recorded',
          entityType: 'booking',
          entityId: bookingId,
          after: { amountMinor: refundAmount, status, providerName, reason },
        },
        conn
      );

      return {
        refund,
        booking: await repos.booking.getBookingById(tenantId, bookingId, conn),
      };
    });
  }

  async function recordManualPayment(
    tenantId,
    bookingId,
    {
      amountMinor,
      paymentMethod = 'cash',
      reference = null,
      notes = null,
      actorUserId = null,
      actorRole = 'admin',
      idempotencyKey = null,
      allowOverpayment = false,
    }
  ) {
    const requestHash = sha256Hex(
      JSON.stringify({ bookingId: Number(bookingId), amountMinor: Math.round(Number(amountMinor || 0)), paymentMethod, reference: reference || null })
    );
    if (idempotencyKey && repos.booking.getIdempotencyRecord) {
      const existingIdem = await repos.booking.getIdempotencyRecord(tenantId, 'manual_payment', idempotencyKey);
      if (existingIdem) {
        if (existingIdem.request_hash !== requestHash) {
          throw new BookingError(409, ERROR_CODES.CONFLICT_IDEMPOTENCY_MISMATCH, 'Payment idempotency key reused with different details.');
        }
        return existingIdem.response_json;
      }
    }

    return repos.withTransaction(async (conn) => {
      const booking = await repos.booking.getBookingById(tenantId, bookingId, conn);
      if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
      if (['cancelled', 'rejected'].includes(booking.status)) {
        throw new BookingError(409, ERROR_CODES.INVALID_STATUS_TRANSITION, `Cannot record a payment on a ${booking.status} booking.`);
      }
      const payAmount = Math.round(Number(amountMinor || 0));
      if (!Number.isFinite(payAmount) || payAmount <= 0) {
        throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Payment amount must be greater than zero.');
      }

      const trimmedRef = reference ? String(reference).trim() : null;
      if (trimmedRef && repos.payments.listByBooking) {
        const existingTxns = await repos.payments.listByBooking(booking.id, conn);
        const dupRef = (existingTxns || []).find(
          (t) => t.transaction_type === 'charge' && t.status === 'succeeded' && t.provider_intent_id === trimmedRef
        );
        if (dupRef) {
          throw new BookingError(409, ERROR_CODES.CONFLICT_IDEMPOTENCY_MISMATCH, `Duplicate payment reference "${trimmedRef}" already recorded for this booking.`);
        }
      }

      const totalDue = Math.max(0, Number(booking.total_minor || 0));
      const waivedMinor = Math.max(0, Number(booking.waived_fee_minor || 0));
      const remainingDue = Math.max(0, totalDue - Number(booking.paid_minor || 0) - waivedMinor);
      if (!allowOverpayment && totalDue > 0 && payAmount > remainingDue) {
        throw new BookingError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          `Payment amount exceeds the remaining balance due (${(remainingDue / 100).toFixed(2)} ${booking.currency || 'USD'}).`
        );
      }

      const txn = await repos.payments.createTransaction(
        {
          tenant_id: tenantId,
          booking_id: booking.id,
          provider_name: 'manual',
          provider_intent_id: trimmedRef || `MAN-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          payment_mode: paymentMethod,
          transaction_type: 'charge',
          amount_minor: payAmount,
          currency: booking.currency || 'USD',
          status: 'succeeded',
          notes: notes || null,
          recorded_by: actorUserId,
        },
        conn
      );

      const newPaid = Number(booking.paid_minor || 0) + payAmount;
      const nextPayStatus =
        newPaid >= Math.max(0, totalDue - waivedMinor) && totalDue > 0
          ? PAYMENT_STATUS.PAID
          : Number(booking.deposit_due_minor || 0) > 0 && newPaid <= Number(booking.deposit_due_minor)
          ? PAYMENT_STATUS.DEPOSIT_PAID
          : PAYMENT_STATUS.PARTIALLY_PAID;

      await repos.booking.updateBookingPaymentStatus(
        tenantId,
        booking.id,
        {
          paymentStatus: nextPayStatus,
          paidMinor: newPaid,
        },
        conn
      );
      const nextDueMinor = Math.max(0, totalDue - newPaid - waivedMinor);
      if (repos.booking.updateBookingFinancials) {
        await repos.booking.updateBookingFinancials(tenantId, booking.id, { outstandingDueMinor: nextDueMinor }, conn);
      }
      if (repos.ledger?.addEntry) {
        await repos.ledger.addEntry(
          {
            tenant_id: tenantId,
            branch_id: booking.branch_id,
            booking_id: booking.id,
            external_customer_id: booking.external_customer_id,
            customer_email: booking.customer_email,
            entry_type: nextPayStatus === PAYMENT_STATUS.DEPOSIT_PAID ? LEDGER_ENTRY_TYPES.DEPOSIT : LEDGER_ENTRY_TYPES.BALANCE_PAYMENT,
            direction: 'credit',
            amount_minor: payAmount,
            currency: booking.currency || 'USD',
            reference: txn?.provider_intent_id || trimmedRef || null,
            reason: notes || `Manual ${paymentMethod} payment`,
            actor_user_id: actorUserId,
            actor_role: actorRole,
          },
          conn
        );
      }
      // Proportionally distribute paid amount across items
      if (operationsService?.allocateBookingTotalsToItems && repos.booking.updateItemAllocation) {
        const paidShares = operationsService.allocateBookingTotalsToItems(booking.items || [], newPaid);
        for (const share of paidShares) {
          if (share.itemId) {
            await repos.booking.updateItemAllocation(booking.id, share.itemId, { paidAllocationMinor: share.allocationMinor }, conn);
          }
        }
      }

      await repos.core.appendAuditLog(
        {
          tenantId,
          branchId: booking.branch_id,
          actorUserId,
          actorRole,
          action: 'booking.payment_recorded',
          entityType: 'booking',
          entityId: bookingId,
          after: { amountMinor: payAmount, paymentMethod, paymentStatus: nextPayStatus, newPaid, reference: txn?.provider_intent_id || trimmedRef },
        },
        conn
      );

      const responseObj = {
        payment: txn,
        booking: await repos.booking.getBookingById(tenantId, bookingId, conn),
      };
      if (idempotencyKey && repos.booking.saveIdempotencyRecord) {
        await repos.booking.saveIdempotencyRecord(tenantId, 'manual_payment', idempotencyKey, requestHash, 201, responseObj, 24, conn);
      }
      return responseObj;
    });
  }

  async function getCancellationPreview(tenantId, bookingId) {
    const booking = await repos.booking.getBookingById(tenantId, bookingId);
    if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
    const policy = booking.policy_snapshot_json || (await repos.core.resolvePolicy(tenantId, { branchId: booking.branch_id })) || {};
    const hoursUntil = (new Date(booking.start_at).getTime() - Date.now()) / 3600000;
    const deadlineHours = Number(policy.cancellation_deadline_hours || 24);
    const isLate = hoursUntil < deadlineHours;
    const feeBps = isLate ? Number(policy.late_cancellation_fee_bps ?? policy.late_cancel_fee_bps ?? 0) : 0;
    const calculatedFeeMinor = isLate && feeBps > 0 ? calculateBpsAmount(Number(booking.total_minor || 0), feeBps) : 0;
    const paidMinor = Number(booking.paid_minor || 0);
    const eligibleRefundMinor = Math.max(0, paidMinor - calculatedFeeMinor);
    const remainingDueMinor = Math.max(0, calculatedFeeMinor - paidMinor);

    return {
      bookingId: booking.id,
      referenceCode: booking.reference_code,
      currency: booking.currency || 'USD',
      originalTotalMinor: Number(booking.total_minor || 0),
      paidMinor,
      hoursUntilStart: Math.max(0, Math.round(hoursUntil * 10) / 10),
      cancellationDeadlineHours: deadlineHours,
      isLateCancellation: isLate,
      lateCancelFeeBps: feeBps,
      calculatedFeeMinor,
      eligibleRefundMinor,
      remainingDueMinor,
      policyName: policy.name || 'Standard Policy',
    };
  }

  return {
    createHold,
    replaceHold,
    releaseHold,
    createBooking,
    transitionStatus,
    cancelBooking,
    getCancellationPreview,
    rescheduleBooking,
    verifyGuestAccess,
    reassignBooking,
    recordRefund,
    recordManualPayment,
  };
}
