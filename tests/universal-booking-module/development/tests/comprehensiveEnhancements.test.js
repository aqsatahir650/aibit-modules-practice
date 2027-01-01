import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';
import {
  resolveOfferingConfig,
  validateOfferingAgainstConfig,
} from '../server/src/modules/booking/config/offeringConfig.js';
import {
  computeShiftDurationInfo,
  detectCrossBranchShiftConflicts,
  evaluateStaffServiceEligibility,
} from '../server/src/modules/booking/services/eligibilityService.js';
import { INDUSTRY_CATALOGS } from '../server/src/modules/booking/config/industryCatalogs.js';
import { resolveModulePath } from './helpers/moduleRoot.js';

async function startServer(repos, presetFeatures = {}) {
  const mod = createBookingModule({
    repositories: repos,
    features: {
      booking_admin: true,
      booking_reports: true,
      staff_portal: true,
      package_booking: true,
      resource_booking: true,
      multi_branch: true,
      ...presetFeatures,
    },
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = {
      id: 'super_admin_1',
      tenantId: 'default',
      roles: ['admin', 'super_admin'],
      permissions: ['booking:admin'],
    };
    next();
  });
  app.use('/api/booking', mod.router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/booking`;
  return {
    mod,
    baseUrl,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('1. Hotel offeringConfig rejects incompatible units, accepts night without minute duration, and persists/hydrates offeringExtensions', async () => {
  const hotelCfg = resolveOfferingConfig('hotel-accommodation');
  assert.equal(hotelCfg.showDuration, false);
  assert.equal(hotelCfg.durationRequired, false);
  assert.ok(hotelCfg.allowedUnits.includes('night'));
  assert.ok(!hotelCfg.allowedUnits.includes('appointment'));
  assert.ok(!hotelCfg.allowedUnits.includes('ticket'));

  const fieldErrors = validateOfferingAgainstConfig(
    { reservation_unit: 'appointment', booking_format: 'individual', pricing_type: 'fixed' },
    hotelCfg
  );
  assert.ok(fieldErrors.reservation_unit);
  assert.ok(fieldErrors.booking_format);

  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const srv = await startServer(repos);
  try {
    // Apply hotel preset
    const presetRes = await fetch(`${srv.baseUrl}/admin/presets/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetKey: 'hotel-accommodation' }),
    });
    assert.equal(presetRes.status, 200);

    // Public config exposes offeringConfig for hotel-accommodation
    const cfgRes = await (await fetch(`${srv.baseUrl}/config`)).json();
    assert.equal(cfgRes.data.offeringConfig.entitySingular, 'Room Type');
    assert.equal(cfgRes.data.offeringConfig.showDuration, false);

    // Reject appointment unit on hotel preset
    const rejectRes = await fetch(`${srv.baseUrl}/admin/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bad Hotel Offering',
        code: 'HTL-BAD',
        price_minor: 15000,
        booking_mode: 'overnight',
        reservation_unit: 'ticket',
        booking_format: 'date_range',
        requires_staff: false,
        requires_resource: true,
        status: 'active',
      }),
    });
    assert.equal(rejectRes.status, 400);

    // Accept night unit with NO minute duration + full room extension metadata
    const createRes = await fetch(`${srv.baseUrl}/admin/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Deluxe King Suite',
        code: 'HTL-DLX-K',
        price_minor: 20000,
        booking_mode: 'overnight',
        reservation_unit: 'night',
        booking_format: 'date_range',
        requires_staff: false,
        requires_resource: true,
        status: 'active',
        base_occupancy: 2,
        max_adults: 3,
        max_children: 1,
        extra_guest_fee_minor: 3500,
        weekend_price_minor: 25000,
        bed_configuration: '1 King Bed',
        room_size_sqm: 44,
        check_in_time: '14:00',
        check_out_time: '12:00',
        min_stay_nights: 2,
        max_stay_nights: 14,
        amenities: ['Wi-Fi', 'Balcony', 'Sea View'],
        branchIds: [seeded.branches[0]],
      }),
    });
    assert.equal(createRes.status, 201, await createRes.clone().text());
    const created = (await createRes.json()).data;

    // Hydrated on admin & public catalog
    const pubCat = (await (await fetch(`${srv.baseUrl}/catalog?branchId=${seeded.branches[0]}`)).json()).data;
    const room = pubCat.services.find((s) => Number(s.id) === Number(created.id));
    assert.ok(room, 'Created room type should appear in public catalog');
    assert.equal(room.max_adults, 3);
    assert.equal(room.weekend_price_minor, 25000);
    assert.equal(room.check_in_time, '14:00');
    assert.equal(room.check_out_time, '12:00');
    assert.equal(room.min_stay_nights, 2);
    assert.deepEqual(room.amenities, ['Wi-Fi', 'Balcony', 'Sea View']);
  } finally {
    await srv.close();
  }
});

test('2. Hotel overnight availability blocks maintenance/holds/day-use overlaps, allows turnover, honors check-in/out times, and computes nightlyBreakdown', async () => {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const branchId = seeded.branches[0];

  const roomServiceId = await repos.catalog.saveService('default', {
    name: 'Garden King Room',
    code: 'HTL-GRD-1',
    price_minor: 18000,
    duration_minutes: 1440,
    booking_mode: 'overnight',
    reservation_unit: 'night',
    requires_staff: false,
    requires_resource: true,
    is_active: 1,
    branch_ids: [branchId],
  });
  const roomResId = await repos.resource.saveResource('default', {
    branch_id: branchId,
    name: 'Room 101',
    code: 'RM-101',
    resource_type: 'room',
    sharing_mode: 'exclusive',
    capacity: 1,
    is_active: 1,
  });
  await repos.resource.linkServiceResources(roomServiceId, [{ resource_id: roomResId }]);
  await repos.core.upsertSetting(
    'default',
    'offeringExtensions',
    {
      [String(roomServiceId)]: {
        base_occupancy: 2,
        max_adults: 4,
        extra_guest_fee_minor: 4000,
        weekend_price_minor: 22000,
        check_in_time: '16:00',
        check_out_time: '10:00',
      },
    },
    true
  );

  const srv = await startServer(repos);
  try {
    const avail = srv.mod.services.availabilityService;
    const pricing = srv.mod.services.pricingService;

    // Clean check honors custom check-in/out times (2027-06-04 Fri -> 2027-06-06 Sun = 2 weekend nights)
    const okCheck = await avail.checkOvernightAvailability('default', {
      branchId,
      serviceId: roomServiceId,
      checkinDate: '2027-06-04',
      checkoutDate: '2027-06-06',
    });
    assert.equal(okCheck.nightsCount, 2);
    assert.equal(okCheck.checkInTime, '16:00');
    assert.equal(okCheck.checkOutTime, '10:00');
    assert.equal(Number(okCheck.resourceId), Number(roomResId));

    // Pricing returns nightlyBreakdown with weekend rate + extra guest fee for 3 guests (base 2 => 1 extra)
    const quote = await pricing.calculateQuote('default', {
      branchId,
      items: [
        {
          serviceId: roomServiceId,
          quantity: 2,
          checkinDate: '2027-06-04',
          checkoutDate: '2027-06-06',
          participantCount: 3,
        },
      ],
      participantCount: 3,
    });
    assert.equal(quote.lineItems[0].nightlyBreakdown.length, 2);
    assert.equal(quote.lineItems[0].nightlyBreakdown[0].rateType, 'weekend');
    assert.equal(quote.lineItems[0].nightlyBreakdown[0].baseRateMinor, 22000);
    assert.equal(quote.lineItems[0].nightlyBreakdown[0].extraGuestFeeMinor, 4000);
    assert.equal(quote.lineItems[0].extraGuestFeeTotalMinor, 8000);
    assert.equal(quote.lineItems[0].lineTotalMinor, 52000);

    // Same-day checkout/checkin turnover allowed when existing booking checks out 2027-06-04
    repos._db.bookings.push({
      id: 7101,
      tenant_id: 'default',
      branch_id: branchId,
      reference_code: 'HTL-TURNOVER',
      status: 'confirmed',
      payment_status: 'paid',
      booking_mode: 'overnight',
      checkin_date: '2027-06-02',
      checkout_date: '2027-06-04',
      participant_count: 2,
      start_at: '2027-06-02T16:00:00.000Z',
      end_at: '2027-06-04T10:00:00.000Z',
      _items: [
        {
          id: 71011,
          service_id: roomServiceId,
          quantity: 1,
          resources: [{ resource_id: roomResId }],
        },
      ],
    });
    const turnoverOk = await avail.checkOvernightAvailability('default', {
      branchId,
      serviceId: roomServiceId,
      checkinDate: '2027-06-04',
      checkoutDate: '2027-06-06',
    });
    assert.equal(Number(turnoverOk.resourceId), Number(roomResId));

    // Maintenance block on Room 101 blocks overnight stay
    const blkId = 9001;
    repos._db.blocks.push({
      id: blkId,
      tenant_id: 'default',
      branch_id: branchId,
      target_type: 'resource',
      target_id: roomResId,
      start_at: '2027-06-05T00:00:00.000Z',
      end_at: '2027-06-05T23:59:59.000Z',
      reason: 'AC Maintenance',
    });
    await assert.rejects(
      () =>
        avail.checkOvernightAvailability('default', {
          branchId,
          serviceId: roomServiceId,
          checkinDate: '2027-06-04',
          checkoutDate: '2027-06-06',
        }),
      (err) => err.statusCode === 409 && err.details?.reasonCode === 'RESOURCE_UNAVAILABLE'
    );
    repos._db.blocks = repos._db.blocks.filter((b) => b.id !== blkId);

    // Active slot hold blocks Room 101
    const holdId = 9002;
    repos._db.holds.push({
      id: holdId,
      tenant_id: 'default',
      branch_id: branchId,
      resource_ids_json: [roomResId],
      start_at: '2027-06-04T18:00:00.000Z',
      end_at: '2027-06-05T09:00:00.000Z',
      occupied_start_at: '2027-06-04T18:00:00.000Z',
      occupied_end_at: '2027-06-05T09:00:00.000Z',
      participant_count: 1,
      status: 'active',
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    });
    await assert.rejects(
      () =>
        avail.checkOvernightAvailability('default', {
          branchId,
          serviceId: roomServiceId,
          checkinDate: '2027-06-04',
          checkoutDate: '2027-06-06',
        }),
      (err) => err.statusCode === 409 && err.details?.reasonCode === 'RESOURCE_UNAVAILABLE'
    );
    repos._db.holds = repos._db.holds.filter((h) => h.id !== holdId);

    // Overlapping hourly / day-use booking sharing Room 101 blocks overnight stay
    repos._db.bookings.push({
      id: 7102,
      tenant_id: 'default',
      branch_id: branchId,
      reference_code: 'DAYUSE-1',
      status: 'confirmed',
      payment_status: 'paid',
      booking_mode: 'appointment',
      start_at: '2027-06-04T21:00:00.000Z',
      end_at: '2027-06-04T23:00:00.000Z',
      _items: [
        {
          id: 71021,
          service_id: roomServiceId,
          quantity: 1,
          start_at: '2027-06-04T21:00:00.000Z',
          end_at: '2027-06-04T23:00:00.000Z',
          occupied_start_at: '2027-06-04T21:00:00.000Z',
          occupied_end_at: '2027-06-04T23:00:00.000Z',
          resources: [{ resource_id: roomResId }],
        },
      ],
    });
    await assert.rejects(
      () =>
        avail.checkOvernightAvailability('default', {
          branchId,
          serviceId: roomServiceId,
          checkinDate: '2027-06-04',
          checkoutDate: '2027-06-06',
        }),
      (err) => err.statusCode === 409 && err.details?.reasonCode === 'RESOURCE_UNAVAILABLE'
    );
  } finally {
    await srv.close();
  }
});

test('3. Qualified staff availability uses evaluateStaffServiceEligibility and distinguishes NO_QUALIFIED_PROVIDER, PROVIDER_NOT_QUALIFIED, and requires_staff: false', async () => {
  const svc = { id: 10, category_id: 5, requires_staff: true };
  const catQualifiedStaff = {
    id: 101,
    is_active: true,
    branchIds: [1],
    categorySpecializations: [{ category_id: 5, branch_id: 1 }],
    services: [],
    excludedServiceIds: [],
  };
  const excludedStaff = {
    id: 102,
    is_active: true,
    branchIds: [1],
    categorySpecializations: [5],
    services: [],
    excludedServiceIds: [10],
  };

  assert.equal(evaluateStaffServiceEligibility(catQualifiedStaff, svc, { branchId: 1 }).eligible, true);
  assert.equal(evaluateStaffServiceEligibility(catQualifiedStaff, svc, { branchId: 2 }).eligible, false);
  assert.equal(evaluateStaffServiceEligibility(excludedStaff, svc, { branchId: 1 }).eligible, false);

  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const branchId = seeded.branches[0];
  const srv = await startServer(repos);
  try {
    const svcNoStaffId = await repos.catalog.saveService('default', {
      name: 'Self-Service Suite',
      code: 'SELF-01',
      price_minor: 5000,
      duration_minutes: 60,
      booking_mode: 'appointment',
      reservation_unit: 'hour',
      requires_staff: false,
      requires_resource: false,
      is_active: 1,
      branch_ids: [branchId],
    });
    const svcUnassignedId = await repos.catalog.saveService('default', {
      name: 'Unassigned Specialty',
      code: 'UNASS-01',
      price_minor: 9000,
      duration_minutes: 60,
      booking_mode: 'appointment',
      reservation_unit: 'appointment',
      requires_staff: true,
      requires_resource: false,
      is_active: 1,
      branch_ids: [branchId],
    });

    const targetDate = (() => {
      const d = new Date(Date.now() + 7 * 86400_000);
      return d.toISOString().slice(0, 10);
    })();
    const diagNoStaff = await srv.mod.services.availabilityService.diagnoseAvailability('default', {
      branchId,
      serviceId: svcNoStaffId,
      date: targetDate,
    });
    assert.ok(!JSON.stringify(diagNoStaff).includes('NO_QUALIFIED_PROVIDER'));

    const diagUnassigned = await srv.mod.services.availabilityService.diagnoseAvailability('default', {
      branchId,
      serviceId: svcUnassignedId,
      date: targetDate,
    });
    assert.ok(diagUnassigned.reasons.some((r) => r.code === 'NO_QUALIFIED_PROVIDER'));

    await assert.rejects(
      () =>
        srv.mod.services.availabilityService.validateExactWindow('default', {
          branchId,
          serviceId: svcUnassignedId,
          startAt: `${targetDate}T16:00:00.000Z`,
          endAt: `${targetDate}T17:00:00.000Z`,
        }),
      (err) => err.details?.reasonCode === 'NO_QUALIFIED_PROVIDER'
    );

    const anyStaffId = seeded.staff[0];
    await assert.rejects(
      () =>
        srv.mod.services.availabilityService.validateExactWindow('default', {
          branchId,
          serviceId: svcUnassignedId,
          staffId: anyStaffId,
          startAt: `${targetDate}T16:00:00.000Z`,
          endAt: `${targetDate}T17:00:00.000Z`,
        }),
      (err) => err.details?.reasonCode === 'PROVIDER_NOT_QUALIFIED'
    );
  } finally {
    await srv.close();
  }
});

test('4. Overnight shift 32-hour bug is fixed and morning tail wraps onto next day availability', async () => {
  const badInfo = computeShiftDurationInfo({
    day_of_week: 4,
    start_time: '09:00',
    end_time: '17:00',
    is_overnight: true,
  });
  assert.equal(badInfo.accidentalExtended, true);
  assert.equal(badInfo.durationMinutes, 480);

  const conflicts = detectCrossBranchShiftConflicts(
    [
      {
        branch_id: 1,
        day_of_week: 4,
        start_time: '09:00',
        end_time: '17:00',
        is_overnight: true,
        is_day_off: false,
      },
    ],
    []
  );
  assert.ok(conflicts.some((c) => c.conflictType === 'invalid_overnight'));

  const validInfo = computeShiftDurationInfo({
    day_of_week: 4,
    start_time: '22:00',
    end_time: '06:00',
    is_overnight: true,
  });
  assert.equal(validInfo.accidentalExtended, false);
  assert.equal(validInfo.durationMinutes, 480);
  assert.equal(validInfo.endsNextDay, true);

  // Verify availabilityService exposes Friday 00:00-06:00 morning tail from Thursday 22:00-06:00 shift
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const branchId = seeded.branches[0];
  const branchRec = await repos.branch.getBranchById('default', branchId);
  const fullHours = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
    day_of_week: d,
    open_time: '00:00:00',
    close_time: '23:59:00',
    is_closed: false,
    is_overnight: false,
  }));
  await repos.branch.saveBranch('default', { ...branchRec, timezone: 'UTC', operatingHours: fullHours });

  const nextThu = (() => {
    const d = new Date(Date.now() + 7 * 86400_000);
    while (d.getUTCDay() !== 4) d.setUTCDate(d.getUTCDate() + 1);
    return d;
  })();
  const nextFri = new Date(nextThu.getTime() + 86400_000);
  const nextFriStr = nextFri.toISOString().slice(0, 10);

  const nightSvcId = await repos.catalog.saveService('default', {
    name: 'Late Night Service',
    code: 'NIGHT-01',
    price_minor: 8000,
    duration_minutes: 60,
    booking_mode: 'appointment',
    reservation_unit: 'appointment',
    requires_staff: true,
    requires_resource: false,
    is_active: 1,
    branch_ids: [branchId],
  });
  const nightStaffId = await repos.staff.saveStaff('default', {
    display_name: 'Night Specialist',
    is_active: 1,
    branchIds: [branchId],
    services: [{ service_id: nightSvcId }],
    shifts: [
      {
        branch_id: branchId,
        day_of_week: 4, // Thursday
        start_time: '22:00:00',
        end_time: '06:00:00',
        is_overnight: 1,
        is_day_off: 0,
      },
    ],
  });

  const srv = await startServer(repos);
  try {
    const validated = await srv.mod.services.availabilityService.validateExactWindow('default', {
      branchId,
      serviceId: nightSvcId,
      staffId: nightStaffId,
      startAt: `${nextFriStr}T02:00:00.000Z`,
      endAt: `${nextFriStr}T03:00:00.000Z`,
    });
    assert.equal(Number(validated.staffId), Number(nightStaffId));
  } finally {
    await srv.close();
  }
});

test('5. Appointment lifecycle enforces required assignments before in_progress, allows audit-logged override, preserves payment status on completed, and reports integrity anomalies', async () => {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const branchId = seeded.branches[0];

  const reqSvcId = await repos.catalog.saveService('default', {
    name: 'Full Styling',
    code: 'LIFE-01',
    price_minor: 10000,
    duration_minutes: 60,
    requires_staff: true,
    requires_resource: false,
    is_active: 1,
    branch_ids: [branchId],
  });

  const booking = {
    id: 8801,
    tenant_id: 'default',
    branch_id: branchId,
    reference_code: 'LIFE-UNASSIGNED',
    status: 'confirmed',
    payment_status: 'unpaid',
    currency: 'USD',
    total_minor: 10000,
    paid_minor: 0,
    deposit_required_minor: 0,
    customer_first_name: 'Maya',
    customer_last_name: 'Test',
    customer_email: 'maya@example.invalid',
    start_at: '2027-06-08T10:00:00.000Z',
    end_at: '2027-06-08T11:00:00.000Z',
    _history: [],
    _items: [
      {
        id: 88011,
        service_id: reqSvcId,
        service_name_snapshot: 'Full Styling',
        staff_id: null,
        status: 'scheduled',
        requires_staff: 1,
        requires_resource: 0,
        resources: [],
      },
    ],
  };
  repos._db.bookings.push(booking);

  const srv = await startServer(repos);
  try {
    // Transition to in_progress blocked without assigned staff
    const blockedRes = await fetch(`${srv.baseUrl}/admin/bookings/${booking.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'in_progress' }),
    });
    assert.equal(blockedRes.status, 409);
    const blockedJson = await blockedRes.json();
    assert.ok(Array.isArray(blockedJson.error?.details?.missingAssignments));
    assert.ok(blockedJson.error.details.missingAssignments.length > 0);

    // Explicit override with reason succeeds & audit-logs
    const overrideRes = await fetch(`${srv.baseUrl}/admin/bookings/${booking.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'in_progress', override: true, reason: 'Emergency manager start' }),
    });
    assert.equal(overrideRes.status, 200);

    // Integrity report detects this invalid in_progress row non-destructively
    const intRes = await (await fetch(`${srv.baseUrl}/admin/bookings/integrity`)).json();
    assert.ok(intRes.data.issues.some((a) => Number(a.bookingId) === booking.id));

    // Completing does NOT auto-mark payment as paid
    const compRes = await fetch(`${srv.baseUrl}/admin/bookings/${booking.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    assert.equal(compRes.status, 200);
    const afterComplete = await repos.booking.getBookingById('default', booking.id);
    assert.equal(afterComplete.status, 'completed');
    assert.equal(afterComplete.payment_status, 'unpaid');
  } finally {
    await srv.close();
  }
});

test('6. Salon consultations are seeded cleanly and generic 60-Minute Specialist Consultation label is removed from seed.js', () => {
  const salonServices = INDUSTRY_CATALOGS['salon-spa']?.services || [];
  const codes = salonServices.map((s) => s.code);
  assert.ok(codes.includes('SAL-COLOR-CONSULT'));
  assert.ok(codes.includes('SAL-BRIDAL-CONSULT'));
  assert.ok(codes.includes('SAL-SKIN-CONSULT'));

  const seedContent = fs.readFileSync(
    resolveModulePath('scripts/seed.js'),
    'utf8'
  );
  assert.ok(!seedContent.includes('60-Minute Specialist Consultation'));
  assert.ok(seedContent.includes('Individual Consultation Session'));
});
