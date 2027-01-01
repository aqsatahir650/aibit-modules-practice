import { calculateBpsAmount } from '../utils/currency.js';
import { enumerateDateRange, getZonedParts } from '../utils/timezone.js';
import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import { getEffectiveSettingsMap } from './branchConfigService.js';

export function createPricingService({ repos, features, settings }) {
  async function calculateQuote(
    tenantId,
    {
      branchId,
      items = [],
      couponCode = null,
      participantCount = 1,
      adults = null,
      children = null,
      roomsCount = 1,
      checkinDate = null,
      checkoutDate = null,
      nightsCount = 1,
      timeZone = settings.timezone || 'UTC',
    },
    conn = null
  ) {
    const branch = await repos.branch.getBranchById(tenantId, branchId, conn);
    const currency = branch?.currency || settings.currency || 'USD';
    const dbSettingsAll = (await repos.core.getSettings?.(tenantId, conn)) || {};
    const offeringExtensions = dbSettingsAll.offeringExtensions?.value || {};
    const pricingRules = features['booking-discounts']
      ? await repos.discounts.listPricingRules(tenantId, conn)
      : [];

    const lineItems = [];
    let subtotalMinor = 0;
    let packageCoveredMinor = 0;

    for (const reqItem of items) {
      const service = await repos.catalog.getServiceById(tenantId, reqItem.serviceId, conn);
      if (!service) {
        throw new BookingError(404, ERROR_CODES.NOT_FOUND, `Service ${reqItem.serviceId} not found.`);
      }

      // Base price: branch override -> staff custom price -> service base price
      let unitPriceMinor = Number(service.price_minor || 0);
      const branchOverride = (service.branchAvailability || []).find(
        (b) => Number(b.branch_id) === Number(branchId) && b.override_price_minor !== null
      );
      if (branchOverride) {
        unitPriceMinor = Number(branchOverride.override_price_minor);
      }

      if (reqItem.staffId && features['staff-scheduling']) {
        const staffList = await repos.staff.listStaff(tenantId, { branchId, activeOnly: false }, conn);
        const st = staffList.find((s) => Number(s.id) === Number(reqItem.staffId));
        const staffSvc = st?.services?.find((s) => Number(s.service_id) === Number(service.id));
        if (staffSvc && staffSvc.custom_price_minor != null) {
          unitPriceMinor = Number(staffSvc.custom_price_minor);
        }
      }

      // Service variant override (e.g., Sedan / SUV / Truck or room tier)
      let variantExtraDuration = 0;
      let resolvedVariantLabel = null;
      const requestedVariantKey = reqItem.variantKey || reqItem.variant_key || null;
      if (requestedVariantKey) {
        const dbVariant = (service.variants || []).find(
          (v) => (v.variant_key || v.variantKey) === requestedVariantKey
        );
        const defaultVariant = (settings.defaultVariants || []).find(
          (v) => (v.variantKey || v.variant_key) === requestedVariantKey
        );
        const chosen = dbVariant || defaultVariant;
        if (chosen) {
          resolvedVariantLabel = chosen.label;
          if (chosen.price_minor != null) {
            unitPriceMinor = Number(chosen.price_minor);
          } else if (chosen.priceMinor != null) {
            unitPriceMinor = Number(chosen.priceMinor);
          } else if (chosen.priceDeltaMinor != null || chosen.price_delta_minor != null) {
            unitPriceMinor += Number(chosen.priceDeltaMinor ?? chosen.price_delta_minor ?? 0);
          }
          if (chosen.duration_minutes != null) {
            variantExtraDuration = Number(chosen.duration_minutes) - Number(service.duration_minutes || 60);
          } else if (chosen.durationDeltaMinutes != null) {
            variantExtraDuration = Number(chosen.durationDeltaMinutes);
          }
        } else {
          resolvedVariantLabel = String(requestedVariantKey);
        }
      }

      // Apply dynamic time/date pricing rules
      if (reqItem.startAt && pricingRules.length) {
        const zoned = getZonedParts(reqItem.startAt, timeZone);
        for (const rule of pricingRules) {
          if (rule.branch_id && Number(rule.branch_id) !== Number(branchId)) continue;
          if (rule.service_id && Number(rule.service_id) !== Number(service.id)) continue;
          let applies = false;
          if (rule.rule_type === 'day_of_week' && Array.isArray(rule.condition_json?.days)) {
            applies = rule.condition_json.days.includes(zoned.dayOfWeek);
          } else if (rule.rule_type === 'date_range' && rule.condition_json?.start && rule.condition_json?.end) {
            applies = zoned.dateStr >= rule.condition_json.start && zoned.dateStr <= rule.condition_json.end;
          } else if (rule.rule_type === 'time_of_day' && rule.condition_json?.from && rule.condition_json?.to) {
            applies = zoned.timeStr >= rule.condition_json.from && zoned.timeStr <= rule.condition_json.to;
          }
          if (applies) {
            if (rule.adjustment_type === 'percentage') {
              unitPriceMinor += calculateBpsAmount(unitPriceMinor, Number(rule.adjustment_value) * 100);
            } else {
              unitPriceMinor += Number(rule.adjustment_value);
            }
          }
        }
      }

      const rawBaseUnitMinor = Number(service.price_minor);
      const pricingAvailable =
        branchOverride != null
          ? Number.isFinite(Number(branchOverride.override_price_minor)) && Number(branchOverride.override_price_minor) >= 0
          : Number.isFinite(rawBaseUnitMinor) && rawBaseUnitMinor >= 0;

      unitPriceMinor = Math.max(0, Number.isFinite(unitPriceMinor) ? unitPriceMinor : 0);
      const resolvedRoomsCount =
        service.booking_mode === 'overnight'
          ? Math.max(1, Number(reqItem.roomsCount || reqItem.rooms_count || roomsCount || reqItem.quantity || 1))
          : 1;
      const qty = service.booking_mode === 'overnight'
        ? Math.max(1, Number(nightsCount || 1))
        : service.pricing_type === 'per_person' || service.booking_mode === 'group'
        ? Math.max(1, Number(reqItem.quantity || participantCount || 1))
        : Math.max(1, Number(reqItem.quantity || 1));

      // Variant delta tracking for display clarity
      let variantDeltaMinor = 0;
      if (requestedVariantKey) {
        const dbVariant = (service.variants || []).find(
          (v) => (v.variant_key || v.variantKey) === requestedVariantKey
        );
        const defaultVariant = (settings.defaultVariants || []).find(
          (v) => (v.variantKey || v.variant_key) === requestedVariantKey
        );
        const chosenV = dbVariant || defaultVariant;
        if (chosenV && (chosenV.priceDeltaMinor != null || chosenV.price_delta_minor != null)) {
          variantDeltaMinor = Number(chosenV.priceDeltaMinor ?? chosenV.price_delta_minor ?? 0);
        }
      }

      // Add-ons
      const selectedAddonIds = Array.isArray(reqItem.addonIds) ? reqItem.addonIds.map(Number) : [];
      const matchedAddons = (service.addons || []).filter((a) => selectedAddonIds.includes(Number(a.id)));
      const addonsTotalMinor = matchedAddons.reduce((sum, a) => sum + Number(a.price_minor || 0), 0);
      const extraDurationMinutes = matchedAddons.reduce((sum, a) => sum + Number(a.extra_duration_minutes || 0), 0) + variantExtraDuration;

      let lineTotalMinor = unitPriceMinor * qty + addonsTotalMinor;
      let nightlyBreakdown = null;
      let extraGuestFeeTotalMinor = 0;
      let roomSubtotalMinor = unitPriceMinor * qty;
      let averageNightlyRateMinor = unitPriceMinor;
      let totalExtraGuests = 0;

      if (service.booking_mode === 'overnight') {
        const ext = offeringExtensions[String(service.id)] || service.extension || {};
        const checkinStr = reqItem.checkinDate || reqItem.checkin_date || checkinDate || null;
        const checkoutStr = reqItem.checkoutDate || reqItem.checkout_date || checkoutDate || null;
        const nightsList =
          checkinStr && checkoutStr && checkoutStr > checkinStr
            ? enumerateDateRange(checkinStr, checkoutStr)
            : [];
        const baseOcc = Math.max(1, Number(ext.base_occupancy || 2));
        const extraGuestFeePerNight = Math.max(0, Number(ext.extra_guest_fee_minor || 0));
        const totalAdultsResolved = reqItem.adults != null ? Number(reqItem.adults) : adults != null ? Number(adults) : null;
        const totalChildrenResolved = reqItem.children != null ? Number(reqItem.children) : children != null ? Number(children) : 0;
        const guests =
          totalAdultsResolved != null
            ? Math.max(1, totalAdultsResolved + Math.max(0, totalChildrenResolved))
            : Math.max(1, Number(reqItem.participantCount || participantCount || 1));
        const extraGuests = Math.max(0, guests - baseOcc * resolvedRoomsCount);
        totalExtraGuests = extraGuests;
        const nightCountResolved = nightsList.length > 0 ? nightsList.length : qty;

        const breakdownRows = [];
        let nightsRoomTotal = 0;
        let nightsSubtotal = 0;
        for (let ni = 0; ni < nightCountResolved; ni += 1) {
          const nightDate = nightsList[ni] || null;
          let nightRate = unitPriceMinor;
          let rateType = 'base';
          if (nightDate) {
            const dow = new Date(`${nightDate}T12:00:00Z`).getUTCDay();
            if ((dow === 5 || dow === 6) && Number(ext.weekend_price_minor) > 0) {
              nightRate = Number(ext.weekend_price_minor) + variantDeltaMinor;
              rateType = 'weekend';
            }
            if (pricingRules.length) {
              for (const rule of pricingRules) {
                if (rule.branch_id && Number(rule.branch_id) !== Number(branchId)) continue;
                if (rule.service_id && Number(rule.service_id) !== Number(service.id)) continue;
                let ruleApplies = false;
                if (rule.rule_type === 'day_of_week' && Array.isArray(rule.condition_json?.days)) {
                  ruleApplies = rule.condition_json.days.includes(dow);
                } else if (rule.rule_type === 'date_range' && rule.condition_json?.start && rule.condition_json?.end) {
                  ruleApplies = nightDate >= rule.condition_json.start && nightDate <= rule.condition_json.end;
                }
                if (ruleApplies) {
                  if (rule.adjustment_type === 'percentage') {
                    nightRate += calculateBpsAmount(nightRate, Number(rule.adjustment_value) * 100);
                  } else {
                    nightRate += Number(rule.adjustment_value);
                  }
                  rateType = 'rule_adjusted';
                }
              }
            }
          }
          nightRate = Math.max(0, nightRate);
          const roomsNightMinor = nightRate * resolvedRoomsCount;
          const guestSupplement = extraGuests * extraGuestFeePerNight;
          extraGuestFeeTotalMinor += guestSupplement;
          nightsRoomTotal += roomsNightMinor;
          nightsSubtotal += roomsNightMinor + guestSupplement;
          breakdownRows.push({
            date: nightDate,
            baseRateMinor: nightRate,
            roomsCount: resolvedRoomsCount,
            roomsNightMinor,
            rateType,
            extraGuests,
            extraGuestFeeMinor: guestSupplement,
            nightTotalMinor: roomsNightMinor + guestSupplement,
          });
        }
        nightlyBreakdown = breakdownRows;
        roomSubtotalMinor = nightsRoomTotal;
        averageNightlyRateMinor =
          nightCountResolved > 0 && resolvedRoomsCount > 0
            ? Math.round(nightsRoomTotal / (nightCountResolved * resolvedRoomsCount))
            : unitPriceMinor;
        lineTotalMinor = nightsSubtotal + addonsTotalMinor;
      }

      if (reqItem.customerPackageId && features['package-booking']) {
        packageCoveredMinor += unitPriceMinor;
        lineTotalMinor = Math.max(0, lineTotalMinor - unitPriceMinor);
      }

      subtotalMinor += lineTotalMinor;
      lineItems.push({
        serviceId: service.id,
        serviceName: service.name,
        variantKey: requestedVariantKey,
        variantLabel: resolvedVariantLabel,
        variantDeltaMinor,
        unitPriceMinor,
        averageNightlyRateMinor,
        pricingAvailable,
        quantity: qty,
        nightsCount: service.booking_mode === 'overnight' ? (nightlyBreakdown?.length || qty) : null,
        roomsCount: service.booking_mode === 'overnight' ? resolvedRoomsCount : null,
        roomSubtotalMinor: service.booking_mode === 'overnight' ? roomSubtotalMinor : null,
        extraGuests: service.booking_mode === 'overnight' ? totalExtraGuests : 0,
        addons: matchedAddons.map((a) => ({
          id: a.id,
          name: a.name,
          priceMinor: Number(a.price_minor),
          extraDurationMinutes: Number(a.extra_duration_minutes || 0),
        })),
        addonsTotalMinor,
        extraDurationMinutes,
        extraGuestFeeTotalMinor,
        nightlyBreakdown,
        lineTotalMinor,
        packageCovered: Boolean(reqItem.customerPackageId),
      });
    }

    // Coupon evaluation
    let discountMinor = 0;
    let appliedCoupon = null;
    if (couponCode && features['booking-discounts']) {
      const coupon = await repos.discounts.findCouponByCode(tenantId, couponCode, conn);
      const now = Date.now();
      if (!coupon || !coupon.is_active) {
        throw new BookingError(400, ERROR_CODES.INVALID_COUPON, 'Coupon code is invalid or inactive.');
      }
      if (coupon.valid_from && now < new Date(coupon.valid_from).getTime()) {
        throw new BookingError(400, ERROR_CODES.INVALID_COUPON, 'Coupon is not yet active.');
      }
      if (coupon.valid_to && now > new Date(coupon.valid_to).getTime()) {
        throw new BookingError(400, ERROR_CODES.INVALID_COUPON, 'Coupon has expired.');
      }
      if (coupon.max_redemptions && Number(coupon.redeemed_count) >= Number(coupon.max_redemptions)) {
        throw new BookingError(400, ERROR_CODES.INVALID_COUPON, 'Coupon redemption limit reached.');
      }
      if (subtotalMinor < Number(coupon.min_subtotal_minor || 0)) {
        throw new BookingError(400, ERROR_CODES.INVALID_COUPON, 'Subtotal does not meet coupon minimum.');
      }

      if (coupon.discount_type === 'percentage') {
        discountMinor = calculateBpsAmount(subtotalMinor, Number(coupon.discount_value) * 100);
      } else {
        discountMinor = Number(coupon.discount_value || 0);
      }
      if (coupon.max_discount_minor) {
        discountMinor = Math.min(discountMinor, Number(coupon.max_discount_minor));
      }
      discountMinor = Math.min(subtotalMinor, Math.max(0, discountMinor));
      appliedCoupon = coupon;
    }

    const firstServiceId = items[0]?.serviceId || null;
    const policy = (await repos.core.resolvePolicy(tenantId, { branchId, serviceId: firstServiceId }, conn)) || {
      tax_bps: 0,
      deposit_bps: 0,
    };

    const dbSettings = (await getEffectiveSettingsMap(repos, tenantId, branchId, conn)) || {};
    const taxRulesSetting = Array.isArray(dbSettings.taxRules?.value)
      ? dbSettings.taxRules.value
      : Array.isArray(dbSettings.taxRules)
      ? dbSettings.taxRules
      : [];
    const feeRulesSetting = Array.isArray(dbSettings.feeRules?.value)
      ? dbSettings.feeRules.value
      : Array.isArray(dbSettings.feeRules)
      ? dbSettings.feeRules
      : [];

    const taxableBaseMinor = Math.max(0, subtotalMinor - discountMinor);

    // Configurable fees (disabled by default unless admin adds active rules)
    const feeBreakdown = [];
    let feeMinor = 0;
    let taxableFeeMinor = 0;
    for (const rule of feeRulesSetting) {
      if (!rule || rule.isActive === false || rule.enabled === false) continue;
      if (rule.branchId && Number(rule.branchId) !== Number(branchId)) continue;
      const calcType = rule.calculationType || rule.calcType || 'fixed';
      const amount =
        calcType === 'percentage'
          ? calculateBpsAmount(
              taxableBaseMinor,
              rule.rateBps != null ? Math.round(Number(rule.rateBps)) : Math.round(Number(rule.value || 0) * 100)
            )
          : Math.max(0, Math.round(Number(rule.amountMinor ?? rule.valueMinor ?? Number(rule.value || 0) * 100)));
      if (amount <= 0) continue;
      feeMinor += amount;
      if (rule.isTaxable) taxableFeeMinor += amount;
      feeBreakdown.push({
        id: rule.id || rule.name,
        name: rule.name || 'Fee',
        feeType: rule.feeType || 'booking_fee',
        calculationType: calcType,
        isTaxable: Boolean(rule.isTaxable),
        amountMinor: amount,
      });
    }

    const totalTaxableMinor = taxableBaseMinor + taxableFeeMinor;

    // Configurable multi-tax engine (falls back cleanly to policy.tax_bps if no taxRules exist)
    const activeTaxRules = taxRulesSetting.filter(
      (r) =>
        r &&
        r.isActive !== false &&
        r.enabled !== false &&
        (!r.branchId || Number(r.branchId) === Number(branchId))
    );
    const taxBreakdown = [];
    let taxExclusiveMinor = 0;
    let taxInclusiveMinor = 0;

    if (activeTaxRules.length > 0) {
      for (const rule of activeTaxRules) {
        const rateBps =
          rule.rateBps != null
            ? Math.round(Number(rule.rateBps))
            : Math.round(Number(rule.ratePct || 0) * 100);
        if (rateBps <= 0) continue;
        const isInclusive = Boolean(rule.isInclusive) || rule.mode === 'inclusive';
        if (isInclusive) {
          // Extract included tax from gross amount safely using integer math
          const included = Math.round((totalTaxableMinor * rateBps) / (10000 + rateBps));
          taxInclusiveMinor += included;
          taxBreakdown.push({
            id: rule.id || rule.name,
            name: rule.name || 'Tax',
            rateBps,
            mode: 'inclusive',
            isInclusive: true,
            amountMinor: included,
          });
        } else {
          const added = calculateBpsAmount(totalTaxableMinor, rateBps);
          taxExclusiveMinor += added;
          taxBreakdown.push({
            id: rule.id || rule.name,
            name: rule.name || 'Tax',
            rateBps,
            mode: 'exclusive',
            isInclusive: false,
            amountMinor: added,
          });
        }
      }
    } else if (Number(policy.tax_bps || 0) > 0) {
      const legacyTax = calculateBpsAmount(totalTaxableMinor, Number(policy.tax_bps || 0));
      taxExclusiveMinor += legacyTax;
      taxBreakdown.push({
        id: 'policy_tax',
        name: 'Tax',
        rateBps: Number(policy.tax_bps || 0),
        isInclusive: false,
        amountMinor: legacyTax,
      });
    }

    const taxMinor = taxExclusiveMinor + taxInclusiveMinor;
    const totalMinor = Math.max(0, taxableBaseMinor + feeMinor + taxExclusiveMinor);

    // Resolve advance payment & deposit policy with clear precedence:
    // 1. Service-level override (deposit_override_bps)
    // 2. Active scoped policy (service -> branch -> default)
    // 3. Business-level paymentPolicy setting
    // 4. Default: NO advance payment required ('none')
    const bizPaymentPolicy =
      dbSettings.paymentPolicy?.value && typeof dbSettings.paymentPolicy.value === 'object'
        ? dbSettings.paymentPolicy.value
        : dbSettings.paymentPolicy && typeof dbSettings.paymentPolicy === 'object'
        ? dbSettings.paymentPolicy
        : {};

    const policyMode = policy.advance_payment_mode || policy.deposit_mode || null;
    const bizMode = bizPaymentPolicy.advancePaymentMode || 'none';
    const calculationBase =
      policy.deposit_calculation_base || bizPaymentPolicy.calculationBase || 'after_tax_discount';
    const depositMinMinor =
      policy.deposit_min_minor != null
        ? Number(policy.deposit_min_minor)
        : bizPaymentPolicy.depositMinMinor != null
        ? Number(bizPaymentPolicy.depositMinMinor)
        : null;
    const depositMaxMinor =
      policy.deposit_max_minor != null
        ? Number(policy.deposit_max_minor)
        : bizPaymentPolicy.depositMaxMinor != null
        ? Number(bizPaymentPolicy.depositMaxMinor)
        : null;
    const allowPayAtLocation =
      policy.allow_pay_at_location !== undefined && policy.allow_pay_at_location !== null
        ? Boolean(policy.allow_pay_at_location)
        : bizPaymentPolicy.allowPayAtLocation !== false;
    const allowCashForDeposit =
      policy.allow_cash_for_deposit !== undefined && policy.allow_cash_for_deposit !== null
        ? Boolean(policy.allow_cash_for_deposit)
        : Boolean(bizPaymentPolicy.allowCashForDeposit);
    const depositRefundable =
      policy.deposit_refundable !== undefined && policy.deposit_refundable !== null
        ? Boolean(policy.deposit_refundable)
        : bizPaymentPolicy.depositRefundable !== false;
    const acceptedPaymentMethods =
      Array.isArray(bizPaymentPolicy.acceptedPaymentMethods) && bizPaymentPolicy.acceptedPaymentMethods.length > 0
        ? bizPaymentPolicy.acceptedPaymentMethods.filter((m) => m !== 'pay_later')
        : allowPayAtLocation
        ? ['card_online', 'pay_at_location']
        : ['card_online'];

    const depositBaseMinor =
      calculationBase === 'before_tax_discount'
        ? Math.max(0, subtotalMinor)
        : calculationBase === 'after_discount'
        ? Math.max(0, taxableBaseMinor)
        : Math.max(0, totalMinor);

    const itemServices = await Promise.all(
      lineItems.map((li) => repos.catalog.getServiceById(tenantId, li.serviceId, conn))
    );

    let anyServiceOverride = false;
    const resolveEffectiveDeposit = () => {
      const hasOverride = itemServices.some(
        (svc) => svc && svc.deposit_override_bps !== null && svc.deposit_override_bps !== undefined
      );
      if (hasOverride) {
        anyServiceOverride = true;
        let sum = 0;
        for (let i = 0; i < lineItems.length; i += 1) {
          const svc = itemServices[i];
          const li = lineItems[i];
          const ratio = subtotalMinor > 0 ? Number(li.lineTotalMinor || 0) / subtotalMinor : 0;
          const itemBase = Math.round(depositBaseMinor * ratio);
          const itemBps =
            svc && svc.deposit_override_bps !== null && svc.deposit_override_bps !== undefined
              ? Number(svc.deposit_override_bps)
              : Number(policy.deposit_bps || bizPaymentPolicy.depositPercentageBps || 0);
          sum += itemBps > 0 ? calculateBpsAmount(itemBase, itemBps) : 0;
        }
        return { mode: sum > 0 ? 'percentage' : 'none', amount: Math.min(totalMinor, Math.max(0, sum)) };
      }

      const effectiveMode =
        policyMode || (Number(policy.deposit_bps || 0) > 0 ? 'percentage' : bizMode);

      if (effectiveMode === 'none') return { mode: 'none', amount: 0 };
      if (effectiveMode === 'full') return { mode: 'full', amount: totalMinor };
      if (effectiveMode === 'fixed') {
        const fixed = Math.max(0, Number(policy.deposit_fixed_minor ?? bizPaymentPolicy.depositFixedMinor ?? 0));
        return { mode: fixed > 0 ? 'fixed' : 'none', amount: fixed };
      }
      const bps = Number(
        policy.deposit_bps != null && Number(policy.deposit_bps) > 0
          ? policy.deposit_bps
          : bizPaymentPolicy.depositPercentageBps || 0
      );
      if (bps <= 0) return { mode: 'none', amount: 0 };
      return { mode: 'percentage', amount: calculateBpsAmount(depositBaseMinor, bps) };
    };

    const depCalc = resolveEffectiveDeposit();
    let allocatedDepositMinor = depCalc.amount;

    if (allocatedDepositMinor > 0 && depCalc.mode !== 'full') {
      if (depositMinMinor !== null && depositMinMinor > 0) {
        allocatedDepositMinor = Math.max(allocatedDepositMinor, depositMinMinor);
      }
      if (depositMaxMinor !== null && depositMaxMinor > 0) {
        allocatedDepositMinor = Math.min(allocatedDepositMinor, depositMaxMinor);
      }
    }

    // Deposit is ALWAYS part of totalMinor — NEVER an extra surcharge!
    const depositDueMinor = Math.min(totalMinor, Math.max(0, Math.round(allocatedDepositMinor)));
    const remainingBalanceMinor = Math.max(0, totalMinor - depositDueMinor);
    const depositRequired = depositDueMinor > 0;

    const paymentPolicySnapshot = {
      advancePaymentMode: depositRequired ? depCalc.mode : 'none',
      required: depositRequired,
      source: anyServiceOverride
        ? 'service_override'
        : policyMode || Number(policy.deposit_bps || 0) > 0
        ? 'policy'
        : bizMode !== 'none'
        ? 'business_default'
        : 'none',
      percentageBps: Number(policy.deposit_bps || bizPaymentPolicy.depositPercentageBps || 0),
      fixedMinor: Number(policy.deposit_fixed_minor ?? bizPaymentPolicy.depositFixedMinor ?? 0),
      calculationBase,
      depositDueMinor,
      remainingBalanceMinor,
      acceptedPaymentMethods,
      allowPayAtLocation,
      allowCashForDeposit,
      depositRefundable,
      cancellationDeadlineHours: Number(policy.cancellation_deadline_hours ?? 24),
      lateCancellationFeeBps: Number(policy.late_cancellation_fee_bps ?? 0),
      noShowFeeBps: Number(policy.no_show_fee_bps ?? bizPaymentPolicy.noShowFeeBps ?? 0),
      rescheduleFeeMinor: Number(policy.reschedule_fee_minor ?? bizPaymentPolicy.rescheduleFeeMinor ?? 0),
      refundDeadlineHours: Number(policy.refund_deadline_hours ?? bizPaymentPolicy.refundDeadlineHours ?? 24),
      snapshotAt: new Date().toISOString(),
    };

    return {
      currency,
      lineItems,
      subtotalMinor,
      packageCoveredMinor,
      discountMinor,
      taxableMinor: totalTaxableMinor,
      taxMinor,
      taxExclusiveMinor,
      taxInclusiveMinor,
      taxBreakdown,
      feeMinor,
      feeBreakdown,
      totalMinor,
      depositDueMinor,
      remainingBalanceMinor,
      depositRequired,
      paymentPolicy: paymentPolicySnapshot,
      coupon: appliedCoupon ? { id: appliedCoupon.id, code: appliedCoupon.code } : null,
      policySnapshot: { ...policy, paymentPolicy: paymentPolicySnapshot },
    };
  }

  return { calculateQuote };
}
