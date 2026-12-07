/**
 * Booking Rules Precedence (highest to lowest):
 * 1. Resource-specific rules_override
 * 2. Service-specific rules_override
 * 3. Business settings stored in MySQL
 * 4. Developer-supplied config
 * 5. Module defaults
 */
export function resolveEffectiveBookingRules({ config, service = null, resource = null }) {
  const base = { ...(config?.booking || {}) };

  const parseOverride = (obj) => {
    if (!obj) return {};
    if (typeof obj === 'string') {
      try {
        return JSON.parse(obj);
      } catch {
        return {};
      }
    }
    return typeof obj === 'object' ? obj : {};
  };

  const serviceOverride = parseOverride(service?.rules_override);
  const resourceOverride = parseOverride(resource?.rules_override);

  const serviceLayer = {
    ...serviceOverride,
    ...(service?.buffer_before_minutes !== null && service?.buffer_before_minutes !== undefined
      ? { bufferBeforeMinutes: Number(service.buffer_before_minutes) }
      : {}),
    ...(service?.buffer_after_minutes !== null && service?.buffer_after_minutes !== undefined
      ? { bufferAfterMinutes: Number(service.buffer_after_minutes) }
      : {}),
    ...(service?.booking_mode ? { mode: service.booking_mode } : {}),
  };

  const merged = {
    ...base,
    ...serviceLayer,
    ...resourceOverride,
  };

  if (config?.features?.bookingBuffer === false) {
    merged.bufferBeforeMinutes = 0;
    merged.bufferAfterMinutes = 0;
  }

  if (config?.features?.adminApproval === true) {
    merged.confirmationMode = 'manual';
  }

  return merged;
}

export function getInitialBookingStatus(rules) {
  return rules.confirmationMode === 'manual' ? 'pending' : 'confirmed';
}

export function canCancelAt({ startAtUtc, rules, now = new Date(), isAdmin = false }) {
  if (isAdmin) return { allowed: true };
  const deadlineHours = Number(rules.cancellationDeadlineHours ?? 0);
  const diffHours = (new Date(startAtUtc).getTime() - now.getTime()) / (1000 * 60 * 60);
  if (diffHours < deadlineHours) {
    return {
      allowed: false,
      reason: `Bookings can only be cancelled at least ${deadlineHours} hour(s) before the scheduled start time.`,
    };
  }
  return { allowed: true };
}

export function canRescheduleAt({ startAtUtc, rules, now = new Date(), isAdmin = false }) {
  if (isAdmin) return { allowed: true };
  const deadlineHours = Number(rules.rescheduleDeadlineHours ?? 0);
  const diffHours = (new Date(startAtUtc).getTime() - now.getTime()) / (1000 * 60 * 60);
  if (diffHours < deadlineHours) {
    return {
      allowed: false,
      reason: `Bookings can only be rescheduled at least ${deadlineHours} hour(s) before the scheduled start time.`,
    };
  }
  return { allowed: true };
}
