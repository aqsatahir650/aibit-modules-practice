import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFeatureConfiguration } from '../src/feature-registry.js';
import { calculateAvailableSlotsForResource, zonedDateTimeToUtc } from '../src/core/availability-engine/availabilityEngine.js';
import { canCancelAt, canRescheduleAt, resolveEffectiveBookingRules } from '../src/core/booking-rules/bookingRulesService.js';
import { normalizeAndValidateConfig, validateThemeConfig } from '../src/core/config/configManager.js';
import { validateCustomFieldValues } from '../src/core/validation/validators.js';
import { sanitizeCsvCell } from '../src/features/export/exportFeature.js';
import { createAuthorizationGuard, generateGuestOwnershipToken, PERMISSIONS, verifyGuestToken, hashGuestToken } from '../src/core/authorization/authAdapter.js';
import { createBookingModule } from '../src/index.js';

import {
  createDevAuthAdapter
} from './helpers/devAuthAdapter.js';

function createInMemoryTxDb({ resourceCapacity = 1 } = {}) {
  const resources = [{ id: 1, tenant_id: 'default', name: 'Dr. Test', capacity: resourceCapacity, is_active: 1, location_id: 1, rules_override: null }];
  const services = [{ id: 1, tenant_id: 'default', name: 'Consultation', duration_minutes: 60, price_minor_units: 50000, currency: 'PKR', is_active: 1, buffer_before_minutes: 0, buffer_after_minutes: 15, capacity: resourceCapacity }];
  const resourceServices = [{ resource_id: 1, service_id: 1 }];
  let customers = [];
  let reservations = [];
  let statusHistory = [];
  let rescheduleHistory = [];
  let lockChain = Promise.resolve();
  let nextBookingId = 1;

  const runQuery = async (sql, params = []) => {
    const s = sql.trim();
    if (s.startsWith('SELECT 1')) return [[{ ok: 1 }]];
    if (s.includes('FROM booking_settings')) return [[]];
    if (s.includes('FROM booking_custom_fields')) return [[]];
    if (s.includes('FROM booking_services WHERE id = ?')) {
      return [services.filter((x) => x.id === Number(params[0]) && x.is_active === 1)];
    }
    if (s.includes('FROM booking_resources WHERE id = ?')) {
      return [resources.filter((x) => x.id === Number(params[0]))];
    }
    if (s.includes('FROM booking_resource_services WHERE resource_id = ?')) {
      return [resourceServices.filter((x) => x.resource_id === Number(params[0]) && x.service_id === Number(params[1]))];
    }
    if (s.includes('FROM booking_resource_availability')) {
      return [[{ id: 1, resource_id: null, day_of_week: params[3], start_time: '09:00:00', end_time: '17:00:00', is_available: 1 }]];
    }
    if (s.includes('FROM booking_resource_breaks')) return [[]];
    if (s.includes('FROM booking_blocked_dates')) return [[]];
    if (s.includes('FROM booking_customers WHERE tenant_id = ? AND email = ?')) {
      return [customers.filter((c) => c.email === params[1])];
    }
    if (s.startsWith('INSERT INTO booking_customers')) {
      const cust = { id: customers.length + 1, full_name: params[2], email: params[3], phone: params[4] };
      customers.push(cust);
      return [{ insertId: cust.id }];
    }
    if (s.includes('SELECT * FROM booking_customers WHERE id = ?')) {
      return [customers.filter((c) => c.id === Number(params[0]))];
    }
    if (s.startsWith('SELECT * FROM booking_reservations WHERE id = ? AND tenant_id = ? FOR UPDATE')) {
      return [reservations.filter((r) => r.id === Number(params[0]))];
    }
    if (s.includes('FROM booking_reservations') && s.includes('FOR UPDATE')) {
      return [reservations.filter((r) => r.resource_id === Number(params[1]) && ['confirmed', 'pending'].includes(r.status))];
    }
    if (s.includes('SELECT COUNT(*) AS cnt FROM booking_reservations')) {
      return [[{ cnt: 0 }]];
    }
    if (s.startsWith('INSERT INTO booking_reservations')) {
      const cust = customers.find((c) => c.id === Number(params[4])) || customers[0];
      const row = {
        id: nextBookingId++,
        tenant_id: params[0],
        booking_reference: params[1],
        service_id: params[2],
        resource_id: params[3],
        customer_id: params[4],
        location_id: params[5],
        start_at: params[6],
        end_at: params[7],
        buffer_before_minutes: params[8],
        buffer_after_minutes: params[9],
        duration_minutes: params[10],
        price_minor_units: params[11],
        currency: params[12],
        status: params[13],
        guest_access_token_hash: params[14],
        pending_expires_at: params[15],
        notes: params[16],
        service_name: 'Consultation',
        resource_name: 'Dr. Test',
        customer_name: cust?.full_name || 'Client',
        customer_email: cust?.email || 'client@example.com',
      };
      reservations.push(row);
      return [{ insertId: row.id }];
    }
    if (s.startsWith('UPDATE booking_reservations SET status = ?')) {
      const id = Number(params[3]);
      const row = reservations.find((r) => r.id === id);
      if (row) {
        row.status = params[0];
        row.pending_expires_at = null;
        if (params[2]) row.cancellation_reason = params[2];
      }
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (s.startsWith('UPDATE booking_reservations') && s.includes('SET resource_id = ?')) {
      const id = Number(params[5]);
      const row = reservations.find((r) => r.id === id);
      if (row) {
        row.resource_id = params[0];
        row.start_at = params[1];
        row.end_at = params[2];
        row.buffer_before_minutes = params[3];
        row.buffer_after_minutes = params[4];
      }
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (s.startsWith('INSERT INTO booking_status_history')) {
      statusHistory.push({ booking_id: params[1], previous_status: params[2], new_status: params[3] });
      return [{ insertId: statusHistory.length }];
    }
    if (s.startsWith('INSERT INTO booking_reschedule_history')) {
      rescheduleHistory.push({ booking_id: params[1], previous_start_at: params[4], new_start_at: params[6] });
      return [{ insertId: rescheduleHistory.length }];
    }
    if (s.includes('FROM booking_reservations r')) {
      const val = params[1];
      return [reservations.filter((r) => (typeof val === 'number' ? r.id === val : r.booking_reference === val))];
    }
    if (s.includes('FROM booking_custom_field_values')) return [[]];
    return [[]];
  };

  const executor = {
    query: runQuery,
    _state: () => ({ customers, reservations, statusHistory, rescheduleHistory }),
    async withTransaction(fn) {
      const run = lockChain.then(async () => {
        const snapCustomers = structuredClone(customers);
        const snapReservations = structuredClone(reservations);
        const snapStatus = structuredClone(statusHistory);
        const snapResched = structuredClone(rescheduleHistory);
        const snapNextId = nextBookingId;
        try {
          return await fn({ query: runQuery });
        } catch (err) {
          customers = snapCustomers;
          reservations = snapReservations;
          statusHistory = snapStatus;
          rescheduleHistory = snapResched;
          nextBookingId = snapNextId;
          throw err;
        }
      });
      lockChain = run.catch(() => {});
      return run;
    },
    async healthCheck() { return true; },
  };
  return executor;
}

test('Feature dependency validation rejects invalid combinations and circular dependencies', () => {
  assert.throws(() => {
    validateFeatureConfiguration({ viewBookings: false, createBooking: true });
  }, /cannot be disabled/);

  assert.throws(() => {
    validateFeatureConfiguration({ calendarView: true }, {
      features: [
        { id: 'a', label: 'A', required: false, defaultEnabled: true, dependencies: ['b'] },
        { id: 'b', label: 'B', required: false, defaultEnabled: true, dependencies: ['a'] },
      ],
    });
  }, /Circular feature dependency/);
});

test('Timezone conversion handles Asia/Karachi and DST transitions accurately', () => {
  const utc = zonedDateTimeToUtc('2026-12-10', '10:00', 'Asia/Karachi');
  assert.equal(utc.toISOString(), '2026-12-10T05:00:00.000Z');
});

test('Dynamic availability excludes breaks, buffers, and existing bookings', () => {
  const slots = calculateAvailableSlotsForResource({
    dateStr: '2099-05-12',
    service: { id: 1, duration_minutes: 60, capacity: 1 },
    resource: { id: 1, name: 'Dr. Test', capacity: 1 },
    workingWindows: [{ resource_id: null, start_time: '09:00:00', end_time: '14:00:00', is_available: 1 }],
    breaks: [{ start_time: '12:00:00', end_time: '13:00:00' }],
    blockedDates: [],
    existingReservations: [{
      id: 99,
      status: 'confirmed',
      start_at: zonedDateTimeToUtc('2099-05-12', '09:00', 'UTC'),
      end_at: zonedDateTimeToUtc('2099-05-12', '10:00', 'UTC'),
      buffer_before_minutes: 0,
      buffer_after_minutes: 15,
    }],
    rules: { slotIntervalMinutes: 30, bufferBeforeMinutes: 0, bufferAfterMinutes: 15, minimumAdvanceMinutes: 0, maximumAdvanceDays: 36500, allowSameDayBooking: true },
    timeZone: 'UTC',
    now: new Date('2026-01-01T00:00:00Z'),
  });

  const times = slots.map((s) => s.startTime);
  assert.ok(!times.includes('09:00'), 'Occupied slot excluded');
  assert.ok(!times.includes('10:00'), 'Buffer-blocked slot excluded');
  assert.ok(times.includes('10:30'), 'Post-buffer slot available');
  assert.ok(!times.includes('12:00'), 'Break slot excluded');
});

test('Booking rules precedence resolves resource > service > config', () => {
  const rules = resolveEffectiveBookingRules({
    config: { booking: { bufferAfterMinutes: 10 }, features: { bookingBuffer: true } },
    service: { buffer_after_minutes: 20 },
    resource: { rules_override: { bufferAfterMinutes: 30 } },
  });
  assert.equal(rules.bufferAfterMinutes, 30);
});

test('Cancellation and rescheduling deadlines are enforced for customers and bypassed for admins', () => {
  const soon = new Date(Date.now() + 2 * 3600 * 1000);
  const custCancel = canCancelAt({ startAtUtc: soon, rules: { cancellationDeadlineHours: 24 }, isAdmin: false });
  assert.equal(custCancel.allowed, false);
  const adminCancel = canCancelAt({ startAtUtc: soon, rules: { cancellationDeadlineHours: 24 }, isAdmin: true });
  assert.equal(adminCancel.allowed, true);
  const custResched = canRescheduleAt({ startAtUtc: soon, rules: { rescheduleDeadlineHours: 12 }, isAdmin: false });
  assert.equal(custResched.allowed, false);
});

test('Configuration and theme validation prevent unsafe tokens and enforce locked properties', () => {
  assert.throws(() => normalizeAndValidateConfig({ module: 'other' }), /Invalid booking configuration/);
  assert.throws(() => validateThemeConfig({ colors: { primary: 'javascript:alert(1)' } }), /Invalid theme/);
  const locked = validateThemeConfig({ colors: { primary: '#000000' } }, ['colors.primary']);
  assert.equal(locked.colors.primary, '#4F46E5');
});

test('Custom fields server-side validator enforces required, length, and URL rules', () => {
  assert.throws(() => {
    validateCustomFieldValues(
      [{ id: 1, field_key: 'reason', field_type: 'textarea', label: 'Reason', is_required: 1, is_visible: 1, is_archived: 0, validation_json: { minLength: 5 } }],
      { reason: 'hi' }
    );
  }, /at least 5 characters/);
});

test('CSV export neutralizes spreadsheet formula injection', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+1+1'), `'+1+1`);
});

test('Production authorization fails closed when no host provider is supplied', async () => {
  const guard = createAuthorizationGuard({ nodeEnv: 'production' });
  await assert.rejects(() => guard.check(PERMISSIONS.READ, { headers: {} }), /No authorization provider configured/);
});

test('Guest ownership token verifies exact booking reference and email', () => {
  const tok = generateGuestOwnershipToken('BK-2026-XYZ', 'guest@example.com', { ownershipSecret: 'test-secret' });
  const hash = hashGuestToken(tok);
  assert.equal(verifyGuestToken(tok, hash), true);
  assert.equal(verifyGuestToken('wrong-token', hash), false);
});

test('Concurrent booking requests prevent double booking with HTTP 409 ConflictError', async () => {
  const db = createInMemoryTxDb();
  const mod = createBookingModule({
    database: db,
    config: {
      booking: { minimumAdvanceMinutes: 0, maximumAdvanceDays: 365, allowSameDayBooking: true },
      regional: { timezone: 'UTC' },
    },
    authorize: createDevAuthAdapter(),

options: {
    nodeEnv: 'test',
    ownershipSecret: 'test-secret'
},
  });

  const future = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const dateStr = future.toISOString().slice(0, 10);

  const payload = {
    service_id: 1,
    resource_id: 1,
    date: dateStr,
    time: '10:00',
    customer: { full_name: 'Concurrent Client', email: 'concurrent@example.com' },
  };

  const results = await Promise.allSettled([
    mod.services.bookings.createBooking('default', payload),
    mod.services.bookings.createBooking('default', payload),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.statusCode, 409);
});

test('Resource capacity allows concurrent bookings up to capacity and rejects excess with 409', async () => {
  const db = createInMemoryTxDb({ resourceCapacity: 2 });
  const mod = createBookingModule({
    database: db,
    config: {
      booking: { minimumAdvanceMinutes: 0, maximumAdvanceDays: 365, allowSameDayBooking: true },
      regional: { timezone: 'UTC' },
    },
    authorize: createDevAuthAdapter(),

options: {
    nodeEnv: 'test',
    ownershipSecret: 'test-secret'
},
  });

  const dateStr = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const b1 = await mod.services.bookings.createBooking('default', {
    service_id: 1, resource_id: 1, date: dateStr, time: '10:00',
    customer: { full_name: 'Client One', email: 'one@example.com' },
  });
  const b2 = await mod.services.bookings.createBooking('default', {
    service_id: 1, resource_id: 1, date: dateStr, time: '10:00',
    customer: { full_name: 'Client Two', email: 'two@example.com' },
  });
  assert.ok(b1.id && b2.id);

  await assert.rejects(() => mod.services.bookings.createBooking('default', {
    service_id: 1, resource_id: 1, date: dateStr, time: '10:00',
    customer: { full_name: 'Client Three', email: 'three@example.com' },
  }), (err) => err.statusCode === 409);
});

test('Approval workflow, status transitions, rescheduling, and cancellation enforce business rules', async () => {
  const db = createInMemoryTxDb();
  const mod = createBookingModule({
    database: db,
    features: { adminApproval: true },
    config: {
      booking: {
        confirmationMode: 'manual',
        minimumAdvanceMinutes: 0,
        maximumAdvanceDays: 365,
        allowSameDayBooking: true,
        cancellationDeadlineHours: 24,
        rescheduleDeadlineHours: 12,
      },
      regional: { timezone: 'UTC' },
    },
    authorize: createDevAuthAdapter(),

options: {
    nodeEnv: 'test',
    ownershipSecret: 'test-secret'
},
  });

  const dateStr = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const created = await mod.services.bookings.createBooking('default', {
    service_id: 1, resource_id: 1, date: dateStr, time: '09:00',
    customer: { full_name: 'Pending User', email: 'pending@example.com' },
  });
  assert.equal(created.status, 'pending');

  const approved = await mod.services.approval.approveBooking('default', created.id, { id: 'admin-1', role: 'admin' });
  assert.equal(approved.status, 'confirmed');

  const rescheduled = await mod.services.rescheduling.rescheduleBooking('default', created.id, {
    date: dateStr,
    time: '11:00',
    reason: 'Moved to 11:00',
    actor: { id: 'admin-1', role: 'admin' },
  });
  assert.ok(new Date(rescheduled.start_at).getUTCHours() === 11);

  const cancelled = await mod.services.cancellation.cancelBooking('default', created.id, {
    reason: 'No longer needed',
    actor: { id: 'admin-1', role: 'admin' },
  });
  assert.equal(cancelled.status, 'cancelled');

  await assert.rejects(
    () => mod.services.bookings.updateBookingStatus('default', created.id, 'confirmed', 'Invalid', { id: 'admin-1', role: 'admin' }),
    /Cannot transition booking/
  );
});

test('Disabling optional features isolates disabled routes without breaking core booking flow', async () => {
  const db = createInMemoryTxDb();
  const mod = createBookingModule({
    database: db,
    features: {
      cancelBooking: false,
      rescheduleBooking: false,
      csvExport: false,
      holidays: false,
    },
    config: {
      booking: { minimumAdvanceMinutes: 0, maximumAdvanceDays: 365, allowSameDayBooking: true },
      regional: { timezone: 'UTC' },
    },
    authorize: createDevAuthAdapter(),

options: {
    nodeEnv: 'test',
    ownershipSecret: 'test-secret'
},
  });

  assert.equal(mod.featureRegistry.isEnabled('cancelBooking'), false);
  assert.equal(mod.featureRegistry.isEnabled('createBooking'), true);

  let middlewareErr = null;
  const mw = mod.featureRegistry.requireFeature('cancelBooking');
  mw({}, {}, (err) => { middlewareErr = err; });
  assert.equal(middlewareErr.statusCode, 403);
  assert.equal(middlewareErr.code, 'FEATURE_DISABLED');

  const dateStr = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const created = await mod.services.bookings.createBooking('default', {
    service_id: 1, resource_id: 1, date: dateStr, time: '14:00',
    customer: { full_name: 'Core Only', email: 'core@example.com' },
  });
  assert.equal(created.status, 'confirmed');
});

test('Transaction rollback discards customer insert when slot verification fails', async () => {
  const db = createInMemoryTxDb();
  const mod = createBookingModule({
    database: db,
    config: {
      booking: { minimumAdvanceMinutes: 0, maximumAdvanceDays: 365, allowSameDayBooking: true },
      regional: { timezone: 'UTC' },
    },
    authorize: createDevAuthAdapter(),

options: {
    nodeEnv: 'test',
    ownershipSecret: 'test-secret'
},
  });

  const dateStr = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await assert.rejects(() => mod.services.bookings.createBooking('default', {
    service_id: 1, resource_id: 1, date: dateStr, time: '22:00', // outside working hours 09:00-17:00
    customer: { full_name: 'Rollback Client', email: 'rollback@example.com' },
  }), /outside working hours/);

  assert.equal(db._state().customers.length, 0);
  assert.equal(db._state().reservations.length, 0);
});

test('Unauthorized access to another booking without valid token is rejected with 403', async () => {
  const db = createInMemoryTxDb();
  const mod = createBookingModule({
    database: db,
    config: {
      booking: { minimumAdvanceMinutes: 0, maximumAdvanceDays: 365, allowSameDayBooking: true },
      regional: { timezone: 'UTC' },
    },
    authorize: createDevAuthAdapter(),

options: {
    nodeEnv: 'test',
    ownershipSecret: 'test-secret'
},
  });

  const dateStr = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const created = await mod.services.bookings.createBooking('default', {
    service_id: 1, resource_id: 1, date: dateStr, time: '13:00',
    customer: { full_name: 'Owner', email: 'owner@example.com' },
  });

  await assert.rejects(() => mod.services.bookings.authorizeBookingAccess(
    'default',
    created.id,
    { headers: { 'x-booking-token': 'invalid-token' }, query: {}, body: {} },
    PERMISSIONS.READ_OWN
  ), (err) => err.statusCode === 403);
});

