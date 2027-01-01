import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';

async function setupEnv({ presetKey = 'salon-spa' } = {}) {
  const repos = createDevMemoryRepositories();
  await seedDatabase(repos, 'default');
  const mod = createBookingModule({
    repositories: repos,
    presetKey,
    features: { packages: true, staffPortal: true },
    authAdapter: {
      getAuthenticatedUser: async (req) => {
        const role = req.headers['x-test-role'] || 'admin';
        if (role === 'anon') return null;
        return {
          id: `user_${role}`,
          tenantId: 'default',
          roles: [role],
          branchIds: [],
        };
      },
    },
    logger: { info() {}, warn() {}, error() {} },
  });

  const app = express();
  app.use(express.json());
  app.use('/api/booking', mod.router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/booking`;

  async function reqJson(path, { method = 'GET', body, role = 'admin', headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-test-role': role,
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json?.data !== undefined ? json.data : json, raw: json };
  }

  return {
    repos,
    reqJson,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function nextWeekdayIso(daysAhead = 2, hourUtc = 15, minuteUtc = 0) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  // Avoid Sunday in case default branch is closed on day 0
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(hourUtc, minuteUtc, 0, 0);
  return d.toISOString();
}

test('1. Atomic slot hold replacement preserves original hold on conflict and releases only after swap succeeds', async () => {
  const env = await setupEnv({ presetKey: 'salon-spa' });
  try {
    const branches = await env.repos.branch.listBranches('default', {});
    const branchId = branches[0].id;
    const services = await env.repos.catalog.listServices('default', { activeOnly: true });
    const service = services[0];
    const staffList = await env.repos.staff.listStaff('default', { activeOnly: true });
    const staffA = staffList[0];

    const slot1 = nextWeekdayIso(3, 15, 0);
    const slot2 = nextWeekdayIso(3, 17, 0);
    const slotBusy = nextWeekdayIso(3, 19, 0);

    // Create original hold on slot1
    const h1 = await env.reqJson('/holds', {
      method: 'POST',
      role: 'anon',
      body: { branchId, serviceId: service.id, staffId: staffA.id, startAt: slot1 },
    });
    assert.equal(h1.status, 201, `expected hold1 201, got ${h1.status}: ${JSON.stringify(h1.raw)}`);
    const hold1Token = h1.body.holdToken || h1.body.hold_token;
    assert.ok(hold1Token, 'hold1Token must exist');

    // Create another booking/hold blocking slotBusy
    const hBusy = await env.reqJson('/holds', {
      method: 'POST',
      role: 'anon',
      body: { branchId, serviceId: service.id, staffId: staffA.id, startAt: slotBusy },
    });
    assert.equal(hBusy.status, 201);

    // Attempting to replace hold1 with conflicting slotBusy MUST fail with 409 AND keep hold1 active
    const failSwap = await env.reqJson('/holds/replace', {
      method: 'POST',
      role: 'anon',
      body: { oldHoldToken: hold1Token, branchId, serviceId: service.id, staffId: staffA.id, startAt: slotBusy },
    });
    assert.equal(failSwap.status, 409, `expected 409 on conflicting swap, got ${failSwap.status}`);

    const hold1AfterFail = await env.repos.booking.getHoldByToken('default', hold1Token);
    assert.equal(hold1AfterFail.status, 'active', 'Original hold must remain active after failed replacement');

    // Valid replacement to slot2 MUST succeed and release old hold
    const okSwap = await env.reqJson('/holds/replace', {
      method: 'POST',
      role: 'anon',
      body: { oldHoldToken: hold1Token, branchId, serviceId: service.id, staffId: staffA.id, startAt: slot2 },
    });
    assert.equal(okSwap.status, 200, `expected 200 on valid swap, got ${okSwap.status}: ${JSON.stringify(okSwap.raw)}`);
    const hold2Token = okSwap.body.holdToken || okSwap.body.hold_token;
    assert.ok(hold2Token && hold2Token !== hold1Token);
    assert.equal(okSwap.body.replacedHoldToken, hold1Token, 'replacedHoldToken must reflect the released hold');

    const hold1AfterOk = await env.repos.booking.getHoldByToken('default', hold1Token);
    const hold2AfterOk = await env.repos.booking.getHoldByToken('default', hold2Token);
    assert.equal(hold1AfterOk.status, 'released', 'Old hold must be released only after new hold succeeds');
    assert.equal(hold2AfterOk.status, 'active', 'Replacement hold must be active');
  } finally {
    await env.close();
  }
});

test('2. In-place cart item update validates availability/eligibility without mutating original item on error', async () => {
  const env = await setupEnv({ presetKey: 'salon-spa' });
  try {
    const branches = await env.repos.branch.listBranches('default', {});
    const branchId = branches[0].id;
    const services = await env.repos.catalog.listServices('default', { activeOnly: true });
    const service = services[0];
    const staffList = await env.repos.staff.listStaff('default', { activeOnly: true });
    const staffA = staffList[0];

    const slot1 = nextWeekdayIso(4, 15, 0);
    const slot2 = nextWeekdayIso(4, 17, 0);
    const slotBlocked = nextWeekdayIso(4, 19, 0);
    const cartToken = `cart_test_${Date.now()}`;

    // Hold slot1 for our cart item
    const hold1 = await env.reqJson('/holds', {
      method: 'POST',
      role: 'anon',
      body: { branchId, serviceId: service.id, staffId: staffA.id, startAt: slot1 },
    });
    assert.equal(hold1.status, 201);
    const hold1Token = hold1.body.holdToken || hold1.body.hold_token;

    // Hold slotBlocked by another customer
    const busyHold = await env.reqJson('/holds', {
      method: 'POST',
      role: 'anon',
      body: { branchId, serviceId: service.id, staffId: staffA.id, startAt: slotBlocked },
    });
    assert.equal(busyHold.status, 201);

    // Add item to cart
    const addRes = await env.reqJson('/cart/items', {
      method: 'POST',
      role: 'anon',
      body: {
        cartToken,
        branchId,
        serviceId: service.id,
        staffId: staffA.id,
        startAt: slot1,
        quantity: 1,
        notes: 'Keep this note',
      },
    });
    assert.equal(addRes.status, 201, `addCartItem failed: ${JSON.stringify(addRes.body)}`);
    const item = addRes.body.cart?.items?.[0] || addRes.body.items?.[0];
    assert.ok(item?.id, 'Cart item ID must exist');

    // Editing notes with excludeHoldToken pointing at own hold MUST NOT self-conflict and preserves startAt
    const selfOk = await env.reqJson(`/cart/items/${item.id}`, {
      method: 'PATCH',
      role: 'anon',
      body: {
        cartToken,
        branchId,
        excludeHoldToken: hold1Token,
        patch: { notes: 'Updated note only' },
      },
    });
    assert.equal(selfOk.status, 200, `expected 200 with own excludeHoldToken, got ${selfOk.status}: ${JSON.stringify(selfOk.body)}`);
    assert.equal(selfOk.body.items[0].notes, 'Updated note only');
    assert.equal(selfOk.body.items[0].start_at, item.start_at, 'Unaffected start_at must be preserved');

    // Moving item onto blocked slot MUST fail with 409 AND leave original item unchanged
    const conflictPatch = await env.reqJson(`/cart/items/${item.id}`, {
      method: 'PATCH',
      role: 'anon',
      body: {
        cartToken,
        branchId,
        excludeHoldToken: hold1Token,
        patch: { startAt: slotBlocked },
      },
    });
    assert.equal(conflictPatch.status, 409, `expected 409 on blocked slot, got ${conflictPatch.status}`);

    const cartAfterFail = await env.reqJson(`/cart?cartToken=${encodeURIComponent(cartToken)}`, {
      role: 'anon',
    });
    assert.equal(cartAfterFail.status, 200);
    assert.equal(cartAfterFail.body.items[0].start_at, item.start_at, 'Original start_at must remain intact on failed edit');
    assert.equal(cartAfterFail.body.items[0].notes, 'Updated note only');

    // Valid move to slot2 succeeds and returns quote
    const validPatch = await env.reqJson(`/cart/items/${item.id}`, {
      method: 'PATCH',
      role: 'anon',
      body: {
        cartToken,
        branchId,
        excludeHoldToken: hold1Token,
        patch: { startAt: slot2 },
      },
    });
    assert.equal(validPatch.status, 200, `expected 200 on valid move, got ${validPatch.status}: ${JSON.stringify(validPatch.body)}`);
    assert.ok(new Date(validPatch.body.items[0].start_at).getTime() === new Date(slot2).getTime());
    assert.ok(validPatch.body.quote && typeof validPatch.body.quote.totalMinor === 'number');
    assert.equal(validPatch.body.items[0].notes, 'Updated note only', 'Omitted notes must be preserved');
  } finally {
    await env.close();
  }
});

test('3. Walk-in idempotency, existing booking check-in flow, and payment duplicate/overpayment guards', async () => {
  const env = await setupEnv({ presetKey: 'salon-spa' });
  try {
    const branches = await env.repos.branch.listBranches('default', {});
    const branchId = branches[0].id;
    const services = await env.repos.catalog.listServices('default', { activeOnly: true });
    const service = services[0];
    const staffList = await env.repos.staff.listStaff('default', { activeOnly: true });
    const staffA = staffList[0];

    // 3a. Walk-in creation with Idempotency-Key MUST NOT create duplicate bookings/tickets
    const walkInIdem = `wi_idem_${Date.now()}`;
    const wiPayload = {
      branchId,
      isWalkIn: true,
      bookingSource: 'walk_in',
      assignMode: 'waiting',
      estimatedWaitMinutes: 15,
      items: [{ serviceId: service.id, staffId: staffA.id, startAt: new Date().toISOString() }],
      customer: { firstName: 'Taylor', lastName: 'Guest', email: 'taylor.wi@example.com', phone: '555-0101', consentAccepted: true },
    };
    const wi1 = await env.reqJson('/admin/bookings', {
      method: 'POST',
      body: wiPayload,
      headers: { 'Idempotency-Key': walkInIdem },
    });
    const wi2 = await env.reqJson('/admin/bookings', {
      method: 'POST',
      body: wiPayload,
      headers: { 'Idempotency-Key': walkInIdem },
    });
    assert.equal(wi1.status, 201, `walk-in 1 failed: ${JSON.stringify(wi1.body)}`);
    assert.ok(wi2.status === 200 || wi2.status === 201);
    assert.equal(wi2.body.booking.id, wi1.body.booking.id, 'Duplicate walk-in submit must return same booking ID');
    assert.equal(wi2.body.booking.queue_number, wi1.body.booking.queue_number, 'Queue number must match');

    // 3b. Existing booking lifecycle: confirmed -> checked_in -> reassign -> in_progress -> completed
    const bkRes = await env.reqJson('/admin/bookings', {
      method: 'POST',
      body: {
        branchId,
        isWalkIn: false,
        bookingSource: 'receptionist',
        paymentMode: 'pay_at_location',
        items: [{ serviceId: service.id, staffId: null, startAt: nextWeekdayIso(5, 15, 0) }],
        customer: { firstName: 'Jordan', lastName: 'Client', email: 'jordan@example.com', phone: '555-0202', consentAccepted: true },
      },
    });
    assert.equal(bkRes.status, 201, `desk booking failed: ${JSON.stringify(bkRes.body)}`);
    const booking = bkRes.body.booking;
    assert.ok(booking.id);

    const checkin = await env.reqJson(`/admin/bookings/${booking.id}/status`, {
      method: 'POST',
      body: { status: 'checked_in', reason: 'Arrived at front desk' },
    });
    assert.equal(checkin.status, 200, `check-in failed: ${JSON.stringify(checkin.body)}`);

    const assign = await env.reqJson(`/admin/bookings/${booking.id}/reassign`, {
      method: 'POST',
      body: { itemId: booking.items?.[0]?.id || null, staffId: staffA.id, reason: 'Assigned at desk' },
    });
    assert.equal(assign.status, 200, `reassign failed: ${JSON.stringify(assign.body)}`);

    const start = await env.reqJson(`/admin/bookings/${booking.id}/status`, {
      method: 'POST',
      body: { status: 'in_progress', reason: 'Started service' },
    });
    assert.equal(start.status, 200, `start failed: ${JSON.stringify(start.body)}`);

    const complete = await env.reqJson(`/admin/bookings/${booking.id}/status`, {
      method: 'POST',
      body: { status: 'completed', reason: 'Completed service' },
    });
    assert.equal(complete.status, 200, `complete failed: ${JSON.stringify(complete.body)}`);

    // 3c. Payment guards: idempotency, overpayment, duplicate reference, cancelled booking
    const totalMinor = Number(booking.total_minor || 5000);
    const partialMinor = Math.max(100, Math.floor(totalMinor / 2));
    const payIdem = `pay_idem_${Date.now()}`;

    const pay1 = await env.reqJson(`/admin/bookings/${booking.id}/payments`, {
      method: 'POST',
      headers: { 'Idempotency-Key': payIdem },
      body: { amountMinor: partialMinor, paymentMethod: 'card', reference: 'POS-REF-100' },
    });
    assert.equal(pay1.status, 201, `payment 1 failed: ${JSON.stringify(pay1.body)}`);

    // Retry with same Idempotency-Key MUST NOT double-charge
    const payRetry = await env.reqJson(`/admin/bookings/${booking.id}/payments`, {
      method: 'POST',
      headers: { 'Idempotency-Key': payIdem },
      body: { amountMinor: partialMinor, paymentMethod: 'card', reference: 'POS-REF-100' },
    });
    assert.ok(payRetry.status === 200 || payRetry.status === 201);
    assert.equal(payRetry.body.paidMinor, pay1.body.paidMinor, 'Idempotent retry must not double-charge');

    // Different Idempotency-Key with SAME receipt reference MUST return 409
    const dupRef = await env.reqJson(`/admin/bookings/${booking.id}/payments`, {
      method: 'POST',
      headers: { 'Idempotency-Key': `pay_dup_${Date.now()}` },
      body: { amountMinor: 100, paymentMethod: 'card', reference: 'POS-REF-100' },
    });
    assert.equal(dupRef.status, 409, `expected 409 for duplicate reference, got ${dupRef.status}`);

    // Overpayment MUST return 400
    const overPay = await env.reqJson(`/admin/bookings/${booking.id}/payments`, {
      method: 'POST',
      headers: { 'Idempotency-Key': `pay_over_${Date.now()}` },
      body: { amountMinor: totalMinor + 5000, paymentMethod: 'cash' },
    });
    assert.equal(overPay.status, 400, `expected 400 for overpayment, got ${overPay.status}`);

    // Payment on cancelled booking MUST return 409
    const cancelBk = await env.reqJson('/admin/bookings', {
      method: 'POST',
      body: {
        branchId,
        isWalkIn: false,
        bookingSource: 'receptionist',
        items: [{ serviceId: service.id, startAt: nextWeekdayIso(6, 16, 0) }],
        customer: { firstName: 'Casey', lastName: 'Cancel', email: 'casey@example.com', consentAccepted: true },
      },
    });
    assert.equal(cancelBk.status, 201);
    await env.reqJson(`/admin/bookings/${cancelBk.body.booking.id}/status`, {
      method: 'POST',
      body: { status: 'cancelled', reason: 'No longer needed' },
    });
    const payCancelled = await env.reqJson(`/admin/bookings/${cancelBk.body.booking.id}/payments`, {
      method: 'POST',
      body: { amountMinor: 100, paymentMethod: 'cash' },
    });
    assert.equal(payCancelled.status, 409, `expected 409 paying cancelled booking, got ${payCancelled.status}`);
  } finally {
    await env.close();
  }
});

test('4. Preset adaptability smoke check: Car Wash & Detailing vs Salon terminology', async () => {
  const carEnv = await setupEnv();
  const salonEnv = await setupEnv();
  try {
    const applyCar = await carEnv.reqJson('/admin/presets/apply', {
      method: 'POST',
      body: { presetKey: 'car-wash-detailing', resetFeatures: true },
    });
    const applySalon = await salonEnv.reqJson('/admin/presets/apply', {
      method: 'POST',
      body: { presetKey: 'salon-spa', resetFeatures: true },
    });
    assert.equal(applyCar.status, 200);
    assert.equal(applySalon.status, 200);

    const carCfg = await carEnv.reqJson('/config', { role: 'anon' });
    const salonCfg = await salonEnv.reqJson('/config', { role: 'anon' });
    assert.equal(carCfg.status, 200);
    assert.equal(salonCfg.status, 200);
    assert.equal(carCfg.body.activePresetKey, 'car-wash-detailing');
    assert.equal(salonCfg.body.activePresetKey, 'salon-spa');
    assert.ok(carCfg.body.settings?.terminology, 'Car Wash terminology must be present');
    assert.ok(salonCfg.body.settings?.terminology, 'Salon terminology must be present');
    assert.notDeepEqual(
      carCfg.body.settings?.terminology?.staffSingular,
      salonCfg.body.settings?.terminology?.staffSingular,
      'Car Wash and Salon presets must expose distinct staff terminology'
    );
  } finally {
    await carEnv.close();
    await salonEnv.close();
  }
});
