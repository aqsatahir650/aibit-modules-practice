import { addDaysToDateStr, getZonedParts, localDateTimeToUtc } from '../utils/timezone.js';
import { BookingError, ERROR_CODES } from '../config/errorCodes.js';

const MAX_BOUNDED_OCCURRENCES = 52;

export function createRecurringService({ repos, bookingService, availabilityService }) {
  function generateOccurrenceDates({ startDate, endDate = null, frequency, intervalValue = 1, weekdays = [], maxOccurrences = 12 }) {
    const cap = Math.min(MAX_BOUNDED_OCCURRENCES, Math.max(1, Number(maxOccurrences || 12)));
    const step = Math.max(1, Number(intervalValue || 1));
    const dates = [];
    let cursor = startDate;
    let guard = 0;

    while (dates.length < cap && guard < 400) {
      if (endDate && cursor > endDate) break;
      if (frequency === 'daily') {
        dates.push(cursor);
        cursor = addDaysToDateStr(cursor, step);
      } else if (frequency === 'weekly') {
        dates.push(cursor);
        cursor = addDaysToDateStr(cursor, 7 * step);
      } else if (frequency === 'weekdays') {
        const dow = new Date(`${cursor}T12:00:00Z`).getUTCDay();
        const allowed = Array.isArray(weekdays) && weekdays.length ? weekdays.map(Number) : [1, 2, 3, 4, 5];
        if (allowed.includes(dow)) dates.push(cursor);
        cursor = addDaysToDateStr(cursor, 1);
      } else if (frequency === 'monthly') {
        dates.push(cursor);
        const [y, m, d] = cursor.split('-').map(Number);
        const nextMonth = new Date(Date.UTC(y, m - 1 + step, d));
        cursor = nextMonth.toISOString().slice(0, 10);
      } else {
        dates.push(cursor);
        cursor = addDaysToDateStr(cursor, step);
      }
      guard += 1;
    }
    return dates;
  }

  async function createRecurringSeries(tenantId, payload, authContext) {
    const branch = await repos.branch.getBranchById(tenantId, payload.branchId);
    if (!branch) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Branch not found.');
    const tz = branch.timezone || 'UTC';
    const firstStart = new Date(payload.startAt);
    const localFirst = getZonedParts(firstStart, tz);

    const dates = generateOccurrenceDates({
      startDate: localFirst.dateStr,
      endDate: payload.endDate || null,
      frequency: payload.frequency || 'weekly',
      intervalValue: payload.intervalValue || 1,
      weekdays: payload.weekdays || [],
      maxOccurrences: payload.maxOccurrences || 6,
    });

    const ruleId = await repos.recurring.createRule({
      tenant_id: tenantId,
      branch_id: payload.branchId,
      external_customer_id: authContext.customerId || null,
      frequency: payload.frequency || 'weekly',
      interval_value: payload.intervalValue || 1,
      weekdays_json: payload.weekdays || [],
      start_date: localFirst.dateStr,
      end_date: payload.endDate || null,
      max_occurrences: dates.length,
    });

    const createdBookings = [];
    const conflicts = [];

    for (let idx = 0; idx < dates.length; idx += 1) {
      const occStart = localDateTimeToUtc(dates[idx], `${localFirst.timeStr}:00`, tz);
      try {
        await availabilityService.validateExactWindow(tenantId, {
          branchId: payload.branchId,
          serviceId: payload.serviceId,
          startAt: occStart,
          staffId: payload.staffId || null,
          resourceIds: payload.resourceIds || [],
        });

        const res = await bookingService.createBooking(
          tenantId,
          {
            ...payload,
            startAt: occStart.toISOString(),
            recurrenceRuleId: ruleId,
            source: 'recurring',
          },
          authContext
        );
        await repos.recurring.addOccurrence({
          recurrence_rule_id: ruleId,
          occurrence_index: idx + 1,
          booking_id: res.booking.id,
          scheduled_start_at: occStart,
          scheduled_end_at: res.booking.end_at,
          status: 'scheduled',
        });
        createdBookings.push(res.booking);
      } catch (err) {
        await repos.recurring.addOccurrence({
          recurrence_rule_id: ruleId,
          occurrence_index: idx + 1,
          booking_id: null,
          scheduled_start_at: occStart,
          scheduled_end_at: occStart,
          status: 'conflict',
          conflict_reason: err.message,
        });
        conflicts.push({ occurrenceIndex: idx + 1, date: dates[idx], reason: err.message });
      }
    }

    return { ruleId, createdBookings, conflicts };
  }

  async function cancelSeriesScope(tenantId, ruleId, { scope = 'entire_series', occurrenceIndex = 1, reason = 'Series cancelled', authContext }) {
    const rule = await repos.recurring.getRuleWithOccurrences(tenantId, ruleId);
    if (!rule) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Recurrence series not found.');

    const targets = rule.occurrences.filter((occ) => {
      if (occ.status !== 'scheduled' || !occ.booking_id) return false;
      if (scope === 'single') return Number(occ.occurrence_index) === Number(occurrenceIndex);
      if (scope === 'this_and_future') return Number(occ.occurrence_index) >= Number(occurrenceIndex);
      return true;
    });

    for (const occ of targets) {
      await bookingService.cancelBooking(tenantId, occ.booking_id, {
        actorUserId: authContext.actorUserId,
        actorRole: authContext.actorRole,
        reason,
      });
      await repos.recurring.updateOccurrenceStatus(occ.id, 'cancelled');
    }

    if (scope === 'entire_series') {
      await repos.recurring.updateRuleStatus(ruleId, 'cancelled');
    }

    return { ruleId, cancelledCount: targets.length };
  }

  return { createRecurringSeries, cancelSeriesScope };
}
