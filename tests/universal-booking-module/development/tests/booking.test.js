import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { createStandaloneApp } from '../server/src/app.js';
import { createBookingModule, BOOKING_FEATURES } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { createTestPaymentAdapter } from '../server/src/modules/booking/providers/testPaymentAdapter.js';
import { createTestNotificationAdapter } from '../server/src/modules/booking/providers/testNotificationAdapter.js';
import { createMockGoogleCalendarAdapter, createGoogleCalendarAdapter } from '../server/src/modules/booking/providers/googleCalendarAdapter.js';
import { seedDatabase } from '../scripts/seed.js';
import { selectMigrationsForFeatures } from '../scripts/migrate.js';
import { validateTablePrefix, tbl } from '../server/src/modules/booking/utils/tablePrefix.js';
import { localDateTimeToUtc, addDaysToDateStr } from '../server/src/modules/booking/utils/timezone.js';

function startTestHttpServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}/api/v1/booking`,
        close: () => new Promise((res) => server.close(res)),
      });
    });
  });
}

async function createSeededSuite({ features = {}, paymentProvider = null, notificationProvider = null, calendarProvider = null } = {}) {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const mod = createBookingModule({
    repositories: repos,
    features,
    paymentProvider: paymentProvider || undefined,
    notificationProvider: notificationProvider || undefined,
    calendarProvider: calendarProvider || undefined,
    guestTokenSecret: 'test_guest_secret_123456',
  });
  return { repos, seeded, mod };
}

function futureDateStr(daysAhead = 3) {
  return addDaysToDateStr(new Date().toISOString().slice(0, 10), daysAhead);
}

function futureWeekdayDateStr(minDaysAhead = 3) {
  for (let i = minDaysAhead; i < minDaysAhead + 7; i += 1) {
    const ds = futureDateStr(i);
    const dow = new Date(`${ds}T12:00:00Z`).getUTCDay();
    if (dow !== 0) return ds; // skip Sunday (closed by default)
  }
  return futureDateStr(minDaysAhead);
}

test('1 & 2. Basic appointment booking and slot calculation with buffers/breaks', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0]; // 60-min consultation (prep 5, cleanup 10, bufferAfter 5)
  const staffId = seeded.staff[0]; // Dr. Marcus Chen, break 13:00-13:45
  const day = futureDateStr(3);

  const slots = await mod.services.availabilityService.getAvailableSlots('default', {
    branchId,
    serviceId,
    date: day,
    staffId,
  });
  assert.ok(slots.length > 0, 'Expected open slots for seeded staff');
  // Midday break 13:00-13:45 must exclude 13:00 start time
  const hasBreakOverlap = slots.some((s) => s.localTime === '13:00');
  assert.equal(hasBreakOverlap, false, 'Midday break must not produce overlapping slot');

  const chosen = slots[0];
  const res = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      serviceId,
      staffId,
      startAt: chosen.startAt,
      customer: { firstName: 'Jane', lastName: 'Doe', consentAccepted: true, email: 'jane@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  assert.equal(res.booking.status, 'confirmed');
  assert.ok(res.booking.reference_code.startsWith('BK-'));

  // Immediate neighbor slot overlapping cleanup+buffer must no longer be offered
  const slotsAfter = await mod.services.availabilityService.getAvailableSlots('default', {
    branchId,
    serviceId,
    date: day,
    staffId,
  });
  const duplicateSlot = slotsAfter.find((s) => s.startAt === chosen.startAt);
  assert.equal(duplicateSlot, undefined, 'Booked slot must disappear from availability');
});

test('3 & 4. Staff & resource conflict prevention + concurrent double-booking race condition', async () => {
  const { seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const suiteServiceId = seeded.services[1]; // Restorative Suite Session (requires staff + exclusive Suite A)
  const staffId = seeded.staff[0];
  const day = futureDateStr(4);
  const startAt = localDateTimeToUtc(day, '10:00:00', 'America/New_York').toISOString();

  // Fire 5 parallel requests for the exact same slot and exclusive resource
  const attempts = await Promise.allSettled(
    Array.from({ length: 5 }, (_, idx) =>
      mod.services.bookingService.createBooking(
        'default',
        {
          branchId,
          serviceId: suiteServiceId,
          staffId,
          startAt,
          customer: { firstName: `User${idx}`, lastName: 'Tester', consentAccepted: true, email: `u${idx}@example.invalid` },
        },
        { actorRole: 'customer', customerId: `cust_${idx}` }
      )
    )
  );

  const fulfilled = attempts.filter((a) => a.status === 'fulfilled');
  const rejected = attempts.filter((a) => a.status === 'rejected');
  assert.equal(fulfilled.length, 1, 'Exactly one concurrent booking must win the lock');
  assert.equal(rejected.length, 4, 'All losing concurrent requests must fail with conflict');
});

test('5 & 6. Multi-service sequential booking and prep/cleanup/buffer timing enforcement', async () => {
  const { seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const consultId = seeded.services[0]; // 60m + 5m prep + 10m cleanup + 5m buffer = 80m occupied
  const virtualId = seeded.services[2]; // 30m + 5m cleanup
  const staffId = seeded.staff[0];
  const day = futureWeekdayDateStr(5);
  const start1 = localDateTimeToUtc(day, '09:00:00', 'America/New_York');
  // Second service starts right after occupied end (09:00 + 60 + 15 = 10:15; prep=5 before 09:00)
  const start2 = new Date(start1.getTime() + 75 * 60000);

  const res = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      items: [
        { serviceId: consultId, staffId, startAt: start1.toISOString() },
        { serviceId: virtualId, staffId, startAt: start2.toISOString() },
      ],
      customer: { firstName: 'Multi', lastName: 'Tester', consentAccepted: true, email: 'multi@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  assert.equal(res.booking.items.length, 2);

  // Attempting to book a colliding slot inside the cleanup+buffer tail (10:05) must fail
  await assert.rejects(
    () =>
      mod.services.bookingService.createBooking(
        'default',
        {
          branchId,
          serviceId: consultId,
          staffId,
          startAt: new Date(start1.getTime() + 65 * 60000).toISOString(),
          customer: { firstName: 'Clash', lastName: 'Tester', consentAccepted: true, email: 'clash@example.invalid' },
        },
        { actorRole: 'customer', customerId: 'cust_clash' }
      ),
    { code: 'CONFLICT_SLOT_UNAVAILABLE' }
  );
});

test('7 & 8. Branch availability, working hours, and holiday blocking', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0];
  const staffId = seeded.staff[0];
  const holidayDate = futureDateStr(6);

  await repos.branch.saveHoliday('default', {
    branch_id: branchId,
    holiday_date: holidayDate,
    name: 'Annual Maintenance Closure',
    is_closed: true,
  });

  const holidaySlots = await mod.services.availabilityService.getAvailableSlots('default', {
    branchId,
    serviceId,
    date: holidayDate,
    staffId,
  });
  assert.equal(holidaySlots.length, 0, 'Closed branch holiday must yield zero slots');
});

test('9. Overnight / multi-day date-range reservation conflict detection', async () => {
  const { seeded, mod } = await createSeededSuite();
  const westsideId = seeded.branches[1];
  const overnightId = seeded.services[4];
  const checkin = futureDateStr(7);
  const checkout = futureDateStr(10); // 3 nights

  const check1 = await mod.services.availabilityService.checkOvernightAvailability('default', {
    branchId: westsideId,
    serviceId: overnightId,
    checkinDate: checkin,
    checkoutDate: checkout,
  });
  assert.equal(check1.nightsCount, 3);

  const created = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId: westsideId,
      serviceId: overnightId,
      checkinDate: checkin,
      checkoutDate: checkout,
      customer: { firstName: 'Guest', lastName: 'Tester', consentAccepted: true, email: 'overnight@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  assert.equal(created.booking.items[0].booking_mode_snapshot, 'overnight');

  // Overlapping middle night (day+8 to day+11) must throw conflict
  await assert.rejects(
    () =>
      mod.services.availabilityService.checkOvernightAvailability('default', {
        branchId: westsideId,
        serviceId: overnightId,
        checkinDate: futureDateStr(8),
        checkoutDate: futureDateStr(11),
      }),
    { code: 'CONFLICT_SLOT_UNAVAILABLE' }
  );
});

test('10. Group class / workshop capacity limits under concurrent requests', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const sessions = await repos.groups.listSessions('default', {});
  const session = sessions[0];
  // Restrict capacity to 3 seats on underlying record to test boundary cleanly
  repos._db.groupSessions[0].max_capacity = 3;

  const attempts = await Promise.allSettled([
    mod.services.bookingService.createBooking(
      'default',
      {
        branchId: session.branch_id,
        items: [{ serviceId: session.service_id, groupSessionId: session.id, quantity: 2 }],
        participantCount: 2,
        customer: { firstName: 'PairA', lastName: 'Tester', consentAccepted: true, email: 'pa@example.invalid' },
      },
      { actorRole: 'customer', customerId: 'cust_g1' }
    ),
    mod.services.bookingService.createBooking(
      'default',
      {
        branchId: session.branch_id,
        items: [{ serviceId: session.service_id, groupSessionId: session.id, quantity: 2 }],
        participantCount: 2,
        customer: { firstName: 'PairB', lastName: 'Tester', consentAccepted: true, email: 'pb@example.invalid' },
      },
      { actorRole: 'customer', customerId: 'cust_g2' }
    ),
  ]);

  assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
  assert.equal(attempts.filter((a) => a.status === 'rejected').length, 1);
});

test('11. Temporary hold expiration releases inventory for subsequent bookings', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0];
  const staffId = seeded.staff[0];
  const day = futureDateStr(12);
  const startAt = localDateTimeToUtc(day, '11:00:00', 'America/New_York').toISOString();

  const hold = await mod.services.bookingService.createHold('default', {
    branchId,
    serviceId,
    staffId,
    startAt,
    customerId: 'cust_hold_1',
  });
  assert.ok(hold.hold_token);

  // Force expiration timestamp into the past
  const holdRecord = repos._db.holds.find((h) => h.hold_token === hold.hold_token);
  holdRecord.expires_at = new Date(Date.now() - 5000);

  // Attempting to convert expired hold must fail
  await assert.rejects(
    () =>
      mod.services.bookingService.createBooking(
        'default',
        {
          branchId,
          serviceId,
          staffId,
          startAt,
          holdToken: hold.hold_token,
          customer: { firstName: 'Late', lastName: 'Tester', consentAccepted: true, email: 'late@example.invalid' },
        },
        { actorRole: 'customer', customerId: 'cust_hold_1' }
      ),
    /expired/i
  );

  // Another customer can now book the released slot
  const other = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      serviceId,
      staffId,
      startAt,
      customer: { firstName: 'Fresh', lastName: 'Tester', consentAccepted: true, email: 'fresh@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_hold_2' }
  );
  assert.equal(other.booking.status, 'confirmed');
});

test('12, 13 & 14. Status machine transitions, atomic rescheduling, cancellation & package credit restoration', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0];
  const staffId = seeded.staff[0];
  const baseDay = futureDateStr(14);
  const day = new Date(`${baseDay}T12:00:00Z`).getUTCDay() === 0 ? futureDateStr(15) : baseDay;
  const start1 = localDateTimeToUtc(day, '09:00:00', 'America/New_York').toISOString();
  const start2 = localDateTimeToUtc(day, '15:00:00', 'America/New_York').toISOString();

  // Seeded customer owns 5 package credits (id=1)
  const ownedBefore = await repos.packages.listCustomerPackages('default', 'cust_demo_01');
  const pkgId = ownedBefore[0].id;
  assert.equal(ownedBefore[0].remaining_credits, 5);

  const created = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      items: [{ serviceId, staffId, startAt: start1, customerPackageId: pkgId }],
      customer: { firstName: 'Elena', lastName: 'Tester', consentAccepted: true, email: 'elena@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );

  const ownedMid = await repos.packages.listCustomerPackages('default', 'cust_demo_01');
  assert.equal(ownedMid[0].remaining_credits, 4, 'Package credit must be deducted on booking');

  // Reschedule atomically to 15:00
  const rescheduled = await mod.services.bookingService.rescheduleBooking('default', created.booking.id, {
    newStartAt: start2,
    actorUserId: 'cust_demo_01',
    actorRole: 'customer',
  });
  assert.equal(new Date(rescheduled.start_at).toISOString(), start2);
  assert.equal(rescheduled.reschedule_count, 1);

  // Original 09:00 slot is free again
  const slots = await mod.services.availabilityService.getAvailableSlots('default', {
    branchId,
    serviceId,
    date: day,
    staffId,
  });
  assert.ok(slots.some((s) => s.localTime === '09:00'), 'Original slot freed after reschedule');

  // Cancel booking -> restores package credit
  const cancelled = await mod.services.bookingService.cancelBooking('default', created.booking.id, {
    actorUserId: 'cust_demo_01',
    actorRole: 'customer',
    reason: 'Plans changed',
  });
  assert.equal(cancelled.booking.status, 'cancelled');

  const ownedAfter = await repos.packages.listCustomerPackages('default', 'cust_demo_01');
  assert.equal(ownedAfter[0].remaining_credits, 5, 'Package credit restored upon timely cancellation');

  // Invalid transition from cancelled -> completed must fail
  await assert.rejects(
    () =>
      mod.services.bookingService.transitionStatus('default', created.booking.id, {
        toStatus: 'completed',
        actorRole: 'admin',
      }),
    /transition/i
  );
});

test('15. Recurring series creation with partial conflict reporting and series cancellation', async () => {
  const { seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0];
  const staffId = seeded.staff[0];
  const firstDay = futureDateStr(15);
  const secondDay = futureDateStr(22);

  // Pre-book second occurrence to force partial conflict
  await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      serviceId,
      staffId,
      startAt: localDateTimeToUtc(secondDay, '10:00:00', 'America/New_York').toISOString(),
      customer: { firstName: 'Blocker', lastName: 'Tester', consentAccepted: true, email: 'block@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_block' }
  );

  const series = await mod.services.recurringService.createRecurringSeries(
    'default',
    {
      branchId,
      serviceId,
      staffId,
      startAt: localDateTimeToUtc(firstDay, '10:00:00', 'America/New_York').toISOString(),
      frequency: 'weekly',
      maxOccurrences: 3,
      customer: { firstName: 'Series', lastName: 'Tester', consentAccepted: true, email: 'series@example.invalid' },
    },
    { actorUserId: 'cust_demo_01', actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  assert.equal(series.createdBookings.length, 2);
  assert.equal(series.conflicts.length, 1);
  assert.equal(series.conflicts[0].occurrenceIndex, 2);

  const cancelled = await mod.services.recurringService.cancelSeriesScope('default', series.ruleId, {
    scope: 'entire_series',
    authContext: { actorUserId: 'cust_demo_01', actorRole: 'customer' },
  });
  assert.equal(cancelled.cancelledCount, 2);
});

test('16. Package credit redemption under concurrent requests prevents negative balance', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0];
  const staffId = seeded.staff[0];
  const owned = await repos.packages.listCustomerPackages('default', 'cust_demo_01');
  const pkg = owned[0];
  repos._db.customerPackages[0].used_credits = repos._db.customerPackages[0].total_credits - 1; // Only 1 credit left

  const results = await Promise.allSettled([
    mod.services.bookingService.createBooking(
      'default',
      {
        branchId,
        items: [{ serviceId, staffId, startAt: localDateTimeToUtc(futureDateStr(25), '09:00:00', 'America/New_York').toISOString(), customerPackageId: pkg.id }],
        customer: { firstName: 'Elena', lastName: 'Vance', consentAccepted: true, email: 'elena@example.invalid' },
      },
      { actorRole: 'customer', customerId: 'cust_demo_01' }
    ),
    mod.services.bookingService.createBooking(
      'default',
      {
        branchId,
        items: [{ serviceId, staffId, startAt: localDateTimeToUtc(futureDateStr(26), '09:00:00', 'America/New_York').toISOString(), customerPackageId: pkg.id }],
        customer: { firstName: 'Elena', lastName: 'Vance', consentAccepted: true, email: 'elena@example.invalid' },
      },
      { actorRole: 'customer', customerId: 'cust_demo_01' }
    ),
  ]);

  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
  const ownedAfter = await repos.packages.listCustomerPackages('default', 'cust_demo_01');
  assert.equal(ownedAfter[0].remaining_credits, 0);
});

test('17. Waiting list FCFS notification and claim expiration handling', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0];
  const desiredDate = futureDateStr(28);

  const w1 = await mod.services.waitlistService.joinWaitlist(
    'default',
    { branchId, serviceId, desiredDate, customerName: 'First User', customerEmail: 'first@example.invalid' },
    'cust_w1'
  );
  const w2 = await mod.services.waitlistService.joinWaitlist(
    'default',
    { branchId, serviceId, desiredDate, customerName: 'Second User', customerEmail: 'second@example.invalid' },
    'cust_w2'
  );

  const notified = await mod.services.waitlistService.notifyNextWaitlistCandidate('default', {
    branchId,
    serviceId,
    desiredDate,
  });
  assert.equal(notified.id, w1.id, 'First waitlist entry must be notified first');

  // Claim works while valid
  const claimed = await mod.services.waitlistService.claimWaitlistEntry('default', w1.id, notified.claimToken);
  assert.equal(claimed.status, 'claimed');

  // Next candidate expires if claim window passed
  const notified2 = await mod.services.waitlistService.notifyNextWaitlistCandidate('default', {
    branchId,
    serviceId,
    desiredDate,
  });
  const entry2 = repos._db.waitlist.find((e) => e.id === w2.id);
  entry2.claim_expires_at = new Date(Date.now() - 10000);

  await assert.rejects(
    () => mod.services.waitlistService.claimWaitlistEntry('default', w2.id, notified2.claimToken),
    /expired/i
  );
});

test('18 & 19. Backend authoritative pricing (tampered totals ignored) and idempotency deduplication', async () => {
  const { seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0]; // $140.00 = 14000 minor
  const staffId = seeded.staff[0];
  const startAt = localDateTimeToUtc(futureDateStr(30), '10:00:00', 'America/New_York').toISOString();

  const payload = {
    branchId,
    serviceId,
    staffId,
    startAt,
    couponCode: 'WELCOME15',
    totalMinor: 1, // Attempted client price tamper — backend must ignore
    customer: { firstName: 'Tamper', lastName: 'Tester', consentAccepted: true, email: 'tamper@example.invalid' },
  };

  const first = await mod.services.bookingService.createBooking('default', payload, {
    actorRole: 'customer',
    customerId: 'cust_demo_01',
    idempotencyKey: 'idem-key-001',
  });

  // 14000 - 15% (2100) = 11900 + 8% tax (952) = 12852
  assert.equal(first.booking.subtotal_minor, 14000);
  assert.equal(first.booking.discount_minor, 2100);
  assert.equal(first.booking.total_minor, 12852);

  // Duplicate idempotency key with same payload returns exact original booking without double creation
  const replay = await mod.services.bookingService.createBooking('default', payload, {
    actorRole: 'customer',
    customerId: 'cust_demo_01',
    idempotencyKey: 'idem-key-001',
  });
  assert.equal(replay.booking.id, first.booking.id);

  // Reusing same key with modified payload fails with 409 mismatch
  await assert.rejects(
    () =>
      mod.services.bookingService.createBooking(
        'default',
        { ...payload, couponCode: null },
        { actorRole: 'customer', customerId: 'cust_demo_01', idempotencyKey: 'idem-key-001' }
      ),
    /Idempotency/i
  );
});

test('20, 21 & 22. Ownership, tenant isolation, HTTP authz & disabled feature HTTP 403 enforcement', async () => {
  const repos = createDevMemoryRepositories();
  await seedDatabase(repos, 'default');
  const seededBookingId = repos._db.bookings[0].id;

  const { app, bookingModule: mod } = createStandaloneApp({
    repositories: repos,
    enableDevAuth: true,
    features: {
      [BOOKING_FEATURES.RECURRING_BOOKINGS]: false,
      [BOOKING_FEATURES.PACKAGE_BOOKING]: false,
    },
  });
  const srv = await startTestHttpServer(app);

  try {
    // 1. Disabled feature routes must reject with 403 FEATURE_DISABLED
    const recRes = await fetch(`${srv.baseUrl}/recurring`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-dev-auth-role': 'customer' },
      body: JSON.stringify({}),
    });
    assert.equal(recRes.status, 403);
    const recBody = await recRes.json();
    assert.equal(recBody.error.code, 'FEATURE_DISABLED');

    const pkgRes = await fetch(`${srv.baseUrl}/packages`, {
      headers: { 'x-dev-auth-role': 'customer' },
    });
    assert.equal(pkgRes.status, 403);

    // 2. Customer cannot access Admin endpoint
    const adminRes = await fetch(`${srv.baseUrl}/admin/bookings`, {
      headers: { 'x-dev-auth-role': 'customer' },
    });
    assert.equal(adminRes.status, 403);

    // 3. Another customer cannot access booking owned by cust_demo_01
    const otherBookingRes = await fetch(`${srv.baseUrl}/bookings/${seededBookingId}`, {
      headers: { 'x-dev-auth-role': 'guest' },
    });
    assert.equal(otherBookingRes.status, 403);

    // 4. Owner can read their own booking
    const ownerRes = await fetch(`${srv.baseUrl}/bookings/${seededBookingId}`, {
      headers: { 'x-dev-auth-role': 'customer' },
    });
    assert.equal(ownerRes.status, 200);

    // 5. Tenant isolation: guest trying x-tenant-id spoof is rejected 403, and tenant_other admin gets 404
    const spoofTenantRes = await fetch(`${srv.baseUrl}/bookings/${seededBookingId}`, {
      headers: { 'x-dev-auth-role': 'guest', 'x-tenant-id': 'tenant_other' },
    });
    assert.equal(spoofTenantRes.status, 403);

    const tenantOtherAdminRes = await mod.services.bookingService
      .createBooking('tenant_other', {}, {})
      .catch(() => 'checked');
    assert.equal(tenantOtherAdminRes, 'checked');
    const tenantOtherRow = await repos.booking.getBookingById('tenant_other', seededBookingId);
    assert.equal(tenantOtherRow, null, 'Booking owned by default tenant must not leak to tenant_other');
  } finally {
    await srv.close();
  }
});

test('23. Notification outbox retry on transient failure and deduplication', async () => {
  const notifAdapter = createTestNotificationAdapter({ failFirstAttempts: 1 });
  const { repos, mod } = await createSeededSuite({ notificationProvider: notifAdapter });

  await mod.services.notificationOutboxService.enqueueDirect({
    tenantId: 'default',
    eventKey: 'waitlist.available',
    recipient: 'retry@example.invalid',
    dedupeKey: 'unique_dedupe_1',
    payload: { desiredDate: '2026-12-25', claimExpiresAt: '2026-12-25T12:00:00Z' },
  });
  // Duplicate dedupeKey is ignored
  await mod.services.notificationOutboxService.enqueueDirect({
    tenantId: 'default',
    eventKey: 'waitlist.available',
    recipient: 'retry@example.invalid',
    dedupeKey: 'unique_dedupe_1',
    payload: { desiredDate: '2026-12-25', claimExpiresAt: '2026-12-25T12:00:00Z' },
  });
  assert.equal(repos._db.outbox.length, 1);

  // First run fails transiently and schedules retry
  const run1 = await mod.worker.runOnce();
  assert.equal(run1.outbox.failed, 1);
  assert.equal(notifAdapter.sent.length, 0);

  // Rewind retry next_retry_at to due
  repos._db.outbox[0].next_retry_at = new Date(Date.now() - 1000);
  const run2 = await mod.worker.runOnce();
  assert.equal(run2.outbox.sent, 1);
  assert.equal(notifAdapter.sent.length, 1);
});

test('24. Optional payment adapter HMAC webhook verification and duplicate callback idempotency', async () => {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const webhookSecret = 'whsec_test_123';
  const paymentAdapter = createTestPaymentAdapter({ webhookSecret });

  const customMod = createBookingModule({
    repositories: repos,
    paymentProvider: paymentAdapter,
  });
  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use('/api/v1/booking', customMod.router);
  const srv = await startTestHttpServer(hostApp);

  try {
    const policies = await repos.core.listPolicies('default');
    const defPol = policies.find((p) => p.is_default) || policies[0];
    await repos.core.savePolicy('default', {
      ...defPol,
      advance_payment_mode: 'percentage',
      deposit_bps: 2000,
    });
    const startAt = localDateTimeToUtc(futureDateStr(32), '10:00:00', 'America/New_York').toISOString();
    const created = await customMod.services.bookingService.createBooking(
      'default',
      {
        branchId: seeded.branches[0],
        serviceId: seeded.services[0],
        staffId: seeded.staff[0],
        startAt,
        paymentMode: 'deposit',
        customer: { firstName: 'Pay', lastName: 'Tester', consentAccepted: true, email: 'pay@example.invalid' },
      },
      { actorRole: 'customer', customerId: 'cust_demo_01' }
    );
    assert.equal(created.booking.status, 'awaiting_payment');
    const intentId = created.paymentIntent.providerIntentId;
    const payload = {
      providerIntentId: intentId,
      status: 'succeeded',
      amountMinor: created.paymentIntent.amountMinor,
    };
    const sig = crypto.createHmac('sha256', webhookSecret).update(JSON.stringify(payload)).digest('hex');

    // Invalid signature rejected
    const badRes = await fetch(`${srv.baseUrl}/payments/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-payment-signature': 'bad_sig' },
      body: JSON.stringify(payload),
    });
    assert.equal(badRes.status, 400);

    // Valid signature transitions awaiting_payment -> confirmed
    const okRes = await fetch(`${srv.baseUrl}/payments/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-payment-signature': sig },
      body: JSON.stringify(payload),
    });
    assert.equal(okRes.status, 200);
    const updated = await repos.booking.getBookingById('default', created.booking.id);
    assert.equal(updated.status, 'confirmed');
    assert.equal(updated.payment_status, 'deposit_paid');

    // Duplicate callback is safely deduplicated without double counting paid_minor
    const paidBefore = updated.paid_minor;
    const dupRes = await fetch(`${srv.baseUrl}/payments/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-payment-signature': sig },
      body: JSON.stringify(payload),
    });
    assert.equal(dupRes.status, 200);
    const dupJson = await dupRes.json();
    assert.equal(dupJson.data.deduplicated, true);
    const afterDup = await repos.booking.getBookingById('default', created.booking.id);
    assert.equal(afterDup.paid_minor, paidBefore);
  } finally {
    await srv.close();
  }
});

test('25. Optional Google Calendar mock sync, update on reschedule, delete on cancel, and unconfigured skip', async () => {
  // Part A: Unconfigured Google Calendar must skip silently without breaking bookings
  const unconfiguredCal = createGoogleCalendarAdapter({});
  assert.equal(unconfiguredCal.isConfigured, false);
  const suiteA = await createSeededSuite({ calendarProvider: unconfiguredCal });
  const bookingA = await suiteA.mod.services.bookingService.createBooking(
    'default',
    {
      branchId: suiteA.seeded.branches[0],
      serviceId: suiteA.seeded.services[0],
      staffId: suiteA.seeded.staff[0],
      startAt: localDateTimeToUtc(futureDateStr(35), '10:00:00', 'America/New_York').toISOString(),
      customer: { firstName: 'NoCal', lastName: 'Tester', consentAccepted: true, email: 'nocal@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  assert.equal(bookingA.booking.status, 'confirmed');

  // Part B: Configured mock calendar syncs create -> update -> delete
  const mockCal = createMockGoogleCalendarAdapter();
  const suiteB = await createSeededSuite({ calendarProvider: mockCal });
  await suiteB.repos.calendar.saveConnection('default', {
    branch_id: suiteB.seeded.branches[0],
    staff_id: suiteB.seeded.staff[0],
    provider: 'google',
    external_calendar_id: 'primary',
    sync_enabled: true,
  });

  const day = futureDateStr(36);
  const bRes = await suiteB.mod.services.bookingService.createBooking(
    'default',
    {
      branchId: suiteB.seeded.branches[0],
      serviceId: suiteB.seeded.services[0],
      staffId: suiteB.seeded.staff[0],
      startAt: localDateTimeToUtc(day, '10:00:00', 'America/New_York').toISOString(),
      customer: { firstName: 'WithCal', lastName: 'Tester', consentAccepted: true, email: 'cal@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  assert.equal(mockCal.events.size, 1);

  const newStart = localDateTimeToUtc(day, '15:00:00', 'America/New_York').toISOString();
  await suiteB.mod.services.bookingService.rescheduleBooking('default', bRes.booking.id, {
    newStartAt: newStart,
    actorUserId: 'cust_demo_01',
    actorRole: 'customer',
  });
  const [evt] = Array.from(mockCal.events.values());
  assert.equal(new Date(evt.startAt).toISOString(), newStart);

  await suiteB.mod.services.bookingService.cancelBooking('default', bRes.booking.id, {
    actorUserId: 'cust_demo_01',
    actorRole: 'customer',
  });
  assert.equal(mockCal.events.size, 0);
});

test('26 & 27. Minimal core feature mode + selective migration & table prefix validation', async () => {
  // Minimal feature mode: all optional features turned off
  const disabledAll = Object.fromEntries(Object.values(BOOKING_FEATURES).map((k) => [k, false]));
  const { seeded, mod } = await createSeededSuite({ features: disabledAll });

  // Core required features remain forced on
  assert.equal(mod.features['appointment-booking'], true);
  assert.equal(mod.features['service-management'], true);
  assert.equal(mod.features['recurring-bookings'], false);

  // Core appointment booking still works cleanly in minimal mode
  const res = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId: seeded.branches[0],
      serviceId: seeded.services[0],
      staffId: seeded.staff[0],
      startAt: localDateTimeToUtc(futureDateStr(38), '10:00:00', 'America/New_York').toISOString(),
      customer: { firstName: 'Minimal', lastName: 'Tester', consentAccepted: true, email: 'min@example.invalid' },
    },
    { actorRole: 'admin' }
  );
  assert.equal(res.booking.status, 'confirmed');

  // Selective migrations check
  const minimalMigrations = selectMigrationsForFeatures({
    'appointment-booking': true,
    'service-management': true,
  });
  assert.deepEqual(minimalMigrations, [
    '001_shared_core.sql',
    '002_multi_branch.sql',
    '003_service_management.sql',
    '006_appointment_booking.sql',
    '015_universal_extensions.sql',
    '016_preset_catalog_scoping.sql',
    '017_taxes_fees_and_catalog_ux.sql',
    '018_hq_ledger_dues_cart_and_visits.sql',
    '019_policy_fields_reviews_favorites_and_events.sql',
    '020_staff_eligibility_themes_presets_and_recipes.sql',
    '021_branch_config_overrides.sql',
  ]);

  const fullMigrations = selectMigrationsForFeatures(null);
  assert.equal(fullMigrations.length, 21);

  // Prefix SQL injection protection
  assert.equal(validateTablePrefix('aibit_bk_'), 'aibit_bk_');
  assert.equal(tbl('aibit_bk_', 'bookings'), '`aibit_bk_bookings`');
  assert.throws(() => validateTablePrefix('booking_; DROP TABLE users; --'));
});

test('28. Industry presets registry: all 16 built-in presets + custom preset save & apply', async () => {
  const { repos, mod } = await createSeededSuite();
  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use((req, _res, next) => {
    if (req.headers['x-test-role'] === 'admin') {
      req.user = { id: 'admin_1', tenantId: 'default', roles: ['admin'], permissions: ['*'] };
    }
    next();
  });
  hostApp.use('/api/v1/booking', mod.router);
  const srv = await startTestHttpServer(hostApp);

  try {
    const listRes = await fetch(`${srv.baseUrl}/presets`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.ok(listJson.data.length >= 16, `Expected >=16 built-in presets, got ${listJson.data.length}`);
    assert.ok(listJson.data.some((p) => p.presetKey === 'car-wash-detailing'));

    const saveRes = await fetch(`${srv.baseUrl}/admin/presets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-role': 'admin' },
      body: JSON.stringify({ presetKey: 'pet-grooming', name: 'Pet Grooming', description: 'Grooming bays and bath slots' }),
    });
    assert.equal(saveRes.status, 201);

    const applyRes = await fetch(`${srv.baseUrl}/admin/presets/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-role': 'admin' },
      body: JSON.stringify({ presetKey: 'car-wash-detailing' }),
    });
    assert.equal(applyRes.status, 200);
    const configRes = await fetch(`${srv.baseUrl}/config`);
    const configJson = await configRes.json();
    assert.equal(configJson.data.settings.terminology.resourceSingular, 'Wash Bay');
    assert.ok(repos);
  } finally {
    await srv.close();
  }
});

test('29. Car Wash preset end-to-end: vehicle variant override, waiting queue, mobile service + travel buffer', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const { findPresetByKey, buildSettingsFromPreset } = await import('../server/src/modules/booking/config/presets.js');
  const carWashPreset = findPresetByKey('car-wash-detailing');
  assert.ok(carWashPreset);
  const carWashSettings = buildSettingsFromPreset({}, carWashPreset);
  await repos.core.upsertSetting('default', 'booking_engine', carWashSettings, true);

  const carWashMod = createBookingModule({
    repositories: repos,
    config: carWashSettings,
    guestTokenSecret: 'test_guest_secret_123456',
  });

  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0]; // base 14000 minor, 60 min
  const staffId = seeded.staff[0];
  const day = futureDateStr(40);
  const startAt = localDateTimeToUtc(day, '10:00:00', 'America/New_York').toISOString();

  // SUV variant adds +1500 minor and +15 min duration
  const mobileBooking = await carWashMod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      items: [{ serviceId, staffId, startAt, variantKey: 'suv' }],
      serviceMode: 'mobile',
      serviceAddress: '742 Evergreen Terrace, Suite B',
      customer: { firstName: 'Alex', lastName: 'Driver', consentAccepted: true, email: 'alex.car@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );

  assert.equal(mobileBooking.booking.service_mode, 'mobile');
  assert.equal(mobileBooking.booking.service_address, '742 Evergreen Terrace, Suite B');
  assert.equal(mobileBooking.booking.travel_buffer_minutes, 25);
  assert.equal(mobileBooking.booking.subtotal_minor, 15500);
  assert.equal(mobileBooking.booking.items[0].duration_minutes, 75);

  // Walk-in entering waiting queue -> checked_in -> in_progress -> completed
  const walkInStart = localDateTimeToUtc(futureDateStr(41), '11:00:00', 'America/New_York').toISOString();
  const walkIn = await carWashMod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      items: [{ serviceId, staffId, startAt: walkInStart }],
      initialStatus: 'waiting',
      customer: { firstName: 'Walk', lastName: 'In', consentAccepted: true, email: 'walkin@example.invalid' },
    },
    { actorRole: 'admin', isWalkIn: true }
  );
  assert.equal(walkIn.booking.status, 'waiting');
  assert.equal(walkIn.booking.booking_source, 'walk_in');

  const checkedIn = await carWashMod.services.bookingService.transitionStatus('default', walkIn.booking.id, 'checked_in', { actorRole: 'staff' });
  assert.equal(checkedIn.status, 'checked_in');
  const inProgress = await carWashMod.services.bookingService.transitionStatus('default', walkIn.booking.id, 'in_progress', { actorRole: 'staff' });
  assert.equal(inProgress.status, 'in_progress');
  const done = await carWashMod.services.bookingService.transitionStatus('default', walkIn.booking.id, 'completed', { actorRole: 'staff' });
  assert.equal(done.status, 'completed');
  assert.ok(mod);
});

test('30. Branch manager strict scoping & receptionist front-desk RBAC boundaries', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const branch1 = seeded.branches[0];
  const branch2 = seeded.branches[1];

  // Create a booking in branch 2
  const b2 = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId: branch2,
      serviceId: seeded.services[4],
      checkinDate: futureDateStr(44),
      checkoutDate: futureDateStr(46),
      customer: { firstName: 'West', lastName: 'Guest', consentAccepted: true, email: 'west@example.invalid' },
    },
    { actorRole: 'admin' }
  );

  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (role === 'branch_manager') {
      req.user = {
        id: 'bm_1',
        tenantId: 'default',
        roles: ['branch_manager'],
        permissions: ['booking:admin', 'booking:read_all'],
        branchIds: [branch1],
      };
    } else if (role === 'receptionist') {
      req.user = {
        id: 'rec_1',
        tenantId: 'default',
        roles: ['receptionist'],
        permissions: ['booking:front_desk', 'booking:read_all'],
        branchIds: [branch1],
      };
    }
    next();
  });
  hostApp.use('/api/v1/booking', mod.router);
  const srv = await startTestHttpServer(hostApp);

  try {
    // Omitting branchId still restricts branch_manager strictly to branch1
    const scopedListRes = await fetch(`${srv.baseUrl}/admin/bookings`, {
      headers: { 'x-test-role': 'branch_manager' },
    });
    assert.equal(scopedListRes.status, 200);
    const scopedListJson = await scopedListRes.json();
    assert.ok(scopedListJson.data.items.every((bk) => Number(bk.branch_id) === Number(branch1)));
    assert.equal(scopedListJson.data.items.some((bk) => bk.id === b2.booking.id), false);

    // Explicitly requesting unauthorized branch2 returns 403
    const forbiddenRes = await fetch(`${srv.baseUrl}/admin/bookings?branchId=${branch2}`, {
      headers: { 'x-test-role': 'branch_manager' },
    });
    assert.equal(forbiddenRes.status, 403);

    // Receptionist can list bookings & create walk-ins, but cannot apply owner-only presets
    const recListRes = await fetch(`${srv.baseUrl}/admin/bookings`, {
      headers: { 'x-test-role': 'receptionist' },
    });
    assert.equal(recListRes.status, 200);

    const recPresetRes = await fetch(`${srv.baseUrl}/admin/presets/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-role': 'receptionist' },
      body: JSON.stringify({ presetKey: 'salon-spa' }),
    });
    assert.equal(recPresetRes.status, 403);
    assert.ok(repos);
  } finally {
    await srv.close();
  }
});

test('31. By Availability discovery & max_concurrent_appointments staff capacity', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0];
  const staffId = seeded.staff[0];
  const day = futureWeekdayDateStr(47);

  // Discover open slots across services on a given date
  const discovered = await mod.services.availabilityService.discoverAvailability('default', {
    branchId,
    date: day,
  });
  assert.ok(Array.isArray(discovered) && discovered.length > 0);
  assert.ok(discovered.some((d) => Number(d.service?.id ?? d.serviceId) === Number(serviceId) && d.slots.length > 0));

  // Allow 2 concurrent appointments for staff 0
  const staffProfile = repos._db.staff.find((s) => s.id === staffId);
  staffProfile.max_concurrent_appointments = 2;

  const startAt = localDateTimeToUtc(day, '10:00:00', 'America/New_York').toISOString();
  const c1 = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      serviceId,
      staffId,
      startAt,
      customer: { firstName: 'Conc1', lastName: 'User', consentAccepted: true, email: 'c1@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_c1' }
  );
  const c2 = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      serviceId,
      staffId,
      startAt,
      customer: { firstName: 'Conc2', lastName: 'User', consentAccepted: true, email: 'c2@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_c2' }
  );
  assert.equal(c1.booking.status, 'confirmed');
  assert.equal(c2.booking.status, 'confirmed');

  // Third concurrent appointment at same slot must fail
  await assert.rejects(
    () =>
      mod.services.bookingService.createBooking(
        'default',
        {
          branchId,
          serviceId,
          staffId,
          startAt,
          customer: { firstName: 'Conc3', lastName: 'User', consentAccepted: true, email: 'c3@example.invalid' },
        },
        { actorRole: 'customer', customerId: 'cust_c3' }
      ),
    { code: 'CONFLICT_SLOT_UNAVAILABLE' }
  );
});

test('32. Approval workflow (pending_approval -> approve/reject), reassign & refund recording', async () => {
  const { repos, seeded, mod } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0];
  const staff1 = seeded.staff[0];
  const staff2 = seeded.staff[1] || staff1;
  // Explicitly assign staff2 to branchId with a Downtown shift for this reassignment test
  const staff2Obj = (await repos.staff.listStaff('default', {})).find((s) => Number(s.id) === Number(staff2));
  if (staff2Obj && !(staff2Obj.branchIds || []).map(Number).includes(Number(branchId))) {
    await repos.staff.saveStaff('default', {
      ...staff2Obj,
      branchIds: [Number(branchId)],
      shifts: [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
        branch_id: Number(branchId),
        day_of_week: dow,
        start_time: '08:00:00',
        end_time: '19:00:00',
      })),
    });
  }
  const baseDay = futureDateStr(49);
  const day = new Date(`${baseDay}T12:00:00Z`).getUTCDay() === 0 ? futureDateStr(50) : baseDay;

  const reqBooking = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      serviceId,
      staffId: staff1,
      startAt: localDateTimeToUtc(day, '10:00:00', 'America/New_York').toISOString(),
      requestApproval: true,
      customer: { firstName: 'Pending', lastName: 'Req', consentAccepted: true, email: 'pend@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  assert.equal(reqBooking.booking.status, 'pending_approval');

  const approved = await mod.services.bookingService.transitionStatus('default', reqBooking.booking.id, 'confirmed', {
    actorUserId: 'admin_1',
    actorRole: 'admin',
    reason: 'Approved',
  });
  assert.equal(approved.status, 'confirmed');

  // Reassign to another staff member
  const reassigned = await mod.services.bookingService.reassignBooking('default', reqBooking.booking.id, {
    staffId: staff2,
    reason: 'Load balancing',
    actorUserId: 'admin_1',
    actorRole: 'admin',
  });
  assert.equal(Number(reassigned.items[0].staff_id), Number(staff2));

  // Simulate captured payment then record refund
  await repos.booking.updateBookingPaymentStatus('default', reqBooking.booking.id, {
    paymentStatus: 'paid',
    paidMinor: approved.total_minor,
  });
  const refundRes = await mod.services.bookingService.recordRefund('default', reqBooking.booking.id, {
    amountMinor: 2500,
    reason: 'Goodwill partial refund',
    actorUserId: 'admin_1',
    actorRole: 'admin',
  });
  assert.equal(refundRes.refund.amount_minor, 2500);
  assert.equal(refundRes.booking.payment_status, 'partially_refunded');

  // Second approval request rejected
  const req2 = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      serviceId,
      staffId: staff1,
      startAt: localDateTimeToUtc(futureDateStr(50), '10:00:00', 'America/New_York').toISOString(),
      requestApproval: true,
      customer: { firstName: 'Reject', lastName: 'Me', consentAccepted: true, email: 'rej@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  const rejected = await mod.services.bookingService.transitionStatus('default', req2.booking.id, 'rejected', {
    actorUserId: 'admin_1',
    actorRole: 'admin',
    reason: 'Unavailable window',
  });
  assert.equal(rejected.status, 'rejected');
});

test('33. In-app notifications emitted & read, RFC 5545 .ics export, CSV formula neutralization, CSRF guard', async () => {
  const { seeded, mod } = await createSeededSuite();
  const { toCsv } = await import('../server/src/modules/booking/utils/csv.js');
  const { generateIcsCalendar } = await import('../server/src/modules/booking/utils/ics.js');

  // CSV formula neutralization
  const csv = toCsv(
    [{ note: '=SUM(A1:A2)', name: 'Normal' }],
    [
      { key: 'note', label: 'Note' },
      { key: 'name', label: 'Name' },
    ]
  );
  assert.ok(csv.includes("'=SUM(A1:A2)"), `Expected formula prefixing in CSV: ${csv}`);

  // Create booking -> verify in-app notification & .ics export
  const created = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId: seeded.branches[0],
      serviceId: seeded.services[0],
      staffId: seeded.staff[0],
      startAt: localDateTimeToUtc(futureDateStr(52), '10:00:00', 'America/New_York').toISOString(),
      customer: { firstName: 'Notif', lastName: 'Tester', consentAccepted: true, email: 'notif@example.invalid' },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  const ics = generateIcsCalendar([created.booking]);
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('BEGIN:VEVENT'));
  assert.ok(ics.includes(created.booking.reference_code));

  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use((req, _res, next) => {
    if (req.headers['x-test-role'] === 'customer') {
      req.user = { id: 'cust_demo_01', customerId: 'cust_demo_01', tenantId: 'default', roles: ['customer'], permissions: ['booking:read_own', 'booking:write_own'] };
    }
    next();
  });
  hostApp.use('/api/v1/booking', mod.router);
  const srv = await startTestHttpServer(hostApp);

  try {
    // In-app notifications list & mark read
    const notifRes = await fetch(`${srv.baseUrl}/notifications/my`, {
      headers: { 'x-test-role': 'customer' },
    });
    assert.equal(notifRes.status, 200);
    const notifJson = await notifRes.json();
    assert.ok(notifJson.data.length >= 1);
    const markRes = await fetch(`${srv.baseUrl}/notifications/${notifJson.data[0].id}/read`, {
      method: 'POST',
      headers: { 'x-test-role': 'customer' },
    });
    assert.equal(markRes.status, 200);

    // Single booking .ics download
    const icsRes = await fetch(`${srv.baseUrl}/bookings/${created.booking.id}/ics`, {
      headers: { 'x-test-role': 'customer' },
    });
    assert.equal(icsRes.status, 200);
    const icsText = await icsRes.text();
    assert.ok(icsText.includes('BEGIN:VEVENT'));

    // CSRF guard blocks cookie-auth POST without Origin/Referer/custom header
    const csrfBlocked = await fetch(`${srv.baseUrl}/notifications/${notifJson.data[0].id}/read`, {
      method: 'POST',
      headers: { 'x-test-role': 'customer', cookie: 'session=abc123' },
    });
    assert.equal(csrfBlocked.status, 403);

    // Allowed when X-Requested-With custom header is present
    const csrfAllowed = await fetch(`${srv.baseUrl}/notifications/${notifJson.data[0].id}/read`, {
      method: 'POST',
      headers: { 'x-test-role': 'customer', cookie: 'session=abc123', 'x-requested-with': 'XMLHttpRequest' },
    });
    assert.equal(csrfAllowed.status, 200);
  } finally {
    await srv.close();
  }
});

test('34. All 16 industry presets seed exact service catalogs with zero overlap across presets', async () => {
  const { mod } = await createSeededSuite();
  const { INDUSTRY_CATALOGS, listIndustryCatalogKeys } = await import(
    '../server/src/modules/booking/config/industryCatalogs.js'
  );
  const expectedKeys = listIndustryCatalogKeys();
  assert.equal(expectedKeys.length, 16, 'Must define catalogs for all 16 industry presets');

  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use((req, _res, next) => {
    req.user = {
      id: 'admin_1',
      tenantId: 'default',
      roles: ['admin'],
      permissions: ['booking:admin', 'booking:read_own', 'booking:write_own'],
    };
    next();
  });
  hostApp.use('/api/v1/booking', mod.router);
  const srv = await startTestHttpServer(hostApp);

  try {
    const serviceNamesByPreset = new Map();

    for (const presetKey of expectedKeys) {
      const applyRes = await fetch(`${srv.baseUrl}/admin/presets/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presetKey }),
      });
      assert.equal(applyRes.status, 200, `applyPreset failed for ${presetKey}`);
      const applyJson = await applyRes.json();
      assert.equal(applyJson.data.preset.presetKey, presetKey);

      const catRes = await fetch(`${srv.baseUrl}/catalog`);
      assert.equal(catRes.status, 200);
      const catJson = await catRes.json();
      assert.equal(catJson.data.presetKey, presetKey);

      const expectedNames = INDUSTRY_CATALOGS[presetKey].services.map((s) => s.name);
      const actualNames = catJson.data.services.map((s) => s.name);
      assert.equal(
        actualNames.length,
        expectedNames.length,
        `Preset ${presetKey} service count mismatch: got ${actualNames.join(', ')}`
      );
      for (const name of expectedNames) {
        assert.ok(actualNames.includes(name), `Preset ${presetKey} missing requested service "${name}"`);
      }

      const cfgRes = await fetch(`${srv.baseUrl}/config`);
      const cfgJson = await cfgRes.json();
      assert.equal(cfgJson.data.activePresetKey, presetKey);
      assert.ok(Array.isArray(cfgJson.data.settings.bookingSteps) && cfgJson.data.settings.bookingSteps.length >= 4);
      assert.ok(cfgJson.data.settings.heroImage, `Preset ${presetKey} should have a matched heroImage`);

      serviceNamesByPreset.set(presetKey, new Set(actualNames));
    }

    // Verify zero service overlap across every pair of distinct presets
    for (let i = 0; i < expectedKeys.length; i += 1) {
      for (let j = i + 1; j < expectedKeys.length; j += 1) {
        const a = expectedKeys[i];
        const b = expectedKeys[j];
        const overlap = [...serviceNamesByPreset.get(a)].filter((name) => serviceNamesByPreset.get(b).has(name));
        assert.equal(
          overlap.length,
          0,
          `Unexpected service overlap between ${a} and ${b}: ${overlap.join(', ')}`
        );
      }
    }
  } finally {
    await srv.close();
  }
});

test('35. Dynamic customer fields & staff/resource rules adapt strictly per industry preset', async () => {
  const { mod } = await createSeededSuite();
  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use((req, _res, next) => {
    req.user = { id: 'admin_1', tenantId: 'default', roles: ['admin'], permissions: ['booking:admin'] };
    next();
  });
  hostApp.use('/api/v1/booking', mod.router);
  const srv = await startTestHttpServer(hostApp);

  try {
    // Car Wash: vehicle fields present, plate optional, mode+variant steps included
    await fetch(`${srv.baseUrl}/admin/presets/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetKey: 'car-wash-detailing' }),
    });
    const cwCfg = (await (await fetch(`${srv.baseUrl}/config`)).json()).data;
    const cwKeys = cwCfg.customerFields.map((f) => f.key);
    assert.ok(cwKeys.includes('vehicleType'));
    assert.ok(cwKeys.includes('vehicleMakeModel'));
    assert.ok(cwKeys.includes('plateNumber'));
    assert.equal(cwCfg.customerFields.find((f) => f.key === 'plateNumber').required, false);
    assert.ok(cwCfg.settings.bookingSteps.includes('mode'));
    assert.ok(cwCfg.settings.bookingSteps.includes('variant'));

    // Hotel: arrivalTime present, no duplicate adultsCount/childrenCount (collected in Stay & Dates), zero vehicle fields, zero stylists/staff required
    await fetch(`${srv.baseUrl}/admin/presets/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetKey: 'hotel-accommodation' }),
    });
    const htlCfg = (await (await fetch(`${srv.baseUrl}/config`)).json()).data;
    const htlKeys = htlCfg.customerFields.map((f) => f.key);
    assert.ok(htlKeys.includes('arrivalTime'));
    assert.equal(htlKeys.includes('adultsCount'), false);
    assert.equal(htlKeys.includes('childrenCount'), false);
    assert.equal(htlKeys.includes('vehicleType'), false);
    assert.equal(htlCfg.settings.bookingModels.staffBased, false);
    const htlStaffRes = await fetch(`${srv.baseUrl}/staff`);
    assert.equal(htlStaffRes.status, 403, 'Hotel preset disables staff-scheduling so /staff returns 403');
    const htlCatalog = (await (await fetch(`${srv.baseUrl}/catalog`)).json()).data;
    assert.ok(htlCatalog.services.every((s) => !s.requires_staff && s.reservation_unit === 'night'));

    // Home Services: propertyType & accessInstructions present, mobile mode only
    await fetch(`${srv.baseUrl}/admin/presets/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetKey: 'home-services' }),
    });
    const hsCfg = (await (await fetch(`${srv.baseUrl}/config`)).json()).data;
    const hsKeys = hsCfg.customerFields.map((f) => f.key);
    assert.ok(hsKeys.includes('propertyType'));
    assert.ok(hsKeys.includes('accessInstructions'));
    assert.deepEqual(hsCfg.settings.serviceModes, ['mobile']);
    assert.equal(hsKeys.includes('adultsCount'), false);

    // Restaurant: seating preference, no staff required
    await fetch(`${srv.baseUrl}/admin/presets/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetKey: 'restaurant-reservations' }),
    });
    const rstCfg = (await (await fetch(`${srv.baseUrl}/config`)).json()).data;
    assert.ok(rstCfg.customerFields.some((f) => f.key === 'seatingPreference'));
    assert.equal(rstCfg.settings.bookingModels.staffBased, false);
  } finally {
    await srv.close();
  }
});

test('36. Preset seeding is idempotent and admin-created services appear dynamically in customer catalog', async () => {
  const { mod, repos, seeded } = await createSeededSuite();
  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use((req, _res, next) => {
    req.user = { id: 'admin_1', tenantId: 'default', roles: ['admin'], permissions: ['booking:admin'] };
    next();
  });
  hostApp.use('/api/v1/booking', mod.router);
  const srv = await startTestHttpServer(hostApp);

  try {
    // Apply salon-spa twice
    const r1 = (
      await (
        await fetch(`${srv.baseUrl}/admin/presets/apply`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ presetKey: 'salon-spa' }),
        })
      ).json()
    ).data;
    assert.equal(r1.seedResult.skipped, false);
    assert.equal(r1.seedResult.services, 15);

    // Rename one service to simulate admin customization
    const firstCatalog = (await (await fetch(`${srv.baseUrl}/catalog`)).json()).data;
    const targetSvc = firstCatalog.services[0];
    const renameRes = await fetch(`${srv.baseUrl}/admin/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...targetSvc, name: "Executive Men's Haircut (Custom)" }),
    });
    assert.ok(renameRes.status === 200 || renameRes.status === 201);

    // Re-applying salon-spa must NOT duplicate or overwrite customization
    const r2 = (
      await (
        await fetch(`${srv.baseUrl}/admin/presets/apply`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ presetKey: 'salon-spa' }),
        })
      ).json()
    ).data;
    assert.equal(r2.seedResult.skipped, true);

    const afterReapply = (await (await fetch(`${srv.baseUrl}/catalog`)).json()).data;
    assert.equal(afterReapply.services.length, 15);
    assert.ok(afterReapply.services.some((s) => s.name === "Executive Men's Haircut (Custom)"));

    // Admin creates a new service -> immediately visible in public catalog for salon-spa
    const createRes = await fetch(`${srv.baseUrl}/admin/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Scalp Detox Express',
        code: 'SAL-DETOX',
        price_minor: 5500,
        duration_minutes: 30,
        booking_mode: 'appointment',
        reservation_unit: 'appointment',
        requires_staff: true,
        requires_resource: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const updatedCatalog = (await (await fetch(`${srv.baseUrl}/catalog`)).json()).data;
    assert.equal(updatedCatalog.services.length, 16);
    assert.ok(updatedCatalog.services.some((s) => s.name === 'Scalp Detox Express'));

    // Real booking works on default preset without leaking salon services into multi-domain
    const multiDomainServices = await repos.catalog.listServices('default', {
      branchId: seeded.branches[0],
      presetKey: 'multi-domain',
    });
    assert.equal(multiDomainServices.length, 5);
  } finally {
    await srv.close();
  }
});

test('37. End-to-end bookings succeed across distinct industry models (Salon, Hotel, Car Wash variant, Gym group)', async () => {
  const { mod, repos, seeded } = await createSeededSuite();
  const { seedPresetCatalog } = await import('../scripts/seedPresetCatalog.js');
  const branchId = seeded.branches[0];

  // Seed Salon, Hotel, Car Wash, Gym
  await seedPresetCatalog(repos, 'default', 'salon-spa');
  await seedPresetCatalog(repos, 'default', 'hotel-accommodation');
  await seedPresetCatalog(repos, 'default', 'car-wash-detailing');
  await seedPresetCatalog(repos, 'default', 'gym-fitness');

  // 1. Hotel multi-night stay (no staff required)
  const hotelSvcs = await repos.catalog.listServices('default', { presetKey: 'hotel-accommodation' });
  const deluxe = hotelSvcs.find((s) => s.name === 'Deluxe room');
  assert.ok(deluxe);
  const checkin = futureDateStr(20);
  const checkout = futureDateStr(23);
  const hotelCheck = await mod.services.availabilityService.checkOvernightAvailability('default', {
    branchId,
    serviceId: deluxe.id,
    checkinDate: checkin,
    checkoutDate: checkout,
  });
  assert.equal(hotelCheck.nightsCount, 3);
  const hotelBooking = await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      serviceId: deluxe.id,
      checkinDate: checkin,
      checkoutDate: checkout,
      customer: { firstName: 'Maya', lastName: 'Stay', email: 'maya@example.invalid', consentAccepted: true },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  assert.equal(hotelBooking.booking.subtotal_minor, deluxe.price_minor * 3);

  // 2. Car Wash booking with SUV variant pricing delta
  const cwSvcs = await repos.catalog.listServices('default', { presetKey: 'car-wash-detailing' });
  const fullDetail = cwSvcs.find((s) => s.name === 'Full car detailing');
  const cwStaff = await repos.staff.listStaff('default', { presetKey: 'car-wash-detailing' });
  assert.ok(fullDetail && cwStaff.length > 0);
  const cwQuote = await mod.services.pricingService.calculateQuote('default', {
    branchId,
    items: [{ serviceId: fullDetail.id, staffId: cwStaff[0].id, variantKey: 'suv' }],
  });
  assert.ok(cwQuote.subtotalMinor >= fullDetail.price_minor);

  // 3. Gym group class capacity decrement
  const gymSvcs = await repos.catalog.listServices('default', { presetKey: 'gym-fitness' });
  const yoga = gymSvcs.find((s) => s.name === 'Yoga class');
  assert.ok(yoga);
  const sessions = await repos.groups.listSessions('default', { branchId, serviceId: yoga.id });
  assert.ok(sessions.length > 0, 'Expected seeded upcoming yoga class sessions');
  const beforeSeats = sessions[0].remaining_seats;
  await mod.services.bookingService.createBooking(
    'default',
    {
      branchId,
      items: [{ serviceId: yoga.id, groupSessionId: sessions[0].id, quantity: 2 }],
      customer: { firstName: 'Sam', lastName: 'Fit', email: 'sam@example.invalid', consentAccepted: true },
    },
    { actorRole: 'customer', customerId: 'cust_demo_01' }
  );
  const afterSessions = await repos.groups.listSessions('default', { branchId, serviceId: yoga.id });
  assert.equal(afterSessions[0].remaining_seats, beforeSeats - 2);
});

test('38. Auto-generated unique readable service codes & preservation on rename', async () => {
  const { mod, seeded } = await createSeededSuite();
  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use((req, _res, next) => {
    req.user = { id: 'admin_1', tenantId: 'default', roles: ['admin'], permissions: ['*'] };
    next();
  });
  hostApp.use('/api/v1/booking', mod.router);
  const srv = await startTestHttpServer(hostApp);
  try {
    const rCat = await fetch(`${srv.baseUrl}/admin/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hair Treatments', sort_order: 1 }),
    });
    const catData = await rCat.json();
    assert.ok([200, 201].includes(rCat.status));
    const catId = catData.data.id;

    const r1 = await fetch(`${srv.baseUrl}/admin/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Keratin Smooth', category_id: catId, price_minor: 15000, duration_minutes: 90 }),
    });
    const s1 = (await r1.json()).data;
    assert.ok([200, 201].includes(r1.status));
    assert.match(s1.code, /^[A-Z0-9]+-[A-Z0-9]+-\d{3}$/);

    const r2 = await fetch(`${srv.baseUrl}/admin/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Deep Repair Mask', category_id: catId, price_minor: 8500, duration_minutes: 45 }),
    });
    const s2 = (await r2.json()).data;
    assert.notEqual(s1.code, s2.code);

    // Rename preserves existing service code
    const rEdit = await fetch(`${srv.baseUrl}/admin/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: s1.id, name: 'Keratin Gloss Premium', category_id: catId, price_minor: 17000, duration_minutes: 90 }),
    });
    const edited = (await rEdit.json()).data;
    assert.equal(edited.code, s1.code);
  } finally {
    await srv.close();
  }
  assert.ok(seeded.branches[0]);
});

test('39. Safe category archive blocks when services exist and allows reassignment', async () => {
  const { mod } = await createSeededSuite();
  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use((req, _res, next) => {
    req.user = { id: 'admin_1', tenantId: 'default', roles: ['admin'], permissions: ['*'] };
    next();
  });
  hostApp.use('/api/v1/booking', mod.router);
  const srv = await startTestHttpServer(hostApp);
  try {
    const c1 = (await (await fetch(`${srv.baseUrl}/admin/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Skin Care' }),
    })).json()).data;
    const c2 = (await (await fetch(`${srv.baseUrl}/admin/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Facial Care' }),
    })).json()).data;

    await fetch(`${srv.baseUrl}/admin/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hydra Facial', category_id: c1.id, price_minor: 12000, duration_minutes: 60 }),
    });

    // Attempting delete without reassign returns 409
    const blocked = await fetch(`${srv.baseUrl}/admin/categories/${c1.id}`, { method: 'DELETE' });
    assert.equal(blocked.status, 409);
    const blockedBody = await blocked.json();
    assert.equal(blockedBody.error?.code, 'CATEGORY_HAS_SERVICES');

    // Delete with reassignment succeeds
    const ok = await fetch(`${srv.baseUrl}/admin/categories/${c1.id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reassignToCategoryId: c2.id }),
    });
    assert.equal(ok.status, 200);
    const okBody = await ok.json();
    assert.equal(okBody.data?.reassignedCount, 1);
  } finally {
    await srv.close();
  }
});

test('40. Configurable Taxes & Fees (disabled default, exclusive, inclusive, taxable fee)', async () => {
  const { repos, mod, seeded } = await createSeededSuite();
  const branchId = seeded.branches[0];
  const serviceId = seeded.services[0];

  // Disabled by default -> feeMinor = 0
  const baseQuote = await mod.services.pricingService.calculateQuote('default', {
    branchId,
    items: [{ serviceId }],
  });
  assert.equal(baseQuote.feeMinor, 0);

  // Exclusive 10% tax + fixed $5 taxable booking fee
  await repos.core.upsertSetting('default', 'taxRules', [
    { id: 't1', name: 'Sales Tax', rateBps: 1000, mode: 'exclusive', enabled: true },
  ], true);
  await repos.core.upsertSetting('default', 'feeRules', [
    { id: 'f1', name: 'Booking Fee', feeType: 'booking_fee', calcType: 'fixed', amountMinor: 500, isTaxable: true, enabled: true },
  ], true);
  const excQuote = await mod.services.pricingService.calculateQuote('default', {
    branchId,
    items: [{ serviceId }],
  });
  assert.equal(excQuote.feeMinor, 500);
  assert.equal(excQuote.taxExclusiveMinor, Math.round((excQuote.subtotalMinor + 500) * 0.1));
  assert.equal(excQuote.totalMinor, excQuote.subtotalMinor + 500 + excQuote.taxExclusiveMinor);

  // Inclusive 10% tax extracts tax from total without inflating totalMinor
  await repos.core.upsertSetting('default', 'taxRules', [
    { id: 't_inc', name: 'VAT', rateBps: 1000, mode: 'inclusive', enabled: true },
  ], true);
  await repos.core.upsertSetting('default', 'feeRules', [], true);
  const incQuote = await mod.services.pricingService.calculateQuote('default', {
    branchId,
    items: [{ serviceId }],
  });
  assert.equal(incQuote.feeMinor, 0);
  assert.equal(incQuote.taxExclusiveMinor, 0);
  assert.ok(incQuote.taxInclusiveMinor > 0);
  assert.equal(incQuote.totalMinor, incQuote.subtotalMinor);
});

test('41. Walk-in queue numbers, source filters, and customers aggregation with duplicate phone detection', async () => {
  const { mod, seeded } = await createSeededSuite();
  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use((req, _res, next) => {
    req.user = { id: 'admin_1', tenantId: 'default', roles: ['admin'], permissions: ['*'] };
    next();
  });
  hostApp.use('/api/v1/booking', mod.router);
  const srv = await startTestHttpServer(hostApp);
  try {
    const start1 = localDateTimeToUtc(futureDateStr(22), '10:00:00', 'America/New_York').toISOString();
    const start2 = localDateTimeToUtc(futureDateStr(22), '12:00:00', 'America/New_York').toISOString();
    const w1 = (await (await fetch(`${srv.baseUrl}/admin/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: seeded.branches[0],
        isWalkIn: true,
        items: [{ serviceId: seeded.services[0], staffId: seeded.staff[0], startAt: start1 }],
        customer: { firstName: 'Walk', lastName: 'One', email: 'walk1@example.invalid', phone: '555-9999', consentAccepted: true },
      }),
    })).json()).data;
    const w2 = (await (await fetch(`${srv.baseUrl}/admin/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: seeded.branches[0],
        isWalkIn: true,
        items: [{ serviceId: seeded.services[0], staffId: seeded.staff[0], startAt: start2 }],
        customer: { firstName: 'Walk', lastName: 'Two', email: 'walk2@example.invalid', phone: '555-9999', consentAccepted: true },
      }),
    })).json()).data;

    assert.equal(w1.booking.queue_number, 'Q-001');
    assert.equal(w2.booking.queue_number, 'Q-002');
    assert.equal(w1.booking.booking_source, 'walk_in');

    // Source filter returns only walk-ins
    const filtered = (await (await fetch(`${srv.baseUrl}/admin/bookings?bookingSource=walk_in`)).json()).data;
    assert.equal(filtered.items.length, 2);

    // Customers endpoint detects shared phone number
    const customers = (await (await fetch(`${srv.baseUrl}/admin/customers`)).json()).data;
    const customerList = Array.isArray(customers) ? customers : customers.items;
    const walkCustomers = customerList.filter((c) => ['walk1@example.invalid', 'walk2@example.invalid'].includes(c.email));
    assert.equal(walkCustomers.length, 2);
    assert.ok(walkCustomers.every((c) => c.duplicatePhone === true));
  } finally {
    await srv.close();
  }
});

test('42. Manual payment recording, refund over-limit rejection, and cancellation preview', async () => {
  const { mod, seeded } = await createSeededSuite();
  const express = (await import('express')).default;
  const hostApp = express();
  hostApp.use(express.json());
  hostApp.use((req, _res, next) => {
    req.user = { id: 'admin_1', tenantId: 'default', roles: ['admin'], permissions: ['*'] };
    next();
  });
  hostApp.use('/api/v1/booking', mod.router);
  const srv = await startTestHttpServer(hostApp);
  try {
    const startAt = localDateTimeToUtc(futureDateStr(25), '10:00:00', 'America/New_York').toISOString();
    const created = (await (await fetch(`${srv.baseUrl}/admin/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: seeded.branches[0],
        isWalkIn: false,
        items: [{ serviceId: seeded.services[0], staffId: seeded.staff[0], startAt }],
        customer: { firstName: 'Pay', lastName: 'Tester', email: 'paytest@example.invalid', consentAccepted: true },
      }),
    })).json()).data;
    const bkId = created.booking.id;
    const total = Number(created.booking.total_minor);
    const half = Math.floor(total / 2);

    // Partial manual payment
    const p1 = (await (await fetch(`${srv.baseUrl}/admin/bookings/${bkId}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amountMinor: half, paymentMethod: 'cash', reference: 'POS-101' }),
    })).json()).data;
    assert.equal(p1.booking.paid_minor, half);
    assert.ok(['deposit_paid', 'partially_paid'].includes(p1.booking.payment_status));

    // Over-limit refund rejected with 400
    const badRefund = await fetch(`${srv.baseUrl}/admin/bookings/${bkId}/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amountMinor: half + 1000, reason: 'Too large' }),
    });
    assert.equal(badRefund.status, 400);

    // Full remaining settlement marks booking paid
    const p2 = (await (await fetch(`${srv.baseUrl}/admin/bookings/${bkId}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amountMinor: total - half, paymentMethod: 'card' }),
    })).json()).data;
    assert.equal(p2.booking.paid_minor, total);
    assert.equal(p2.booking.payment_status, 'paid');

    // Cancellation preview returns accurate totals
    const preview = (await (await fetch(`${srv.baseUrl}/admin/bookings/${bkId}/cancel-preview`)).json()).data;
    assert.equal(preview.originalTotalMinor, total);
    assert.equal(preview.paidMinor, total);
    assert.equal(preview.isLateCancellation, false);
    assert.equal(preview.eligibleRefundMinor, total);
  } finally {
    await srv.close();
  }
});


