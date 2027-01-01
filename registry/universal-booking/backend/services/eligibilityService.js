/**
 * Single Authoritative Service Eligibility & Staff Assignment Evaluator.
 * Used identically by backend availability/booking validation AND the admin
 * Effective Services Preview — never duplicates eligibility rules on the client.
 *
 * Precedence Rules:
 * 1. Professional must be active.
 * 2. When branchId is provided, professional MUST be explicitly assigned to that branch.
 * 3. Service must be active (not archived/paused).
 * 4. Explicit service exclusion (`staff_service_exclusions`) ALWAYS removes eligibility.
 * 5. Direct service assignment (`staff_services`) OR category specialization
 *    (`staff_category_specializations`) grants eligibility.
 * 6. For inherited category services, `auto_inherit_new_services = false` blocks services
 *    created AFTER `assigned_at` unless directly assigned.
 * 7. A professional with ZERO category & ZERO direct assignments is eligible for ZERO services.
 */

export function normalizeCategorySpecs(rawSpecs = []) {
  return (rawSpecs || []).map((entry) => {
    if (typeof entry === 'number' || typeof entry === 'string') {
      return {
        category_id: Number(entry),
        branch_id: null,
        auto_inherit_new_services: true,
        assigned_at: null,
      };
    }
    return {
      category_id: Number(entry.category_id),
      branch_id: entry.branch_id != null ? Number(entry.branch_id) : null,
      auto_inherit_new_services: entry.auto_inherit_new_services !== 0 && entry.auto_inherit_new_services !== false,
      assigned_at: entry.assigned_at || null,
    };
  });
}

export function normalizeExclusions(rawExcl = []) {
  return (rawExcl || []).map((entry) => {
    if (typeof entry === 'number' || typeof entry === 'string') {
      return { service_id: Number(entry), branch_id: null, reason: null };
    }
    return {
      service_id: Number(entry.service_id),
      branch_id: entry.branch_id != null ? Number(entry.branch_id) : null,
      reason: entry.reason || null,
    };
  });
}

/**
 * Evaluates whether a single staff member can perform a single service (optionally scoped to branchId).
 * Returns `{ eligible, reason, source, overridePriceMinor, overrideDurationMinutes }`.
 */
export function evaluateStaffServiceEligibility(staffMember, service, { branchId = null } = {}) {
  if (!staffMember || !staffMember.is_active) {
    return { eligible: false, source: 'inactive_staff', reason: 'Professional is inactive.' };
  }
  if (!service || ['archived', 'inactive', 'draft'].includes(service.status)) {
    return { eligible: false, source: 'inactive_service', reason: 'Service is draft, inactive, or archived.' };
  }

  const branchIds = (staffMember.branchIds || []).map(Number);
  if (branchId != null) {
    if (branchIds.length === 0) {
      return { eligible: false, source: 'no_branches', reason: 'Professional has no branch assignments configured.' };
    }
    if (!branchIds.includes(Number(branchId))) {
      return { eligible: false, source: 'branch_mismatch', reason: 'Professional is not assigned to the selected branch.' };
    }
  }

  // Check branch service availability override if attached to service
  if (branchId != null && Array.isArray(service.branchAvailability) && service.branchAvailability.length > 0) {
    const ba = service.branchAvailability.find((b) => Number(b.branch_id) === Number(branchId));
    if (ba && ba.is_available === 0) {
      return { eligible: false, source: 'service_not_at_branch', reason: 'Service is not offered at the selected branch.' };
    }
  }

  const rawExclusions =
    Array.isArray(staffMember.exclusions) && staffMember.exclusions.length > 0
      ? staffMember.exclusions
      : staffMember.excludedServiceIds || staffMember.exclusions || [];
  const exclusions = normalizeExclusions(rawExclusions);
  const exclMatch = exclusions.find(
    (ex) =>
      Number(ex.service_id) === Number(service.id) &&
      (ex.branch_id == null || branchId == null || Number(ex.branch_id) === Number(branchId))
  );
  if (exclMatch) {
    return {
      eligible: false,
      source: 'excluded',
      reason: exclMatch.reason ? `Explicitly excluded: ${exclMatch.reason}` : 'Explicitly excluded for this professional.',
    };
  }

  const direct = (staffMember.services || []).find((s) => Number(s.service_id ?? s) === Number(service.id));
  if (direct) {
    return {
      eligible: true,
      source: 'direct',
      reason: 'Directly assigned to this professional.',
      overridePriceMinor: direct.custom_price_minor ?? null,
      overrideDurationMinutes: direct.custom_duration_minutes ?? null,
    };
  }

  const catSpecs = normalizeCategorySpecs(staffMember.categorySpecializations);
  if (service.category_id != null && catSpecs.length > 0) {
    const spec = catSpecs.find(
      (cs) =>
        Number(cs.category_id) === Number(service.category_id) &&
        (cs.branch_id == null || branchId == null || Number(cs.branch_id) === Number(branchId))
    );
    if (spec) {
      if (!spec.auto_inherit_new_services && spec.assigned_at && service.created_at) {
        if (new Date(service.created_at).getTime() > new Date(spec.assigned_at).getTime()) {
          return {
            eligible: false,
            source: 'auto_inherit_disabled',
            reason: 'Added to category after specialization; auto-inherit is disabled for this professional.',
          };
        }
      }
      return {
        eligible: true,
        source: 'category_inherited',
        reason: `Inherited from category specialization (#${service.category_id}).`,
        overridePriceMinor: null,
        overrideDurationMinutes: null,
      };
    }
  }

  return {
    eligible: false,
    source: 'unassigned',
    reason: 'Not assigned directly or via category specialization.',
  };
}

/**
 * Generates a complete Effective Services Preview matrix for a staff member across all catalog services.
 */
export function buildEffectiveServicesPreview(staffMember, services = [], { branchId = null } = {}) {
  return (services || []).map((service) => {
    const evaluation = evaluateStaffServiceEligibility(staffMember, service, { branchId });
    return {
      serviceId: service.id,
      serviceName: service.name,
      serviceCode: service.code,
      categoryId: service.category_id,
      categoryName: service.category_name || null,
      ...evaluation,
    };
  });
}

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function normalizeShiftTime(raw) {
  const str = String(raw || '00:00').trim();
  const [hh = '00', mm = '00'] = str.split(':');
  const h = Math.max(0, Math.min(23, Number(hh) || 0));
  const m = Math.max(0, Math.min(59, Number(mm) || 0));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function shiftToMinutes(raw) {
  const [hh = 0, mm = 0] = normalizeShiftTime(raw).split(':').map(Number);
  return hh * 60 + mm;
}

export function computeShiftDurationInfo(shift = {}, { maxShiftHours = 16 } = {}) {
  const startNorm = normalizeShiftTime(shift.start_time);
  const endNorm = normalizeShiftTime(shift.end_time);
  const startMins = shiftToMinutes(startNorm);
  const endRaw = shiftToMinutes(endNorm);
  const flaggedOvernight = Boolean(shift.is_overnight);
  const allowExtended = Boolean(shift.allow_extended_overnight);

  // An overnight shift naturally has end < start (e.g., 22:00 -> 06:00).
  // If is_overnight is checked while end > start (e.g., 09:00 -> 17:00), blindly adding 24h turns 8h into 32h!
  const accidentalExtended = flaggedOvernight && endRaw > startMins && !allowExtended;
  const crossesMidnight = endRaw < startMins || (flaggedOvernight && endRaw === startMins) || (flaggedOvernight && allowExtended && endRaw > startMins);
  const durationMinutes = crossesMidnight ? 1440 - startMins + endRaw : Math.max(0, endRaw - startMins);
  const rawIfWrappedMinutes = 1440 - startMins + endRaw;
  const exceedsMax = !accidentalExtended && durationMinutes > maxShiftHours * 60;

  return {
    startNorm,
    endNorm,
    startMins,
    endMins: endRaw,
    isOvernight: crossesMidnight,
    accidentalExtended,
    exceedsMax,
    durationMinutes,
    durationHours: Math.round((durationMinutes / 60) * 100) / 100,
    rawIfWrappedHours: Math.round((rawIfWrappedMinutes / 60) * 100) / 100,
    endsNextDay: crossesMidnight,
  };
}

function expandShiftIntervals(shift, index) {
  const dow = ((Number(shift.day_of_week) % 7) + 7) % 7;
  const info = computeShiftDurationInfo(shift);
  const { startNorm, endNorm, startMins, endMins: endRaw, isOvernight } = info;
  const label = `${startNorm}-${endNorm}${isOvernight ? ' (+1d)' : ''}`;
  const base = {
    idx: index,
    id: shift.id ?? null,
    branchId: Number(shift.branch_id),
    dayOfWeek: dow,
    startNorm,
    endNorm,
    isOvernight,
    label,
  };
  if (!isOvernight) {
    return [{ ...base, start: startMins, end: endRaw === startMins ? startMins : endRaw, segmentDay: dow }];
  }
  const intervals = [{ ...base, start: startMins, end: 1440, segmentDay: dow }];
  if (endRaw > 0) {
    intervals.push({ ...base, start: 0, end: endRaw, segmentDay: (dow + 1) % 7, wrappedFromDay: dow });
  }
  return intervals;
}

export function formatShiftConflictMessage(conflict, { staffName = null } = {}) {
  const who = staffName ? `${staffName}: ` : '';
  const day = conflict.dayName || WEEKDAY_NAMES[conflict.dayOfWeek] || `Day ${conflict.dayOfWeek}`;
  const brA = conflict.branchAName || `Branch #${conflict.branchA}`;
  const brB = conflict.branchBName || `Branch #${conflict.branchB}`;

  if (conflict.conflictType === 'duplicate') {
    return `${who}Duplicate shift on ${day} at ${brA} (${conflict.shiftA}). Remove the duplicate entry so each working window appears once.`;
  }
  if (conflict.conflictType === 'same_branch_overlap') {
    return `${who}Overlapping shifts on ${day} at ${brA}: ${conflict.shiftA} overlaps ${conflict.shiftB}. Adjust the hours or remove the duplicate shift.`;
  }
  if (conflict.conflictType === 'travel_buffer') {
    return `${who}Insufficient travel buffer (${conflict.requiredTravelBufferMinutes} min required) on ${day} between ${brA} (${conflict.shiftA}) and ${brB} (${conflict.shiftB}). Add at least ${conflict.requiredTravelBufferMinutes} minutes between branches or keep the shifts at one branch.`;
  }
  return `${who}Cross-branch shift conflict on ${day}: ${brA} (${conflict.shiftA}) overlaps ${brB} (${conflict.shiftB}). Adjust one shift, remove the extra branch shift, or assign non-overlapping hours.`;
}

/**
 * Checks shifts for duplicates, same-branch overlaps, cross-branch overlaps (including
 * overnight wraps across midnight), and insufficient travel-time buffers.
 * Never disables cross-branch validation. Returns rich descriptors with readable weekday
 * names, branch names, and corrective actions.
 */
export function detectCrossBranchShiftConflicts(
  shifts = [],
  {
    travelBufferMinutes = 0,
    branchNameMap = null,
    staffName = null,
    includeSameBranch = true,
    includeDuplicates = true,
    allowInvalidTime = false,
  } = {}
) {
  const conflicts = [];
  const seenPairs = new Set();
  const buffer = Math.max(0, Number(travelBufferMinutes) || 0);
  const getBranchName = (id) => {
    if (!branchNameMap) return `Branch #${id}`;
    if (branchNameMap instanceof Map) return branchNameMap.get(Number(id)) || `Branch #${id}`;
    return branchNameMap[Number(id)] || branchNameMap[String(id)] || `Branch #${id}`;
  };

  const validShifts = (shifts || []).filter((s) => s && s.branch_id != null && s.start_time && s.end_time);

  // Detect invalid zero-length shifts and accidental 32-hour overnight toggles when requested
  if (!allowInvalidTime) {
    for (let i = 0; i < validShifts.length; i += 1) {
      const s = validShifts[i];
      const info = computeShiftDurationInfo(s);
      const dow = ((Number(s.day_of_week) % 7) + 7) % 7;
      const brId = Number(s.branch_id);
      const brName = getBranchName(brId);
      const dayName = WEEKDAY_NAMES[dow] || `Day ${dow}`;

      if (info.accidentalExtended) {
        conflicts.push({
          dayOfWeek: dow,
          dayName,
          branchA: brId,
          branchB: brId,
          branchAName: brName,
          branchBName: brName,
          shiftA: `${info.startNorm}-${info.endNorm} (+1d)`,
          shiftB: `${info.startNorm}-${info.endNorm}`,
          shiftIndexA: i,
          shiftIndexB: i,
          conflictType: 'invalid_overnight',
          durationHours: info.rawIfWrappedHours,
          requiredTravelBufferMinutes: 0,
          message: `${staffName ? `${staffName}: ` : ''}Invalid overnight shift on ${dayName} at ${brName}: ${info.startNorm}-${info.endNorm} with overnight enabled would span ${info.rawIfWrappedHours} hours. Uncheck "Overnight" for a same-day shift or set an end time earlier than ${info.startNorm}.`,
          suggestion: 'Disable the Overnight toggle for daytime shifts so they do not wrap into the next day.',
        });
      } else if (info.exceedsMax) {
        conflicts.push({
          dayOfWeek: dow,
          dayName,
          branchA: brId,
          branchB: brId,
          branchAName: brName,
          branchBName: brName,
          shiftA: `${info.startNorm}-${info.endNorm}${info.isOvernight ? ' (+1d)' : ''}`,
          shiftB: `${info.startNorm}-${info.endNorm}`,
          shiftIndexA: i,
          shiftIndexB: i,
          conflictType: 'invalid_duration',
          durationHours: info.durationHours,
          requiredTravelBufferMinutes: 0,
          message: `${staffName ? `${staffName}: ` : ''}Shift on ${dayName} at ${brName} spans ${info.durationHours} hours, exceeding the maximum allowed shift length (16 hours).`,
          suggestion: 'Split this into separate shifts or adjust the start/end times.',
        });
      } else if (info.startNorm === info.endNorm && !s.is_overnight) {
        conflicts.push({
          dayOfWeek: dow,
          dayName,
          branchA: brId,
          branchB: brId,
          branchAName: brName,
          branchBName: brName,
          shiftA: `${info.startNorm}-${info.endNorm}`,
          shiftB: `${info.startNorm}-${info.endNorm}`,
          shiftIndexA: i,
          shiftIndexB: i,
          conflictType: 'invalid_duration',
          requiredTravelBufferMinutes: 0,
          message: `${staffName ? `${staffName}: ` : ''}Invalid shift on ${dayName} at ${brName}: start and end times are both ${info.startNorm}. Set an end time after the start time.`,
          suggestion: 'Update the shift end time or mark it as an overnight shift.',
        });
      }
    }
  }

  // Exact logical duplicates check first (same branch, day, start, end, overnight)
  const expanded = validShifts.flatMap((s, idx) => expandShiftIntervals(s, idx));

  for (let i = 0; i < expanded.length; i += 1) {
    for (let j = i + 1; j < expanded.length; j += 1) {
      const a = expanded[i];
      const b = expanded[j];
      if (a.idx === b.idx) continue; // never self-compare the same shift record
      if (a.segmentDay !== b.segmentDay) continue;

      const pairKey = `${Math.min(a.idx, b.idx)}:${Math.max(a.idx, b.idx)}`;
      if (seenPairs.has(pairKey)) continue;

      const sameBranch = a.branchId === b.branchId;
      const isLogicalDuplicate =
        sameBranch &&
        a.dayOfWeek === b.dayOfWeek &&
        a.startNorm === b.startNorm &&
        a.endNorm === b.endNorm &&
        a.isOvernight === b.isOvernight;

      if (isLogicalDuplicate) {
        if (!includeDuplicates) continue;
        seenPairs.add(pairKey);
        const conflict = {
          dayOfWeek: a.dayOfWeek,
          dayName: WEEKDAY_NAMES[a.dayOfWeek],
          branchA: a.branchId,
          branchB: b.branchId,
          branchAName: getBranchName(a.branchId),
          branchBName: getBranchName(b.branchId),
          shiftA: a.label,
          shiftB: b.label,
          shiftIndexA: a.idx,
          shiftIndexB: b.idx,
          conflictType: 'duplicate',
          requiredTravelBufferMinutes: 0,
          suggestion: 'Remove the duplicate shift row before saving.',
        };
        conflict.message = formatShiftConflictMessage(conflict, { staffName });
        conflicts.push(conflict);
        continue;
      }

      const directOverlap = a.start < b.end && b.start < a.end;
      const bufferOverlap = !sameBranch && !directOverlap && buffer > 0 && a.start < b.end + buffer && b.start < a.end + buffer;

      if (sameBranch) {
        if (!includeSameBranch || !directOverlap) continue;
        seenPairs.add(pairKey);
        const conflict = {
          dayOfWeek: a.segmentDay,
          dayName: WEEKDAY_NAMES[a.segmentDay],
          branchA: a.branchId,
          branchB: b.branchId,
          branchAName: getBranchName(a.branchId),
          branchBName: getBranchName(b.branchId),
          shiftA: a.label,
          shiftB: b.label,
          shiftIndexA: a.idx,
          shiftIndexB: b.idx,
          conflictType: 'same_branch_overlap',
          requiredTravelBufferMinutes: 0,
          suggestion: 'Adjust the shift boundaries so they do not overlap.',
        };
        conflict.message = formatShiftConflictMessage(conflict, { staffName });
        conflicts.push(conflict);
        continue;
      }

      if (directOverlap || bufferOverlap) {
        seenPairs.add(pairKey);
        const conflict = {
          dayOfWeek: a.segmentDay,
          dayName: WEEKDAY_NAMES[a.segmentDay],
          branchA: a.branchId,
          branchB: b.branchId,
          branchAName: getBranchName(a.branchId),
          branchBName: getBranchName(b.branchId),
          shiftA: a.label,
          shiftB: b.label,
          shiftIndexA: a.idx,
          shiftIndexB: b.idx,
          conflictType: directOverlap ? 'overlap' : 'travel_buffer',
          requiredTravelBufferMinutes: bufferOverlap ? buffer : 0,
          suggestion: directOverlap
            ? 'Move one shift to non-overlapping hours or keep this professional assigned to a single branch on this day.'
            : `Leave at least ${buffer} minutes between shifts at different branches.`,
        };
        conflict.message = formatShiftConflictMessage(conflict, { staffName });
        conflicts.push(conflict);
      }
    }
  }
  return conflicts;
}

export function detectShiftConflicts(shifts = [], options = {}) {
  return detectCrossBranchShiftConflicts(shifts, options);
}

