import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';

function futureDate(daysAhead) {
  return new Date(Date.now() + daysAhead * 86400000).toISOString().slice(0, 10);
}

async function createHotelTestApp({ role = 'super_admin', branchIds = null } = {}) {
  const repos = createDevMemoryRepositories();
  await seedDatabase(repos, 'default');
  const mod = createBookingModule({
    repositories: repos,
    features: {
      booking_admin: true,
      booking_reports: true,
      staff_portal: true,
      resource_booking: true,
      multi_branch: true,
      'overnight-reservations': true,
    },
  });
  let currentActor = {
    id: role === 'super_admin' ? 'super_admin_1' : 'branch_admin_1',
    tenantId: 'default',
    roles: role === 'super_admin' ? ['admin', 'super_admin'] : ['branch_admin'],
    permissions: ['booking:admin', 'booking:front_desk'],
    ...(Array.isArray(branchIds) ? { branchIds } : {}),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const headerBranch = req.headers['x-test-branch-scope'];
    req.user = headerBranch
      ? {
          id: 'branch_admin_scoped',
          tenantId: 'default',
          roles: ['branch_admin'],
          permissions: ['booking:admin', 'booking:front_desk'],
          branchIds: headerBranch.split(',').map(Number).filter(Boolean),
        }
      : currentActor;
    next();
  });
  app.use('/api/booking', mod.router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/booking`;
  const applyRes = await fetch(`${baseUrl}/admin/presets/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ presetKey: 'hotel-accommodation' }),
  });
  assert.equal(applyRes.status, 200);
  const branchesJson = await (await fetch(`${baseUrl}/branches`)).json();
  return {
    repos,
    baseUrl,
    branches: branchesJson.data,
    setActor: (actor) => {
      currentActor = actor;
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('1. Multi-property hotel seeding provisions physical rooms & rate plans on ALL properties', async () => {
  const ctx = await createHotelTestApp();
  try {
    assert.ok(ctx.branches.length >= 2, 'Expected at least 2 seeded properties');
    const checkin = futureDate(5);
    const checkout = futureDate(7);
    for (const branch of ctx.branches) {
      const searchRes = await fetch(
        `${ctx.baseUrl}/availability/overnight/search?branchId=${branch.id}&checkinDate=${checkin}&checkoutDate=${checkout}&adults=2&children=0&roomsCount=1`
      );
      assert.equal(searchRes.status, 200);
      const body = await searchRes.json();
      assert.equal(body.success, true);
      assert.equal(body.data.nightsCount, 2);
      assert.ok(body.data.roomTypes.length > 0, `Property ${branch.name} should have room types`);
      const avail = body.data.roomTypes.filter((rt) => rt.available);
      assert.ok(avail.length > 0, `Property ${branch.name} should have available rooms, got: ${JSON.stringify(body.data.roomTypes)}`);
      assert.ok(Array.isArray(avail[0].variants) && avail[0].variants.length >= 2, 'Expected rate-plan variants on room types');
    }
  } finally {
    await ctx.close();
  }
});

test('2. Overnight room search reports STAY_RESTRICTION and OCCUPANCY_EXCEEDED accurately', async () => {
  const ctx = await createHotelTestApp();
  try {
    const branchId = ctx.branches[0].id;
    const sameDay = futureDate(6);
    const badRangeRes = await (
      await fetch(`${ctx.baseUrl}/availability/overnight/search?branchId=${branchId}&checkinDate=${sameDay}&checkoutDate=${sameDay}&adults=2&roomsCount=1`)
    ).json();
    assert.equal(badRangeRes.data.emptyReasonCode, 'STAY_RESTRICTION');
    assert.equal(badRangeRes.data.roomTypes.length, 0);

    const checkin = futureDate(6);
    const checkout = futureDate(8);
    const overOccRes = await (
      await fetch(`${ctx.baseUrl}/availability/overnight/search?branchId=${branchId}&checkinDate=${checkin}&checkoutDate=${checkout}&adults=10&children=0&roomsCount=1`)
    ).json();
    assert.equal(overOccRes.data.emptyReasonCode, 'OCCUPANCY_EXCEEDED');
    assert.equal(overOccRes.data.roomTypes.every((rt) => !rt.available), true);
  } finally {
    await ctx.close();
  }
});

test('3. Overnight hotel booking requires no staff, enforces check-in before check-out, marks room dirty on check-out, and keeps payment unpaid', async () => {
  const ctx = await createHotelTestApp();
  try {
    const branchId = ctx.branches[0].id;
    const checkin = futureDate(10);
    const checkout = futureDate(12);
    const search = (
      await (
        await fetch(`${ctx.baseUrl}/availability/overnight/search?branchId=${branchId}&checkinDate=${checkin}&checkoutDate=${checkout}&adults=2&roomsCount=1`)
      ).json()
    ).data;
    const roomType = search.roomTypes.find((rt) => rt.available);
    assert.ok(roomType, 'Expected an available room type');
    const assignedRoomId = roomType.availableRooms[0].id;

    // Create overnight booking without staff
    const createRes = await fetch(`${ctx.baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId,
        checkinDate: checkin,
        checkoutDate: checkout,
        adults: 2,
        children: 0,
        roomsCount: 1,
        paymentMode: 'pay_at_location',
        items: [
          {
            serviceId: roomType.serviceId,
            resourceIds: [assignedRoomId],
            quantity: 1,
          },
        ],
        customer: {
          firstName: 'Ada',
          lastName: 'Lovelace',
          email: 'ada.hotel@example.com',
          phone: '+15550001234',
          consentAccepted: true,
        },
      }),
    });
    assert.equal(createRes.status, 201, await createRes.clone().text());
    const booking = (await createRes.json()).data.booking;
    assert.equal(booking.status, 'confirmed');
    assert.notEqual(booking.payment_status, 'paid');

    // Check-out directly from confirmed MUST fail without override
    const earlyCheckout = await fetch(`${ctx.baseUrl}/admin/bookings/${booking.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    assert.equal(earlyCheckout.status, 409);

    // Check in (room is assigned)
    const checkInRes = await fetch(`${ctx.baseUrl}/admin/bookings/${booking.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'checked_in' }),
    });
    assert.equal(checkInRes.status, 200);
    assert.equal((await checkInRes.json()).data.status, 'checked_in');

    // Check out -> marks housekeeping dirty and preserves unpaid payment status
    const checkOutRes = await fetch(`${ctx.baseUrl}/admin/bookings/${booking.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    assert.equal(checkOutRes.status, 200);
    const checkedOut = (await checkOutRes.json()).data;
    assert.equal(checkedOut.status, 'completed');
    assert.notEqual(checkedOut.payment_status, 'paid', 'Payment must remain independent of check-out');

    const resourcesRes = (await (await fetch(`${ctx.baseUrl}/admin/resources?branchId=${branchId}`)).json()).data;
    const roomAfter = resourcesRes.resources.find((r) => Number(r.id) === Number(assignedRoomId));
    assert.equal(roomAfter.housekeeping_status, 'dirty');
  } finally {
    await ctx.close();
  }
});

test('4. Check-in is blocked without assigned room; same-day turnover succeeds', async () => {
  const ctx = await createHotelTestApp();
  try {
    const branchId = ctx.branches[0].id;
    const d1 = futureDate(15);
    const d2 = futureDate(17);
    const d3 = futureDate(19);
    const search = (
      await (
        await fetch(`${ctx.baseUrl}/availability/overnight/search?branchId=${branchId}&checkinDate=${d1}&checkoutDate=${d2}&adults=2&roomsCount=1`)
      ).json()
    ).data;
    const roomType = search.roomTypes.find((rt) => rt.available);
    const roomId = roomType.availableRooms[0].id;

    // Same-day turnover: Guest A d1 -> d2, Guest B d2 -> d3 on same room
    const bkA = (
      await (
        await fetch(`${ctx.baseUrl}/bookings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            branchId,
            checkinDate: d1,
            checkoutDate: d2,
            items: [{ serviceId: roomType.serviceId, resourceIds: [roomId], quantity: 1 }],
            customer: { firstName: 'GuestA', lastName: 'One', email: 'a@example.com', phone: '+15550001111', consentAccepted: true },
            paymentMode: 'pay_at_location',
          }),
        })
      ).json()
    ).data.booking;
    assert.ok(bkA?.id);

    const checkTurnover = (
      await (
        await fetch(
          `${ctx.baseUrl}/availability/overnight?branchId=${branchId}&serviceId=${roomType.serviceId}&checkinDate=${d2}&checkoutDate=${d3}&resourceId=${roomId}&adults=2&roomsCount=1`
        )
      ).json()
    ).data;
    assert.equal(checkTurnover.available, true, 'Same-day departure/arrival turnover should be available');

    // Strip room assignment via reassign and verify check-in is blocked
    const unassignRes = await fetch(`${ctx.baseUrl}/admin/bookings/${bkA.id}/reassign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: bkA.items[0].id, resourceIds: [], reason: 'Testing unassigned guard' }),
    });
    assert.equal(unassignRes.status, 200);

    const badCheckIn = await fetch(`${ctx.baseUrl}/admin/bookings/${bkA.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'checked_in' }),
    });
    assert.equal(badCheckIn.status, 409);
  } finally {
    await ctx.close();
  }
});

test('5. Availability blocks validate conflicts, support edit/extend & delete, and enforce branch RBAC', async () => {
  const ctx = await createHotelTestApp();
  try {
    const branchA = ctx.branches[0];
    const branchB = ctx.branches[1];
    const d1 = futureDate(22);
    const d2 = futureDate(24);
    const search = (
      await (
        await fetch(`${ctx.baseUrl}/availability/overnight/search?branchId=${branchA.id}&checkinDate=${d1}&checkoutDate=${d2}&adults=2&roomsCount=1`)
      ).json()
    ).data;
    const roomType = search.roomTypes.find((rt) => rt.available);
    const roomA = roomType.availableRooms[0];

    // Invalid end <= start
    const badDatesRes = await fetch(`${ctx.baseUrl}/admin/blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_id: branchA.id,
        target_type: 'resource',
        target_id: roomA.id,
        start_at: `${d2}T14:00:00.000Z`,
        end_at: `${d1}T11:00:00.000Z`,
        category: 'maintenance',
        reason: 'Invalid range',
      }),
    });
    assert.equal(badDatesRes.status, 400);

    // Cross-branch room mismatch
    const crossBranchRes = await fetch(`${ctx.baseUrl}/admin/blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_id: branchB.id,
        target_type: 'resource',
        target_id: roomA.id,
        start_at: `${d1}T14:00:00.000Z`,
        end_at: `${d2}T11:00:00.000Z`,
        category: 'maintenance',
        reason: 'Wrong branch',
      }),
    });
    assert.equal(crossBranchRes.status, 400);

    // Book roomA, then try blocking it -> 409 conflict WITHOUT cancelling reservation
    const bkRes = await fetch(`${ctx.baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: branchA.id,
        checkinDate: d1,
        checkoutDate: d2,
        items: [{ serviceId: roomType.serviceId, resourceIds: [roomA.id], quantity: 1 }],
        customer: { firstName: 'Grace', lastName: 'Hopper', email: 'grace@example.com', phone: '+15550002222', consentAccepted: true },
        paymentMode: 'pay_at_location',
      }),
    });
    const bk = (await bkRes.json()).data.booking;
    assert.equal(bk.status, 'confirmed');

    const conflictBlock = await fetch(`${ctx.baseUrl}/admin/blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_id: branchA.id,
        target_type: 'resource',
        target_id: roomA.id,
        start_at: `${d1}T14:00:00.000Z`,
        end_at: `${d2}T11:00:00.000Z`,
        category: 'renovation',
        reason: 'Painting',
      }),
    });
    assert.equal(conflictBlock.status, 409);
    const reloadedBk = (await (await fetch(`${ctx.baseUrl}/bookings/${bk.id}`)).json()).data;
    assert.equal(reloadedBk.status, 'confirmed', 'Existing booking must NEVER be silently cancelled');

    // Create valid block on later dates, edit/extend it, check branch RBAC, then delete
    const d5 = futureDate(30);
    const d6 = futureDate(32);
    const d7 = futureDate(34);
    const okBlock = await fetch(`${ctx.baseUrl}/admin/blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_id: branchA.id,
        target_type: 'resource',
        target_id: roomA.id,
        start_at: `${d5}T14:00:00.000Z`,
        end_at: `${d6}T11:00:00.000Z`,
        category: 'deep_cleaning',
        reason: 'Annual deep clean',
      }),
    });
    assert.equal(okBlock.status, 201);
    const blockId = (await okBlock.json()).data.id;

    // Branch B admin cannot update Branch A block or housekeeping
    const forbiddenHk = await fetch(`${ctx.baseUrl}/admin/resources/${roomA.id}/housekeeping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-branch-scope': String(branchB.id) },
      body: JSON.stringify({ status: 'inspecting' }),
    });
    assert.equal(forbiddenHk.status, 403);

    const forbiddenUpdate = await fetch(`${ctx.baseUrl}/admin/blocks/${blockId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-branch-scope': String(branchB.id) },
      body: JSON.stringify({ end_at: `${d7}T11:00:00.000Z` }),
    });
    assert.equal(forbiddenUpdate.status, 403);

    // Super admin extends block & updates housekeeping independently
    const extendRes = await fetch(`${ctx.baseUrl}/admin/blocks/${blockId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ end_at: `${d7}T11:00:00.000Z`, reason: 'Extended deep clean' }),
    });
    assert.equal(extendRes.status, 200);

    const hkRes = await fetch(`${ctx.baseUrl}/admin/resources/${roomA.id}/housekeeping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'clean', note: 'Ready for arrival' }),
    });
    assert.equal(hkRes.status, 200);
    assert.equal((await hkRes.json()).data.housekeeping_status, 'clean');

    const delRes = await fetch(`${ctx.baseUrl}/admin/blocks/${blockId}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  } finally {
    await ctx.close();
  }
});

test('Hotel wizard contract: authoritative pricing, rate-plan deltas, occupancy fields, multi-room booking, and guest fields', async () => {
  const ctx = await createHotelTestApp();
  try {
    // 1. Public config omits duplicate occupancy fields and marks direct overnight bookings supportsCart: false
    const cfgRes = await fetch(`${ctx.baseUrl}/config?presetKey=hotel-accommodation`);
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()).data;
    assert.equal(cfg.capabilities.supportsCart, false);
    const fieldKeys = (cfg.customerFields || []).map((f) => f.key);
    assert.ok(!fieldKeys.includes('adultsCount'), 'adultsCount must not be duplicated in guest details');
    assert.ok(!fieldKeys.includes('childrenCount'), 'childrenCount must not be duplicated in guest details');

    const branchA = cfg.branches[0];
    const d1 = futureDate(40);
    const d3 = futureDate(42); // 2 nights

    // 2. Search for 2 rooms across 2 nights for 4 adults
    const searchRes = await fetch(
      `${ctx.baseUrl}/availability/overnight/search?branchId=${branchA.id}&checkinDate=${d1}&checkoutDate=${d3}&adults=4&children=0&roomsCount=2`
    );
    assert.equal(searchRes.status, 200);
    const search = (await searchRes.json()).data;
    assert.equal(search.nightsCount, 2);

    const doubleRoom = search.roomTypes.find((rt) => rt.name.toLowerCase().includes('double'));
    assert.ok(doubleRoom, 'Expected Standard double room in search');
    assert.equal(doubleRoom.available, true);
    assert.equal(doubleRoom.pricingAvailable, true);
    assert.ok(doubleRoom.nightlyRateMinor > 0, 'Nightly rate must not be zero');
    assert.equal(doubleRoom.staySubtotalMinor, doubleRoom.nightlyRateMinor * 2 * 2, '2 nights x 2 rooms subtotal');
    assert.ok(doubleRoom.maxGuests > 0 && doubleRoom.maxGuestsPerRoom === doubleRoom.maxGuests, 'Occupancy fields must be defined');
    assert.equal(doubleRoom.totalCapacityForRooms, doubleRoom.maxGuests * 2);

    // 3. Rate-plan deltas (snake_case price_delta_minor) must match calculateQuote identically
    const breakfastPlan = doubleRoom.ratePlans.find((p) => p.variantKey === 'breakfast');
    assert.ok(breakfastPlan, 'Expected breakfast rate plan');
    assert.ok(breakfastPlan.priceDeltaMinor > 0);
    assert.equal(breakfastPlan.nightlyRateMinor, doubleRoom.nightlyRateMinor + breakfastPlan.priceDeltaMinor);

    const quoteRes = await fetch(`${ctx.baseUrl}/pricing/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: branchA.id,
        checkinDate: d1,
        checkoutDate: d3,
        adults: 4,
        children: 0,
        roomsCount: 2,
        nightsCount: 2,
        items: [{ serviceId: doubleRoom.serviceId, variantKey: 'breakfast', roomsCount: 2, checkinDate: d1, checkoutDate: d3, adults: 4, children: 0 }],
      }),
    });
    assert.equal(quoteRes.status, 200);
    const quote = (await quoteRes.json()).data;
    assert.equal(quote.totalMinor, breakfastPlan.totalMinor, 'Room card rate-plan price and calculateQuote must match identically');

    // 4. Confirm multi-room booking -> allocates 2 distinct room resources and matches quote total
    const bkRes = await fetch(`${ctx.baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: branchA.id,
        checkinDate: d1,
        checkoutDate: d3,
        adults: 4,
        children: 0,
        roomsCount: 2,
        participantCount: 4,
        variantKey: 'breakfast',
        items: [{ serviceId: doubleRoom.serviceId, variantKey: 'breakfast', roomsCount: 2 }],
        customer: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada.multi@example.com', phone: '+15550003333', consentAccepted: true },
        paymentMode: 'pay_at_location',
      }),
    });
    assert.equal(bkRes.status, 201);
    const bk = (await bkRes.json()).data.booking;
    assert.equal(bk.total_minor, breakfastPlan.totalMinor, 'Confirmed booking total must match authoritative quote');
    assert.equal(bk.items[0].resources.length, 2, 'Multi-room booking must allocate 2 distinct physical rooms');
  } finally {
    await ctx.close();
  }
});

