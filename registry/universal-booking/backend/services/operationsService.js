import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import { getEffectiveSettingsMap } from './branchConfigService.js';
import {
  ACTIVE_OCCUPANCY_STATUSES,
  BOOKING_STATUS,
  LEDGER_ENTRY_TYPES,
  PAYMENT_STATUS,
  REFUND_STATUS,
  computeAggregateBookingStatus,
} from '../config/statusMachine.js';

/**
 * Operational Finance, Hierarchy, Dues, Change-Booking & Impact-Guard Service.
 * Ensures server-authoritative pricing deltas, append-only financial ledger entries,
 * explicit per-visit allocations, and zero hardcoded business limits.
 */
export function createOperationsService({ repos, pricingService, settings }) {
  /**
   * Allocate booking-level total (including discounts/taxes/fees) proportionally across items
   * so the full amount is never dumped solely onto the first item.
   */
  function allocateBookingTotalsToItems(items = [], bookingTotalMinor = 0) {
    if (!items.length) return [];
    const baseSum = items.reduce((s, it) => s + Math.max(0, Number(it.line_total_minor || it.lineTotalMinor || 0)), 0);
    let remaining = Math.max(0, Math.round(Number(bookingTotalMinor || 0)));
    return items.map((it, idx) => {
      if (idx === items.length - 1) {
        return { itemId: it.id, allocationMinor: remaining };
      }
      const lineAmt = Math.max(0, Number(it.line_total_minor || it.lineTotalMinor || 0));
      const share = baseSum > 0 ? Math.round((bookingTotalMinor * lineAmt) / baseSum) : Math.floor(bookingTotalMinor / items.length);
      const bounded = Math.min(remaining, Math.max(0, share));
      remaining -= bounded;
      return { itemId: it.id, allocationMinor: bounded };
    });
  }

  async function recordBookingCreationLedger(tenantId, booking) {
    if (!repos.ledger?.addEntry) return;
    const totalMinor = Number(booking.total_minor || 0);
    if (totalMinor > 0) {
      await repos.ledger.addEntry({
        tenant_id: tenantId,
        branch_id: booking.branch_id,
        booking_id: booking.id,
        external_customer_id: booking.external_customer_id,
        customer_email: booking.customer_email,
        entry_type: LEDGER_ENTRY_TYPES.CHARGE,
        direction: 'debit',
        amount_minor: totalMinor,
        currency: booking.currency || 'USD',
        reference: booking.reference_code,
        reason: 'Booking charge created',
        idempotency_key: `charge:booking:${booking.id}`,
        actor_user_id: booking.created_by || null,
        actor_role: booking.actor_role || 'system',
      });
    }
    const allocations = allocateBookingTotalsToItems(booking.items || [], totalMinor);
    if (repos.booking.updateItemAllocation) {
      for (const a of allocations) {
        if (a.itemId) {
          await repos.booking.updateItemAllocation(booking.id, a.itemId, {
            paymentAllocationMinor: a.allocationMinor,
          });
        }
      }
    }
  }

  async function updateVisitItemStatus(
    tenantId,
    bookingId,
    itemId,
    { status, staffNotes = undefined, actorUserId = null, actorRole = 'admin', reason = null, override = false }
  ) {
    const allowed = ['confirmed', 'waiting', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show'];
    if (!allowed.includes(status)) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, `Unsupported visit item status: ${status}`);
    }
    const booking = await repos.booking.getBookingById(tenantId, bookingId);
    if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
    const target = (booking.items || []).find((i) => Number(i.id) === Number(itemId));
    if (!target) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking visit item not found.');

    let assignmentOverrideUsed = false;
    if (status === 'in_progress') {
      const svc = target.service_id ? await repos.catalog.getServiceById(tenantId, target.service_id) : null;
      const missing = [];
      if (svc?.requires_staff && !target.staff_id) {
        missing.push({ itemId: target.id, serviceName: target.service_name_snapshot || svc.name, missing: 'staff' });
      }
      if (svc?.requires_resource && !(Array.isArray(target.resources) && target.resources.length > 0)) {
        missing.push({ itemId: target.id, serviceName: target.service_name_snapshot || svc.name, missing: 'resource' });
      }
      if (missing.length > 0) {
        if (!override || !String(reason || '').trim()) {
          throw new BookingError(
            409,
            ERROR_CODES.INVALID_STATUS_TRANSITION,
            `Cannot start "${target.service_name_snapshot || svc?.name || 'item'}": missing required ${missing.map((m) => m.missing).join(' and ')}.`,
            { missingAssignments: missing }
          );
        }
        assignmentOverrideUsed = true;
      }
    }

    const beforeStatus = target.status;
    await repos.booking.updateItemStatusAndNotes(bookingId, itemId, { status, staffNotes });

    const refreshed = await repos.booking.getBookingById(tenantId, bookingId);
    const nextParentStatus = computeAggregateBookingStatus(refreshed.items || [], booking.status);

    // IMPORTANT: Never auto-mark payment as paid upon completion!
    if (nextParentStatus !== booking.status && repos.booking.updateBookingFinancials) {
      await repos.booking.updateBookingFinancials(tenantId, bookingId, { status: nextParentStatus });
    }

    await repos.core.appendAuditLog({
      tenantId,
      branchId: booking.branch_id,
      actorUserId,
      actorRole,
      action: assignmentOverrideUsed ? `booking_item.status.${status}.override` : `booking_item.status.${status}`,
      entityType: 'booking_item',
      entityId: itemId,
      before: { status: beforeStatus, parentStatus: booking.status },
      after: { status, parentStatus: nextParentStatus, reason, ...(assignmentOverrideUsed ? { assignmentOverride: true } : {}) },
    });

    return repos.booking.getBookingById(tenantId, bookingId);
  }

  async function previewBookingChange(tenantId, bookingId, { items = [], couponCode = null, tipMinor = 0 }) {
    const booking = await repos.booking.getBookingById(tenantId, bookingId);
    if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
    if (!Array.isArray(items) || items.length === 0) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'At least one service item is required to preview a change.');
    }

    const quote = await pricingService.calculateQuote(tenantId, {
      branchId: booking.branch_id,
      items,
      couponCode: couponCode ?? booking.coupon_code ?? null,
    });
    const safeTip = Math.max(0, Math.round(Number(tipMinor || booking.tip_minor || 0)));
    const newTotalMinor = Number(quote.totalMinor || 0) + safeTip;
    const oldTotalMinor = Number(booking.total_minor || 0);
    const paidMinor = Number(booking.paid_minor || 0);
    const waivedMinor = Number(booking.waived_fee_minor || 0);
    const deltaMinor = newTotalMinor - oldTotalMinor;
    const additionalChargeDueMinor = Math.max(0, newTotalMinor - paidMinor - waivedMinor);
    const creditOrRefundEligibleMinor = Math.max(0, paidMinor - newTotalMinor);

    return {
      bookingId: booking.id,
      referenceCode: booking.reference_code,
      currency: quote.currency || booking.currency || 'USD',
      previousTotalMinor: oldTotalMinor,
      newTotalMinor,
      paidMinor,
      deltaMinor,
      additionalChargeDueMinor,
      creditOrRefundEligibleMinor,
      quote,
    };
  }

  async function commitBookingChange(
    tenantId,
    bookingId,
    { items = [], couponCode = null, tipMinor = 0, reason = 'Booking modified', actorUserId = null, actorRole = 'admin' }
  ) {
    const preview = await previewBookingChange(tenantId, bookingId, { items, couponCode, tipMinor });
    const booking = await repos.booking.getBookingById(tenantId, bookingId);
    const safeTip = Math.max(0, Math.round(Number(tipMinor || booking.tip_minor || 0)));
    const newPaid = Number(booking.paid_minor || 0);
    const newWaived = Number(booking.waived_fee_minor || 0);
    const newDue = Math.max(0, preview.newTotalMinor - newPaid - newWaived);

    const nextPaymentStatus =
      newDue === 0 && preview.newTotalMinor > 0
        ? PAYMENT_STATUS.PAID
        : newPaid > 0 && newPaid < preview.newTotalMinor
        ? PAYMENT_STATUS.PARTIALLY_PAID
        : booking.payment_status;

    if (repos.booking.updateBookingFinancials) {
      await repos.booking.updateBookingFinancials(tenantId, bookingId, {
        subtotalMinor: preview.quote.subtotalMinor,
        discountMinor: preview.quote.discountMinor,
        taxMinor: preview.quote.taxMinor,
        feeMinor: preview.quote.feeMinor,
        tipMinor: safeTip,
        totalMinor: preview.newTotalMinor,
        outstandingDueMinor: newDue,
        paymentStatus: nextPaymentStatus,
      });
    }

    if (repos.ledger?.addEntry && preview.deltaMinor !== 0) {
      await repos.ledger.addEntry({
        tenant_id: tenantId,
        branch_id: booking.branch_id,
        booking_id: booking.id,
        external_customer_id: booking.external_customer_id,
        customer_email: booking.customer_email,
        entry_type: preview.deltaMinor > 0 ? LEDGER_ENTRY_TYPES.ADDITIONAL_CHARGE : LEDGER_ENTRY_TYPES.CREDIT,
        direction: preview.deltaMinor > 0 ? 'debit' : 'credit',
        amount_minor: Math.abs(preview.deltaMinor),
        currency: preview.currency,
        reference: booking.reference_code,
        reason,
        actor_user_id: actorUserId,
        actor_role: actorRole,
      });
    }

    if (repos.changeHistory?.addChange) {
      await repos.changeHistory.addChange({
        tenant_id: tenantId,
        booking_id: booking.id,
        change_type: 'booking_modified',
        before_json: {
          totalMinor: preview.previousTotalMinor,
          items: (booking.items || []).map((i) => ({ id: i.id, serviceId: i.service_id, name: i.service_name_snapshot })),
        },
        after_json: {
          totalMinor: preview.newTotalMinor,
          items: preview.quote.lineItems.map((i) => ({ serviceId: i.serviceId, name: i.serviceName, lineTotalMinor: i.lineTotalMinor })),
        },
        price_delta_minor: preview.deltaMinor,
        reason,
        actor_user_id: actorUserId,
        actor_role: actorRole,
      });
    }

    return {
      preview,
      booking: await repos.booking.getBookingById(tenantId, bookingId),
    };
  }

  async function listOutstandingDues(tenantId, { branchId = null, branchIds = null, search = '' } = {}) {
    if (Array.isArray(branchIds) && branchIds.length === 0) {
      return { items: [], totalDueMinor: 0, count: 0 };
    }
    const { items } = await repos.booking.listBookings(tenantId, {
      branchId: branchId || undefined,
      branchIds: !branchId && Array.isArray(branchIds) ? branchIds : undefined,
      limit: 250,
      page: 1,
    });
    const q = String(search || '').trim().toLowerCase();
    const dues = [];
    for (const b of items || []) {
      const total = Number(b.total_minor || 0);
      const cancelFee = Number(b.cancellation_fee_minor || 0);
      const paid = Number(b.paid_minor || 0);
      const waived = Number(b.waived_fee_minor || 0);
      const isCancelledOrNoShow = ['cancelled', 'rejected', 'no_show'].includes(b.status);
      const payableBasis = isCancelledOrNoShow ? cancelFee : total;
      const dueMinor = Math.max(0, payableBasis - paid - waived);
      if (dueMinor <= 0) continue;
      if (q) {
        const hay = `${b.reference_code} ${b.customer_first_name} ${b.customer_last_name || ''} ${b.customer_email} ${b.customer_phone || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      dues.push({
        bookingId: b.id,
        referenceCode: b.reference_code,
        branchId: b.branch_id,
        customerName: `${b.customer_first_name || ''} ${b.customer_last_name || ''}`.trim() || 'Guest',
        customerEmail: b.customer_email,
        customerPhone: b.customer_phone || '',
        bookingStatus: b.status,
        paymentStatus: b.payment_status,
        dueType: b.status === BOOKING_STATUS.NO_SHOW ? 'no_show_fee' : b.status === BOOKING_STATUS.CANCELLED ? 'cancellation_fee' : 'unpaid_balance',
        payableBasisMinor: payableBasis,
        paidMinor: paid,
        waivedMinor: waived,
        dueMinor,
        currency: b.currency || 'USD',
        startAt: b.start_at,
      });
    }
    const totalDueMinor = dues.reduce((s, d) => s + d.dueMinor, 0);
    return { items: dues, totalDueMinor, count: dues.length };
  }

  async function waiveDue(
    tenantId,
    bookingId,
    { amountMinor, feeType = 'due_balance', reason, actorUserId = null, actorRole = 'admin' }
  ) {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'A mandatory reason is required to waive an outstanding fee or balance.');
    }
    const booking = await repos.booking.getBookingById(tenantId, bookingId);
    if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');

    const isCancelledOrNoShow = ['cancelled', 'rejected', 'no_show'].includes(booking.status);
    const basis = isCancelledOrNoShow ? Number(booking.cancellation_fee_minor || 0) : Number(booking.total_minor || 0);
    const currentDue = Math.max(0, basis - Number(booking.paid_minor || 0) - Number(booking.waived_fee_minor || 0));
    const waiveAmount = Math.round(Number(amountMinor ?? currentDue));
    if (!Number.isFinite(waiveAmount) || waiveAmount <= 0) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Waiver amount must be greater than zero.');
    }
    if (waiveAmount > currentDue && currentDue > 0) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Waiver amount cannot exceed the remaining due balance.');
    }

    const waiver = await repos.ledger.addWaiver({
      tenant_id: tenantId,
      branch_id: booking.branch_id,
      booking_id: booking.id,
      customer_email: booking.customer_email,
      waived_amount_minor: waiveAmount,
      currency: booking.currency || 'USD',
      fee_type: feeType,
      reason: cleanReason,
      approved_by: actorUserId,
    });

    await repos.ledger.addEntry({
      tenant_id: tenantId,
      branch_id: booking.branch_id,
      booking_id: booking.id,
      external_customer_id: booking.external_customer_id,
      customer_email: booking.customer_email,
      entry_type: LEDGER_ENTRY_TYPES.WAIVER,
      direction: 'credit',
      amount_minor: waiveAmount,
      currency: booking.currency || 'USD',
      reason: cleanReason,
      actor_user_id: actorUserId,
      actor_role: actorRole,
    });

    const newWaived = Number(booking.waived_fee_minor || 0) + waiveAmount;
    const remainingDue = Math.max(0, basis - Number(booking.paid_minor || 0) - newWaived);
    if (repos.booking.updateBookingFinancials) {
      await repos.booking.updateBookingFinancials(tenantId, booking.id, {
        waivedFeeMinor: newWaived,
        outstandingDueMinor: remainingDue,
      });
    }

    await repos.core.appendAuditLog({
      tenantId,
      branchId: booking.branch_id,
      actorUserId,
      actorRole,
      action: 'dues.waived',
      entityType: 'booking',
      entityId: booking.id,
      after: { waiveAmount, feeType, reason: cleanReason, remainingDue },
    });

    return {
      waiver,
      remainingDueMinor: remainingDue,
      booking: await repos.booking.getBookingById(tenantId, booking.id),
    };
  }

  async function checkCustomerDuesRestriction(tenantId, customerEmail, branchId = null) {
    if (!customerEmail) return { restricted: false, unpaidBookings: 0, unpaidMinor: 0 };
    const dbSettings = (await getEffectiveSettingsMap(repos, tenantId, branchId)) || {};
    const duesPolicy = dbSettings.duesPolicy?.value || settings.duesPolicy || { restrictEnabled: false };
    if (!duesPolicy.restrictEnabled) {
      return { restricted: false, unpaidBookings: 0, unpaidMinor: 0 };
    }
    const dues = await listOutstandingDues(tenantId, { search: customerEmail });
    const exact = dues.items.filter((d) => String(d.customerEmail || '').toLowerCase() === String(customerEmail).toLowerCase());
    const unpaidMinor = exact.reduce((s, d) => s + d.dueMinor, 0);
    const maxCount = duesPolicy.maxUnpaidBookings ? Number(duesPolicy.maxUnpaidBookings) : null;
    const maxMinor = duesPolicy.maxUnpaidMinor ? Number(duesPolicy.maxUnpaidMinor) : null;
    const countExceeded = maxCount !== null && exact.length >= maxCount;
    const amountExceeded = maxMinor !== null && unpaidMinor >= maxMinor;
    return {
      restricted: countExceeded || amountExceeded,
      unpaidBookings: exact.length,
      unpaidMinor,
      policy: duesPolicy,
    };
  }

  async function checkBranchArchiveImpact(tenantId, branchId) {
    const id = Number(branchId);
    const [bookingsRes, allBranches, staffList, resourceList, activeHolds, packagesList] = await Promise.all([
      repos.booking.listBookings(tenantId, { branchId: id, limit: 250 }),
      repos.branch.listBranches(tenantId, { activeOnly: false }).catch(() => []),
      repos.staff?.listStaff ? repos.staff.listStaff(tenantId, { branchId: id, activeOnly: true }).catch(() => []) : Promise.resolve([]),
      repos.resource?.listResources ? repos.resource.listResources(tenantId, { branchId: id, activeOnly: true }).catch(() => []) : Promise.resolve([]),
      repos.booking?.listActiveHolds ? repos.booking.listActiveHolds({ tenantId, branchId: id }).catch(() => []) : Promise.resolve([]),
      repos.packages?.listPackages ? repos.packages.listPackages(tenantId, { activeOnly: true }).catch(() => []) : Promise.resolve([]),
    ]);
    const now = Date.now();
    const upcoming = (bookingsRes?.items || []).filter(
      (b) => ACTIVE_OCCUPANCY_STATUSES.includes(b.status) && new Date(b.end_at).getTime() >= now
    );
    const activeBranches = (allBranches || []).filter((b) => b.is_active !== false && b.is_active !== 0 && b.status !== 'archived');
    const isLastActiveBranch =
      activeBranches.length <= 1 && activeBranches.some((b) => Number(b.id) === id);
    const linkedPackages = (packagesList || []).filter((p) => {
      if (Array.isArray(p.branchIds) && p.branchIds.length > 0) return p.branchIds.map(Number).includes(id);
      if (Array.isArray(p.eligible_branch_ids_json) && p.eligible_branch_ids_json.length > 0) {
        return p.eligible_branch_ids_json.map(Number).includes(id);
      }
      return false;
    });
    const reasons = [];
    if (isLastActiveBranch) reasons.push('This is the last active location for your business.');
    if (upcoming.length > 0) reasons.push(`${upcoming.length} upcoming booking(s) remain unresolved.`);
    if ((activeHolds || []).length > 0) reasons.push(`${activeHolds.length} active checkout hold(s) exist.`);

    return {
      canArchive: !isLastActiveBranch && upcoming.length === 0,
      canDeactivate: !isLastActiveBranch && upcoming.length === 0,
      isLastActiveBranch,
      unresolvedCount: upcoming.length,
      activeHoldsCount: (activeHolds || []).length,
      activeStaffCount: (staffList || []).length,
      activeResourcesCount: (resourceList || []).length,
      linkedPackagesCount: linkedPackages.length,
      reasons,
      bookings: upcoming.slice(0, 10).map((b) => ({
        id: b.id,
        referenceCode: b.reference_code,
        status: b.status,
        startAt: b.start_at,
        customerName: `${b.customer_first_name || ''} ${b.customer_last_name || ''}`.trim(),
      })),
    };
  }

  async function checkServiceArchiveImpact(tenantId, serviceId) {
    const [{ items }, packages] = await Promise.all([
      repos.booking.listBookings(tenantId, { limit: 250 }),
      repos.packages?.listPackages ? repos.packages.listPackages(tenantId, { activeOnly: true }) : Promise.resolve([]),
    ]);
    const now = Date.now();
    const futureBookings = (items || []).filter(
      (b) =>
        ACTIVE_OCCUPANCY_STATUSES.includes(b.status) &&
        new Date(b.end_at).getTime() >= now &&
        (b.items || []).some((it) => Number(it.service_id) === Number(serviceId) && it.status !== 'cancelled')
    );
    const affectedPackages = (packages || []).filter((p) =>
      (p.services || []).some((s) => Number(s.service_id || s) === Number(serviceId))
    );
    return {
      futureBookingsCount: futureBookings.length,
      affectedPackagesCount: affectedPackages.length,
      bookings: futureBookings.slice(0, 10).map((b) => ({ id: b.id, referenceCode: b.reference_code, startAt: b.start_at })),
      packages: affectedPackages.map((p) => ({ id: p.id, name: p.name })),
    };
  }

  async function recordRefundAllocation(tenantId, bookingId, itemId, { amountMinor, reason, actorUserId = null, actorRole = 'admin' }) {
    const booking = await repos.booking.getBookingById(tenantId, bookingId);
    if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
    const item = (booking.items || []).find((i) => Number(i.id) === Number(itemId));
    if (!item) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking visit item not found.');
    const amt = Math.round(Number(amountMinor || 0));
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Refund amount must be positive.');
    }
    const maxRefundable = Math.max(0, Number(booking.paid_minor || 0));
    if (maxRefundable > 0 && amt > maxRefundable) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Refund amount exceeds refundable booking balance.');
    }
    const nextItemRefund = Number(item.refund_allocation_minor || 0) + amt;
    if (repos.booking.updateItemAllocation) {
      await repos.booking.updateItemAllocation(bookingId, itemId, { refundAllocationMinor: nextItemRefund });
    }
    const nextPaid = Math.max(0, Number(booking.paid_minor || 0) - amt);
    const nextRefunded = Number(booking.refunded_minor || 0) + amt;
    const nextRefundStatus = nextPaid === 0 ? REFUND_STATUS.REFUNDED : REFUND_STATUS.PARTIALLY_REFUNDED;
    if (repos.booking.updateBookingFinancials) {
      await repos.booking.updateBookingFinancials(tenantId, bookingId, {
        paidMinor: nextPaid,
        refundedMinor: nextRefunded,
        refundStatus: nextRefundStatus,
        paymentStatus: nextPaid === 0 ? PAYMENT_STATUS.REFUNDED : PAYMENT_STATUS.PARTIALLY_REFUNDED,
      });
    }
    await repos.ledger.addEntry({
      tenant_id: tenantId,
      branch_id: booking.branch_id,
      booking_id: booking.id,
      booking_item_id: item.id,
      external_customer_id: booking.external_customer_id,
      customer_email: booking.customer_email,
      entry_type: LEDGER_ENTRY_TYPES.REFUND,
      direction: 'credit',
      amount_minor: amt,
      currency: booking.currency || 'USD',
      reason: reason || `Refund allocated to item ${item.service_name_snapshot}`,
      actor_user_id: actorUserId,
      actor_role: actorRole,
    });
    return repos.booking.getBookingById(tenantId, bookingId);
  }

  return {
    allocateBookingTotalsToItems,
    recordBookingCreationLedger,
    updateVisitItemStatus,
    previewBookingChange,
    commitBookingChange,
    listOutstandingDues,
    waiveDue,
    checkCustomerDuesRestriction,
    checkBranchArchiveImpact,
    checkServiceArchiveImpact,
    recordRefundAllocation,
  };
}
