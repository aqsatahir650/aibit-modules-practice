import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import { intervalsOverlap } from '../utils/timezone.js';
import { evaluateStaffServiceEligibility } from './eligibilityService.js';

/**
 * Persistent Booking Cart Service.
 * Supports guest & authenticated carts, merging after sign-in, live price/availability
 * revalidation, and inter-cart conflict detection without permanently locking capacity.
 */
export function createCartService({ repos, pricingService, availabilityService }) {
  async function getOrCreateCart(tenantId, { cartToken, customerId = null, branchId = null, schedulingMode = 'together' }) {
    if (!cartToken || typeof cartToken !== 'string' || cartToken.length < 4) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'A valid cartToken is required.');
    }
    return repos.carts.upsertCart(tenantId, {
      cart_token: cartToken.slice(0, 128),
      external_customer_id: customerId || null,
      branch_id: branchId ? Number(branchId) : null,
      scheduling_mode: schedulingMode || 'together',
    });
  }

  function normalizeAddonKey(addonIds) {
    if (!Array.isArray(addonIds) || addonIds.length === 0) return '';
    return [...new Set(addonIds.map(Number).filter((n) => !Number.isNaN(n) && n > 0))]
      .sort((a, b) => a - b)
      .join(',');
  }

  function buildCartItemIdentityKey(entry) {
    const serviceId = String(entry.service_id ?? entry.serviceId ?? '');
    const variantKey = String(entry.variant_key ?? entry.variantKey ?? '').trim().toLowerCase();
    const addonsKey = normalizeAddonKey(entry.addon_ids_json ?? entry.addonIds);
    return `${serviceId}|${variantKey}|${addonsKey}`;
  }

  function findMatchingCartItem(existingItems = [], candidate) {
    const exactKey = buildCartItemIdentityKey(candidate);
    const exact = existingItems.find((it) => buildCartItemIdentityKey(it) === exactKey);
    if (exact) return exact;
    const svcId = Number(candidate.service_id ?? candidate.serviceId);
    return existingItems.find((it) => Number(it.service_id) === svcId) || null;
  }

  async function addItem(tenantId, { cartToken, customerId = null, branchId = null, item }) {
    if (!item?.serviceId) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'item.serviceId is required.');
    }
    const service = await repos.catalog.getServiceById(tenantId, item.serviceId);
    if (!service || service.status !== 'active') {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Service not found or inactive.');
    }
    const cart = await getOrCreateCart(tenantId, { cartToken, customerId, branchId: branchId || item.branchId });
    const allowDuplicate = Boolean(item.allowDuplicate || item.explicitInstance);
    const existing = !allowDuplicate ? findMatchingCartItem(cart.items || [], item) : null;

    if (existing) {
      if (item.onConflict === 'keep') {
        return { cart, addedItemId: existing.id, existingItemId: existing.id, deduplicated: true, skipped: true };
      }
      const nextStaffId = item.staffId !== undefined ? (item.staffId ? Number(item.staffId) : null) : existing.staff_id;
      const staffChanged = Number(existing.staff_id || 0) !== Number(nextStaffId || 0);
      const mergedAddons = Array.isArray(item.addonIds) && item.addonIds.length > 0
        ? [...new Set([...(existing.addon_ids_json || []).map(Number), ...item.addonIds.map(Number)])]
        : (existing.addon_ids_json || []);
      const patch = {
        staff_id: nextStaffId,
        variant_key: item.variantKey !== undefined ? (item.variantKey || existing.variant_key) : existing.variant_key,
        resource_ids_json: Array.isArray(item.resourceIds) && item.resourceIds.length > 0
          ? item.resourceIds.map(Number).filter(Boolean)
          : (existing.resource_ids_json || []),
        addon_ids_json: mergedAddons,
        start_at: item.startAt !== undefined ? (item.startAt || null) : (staffChanged ? null : existing.start_at),
        quantity: item.quantity ? Math.max(1, Number(item.quantity)) : (existing.quantity || 1),
        notes: item.notes !== undefined ? (item.notes ? String(item.notes).slice(0, 500) : existing.notes) : existing.notes,
        unit_price_snapshot_minor: Number(service.price_minor || existing.unit_price_snapshot_minor || 0),
      };
      await repos.carts.updateItem(cart.id, existing.id, patch);
      const updated = await repos.carts.getCart(tenantId, cartToken);
      return { cart: updated, addedItemId: existing.id, updatedItemId: existing.id, deduplicated: true, staffChanged };
    }

    const unitPriceSnapshot = Number(service.price_minor || 0);
    const itemId = await repos.carts.addItem(cart.id, {
      service_id: service.id,
      variant_key: item.variantKey || null,
      staff_id: item.staffId ? Number(item.staffId) : null,
      resource_ids_json: Array.isArray(item.resourceIds) ? item.resourceIds.map(Number).filter(Boolean) : [],
      addon_ids_json: Array.isArray(item.addonIds) ? item.addonIds.map(Number).filter(Boolean) : [],
      start_at: item.startAt || null,
      quantity: Math.max(1, Number(item.quantity || 1)),
      unit_price_snapshot_minor: unitPriceSnapshot,
      notes: item.notes ? String(item.notes).slice(0, 500) : null,
      sort_order: (cart.items || []).length,
    });
    const updated = await repos.carts.getCart(tenantId, cartToken);
    return { cart: updated, addedItemId: itemId, deduplicated: false };
  }

  async function updateItem(
    tenantId,
    { cartToken, itemId, patch = {}, branchId = null, excludeHoldToken = null, strictValidate = true }
  ) {
    const cart = await repos.carts.getCart(tenantId, cartToken);
    if (!cart) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Cart not found.');
    const existing = (cart.items || []).find((it) => Number(it.id) === Number(itemId));
    if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Cart item not found.');

    const resolvedBranchId = Number(branchId || cart.branch_id || 0) || null;
    const nextServiceId = patch.serviceId !== undefined ? Number(patch.serviceId) : Number(existing.service_id);
    const service = await repos.catalog.getServiceById(tenantId, nextServiceId);
    if (!service || service.status !== 'active') {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Selected service is not available.');
    }

    const nextVariantKey = patch.variantKey !== undefined ? (patch.variantKey || null) : (existing.variant_key || null);
    const nextStaffId = patch.staffId !== undefined ? (patch.staffId ? Number(patch.staffId) : null) : (existing.staff_id ? Number(existing.staff_id) : null);
    const nextResourceIds = patch.resourceIds !== undefined
      ? (Array.isArray(patch.resourceIds) ? patch.resourceIds.map(Number).filter(Boolean) : [])
      : (Array.isArray(existing.resource_ids_json) ? existing.resource_ids_json.map(Number).filter(Boolean) : []);
    const nextAddonIds = patch.addonIds !== undefined
      ? (Array.isArray(patch.addonIds) ? patch.addonIds.map(Number).filter(Boolean) : [])
      : (Array.isArray(existing.addon_ids_json) ? existing.addon_ids_json.map(Number).filter(Boolean) : []);
    const nextStartAt = patch.startAt !== undefined ? (patch.startAt || null) : (existing.start_at || null);
    const nextQuantity = patch.quantity !== undefined ? Math.max(1, Number(patch.quantity || 1)) : Math.max(1, Number(existing.quantity || 1));
    const nextNotes = patch.notes !== undefined ? (patch.notes ? String(patch.notes).slice(0, 500) : null) : (existing.notes || null);

    // Validate staff eligibility using centralized rules (supports category specializations, exclusions, auto-inherit)
    if (nextStaffId && repos.staff?.getStaffById) {
      const staffMember = await repos.staff.getStaffById(tenantId, nextStaffId);
      if (!staffMember || staffMember.is_active === false || staffMember.is_active === 0) {
        throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Selected professional is not currently available.');
      }
      if (service.requires_staff !== false) {
        const elig = evaluateStaffServiceEligibility(staffMember, service, { branchId: resolvedBranchId });
        if (!elig.eligible) {
          throw new BookingError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            `${staffMember.display_name || 'Selected professional'} is not eligible for ${service.name}.`
          );
        }
      }
    }

    // Validate resource eligibility/status if specific resources are assigned
    if (nextResourceIds.length > 0 && repos.resource?.listResources && resolvedBranchId) {
      const validResources = await repos.resource.listResources(tenantId, { branchId: resolvedBranchId, serviceId: service.id, activeOnly: true });
      const allowedSet = new Set((validResources || []).map((r) => Number(r.id)));
      if (allowedSet.size > 0) {
        for (const rid of nextResourceIds) {
          if (!allowedSet.has(Number(rid))) {
            throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, `Selected resource (#${rid}) is not eligible for ${service.name}.`);
          }
        }
      }
    }

    // Recalculate authoritative pricing quote for the proposed update
    let lineQuote = null;
    let quote = null;
    const simulatedItems = (cart.items || []).map((it) =>
      Number(it.id) === Number(itemId)
        ? {
            serviceId: nextServiceId,
            variantKey: nextVariantKey,
            staffId: nextStaffId,
            resourceIds: nextResourceIds,
            addonIds: nextAddonIds,
            quantity: nextQuantity,
            startAt: nextStartAt || undefined,
          }
        : {
            serviceId: it.service_id,
            variantKey: it.variant_key,
            staffId: it.staff_id,
            resourceIds: it.resource_ids_json || [],
            addonIds: it.addon_ids_json || [],
            quantity: it.quantity || 1,
            startAt: it.start_at || undefined,
          }
    );
    const editIdx = (cart.items || []).findIndex((it) => Number(it.id) === Number(itemId));
    if (resolvedBranchId && pricingService?.calculateQuote) {
      quote = await pricingService.calculateQuote(tenantId, {
        branchId: resolvedBranchId,
        items: simulatedItems,
        couponCode: cart.coupon_code ?? null,
      });
      lineQuote = quote?.lineItems?.[editIdx] || null;
    }

    const conflicts = [];
    if (nextStartAt && resolvedBranchId) {
      const occ = availabilityService.computeOccupancyWindow(service, nextStartAt, lineQuote?.extraDurationMinutes || 0);
      // Check inter-cart overlap against OTHER items in this cart
      for (const other of cart.items || []) {
        if (Number(other.id) === Number(itemId) || !other.start_at) continue;
        const otherSvc = await repos.catalog.getServiceById(tenantId, other.service_id);
        if (!otherSvc) continue;
        const otherOcc = availabilityService.computeOccupancyWindow(otherSvc, other.start_at, 0);
        const sharesStaff = nextStaffId && other.staff_id && Number(nextStaffId) === Number(other.staff_id);
        const sharesResource = nextResourceIds.some((rid) => (other.resource_ids_json || []).map(Number).includes(Number(rid)));
        const overlaps = intervalsOverlap(otherOcc.startAt, otherOcc.endAt, occ.startAt, occ.endAt);
        if (overlaps && (cart.scheduling_mode === 'together' || sharesStaff || sharesResource || (!nextStaffId && !other.staff_id))) {
          conflicts.push({
            cartItemId: Number(itemId),
            code: 'INTER_CART_CONFLICT',
            message: `Selected time overlaps with "${otherSvc.name}" already in your cart.`,
          });
        }
      }

      try {
        await availabilityService.validateExactWindow(tenantId, {
          branchId: resolvedBranchId,
          serviceId: nextServiceId,
          startAt: nextStartAt,
          staffId: nextStaffId,
          resourceIds: nextResourceIds,
          extraDurationMinutes: lineQuote?.extraDurationMinutes || 0,
          partySize: nextQuantity,
          excludeHoldToken: excludeHoldToken || null,
        });
      } catch (err) {
        conflicts.push({
          cartItemId: Number(itemId),
          code: err.code || 'CONFLICT_SLOT_UNAVAILABLE',
          message: err.message,
        });
      }

      if (conflicts.length > 0 && strictValidate !== false) {
        throw new BookingError(
          409,
          conflicts[0].code || ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE,
          conflicts[0].message,
          { conflicts }
        );
      }
    }

    const previousUnitPrice = Number(existing.unit_price_snapshot_minor || 0);
    const updatedUnitPrice = lineQuote?.unitPriceMinor != null ? Number(lineQuote.unitPriceMinor) : Number(service.price_minor || previousUnitPrice);

    const safePatch = {
      service_id: nextServiceId,
      variant_key: nextVariantKey,
      staff_id: nextStaffId,
      resource_ids_json: nextResourceIds,
      addon_ids_json: nextAddonIds,
      start_at: nextStartAt,
      quantity: nextQuantity,
      notes: nextNotes,
      unit_price_snapshot_minor: updatedUnitPrice,
    };
    await repos.carts.updateItem(cart.id, Number(itemId), safePatch);
    const updatedCart = await repos.carts.getCart(tenantId, cartToken);
    return {
      ...updatedCart,
      quote,
      conflicts,
      priceChanged: previousUnitPrice !== updatedUnitPrice,
    };
  }

  async function removeItem(tenantId, { cartToken, itemId }) {
    const cart = await repos.carts.getCart(tenantId, cartToken);
    if (!cart) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Cart not found.');
    await repos.carts.removeItem(cart.id, Number(itemId));
    return repos.carts.getCart(tenantId, cartToken);
  }

  async function clearCart(tenantId, { cartToken }) {
    const cart = await repos.carts.getCart(tenantId, cartToken);
    if (!cart) return { cleared: true };
    await repos.carts.clearCart(cart.id);
    return { cleared: true };
  }

  async function mergeCarts(tenantId, { guestCartToken, userCartToken, customerId }) {
    if (!guestCartToken || !userCartToken || guestCartToken === userCartToken) {
      return getOrCreateCart(tenantId, { cartToken: userCartToken || guestCartToken, customerId });
    }
    const guestCart = await repos.carts.getCart(tenantId, guestCartToken);
    const userCart = await getOrCreateCart(tenantId, {
      cartToken: userCartToken,
      customerId,
      branchId: guestCart?.branch_id || null,
      schedulingMode: guestCart?.scheduling_mode || 'together',
    });
    if (guestCart && Array.isArray(guestCart.items) && guestCart.items.length > 0) {
      const currentUserItems = [...(userCart.items || [])];
      let sortOffset = currentUserItems.length;
      for (const it of guestCart.items) {
        const existing = findMatchingCartItem(currentUserItems, it);
        if (existing) {
          // Prefer more specific guest selection (manual staff or scheduled slot) without duplicating
          const patch = {
            staff_id: it.staff_id ?? existing.staff_id,
            resource_ids_json: (it.resource_ids_json || []).length ? it.resource_ids_json : (existing.resource_ids_json || []),
            addon_ids_json: [...new Set([...(existing.addon_ids_json || []).map(Number), ...(it.addon_ids_json || []).map(Number)])],
            start_at: it.start_at || existing.start_at || null,
            notes: it.notes || existing.notes || null,
          };
          await repos.carts.updateItem(userCart.id, existing.id, patch);
          Object.assign(existing, patch);
        } else {
          const addedId = await repos.carts.addItem(userCart.id, {
            service_id: it.service_id,
            variant_key: it.variant_key,
            staff_id: it.staff_id,
            resource_ids_json: it.resource_ids_json || [],
            addon_ids_json: it.addon_ids_json || [],
            start_at: it.start_at,
            quantity: it.quantity || 1,
            unit_price_snapshot_minor: it.unit_price_snapshot_minor || 0,
            notes: it.notes || null,
            sort_order: sortOffset++,
          });
          currentUserItems.push({ ...it, id: addedId });
        }
      }
      await repos.carts.clearCart(guestCart.id);
    }
    return repos.carts.getCart(tenantId, userCartToken);
  }

  async function revalidateCart(tenantId, { cartToken, branchId = null, couponCode = null, excludeHoldToken = null }) {
    const cart = await repos.carts.getCart(tenantId, cartToken);
    if (!cart) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Cart not found.');
    const resolvedBranchId = Number(branchId || cart.branch_id);
    const items = cart.items || [];
    if (items.length === 0) {
      return { cart, valid: true, priceChanges: [], conflicts: [], quote: null };
    }

    const quote = resolvedBranchId
      ? await pricingService.calculateQuote(tenantId, {
          branchId: resolvedBranchId,
          items: items.map((it) => ({
            serviceId: it.service_id,
            variantKey: it.variant_key,
            staffId: it.staff_id,
            resourceIds: it.resource_ids_json || [],
            addonIds: it.addon_ids_json || [],
            quantity: it.quantity || 1,
            startAt: it.start_at || undefined,
          })),
          couponCode: couponCode ?? cart.coupon_code ?? null,
        })
      : null;

    const priceChanges = [];
    const conflicts = [];
    const scheduledWindows = [];

    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      const lineQuote = quote?.lineItems?.[i];
      if (lineQuote && Number(it.unit_price_snapshot_minor || 0) !== Number(lineQuote.unitPriceMinor || 0)) {
        priceChanges.push({
          cartItemId: it.id,
          serviceId: it.service_id,
          serviceName: lineQuote.serviceName,
          previousUnitPriceMinor: Number(it.unit_price_snapshot_minor || 0),
          currentUnitPriceMinor: Number(lineQuote.unitPriceMinor || 0),
        });
      }
      if (it.start_at && resolvedBranchId) {
        const svc = await repos.catalog.getServiceById(tenantId, it.service_id);
        if (!svc || svc.status !== 'active') {
          conflicts.push({ cartItemId: it.id, code: 'SERVICE_UNAVAILABLE', message: 'Service is no longer active.' });
          continue;
        }
        const occ = availabilityService.computeOccupancyWindow(svc, it.start_at, lineQuote?.extraDurationMinutes || 0);
        // Check inter-cart self-overlap
        for (const prev of scheduledWindows) {
          const sharesStaff = it.staff_id && prev.staffId && Number(it.staff_id) === Number(prev.staffId);
          const sharesResource = (it.resource_ids_json || []).some((rid) => prev.resourceIds.includes(Number(rid)));
          if (intervalsOverlap(prev.startAt, prev.endAt, occ.startAt, occ.endAt) && (cart.scheduling_mode === 'together' || sharesStaff || sharesResource || (!it.staff_id && !prev.staffId))) {
            conflicts.push({
              cartItemId: it.id,
              code: 'INTER_CART_CONFLICT',
              message: `Overlaps with another item in your cart (${prev.serviceName}).`,
            });
          }
        }
        scheduledWindows.push({
          cartItemId: it.id,
          serviceName: svc.name,
          staffId: it.staff_id ? Number(it.staff_id) : null,
          resourceIds: (it.resource_ids_json || []).map(Number).filter(Boolean),
          startAt: occ.startAt,
          endAt: occ.endAt,
        });

        try {
          await availabilityService.validateExactWindow(tenantId, {
            branchId: resolvedBranchId,
            serviceId: it.service_id,
            startAt: it.start_at,
            staffId: it.staff_id,
            resourceIds: it.resource_ids_json || [],
            extraDurationMinutes: lineQuote?.extraDurationMinutes || 0,
            partySize: it.quantity || 1,
            excludeHoldToken: excludeHoldToken || null,
          });
        } catch (err) {
          conflicts.push({ cartItemId: it.id, code: err.code || 'CONFLICT_SLOT_UNAVAILABLE', message: err.message });
        }
      }
    }

    return {
      cart,
      valid: conflicts.length === 0,
      priceChanges,
      conflicts,
      quote,
    };
  }

  return {
    getOrCreateCart,
    addItem,
    updateItem,
    removeItem,
    clearCart,
    mergeCarts,
    revalidateCart,
  };
}
