import {
  addDaysToDateStr,
  enumerateDateRange,
  getZonedParts,
  intervalsOverlap,
  localDateTimeToUtc,
  minutesToTime,
  timeToMinutes,
} from '../utils/timezone.js';
import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import { computeShiftDurationInfo, evaluateStaffServiceEligibility } from './eligibilityService.js';

/**
 * Generic Availability & Scheduling Engine.
 * Calculates available slots and validates exact occupancy windows from live database records.
 */
export function createAvailabilityService({ repos, features, settings }) {
  let roundRobinCursor = 0;

  function buildOperatingWindowsForDate(branch, holidays, dateStr) {
    const tz = branch.timezone || settings.timezone || 'UTC';
    const sampleUtc = localDateTimeToUtc(dateStr, '12:00:00', tz);
    const { dayOfWeek } = getZonedParts(sampleUtc, tz);

    const holiday = holidays.find(
      (h) => String(h.holiday_date).slice(0, 10) === dateStr && (!h.branch_id || Number(h.branch_id) === Number(branch.id))
    );
    if (holiday) {
      if (holiday.is_closed) return [];
      if (holiday.custom_open_time && holiday.custom_close_time) {
        return [
          {
            startUtc: localDateTimeToUtc(dateStr, holiday.custom_open_time, tz),
            endUtc: localDateTimeToUtc(dateStr, holiday.custom_close_time, tz),
          },
        ];
      }
    }

    const dayHours = (branch.operatingHours || []).filter((h) => Number(h.day_of_week) === dayOfWeek && !h.is_closed);
    if (!dayHours.length) {
      // Fallback default 09:00-18:00 if branch has no explicit hours rows
      if (!branch.operatingHours || branch.operatingHours.length === 0) {
        return [
          {
            startUtc: localDateTimeToUtc(dateStr, '09:00:00', tz),
            endUtc: localDateTimeToUtc(dateStr, '18:00:00', tz),
          },
        ];
      }
      return [];
    }

    return dayHours.map((h) => {
      const startUtc = localDateTimeToUtc(dateStr, h.open_time, tz);
      const endDateStr = h.is_overnight || timeToMinutes(h.close_time) <= timeToMinutes(h.open_time)
        ? addDaysToDateStr(dateStr, 1)
        : dateStr;
      const endUtc = localDateTimeToUtc(endDateStr, h.close_time, tz);
      return { startUtc, endUtc };
    });
  }

  function buildStaffWindowsForDate(staffMember, branch, dateStr, tz) {
    const sampleUtc = localDateTimeToUtc(dateStr, '12:00:00', tz);
    const { dayOfWeek } = getZonedParts(sampleUtc, tz);

    // Check full-day approved time off
    const fullDayOff = (staffMember.timeOff || []).some((to) => {
      const startD = String(to.start_date).slice(0, 10);
      const endD = String(to.end_date).slice(0, 10);
      return dateStr >= startD && dateStr <= endD && !to.start_time && !to.end_time;
    });
    if (fullDayOff) return { windows: [], exclusions: [] };

    const shifts = (staffMember.shifts || []).filter(
      (sh) =>
        Number(sh.branch_id) === Number(branch.id) &&
        Number(sh.day_of_week) === dayOfWeek &&
        (!sh.effective_from || dateStr >= String(sh.effective_from).slice(0, 10)) &&
        (!sh.effective_to || dateStr <= String(sh.effective_to).slice(0, 10))
    );

    const windows = [];
    for (const sh of shifts) {
      const info = computeShiftDurationInfo(sh);
      const startUtc = localDateTimeToUtc(dateStr, sh.start_time, tz);
      const endDateStr = info.isOvernight ? addDaysToDateStr(dateStr, 1) : dateStr;
      const endUtc = localDateTimeToUtc(endDateStr, sh.end_time, tz);
      if (endUtc.getTime() > startUtc.getTime()) {
        windows.push({ startUtc, endUtc });
      }
    }

    // Include yesterday's overnight shift morning tail (00:00 -> end_time)
    const prevDateStr = addDaysToDateStr(dateStr, -1);
    const prevDayOfWeek = (dayOfWeek + 6) % 7;
    const prevShifts = (staffMember.shifts || []).filter(
      (sh) =>
        Number(sh.branch_id) === Number(branch.id) &&
        Number(sh.day_of_week) === prevDayOfWeek &&
        (!sh.effective_from || prevDateStr >= String(sh.effective_from).slice(0, 10)) &&
        (!sh.effective_to || prevDateStr <= String(sh.effective_to).slice(0, 10))
    );
    for (const sh of prevShifts) {
      const info = computeShiftDurationInfo(sh);
      if (info.isOvernight && info.endMins > 0) {
        const tailStartUtc = localDateTimeToUtc(dateStr, '00:00:00', tz);
        const tailEndUtc = localDateTimeToUtc(dateStr, sh.end_time, tz);
        if (tailEndUtc.getTime() > tailStartUtc.getTime()) {
          windows.push({ startUtc: tailStartUtc, endUtc: tailEndUtc, wrappedFromPrevDay: true });
        }
      }
    }

    // Subtract breaks and partial time-off
    const exclusions = [];
    for (const br of staffMember.breaks || []) {
      const matchesDay = br.day_of_week === null || br.day_of_week === undefined || Number(br.day_of_week) === dayOfWeek;
      const matchesDate = !br.specific_date || String(br.specific_date).slice(0, 10) === dateStr;
      if (matchesDay && matchesDate) {
        exclusions.push({
          startUtc: localDateTimeToUtc(dateStr, br.start_time, tz),
          endUtc: localDateTimeToUtc(dateStr, br.end_time, tz),
        });
      }
    }
    for (const to of staffMember.timeOff || []) {
      const startD = String(to.start_date).slice(0, 10);
      const endD = String(to.end_date).slice(0, 10);
      if (dateStr >= startD && dateStr <= endD && to.start_time && to.end_time) {
        exclusions.push({
          startUtc: localDateTimeToUtc(dateStr, to.start_time, tz),
          endUtc: localDateTimeToUtc(dateStr, to.end_time, tz),
        });
      }
    }

    return { windows, exclusions };
  }

  function computeOccupancyWindow(service, startUtc, extraDurationMinutes = 0, { travelBufferMinutes = 0, overrideDurationMinutes = null } = {}) {
    const startMs = new Date(startUtc).getTime();
    const baseDuration = overrideDurationMinutes != null ? Number(overrideDurationMinutes) : Number(service.duration_minutes || 60);
    const durationMin = Math.max(5, baseDuration + Number(extraDurationMinutes || 0));
    const travelMs = Math.max(0, Number(travelBufferMinutes || 0)) * 60000;
    const prepBeforeMs = (Number(service.prep_minutes || 0) + Number(service.buffer_before_minutes || 0)) * 60000 + travelMs;
    const cleanupAfterMs = (Number(service.cleanup_minutes || 0) + Number(service.buffer_after_minutes || 0)) * 60000 + travelMs;
    const endUtc = new Date(startMs + durationMin * 60000);
    const occupiedStartUtc = new Date(startMs - prepBeforeMs);
    const occupiedEndUtc = new Date(endUtc.getTime() + cleanupAfterMs);
    return {
      startAt: new Date(startMs),
      endAt: endUtc,
      occupiedStartAt: occupiedStartUtc,
      occupiedEndAt: occupiedEndUtc,
      durationMinutes: durationMin,
    };
  }

  function isResourceAvailable({
    resource,
    occupiedStartAt,
    occupiedEndAt,
    partySize,
    existingItems,
    activeHolds,
    blocks,
  }) {
    if (!resource || resource.status !== 'active') return false;
    const blocked = blocks.some(
      (b) =>
        b.target_type === 'resource' &&
        Number(b.target_id) === Number(resource.id) &&
        intervalsOverlap(occupiedStartAt, occupiedEndAt, b.start_at, b.end_at)
    );
    if (blocked) return false;

    const overlappingUsage = [];
    for (const item of existingItems) {
      for (const ra of item.resources || []) {
        if (
          Number(ra.resource_id) === Number(resource.id) &&
          intervalsOverlap(occupiedStartAt, occupiedEndAt, ra.occupied_start_at, ra.occupied_end_at)
        ) {
          overlappingUsage.push(Number(ra.quantity || 1));
        }
      }
    }
    for (const hold of activeHolds) {
      if (
        Number(hold.resource_id) === Number(resource.id) &&
        intervalsOverlap(occupiedStartAt, occupiedEndAt, hold.occupied_start_at, hold.occupied_end_at)
      ) {
        overlappingUsage.push(Number(hold.quantity || 1));
      }
    }

    const totalUsed = overlappingUsage.reduce((acc, n) => acc + n, 0);
    if (resource.sharing_mode === 'exclusive') {
      return totalUsed === 0;
    }
    if (resource.sharing_mode === 'shared') {
      return totalUsed + partySize <= Number(resource.capacity || 10);
    }
    return totalUsed + partySize <= Number(resource.capacity || 1);
  }

  function isStaffMemberAvailable({
    staffMember,
    branch,
    dateStr,
    tz,
    startAt,
    endAt,
    occupiedStartAt,
    occupiedEndAt,
    existingItems,
    activeHolds,
    blocks,
  }) {
    if (!staffMember || !staffMember.is_active) return false;
    const blocked = blocks.some(
      (b) =>
        b.target_type === 'staff' &&
        Number(b.target_id) === Number(staffMember.id) &&
        intervalsOverlap(occupiedStartAt, occupiedEndAt, b.start_at, b.end_at)
    );
    if (blocked) return false;

    const { windows, exclusions } = buildStaffWindowsForDate(staffMember, branch, dateStr, tz);
    if (!windows || windows.length === 0) return false;

    // Appointment itself must fit within a staff shift window
    const fitsShift = windows.some(
      (w) => new Date(startAt).getTime() >= w.startUtc.getTime() && new Date(endAt).getTime() <= w.endUtc.getTime()
    );
    if (!fitsShift) return false;

    const hitsBreak = exclusions.some((ex) => intervalsOverlap(startAt, endAt, ex.startUtc, ex.endUtc));
    if (hitsBreak) return false;

    // Cross-branch conflict detection respecting max_concurrent_appointments
    const maxConcurrent = Math.max(1, Number(staffMember.max_concurrent_appointments || 1));
    const overlappingBookingCount = existingItems.filter(
      (item) =>
        Number(item.staff_id) === Number(staffMember.id) &&
        intervalsOverlap(occupiedStartAt, occupiedEndAt, item.occupied_start_at, item.occupied_end_at)
    ).length;
    const overlappingHoldCount = activeHolds.filter(
      (hold) =>
        Number(hold.staff_id) === Number(staffMember.id) &&
        intervalsOverlap(occupiedStartAt, occupiedEndAt, hold.occupied_start_at, hold.occupied_end_at)
    ).length;
    if (overlappingBookingCount + overlappingHoldCount >= maxConcurrent) return false;

    if (staffMember.max_daily_appointments) {
      const sameDayCount = existingItems.filter((item) => {
        if (Number(item.staff_id) !== Number(staffMember.id)) return false;
        return getZonedParts(item.start_at, tz).dateStr === dateStr;
      }).length;
      if (sameDayCount >= Number(staffMember.max_daily_appointments)) return false;
    }

    return true;
  }

  function selectStaffByStrategy(candidates, { preferredStaffId = null, existingItems = [], strategy = settings.staffAssignmentStrategy }) {
    if (!candidates.length) return null;
    if (preferredStaffId) {
      const preferred = candidates.find((c) => Number(c.id) === Number(preferredStaffId));
      if (preferred) return preferred;
      if (strategy === 'qualified_only') return null;
    }
    if (strategy === 'least_workload') {
      const sorted = [...candidates].sort((a, b) => {
        const countA = existingItems.filter((i) => Number(i.staff_id) === Number(a.id)).length;
        const countB = existingItems.filter((i) => Number(i.staff_id) === Number(b.id)).length;
        return countA - countB || a.id - b.id;
      });
      return sorted[0];
    }
    if (strategy === 'round_robin') {
      const chosen = candidates[roundRobinCursor % candidates.length];
      roundRobinCursor += 1;
      return chosen;
    }
    return candidates[0];
  }

  async function getAvailableSlots(
    tenantId,
    {
      branchId,
      serviceId,
      date,
      staffId = null,
      resourceId = null,
      extraDurationMinutes = 0,
      travelBufferMinutes = 0,
      overrideDurationMinutes = null,
      partySize = 1,
      excludeHoldToken = null,
      excludeBookingId = null,
      now = new Date(),
    },
    conn = null
  ) {
    const branch = await repos.branch.getBranchById(tenantId, branchId, conn);
    if (!branch || !branch.is_active) {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Branch not found or inactive.');
    }
    const service = await repos.catalog.getServiceById(tenantId, serviceId, conn);
    if (!service || service.status !== 'active') {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Service not found or inactive.');
    }

    const policy = (await repos.core.resolvePolicy(tenantId, { branchId, serviceId }, conn)) || {
      min_notice_minutes: 60,
      max_advance_days: 90,
      slot_interval_minutes: settings.slotIntervalMinutes || 15,
    };

    const tz = branch.timezone || settings.timezone || 'UTC';
    const intervalMin = Math.max(5, Number(policy.slot_interval_minutes || 15));
    const minNoticeMs = Number(policy.min_notice_minutes || 0) * 60000;
    const maxAdvanceMs = Number(policy.max_advance_days || 90) * 86400000;

    // Check date bounds
    const earliestNoticeUtc = new Date(now.getTime() + minNoticeMs);
    const latestAdvanceUtc = new Date(now.getTime() + maxAdvanceMs);

    const holidays = await repos.branch.listHolidays(tenantId, { branchId, fromDate: date, toDate: date }, conn);
    const branchWindows = buildOperatingWindowsForDate(branch, holidays, date);
    if (!branchWindows.length) return [];

    // Fetch day window for bookings, holds, and blocks (+1 day buffer for overnight/buffers)
    const dayStart = localDateTimeToUtc(date, '00:00:00', tz);
    const dayEnd = new Date(dayStart.getTime() + 36 * 3600000);

    const [existingItems, activeHolds, blocks, allStaff, resources] = await Promise.all([
      repos.booking.findOverlappingItems({ tenantId, startAt: dayStart, endAt: dayEnd, excludeBookingId }, conn),
      repos.booking.findActiveHolds({ tenantId, startAt: dayStart, endAt: dayEnd, excludeHoldToken }, conn),
      repos.resource.listBlocks(tenantId, { branchId, startAt: dayStart, endAt: dayEnd }, conn),
      features['staff-scheduling'] && service.requires_staff
        ? repos.staff.listStaff(tenantId, { branchId, serviceId, activeOnly: true }, conn)
        : Promise.resolve([]),
      features['resource-management'] && service.requires_resource
        ? repos.resource.listResources(tenantId, { branchId, serviceId, activeOnly: true }, conn)
        : Promise.resolve([]),
    ]);

    const candidateStaff = staffId
      ? allStaff.filter((s) => Number(s.id) === Number(staffId))
      : allStaff;

    const candidateResources = resourceId
      ? resources.filter((r) => Number(r.id) === Number(resourceId))
      : resources;

    if (features['staff-scheduling'] && service.requires_staff && candidateStaff.length === 0) {
      return [];
    }
    if (features['resource-management'] && service.requires_resource && candidateResources.length === 0) {
      return [];
    }

    const slots = [];
    for (const win of branchWindows) {
      let cursorMs = win.startUtc.getTime();
      while (cursorMs < win.endUtc.getTime()) {
        const selectedStaffOverride = staffId
          ? candidateStaff.find((s) => Number(s.id) === Number(staffId))?.services?.find((sv) => Number(sv.service_id) === Number(serviceId))?.custom_duration_minutes
          : null;
        const occ = computeOccupancyWindow(service, cursorMs, extraDurationMinutes, {
          travelBufferMinutes,
          overrideDurationMinutes: overrideDurationMinutes ?? selectedStaffOverride ?? null,
        });
        if (occ.endAt.getTime() > win.endUtc.getTime()) break;

        if (occ.startAt.getTime() >= earliestNoticeUtc.getTime() && occ.startAt.getTime() <= latestAdvanceUtc.getTime()) {
          // Branch-level blocks
          const branchBlocked = blocks.some(
            (b) =>
              b.target_type === 'branch' &&
              Number(b.target_id) === Number(branchId) &&
              intervalsOverlap(occ.occupiedStartAt, occ.occupiedEndAt, b.start_at, b.end_at)
          );

          if (!branchBlocked) {
            let assignedStaff = null;
            let staffOk = true;

            if (features['staff-scheduling'] && service.requires_staff) {
              const availableStaff = candidateStaff.filter((st) =>
                isStaffMemberAvailable({
                  staffMember: st,
                  branch,
                  dateStr: date,
                  tz,
                  startAt: occ.startAt,
                  endAt: occ.endAt,
                  occupiedStartAt: occ.occupiedStartAt,
                  occupiedEndAt: occ.occupiedEndAt,
                  existingItems,
                  activeHolds,
                  blocks,
                })
              );
              assignedStaff = selectStaffByStrategy(availableStaff, {
                preferredStaffId: staffId,
                existingItems,
              });
              staffOk = Boolean(assignedStaff);
            }

            let assignedResource = null;
            let resourceOk = true;
            if (staffOk && features['resource-management'] && service.requires_resource) {
              assignedResource = candidateResources.find((res) =>
                isResourceAvailable({
                  resource: res,
                  occupiedStartAt: occ.occupiedStartAt,
                  occupiedEndAt: occ.occupiedEndAt,
                  partySize,
                  existingItems,
                  activeHolds,
                  blocks,
                })
              );
              resourceOk = Boolean(assignedResource);
            }

            if (staffOk && resourceOk) {
              const zoned = getZonedParts(occ.startAt, tz);
              slots.push({
                startAt: occ.startAt.toISOString(),
                endAt: occ.endAt.toISOString(),
                occupiedStartAt: occ.occupiedStartAt.toISOString(),
                occupiedEndAt: occ.occupiedEndAt.toISOString(),
                localDate: zoned.dateStr,
                localTime: zoned.timeStr,
                staffId: assignedStaff ? assignedStaff.id : null,
                staffName: assignedStaff ? assignedStaff.display_name : null,
                resourceId: assignedResource ? assignedResource.id : null,
                resourceName: assignedResource ? assignedResource.name : null,
              });
            }
          }
        }
        cursorMs += intervalMin * 60000;
      }
    }

    return slots;
  }

  async function validateExactWindow(
    tenantId,
    {
      branchId,
      serviceId,
      startAt,
      staffId = null,
      resourceIds = [],
      extraDurationMinutes = 0,
      travelBufferMinutes = 0,
      overrideDurationMinutes = null,
      partySize = 1,
      excludeHoldToken = null,
      excludeBookingId = null,
      allowOutsideNotice = false,
      allowOutsideHours = false,
      now = new Date(),
    },
    conn = null
  ) {
    const branch = await repos.branch.getBranchById(tenantId, branchId, conn);
    if (!branch || !branch.is_active) {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Branch not found or inactive.');
    }
    const service = await repos.catalog.getServiceById(tenantId, serviceId, conn);
    if (!service || service.status !== 'active') {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Service not found or inactive.');
    }

    const tz = branch.timezone || settings.timezone || 'UTC';
    const occ = computeOccupancyWindow(service, startAt, extraDurationMinutes, { travelBufferMinutes, overrideDurationMinutes });
    const localParts = getZonedParts(occ.startAt, tz);

    const policy = (await repos.core.resolvePolicy(tenantId, { branchId, serviceId }, conn)) || {
      min_notice_minutes: 60,
      max_advance_days: 90,
    };

    if (!allowOutsideNotice) {
      const minUtc = now.getTime() + Number(policy.min_notice_minutes || 0) * 60000;
      const maxUtc = now.getTime() + Number(policy.max_advance_days || 90) * 86400000;
      if (occ.startAt.getTime() < minUtc) {
        throw new BookingError(400, ERROR_CODES.POLICY_VIOLATION, 'Selected time violates minimum booking notice.');
      }
      if (occ.startAt.getTime() > maxUtc) {
        throw new BookingError(400, ERROR_CODES.POLICY_VIOLATION, 'Selected date exceeds maximum advance booking limit.');
      }
    }

    const holidays = await repos.branch.listHolidays(
      tenantId,
      { branchId, fromDate: localParts.dateStr, toDate: localParts.dateStr },
      conn
    );
    const branchWindows = buildOperatingWindowsForDate(branch, holidays, localParts.dateStr);
    const fitsBranch = branchWindows.some(
      (w) => occ.startAt.getTime() >= w.startUtc.getTime() && occ.endAt.getTime() <= w.endUtc.getTime()
    );
    if (!fitsBranch && !allowOutsideHours) {
      const hoursLabel = branchWindows.length
        ? branchWindows
            .map((w) => {
              const s = getZonedParts(w.startUtc, tz);
              const e = getZonedParts(w.endUtc, tz);
              return `${s.timeStr}–${e.timeStr}`;
            })
            .join(', ')
        : 'Closed';
      throw new BookingError(
        409,
        ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE,
        `Selected time (${localParts.dateStr} ${localParts.timeStr} ${tz}) is outside ${branch.name} operating hours (${hoursLabel}). Enable "Allow outside operating hours" for an admin override.`
      );
    }

    const [existingItems, activeHolds, blocks] = await Promise.all([
      repos.booking.findOverlappingItems(
        {
          tenantId,
          startAt: occ.occupiedStartAt,
          endAt: occ.occupiedEndAt,
          excludeBookingId,
        },
        conn
      ),
      repos.booking.findActiveHolds(
        {
          tenantId,
          startAt: occ.occupiedStartAt,
          endAt: occ.occupiedEndAt,
          excludeHoldToken,
        },
        conn
      ),
      repos.resource.listBlocks(tenantId, { branchId, startAt: occ.occupiedStartAt, endAt: occ.occupiedEndAt }, conn),
    ]);

    const branchBlocked = blocks.some(
      (b) =>
        b.target_type === 'branch' &&
        Number(b.target_id) === Number(branchId) &&
        intervalsOverlap(occ.occupiedStartAt, occ.occupiedEndAt, b.start_at, b.end_at)
    );
    if (branchBlocked) {
      throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, 'Branch is blocked during this period.');
    }

    let resolvedStaffId = staffId ? Number(staffId) : null;
    if (features['staff-scheduling'] && service.requires_staff) {
      const qualifiedStaff = await repos.staff.listStaff(tenantId, { branchId, serviceId, activeOnly: true }, conn);
      const poolStaff = resolvedStaffId
        ? qualifiedStaff.filter((s) => Number(s.id) === resolvedStaffId)
        : qualifiedStaff;

      if (poolStaff.length === 0) {
        if (!allowOutsideHours) {
          throw new BookingError(
            409,
            ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE,
            resolvedStaffId
              ? 'Selected provider is not qualified or assigned for this service at this branch.'
              : 'No qualified provider is configured for this service at this branch.',
            { reasonCode: resolvedStaffId ? 'PROVIDER_NOT_QUALIFIED' : 'NO_QUALIFIED_PROVIDER' }
          );
        }
      }

      const availableStaff = poolStaff.filter((st) =>
        isStaffMemberAvailable({
          staffMember: st,
          branch,
          dateStr: localParts.dateStr,
          tz,
          startAt: occ.startAt,
          endAt: occ.endAt,
          occupiedStartAt: occ.occupiedStartAt,
          occupiedEndAt: occ.occupiedEndAt,
          existingItems,
          activeHolds,
          blocks,
        })
      );
      const chosen = selectStaffByStrategy(availableStaff, { preferredStaffId: resolvedStaffId, existingItems });
      if (!chosen) {
        if (allowOutsideHours) {
          // Walk-in or explicit admin override: allow outside shift hours if staff isn't double-booked
          const nonConflicting = poolStaff.filter((st) => {
            const overlapsBooking = existingItems.some(
              (it) =>
                Number(it.staff_id) === Number(st.id) &&
                intervalsOverlap(occ.occupiedStartAt, occ.occupiedEndAt, it.occupied_start_at, it.occupied_end_at)
            );
            return !overlapsBooking;
          });
          const fallback = selectStaffByStrategy(nonConflicting, { preferredStaffId: resolvedStaffId, existingItems });
          resolvedStaffId = fallback ? fallback.id : (resolvedStaffId || null);
        } else {
          throw new BookingError(
            409,
            ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE,
            'Qualified providers exist, but none are available for the selected time slot.',
            { reasonCode: 'PROVIDER_UNAVAILABLE' }
          );
        }
      } else {
        resolvedStaffId = chosen.id;
      }
    }

    let resolvedResourceIds = [];
    if (features['resource-management'] && (service.requires_resource || resourceIds.length > 0)) {
      const resources = await repos.resource.listResources(tenantId, { branchId, serviceId, activeOnly: true }, conn);
      if (resourceIds.length > 0) {
        for (const reqResId of resourceIds) {
          const found = resources.find((r) => Number(r.id) === Number(reqResId));
          if (
            !found ||
            !isResourceAvailable({
              resource: found,
              occupiedStartAt: occ.occupiedStartAt,
              occupiedEndAt: occ.occupiedEndAt,
              partySize,
              existingItems,
              activeHolds,
              blocks,
            })
          ) {
            throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, 'Requested resource is unavailable.');
          }
          resolvedResourceIds.push(found.id);
        }
      } else {
        const autoRes = resources.find((r) =>
          isResourceAvailable({
            resource: r,
            occupiedStartAt: occ.occupiedStartAt,
            occupiedEndAt: occ.occupiedEndAt,
            partySize,
            existingItems,
            activeHolds,
            blocks,
          })
        );
        if (!autoRes) {
          throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, 'Required resource capacity is unavailable.');
        }
        resolvedResourceIds.push(autoRes.id);
      }
    }

    return {
      branch,
      service,
      policy,
      occupancy: occ,
      staffId: resolvedStaffId,
      resourceIds: resolvedResourceIds,
    };
  }

  async function checkOvernightAvailability(
    tenantId,
    {
      branchId,
      serviceId,
      checkinDate,
      checkoutDate,
      resourceId = null,
      partySize = 1,
      adults = null,
      children = null,
      roomsCount = 1,
      excludeBookingId = null,
      now = new Date(),
    },
    conn = null
  ) {
    const nights = enumerateDateRange(checkinDate, checkoutDate);
    if (nights.length < 1) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Check-out date must be after check-in date.', {
        reasonCode: 'STAY_RESTRICTION',
      });
    }
    const branch = await repos.branch.getBranchById(tenantId, branchId, conn);
    if (!branch || !branch.is_active) {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Selected property is invalid or inactive.', {
        reasonCode: 'INVALID_PROPERTY',
      });
    }
    const service = await repos.catalog.getServiceById(tenantId, serviceId, conn);
    if (!service || ['archived', 'inactive', 'draft'].includes(service.status)) {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Room type not found or unavailable.', {
        reasonCode: 'SERVICE_UNAVAILABLE',
      });
    }

    const reqRooms = Math.max(1, Math.min(20, Number(roomsCount || 1)));
    const totalAdults = adults != null ? Math.max(1, Number(adults)) : Math.max(1, Number(partySize || 1));
    const totalChildren = children != null ? Math.max(0, Number(children)) : 0;
    const totalGuests = adults != null || children != null ? totalAdults + totalChildren : Math.max(1, Number(partySize || 1));

    const tz = branch.timezone || 'UTC';
    const dbSettings = (await repos.core.getSettings?.(tenantId, conn)) || {};
    const ext = (dbSettings.offeringExtensions?.value || {})[String(serviceId)] || service.extension || {};
    const checkInTimeRaw = String(ext.check_in_time || branch.check_in_time || '15:00').slice(0, 5);
    const checkOutTimeRaw = String(ext.check_out_time || branch.check_out_time || '11:00').slice(0, 5);
    const checkInTime = /^\d{2}:\d{2}$/.test(checkInTimeRaw) ? `${checkInTimeRaw}:00` : '15:00:00';
    const checkOutTime = /^\d{2}:\d{2}$/.test(checkOutTimeRaw) ? `${checkOutTimeRaw}:00` : '11:00:00';

    const stayStartUtc = localDateTimeToUtc(checkinDate, checkInTime, tz);
    const stayEndUtc = localDateTimeToUtc(checkoutDate, checkOutTime, tz);

    // Stay restrictions (min / max nights)
    const minStay = ext.min_stay_nights != null ? Math.max(1, Number(ext.min_stay_nights)) : 1;
    const maxStay = ext.max_stay_nights != null ? Math.max(minStay, Number(ext.max_stay_nights)) : null;
    if (nights.length < minStay) {
      throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, `Minimum stay is ${minStay} night${minStay === 1 ? '' : 's'} for ${service.name}.`, {
        reasonCode: 'STAY_RESTRICTION',
        minStayNights: minStay,
      });
    }
    if (maxStay != null && nights.length > maxStay) {
      throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, `Maximum stay is ${maxStay} nights for ${service.name}.`, {
        reasonCode: 'STAY_RESTRICTION',
        maxStayNights: maxStay,
      });
    }

    // Booking window (past dates / max advance days)
    const todayStr = getZonedParts(now, tz).dateStr;
    if (checkinDate < todayStr) {
      throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, 'Check-in date cannot be in the past.', {
        reasonCode: 'OUTSIDE_BOOKING_WINDOW',
      });
    }
    const policy = (await repos.core.resolvePolicy(tenantId, { branchId, serviceId }, conn)) || {};
    const hasExplicitOvernightPolicy =
      policy && (Number(policy.service_id) === Number(serviceId) || policy.booking_mode === 'overnight');
    const maxAdvanceRaw =
      ext.max_advance_days ??
      (hasExplicitOvernightPolicy ? policy.max_advance_days : undefined) ??
      365;
    const maxAdvanceDays = Number(maxAdvanceRaw);
    if (Number.isFinite(maxAdvanceDays) && maxAdvanceDays > 0) {
      const maxDateStr = addDaysToDateStr(todayStr, maxAdvanceDays);
      if (checkinDate > maxDateStr) {
        throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, `Check-in date exceeds maximum advance booking window (${maxAdvanceDays} days).`, {
          reasonCode: 'OUTSIDE_BOOKING_WINDOW',
          maxDate: maxDateStr,
        });
      }
    }

    // Occupancy validation per room
    const maxAdultsPerRoom = ext.max_adults != null ? Number(ext.max_adults) : null;
    const maxChildrenPerRoom = ext.max_children != null ? Number(ext.max_children) : null;
    const maxGuestsPerRoom =
      maxAdultsPerRoom != null
        ? maxAdultsPerRoom + (maxChildrenPerRoom != null ? maxChildrenPerRoom : 0)
        : Math.max(1, Number(service.max_capacity || 10));
    if (maxAdultsPerRoom != null && totalAdults > maxAdultsPerRoom * reqRooms) {
      throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, `Maximum ${maxAdultsPerRoom} adult(s) per room (${maxAdultsPerRoom * reqRooms} across ${reqRooms} room${reqRooms === 1 ? '' : 's'}).`, {
        reasonCode: 'OCCUPANCY_EXCEEDED',
        maxAdultsPerRoom,
        maxGuestsPerRoom,
      });
    }
    if (totalGuests > maxGuestsPerRoom * reqRooms) {
      throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, `Selected occupancy (${totalGuests} guest${totalGuests === 1 ? '' : 's'}) exceeds capacity of ${maxGuestsPerRoom * reqRooms} for ${reqRooms} ${service.name}.`, {
        reasonCode: 'OCCUPANCY_EXCEEDED',
        maxGuestsPerRoom,
      });
    }

    const resources = await repos.resource.listResources(tenantId, { branchId, serviceId, activeOnly: true }, conn);
    const operationalResources = (resources || []).filter((r) => !['maintenance', 'out_of_order', 'inactive', 'archived'].includes(r.status));
    if (service.requires_resource && operationalResources.length === 0) {
      throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, `No room inventory is configured or active at ${branch.name} for ${service.name}.`, {
        reasonCode: 'NO_INVENTORY_CONFIGURED',
        totalRooms: 0,
        availableCount: 0,
      });
    }

    const candidateResources = resourceId ? operationalResources.filter((r) => Number(r.id) === Number(resourceId)) : operationalResources;
    const [overlapping, existingItems, activeHolds, blocks] = await Promise.all([
      repos.booking.findOverlappingOvernightBookings(
        { tenantId, branchId, checkinDate, checkoutDate, excludeBookingId },
        conn
      ),
      repos.booking.findOverlappingItems
        ? repos.booking.findOverlappingItems({ tenantId, startAt: stayStartUtc, endAt: stayEndUtc, excludeBookingId }, conn)
        : Promise.resolve([]),
      repos.booking.findActiveHolds
        ? repos.booking.findActiveHolds({ tenantId, startAt: stayStartUtc, endAt: stayEndUtc }, conn)
        : Promise.resolve([]),
      repos.resource.listBlocks
        ? repos.resource.listBlocks(tenantId, { branchId, startAt: stayStartUtc, endAt: stayEndUtc }, conn)
        : Promise.resolve([]),
    ]);

    // Branch-level blackout block prevents overnight inventory
    const branchBlocked = (blocks || []).some(
      (b) => b.target_type === 'branch' && Number(b.target_id) === Number(branchId) && intervalsOverlap(stayStartUtc, stayEndUtc, b.start_at, b.end_at)
    );
    if (branchBlocked) {
      throw new BookingError(409, ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE, `${branch.name} is closed/blocked during selected dates.`, {
        reasonCode: 'BRANCH_BLOCKED',
        totalRooms: operationalResources.length,
        availableCount: 0,
      });
    }

    // Check every occupied night for all available room resources
    const availableRooms = [];
    for (const res of candidateResources) {
      const cap = res.sharing_mode === 'exclusive' ? 1 : Number(res.capacity || 1);
      const resourceBlocked = (blocks || []).some(
        (b) => b.target_type === 'resource' && Number(b.target_id) === Number(res.id) && intervalsOverlap(stayStartUtc, stayEndUtc, b.start_at, b.end_at)
      );
      if (resourceBlocked) continue;

      let okAllNights = true;
      for (const night of nights) {
        let usedOnNight = 0;
        const nightStartUtc = localDateTimeToUtc(night, checkInTime, tz);
        const nightEndUtc = localDateTimeToUtc(addDaysToDateStr(night, 1), checkOutTime, tz);

        for (const b of overlapping) {
          if (b.checkin_date <= night && b.checkout_date > night) {
            const usesThisRes = (b.items || []).some((it) =>
              (it.resources || []).some((ra) => Number(ra.resource_id) === Number(res.id))
            );
            if (usesThisRes) {
              usedOnNight += res.sharing_mode === 'exclusive' ? 1 : Number(b.participant_count || 1);
            }
          }
        }
        // Also prevent conflicts with hourly/day-use bookings sharing the same room resource
        for (const it of existingItems || []) {
          if (it.booking_id && overlapping.some((b) => Number(b.id) === Number(it.booking_id))) continue;
          const usesThisRes = (it.resources || []).some((ra) => Number(ra.resource_id) === Number(res.id));
          if (usesThisRes && intervalsOverlap(nightStartUtc, nightEndUtc, it.occupied_start_at || it.start_at, it.occupied_end_at || it.end_at)) {
            usedOnNight += res.sharing_mode === 'exclusive' ? 1 : Number(it.quantity || 1);
          }
        }
        // Also respect active slot holds on this room resource
        for (const h of activeHolds || []) {
          const holdResIds = Array.isArray(h.resource_ids_json)
            ? h.resource_ids_json.map(Number)
            : h.resource_id
            ? [Number(h.resource_id)]
            : [];
          if (holdResIds.includes(Number(res.id)) && intervalsOverlap(nightStartUtc, nightEndUtc, h.occupied_start_at || h.start_at, h.occupied_end_at || h.end_at)) {
            usedOnNight += res.sharing_mode === 'exclusive' ? 1 : Number(h.participant_count || 1);
          }
        }

        const needed = res.sharing_mode === 'exclusive' ? 1 : Math.ceil(totalGuests / reqRooms);
        if (usedOnNight + needed > cap) {
          okAllNights = false;
          break;
        }
      }
      if (okAllNights) {
        availableRooms.push(res);
      }
    }

    if (service.requires_resource && availableRooms.length < reqRooms) {
      throw new BookingError(
        409,
        ERROR_CODES.CONFLICT_SLOT_UNAVAILABLE,
        availableRooms.length === 0
          ? `No ${service.name} rooms are available for ${checkinDate} to ${checkoutDate}.`
          : `Only ${availableRooms.length} of ${reqRooms} requested ${service.name} room(s) are available for ${checkinDate} to ${checkoutDate}.`,
        {
          reasonCode: 'RESOURCE_UNAVAILABLE',
          totalRooms: operationalResources.length,
          availableCount: availableRooms.length,
          requestedRooms: reqRooms,
        }
      );
    }

    const assignedRooms = availableRooms.slice(0, reqRooms);
    return {
      available: true,
      branch,
      service,
      nightsCount: nights.length,
      nights,
      checkInTime: checkInTime.slice(0, 5),
      checkOutTime: checkOutTime.slice(0, 5),
      startAt: stayStartUtc,
      endAt: stayEndUtc,
      resourceId: assignedRooms[0] ? assignedRooms[0].id : null,
      resourceIds: assignedRooms.map((r) => r.id),
      availableRooms: availableRooms.map((r) => ({ id: r.id, code: r.code, name: r.name, capacity: r.capacity })),
      availableCount: availableRooms.length,
      totalRooms: operationalResources.length,
      requestedRooms: reqRooms,
      adults: totalAdults,
      children: totalChildren,
      maxGuestsPerRoom,
      minStayNights: minStay,
      maxStayNights: maxStay,
    };
  }

  async function searchOvernightRoomTypes(
    tenantId,
    { branchId, checkinDate, checkoutDate, adults = 2, children = 0, roomsCount = 1, presetKey = null, now = new Date() },
    conn = null
  ) {
    const branch = await repos.branch.getBranchById(tenantId, branchId, conn);
    if (!branch || !branch.is_active) {
      return {
        branch: null,
        checkinDate,
        checkoutDate,
        nightsCount: 0,
        adults: Number(adults || 1),
        children: Number(children || 0),
        roomsCount: Number(roomsCount || 1),
        roomTypes: [],
        emptyReasonCode: 'INVALID_PROPERTY',
        emptyMessage: 'Selected property is invalid or inactive.',
        suggestion: 'Please choose an active property to search room availability.',
      };
    }

    const nights = enumerateDateRange(checkinDate, checkoutDate);
    if (nights.length < 1) {
      return {
        branch: { id: branch.id, name: branch.name, timezone: branch.timezone, currency: branch.currency },
        checkinDate,
        checkoutDate,
        nightsCount: 0,
        adults: Number(adults || 1),
        children: Number(children || 0),
        roomsCount: Number(roomsCount || 1),
        roomTypes: [],
        emptyReasonCode: 'STAY_RESTRICTION',
        emptyMessage: 'Check-out date must be at least one day after check-in date.',
        suggestion: 'Adjust your check-out date to stay 1 or more nights.',
      };
    }

    const dbSettings = (await repos.core.getSettings?.(tenantId, conn)) || {};
    const extMap = dbSettings.offeringExtensions?.value || {};
    const allServices = await repos.catalog.listServices(tenantId, { branchId, presetKey }, conn);
    const overnightServices = (allServices || []).filter((s) => s.booking_mode === 'overnight' && (!s.status || s.status === 'active'));

    if (overnightServices.length === 0) {
      return {
        branch: { id: branch.id, name: branch.name, timezone: branch.timezone, currency: branch.currency },
        checkinDate,
        checkoutDate,
        nightsCount: nights.length,
        adults: Number(adults || 1),
        children: Number(children || 0),
        roomsCount: Number(roomsCount || 1),
        roomTypes: [],
        emptyReasonCode: 'NO_INVENTORY_CONFIGURED',
        emptyMessage: `No published room types are configured for ${branch.name}.`,
        suggestion: 'Add active room types and link rooms under Room Types & Room Inventory.',
      };
    }

    const results = [];
    for (const svc of overnightServices) {
      const ext = extMap[String(svc.id)] || {};
      const baseOccupancy = Math.max(1, Number(ext.base_occupancy || 2));
      const maxAdults = ext.max_adults != null ? Math.max(1, Number(ext.max_adults)) : Math.max(1, Number(svc.max_capacity || 4));
      const maxChildren = ext.max_children != null ? Math.max(0, Number(ext.max_children)) : 0;
      const maxGuests = ext.max_adults != null ? maxAdults + maxChildren : Math.max(1, Number(svc.max_capacity || maxAdults));
      const rawPrice = svc.price_minor != null ? Number(svc.price_minor) : NaN;
      const pricingAvailable = Number.isFinite(rawPrice) && rawPrice >= 0;
      const priceMinor = pricingAvailable ? rawPrice : null;
      const baseInfo = {
        serviceId: svc.id,
        code: svc.code,
        name: svc.name,
        description: svc.description,
        imageUrl: svc.image_url,
        categoryId: svc.category_id,
        categoryName: svc.category_name || null,
        priceMinor,
        nightlyRateMinor: priceMinor,
        pricingAvailable,
        weekendPriceMinor: ext.weekend_price_minor != null ? Number(ext.weekend_price_minor) : null,
        extraGuestFeeMinor: ext.extra_guest_fee_minor != null ? Number(ext.extra_guest_fee_minor) : 0,
        currency: svc.currency || branch.currency || 'USD',
        baseOccupancy,
        maxAdults,
        maxChildren,
        maxGuests,
        maxAdultsPerRoom: maxAdults,
        maxChildrenPerRoom: maxChildren,
        maxGuestsPerRoom: maxGuests,
        totalCapacityForRooms: maxGuests * Math.max(1, Number(roomsCount || 1)),
        bedConfiguration: ext.bed_configuration || null,
        roomSizeSqm: ext.room_size_sqm ?? null,
        amenities: Array.isArray(ext.amenities) ? ext.amenities : [],
        checkInTime: String(ext.check_in_time || branch.check_in_time || '15:00').slice(0, 5),
        checkOutTime: String(ext.check_out_time || branch.check_out_time || '11:00').slice(0, 5),
        minStayNights: ext.min_stay_nights != null ? Number(ext.min_stay_nights) : 1,
        maxStayNights: ext.max_stay_nights != null ? Number(ext.max_stay_nights) : null,
        variants: svc.variants || [],
        addons: svc.addons || [],
      };
      try {
        const avail = await checkOvernightAvailability(
          tenantId,
          { branchId, serviceId: svc.id, checkinDate, checkoutDate, adults, children, roomsCount, now },
          conn
        );
        results.push({
          ...baseInfo,
          available: true,
          reasonCode: null,
          reasonMessage: null,
          reason: null,
          availableCount: avail.availableCount,
          totalRooms: avail.totalRooms,
          availableRooms: avail.availableRooms,
          suggestedResourceIds: avail.resourceIds,
          nightsCount: avail.nightsCount,
        });
      } catch (err) {
        results.push({
          ...baseInfo,
          available: false,
          reasonCode: err?.details?.reasonCode || 'RESOURCE_UNAVAILABLE',
          reasonMessage: err?.message || 'Unavailable for selected dates.',
          reason: err?.message || 'Unavailable for selected dates.',
          availableCount: err?.details?.availableCount ?? 0,
          totalRooms: err?.details?.totalRooms ?? 0,
          availableRooms: [],
          suggestedResourceIds: [],
          nightsCount: nights.length,
        });
      }
    }

    const availableList = results.filter((r) => r.available);
    let emptyReasonCode = null;
    let emptyMessage = null;
    let suggestion = null;
    if (availableList.length === 0) {
      const codes = new Set(results.map((r) => r.reasonCode));
      if (codes.size === 1 && codes.has('NO_INVENTORY_CONFIGURED')) {
        emptyReasonCode = 'NO_INVENTORY_CONFIGURED';
        emptyMessage = `Room types exist for ${branch.name}, but no active room units are linked yet.`;
        suggestion = 'Assign physical rooms to these room types in Room Inventory.';
      } else if (codes.has('BRANCH_BLOCKED')) {
        emptyReasonCode = 'BRANCH_BLOCKED';
        emptyMessage = `${branch.name} is closed or blocked during these dates.`;
        suggestion = 'Choose different stay dates or another property.';
      } else if (codes.has('OUTSIDE_BOOKING_WINDOW')) {
        emptyReasonCode = 'OUTSIDE_BOOKING_WINDOW';
        emptyMessage = results.find((r) => r.reasonCode === 'OUTSIDE_BOOKING_WINDOW')?.reasonMessage || 'Selected dates are outside the booking window.';
        suggestion = 'Choose dates within the allowed reservation window.';
      } else if (results.every((r) => r.reasonCode === 'OCCUPANCY_EXCEEDED')) {
        emptyReasonCode = 'OCCUPANCY_EXCEEDED';
        emptyMessage = 'Selected guest count exceeds the occupancy limit of every room type for the requested number of rooms.';
        suggestion = 'Increase the number of rooms or reduce guests per room.';
      } else if (results.every((r) => r.reasonCode === 'STAY_RESTRICTION')) {
        emptyReasonCode = 'STAY_RESTRICTION';
        emptyMessage = results[0]?.reasonMessage || 'Selected stay length does not meet room stay restrictions.';
        suggestion = 'Adjust your check-in or check-out date to meet the minimum/maximum night requirement.';
      } else {
        emptyReasonCode = 'RESOURCE_UNAVAILABLE';
        emptyMessage = `No rooms are available at ${branch.name} from ${checkinDate} to ${checkoutDate}.`;
        suggestion = 'Try adjusting your stay dates, reducing room count, or switching to another property.';
      }
    }

    return {
      branch: { id: branch.id, name: branch.name, timezone: branch.timezone, currency: branch.currency },
      checkinDate,
      checkoutDate,
      nightsCount: nights.length,
      adults: Number(adults || 1),
      children: Number(children || 0),
      roomsCount: Number(roomsCount || 1),
      availableRoomTypeCount: availableList.length,
      roomTypes: results,
      emptyReasonCode,
      emptyMessage,
      suggestion,
    };
  }

  async function discoverAvailability(
    tenantId,
    { branchId, date, targetTime = null, partySize = 1, staffId = null, presetKey = null },
    conn = null
  ) {
    const services = await repos.catalog.listServices(tenantId, { branchId, presetKey }, conn);
    const results = [];
    for (const svc of services) {
      if (svc.booking_mode === 'overnight' || svc.booking_mode === 'group') continue;
      try {
        const slots = await getAvailableSlots(
          tenantId,
          { branchId, serviceId: svc.id, date, staffId, partySize },
          conn
        );
        const matchingSlots = targetTime
          ? slots.filter((s) => s.localTime === targetTime || s.localTime.startsWith(targetTime))
          : slots;
        if (matchingSlots.length > 0) {
          results.push({
            service: {
              id: svc.id,
              name: svc.name,
              category_name: svc.category_name,
              duration_minutes: svc.duration_minutes,
              effective_price_minor: svc.effective_price_minor ?? svc.price_minor,
              currency: svc.currency,
            },
            availableCount: matchingSlots.length,
            firstSlot: matchingSlots[0],
            slots: matchingSlots.slice(0, 6),
          });
        }
      } catch {
        // skip services unavailable for the queried date
      }
    }
    return results;
  }

  async function diagnoseAvailability(
    tenantId,
    { branchId, serviceId, date, startAt = null, staffId = null, resourceId = null, partySize = 1, customerEmail = null, now = new Date() },
    conn = null
  ) {
    const reasons = [];
    const alternatives = [];

    const branch = await repos.branch.getBranchById(tenantId, branchId, conn);
    if (!branch || !branch.is_active) {
      return {
        available: false,
        reasons: [{ code: 'LOCATION_INACTIVE', message: 'Selected location is inactive or unavailable.' }],
        alternatives: [],
      };
    }
    const service = await repos.catalog.getServiceById(tenantId, serviceId, conn);
    if (!service || service.status !== 'active') {
      return {
        available: false,
        reasons: [{ code: 'SERVICE_UNAVAILABLE', message: 'Selected service is inactive or archived.' }],
        alternatives: [],
      };
    }

    const tz = branch.timezone || settings.timezone || 'UTC';
    const policy = (await repos.core.resolvePolicy(tenantId, { branchId, serviceId }, conn)) || {
      min_notice_minutes: settings.minNoticeMinutes ?? 60,
      max_advance_days: settings.maxAdvanceDays ?? 90,
      slot_interval_minutes: settings.slotIntervalMinutes ?? 30,
    };
    const holidays = await repos.branch.listHolidays(tenantId, { branchId, fromDate: date, toDate: date }, conn);
    const branchWindows = buildOperatingWindowsForDate(branch, holidays, date);
    if (!branchWindows.length) {
      reasons.push({ code: 'BUSINESS_CLOSED', message: 'Location is closed on the selected date (holiday or outside operating days).' });
    }

    const dayStart = localDateTimeToUtc(date, '00:00:00', tz);
    const dayEnd = new Date(dayStart.getTime() + 36 * 3600000);
    const [existingItems, activeHolds, blocks, branchStaff, allBranchResources] = await Promise.all([
      repos.booking.findOverlappingItems({ tenantId, startAt: dayStart, endAt: dayEnd }, conn),
      repos.booking.findActiveHolds({ tenantId, startAt: dayStart, endAt: dayEnd }, conn),
      repos.resource.listBlocks(tenantId, { branchId, startAt: dayStart, endAt: dayEnd }, conn),
      features['staff-scheduling'] && service.requires_staff
        ? repos.staff.listStaff(tenantId, { branchId, activeOnly: true }, conn)
        : Promise.resolve([]),
      features['resource-management'] && service.requires_resource
        ? repos.resource.listResources(tenantId, { branchId, serviceId, activeOnly: true }, conn)
        : Promise.resolve([]),
    ]);

    const qualifiedStaff = branchStaff.filter((st) =>
      evaluateStaffServiceEligibility(st, service, { branchId }).eligible
    );

    if (staffId && features['staff-scheduling'] && service.requires_staff) {
      const chosen = branchStaff.find((s) => Number(s.id) === Number(staffId));
      if (!chosen) {
        reasons.push({ code: 'PROVIDER_UNAVAILABLE', message: 'Selected provider is not assigned to this location or is inactive.' });
      } else if (!qualifiedStaff.some((q) => Number(q.id) === Number(staffId))) {
        reasons.push({ code: 'PROVIDER_NOT_QUALIFIED', message: `${chosen.display_name} is not qualified or is excluded from ${service.name}.` });
      }
    }

    if (features['staff-scheduling'] && service.requires_staff && qualifiedStaff.length === 0) {
      reasons.push({ code: 'NO_QUALIFIED_PROVIDER', message: `No active providers at this location are qualified for ${service.name}.` });
    }

    if (features['resource-management'] && service.requires_resource && allBranchResources.length === 0) {
      reasons.push({ code: 'RESOURCE_UNAVAILABLE', message: `No compatible resources are active at this location for ${service.name}.` });
    }

    if (startAt) {
      const occ = computeOccupancyWindow(service, startAt);
      const minNoticeMs = Number(policy.min_notice_minutes || 0) * 60000;
      if (occ.startAt.getTime() < now.getTime() + minNoticeMs) {
        reasons.push({
          code: 'MIN_NOTICE_NOT_MET',
          message: `Requires at least ${policy.min_notice_minutes || 0} minutes advance notice.`,
        });
      }
      const fitsBranch = branchWindows.some((w) => occ.startAt.getTime() >= w.startUtc.getTime() && occ.endAt.getTime() <= w.endUtc.getTime());
      if (branchWindows.length && !fitsBranch) {
        reasons.push({ code: 'INSUFFICIENT_TIME', message: 'Selected time extends beyond closing hours.' });
      }
      if (customerEmail) {
        const custConflict = existingItems.some(
          (i) =>
            String(i.customer_email || '').toLowerCase() === String(customerEmail).toLowerCase() &&
            intervalsOverlap(occ.startAt, occ.endAt, i.start_at, i.end_at)
        );
        if (custConflict) {
          reasons.push({ code: 'CUSTOMER_CONFLICT', message: 'Customer already has an overlapping booking at this time.' });
        }
      }
      if (staffId && qualifiedStaff.some((q) => Number(q.id) === Number(staffId))) {
        const st = qualifiedStaff.find((q) => Number(q.id) === Number(staffId));
        const ok = isStaffMemberAvailable({
          staffMember: st,
          branch,
          dateStr: date,
          tz,
          startAt: occ.startAt,
          endAt: occ.endAt,
          occupiedStartAt: occ.occupiedStartAt,
          occupiedEndAt: occ.occupiedEndAt,
          existingItems,
          activeHolds,
          blocks,
        });
        if (!ok) {
          reasons.push({ code: 'PROVIDER_UNAVAILABLE', message: `${st.display_name} is booked, on break, or on leave at this time.` });
        }
      }
      if (resourceId && allBranchResources.length) {
        const res = allBranchResources.find((r) => Number(r.id) === Number(resourceId));
        if (
          !res ||
          !isResourceAvailable({
            resource: res,
            occupiedStartAt: occ.occupiedStartAt,
            occupiedEndAt: occ.occupiedEndAt,
            partySize,
            existingItems,
            activeHolds,
            blocks,
          })
        ) {
          reasons.push({ code: 'RESOURCE_UNAVAILABLE', message: 'Selected resource is occupied, blocked, or lacks capacity.' });
        }
      }
    }

    const slots = await getAvailableSlots(tenantId, { branchId, serviceId, date, staffId, resourceId, partySize, now }, conn).catch(() => []);
    if (slots.length === 0 && reasons.length === 0) {
      reasons.push({ code: 'FULLY_BOOKED', message: 'All eligible provider and resource slots are booked for this date.' });
    }
    if (slots.length === 0) {
      // Offer alternative provider or next day recommendations
      if (staffId) {
        const anyProviderSlots = await getAvailableSlots(tenantId, { branchId, serviceId, date, staffId: null, resourceId, partySize, now }, conn).catch(() => []);
        if (anyProviderSlots.length > 0) {
          alternatives.push({
            type: 'alternative_provider',
            label: `Try another qualified provider on ${date}`,
            slot: anyProviderSlots[0],
            count: anyProviderSlots.length,
          });
        }
      }
      for (let offset = 1; offset <= 3; offset += 1) {
        const nextDate = addDaysToDateStr(date, offset);
        const nextSlots = await getAvailableSlots(tenantId, { branchId, serviceId, date: nextDate, staffId: null, resourceId: null, partySize, now }, conn).catch(() => []);
        if (nextSlots.length > 0) {
          alternatives.push({
            type: 'next_date',
            label: `${nextSlots.length} open slot(s) on ${nextDate}`,
            date: nextDate,
            slot: nextSlots[0],
            count: nextSlots.length,
          });
          break;
        }
      }
    }

    return {
      available: startAt ? reasons.length === 0 : slots.length > 0,
      slotCount: slots.length,
      reasons,
      alternatives,
      policy: {
        slotIntervalMinutes: Number(policy.slot_interval_minutes || settings.slotIntervalMinutes || 30),
        minNoticeMinutes: Number(policy.min_notice_minutes ?? settings.minNoticeMinutes ?? 60),
        maxAdvanceDays: Number(policy.max_advance_days ?? settings.maxAdvanceDays ?? 90),
      },
    };
  }

  /**
   * Authoritative Multi-Service & Multi-Professional Sequential ("Together") Schedule Finder.
   * Each professional only needs to be available for their OWN assigned service interval,
   * NOT the entire combined visit duration. Supports "Any Available" per item.
   */
  async function findTogetherSchedules(
    tenantId,
    {
      branchId,
      date,
      items = [],
      partySize = 1,
      excludeHoldToken = null,
      excludeBookingId = null,
      now = new Date(),
    },
    conn = null
  ) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const branch = await repos.branch.getBranchById(tenantId, branchId, conn);
    if (!branch || !branch.is_active) {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Branch not found or inactive.');
    }
    const tz = branch.timezone || settings.timezone || 'UTC';
    const firstSvcId = Number(items[0].serviceId);
    const policy = (await repos.core.resolvePolicy(tenantId, { branchId, serviceId: firstSvcId }, conn)) || {
      min_notice_minutes: settings.minNoticeMinutes ?? 60,
      max_advance_days: settings.maxAdvanceDays ?? 90,
      slot_interval_minutes: settings.slotIntervalMinutes ?? 15,
    };
    const intervalMin = Math.max(5, Number(policy.slot_interval_minutes || 15));
    const minNoticeMs = Number(policy.min_notice_minutes || 0) * 60000;
    const maxAdvanceMs = Number(policy.max_advance_days || 90) * 86400000;
    const earliestNoticeUtc = new Date(now.getTime() + minNoticeMs);
    const latestAdvanceUtc = new Date(now.getTime() + maxAdvanceMs);

    const holidays = await repos.branch.listHolidays(tenantId, { branchId, fromDate: date, toDate: date }, conn);
    const branchWindows = buildOperatingWindowsForDate(branch, holidays, date);
    if (!branchWindows.length) return [];

    const dayStart = localDateTimeToUtc(date, '00:00:00', tz);
    const dayEnd = new Date(dayStart.getTime() + 36 * 3600000);

    const [existingItems, activeHolds, blocks] = await Promise.all([
      repos.booking.findOverlappingItems({ tenantId, startAt: dayStart, endAt: dayEnd, excludeBookingId }, conn),
      repos.booking.findActiveHolds({ tenantId, startAt: dayStart, endAt: dayEnd, excludeHoldToken }, conn),
      repos.resource.listBlocks(tenantId, { branchId, startAt: dayStart, endAt: dayEnd }, conn),
    ]);

    const prepared = [];
    for (const raw of items) {
      const svc = await repos.catalog.getServiceById(tenantId, raw.serviceId, conn);
      if (!svc || svc.status !== 'active') return [];
      const [itemStaff, itemResources] = await Promise.all([
        features['staff-scheduling'] && svc.requires_staff
          ? repos.staff.listStaff(tenantId, { branchId, serviceId: svc.id, activeOnly: true }, conn)
          : Promise.resolve([]),
        features['resource-management'] && svc.requires_resource
          ? repos.resource.listResources(tenantId, { branchId, serviceId: svc.id, activeOnly: true }, conn)
          : Promise.resolve([]),
      ]);
      const requestedStaffId = raw.staffId ? Number(raw.staffId) : null;
      const candidateStaff = requestedStaffId
        ? itemStaff.filter((s) => Number(s.id) === requestedStaffId)
        : itemStaff;
      const requestedResId = raw.resourceId ? Number(raw.resourceId) : null;
      const candidateResources = requestedResId
        ? itemResources.filter((r) => Number(r.id) === requestedResId)
        : itemResources;
      if (features['staff-scheduling'] && svc.requires_staff && candidateStaff.length === 0) return [];
      if (features['resource-management'] && svc.requires_resource && candidateResources.length === 0) return [];
      prepared.push({
        service: svc,
        requestedStaffId,
        candidateStaff,
        candidateResources,
        extraDurationMinutes: Number(raw.extraDurationMinutes || 0),
        travelBufferMinutes: Number(raw.travelBufferMinutes || 0),
      });
    }

    const totalVisitMinutes = prepared.reduce(
      (sum, p) => sum + Math.max(5, Number(p.service.duration_minutes || 30) + p.extraDurationMinutes),
      0
    );

    const schedules = [];
    for (const win of branchWindows) {
      let cursorMs = win.startUtc.getTime();
      while (cursorMs + totalVisitMinutes * 60000 <= win.endUtc.getTime()) {
        if (cursorMs >= earliestNoticeUtc.getTime() && cursorMs <= latestAdvanceUtc.getTime()) {
          let seqCursorMs = cursorMs;
          let validChain = true;
          const assignments = [];
          const tempExisting = [...existingItems];

          for (const p of prepared) {
            const occ = computeOccupancyWindow(p.service, seqCursorMs, p.extraDurationMinutes, {
              travelBufferMinutes: p.travelBufferMinutes,
            });
            if (occ.endAt.getTime() > win.endUtc.getTime()) {
              validChain = false;
              break;
            }
            const branchBlocked = blocks.some(
              (b) =>
                b.target_type === 'branch' &&
                Number(b.target_id) === Number(branchId) &&
                intervalsOverlap(occ.occupiedStartAt, occ.occupiedEndAt, b.start_at, b.end_at)
            );
            if (branchBlocked) {
              validChain = false;
              break;
            }

            let chosenStaff = null;
            if (features['staff-scheduling'] && p.service.requires_staff) {
              const availStaff = p.candidateStaff.filter((st) =>
                isStaffMemberAvailable({
                  staffMember: st,
                  branch,
                  dateStr: date,
                  tz,
                  startAt: occ.startAt,
                  endAt: occ.endAt,
                  occupiedStartAt: occ.occupiedStartAt,
                  occupiedEndAt: occ.occupiedEndAt,
                  existingItems: tempExisting,
                  activeHolds,
                  blocks,
                })
              );
              chosenStaff = selectStaffByStrategy(availStaff, {
                preferredStaffId: p.requestedStaffId,
                existingItems: tempExisting,
              });
              if (!chosenStaff) {
                validChain = false;
                break;
              }
            }

            let chosenRes = null;
            if (features['resource-management'] && p.service.requires_resource) {
              chosenRes = p.candidateResources.find((res) =>
                isResourceAvailable({
                  resource: res,
                  occupiedStartAt: occ.occupiedStartAt,
                  occupiedEndAt: occ.occupiedEndAt,
                  partySize,
                  existingItems: tempExisting,
                  activeHolds,
                  blocks,
                })
              );
              if (!chosenRes) {
                validChain = false;
                break;
              }
            }

            const zStart = getZonedParts(occ.startAt, tz);
            const zEnd = getZonedParts(occ.endAt, tz);
            assignments.push({
              serviceId: p.service.id,
              serviceName: p.service.name,
              durationMinutes: occ.durationMinutes,
              startAt: occ.startAt.toISOString(),
              endAt: occ.endAt.toISOString(),
              localTime: zStart.timeStr,
              localEndTime: zEnd.timeStr,
              staffId: chosenStaff ? chosenStaff.id : null,
              staffName: chosenStaff ? chosenStaff.display_name : null,
              resourceId: chosenRes ? chosenRes.id : null,
              resourceName: chosenRes ? chosenRes.name : null,
              autoAssigned: !p.requestedStaffId && Boolean(chosenStaff),
            });

            // Reserve temporarily in-chain so the SAME provider/resource isn't double-booked
            // within the same customer's sequential visit if overlapping cleanup buffers exist
            tempExisting.push({
              staff_id: chosenStaff ? chosenStaff.id : null,
              start_at: occ.startAt.toISOString(),
              end_at: occ.endAt.toISOString(),
              occupied_start_at: occ.occupiedStartAt.toISOString(),
              occupied_end_at: occ.occupiedEndAt.toISOString(),
              resources: chosenRes
                ? [
                    {
                      resource_id: chosenRes.id,
                      quantity: partySize,
                      occupied_start_at: occ.occupiedStartAt.toISOString(),
                      occupied_end_at: occ.occupiedEndAt.toISOString(),
                    },
                  ]
                : [],
            });

            seqCursorMs = occ.endAt.getTime();
          }

          if (validChain && assignments.length === prepared.length) {
            const first = assignments[0];
            const last = assignments[assignments.length - 1];
            schedules.push({
              startAt: first.startAt,
              endAt: last.endAt,
              localDate: date,
              localTime: first.localTime,
              localEndTime: last.localEndTime,
              totalDurationMinutes: totalVisitMinutes,
              staffId: first.staffId,
              staffName: first.staffName,
              resourceId: first.resourceId,
              assignments,
            });
          }
        }
        cursorMs += intervalMin * 60000;
      }
    }

    return schedules;
  }

  /**
   * Returns real per-date availability status for an entire visible month using the
   * exact same authoritative availability engine used at checkout.
   */
  async function getCalendarAvailability(
    tenantId,
    {
      branchId,
      month, // YYYY-MM
      items = [],
      partySize = 1,
      excludeHoldToken = null,
      now = new Date(),
    },
    conn = null
  ) {
    const branch = await repos.branch.getBranchById(tenantId, branchId, conn);
    if (!branch || !branch.is_active) {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Branch not found or inactive.');
    }
    const tz = branch.timezone || settings.timezone || 'UTC';
    const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
    if (!match) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'month must be in YYYY-MM format.');
    }
    const year = Number(match[1]);
    const mon = Number(match[2]);
    const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
    const firstSvcId = items[0]?.serviceId ? Number(items[0].serviceId) : null;
    const policy = (firstSvcId && (await repos.core.resolvePolicy(tenantId, { branchId, serviceId: firstSvcId }, conn))) || {
      max_advance_days: settings.maxAdvanceDays ?? 90,
    };
    const todayStr = getZonedParts(now, tz).dateStr;
    const maxDateStr = addDaysToDateStr(todayStr, Number(policy.max_advance_days || 90));
    const fromDate = `${match[1]}-${match[2]}-01`;
    const toDate = `${match[1]}-${match[2]}-${String(daysInMonth).padStart(2, '0')}`;
    const holidays = await repos.branch.listHolidays(tenantId, { branchId, fromDate, toDate }, conn);

    const days = {};
    let nextAvailableDate = null;
    let earliestSlot = null;

    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateStr = `${match[1]}-${match[2]}-${String(d).padStart(2, '0')}`;
      if (dateStr < todayStr) {
        days[dateStr] = { status: 'past', slotCount: 0 };
        continue;
      }
      if (dateStr > maxDateStr) {
        days[dateStr] = { status: 'out_of_window', slotCount: 0 };
        continue;
      }
      const windows = buildOperatingWindowsForDate(branch, holidays, dateStr);
      if (!windows.length) {
        days[dateStr] = { status: 'closed', slotCount: 0 };
        continue;
      }
      if (items.length === 0) {
        days[dateStr] = { status: 'available', slotCount: 1 };
        if (!nextAvailableDate) nextAvailableDate = dateStr;
        continue;
      }

      const daySlots =
        items.length > 1
          ? await findTogetherSchedules(tenantId, { branchId, date: dateStr, items, partySize, excludeHoldToken, now }, conn)
          : await getAvailableSlots(
              tenantId,
              {
                branchId,
                serviceId: items[0].serviceId,
                date: dateStr,
                staffId: items[0].staffId || null,
                resourceId: items[0].resourceId || null,
                extraDurationMinutes: Number(items[0].extraDurationMinutes || 0),
                partySize,
                excludeHoldToken,
                now,
              },
              conn
            );
      const count = daySlots.length;
      const status = count === 0 ? 'booked' : count <= 3 ? 'limited' : 'available';
      days[dateStr] = { status, slotCount: count, firstSlot: daySlots[0] || null };
      if (!nextAvailableDate && count > 0) {
        nextAvailableDate = dateStr;
        earliestSlot = daySlots[0];
      }
    }

    return {
      month,
      timezone: tz,
      today: todayStr,
      maxDate: maxDateStr,
      days,
      nextAvailableDate,
      earliestSlot,
    };
  }

  return {
    computeOccupancyWindow,
    getAvailableSlots,
    findTogetherSchedules,
    getCalendarAvailability,
    validateExactWindow,
    checkOvernightAvailability,
    searchOvernightRoomTypes,
    discoverAvailability,
    diagnoseAvailability,
  };
}
