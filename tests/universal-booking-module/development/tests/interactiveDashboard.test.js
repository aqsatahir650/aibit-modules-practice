import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';
import { resolveModulePath } from './helpers/moduleRoot.js';

async function setupDashboardEnv({ presetKey = 'salon-spa', features = {} } = {}) {
  const repos = createDevMemoryRepositories();
  await seedDatabase(repos, 'default');
  await repos.core.upsertSetting('default', 'industryPreset', presetKey);
  const mod = createBookingModule({
    repositories: repos,
    presetKey,
    features,
    authAdapter: {
      getAuthenticatedUser: async (req) => {
        const role = req.headers['x-test-role'] || 'admin';
        const branches = req.headers['x-test-branches']
          ? String(req.headers['x-test-branches']).split(',').map(Number).filter(Boolean)
          : [];
        return {
          id: `user_${role}`,
          tenantId: 'default',
          roles: [role],
          branchIds: branches,
        };
      },
    },
    logger: { info() {}, warn() {}, error() {} },
  });

  const branches = await repos.branch.listBranches('default', { includeInactive: false });
  const staff = await repos.staff.listStaff('default', {});
  const services = await repos.catalog.listServices('default', {});
  const resources = await repos.resource.listResources('default', {});
  const todayIso = new Date().toISOString();
  const tomorrowIso = new Date(Date.now() + 86400000).toISOString();
  const br1 = branches[0].id;
  const br2 = branches[1]?.id || br1;
  const svc1 = services[0];
  const svc2 = services[1] || svc1;
  const st1 = staff[0];
  const res1 = resources[0];

  repos._db.bookings = [
    {
      id: 1001,
      tenant_id: 'default',
      branch_id: br1,
      preset_key: presetKey,
      reference_code: 'DASH-001',
      booking_source: 'customer_web',
      status: 'confirmed',
      payment_status: 'paid',
      currency: 'USD',
      total_minor: 15000,
      paid_minor: 15000,
      deposit_required_minor: 5000,
      refunded_minor: 0,
      waived_fee_minor: 0,
      tax_minor: 1000,
      discount_minor: 0,
      customer_first_name: 'Alice',
      customer_last_name: 'Stone',
      customer_email: 'alice@test.local',
      start_at: todayIso,
      end_at: todayIso,
      _items: [
        {
          id: 2001,
          service_id: svc1.id,
          service_name_snapshot: svc1.name,
          staff_id: st1?.id || null,
          staff_name_snapshot: st1?.display_name || null,
          resource_id: res1?.id || null,
          duration_minutes: 60,
          line_total_minor: 15000,
          status: 'confirmed',
          resources: res1 ? [{ resource_id: res1.id }] : [],
        },
      ],
    },
    {
      id: 1002,
      tenant_id: 'default',
      branch_id: br1,
      preset_key: presetKey,
      reference_code: 'DASH-002',
      booking_source: 'walk_in',
      status: 'pending_approval',
      payment_status: 'unpaid',
      currency: 'USD',
      total_minor: 10000,
      paid_minor: 0,
      deposit_required_minor: 0,
      refunded_minor: 0,
      waived_fee_minor: 0,
      customer_first_name: 'Bob',
      customer_last_name: 'Reed',
      customer_email: 'bob@test.local',
      start_at: tomorrowIso,
      end_at: tomorrowIso,
      _items: [
        {
          id: 2002,
          service_id: svc2.id,
          service_name_snapshot: svc2.name,
          staff_id: null,
          duration_minutes: 45,
          line_total_minor: 10000,
          status: 'pending',
          resources: [],
        },
      ],
    },
    {
      id: 1003,
      tenant_id: 'default',
      branch_id: br2,
      preset_key: presetKey,
      reference_code: 'DASH-003',
      booking_source: 'admin_manual',
      status: 'completed',
      payment_status: 'partial',
      currency: 'USD',
      total_minor: 20000,
      paid_minor: 8000,
      deposit_required_minor: 5000,
      refunded_minor: 2000,
      waived_fee_minor: 0,
      customer_first_name: 'Clara',
      customer_last_name: 'Yu',
      customer_email: 'clara@test.local',
      start_at: todayIso,
      end_at: todayIso,
      _items: [
        {
          id: 2003,
          service_id: svc1.id,
          service_name_snapshot: svc1.name,
          staff_id: st1?.id || null,
          duration_minutes: 90,
          line_total_minor: 20000,
          status: 'completed',
          resources: [],
        },
      ],
    },
    {
      id: 1004,
      tenant_id: 'default',
      branch_id: br2,
      preset_key: presetKey,
      reference_code: 'DASH-004',
      booking_source: 'customer_web',
      status: 'cancelled',
      payment_status: 'unpaid',
      currency: 'USD',
      total_minor: 9000,
      paid_minor: 0,
      refunded_minor: 0,
      waived_fee_minor: 0,
      customer_first_name: 'Dan',
      customer_last_name: 'Cole',
      customer_email: 'dan@test.local',
      start_at: todayIso,
      end_at: todayIso,
      _items: [],
    },
  ];

  return { repos, mod, branches, staff, services, resources, br1, br2, svc1, st1 };
}

test('Dashboard overview metrics strictly match drill-down record totals and financial math', async () => {
  const { mod, br1, svc1, st1 } = await setupDashboardEnv();
  const ov = await mod.services.dashboardService.getOverview('default', { presetKey: 'salon-spa' });

  assert.equal(ov.summary.totalBookings, 4);
  assert.equal(ov.summary.confirmedBookings, 1);
  assert.equal(ov.summary.pendingApprovals, 1);
  assert.equal(ov.summary.completedBookings, 1);
  assert.equal(ov.summary.cancelledBookings, 1);
  assert.equal(ov.summary.recognizedRevenueMinor, 35000); // 15000 + 20000
  assert.equal(ov.summary.collectedPaymentMinor, 23000); // 15000 + 8000
  assert.equal(ov.summary.refundedMinor, 2000);
  assert.equal(ov.summary.netCollectionsMinor, 21000); // 23000 - 2000
  assert.equal(ov.summary.depositsCollectedMinor, 10000); // min(15000,5000)+min(8000,5000)
  assert.equal(ov.summary.outstandingDueMinor, 22000); // pending 10000 + partial 12000

  // Verify drill-down totals match overview counts identically
  const ddAll = await mod.services.dashboardService.getDrilldown('default', { type: 'bookings', page: 1, limit: 2, presetKey: 'salon-spa' });
  assert.equal(ddAll.total, 4);
  assert.equal(ddAll.items.length, 2);
  assert.equal(ddAll.hasMore, true);

  const ddPage2 = await mod.services.dashboardService.getDrilldown('default', { type: 'bookings', page: 2, limit: 2 });
  assert.equal(ddPage2.items.length, 2);
  assert.equal(ddPage2.hasMore, false);

  const ddPending = await mod.services.dashboardService.getDrilldown('default', { type: 'pending_approvals' });
  assert.equal(ddPending.total, ov.summary.pendingApprovals);
  assert.equal(ddPending.items[0].reference_code, 'DASH-002');
  assert.equal(ddPending.viewAllTarget.tab, 'bookings');
  assert.equal(ddPending.viewAllTarget.filters.status, 'pending_approval');

  const ddDues = await mod.services.dashboardService.getDrilldown('default', { type: 'dues' });
  assert.equal(ddDues.total, ov.summary.unpaidCount);
  assert.equal(ddDues.summary.totalAmountMinor, ov.summary.outstandingDueMinor);

  const ddRefunds = await mod.services.dashboardService.getDrilldown('default', { type: 'refunds' });
  assert.equal(ddRefunds.summary.totalAmountMinor, 2000);

  const ddBranch1 = await mod.services.dashboardService.getDrilldown('default', {
    type: 'branch_transactions',
    filters: { branchId: br1 },
  });
  assert.equal(ddBranch1.summary.totalAmountMinor, 15000);

  const ddSvc = await mod.services.dashboardService.getDrilldown('default', {
    type: 'bookings',
    filters: { serviceId: svc1.id },
  });
  assert.equal(ddSvc.total, 2);

  if (st1) {
    const ddStaff = await mod.services.dashboardService.getDrilldown('default', {
      type: 'bookings',
      filters: { staffId: st1.id },
    });
    assert.equal(ddStaff.total, 2);
  }
});

test('Industry-adaptive dashboard widgets differ cleanly across presets and respect disabled features', async () => {
  const { mod } = await setupDashboardEnv();
  const salon = await mod.services.dashboardService.getOverview('default', { presetKey: 'salon-spa' });
  const hotel = await mod.services.dashboardService.getOverview('default', { presetKey: 'hotel-accommodation' });
  const gym = await mod.services.dashboardService.getOverview('default', { presetKey: 'gym-fitness' });
  const carWash = await mod.services.dashboardService.getOverview('default', { presetKey: 'car-wash-detailing' });
  const rental = await mod.services.dashboardService.getOverview('default', { presetKey: 'car-vehicle-rental' });
  const hospital = await mod.services.dashboardService.getOverview('default', { presetKey: 'hospital-clinic' });

  assert.equal(salon.industryWidgets.primaryKpis[0].label, 'Total Appointments');
  assert.equal(hotel.industryWidgets.primaryKpis[0].label, 'Occupancy Rate');
  assert.equal(gym.industryWidgets.primaryKpis[0].label, 'Class Fill Rate');
  assert.equal(carWash.industryWidgets.primaryKpis[0].label, "Today's Vehicles");
  assert.equal(rental.industryWidgets.primaryKpis[0].label, 'Active Rentals');
  assert.equal(hospital.industryWidgets.primaryKpis[0].label, "Today's Appointments");

  // Disabled features must omit related widgets and block drill-down with 403
  const noWaitlist = await mod.services.dashboardService.getOverview('default', {
    presetKey: 'gym-fitness',
    features: { 'waiting-list': false, 'approval-bookings': false },
  });
  assert.equal(noWaitlist.actionCenter.waitlistRequests.enabled, false);
  assert.equal(noWaitlist.actionCenter.pendingApprovals.enabled, false);
  assert.ok(!noWaitlist.industryWidgets.primaryKpis.some((k) => k.drilldown === 'waitlist'));

  await assert.rejects(
    () => mod.services.dashboardService.getDrilldown('default', {
      type: 'waitlist',
      features: { 'waiting-list': false },
    }),
    (err) => err.statusCode === 403
  );
});

test('Mixed currencies are separated honestly in dashboard overview and drill-down summaries', async () => {
  const { mod, repos, br1, br2 } = await setupDashboardEnv();
  repos._db.bookings = [
    { ...repos._db.bookings[0], branch_id: br1, currency: 'USD', total_minor: 10000, paid_minor: 10000 },
    { ...repos._db.bookings[2], branch_id: br2, currency: 'EUR', total_minor: 20000, paid_minor: 20000 },
  ];
  const ov = await mod.services.dashboardService.getOverview('default', { presetKey: 'salon-spa' });
  assert.equal(ov.hasMixedCurrencies, true);
  assert.equal(ov.summary.collectedPaymentMinor, 0);
  assert.equal(ov.byCurrency.length, 2);

  const dd = await mod.services.dashboardService.getDrilldown('default', { type: 'bookings' });
  assert.equal(dd.summary.hasMixedCurrencies, true);
  assert.equal(dd.summary.totalAmountMinor, 0);
});

test('HTTP branch-manager authorization blocks unauthorized branch drill-down and isolates aggregates', async () => {
  const { mod, br1, br2 } = await setupDashboardEnv();
  const app = express();
  app.use(express.json());
  app.use('/api/v1/booking', mod.router);
  const server = app.listen(0);
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/api/v1/booking`;

  try {
    // Restricted branch_manager assigned only to br1
    const ovRes = await fetch(`${base}/admin/dashboard/overview`, {
      headers: { 'x-test-role': 'branch_manager', 'x-test-branches': String(br1) },
    });
    assert.equal(ovRes.status, 200);
    const ovJson = await ovRes.json();
    assert.equal(ovJson.data.summary.totalBookings, 2); // Only br1 bookings (DASH-001, DASH-002)

    // Attempting to query unauthorized br2 returns 403
    const forbiddenRes = await fetch(`${base}/admin/dashboard/drilldown?type=bookings&branchId=${br2}`, {
      headers: { 'x-test-role': 'branch_manager', 'x-test-branches': String(br1) },
    });
    assert.equal(forbiddenRes.status, 403);
  } finally {
    server.close();
  }
});

test('New interactive dashboard JSX components strictly use --ub-* tokens without hardcoded hex colors', () => {
  const dir = resolveModulePath('client/src/modules/booking-admin/components');
  const files = ['AdminDashboard.jsx', 'DashboardFilterBar.jsx', 'DashboardActionCenter.jsx', 'DashboardDrilldownDrawer.jsx'];
  for (const file of files) {
    const content = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(content, /#[0-9a-fA-F]{3,6}\b/, `${file} must not contain hardcoded hex colors`);
  }
});
