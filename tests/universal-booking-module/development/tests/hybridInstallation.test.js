import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { BOOKING_FEATURES } from '../server/src/modules/booking/config/features.js';
import {
  resolveInstallationPlan,
  diffInstallationPlans,
} from '../server/src/modules/booking/utils/featureResolver.js';
import { createBookingRepository } from '../server/src/modules/booking/repositories/bookingRepository.js';
import { createDashboardService } from '../server/src/modules/booking/services/dashboardService.js';
import { createNotificationOutboxService } from '../server/src/modules/booking/services/notificationOutboxService.js';
import { createIntegrationEventService } from '../server/src/modules/booking/services/integrationEventService.js';
import { createReminderWorker } from '../server/src/modules/booking/jobs/reminderWorker.js';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';
import { MODULE_ROOT as ROOT, linkNodeModules } from './helpers/moduleRoot.js';

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'module.manifest.json'), 'utf8'));
const ownership = JSON.parse(fs.readFileSync(path.join(ROOT, 'feature-ownership.json'), 'utf8'));

test('1. Manifest and feature-ownership metadata match BOOKING_FEATURES and reference real files', () => {
  const codeIds = Object.values(BOOKING_FEATURES).sort();
  const manifestIds = manifest.features.map((f) => f.id).sort();
  const ownershipIds = ownership.features.map((f) => f.id).sort();
  assert.deepEqual(manifestIds, codeIds);
  assert.deepEqual(ownershipIds, codeIds);

  const allPaths = new Set([
    ...ownership.sharedCore.backendFiles,
    ...ownership.sharedCore.scripts,
    ...ownership.sharedCore.frontendFiles,
    ...ownership.sharedCore.migrations,
  ]);
  for (const f of ownership.features) {
    assert.ok(['shared-core', 'physical-exclusion', 'runtime-only'].includes(f.installationMode));
    for (const list of [
      f.backendFiles,
      f.customerFrontendFiles,
      f.adminFrontendFiles,
      f.staffPortalFiles,
      f.migrations,
      f.sharedDependencies?.backendFiles || [],
      f.sharedDependencies?.frontendFiles || [],
    ]) {
      for (const p of list) allPaths.add(p);
    }
  }
  for (const rel of allPaths) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing referenced file: ${rel}`);
  }
});

test('2. Resolver validates minimum, full, presets, custom override, prerequisite errors, and non-destructive diffs', () => {
  // Minimum required configuration
  const minPlan = resolveInstallationPlan({
    manifest,
    ownership,
    selectedFeatures: ['appointment-booking', 'service-management'],
  });
  assert.equal(minPlan.valid, true);
  assert.deepEqual(minPlan.enabledFeatures, ['appointment-booking', 'service-management']);
  assert.ok(minPlan.files.physicallyExcludedFiles.includes('server/src/modules/booking/controllers/staffPortalController.js'));
  assert.ok(minPlan.files.physicallyExcludedFiles.includes('server/src/modules/booking/controllers/adminController.js'));
  assert.ok(minPlan.files.physicallyExcludedFiles.includes('server/src/modules/booking/services/recurringService.js'));

  // Full configuration
  const fullPlan = resolveInstallationPlan({ manifest, ownership });
  assert.equal(fullPlan.valid, true);
  assert.equal(fullPlan.enabledFeatures.length, Object.keys(BOOKING_FEATURES).length);
  assert.equal(fullPlan.files.physicallyExcludedFiles.length, 0);

  // Representative presets
  for (const presetKey of ['salon-spa', 'hotel-accommodation', 'gym-fitness', 'car-wash-detailing', 'car-vehicle-rental']) {
    const plan = resolveInstallationPlan({ manifest, ownership, presetKey });
    assert.equal(plan.valid, true, `Preset ${presetKey} should produce valid plan: ${plan.errors.join('; ')}`);
    assert.ok(plan.enabledFeatures.includes('appointment-booking'));
    assert.ok(plan.enabledFeatures.includes('service-management'));
  }

  // Hotel excludes staff-portal physically while retaining shared core
  const hotelPlan = resolveInstallationPlan({ manifest, ownership, presetKey: 'hotel-accommodation' });
  assert.equal(hotelPlan.features['staff-portal'], false);
  assert.equal(hotelPlan.features['group-bookings'], false);
  assert.ok(hotelPlan.files.physicallyExcludedFiles.includes('client/src/modules/booking-staff/components/StaffPortal.jsx'));

  // Custom preset override re-enables a preset-disabled feature
  const customPlan = resolveInstallationPlan({
    manifest,
    ownership,
    presetKey: 'salon-spa',
    featureOverrides: { 'group-bookings': true, 'event-ticketing': true },
  });
  assert.equal(customPlan.valid, true);
  assert.equal(customPlan.features['group-bookings'], true);

  // Missing mandatory prerequisite fails validation
  const badPrereq = resolveInstallationPlan({
    manifest,
    ownership,
    selectedFeatures: ['appointment-booking', 'service-management', 'booking-reports'],
  });
  assert.equal(badPrereq.valid, false);
  assert.ok(badPrereq.errors.some((e) => e.includes('booking-admin')));

  // Cannot disable required feature
  const badReq = resolveInstallationPlan({
    manifest,
    ownership,
    disabledFeatures: ['appointment-booking'],
  });
  assert.equal(badReq.valid, false);

  // Auto-include transitive prerequisites
  const autoPlan = resolveInstallationPlan({
    manifest,
    ownership,
    selectedFeatures: ['booking-reports'],
    autoIncludePrerequisites: true,
  });
  assert.equal(autoPlan.valid, true);
  assert.ok(autoPlan.enabledFeatures.includes('booking-admin'));
  assert.ok(autoPlan.enabledFeatures.includes('appointment-booking'));
  assert.ok(autoPlan.enabledFeatures.includes('service-management'));

  // Non-destructive diff preserves customized files and never drops migrations
  const diff = diffInstallationPlans(fullPlan, minPlan, {
    customizedFiles: ['client/src/modules/booking-admin/components/AdminPanel.jsx'],
  });
  assert.deepEqual(diff.migrationsToDrop, []);
  assert.ok(diff.filesPreservedOnDisable.includes('client/src/modules/booking-admin/components/AdminPanel.jsx'));

  const enableDiff = diffInstallationPlans(minPlan, fullPlan);
  assert.ok(enableDiff.filesToAdd.includes('server/src/modules/booking/controllers/adminController.js'));
  assert.ok(enableDiff.migrationsToApply.length > 0);
});

test('3. Physical file exclusion: minimal backend copy loads, serves core API, and expires stale holds', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ub-minimal-'));
  try {
    // Copy server/src and scripts into temp directory
    fs.cpSync(path.join(ROOT, 'server/src'), path.join(tmpDir, 'server/src'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'scripts'), path.join(tmpDir, 'scripts'), { recursive: true });
    linkNodeModules(tmpDir);

    // Physically delete ALL backend files belonging exclusively to optional physical-exclusion features
    const minPlan = resolveInstallationPlan({
      manifest,
      ownership,
      selectedFeatures: ['appointment-booking', 'service-management'],
    });
    for (const rel of minPlan.files.physicallyExcludedFiles) {
      const target = path.join(tmpDir, rel);
      if (fs.existsSync(target)) fs.rmSync(target, { force: true });
    }

    const modEntry = await import(pathToFileURL(path.join(tmpDir, 'server/src/modules/booking/index.js')).href);
    const devRepoMod = await import(pathToFileURL(path.join(tmpDir, 'server/src/fixtures/devMemoryRepositories.js')).href);
    const seedMod = await import(pathToFileURL(path.join(tmpDir, 'scripts/seed.js')).href);

    const repos = devRepoMod.createDevMemoryRepositories();
    await seedMod.seedDatabase(repos, 'default');
    const mod = modEntry.createBookingModule({
      repositories: repos,
      features: minPlan.features,
      logger: { info() {}, warn() {}, error() {} },
    });

    const app = express();
    app.use(express.json());
    app.use('/api/booking', mod.router);
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${server.address().port}/api/booking`;
      const cfg = await fetch(`${base}/config`);
      assert.equal(cfg.status, 200);
      const cat = await fetch(`${base}/catalog`);
      assert.equal(cat.status, 200);
      const adminRes = await fetch(`${base}/admin/bookings`);
      assert.equal(adminRes.status, 404, 'Excluded adminController routes must not be mounted');
      const staffRes = await fetch(`${base}/staff-portal/schedule`);
      assert.equal(staffRes.status, 404, 'Excluded staffPortalController routes must not be mounted');

      // Core hold expiry still runs even with reminderWorker.js deleted
      await repos.booking.createHold({
        tenant_id: 'default',
        hold_token: 'expired_tok',
        branch_id: 1,
        service_id: 1,
        start_at: new Date(),
        end_at: new Date(Date.now() + 3600000),
        occupied_start_at: new Date(),
        occupied_end_at: new Date(Date.now() + 3600000),
        expires_at: new Date(Date.now() - 1000),
      });
      const workerRes = await mod.worker.runOnce();
      assert.equal(workerRes.expiredHolds, 1);
      assert.equal(workerRes.outbox.skipped, true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4. Physical exclusion of booking-reports alone returns 403 on report/dashboard endpoints while admin bookings stay alive', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ub-no-reports-'));
  try {
    fs.cpSync(path.join(ROOT, 'server/src'), path.join(tmpDir, 'server/src'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'scripts'), path.join(tmpDir, 'scripts'), { recursive: true });
    linkNodeModules(tmpDir);
    for (const rel of [
      'server/src/modules/booking/services/reportService.js',
      'server/src/modules/booking/services/dashboardService.js',
      'server/src/modules/booking/utils/csv.js',
    ]) {
      fs.rmSync(path.join(tmpDir, rel), { force: true });
    }

    const modEntry = await import(pathToFileURL(path.join(tmpDir, 'server/src/modules/booking/index.js')).href);
    const devRepoMod = await import(pathToFileURL(path.join(tmpDir, 'server/src/fixtures/devMemoryRepositories.js')).href);
    const seedMod = await import(pathToFileURL(path.join(tmpDir, 'scripts/seed.js')).href);
    const repos = devRepoMod.createDevMemoryRepositories();
    await seedMod.seedDatabase(repos, 'default');
    const mod = modEntry.createBookingModule({
      repositories: repos,
      features: { 'booking-admin': true, 'booking-reports': false },
      authAdapter: {
        getAuthenticatedUser: async () => ({ id: 'admin1', tenantId: 'default', roles: ['admin'], branchIds: [] }),
      },
    });
    const app = express();
    app.use(express.json());
    app.use('/api/booking', mod.router);
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${server.address().port}/api/booking`;
      assert.equal((await fetch(`${base}/admin/bookings`)).status, 200);
      assert.equal((await fetch(`${base}/admin/dashboard/overview`)).status, 403);
      assert.equal((await fetch(`${base}/admin/reports`)).status, 403);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('5. MySQL bookingRepository.listActiveHolds isolates tenant/branch and dashboardService never reads repos._db', async () => {
  const captured = [];
  const repo = createBookingRepository({
    prefix: 'ub_',
    query: async (sql, params) => {
      captured.push({ sql, params });
      return [{ id: 1, tenant_id: 't1', branch_id: 2, status: 'active', expires_at: new Date(Date.now() + 60000) }];
    },
  });

  const rows = await repo.listActiveHolds({ tenantId: 't1', branchIds: [2, 3], limit: 50 });
  assert.equal(rows.length, 1);
  assert.match(captured[0].sql, /FROM `?ub_booking_holds`?/);
  assert.match(captured[0].sql, /tenant_id = \?/);
  assert.match(captured[0].sql, /status = 'active'/);
  assert.match(captured[0].sql, /expires_at > \?/);
  assert.match(captured[0].sql, /branch_id IN \(\?,\?\)/);
  assert.equal(captured[0].params[0], 't1');
  assert.deepEqual(captured[0].params.slice(2), [2, 3, 50]);

  // Ensure dashboardService uses repos.booking.listActiveHolds without _db
  let listActiveHoldsCalled = false;
  const fakeRepos = {
    booking: {
      listBookings: async () => ({ items: [] }),
      listActiveHolds: async () => {
        listActiveHoldsCalled = true;
        return [{ id: 9, branch_id: 1, preset_key: 'salon-spa', status: 'active', expires_at: new Date(Date.now() + 60000).toISOString() }];
      },
    },
    branch: { listBranches: async () => [{ id: 1, name: 'HQ', currency: 'USD' }] },
    staff: { listStaff: async () => [] },
    resource: { listResources: async () => [], listBlocks: async () => [] },
    catalog: { listServices: async () => [] },
  };
  const dash = createDashboardService({ repos: fakeRepos });
  const ov = await dash.getOverview('t1', { presetKey: 'salon-spa' });
  assert.equal(listActiveHoldsCalled, true);
  assert.equal(ov.summary.expiringHoldsCount, 1);

  const dashSrc = fs.readFileSync(path.join(ROOT, 'server/src/modules/booking/services/dashboardService.js'), 'utf8');
  assert.equal(dashSrc.includes('_db'), false, 'dashboardService must never read repos._db');
});

test('6. Workers and inventory routes respect tenant feature flags without deleting historical records', async () => {
  let outboxSent = 0;
  let eventDispatched = 0;
  let markedFailed = 0;
  const fakeRepos = {
    booking: { expireStaleHolds: async () => 2 },
    notifications: {
      fetchDueOutbox: async () => [{ id: 1, tenant_id: 'disabled_t', event_key: 'booking.reminder', channel: 'email', recipient: 'a@b.c', payload_json: {} }],
      listTemplates: async () => [],
      markOutboxSent: async () => { outboxSent += 1; },
      markOutboxFailed: async () => { markedFailed += 1; },
    },
    integrationEvents: {
      listPending: async () => [{ id: 2, tenant_id: 'disabled_t', event_name: 'booking.created', entity_type: 'booking', entity_id: '10', payload_json: {} }],
      markDelivered: async () => { eventDispatched += 1; },
      markFailed: async () => { markedFailed += 1; },
    },
  };
  const resolveTenantFeatures = async (t) =>
    t === 'disabled_t'
      ? { 'booking-reminders': false, 'integration-events': false }
      : { 'booking-reminders': true, 'integration-events': true };

  const outboxSvc = createNotificationOutboxService({
    repos: fakeRepos,
    notificationProvider: { send: async () => {} },
    settings: {},
    resolveTenantFeatures,
  });
  const intSvc = createIntegrationEventService({
    repos: fakeRepos,
    subscribers: [{ events: ['*'], handle: async () => {} }],
    resolveTenantFeatures,
  });
  const worker = createReminderWorker({
    repos: fakeRepos,
    notificationOutboxService: outboxSvc,
    integrationEventService: intSvc,
    resolveTenantFeatures,
  });

  const stats = await worker.runOnce();
  assert.equal(stats.expiredHolds, 2);
  assert.equal(stats.outbox.skippedDisabled, 1);
  assert.equal(stats.integrationEvents.skippedDisabled, 1);
  assert.equal(outboxSent, 0);
  assert.equal(eventDispatched, 0);
  assert.equal(markedFailed, 0);

  // Inventory route returns 403 when inventory-integration is disabled
  const repos = createDevMemoryRepositories();
  await seedDatabase(repos, 'default');
  const mod = createBookingModule({
    repositories: repos,
    features: { 'inventory-integration': false },
    authAdapter: {
      getAuthenticatedUser: async () => ({ id: 'admin1', tenantId: 'default', roles: ['admin'], branchIds: [] }),
    },
  });
  const app = express();
  app.use(express.json());
  app.use('/api/booking', mod.router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/booking/admin/inventory/status`);
    assert.equal(res.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
