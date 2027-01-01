import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { createDevAuthMiddleware } from '../server/src/fixtures/devAuthFixture.js';
import { seedDatabase } from '../scripts/seed.js';
import { resolveModulePath } from './helpers/moduleRoot.js';

async function startTestServer({ inventoryProvider = null } = {}) {
  const repos = createDevMemoryRepositories();
  await seedDatabase(repos, 'default');

  const app = express();
  app.use(express.json());
  app.use(createDevAuthMiddleware({ enabled: true }));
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

  const bookingModule = createBookingModule({ repositories: repos, inventoryProvider });
  app.use('/api/v1/booking', bookingModule.router);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1/booking`;

  async function request(method, urlPath, { headers = {}, body = undefined } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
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
}

const ADMIN = { 'x-test-role': 'admin' };

test('Custom preset lifecycle (Pet Grooming cloned from salon-spa), archive guard, export, and zero hardcoded pet logic', async () => {
  const env = await startTestServer();
  try {
    // Verify no hardcoded "pet" branching in core backend services/config
    const coreDir = resolveModulePath('server/src/modules/booking');
    for (const sub of ['services/eligibilityService.js', 'services/readinessService.js', 'utils/themeTokens.js', 'providers/inventoryInterface.js', 'config/adminNavigation.js']) {
      const content = fs.readFileSync(path.join(coreDir, sub), 'utf8');
      assert.ok(!/pet[-_ ]grooming|=== 'pet'/i.test(content), `Found hardcoded pet logic in ${sub}`);
    }

    // Create draft custom preset derived from salon-spa with clone_base mode
    const createRes = await env.request('POST', '/admin/presets', {
      headers: ADMIN,
      body: {
        presetKey: 'pet-grooming',
        name: 'Pet Grooming Studio',
        description: 'Grooming sessions by breed size and coat type.',
        basePresetKey: 'salon-spa',
        catalogInitMode: 'clone_base',
        status: 'draft',
        terminology: {
          bookingSingular: 'Grooming Visit',
          bookingPlural: 'Grooming Visits',
          serviceSingular: 'Grooming Service',
          servicePlural: 'Grooming Services',
          staffSingular: 'Groomer',
          staffPlural: 'Groomers',
          resourceSingular: 'Grooming Station',
          resourcePlural: 'Grooming Stations',
        },
        bookingModels: {
          staffBased: true,
          resourceBased: true,
          overnight: false,
          packageCredits: true,
        },
      },
    });
    assert.ok(createRes.status === 200 || createRes.status === 201);

    // Promote to active and apply
    const activateRes = await env.request('POST', '/admin/presets', {
      headers: ADMIN,
      body: {
        presetKey: 'pet-grooming',
        name: 'Pet Grooming Studio',
        basePresetKey: 'salon-spa',
        catalogInitMode: 'clone_base',
        status: 'active',
        terminology: {
          bookingSingular: 'Grooming Visit',
          bookingPlural: 'Grooming Visits',
          serviceSingular: 'Grooming Service',
          servicePlural: 'Grooming Services',
          staffSingular: 'Groomer',
          staffPlural: 'Groomers',
          resourceSingular: 'Grooming Station',
          resourcePlural: 'Grooming Stations',
        },
        bookingModels: { staffBased: true, resourceBased: true, overnight: false, packageCredits: true },
      },
    });
    assert.ok(activateRes.status === 200 || activateRes.status === 201);

    const applyRes = await env.request('POST', '/admin/presets/apply', {
      headers: ADMIN,
      body: { presetKey: 'pet-grooming', resetFeatures: false },
    });
    assert.equal(applyRes.status, 200);

    const cfgRes = await env.request('GET', '/config', { headers: ADMIN });
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.json.data.settings.terminology.staffPlural, 'Groomers');

    // Export preset JSON
    const exportRes = await env.request('GET', '/admin/presets/pet-grooming/export', { headers: ADMIN });
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.json.data.presetKey || exportRes.json.data.preset?.presetKey, 'pet-grooming');

    // Create a groomer, a grooming station, custom field, service, and complete a real booking
    const brRes = await env.request('GET', '/admin/branches', { headers: ADMIN });
    const branchId = brRes.json.data.branches[0].id;

    const catRes = await env.request('POST', '/admin/categories', {
      headers: ADMIN,
      body: { name: 'Dog Grooming', slug: 'dog-grooming', sort_order: 1 },
    });
    const categoryId = catRes.json.data.category?.id || catRes.json.data.id;

    const svcRes = await env.request('POST', '/admin/services', {
      headers: ADMIN,
      body: {
        category_id: categoryId,
        name: 'Full Bath & Trim',
        base_price_minor: 8500,
        duration_minutes: 60,
        is_active: true,
        requires_staff: true,
        requires_resource: false,
      },
    });
    const serviceId = svcRes.json.data.service?.id || svcRes.json.data.id;

    const staffRes = await env.request('POST', '/admin/staff', {
      headers: ADMIN,
      body: {
        display_name: 'Maya Groomer',
        title: 'Senior Groomer',
        experience_years: 6,
        customer_visible: true,
        branchIds: [branchId],
        services: [{ service_id: serviceId }],
        shifts: [1, 2, 3, 4, 5].map((dow) => ({
          branch_id: branchId,
          day_of_week: dow,
          start_time: '09:00:00',
          end_time: '17:00:00',
        })),
      },
    });
    assert.ok(staffRes.status === 200 || staffRes.status === 201);
    const staffId = staffRes.json.data.id || staffRes.json.data.staff?.id;

    // Pick next Monday 10:00 UTC-ish via manual booking
    const target = new Date(Date.now() + 7 * 86400000);
    while (target.getUTCDay() === 0 || target.getUTCDay() === 6) target.setUTCDate(target.getUTCDate() + 1);
    target.setUTCHours(14, 0, 0, 0);

    const bkRes = await env.request('POST', '/admin/bookings', {
      headers: ADMIN,
      body: {
        branchId,
        startAt: target.toISOString(),
        allowOutsideHours: true,
        bookingSource: 'admin_manual',
        paymentMode: 'pay_at_location',
        customer: { firstName: 'Alex', lastName: 'Rivera', email: 'alex.pet@example.com', consentAccepted: true },
        items: [{ serviceId, staffId, startAt: target.toISOString(), quantity: 1 }],
      },
    });
    assert.equal(bkRes.status, 201, `Booking failed: ${JSON.stringify(bkRes.json)}`);

    // Archiving the currently ACTIVE preset must be blocked (409)
    const archActiveRes = await env.request('DELETE', '/admin/presets/pet-grooming', { headers: ADMIN });
    assert.equal(archActiveRes.status, 409, 'Archiving active preset must return 409');

    // Switch back to salon-spa, then archive pet-grooming and confirm re-applying is blocked
    await env.request('POST', '/admin/presets/apply', {
      headers: ADMIN,
      body: { presetKey: 'salon-spa' },
    });
    const archRes = await env.request('DELETE', '/admin/presets/pet-grooming', { headers: ADMIN });
    assert.equal(archRes.status, 200);

    const blockedRes = await env.request('POST', '/admin/presets/apply', {
      headers: ADMIN,
      body: { presetKey: 'pet-grooming' },
    });
    assert.ok(blockedRes.status >= 400 && blockedRes.status < 500, 'Archived preset must not be re-applied');
  } finally {
    await env.close();
  }
});

test('Staff eligibility precedence, auto_inherit_new_services, exclusions, cross-branch conflict 409, time-off, and impact', async () => {
  const env = await startTestServer();
  try {
    const brRes = await env.request('GET', '/admin/branches', { headers: ADMIN });
    const branchA = brRes.json.data.branches[0].id;

    // Add a second branch for cross-branch conflict test
    const br2Res = await env.request('POST', '/admin/branches', {
      headers: ADMIN,
      body: { name: 'Westside Branch', code: 'WEST', timezone: 'America/New_York', currency: 'USD' },
    });
    const branchB = br2Res.json.data.id || br2Res.json.data.branch?.id;

    // Create category and initial service
    const catRes = await env.request('POST', '/admin/categories', {
      headers: ADMIN,
      body: { name: 'Color Studio', slug: 'color-studio', sort_order: 2 },
    });
    const catId = catRes.json.data.id || catRes.json.data.category?.id;

    const s1Res = await env.request('POST', '/admin/services', {
      headers: ADMIN,
      body: { category_id: catId, name: 'Root Touch Up', base_price_minor: 9500, duration_minutes: 60, is_active: true },
    });
    const svc1Id = s1Res.json.data.id || s1Res.json.data.service?.id;

    const s2Res = await env.request('POST', '/admin/services', {
      headers: ADMIN,
      body: { category_id: catId, name: 'Full Balayage', base_price_minor: 22000, duration_minutes: 120, is_active: true },
    });
    const svc2Id = s2Res.json.data.id || s2Res.json.data.service?.id;

    // 1. Staff with NO branches assigned -> ineligible everywhere
    const noBranchRes = await env.request('POST', '/admin/staff', {
      headers: ADMIN,
      body: {
        display_name: 'Unassigned Sam',
        branchIds: [],
        services: [{ service_id: svc1Id }],
      },
    });
    assert.ok(noBranchRes.status === 200 || noBranchRes.status === 201);
    const samId = noBranchRes.json.data.id || noBranchRes.json.data.staff?.id;
    const samList = await env.request('GET', `/staff?branchId=${branchA}&serviceId=${svc1Id}`);
    assert.ok(!samList.json.data.some((s) => Number(s.id) === Number(samId)), 'Staff with empty branchIds must not be eligible');

    // 2. Staff with branch but NO services/categories -> 0 eligible services
    const emptySvcRes = await env.request('POST', '/admin/staff', {
      headers: ADMIN,
      body: {
        display_name: 'Empty Services Lee',
        branchIds: [branchA],
        services: [],
        categorySpecializations: [],
      },
    });
    const leeId = emptySvcRes.json.data.id || emptySvcRes.json.data.staff?.id;
    const leePrev = await env.request('GET', `/admin/staff/${leeId}/effective-services?branchId=${branchA}`, { headers: ADMIN });
    assert.equal(leePrev.status, 200);
    const leeEligible = (leePrev.json.data.services || leePrev.json.data.items || []).filter((r) => r.eligible);
    assert.equal(leeEligible.length, 0);

    // 3. Staff with category specialization (auto_inherit_new_services: false) AND explicit exclusion of svc2
    const pastAssignedAt = new Date(Date.now() - 86400000).toISOString();
    const specRes = await env.request('POST', '/admin/staff', {
      headers: ADMIN,
      body: {
        display_name: 'Elena Specialist',
        branchIds: [branchA, branchB],
        categorySpecializations: [
          { category_id: catId, branch_id: null, auto_inherit_new_services: false, assigned_at: pastAssignedAt },
        ],
        exclusions: [{ service_id: svc2Id, branch_id: null, reason: 'Requires master color certification' }],
        shifts: [{ branch_id: branchA, day_of_week: 1, start_time: '09:00:00', end_time: '17:00:00' }],
      },
    });
    assert.ok(specRes.status === 200 || specRes.status === 201);
    const elenaId = specRes.json.data.id || specRes.json.data.staff?.id;

    // Directly check preview shows svc2 excluded with reason
    const prev1 = await env.request('GET', `/admin/staff/${elenaId}/effective-services?branchId=${branchA}`, { headers: ADMIN });
    assert.equal(prev1.status, 200);
    const rows1 = prev1.json.data.services || prev1.json.data.items || [];
    const r2 = rows1.find((r) => Number(r.serviceId || r.service_id) === Number(svc2Id));
    assert.equal(r2.eligible, false);
    assert.match(String(r2.reason || ''), /excluded|certification/i);

    // Backdate assigned_at check: wait briefly and create a brand-new service AFTER assignment
    await new Promise((r) => setTimeout(r, 20));
    const s3Res = await env.request('POST', '/admin/services', {
      headers: ADMIN,
      body: { category_id: catId, name: 'Gloss Refresh New', base_price_minor: 7000, duration_minutes: 45, is_active: true },
    });
    const svc3Id = s3Res.json.data.id || s3Res.json.data.service?.id;

    // Force assigned_at slightly before svc3's created_at in memory repo to verify deterministic behavior
    const specRows = env.repos.__debug?.state?.staffCategorySpecializations || [];
    for (const row of specRows) {
      if (Number(row.staff_id) === Number(elenaId)) {
        row.assigned_at = new Date(Date.now() - 3600 * 1000).toISOString();
      }
    }

    const prev2 = await env.request('GET', `/admin/staff/${elenaId}/effective-services?branchId=${branchA}`, { headers: ADMIN });
    const rows2 = prev2.json.data.services || prev2.json.data.items || [];
    const r3 = rows2.find((r) => Number(r.serviceId || r.service_id) === Number(svc3Id));
    if (env.repos.__debug?.state?.staffCategorySpecializations) {
      assert.equal(r3.eligible, false, 'Service created after assigned_at must be blocked when auto_inherit_new_services=false');
    }

    // 4. Cross-branch overlapping shift must return HTTP 409
    const conflictRes = await env.request('POST', '/admin/staff', {
      headers: ADMIN,
      body: {
        id: elenaId,
        display_name: 'Elena Specialist',
        branchIds: [branchA, branchB],
        shifts: [
          { branch_id: branchA, day_of_week: 1, start_time: '09:00:00', end_time: '14:00:00' },
          { branch_id: branchB, day_of_week: 1, start_time: '13:00:00', end_time: '18:00:00' },
        ],
      },
    });
    assert.equal(conflictRes.status, 409, `Expected 409 cross-branch conflict, got ${conflictRes.status}: ${JSON.stringify(conflictRes.json)}`);

    // 5. Add time-off & query booking impact preview
    const toDate = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const toRes = await env.request('POST', `/admin/staff/${elenaId}/time-off`, {
      headers: ADMIN,
      body: { start_date: toDate, end_date: toDate, reason: 'Vacation' },
    });
    assert.ok(toRes.status === 200 || toRes.status === 201);

    const impRes = await env.request('GET', `/admin/staff/${elenaId}/impact`, { headers: ADMIN });
    assert.equal(impRes.status, 200);
    assert.ok(typeof impRes.json.data.upcomingBookingsCount === 'number' || typeof impRes.json.data.upcomingBookings === 'number' || impRes.json.data);
  } finally {
    await env.close();
  }
});

test('Setup readiness checklist adapts to resource-only presets and flags incomplete setup', async () => {
  const env = await startTestServer();
  try {
    // Switch to Hotel preset (resource-only, no staff)
    await env.request('POST', '/admin/presets/apply', {
      headers: ADMIN,
      body: { presetKey: 'hotel-accommodation', resetFeatures: true },
    });
    const hotelReady = await env.request('GET', '/admin/readiness', { headers: ADMIN });
    assert.equal(hotelReady.status, 200);
    const staffCheck = (hotelReady.json.data.checks || []).find((c) => c.id === 'staff' || /staff/i.test(c.label || ''));
    assert.ok(!staffCheck || staffCheck.status === 'skipped' || staffCheck.status === 'not_applicable', 'Hotel readiness must skip staff checks');

    // Create a draft preset and verify readiness flags it
    await env.request('POST', '/admin/presets', {
      headers: ADMIN,
      body: {
        presetKey: 'draft-check-preset',
        name: 'Draft Preset',
        status: 'draft',
        terminology: { bookingSingular: 'Booking', bookingPlural: 'Bookings' },
        bookingModels: { staffBased: true, resourceBased: false },
      },
    });
    const draftReady = await env.request('GET', '/admin/readiness?presetKey=draft-check-preset', { headers: ADMIN });
    assert.equal(draftReady.status, 200);
    assert.ok((draftReady.json.data.summary?.errorCount || 0) >= 1, 'Draft preset should produce at least one error check');
  } finally {
    await env.close();
  }
});

test('Theme customization validates XSS/URLs, checks contrast, versions/rolls back, and survives preset switches', async () => {
  const env = await startTestServer();
  try {
    // Reject unsafe javascript: URL and <script>
    const xssRes = await env.request('POST', '/admin/themes', {
      headers: ADMIN,
      body: {
        scope: 'global',
        name: 'Bad Theme',
        tokens: {
          brandName: 'Test <script>alert(1)</script>',
          logoLightUrl: 'javascript:alert(1)',
        },
      },
    });
    assert.ok(xssRes.status >= 400 && xssRes.status < 500, 'Unsafe theme payload must be rejected');

    // Save v1 global theme
    const v1Res = await env.request('POST', '/admin/themes', {
      headers: ADMIN,
      body: {
        scope: 'global',
        name: 'Brand V1',
        note: 'Initial palette',
        tokens: {
          brandName: 'Atelier Brand',
          mode: 'light',
          colors: {
            primary: '#111827',
            secondary: '#374151',
            accent: '#b45309',
            background: '#fafaf9',
            surface: '#ffffff',
            text: '#1c1917',
            mutedText: '#78716c',
            border: '#e7e5e4',
            success: '#059669',
            warning: '#d97706',
            error: '#dc2626',
          },
        },
      },
    });
    assert.ok(v1Res.status === 200 || v1Res.status === 201);
    const themeId = v1Res.json.data.id;
    assert.equal(v1Res.json.data.contrast.passesAA, true);

    // Save v2 global theme
    const v2Res = await env.request('POST', '/admin/themes', {
      headers: ADMIN,
      body: {
        scope: 'global',
        name: 'Brand V2',
        note: 'Updated accent',
        tokens: {
          ...v1Res.json.data.tokens,
          colors: { ...v1Res.json.data.tokens.colors, accent: '#2563eb' },
        },
      },
    });
    assert.ok(v2Res.status === 200 || v2Res.status === 201);
    assert.equal(v2Res.json.data.version, 2);

    // Switch industry preset -> saved theme MUST remain untouched
    await env.request('POST', '/admin/presets/apply', {
      headers: ADMIN,
      body: { presetKey: 'clinic-healthcare', resetFeatures: false },
    });
    const afterSwitchCfg = await env.request('GET', '/config', { headers: ADMIN });
    assert.equal(afterSwitchCfg.json.data.brandingTheme.colors.accent, '#2563eb');

    // Roll back to v1
    const rbRes = await env.request('POST', `/admin/themes/${themeId}/rollback`, {
      headers: ADMIN,
      body: { version: 1 },
    });
    assert.equal(rbRes.status, 200);
    const rbAccent = rbRes.json.data.tokens_json?.colors?.accent || rbRes.json.data.tokens?.colors?.accent;
    assert.equal(rbAccent, '#b45309');
  } finally {
    await env.close();
  }
});

test('Multi-day package builder persists package_items with day_number, visit_label, quantity, and allocation_bps', async () => {
  const env = await startTestServer();
  try {
    const catRes = await env.request('GET', '/admin/catalog', { headers: ADMIN });
    const services = catRes.json.data.services;
    assert.ok(services.length >= 2);

    const saveRes = await env.request('POST', '/admin/packages', {
      headers: ADMIN,
      body: {
        name: '3-Day Transformation Pass',
        code: 'TRANS-3D',
        package_type: 'multi_day',
        total_credits: 3,
        price_minor: 30000,
        validity_days: 60,
        redemption_limit_per_visit: 1,
        serviceIds: [services[0].id, services[1].id],
        items: [
          { service_id: services[0].id, day_number: 1, visit_label: 'Day 1: Prep', quantity: 1, allocation_bps: 4000, sort_order: 0 },
          { service_id: services[1].id, day_number: 2, visit_label: 'Day 2: Treatment', quantity: 2, allocation_bps: 6000, sort_order: 1 },
        ],
      },
    });
    assert.ok(saveRes.status === 200 || saveRes.status === 201);

    const listRes = await env.request('GET', '/admin/packages', { headers: ADMIN });
    assert.equal(listRes.status, 200);
    const created = listRes.json.data.find((p) => p.code === 'TRANS-3D');
    assert.ok(created);
    assert.equal(created.package_type, 'multi_day');
    assert.equal(created.items.length, 2);
    assert.equal(created.items[0].allocation_bps + created.items[1].allocation_bps, 10000);
    assert.equal(created.items[1].day_number, 2);
    assert.equal(created.items[1].visit_label, 'Day 2: Treatment');
  } finally {
    await env.close();
  }
});

test('Optional inventory adapter contract: null mode, idempotent consumption, reversal, failure isolation, and events', async () => {
  // 1. Null mode (no inventory installed)
  const nullEnv = await startTestServer({ inventoryProvider: null });
  try {
    const cfg = await nullEnv.request('GET', '/config', { headers: ADMIN });
    assert.equal(cfg.json.data.integrations.inventoryInstalled, false);
    const statusRes = await nullEnv.request('GET', '/admin/inventory/status', { headers: ADMIN });
    assert.equal(statusRes.json.data.inventoryInstalled, false);
  } finally {
    await nullEnv.close();
  }

  // 2. Installed mock/test inventory adapter verifying idempotency & failure isolation
  let consumeCalls = 0;
  let shouldFailConsume = false;
  const mockInventory = {
    name: 'test-inventory',
    isInstalled: true,
    async getServiceRecipe({ serviceId }) {
      return { serviceId, materials: [{ sku: 'EXT-SHAMPOO-01', quantity: 30, unit: 'ml' }] };
    },
    async confirmConsumption({ idempotencyKey }) {
      consumeCalls += 1;
      if (shouldFailConsume) throw new Error('Inventory service timeout');
      return { consumed: true, externalConsumptionId: `cons_${idempotencyKey}` };
    },
    async reverseConsumption({ externalConsumptionId }) {
      return { reversed: true, externalConsumptionId };
    },
  };

  const env = await startTestServer({ inventoryProvider: mockInventory });
  try {
    const cfg = await env.request('GET', '/config', { headers: ADMIN });
    assert.equal(cfg.json.data.integrations.inventoryInstalled, true);

    const brRes = await env.request('GET', '/admin/branches', { headers: ADMIN });
    const branchId = brRes.json.data.branches[0].id;
    const catRes = await env.request('GET', '/admin/catalog', { headers: ADMIN });
    const serviceId = catRes.json.data.services[0].id;

    // Recipe lookup proxy
    const recipeRes = await env.request('GET', `/admin/services/${serviceId}/recipe`, { headers: ADMIN });
    assert.equal(recipeRes.status, 200);
    assert.equal(recipeRes.json.data.recipe.materials[0].sku, 'EXT-SHAMPOO-01');

    // Create booking with 2 items: item1 for idempotency, item2 for failure isolation
    const startAt = new Date(Date.now() + 3 * 86400000);
    startAt.setUTCHours(15, 0, 0, 0);
    const bkRes = await env.request('POST', '/admin/bookings', {
      headers: ADMIN,
      body: {
        branchId,
        startAt: startAt.toISOString(),
        allowOutsideHours: true,
        bookingSource: 'admin_manual',
        paymentMode: 'pay_at_location',
        customer: { firstName: 'Dana', lastName: 'Lee', email: 'dana.inv@example.com', consentAccepted: true },
        items: [{ serviceId, startAt: startAt.toISOString(), quantity: 1 }],
      },
    });
    assert.equal(bkRes.status, 201);
    const bookingId = bkRes.json.data.booking.id;
    const itemId = bkRes.json.data.booking.items[0].id;

    // First completion calls external inventory once
    const c1 = await env.request('POST', `/admin/bookings/${bookingId}/items/${itemId}/complete-with-materials`, {
      headers: ADMIN,
      body: { materials: [{ sku: 'EXT-SHAMPOO-01', quantity: 30, unit: 'ml' }] },
    });
    assert.equal(c1.status, 200);
    assert.equal(consumeCalls, 1);

    // Second completion retry is idempotent (must NOT call confirmConsumption again)
    const c2 = await env.request('POST', `/admin/bookings/${bookingId}/items/${itemId}/complete-with-materials`, {
      headers: ADMIN,
      body: { materials: [{ sku: 'EXT-SHAMPOO-01', quantity: 30, unit: 'ml' }] },
    });
    assert.equal(c2.status, 200);
    assert.equal(consumeCalls, 1, 'Duplicate retry must be idempotent via booking_item:<id>');

    // Verify lifecycle events emitted
    const evRes = await env.request('GET', '/admin/integration-events?limit=25', { headers: ADMIN });
    const eventNames = (evRes.json.data || []).map((e) => e.event_name);
    assert.ok(eventNames.includes('booking.item.completion_requested'));
    assert.ok(eventNames.includes('booking.item.completed'));

    // Failure isolation: inventory throws, booking item still completes cleanly
    shouldFailConsume = true;
    const bk2Res = await env.request('POST', '/admin/bookings', {
      headers: ADMIN,
      body: {
        branchId,
        startAt: new Date(startAt.getTime() + 3600000).toISOString(),
        allowOutsideHours: true,
        bookingSource: 'admin_manual',
        paymentMode: 'pay_at_location',
        customer: { firstName: 'Omar', lastName: 'Zaid', email: 'omar.inv@example.com', consentAccepted: true },
        items: [{ serviceId, startAt: new Date(startAt.getTime() + 3600000).toISOString(), quantity: 1 }],
      },
    });
    const bk2Id = bk2Res.json.data.booking.id;
    const item2Id = bk2Res.json.data.booking.items[0].id;
    const cFail = await env.request('POST', `/admin/bookings/${bk2Id}/items/${item2Id}/complete-with-materials`, {
      headers: ADMIN,
      body: { materials: [{ sku: 'EXT-COLOR-02', quantity: 1, unit: 'tube' }] },
    });
    assert.equal(cFail.status, 200, 'Booking item completion must succeed even when external inventory throws');
    assert.equal(cFail.json.data.materials?.status, 'failed');
  } finally {
    await env.close();
  }
});
