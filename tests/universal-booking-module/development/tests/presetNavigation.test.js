import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { createDevAuthMiddleware } from '../server/src/fixtures/devAuthFixture.js';
import { BUILTIN_PRESETS } from '../server/src/modules/booking/config/presets.js';
import { seedDatabase } from '../scripts/seed.js';

function startTestServer() {
  const repos = createDevMemoryRepositories();
  return seedDatabase(repos, 'default').then(async () => {
    const app = express();
    app.use(express.json());
    app.use(createDevAuthMiddleware({ enabled: true }));

    // Support branch_manager & receptionist headers for RBAC navigation tests
    app.use((req, _res, next) => {
      const role = req.headers['x-test-role'];
      if (role) {
        req.user = {
          id: `user_${role}`,
          tenantId: 'default',
          roles: [String(role)],
          branchIds: req.headers['x-test-branches']
            ? String(req.headers['x-test-branches']).split(',').map(Number)
            : [],
          name: `Test ${role}`,
          email: `${role}@example.invalid`,
        };
      }
      next();
    });

    const bookingModule = createBookingModule({ repositories: repos });
    app.use('/api/v1/booking', bookingModule.router);

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}/api/v1/booking`;

    async function request(method, path, { headers = {}, body = undefined } = {}) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      return { status: res.status, json };
    }

    return {
      repos,
      bookingModule,
      request,
      close: () => new Promise((resolve) => server.close(resolve)),
    };
  });
}

test('All 16 built-in presets produce distinct, industry-tailored admin navigation', async () => {
  const env = await startTestServer();
  try {
    const presetKeys = BUILTIN_PRESETS.map((p) => p.presetKey);
    assert.equal(presetKeys.length, 16, 'Expected 16 built-in industry presets');

    const signatures = new Set();
    const configByPreset = {};

    for (const key of presetKeys) {
      const applyRes = await env.request('POST', '/admin/presets/apply', {
        headers: { 'x-test-role': 'admin' },
        body: { presetKey: key, resetFeatures: true },
      });
      assert.equal(applyRes.status, 200, `Failed applying preset ${key}: ${JSON.stringify(applyRes.json)}`);

      const cfgRes = await env.request('GET', '/config', {
        headers: { 'x-test-role': 'admin' },
      });
      assert.equal(cfgRes.status, 200);
      const nav = cfgRes.json.data.adminExperience;
      assert.ok(nav && Array.isArray(nav.groups) && nav.groups.length > 0, `Preset ${key} missing groups`);
      assert.ok(nav.allowedTabIds.includes('dashboard'), `Preset ${key} missing dashboard`);
      assert.ok(nav.dashboard?.title, `Preset ${key} missing dashboard title`);
      assert.ok(nav.dashboard?.kpis?.length >= 3, `Preset ${key} missing KPIs`);
      assert.ok(nav.calendar?.defaultView, `Preset ${key} missing default calendar view`);

      configByPreset[key] = nav;
      signatures.add(
        JSON.stringify({
          title: nav.dashboard.title,
          groups: nav.groups.map((g) => g.label),
          items: nav.items.map((it) => it.label),
        })
      );
    }

    assert.equal(signatures.size, 16, 'All 16 presets must produce distinct navigation experiences');

    // Hotel assertions
    const hotel = configByPreset['hotel-accommodation'];
    assert.ok(hotel.allowedTabIds.includes('resources'), 'Hotel must include Room Inventory');
    assert.ok(!hotel.allowedTabIds.includes('staff'), 'Hotel must NOT show Staff & Schedules');
    assert.ok(!hotel.allowedTabIds.includes('classes_packages'), 'Hotel must NOT show Classes & Packages');
    assert.equal(hotel.calendar.defaultView, 'by_resource');
    assert.ok(hotel.dashboard.bookingColumns.includes('dates'), 'Hotel dashboard must show stay dates');
    assert.ok(hotel.dashboard.bookingColumns.includes('occupancy'), 'Hotel dashboard must show occupancy');

    // Salon assertions
    const salon = configByPreset['salon-spa'];
    assert.ok(salon.allowedTabIds.includes('staff'), 'Salon must include Professionals/Staff');
    assert.ok(salon.allowedTabIds.includes('pos'), 'Salon must include POS');
    assert.ok(salon.allowedTabIds.includes('classes_packages'), 'Salon must include Packages');
    assert.ok(!salon.dashboard.bookingColumns.includes('occupancy'), 'Salon must NOT show guest occupancy');

    // Car wash assertions
    const carWash = configByPreset['car-wash-detailing'];
    assert.ok(carWash.allowedTabIds.includes('resources'), 'Car Wash must include Wash Bays');
    assert.ok(carWash.allowedTabIds.includes('pos'), 'Car Wash must include Walk-In Queue / POS');
    assert.equal(carWash.calendar.defaultView, 'by_resource');

    // Gym assertions
    const gym = configByPreset['gym-fitness'];
    assert.ok(gym.allowedTabIds.includes('classes_packages'), 'Gym must include Classes');
    assert.ok(gym.allowedTabIds.includes('staff'), 'Gym must include Trainers');

    // Vehicle Rental assertions
    const rental = configByPreset['car-vehicle-rental'];
    assert.ok(rental.allowedTabIds.includes('resources'), 'Vehicle Rental must include Fleet Inventory');
    assert.ok(!rental.allowedTabIds.includes('staff'), 'Vehicle Rental must NOT show Staff Shifts');
    assert.equal(rental.calendar.defaultView, 'by_resource');
  } finally {
    await env.close();
  }
});

test('Custom preset generates dynamic navigation from terminology and bookingModels', async () => {
  const env = await startTestServer();
  try {
    const saveRes = await env.request('POST', '/admin/presets', {
      headers: { 'x-test-role': 'admin' },
      body: {
        presetKey: 'pet-grooming-studio',
        name: 'Pet Grooming Studio',
        description: 'Grooming appointments, baths, and trimmers',
        terminology: {
          bookingSingular: 'Grooming Visit',
          bookingPlural: 'Grooming Visits',
          servicePlural: 'Grooming Services',
          staffPlural: 'Groomers',
          resourcePlural: 'Tubs & Tables',
        },
        bookingModels: {
          staffBased: true,
          resourceBased: true,
          overnight: false,
          groupCapacity: false,
          walkIn: true,
        },
      },
    });
    assert.equal(saveRes.status, 201);

    const applyRes = await env.request('POST', '/admin/presets/apply', {
      headers: { 'x-test-role': 'admin' },
      body: { presetKey: 'pet-grooming-studio' },
    });
    assert.equal(applyRes.status, 200);

    const nav = applyRes.json.data.adminExperience;
    assert.ok(nav.dashboard.title.includes('Pet Grooming Studio'));
    const bookingsItem = nav.items.find((i) => i.id === 'bookings');
    const staffItem = nav.items.find((i) => i.id === 'staff');
    assert.equal(bookingsItem?.label, 'Grooming Visits');
    assert.ok(staffItem?.label.includes('Groomers'));
  } finally {
    await env.close();
  }
});

test('Disabled preset features stay hidden AND return HTTP 403 from backend routes', async () => {
  const env = await startTestServer();
  try {
    const applyRes = await env.request('POST', '/admin/presets/apply', {
      headers: { 'x-test-role': 'admin' },
      body: { presetKey: 'hotel-accommodation', resetFeatures: true },
    });
    assert.equal(applyRes.status, 200);

    const cfgRes = await env.request('GET', '/config', { headers: { 'x-test-role': 'admin' } });
    const nav = cfgRes.json.data.adminExperience;
    assert.ok(!nav.allowedTabIds.includes('classes_packages'), 'Classes & Packages must be hidden for Hotel');
    assert.ok(!nav.allowedTabIds.includes('staff'), 'Staff & Schedules must be hidden for Hotel');

    // Verify backend enforces disabled features with HTTP 403
    const groupRes = await env.request('GET', '/groups/sessions');
    assert.equal(groupRes.status, 403, 'Disabled group-bookings route must return 403 under Hotel preset');

    const staffRes = await env.request('GET', '/staff');
    assert.equal(staffRes.status, 403, 'Disabled staff-scheduling route must return 403 under Hotel preset');
  } finally {
    await env.close();
  }
});

test('Preset switching preserves existing bookings, customers, and custom featureOverrides unless resetFeatures=true', async () => {
  const env = await startTestServer();
  try {
    // Seed a salon booking & customer first
    await env.request('POST', '/admin/presets/apply', {
      headers: { 'x-test-role': 'admin' },
      body: { presetKey: 'salon-spa', resetFeatures: true },
    });
    const catalogRes = await env.request('GET', '/catalog');
    const firstService = catalogRes.json.data.services[0];
    const branchRes = await env.request('GET', '/branches');
    const firstBranch = branchRes.json.data[0];

    const createBookingRes = await env.request('POST', '/admin/bookings', {
      headers: { 'x-test-role': 'admin' },
      body: {
        branchId: firstBranch.id,
        isWalkIn: false,
        allowOutsideHours: true,
        paymentMode: 'pay_at_location',
        items: [{ serviceId: firstService.id, startAt: '2027-03-10T11:00:00.000Z' }],
        customer: {
          firstName: 'Jordan',
          lastName: 'Preserved',
          email: 'jordan.preserved@example.invalid',
          phone: '+15550199',
          consentAccepted: true,
        },
      },
    });
    assert.equal(createBookingRes.status, 201, `Expected booking to succeed without Stripe: ${JSON.stringify(createBookingRes.json)}`);
    const bookingId = createBookingRes.json.data.booking.id;

    // Set an explicit custom feature override enabling group-bookings even in Hotel
    const overrideRes = await env.request('POST', '/admin/settings', {
      headers: { 'x-test-role': 'admin' },
      body: { key: 'featureOverrides', value: { 'group-bookings': true } },
    });
    assert.equal(overrideRes.status, 200);

    // Switch to Hotel WITHOUT resetFeatures -> custom override MUST be preserved
    const switchPreserve = await env.request('POST', '/admin/presets/apply', {
      headers: { 'x-test-role': 'admin' },
      body: { presetKey: 'hotel-accommodation' },
    });
    assert.equal(switchPreserve.status, 200);
    assert.ok(
      (switchPreserve.json.data.preservedCustomizations || []).includes('group-bookings'),
      'group-bookings override should be reported as preserved'
    );
    const groupAllowed = await env.request('GET', '/groups/sessions');
    assert.equal(groupAllowed.status, 200, 'Preserved group-bookings override must keep route accessible');

    // Existing booking & customer MUST remain intact in storage AND stay isolated from Hotel Front Desk
    const hotelScopedBk = await env.request('GET', '/admin/bookings', { headers: { 'x-test-role': 'admin' } });
    assert.equal(hotelScopedBk.json.data.items.some((b) => Number(b.id) === Number(bookingId)), false, 'Non-hotel booking must not leak into Hotel view');
    const allBk = await env.request('GET', '/admin/bookings?presetKey=all', { headers: { 'x-test-role': 'admin' } });
    assert.ok(allBk.json.data.items.some((b) => Number(b.id) === Number(bookingId)), 'Historical booking must survive preset switch');

    // Now switch WITH resetFeatures: true -> override MUST be cleared & return 403
    const switchReset = await env.request('POST', '/admin/presets/apply', {
      headers: { 'x-test-role': 'admin' },
      body: { presetKey: 'hotel-accommodation', resetFeatures: true },
    });
    assert.equal(switchReset.status, 200);
    const groupBlocked = await env.request('GET', '/groups/sessions');
    assert.equal(groupBlocked.status, 403, 'resetFeatures=true must clear override and return 403');
  } finally {
    await env.close();
  }
});

test('Role-based and unauthenticated GET /config navigation filtering is strictly enforced', async () => {
  const env = await startTestServer();
  try {
    await env.request('POST', '/admin/presets/apply', {
      headers: { 'x-test-role': 'admin' },
      body: { presetKey: 'salon-spa', resetFeatures: true },
    });

    // Unauthenticated guest -> zero admin tabs
    const guestCfg = await env.request('GET', '/config');
    assert.equal(guestCfg.json.data.adminExperience.allowedTabIds.length, 0);

    // Customer -> zero admin tabs
    const customerCfg = await env.request('GET', '/config', { headers: { 'x-test-role': 'customer' } });
    assert.equal(customerCfg.json.data.adminExperience.allowedTabIds.length, 0);

    // Staff -> zero admin tabs
    const staffCfg = await env.request('GET', '/config', { headers: { 'x-test-role': 'staff' } });
    assert.equal(staffCfg.json.data.adminExperience.allowedTabIds.length, 0);

    // Receptionist -> front-desk tabs only, NO settings/presets/ledger/payments
    const recCfg = await env.request('GET', '/config', { headers: { 'x-test-role': 'receptionist' } });
    const recTabs = recCfg.json.data.adminExperience.allowedTabIds;
    assert.ok(recTabs.includes('bookings'), 'Receptionist must see bookings');
    assert.ok(!recTabs.includes('settings'), 'Receptionist must NOT see policies/settings');
    assert.ok(!recTabs.includes('presets'), 'Receptionist must NOT see presets');
    assert.ok(!recTabs.includes('ledger'), 'Receptionist must NOT see ledger');

    // Admin -> full preset tabs
    const adminCfg = await env.request('GET', '/config', { headers: { 'x-test-role': 'admin' } });
    const adminTabs = adminCfg.json.data.adminExperience.allowedTabIds;
    assert.ok(adminTabs.includes('settings') && adminTabs.includes('presets') && adminTabs.includes('ledger'));

    // Single-location branch manager does not see branches tab when only 1 branch exists
    const mgrCfg = await env.request('GET', '/config', { headers: { 'x-test-role': 'branch_manager', 'x-test-branches': '1' } });
    assert.ok(!mgrCfg.json.data.adminExperience.allowedTabIds.includes('settings'), 'Branch manager cannot see admin settings');
  } finally {
    await env.close();
  }
});

test('Booking flow works with zero electronic payment provider (paymentProvider=none)', async () => {
  const env = await startTestServer();
  try {
    const cfg = await env.request('GET', '/config');
    assert.equal(cfg.json.data.integrations.paymentProvider, 'none');
    assert.equal(cfg.json.data.integrations.paymentConfigured, false);

    const catalogRes = await env.request('GET', '/catalog');
    const branchRes = await env.request('GET', '/branches');
    const res = await env.request('POST', '/admin/bookings', {
      headers: { 'x-test-role': 'admin' },
      body: {
        branchId: branchRes.json.data[0].id,
        allowOutsideHours: true,
        paymentMode: 'pay_at_location',
        items: [{ serviceId: catalogRes.json.data.services[0].id, startAt: '2027-04-12T10:00:00.000Z' }],
        customer: {
          firstName: 'Sam',
          lastName: 'CashOnly',
          email: 'sam.cash@example.invalid',
          phone: '+15550101',
          consentAccepted: true,
        },
      },
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.data.booking.payment_status, 'pay_at_location');
  } finally {
    await env.close();
  }
});
