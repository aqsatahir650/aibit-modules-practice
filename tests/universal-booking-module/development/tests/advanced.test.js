import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

import { createStandaloneApp } from '../server/src/app.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';
import { addDaysToDateStr } from '../server/src/modules/booking/utils/timezone.js';
import {
  buildBookingIdentityKey,
  findDuplicateBookingItem,
  buildReassignmentPromptCopy,
  applyReassignmentToItem,
  dedupeBookingItemsList,
} from '../client/src/modules/booking/utils/sharedBookingDedupe.js';
import { DEFAULT_SETTINGS } from '../server/src/modules/booking/config/defaultSettings.js';
import { getIndustryCatalog } from '../server/src/modules/booking/config/industryCatalogs.js';
import { createNoopPaymentProvider } from '../server/src/modules/booking/providers/paymentInterface.js';
import { resolveModulePath } from './helpers/moduleRoot.js';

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

async function setupHttp() {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const { app } = createStandaloneApp({
    repositories: repos,
    enableDevAuth: true,
    config: { guestTokenSecret: 'test_adv_secret_123456' },
  });
  const srv = await startTestHttpServer(app);
  const req = async (method, urlPath, { body = null, headers = {} } = {}) => {
    const res = await fetch(`${srv.baseUrl}${urlPath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-dev-auth-role': 'admin',
        ...headers,
      },
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, json, text };
  };
  return { repos, seeded, srv, req };
}

function futureWeekday(minDaysAhead = 3) {
  for (let i = minDaysAhead; i < minDaysAhead + 10; i += 1) {
    const ds = addDaysToDateStr(new Date().toISOString().slice(0, 10), i);
    const dow = new Date(`${ds}T12:00:00Z`).getUTCDay();
    if (dow !== 0) return ds;
  }
  return addDaysToDateStr(new Date().toISOString().slice(0, 10), minDaysAhead);
}

function futureSunday(minDaysAhead = 2) {
  for (let i = minDaysAhead; i < minDaysAhead + 14; i += 1) {
    const ds = addDaysToDateStr(new Date().toISOString().slice(0, 10), i);
    const dow = new Date(`${ds}T12:00:00Z`).getUTCDay();
    if (dow === 0) return ds;
  }
  return addDaysToDateStr(new Date().toISOString().slice(0, 10), 7);
}

test('ADV-1. Migration 018 exists, uses {{PREFIX}} and InnoDB tables', () => {
  const migPath = resolveModulePath('migrations/018_hq_ledger_dues_cart_and_visits.sql');
  assert.equal(fs.existsSync(migPath), true, 'Migration 018 file must exist');
  const sql = fs.readFileSync(migPath, 'utf8');
  for (const tbl of [
    '{{PREFIX}}staff_category_specializations',
    '{{PREFIX}}staff_service_exclusions',
    '{{PREFIX}}booking_carts',
    '{{PREFIX}}booking_cart_items',
    '{{PREFIX}}financial_ledger_entries',
    '{{PREFIX}}customer_dues_waivers',
    '{{PREFIX}}memberships',
    '{{PREFIX}}customer_memberships',
    '{{PREFIX}}role_permissions',
    '{{PREFIX}}booking_change_history',
  ]) {
    assert.ok(sql.includes(tbl), `Migration 018 should include ${tbl}`);
  }
  assert.ok(/ENGINE\s*=\s*InnoDB/i.test(sql), 'Migration 018 must use InnoDB');
});

test('ADV-2. Manual booking requires branchId and branch/service archive guards protect upcoming bookings', async () => {
  const { seeded, srv, req } = await setupHttp();
  try {
    const branchId = seeded.branches[0];
    const svcId = seeded.services[0];
    const day = futureWeekday(3);

    // Omitting branchId must return 400 BRANCH_REQUIRED
    const missingBranch = await req('POST', '/admin/bookings', {
      body: {
        items: [{ serviceId: svcId, startAt: `${day}T15:00:00.000Z` }],
        customer: { firstName: 'NoBranch', email: 'nb@example.invalid', consentAccepted: true },
      },
    });
    assert.equal(missingBranch.status, 400);
    assert.equal(missingBranch.json?.error?.code, 'BRANCH_REQUIRED');

    // Create a real upcoming booking at branchId
    const slotsRes = await req('GET', `/availability/slots?branchId=${branchId}&serviceId=${svcId}&date=${day}`);
    assert.equal(slotsRes.status, 200);
    const slot = slotsRes.json.data[0];
    assert.ok(slot, 'Expected an open slot');

    const created = await req('POST', '/admin/bookings', {
      body: {
        branchId,
        bookingSource: 'walk_in',
        communicationChannel: 'in_person',
        items: [{ serviceId: svcId, startAt: slot.startAt, staffId: slot.staffId || undefined }],
        customer: { firstName: 'Guard', lastName: 'User', email: 'guard@example.invalid', consentAccepted: true },
      },
    });
    assert.equal(created.status, 201, `Expected 201 got ${created.status}: ${created.text}`);

    // Archiving branch with upcoming booking must be blocked (409)
    const archRes = await req('DELETE', `/admin/branches/${branchId}`);
    assert.equal(archRes.status, 409);
    assert.equal(archRes.json?.error?.code, 'BRANCH_HAS_UPCOMING_BOOKINGS');

    // Service impact check reports future booking count
    const impact = await req('GET', `/admin/services/${svcId}/impact`);
    assert.equal(impact.status, 200);
    assert.ok(impact.json.data.futureBookingsCount >= 1, 'Expected >=1 future booking in impact report');
  } finally {
    await srv.close();
  }
});

test('ADV-3. Staff specialization & exclusion filtering + availability diagnostics', async () => {
  const { repos, seeded, srv, req } = await setupHttp();
  try {
    const branchId = seeded.branches[0];
    const svcA = seeded.services[0];
    const svcAObj = await repos.catalog.getServiceById('default', svcA);
    const staffId = seeded.staff[0];
    const staffList = await repos.staff.listStaff('default', { branchId });
    const targetStaff = staffList.find((s) => Number(s.id) === Number(staffId));
    assert.ok(targetStaff);

    // Exclude svcA for targetStaff
    await repos.staff.saveStaff('default', {
      ...targetStaff,
      categoryIds: svcAObj.category_id ? [svcAObj.category_id] : [],
      excludedServiceIds: [svcA],
    });
    const eligible = await repos.staff.listStaff('default', {
      branchId,
      serviceId: svcA,
      serviceCategoryId: svcAObj.category_id || undefined,
    });
    assert.equal(
      eligible.some((s) => Number(s.id) === Number(staffId)),
      false,
      'Explicitly excluded service must remove staff from eligible list'
    );

    // Diagnose closed Sunday
    const sun = futureSunday(2);
    const diag = await req('GET', `/availability/diagnose?branchId=${branchId}&serviceId=${svcA}&date=${sun}`);
    assert.equal(diag.status, 200);
    assert.ok(Array.isArray(diag.json.data.reasons), 'Expected structured reasons array');
    assert.ok(diag.json.data.reasons.length >= 1, 'Expected at least one diagnostic reason on closed day');
  } finally {
    await srv.close();
  }
});

test('ADV-4. Persistent cart lifecycle: add, update, merge, price-change & inter-cart conflict revalidation', async () => {
  const { repos, seeded, srv, req } = await setupHttp();
  try {
    const branchId = seeded.branches[0];
    const svcA = seeded.services[0];
    const svcB = seeded.services[1];
    const day = futureWeekday(4);
    const slotsRes = await req('GET', `/availability/slots?branchId=${branchId}&serviceId=${svcA}&date=${day}`);
    const slot = slotsRes.json.data[0];
    assert.ok(slot);

    // Guest adds first item
    const guestAdd = await req('POST', '/cart/items', {
      body: {
        cartToken: 'guest_cart_alpha',
        branchId,
        item: { serviceId: svcA, startAt: slot.startAt, quantity: 1 },
      },
      headers: { 'x-dev-auth-role': 'guest' },
    });
    assert.equal(guestAdd.status, 201);
    const itemId = guestAdd.json.data.addedItemId;

    // Update item quantity
    const patchRes = await req('PATCH', `/cart/items/${itemId}`, {
      body: { cartToken: 'guest_cart_alpha', quantity: 1 },
      headers: { 'x-dev-auth-role': 'guest' },
    });
    assert.equal(patchRes.status, 200);

    // User adds a distinct service overlapping at the exact same slot in user cart
    await req('POST', '/cart/items', {
      body: {
        cartToken: 'user_cart_alpha',
        branchId,
        item: { serviceId: svcB, startAt: slot.startAt, quantity: 1 },
      },
      headers: { 'x-dev-auth-role': 'customer', 'x-dev-auth-user': 'cust_merge_1' },
    });

    // Merge guest cart into user cart
    const mergeRes = await req('POST', '/cart/merge', {
      body: { guestCartToken: 'guest_cart_alpha', userCartToken: 'user_cart_alpha' },
      headers: { 'x-dev-auth-role': 'customer', 'x-dev-auth-user': 'cust_merge_1' },
    });
    assert.equal(mergeRes.status, 200);
    assert.equal(mergeRes.json.data.items.length, 2, 'Merged cart should hold 2 items');

    // Change service price to trigger price-change detection on revalidate
    const svcObj = await repos.catalog.getServiceById('default', svcA);
    await repos.catalog.saveService('default', { ...svcObj, price_minor: Number(svcObj.price_minor || 0) + 1500 });

    const revRes = await req('POST', '/cart/revalidate', {
      body: { cartToken: 'user_cart_alpha', branchId },
      headers: { 'x-dev-auth-role': 'customer', 'x-dev-auth-user': 'cust_merge_1' },
    });
    assert.equal(revRes.status, 200);
    assert.equal(revRes.json.data.valid, false, 'Overlapping items in cart must flag invalid');
    assert.ok(
      revRes.json.data.conflicts.some((c) => c.code === 'INTER_CART_CONFLICT'),
      'Expected INTER_CART_CONFLICT'
    );
    assert.ok(revRes.json.data.priceChanges.length >= 1, 'Expected price change detection');
  } finally {
    await srv.close();
  }
});

test('ADV-5. Proportional item allocation, partial visit completion, change booking, dues/waivers, refunds, memberships, RBAC & reports', async () => {
  const { seeded, srv, req } = await setupHttp();
  try {
    const branchId = seeded.branches[0];
    const svc1 = seeded.services[0];
    const svc2 = seeded.services[1] || seeded.services[0];
    const day = futureWeekday(5);
    const slotsRes = await req('GET', `/availability/slots?branchId=${branchId}&serviceId=${svc1}&date=${day}`);
    const slot = slotsRes.json.data[0];
    assert.ok(slot);
    const secondStart = new Date(new Date(slot.startAt).getTime() + 90 * 60000).toISOString();

    // Create 2-item booking
    const created = await req('POST', '/admin/bookings', {
      body: {
        branchId,
        bookingSource: 'phone',
        communicationChannel: 'phone',
        schedulingMode: 'together',
        items: [
          { serviceId: svc1, startAt: slot.startAt, staffId: slot.staffId || undefined },
          { serviceId: svc2, startAt: secondStart },
        ],
        customer: { firstName: 'Multi', lastName: 'Visit', email: 'multi@example.invalid', consentAccepted: true },
      },
    });
    assert.equal(created.status, 201, `Create failed: ${created.text}`);
    const bk = created.json.data.booking;
    assert.equal(bk.items.length, 2);

    // Proportional allocation must sum to booking total and not dump everything onto item #1
    const allocSum = bk.items.reduce((s, it) => s + Number(it.payment_allocation_minor || 0), 0);
    assert.equal(allocSum, Number(bk.total_minor || 0), 'Item allocations must sum to booking total');
    assert.ok(Number(bk.items[1].payment_allocation_minor || 0) > 0, 'Item #2 must receive proportional allocation');

    // Partial visit completion sets parent to partially_completed WITHOUT auto-marking paid
    const firstItemId = bk.items[0].id;
    const itemDone = await req('POST', `/admin/bookings/${bk.id}/items/${firstItemId}/status`, {
      body: { status: 'completed', reason: 'First visit done' },
    });
    assert.equal(itemDone.status, 200);
    assert.equal(itemDone.json.data.status, 'partially_completed');
    assert.notEqual(itemDone.json.data.payment_status, 'paid', 'Completion must NEVER auto-mark booking paid');

    // Change Booking preview + commit
    const previewRes = await req('POST', `/admin/bookings/${bk.id}/change-preview`, {
      body: { items: [{ serviceId: svc1 }, { serviceId: svc2 }], tipMinor: 500 },
    });
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.json.data.deltaMinor, 500, 'Adding 500 minor tip must yield +500 delta');

    const commitRes = await req('POST', `/admin/bookings/${bk.id}/change`, {
      body: { items: [{ serviceId: svc1 }, { serviceId: svc2 }], tipMinor: 500, reason: 'Added gratuity' },
    });
    assert.equal(commitRes.status, 200);
    assert.equal(commitRes.json.data.booking.tip_minor, 500);

    const histRes = await req('GET', `/admin/bookings/${bk.id}/history`);
    assert.equal(histRes.status, 200);
    assert.ok(histRes.json.data.changeHistory.length >= 1, 'Expected booking change history entry');
    assert.ok(histRes.json.data.ledgerEntries.length >= 2, 'Expected creation + additional charge ledger entries');

    // Dues listing & waiver validation
    const duesRes = await req('GET', `/admin/dues?search=multi@example.invalid`);
    assert.equal(duesRes.status, 200);
    assert.ok(duesRes.json.data.items.length >= 1, 'Expected unpaid booking in dues list');

    // Waiver rejects blank reason
    const badWaive = await req('POST', `/admin/dues/${bk.id}/waive`, {
      body: { amountMinor: 200, reason: '   ' },
    });
    assert.equal(badWaive.status, 400);

    // Waiver succeeds with mandatory reason
    const okWaive = await req('POST', `/admin/dues/${bk.id}/waive`, {
      body: { amountMinor: 200, feeType: 'courtesy', reason: 'Service delay courtesy' },
    });
    assert.equal(okWaive.status, 201);

    const waiversRes = await req('GET', '/admin/waivers');
    assert.equal(waiversRes.status, 200);
    assert.ok(waiversRes.json.data.length >= 1);

    // Configurable dues restriction blocks booking when restrictEnabled: true
    const settingsSave = await req('POST', '/admin/settings', {
      body: {
        key: 'duesPolicy',
        value: { restrictEnabled: true, maxUnpaidBookings: 1, maxUnpaidMinor: 100 },
        isPublic: false,
      },
    });
    assert.equal(settingsSave.status, 200);

    const blockedRes = await req('POST', '/bookings', {
      body: {
        branchId,
        serviceId: svc1,
        startAt: new Date(new Date(slot.startAt).getTime() + 180 * 60000).toISOString(),
        customer: { firstName: 'Multi', lastName: 'Visit', email: 'multi@example.invalid', consentAccepted: true },
      },
      headers: { 'x-dev-auth-role': 'guest' },
    });
    assert.equal(blockedRes.status, 403);
    assert.equal(blockedRes.json?.error?.code, 'CUSTOMER_DUES_RESTRICTED');

    // Record manual payment then item-level refund allocation
    const payRes = await req('POST', `/admin/bookings/${bk.id}/payments`, {
      body: { amountMinor: 1000, method: 'card', reference: 'TXN-ADV-1' },
    });
    assert.equal(payRes.status, 201);

    const refRes = await req('POST', `/admin/bookings/${bk.id}/items/${firstItemId}/refund`, {
      body: { amountMinor: 300, reason: 'Partial item refund' },
    });
    assert.equal(refRes.status, 201);
    assert.equal(refRes.json.data.refunded_minor, 300);
    assert.equal(refRes.json.data.refund_status, 'partially_refunded');

    // Memberships CRUD & enrollment
    const memCreate = await req('POST', '/admin/memberships', {
      body: { name: 'Gold Plan', price_minor: 4900, billing_cycle: 'monthly', discount_bps: 1000 },
    });
    assert.equal(memCreate.status, 201);
    const memId = memCreate.json.data.id;

    const assignMem = await req('POST', '/admin/memberships/customers', {
      body: { membership_id: memId, customer_email: 'multi@example.invalid', customer_name: 'Multi Visit' },
    });
    assert.equal(assignMem.status, 201);

    // RBAC permissions CRUD
    const rbacGet = await req('GET', '/admin/rbac');
    assert.equal(rbacGet.status, 200);
    const rbacSave = await req('POST', '/admin/rbac', {
      body: { roleKey: 'receptionist', permissions: ['booking.read', 'booking.create', 'dues.view'] },
    });
    assert.equal(rbacSave.status, 200);

    // Enriched report filters & CSV export columns
    const repRes = await req('GET', `/admin/reports?branchId=${branchId}&bookingSource=phone`);
    assert.equal(repRes.status, 200);
    assert.ok('netCollectionsMinor' in repRes.json.data.summary);
    assert.ok('waivedFeeMinor' in repRes.json.data.summary);
    assert.ok('sourceBreakdown' in repRes.json.data);
    assert.ok('resourceUtilization' in repRes.json.data);

    const csvRes = await req('GET', `/admin/reports/export?branchId=${branchId}`);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.text.includes('Source') && csvRes.text.includes('Net Collections') && csvRes.text.includes('Outstanding Due'));
  } finally {
    await srv.close();
  }
});

test('ADV-6. Customer cancel-preview, invoice, memberships & preset capabilities gating', async () => {
  const { seeded, srv, req } = await setupHttp();
  try {
    const branchId = seeded.branches[0];
    const svcId = seeded.services[0];
    const day = futureWeekday(6);
    const slotsRes = await req('GET', `/availability/slots?branchId=${branchId}&serviceId=${svcId}&date=${day}`);
    const slot = slotsRes.json.data[0];
    assert.ok(slot);

    const custHeaders = { 'x-dev-auth-role': 'customer' };
    const anonHeaders = { 'x-dev-auth-role': 'guest' };

    // Create customer booking (owned by cust_demo_01)
    const createRes = await req('POST', '/bookings', {
      body: {
        branchId,
        serviceId: svcId,
        startAt: slot.startAt,
        customer: { firstName: 'Adv', lastName: 'Customer', email: 'adv6@example.invalid', consentAccepted: true },
      },
      headers: custHeaders,
    });
    assert.equal(createRes.status, 201, `Customer booking failed: ${createRes.text}`);
    const bk = createRes.json.data.booking;

    // Cancel preview allowed for owner, forbidden for unauthenticated guest
    const ownerPreview = await req('GET', `/bookings/${bk.id}/cancel-preview`, { headers: custHeaders });
    assert.equal(ownerPreview.status, 200);
    assert.equal(ownerPreview.json.data.bookingId, bk.id);
    assert.ok('calculatedFeeMinor' in ownerPreview.json.data);
    assert.ok('eligibleRefundMinor' in ownerPreview.json.data);
    assert.ok('remainingDueMinor' in ownerPreview.json.data);
    assert.ok(ownerPreview.json.data.policyName);

    const anonPreview = await req('GET', `/bookings/${bk.id}/cancel-preview`, { headers: anonHeaders });
    assert.equal(anonPreview.status, 403);

    // Invoice matches booking totals & ledger entries; forbidden for unauthenticated guest
    const ownerInv = await req('GET', `/bookings/${bk.id}/invoice`, { headers: custHeaders });
    assert.equal(ownerInv.status, 200);
    assert.equal(ownerInv.json.data.invoiceNumber, `INV-${bk.reference_code}`);
    assert.equal(ownerInv.json.data.totals.totalMinor, Number(bk.total_minor || 0));
    assert.equal(ownerInv.json.data.totals.outstandingDueMinor, Number(bk.total_minor || 0));
    assert.ok(Array.isArray(ownerInv.json.data.items) && ownerInv.json.data.items.length === 1);
    assert.ok(Array.isArray(ownerInv.json.data.ledgerEntries));

    const anonInv = await req('GET', `/bookings/${bk.id}/invoice`, { headers: anonHeaders });
    assert.equal(anonInv.status, 403);

    // Separate guest booking: valid guest token succeeds, signed-in other customer gets 403
    const slot2Start = new Date(new Date(slot.startAt).getTime() + 180 * 60000).toISOString();
    const guestBkRes = await req('POST', '/bookings', {
      body: {
        branchId,
        serviceId: svcId,
        startAt: slot2Start,
        customer: { firstName: 'Guest', lastName: 'User', email: 'guest-adv6@example.invalid', consentAccepted: true },
      },
      headers: anonHeaders,
    });
    assert.equal(guestBkRes.status, 201, `Guest booking failed: ${guestBkRes.text}`);
    const guestBk = guestBkRes.json.data.booking;
    const guestToken = guestBkRes.json.data.guestAccessToken;
    assert.ok(guestToken);

    const guestInvOk = await req('GET', `/bookings/${guestBk.id}/invoice`, {
      headers: { ...anonHeaders, 'x-booking-guest-token': guestToken },
    });
    assert.equal(guestInvOk.status, 200);
    const otherCustDenied = await req('GET', `/bookings/${guestBk.id}/cancel-preview`, { headers: custHeaders });
    assert.equal(otherCustDenied.status, 403);

    // Create membership plan & assign to customer email; verify public & my endpoints
    const memCreate = await req('POST', '/admin/memberships', {
      body: { name: 'Silver Care', price_minor: 2900, billing_cycle: 'monthly', discount_bps: 500 },
    });
    assert.equal(memCreate.status, 201);
    const pubMem = await req('GET', '/memberships');
    assert.equal(pubMem.status, 200);
    assert.ok(pubMem.json.data.some((m) => m.name === 'Silver Care'));

    const myMem = await req('GET', '/memberships/my', { headers: custHeaders });
    assert.equal(myMem.status, 200);
    assert.ok(Array.isArray(myMem.json.data));

    // Verify GET /config capabilities across distinct industry presets
    const checkPreset = async (presetKey, expected) => {
      const applyRes = await req('POST', '/admin/presets/apply', { body: { presetKey } });
      assert.equal(applyRes.status, 200, `apply ${presetKey} failed: ${applyRes.text}`);
      const cfg = await req('GET', '/config');
      assert.equal(cfg.status, 200);
      const caps = cfg.json.data.capabilities;
      assert.ok(caps, `Missing capabilities for ${presetKey}`);
      for (const [k, v] of Object.entries(expected)) {
        assert.equal(caps[k], v, `Preset ${presetKey} capability ${k} expected ${v}, got ${caps[k]}`);
      }
    };

    await checkPreset('salon-spa', { supportsStaffSelection: true, supportsOvernight: false, supportsPackages: true });
    await checkPreset('hotel-accommodation', { supportsStaffSelection: false, supportsOvernight: true, supportsPackages: false });
    await checkPreset('car-vehicle-rental', { supportsStaffSelection: false, supportsOvernight: true });
    await checkPreset('events-workshops', { supportsStaffSelection: false, supportsEvents: true });
    await checkPreset('consultation-professional', { supportsWalkInQueue: false });
  } finally {
    await srv.close();
  }
});

test('ADV-7. Editable policies CRUD/default, RBAC custom role CRUD/delete protection, and walk-in/admin outside-hours override', async () => {
  const { seeded, srv, req } = await setupHttp();
  try {
    const branchId = seeded.branches[0];
    const svcId = seeded.services[0];

    // 1. Policy create, edit, set-default, block deleting default, delete non-default
    const createPol = await req('POST', '/admin/policies', {
      body: {
        name: 'Peak Weekend Policy',
        cancellation_deadline_hours: 48,
        late_cancellation_fee_bps: 5000,
        deposit_bps: 3000,
        tax_bps: 500,
        is_default: false,
      },
    });
    assert.equal(createPol.status, 201, createPol.text);
    const polId = createPol.json.data.id;

    const editPol = await req('POST', '/admin/policies', {
      body: {
        id: polId,
        name: 'Peak Weekend Strict',
        cancellation_deadline_hours: 72,
        late_cancellation_fee_bps: 7500,
        deposit_bps: 5000,
        is_default: true,
      },
    });
    assert.equal(editPol.status, 200, editPol.text);

    const delDefault = await req('DELETE', `/admin/policies/${polId}`);
    assert.equal(delDefault.status, 400, 'Must block deleting active default policy');

    const extraPol = await req('POST', '/admin/policies', {
      body: { name: 'Disposable Policy', cancellation_deadline_hours: 12, is_default: false },
    });
    assert.equal(extraPol.status, 201);
    const delExtra = await req('DELETE', `/admin/policies/${extraPol.json.data.id}`);
    assert.equal(delExtra.status, 200);

    // 2. RBAC custom role create, edit, delete & system role protection
    const createRole = await req('POST', '/admin/rbac', {
      body: { roleKey: 'shift_lead', permissions: ['booking:front_desk', 'booking:read_all'] },
    });
    assert.equal(createRole.status, 200, createRole.text);

    const editRole = await req('POST', '/admin/rbac', {
      body: { roleKey: 'shift_lead', permissions: ['booking:front_desk', 'booking:read_all', 'payments:record'] },
    });
    assert.equal(editRole.status, 200);

    const rbacAfter = await req('GET', '/admin/rbac');
    assert.deepEqual(rbacAfter.json.data.shift_lead, ['booking:front_desk', 'booking:read_all', 'payments:record']);

    const delSys = await req('DELETE', '/admin/rbac/admin');
    assert.equal(delSys.status, 400, 'Must block deleting built-in system role');

    const delCustom = await req('DELETE', '/admin/rbac/shift_lead');
    assert.equal(delCustom.status, 200);

    const rbacRemoved = await req('GET', '/admin/rbac');
    assert.equal(rbacRemoved.json.data.shift_lead, undefined);

    // 3. Operating hours: 03:00 AM America/New_York (= 08:00 UTC in EST) is outside 08:00-20:00
    const offHourDay = futureWeekday(8);
    const offHourIso = `${offHourDay}T08:00:00.000Z`; // 03:00 AM EST

    const manualBlocked = await req('POST', '/admin/bookings', {
      body: {
        branchId,
        isWalkIn: false,
        items: [{ serviceId: svcId, startAt: offHourIso }],
        customer: { firstName: 'Late', lastName: 'Caller', email: 'late@example.invalid', consentAccepted: true },
      },
    });
    assert.equal(manualBlocked.status, 409);
    assert.ok(manualBlocked.json.error.message.includes('America/New_York'), 'Error must show branch timezone & hours');

    // Public customer MUST NOT bypass operating hours even with allowOutsideHours: true
    const customerBypassAttempt = await req('POST', '/bookings', {
      headers: { 'x-dev-auth-role': 'customer' },
      body: {
        branchId,
        serviceId: svcId,
        startAt: offHourIso,
        allowOutsideHours: true,
        customer: { firstName: 'Public', lastName: 'User', email: 'pub@example.invalid', consentAccepted: true },
      },
    });
    assert.equal(customerBypassAttempt.status, 409, 'Customers must not bypass operating hours');

    // Admin explicit override succeeds
    const adminOverride = await req('POST', '/admin/bookings', {
      body: {
        branchId,
        isWalkIn: false,
        allowOutsideHours: true,
        items: [{ serviceId: svcId, startAt: offHourIso }],
        customer: { firstName: 'VIP', lastName: 'AfterHours', email: 'vip@example.invalid', consentAccepted: true },
      },
    });
    assert.equal(adminOverride.status, 201, adminOverride.text);

    // Walk-in succeeds even outside regular operating hours
    const walkInOffHours = await req('POST', '/admin/bookings', {
      body: {
        branchId,
        isWalkIn: true,
        bookingSource: 'walk_in',
        items: [{ serviceId: svcId, startAt: offHourIso }],
        customer: { firstName: 'Early', lastName: 'Walkin', email: 'walkin-off@example.invalid', consentAccepted: true },
      },
    });
    assert.equal(walkInOffHours.status, 201, walkInOffHours.text);
    assert.ok(walkInOffHours.json.data.booking.queue_number, 'Walk-in must receive queue ticket');
  } finally {
    await srv.close();
  }
});

test('ADV-8. Shared mixed-origin multi-service booking, per-item reschedule/cancel, cart revalidation & non-staff preset', async () => {
  const { seeded, srv, req } = await setupHttp();
  try {
    const branchId = seeded.branches[0];
    const svc1 = seeded.services[0];
    const svc2 = seeded.services[1] || seeded.services[0];
    const staffFor1 = (await req('GET', `/staff?branchId=${branchId}&serviceId=${svc1}`)).json.data || [];
    const staffFor2 = (await req('GET', `/staff?branchId=${branchId}&serviceId=${svc2}`)).json.data || [];
    const staff1 = staffFor1[0]?.id || seeded.staff[0];
    const staff2 = staffFor2.find((s) => Number(s.id) !== Number(staff1))?.id || staffFor2[0]?.id || seeded.staff[0];
    const dayA = futureWeekday(10);
    const dayB = futureWeekday(12);
    const custHeaders = { 'x-dev-auth-role': 'customer' };

    // 1. Multi-service INDEPENDENT/MULTI-DAY booking: Item A (service-first + staff1 on dayA), Item B (provider-first + staff2 on dayB)
    const slotsA = (await req('GET', `/availability/slots?branchId=${branchId}&serviceId=${svc1}&date=${dayA}&staffId=${staff1}`)).json.data || [];
    const slotsB = (await req('GET', `/availability/slots?branchId=${branchId}&serviceId=${svc2}&date=${dayB}&staffId=${staff2}`)).json.data || [];
    assert.ok(slotsA.length >= 2 && slotsB.length >= 2, `Expected open slots for both days (A=${slotsA.length}, B=${slotsB.length}, svc1=${svc1}, svc2=${svc2}, staff1=${staff1}, staff2=${staff2})`);

    const createMulti = await req('POST', '/bookings', {
      headers: custHeaders,
      body: {
        branchId,
        schedulingMode: 'multi_day',
        items: [
          { serviceId: svc1, staffId: staff1, startAt: slotsA[0].startAt, quantity: 1 },
          { serviceId: svc2, staffId: staff2, startAt: slotsB[0].startAt, quantity: 1 },
        ],
        customer: { firstName: 'Maya', lastName: 'Mixed', email: 'maya-adv8@example.invalid', consentAccepted: true },
      },
    });
    assert.equal(createMulti.status, 201, createMulti.text);
    const parent = createMulti.json.data.booking;
    assert.equal(parent.items.length, 2, 'ONE parent booking must hold BOTH distinct visits');
    assert.equal(parent.scheduling_mode, 'multi_day');
    assert.notEqual(parent.items[0].start_at, parent.items[1].start_at);
    assert.equal(Number(parent.items[0].staff_id), Number(staff1));
    assert.equal(Number(parent.items[1].staff_id), Number(staff2));

    const itemAId = parent.items[0].id;
    const itemBId = parent.items[1].id;
    const origItemBStart = parent.items[1].start_at;

    // 2. Per-item reschedule on Item A leaves Item B untouched
    const newSlotA = slotsA[slotsA.length - 1];
    const reschedA = await req('POST', `/bookings/${parent.id}/reschedule`, {
      headers: custHeaders,
      body: { itemId: itemAId, newStartAt: newSlotA.startAt, reason: 'Move visit A only' },
    });
    assert.equal(reschedA.status, 200, reschedA.text);
    const updatedItemB = reschedA.json.data.items.find((i) => Number(i.id) === Number(itemBId));
    assert.equal(new Date(updatedItemB.start_at).toISOString(), new Date(origItemBStart).toISOString(), 'Sibling item B must remain untouched');

    // 3. Per-item cancel on Item A leaves parent active and Item B confirmed
    const cancelA = await req('POST', `/bookings/${parent.id}/cancel`, {
      headers: custHeaders,
      body: { itemId: itemAId, reason: 'Cancel visit A only' },
    });
    assert.equal(cancelA.status, 200, cancelA.text);
    const afterCancel = cancelA.json.data.booking;
    assert.notEqual(afterCancel.status, 'cancelled', 'Parent booking must stay active while sibling visit remains');
    assert.equal(afterCancel.items.find((i) => Number(i.id) === Number(itemAId)).status, 'cancelled');
    assert.equal(afterCancel.items.find((i) => Number(i.id) === Number(itemBId)).status, 'confirmed');

    // 4. Shared cart persistence & revalidation flags conflicted item without dropping valid sibling
    const cartHeaders = { ...custHeaders, 'x-booking-cart-session': 'adv8_cart_test' };
    const slotConflict = slotsB[0]; // already booked by Item B above!
    const slotFree = slotsA[1];
    await req('POST', '/cart/items', {
      headers: cartHeaders,
      body: { branchId, serviceId: svc2, staffId: staff2, startAt: slotConflict.startAt, quantity: 1 },
    });
    await req('POST', '/cart/items', {
      headers: cartHeaders,
      body: { branchId, serviceId: svc1, staffId: staff1, startAt: slotFree.startAt, quantity: 1 },
    });
    const reval = await req('POST', '/cart/revalidate', { headers: cartHeaders });
    assert.equal(reval.status, 200, reval.text);
    assert.equal(reval.json.data.valid, false, 'Booked slot must be flagged invalid');
    assert.ok(reval.json.data.conflicts.length >= 1, 'Expected at least 1 conflict');
    const cartAfter = await req('GET', '/cart', { headers: cartHeaders });
    assert.equal(cartAfter.json.data.items.length, 2, 'Revalidation must NOT silently delete sibling cart items');

    // 5. Non-staff preset (hotel-accommodation) confirms capabilities hide staff selection
    const hotelApply = await req('POST', '/admin/presets/apply', { body: { presetKey: 'hotel-accommodation' } });
    assert.equal(hotelApply.status, 200, hotelApply.text);
    const hotelCfg = await req('GET', '/config');
    assert.equal(hotelCfg.json.data.capabilities.supportsStaffSelection, false);
    assert.equal(hotelCfg.json.data.capabilities.supportsOvernight, true);
  } finally {
    await srv.close();
  }
});

test('ADV-9: shared booking duplicate prevention, reassignment prompts, cart merge dedupe, exact pricing, and multi-domain copy', async () => {
  // 1. Frontend canonical identity key uses service.id (not name) and excludes origin & staffId
  const itemServiceFirst = {
    uid: 'u1',
    branchId: 1,
    service: { id: 101, name: "Men's Haircut", price_minor: 4500, duration_minutes: 35, addons: [] },
    staffId: null,
    staffPreferenceMode: 'any',
    staffName: null,
    origin: 'service_first',
    addonIds: [],
    notes: 'Taper fade on sides',
    basePriceMinor: 4500,
    baseDurationMinutes: 35,
    priceMinor: 4500,
    durationMinutes: 35,
    startAt: '2026-06-10T10:00:00.000Z',
    availabilityStatus: 'available',
  };
  const itemProviderFirst = {
    branchId: 1,
    service: { id: 101, name: "Mens Haircut (Renamed)", price_minor: 4500, duration_minutes: 35 },
    staffId: 7,
    staffPreferenceMode: 'manual',
    staffName: 'Nadia Laurent',
    origin: 'provider_first',
    addonIds: [],
  };
  assert.equal(
    buildBookingIdentityKey(itemServiceFirst),
    buildBookingIdentityKey(itemProviderFirst),
    'Canonical key must match by service.id and exclude origin and staffId'
  );

  // 2. Service-first (Any Stylist) -> Provider-first (Nadia Laurent) triggers friendly reassignment prompt
  const dup = findDuplicateBookingItem([itemServiceFirst], itemProviderFirst);
  assert.equal(dup?.uid, 'u1');
  const promptForward = buildReassignmentPromptCopy({
    existingItem: itemServiceFirst,
    incomingItem: itemProviderFirst,
    staffSingular: 'Stylist',
    canStaff: true,
  });
  assert.ok(promptForward.message.includes('Any Available Stylist'));
  assert.ok(promptForward.message.includes('Nadia Laurent'));
  assert.equal(promptForward.confirmLabel, 'Switch to Nadia Laurent');
  assert.equal(promptForward.keepLabel, 'Keep Any Available Stylist');
  assert.ok(!/duplicate service detected/i.test(promptForward.title + ' ' + promptForward.message));

  // 3. Reverse flow: Provider-first (Nadia Laurent) -> Service-first (Any Available Stylist)
  const existingWithNadia = applyReassignmentToItem(itemServiceFirst, itemProviderFirst);
  assert.equal(existingWithNadia.uid, 'u1', 'Reassignment must update existing item in place');
  assert.equal(existingWithNadia.notes, 'Taper fade on sides', 'Reassignment must preserve customer notes');
  assert.equal(existingWithNadia.staffId, 7);
  assert.equal(existingWithNadia.staffName, 'Nadia Laurent');
  assert.equal(existingWithNadia._providerChanged, true);
  assert.equal(existingWithNadia.availabilityStatus, 'revalidation_required', 'Scheduled item must require revalidation on provider change');

  const promptReverse = buildReassignmentPromptCopy({
    existingItem: existingWithNadia,
    incomingItem: { ...itemServiceFirst, staffId: null, staffPreferenceMode: 'any', staffName: null },
    staffSingular: 'Stylist',
    canStaff: true,
  });
  assert.ok(promptReverse.message.includes('Nadia Laurent'));
  assert.ok(promptReverse.message.includes('Any Available Stylist'));
  assert.equal(promptReverse.confirmLabel, 'Switch to Any Available');
  assert.equal(promptReverse.keepLabel, 'Keep Nadia Laurent');

  // 4. Different service.id coexists; allowDuplicate bypasses conflict detection
  const womensHaircut = {
    uid: 'u2',
    branchId: 1,
    service: { id: 102, name: "Women's Haircut", price_minor: 7500, duration_minutes: 60 },
    staffId: 7,
    staffPreferenceMode: 'manual',
    staffName: 'Nadia Laurent',
    origin: 'provider_first',
  };
  assert.equal(findDuplicateBookingItem([existingWithNadia], womensHaircut), null);
  assert.equal(findDuplicateBookingItem([existingWithNadia], itemProviderFirst, { allowDuplicate: true }), null);

  // 5. dedupeBookingItemsList collapses stale duplicates, preferring manual provider assignment
  const collapsed = dedupeBookingItemsList([itemServiceFirst, { ...itemProviderFirst, uid: 'u1-dup' }, womensHaircut]);
  assert.equal(collapsed.length, 2);
  assert.equal(collapsed[0].staffId, 7);
  assert.equal(collapsed[0].uid, 'u1');

  // 6. Universal multi-domain prompt copy (Doctor, Trainer, Consultant, Therapist)
  for (const label of ['Doctor', 'Trainer', 'Consultant', 'Therapist']) {
    const p = buildReassignmentPromptCopy({
      existingItem: itemServiceFirst,
      incomingItem: { ...itemProviderFirst, staffName: `Alex ${label}` },
      staffSingular: label,
      canStaff: true,
    });
    assert.ok(p.message.includes(`Any Available ${label}`));
    assert.ok(p.message.includes(`Alex ${label}`));
  }

  // 7. Backend cart deduplication, reverse flow, distinct service coexistence, explicit duplicate, and mergeCarts
  const { repos, seeded, srv, req } = await setupHttp();
  try {
    const branchId = seeded.branches[0];
    const svc1 = seeded.services[0];
    const svc2 = seeded.services[1];
    const eligible1Res = await req('GET', `/staff?branchId=${branchId}&serviceId=${svc1}`);
    const eligibleStaff1 = eligible1Res.json.data?.[0]?.id || seeded.staff[0];

    const guestHeaders = { 'x-dev-auth-role': 'guest', 'x-booking-cart-session': 'adv9_guest_cart' };

    // Service-first: add svc1 with Any Stylist (staffId: null) -> 201 Created
    const add1 = await req('POST', '/cart/items', {
      headers: guestHeaders,
      body: { branchId, serviceId: svc1, staffId: null, quantity: 1 },
    });
    assert.equal(add1.status, 201, add1.text);
    assert.equal(add1.json.data.deduplicated, false);
    assert.equal(add1.json.data.cart.items.length, 1);
    const originalItemId = add1.json.data.addedItemId;

    // Provider-first: add SAME svc1 with eligible provider -> 200 OK, deduplicated in place
    const add1Reassign = await req('POST', '/cart/items', {
      headers: guestHeaders,
      body: { branchId, serviceId: svc1, staffId: eligibleStaff1, quantity: 1 },
    });
    assert.equal(add1Reassign.status, 200, add1Reassign.text);
    assert.equal(add1Reassign.json.data.deduplicated, true);
    assert.equal(add1Reassign.json.data.addedItemId, originalItemId);
    assert.equal(add1Reassign.json.data.cart.items.length, 1);
    assert.equal(Number(add1Reassign.json.data.cart.items[0].staff_id), Number(eligibleStaff1));

    // Reverse flow: back to Any Available (staffId: null) -> still 1 item
    const add1Reverse = await req('POST', '/cart/items', {
      headers: guestHeaders,
      body: { branchId, serviceId: svc1, staffId: null, quantity: 1 },
    });
    assert.equal(add1Reverse.status, 200, add1Reverse.text);
    assert.equal(add1Reverse.json.data.cart.items.length, 1);
    assert.equal(add1Reverse.json.data.cart.items[0].staff_id, null);

    // Distinct service svc2 -> 201 Created, cart now has 2 items
    const add2 = await req('POST', '/cart/items', {
      headers: guestHeaders,
      body: { branchId, serviceId: svc2, staffId: eligibleStaff1, quantity: 1 },
    });
    assert.equal(add2.status, 201, add2.text);
    assert.equal(add2.json.data.cart.items.length, 2);

    // Explicit allowDuplicate: true allows a deliberate 2nd line of svc1
    const addExplicitDup = await req('POST', '/cart/items', {
      headers: guestHeaders,
      body: { branchId, serviceId: svc1, staffId: null, quantity: 1, allowDuplicate: true },
    });
    assert.equal(addExplicitDup.status, 201, addExplicitDup.text);
    assert.equal(addExplicitDup.json.data.cart.items.length, 3);

    // Merge guest cart + authenticated cart with overlapping svc1 -> no duplicate created
    const mergeGuestHeaders = { 'x-dev-auth-role': 'guest', 'x-booking-cart-session': 'adv9_merge_guest' };
    const mergeUserHeaders = { 'x-dev-auth-role': 'customer', 'x-dev-auth-user': 'adv9-cust-1', 'x-booking-cart-session': 'adv9_merge_user' };
    await req('POST', '/cart/items', {
      headers: mergeGuestHeaders,
      body: { branchId, serviceId: svc1, staffId: eligibleStaff1, quantity: 1 },
    });
    await req('POST', '/cart/items', {
      headers: mergeUserHeaders,
      body: { branchId, serviceId: svc1, staffId: null, quantity: 1 },
    });
    const mergedRes = await req('POST', '/cart/merge', {
      headers: mergeUserHeaders,
      body: { guestCartToken: 'adv9_merge_guest', userCartToken: 'adv9_merge_user' },
    });
    assert.equal(mergedRes.status, 200, mergedRes.text);
    assert.equal(mergedRes.json.data.items.length, 1, 'Cart merge must collapse overlapping service into 1 item');
    assert.equal(Number(mergedRes.json.data.items[0].staff_id), Number(eligibleStaff1), 'Cart merge should prefer specific provider assignment');

    // 8. Authoritative pricing: Men's Haircut ($45) + Women's Haircut ($75) + 8% tax = $120.00 / $9.60 / $129.60
    const svc1Obj = await repos.catalog.getServiceById('default', svc1);
    const svc2Obj = await repos.catalog.getServiceById('default', svc2);
    await repos.catalog.saveService('default', { ...svc1Obj, price_minor: 4500 });
    await repos.catalog.saveService('default', { ...svc2Obj, price_minor: 7500 });
    await repos.core.upsertSetting('default', 'feeRules', [], false, 'test');
    await repos.core.upsertSetting(
      'default',
      'taxRules',
      [{ id: 'sales_8pct', name: 'Sales Tax', rateBps: 800, isInclusive: false, isActive: true }],
      true,
      'test'
    );
    const quoteRes = await req('POST', '/pricing/quote', {
      body: {
        branchId,
        items: [
          { serviceId: svc1, quantity: 1 },
          { serviceId: svc2, quantity: 1 },
        ],
      },
    });
    assert.equal(quoteRes.status, 200, quoteRes.text);
    const q = quoteRes.json.data;
    assert.equal(q.subtotalMinor, 12000);
    assert.equal(q.taxMinor, 960);
    assert.equal(q.totalMinor, 12960);
  } finally {
    await srv.close();
  }
});

test('ADV-10: zero default deposit, advance payment modes, payment interface readiness, Salon resources, Together sequential scheduling, calendar availability, own-hold exclusion & prompt copy', async () => {
  const { repos, seeded, srv, req } = await setupHttp();
  try {
    // 1. Default seeded policy must NOT charge automatic 20% deposit
    const policies = await repos.core.listPolicies('default');
    const defaultPolicy = policies.find((p) => p.is_default) || policies[0];
    assert.ok(defaultPolicy, 'Expected default seeded policy');
    assert.equal(Number(defaultPolicy.deposit_bps || 0), 0, 'Default policy deposit_bps must be 0');

    // 2. Default paymentModes exclude pay_later
    const defaults = DEFAULT_SETTINGS;
    assert.ok(!defaults.paymentModes.includes('pay_later'), 'pay_later must be removed from default paymentModes');
    assert.ok(defaults.paymentModes.includes('card_online'), 'card_online must be supported');
    assert.ok(defaults.paymentModes.includes('pay_at_location'), 'pay_at_location must be supported');
    assert.equal(defaults.paymentPolicy.advancePaymentMode, 'none');

    // 3. Payment interface never falsely reports unconfigured online payments/refunds as processed
    const payProvider = createNoopPaymentProvider();
    assert.equal(payProvider.isLiveConfigured, false);
    const session = await payProvider.createPaymentSession({
      bookingReference: 'BK-TEST',
      amountMinor: 2592,
      currency: 'USD',
      paymentMethod: 'card_online',
    });
    assert.equal(session.status, 'unconfigured');
    assert.equal(session.liveProcessed, false);
    const refund = await payProvider.refund({ amountMinor: 2592, currency: 'USD', reason: 'Test' });
    assert.equal(refund.status, 'pending_manual_refund');
    assert.equal(refund.electronicRefundProcessed, false);

    // 4. Salon staff-based services must NOT require physical resources
    const salonCatalog = getIndustryCatalog('salon-spa');
    const mensCut = salonCatalog.services.find((s) => s.name === "Men's haircut");
    const womensCut = salonCatalog.services.find((s) => s.name === "Women's haircut");
    assert.equal(mensCut?.requires_resource, false, "Men's haircut should not require a physical resource");
    assert.equal(womensCut?.requires_resource, false, "Women's haircut should not require a physical resource");

    // 5. Public config truthfully reports depositConfigured: false by default
    const cfgRes = await req('GET', '/config');
    assert.equal(cfgRes.status, 200, cfgRes.text);
    assert.equal(cfgRes.json.data.capabilities.supportsDeposits, false);

    // 6. Pricing quote: none, percentage (20% of $120 + 8% tax = $25.92, remaining $103.68, total $129.60), fixed, full, before_tax_discount, caps
    const branchId = seeded.branches[0];
    const svc1 = seeded.services[0];
    const svc2 = seeded.services[1] || seeded.services[0];
    const svc1Obj = await repos.catalog.getServiceById('default', svc1);
    const svc2Obj = await repos.catalog.getServiceById('default', svc2);
    await repos.catalog.saveService('default', { ...svc1Obj, price_minor: 4500, duration_minutes: 30, prep_minutes: 0, cleanup_minutes: 0, buffer_before_minutes: 0, buffer_after_minutes: 0 });
    await repos.catalog.saveService('default', { ...svc2Obj, price_minor: 7500, duration_minutes: 30, prep_minutes: 0, cleanup_minutes: 0, buffer_before_minutes: 0, buffer_after_minutes: 0 });
    await repos.core.upsertSetting('default', 'feeRules', [], false, 'test');
    await repos.core.upsertSetting(
      'default',
      'taxRules',
      [{ id: 'sales_8pct', name: 'Sales Tax', rateBps: 800, isInclusive: false, isActive: true }],
      true,
      'test'
    );

    // Mode: none
    let qRes = await req('POST', '/pricing/quote', {
      body: { branchId, items: [{ serviceId: svc1, quantity: 1 }, { serviceId: svc2, quantity: 1 }] },
    });
    assert.equal(qRes.status, 200, qRes.text);
    assert.equal(qRes.json.data.totalMinor, 12960);
    assert.equal(qRes.json.data.depositDueMinor, 0);
    assert.equal(qRes.json.data.depositRequired, false);
    assert.equal(qRes.json.data.remainingBalanceMinor, 12960);

    // Mode: percentage (20% after tax & discount)
    await repos.core.savePolicy('default', {
      ...defaultPolicy,
      advance_payment_mode: 'percentage',
      deposit_bps: 2000,
      deposit_calculation_base: 'after_tax_discount',
      deposit_min_minor: null,
      deposit_max_minor: null,
    });
    qRes = await req('POST', '/pricing/quote', {
      body: { branchId, items: [{ serviceId: svc1, quantity: 1 }, { serviceId: svc2, quantity: 1 }] },
    });
    assert.equal(qRes.status, 200, qRes.text);
    assert.equal(qRes.json.data.totalMinor, 12960, 'Deposit must never be added as surcharge');
    assert.equal(qRes.json.data.depositDueMinor, 2592);
    assert.equal(qRes.json.data.remainingBalanceMinor, 10368);
    assert.equal(qRes.json.data.depositRequired, true);

    // Mode: percentage before tax & discount (20% of $120 = $24.00)
    await repos.core.savePolicy('default', {
      ...defaultPolicy,
      advance_payment_mode: 'percentage',
      deposit_bps: 2000,
      deposit_calculation_base: 'before_tax_discount',
      deposit_min_minor: null,
      deposit_max_minor: null,
    });
    qRes = await req('POST', '/pricing/quote', {
      body: { branchId, items: [{ serviceId: svc1, quantity: 1 }, { serviceId: svc2, quantity: 1 }] },
    });
    assert.equal(qRes.json.data.depositDueMinor, 2400);
    assert.equal(qRes.json.data.remainingBalanceMinor, 10560);

    // Mode: fixed with max cap
    await repos.core.savePolicy('default', {
      ...defaultPolicy,
      advance_payment_mode: 'fixed',
      deposit_bps: 0,
      deposit_fixed_minor: 5000,
      deposit_max_minor: 3000,
    });
    qRes = await req('POST', '/pricing/quote', {
      body: { branchId, items: [{ serviceId: svc1, quantity: 1 }, { serviceId: svc2, quantity: 1 }] },
    });
    assert.equal(qRes.json.data.depositDueMinor, 3000);
    assert.equal(qRes.json.data.remainingBalanceMinor, 9960);

    // Mode: full
    await repos.core.savePolicy('default', {
      ...defaultPolicy,
      advance_payment_mode: 'full',
      deposit_bps: 10000,
      deposit_fixed_minor: 0,
      deposit_min_minor: null,
      deposit_max_minor: null,
    });
    qRes = await req('POST', '/pricing/quote', {
      body: { branchId, items: [{ serviceId: svc1, quantity: 1 }, { serviceId: svc2, quantity: 1 }] },
    });
    assert.equal(qRes.json.data.depositDueMinor, 12960);
    assert.equal(qRes.json.data.remainingBalanceMinor, 0);

    // Restore default policy to none for scheduling checks
    await repos.core.savePolicy('default', {
      ...defaultPolicy,
      advance_payment_mode: 'none',
      deposit_bps: 0,
      deposit_fixed_minor: 0,
    });

    // 7. Availability calendar returns month status map & nextAvailableDate
    const date = futureWeekday(4);
    const monthStr = date.slice(0, 7);
    const calRes = await req(
      'GET',
      `/availability/calendar?branchId=${branchId}&serviceId=${svc1}&month=${monthStr}`
    );
    assert.equal(calRes.status, 200, calRes.text);
    assert.ok(calRes.json.data.days && typeof calRes.json.data.days === 'object');
    const validStatuses = new Set(['available', 'limited', 'booked', 'closed', 'past', 'out_of_window']);
    const sampleDay = calRes.json.data.days[date];
    assert.ok(sampleDay && validStatuses.has(sampleDay.status), `Invalid day status: ${JSON.stringify(sampleDay)}`);
    assert.ok(calRes.json.data.nextAvailableDate, 'Expected nextAvailableDate in calendar response');

    // 8. Sequential Together scheduling across two professionals where Provider B is busy during Provider A's slot
    const staffList = seeded.staff || [];
    assert.ok(staffList.length >= 2, 'Expected at least 2 seeded staff members');
    const staffA = staffList[1]; // Qualified for svc1
    const staffB = staffList[0]; // Qualified for svc2
    // Explicitly assign staffA to branchId for this dual-provider test at a single branch
    const staffAObj = (await repos.staff.listStaff('default', {})).find((s) => Number(s.id) === Number(staffA));
    if (staffAObj && !(staffAObj.branchIds || []).map(Number).includes(Number(branchId))) {
      await repos.staff.saveStaff('default', {
        ...staffAObj,
        branchIds: [Number(branchId)],
        shifts: [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
          branch_id: Number(branchId),
          day_of_week: dow,
          start_time: '08:00:00',
          end_time: '19:00:00',
        })),
      });
    }
    const daySlotsA = await req(
      'GET',
      `/availability/slots?branchId=${branchId}&serviceId=${svc1}&date=${date}&staffId=${staffA}`
    );
    assert.equal(daySlotsA.status, 200, daySlotsA.text);
    const firstSlotA = (daySlotsA.json.data || [])[0];
    assert.ok(firstSlotA, 'Expected open slot for staffA');

    // Own-hold exclusion: acquire a hold on firstSlotA and confirm excluding its token keeps it visible
    const holdRes = await req('POST', '/holds', {
      body: {
        branchId,
        serviceId: svc1,
        staffId: staffA,
        startAt: firstSlotA.startAt,
        endAt: firstSlotA.endAt,
      },
    });
    assert.equal(holdRes.status, 201, holdRes.text);
    const holdToken = holdRes.json.data.hold_token || holdRes.json.data.holdToken;
    assert.ok(holdToken, 'Expected hold_token from POST /holds');
    const withExclude = await req(
      'GET',
      `/availability/slots?branchId=${branchId}&serviceId=${svc1}&date=${date}&staffId=${staffA}&excludeHoldToken=${encodeURIComponent(holdToken)}`
    );
    assert.equal(withExclude.status, 200, withExclude.text);
    assert.ok(
      withExclude.json.data.some((s) => s.startAt === firstSlotA.startAt),
      'Excluding own holdToken must keep own slot available'
    );
    await req('DELETE', `/holds/${encodeURIComponent(holdToken)}`);

    // Block staffB specifically during interval 1 so staffB is busy at firstSlotA.startAt but free during interval 2
    await repos.resource.createBlock('default', {
      branch_id: branchId,
      target_type: 'staff',
      target_id: staffB,
      start_at: firstSlotA.startAt,
      end_at: firstSlotA.endAt,
      reason: 'Busy during interval 1',
    });

    const togetherRes = await req('POST', '/availability/together', {
      body: {
        branchId,
        date,
        items: [
          { serviceId: svc1, staffId: staffA, staffPreferenceMode: 'manual' },
          { serviceId: svc2, staffId: staffB, staffPreferenceMode: 'manual' },
        ],
      },
    });
    assert.equal(togetherRes.status, 200, togetherRes.text);
    const matchingTogether = (togetherRes.json.data || []).find((s) => s.startAt === firstSlotA.startAt);
    assert.ok(
      matchingTogether,
      'Together scheduling must allow sequential slot when staffB is busy during interval 1 but free during interval 2'
    );
    assert.equal(matchingTogether.assignments.length, 2);
    assert.equal(Number(matchingTogether.assignments[0].staffId), Number(staffA));
    assert.equal(Number(matchingTogether.assignments[1].staffId), Number(staffB));
    assert.equal(matchingTogether.assignments[1].startAt, matchingTogether.assignments[0].endAt);

    // 9. Exact duplicate prompt copy
    const switchCopy = buildReassignmentPromptCopy({
      existingItem: { service: { name: "Men's Haircut" }, staffName: 'Sofia Patel', staffId: 1, staffPreferenceMode: 'manual' },
      incomingItem: { service: { name: "Men's Haircut" }, staffName: 'Nadia Laurent', staffId: 2, staffPreferenceMode: 'manual' },
    });
    assert.equal(switchCopy.sameProvider, false);
    assert.equal(switchCopy.confirmLabel, 'Switch to Nadia Laurent');
    assert.equal(switchCopy.keepLabel, 'Keep Sofia Patel');

    const sameCopy = buildReassignmentPromptCopy({
      existingItem: { service: { name: "Men's Haircut" }, staffName: 'Nadia Laurent', staffId: 2, staffPreferenceMode: 'manual' },
      incomingItem: { service: { name: "Men's Haircut" }, staffName: 'Nadia Laurent', staffId: 2, staffPreferenceMode: 'manual' },
    });
    assert.equal(sameCopy.sameProvider, true);
    assert.ok(sameCopy.message.startsWith("Men's Haircut is already in your booking"));
  } finally {
    await srv.close();
  }
});




