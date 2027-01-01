/**
 * Centralized Shared Booking Duplicate Detection & Reassignment Logic.
 *
 * Ensures that adding the same service through different discovery entry paths
 * (Service-first, Provider-first, Availability-first, cart merge, draft restore)
 * resolves as a reassignment / update conflict rather than creating accidental
 * duplicate line items.
 *
 * Duplicates are ONLY permitted when the caller explicitly passes
 * `allowDuplicate: true` (e.g. separate people, group bookings, explicit extra
 * visits, or repeat-session workflows).
 */

function normalizeId(val) {
  if (val === null || val === undefined || val === '') return '';
  return String(val);
}

function normalizeAddonIds(addonIds) {
  if (!Array.isArray(addonIds) || addonIds.length === 0) return '';
  return [...new Set(addonIds.map((id) => Number(id)).filter((n) => !Number.isNaN(n) && n > 0))]
    .sort((a, b) => a - b)
    .join(',');
}

/**
 * Builds the strict canonical duplicate-detection key for a shared booking item.
 * Excludes `origin` and `staffId` intentionally so reaching the same service
 * through another entry path or with another provider triggers reassignment
 * instead of creating an accidental duplicate.
 */
export function buildBookingIdentityKey(item) {
  const serviceId = normalizeId(item?.service?.id ?? item?.serviceId ?? item?.service_id);
  const branchId = normalizeId(item?.branchId ?? item?.branch_id);
  const variantKey = String(item?.variantKey ?? item?.variant_key ?? '').trim().toLowerCase();
  const addonsKey = normalizeAddonIds(item?.addonIds ?? item?.addon_ids_json);
  const dateScope = item?.explicitSeparateDate
    ? String(item?.date || '').trim()
    : String(item?.bookingDateScope || '').trim();
  return [serviceId, branchId, variantKey, addonsKey, dateScope].join('|');
}

/**
 * Builds the base service+branch identity key (ignoring provider, origin, and
 * optional add-ons that a Provider-first modal may not expose).
 */
export function buildBaseServiceKey(item) {
  const serviceId = normalizeId(item?.service?.id ?? item?.serviceId ?? item?.service_id);
  const branchId = normalizeId(item?.branchId ?? item?.branch_id);
  return `${serviceId}|${branchId}`;
}

/**
 * Finds an existing booking item that conflicts with a candidate addition.
 * Returns null if `allowDuplicate` is explicitly true or no match exists.
 */
export function findDuplicateBookingItem(existingItems = [], candidate, { allowDuplicate = false } = {}) {
  if (allowDuplicate || !candidate || !Array.isArray(existingItems) || existingItems.length === 0) {
    return null;
  }

  const candServiceId = normalizeId(candidate?.service?.id ?? candidate?.serviceId ?? candidate?.service_id);
  if (!candServiceId) return null;

  // Group and overnight modes can still match by exact canonical key
  const exactKey = buildBookingIdentityKey(candidate);
  const exactMatch = existingItems.find((it) => buildBookingIdentityKey(it) === exactKey);
  if (exactMatch) return exactMatch;

  // If the candidate has an explicit separate date scope, do not collapse across dates
  if (candidate.explicitSeparateDate || candidate.bookingDateScope) {
    return null;
  }

  // Fallback for mixed discovery entry paths: e.g. Service-first added Men's Haircut
  // with an add-on or variant, then Provider-first selects Men's Haircut (no add-on picker).
  // Match same service ID + same branch so the user is prompted to reassign instead of duplicating.
  const baseKey = buildBaseServiceKey(candidate);
  const baseMatch = existingItems.find((it) => {
    if (it.explicitSeparateDate || it.bookingDateScope) return false;
    return buildBaseServiceKey(it) === baseKey;
  });

  return baseMatch || null;
}

/**
 * Formats a human-readable provider label for prompts and UI summaries.
 */
export function describeProviderLabel(item, staffSingular = 'Provider') {
  if (item?.staffPreferenceMode === 'manual' && item?.staffName) {
    return item.staffName;
  }
  if (item?.staffId && item?.staffName && !item?.autoAssigned) {
    return item.staffName;
  }
  return `Any Available ${staffSingular}`;
}

/**
 * Builds clear, customer-friendly reassignment prompt copy (avoiding technical
 * jargon like "Duplicate service detected").
 */
export function buildReassignmentPromptCopy({
  existingItem,
  incomingItem,
  staffSingular = 'Provider',
  canStaff = true,
}) {
  const serviceName = existingItem?.service?.name || incomingItem?.service?.name || 'This service';
  const existingLabel = describeProviderLabel(existingItem, staffSingular);
  const incomingIsManual = incomingItem?.staffPreferenceMode === 'manual' && Boolean(incomingItem?.staffName);
  const incomingLabel = describeProviderLabel(incomingItem, staffSingular);
  const sameProvider =
    Number(existingItem?.staffId || 0) === Number(incomingItem?.staffId || 0) &&
    (existingItem?.staffPreferenceMode || 'any') === (incomingItem?.staffPreferenceMode || 'any');

  if (!canStaff) {
    return {
      title: `${serviceName} is already in your booking`,
      message: `${serviceName} is already in your booking. Would you like to update its selection instead of adding another?`,
      confirmLabel: 'Update selection',
      keepLabel: 'Keep current selection',
      sameProvider: true,
    };
  }

  if (sameProvider) {
    return {
      title: `${serviceName} is already in your booking`,
      message: `${serviceName} is already in your booking${canStaff && existingLabel ? ` with ${existingLabel}` : ''}.`,
      confirmLabel: 'Edit selection',
      keepLabel: 'Close',
      sameProvider: true,
    };
  }

  if (incomingIsManual) {
    return {
      title: `Switch ${staffSingular.toLowerCase()} for ${serviceName}?`,
      message: `${serviceName} is already in your booking with ${existingLabel}. Would you like to switch to ${incomingLabel}?`,
      confirmLabel: `Switch to ${incomingLabel}`,
      keepLabel: `Keep ${existingLabel}`,
      sameProvider: false,
    };
  }

  return {
    title: `Change ${staffSingular.toLowerCase()} for ${serviceName}?`,
    message: `${serviceName} is already assigned to ${existingLabel}. Do you want to switch to Any Available ${staffSingular}?`,
    confirmLabel: 'Switch to Any Available',
    keepLabel: `Keep ${existingLabel}`,
    sameProvider: false,
  };
}

/**
 * Updates an EXISTING shared booking item in place when reassigning provider or
 * updating configuration. Preserves `uid`, notes, add-ons, variants, resource
 * preferences, and booking identity.
 */
export function applyReassignmentToItem(existingItem, incomingPatch = {}) {
  const nextStaffPreferenceMode = incomingPatch.staffPreferenceMode || (incomingPatch.staffId ? 'manual' : 'any');
  const nextStaffId = nextStaffPreferenceMode === 'manual' && incomingPatch.staffId ? Number(incomingPatch.staffId) : null;
  const providerChanged =
    Number(existingItem.staffId || 0) !== Number(nextStaffId || 0) ||
    (existingItem.staffPreferenceMode || 'any') !== nextStaffPreferenceMode;

  const mergedAddonIds =
    Array.isArray(incomingPatch.addonIds) && incomingPatch.preserveAddons !== true
      ? [...new Set([...(existingItem.addonIds || []), ...incomingPatch.addonIds])]
      : (existingItem.addonIds || []);

  const addonExtraMin = mergedAddonIds.reduce((sum, id) => {
    const a = (existingItem.service?.addons || []).find((x) => Number(x.id) === Number(id));
    return sum + Number(a?.extra_duration_minutes || 0);
  }, 0);
  const addonTotalMinor = mergedAddonIds.reduce((sum, id) => {
    const a = (existingItem.service?.addons || []).find((x) => Number(x.id) === Number(id));
    return sum + Number(a?.price_minor || 0);
  }, 0);

  const nextBasePriceMinor =
    incomingPatch.basePriceMinor != null
      ? Number(incomingPatch.basePriceMinor)
      : Number(existingItem.basePriceMinor ?? existingItem.service?.effective_price_minor ?? existingItem.service?.price_minor ?? 0);
  const nextBaseDurationMinutes =
    incomingPatch.baseDurationMinutes != null
      ? Number(incomingPatch.baseDurationMinutes)
      : Number(existingItem.baseDurationMinutes ?? existingItem.service?.duration_minutes ?? 30);

  const mergedResourceIds =
    Array.isArray(incomingPatch.resourceIds) && incomingPatch.resourceIds.length > 0
      ? incomingPatch.resourceIds.map(Number).filter(Boolean)
      : (existingItem.resourceIds || []);

  return {
    ...existingItem,
    staffId: nextStaffId,
    staffPreferenceMode: nextStaffPreferenceMode,
    staffName: nextStaffPreferenceMode === 'manual' ? incomingPatch.staffName || null : null,
    staffTitle: nextStaffPreferenceMode === 'manual' ? incomingPatch.staffTitle || '' : '',
    autoAssigned: providerChanged ? false : existingItem.autoAssigned,
    previousOrigin: existingItem.origin,
    origin: incomingPatch.origin || existingItem.origin,
    previousStaffName: providerChanged ? (existingItem.staffName || 'Any Available') : existingItem.previousStaffName,
    addonIds: mergedAddonIds,
    resourceIds: mergedResourceIds,
    variantKey: incomingPatch.variantKey !== undefined ? (incomingPatch.variantKey || existingItem.variantKey) : existingItem.variantKey,
    basePriceMinor: nextBasePriceMinor,
    baseDurationMinutes: nextBaseDurationMinutes,
    priceMinor: nextBasePriceMinor + addonTotalMinor,
    durationMinutes: nextBaseDurationMinutes + addonExtraMin,
    availabilityStatus:
      providerChanged && existingItem.startAt
        ? 'revalidation_required'
        : existingItem.startAt
        ? existingItem.availabilityStatus
        : 'needs_time',
    unavailableReason: providerChanged && existingItem.startAt ? null : existingItem.unavailableReason,
    _providerChanged: providerChanged,
  };
}

/**
 * Deduplicates an array of booking items (e.g. when restoring drafts from
 * localStorage or cart sync after login) so accidental duplicate entries are
 * collapsed cleanly to one unique line per service configuration.
 */
export function dedupeBookingItemsList(items = []) {
  if (!Array.isArray(items) || items.length <= 1) return Array.isArray(items) ? items : [];
  const result = [];
  for (const item of items) {
    const existing = findDuplicateBookingItem(result, item, { allowDuplicate: Boolean(item.allowDuplicate) });
    if (!existing) {
      result.push(item);
    } else if (!existing.staffId && item.staffId) {
      // Prefer the more specific manual provider assignment when collapsing stale drafts
      const idx = result.findIndex((r) => r.uid === existing.uid);
      if (idx >= 0) {
        const merged = applyReassignmentToItem(existing, item);
        delete merged._providerChanged;
        result[idx] = merged;
      }
    }
  }
  return result;
}
