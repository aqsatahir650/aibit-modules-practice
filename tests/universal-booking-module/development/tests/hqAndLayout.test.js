import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { detectCrossBranchShiftConflicts } from '../server/src/modules/booking/services/eligibilityService.js';
import { seedDatabase } from '../scripts/seed.js';
import { resolveModulePath } from './helpers/moduleRoot.js';

test('Seeded specialists have clean single-branch explicit assignments and zero shift conflicts', async () => {
  const repos = createDevMemoryRepositories();
  await seedDatabase(repos, 'default');
  const staff = await repos.staff.listStaff('default', {});
  assert.ok(staff.length >= 2, 'Expected at least 2 seeded staff members');

  for (const member of staff) {
    assert.equal(member.branchIds.length, 1, `${member.display_name} should default to 1 explicit branch`);
    const conflicts = detectCrossBranchShiftConflicts(member.shifts || []);
    assert.equal(conflicts.length, 0, `${member.display_name} must have zero cross-branch shift conflicts`);
  }
});

test('detectCrossBranchShiftConflicts flags direct overlaps and travelBufferMinutes violations', () => {
  const overlapping = [
    { branch_id: 1, day_of_week: 2, start_time: '09:00:00', end_time: '13:00:00' },
    { branch_id: 2, day_of_week: 2, start_time: '12:00:00', end_time: '17:00:00' },
  ];
  const direct = detectCrossBranchShiftConflicts(overlapping, { travelBufferMinutes: 30 });
  assert.equal(direct.length, 1);
  assert.equal(direct[0].conflictType, 'overlap');

  const tightTurnaround = [
    { branch_id: 1, day_of_week: 2, start_time: '09:00:00', end_time: '12:00:00' },
    { branch_id: 2, day_of_week: 2, start_time: '12:15:00', end_time: '16:00:00' },
  ];
  assert.equal(detectCrossBranchShiftConflicts(tightTurnaround, { travelBufferMinutes: 0 }).length, 0);
  const bufferViolations = detectCrossBranchShiftConflicts(tightTurnaround, { travelBufferMinutes: 30 });
  assert.equal(bufferViolations.length, 1);
  assert.equal(bufferViolations[0].conflictType, 'travel_buffer');
  assert.equal(bufferViolations[0].requiredTravelBufferMinutes, 30);

  const safeTurnaround = [
    { branch_id: 1, day_of_week: 2, start_time: '09:00:00', end_time: '12:00:00' },
    { branch_id: 2, day_of_week: 2, start_time: '12:45:00', end_time: '16:00:00' },
  ];
  assert.equal(detectCrossBranchShiftConflicts(safeTurnaround, { travelBufferMinutes: 30 }).length, 0);
});

test('HQ report separates byBranch metrics, excludes cancelled/unpaid from collected cash, and avoids double-counting deposits', async () => {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const mod = createBookingModule({ repositories: repos });
  const [downtownId, westsideId] = seeded.branches;

  // Inject controlled bookings directly into in-memory DB to verify exact accounting math
  const nowIso = new Date().toISOString();
  repos._db.bookings = [];
  repos._db.bookings.push(
    {
      id: 901,
      tenant_id: 'default',
      branch_id: downtownId,
      reference_code: 'HQ-TEST-1',
      status: 'completed',
      payment_status: 'paid',
      currency: 'USD',
      total_minor: 10000,
      paid_minor: 10000,
      deposit_required_minor: 3000,
      refunded_minor: 2000,
      tax_minor: 800,
      discount_minor: 500,
      waived_fee_minor: 0,
      start_at: nowIso,
      end_at: nowIso,
      _items: [],
    },
    {
      id: 902,
      tenant_id: 'default',
      branch_id: downtownId,
      reference_code: 'HQ-TEST-2',
      status: 'cancelled',
      payment_status: 'unpaid',
      currency: 'USD',
      total_minor: 9000,
      paid_minor: 0,
      refunded_minor: 0,
      tax_minor: 700,
      discount_minor: 0,
      waived_fee_minor: 0,
      start_at: nowIso,
      end_at: nowIso,
      _items: [],
    },
    {
      id: 903,
      tenant_id: 'default',
      branch_id: westsideId,
      reference_code: 'HQ-TEST-3',
      status: 'confirmed',
      payment_status: 'partial',
      currency: 'USD',
      total_minor: 20000,
      paid_minor: 5000,
      deposit_required_minor: 5000,
      refunded_minor: 0,
      tax_minor: 1600,
      discount_minor: 1000,
      waived_fee_minor: 0,
      start_at: nowIso,
      end_at: nowIso,
      _items: [],
    }
  );

  const report = await mod.services.reportService.getDashboardReport('default', {});
  assert.equal(report.hasMixedCurrencies, false);
  assert.equal(report.summary.totalBookings, 3);
  assert.equal(report.summary.recognizedRevenueMinor, 30000); // 10000 + 20000 (cancelled excluded)
  assert.equal(report.summary.collectedPaymentMinor, 15000); // 10000 + 5000 (no double-count of deposit)
  assert.equal(report.summary.depositsCollectedMinor, 8000); // 3000 + 5000 tracked as subset
  assert.equal(report.summary.refundedMinor, 2000);
  assert.equal(report.summary.netCollectionsMinor, 13000);
  assert.equal(report.summary.outstandingDueMinor, 15000); // 0 + 0 (cancelled) + 15000

  const dt = report.byBranch.find((b) => Number(b.branchId) === Number(downtownId));
  const ws = report.byBranch.find((b) => Number(b.branchId) === Number(westsideId));
  assert.ok(dt && ws, 'Both branches must appear in byBranch');
  assert.equal(dt.collectedPaymentMinor, 10000);
  assert.equal(dt.netCollectionsMinor, 8000);
  assert.equal(dt.outstandingDueMinor, 0);
  assert.equal(ws.collectedPaymentMinor, 5000);
  assert.equal(ws.outstandingDueMinor, 15000);
  assert.equal(report.topBranchByRevenue?.branchId, downtownId);
  assert.equal(report.topBranchByVolume?.branchId, downtownId);
});

test('HQ report never sums mixed currencies into a single headline total', async () => {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const mod = createBookingModule({ repositories: repos });
  const [downtownId, westsideId] = seeded.branches;
  const nowIso = new Date().toISOString();

  repos._db.bookings = [];
  repos._db.bookings.push(
    {
      id: 911,
      tenant_id: 'default',
      branch_id: downtownId,
      reference_code: 'FX-USD-1',
      status: 'completed',
      payment_status: 'paid',
      currency: 'USD',
      total_minor: 10000,
      paid_minor: 10000,
      refunded_minor: 0,
      start_at: nowIso,
      end_at: nowIso,
      _items: [],
    },
    {
      id: 912,
      tenant_id: 'default',
      branch_id: westsideId,
      reference_code: 'FX-EUR-1',
      status: 'completed',
      payment_status: 'paid',
      currency: 'EUR',
      total_minor: 8000,
      paid_minor: 8000,
      refunded_minor: 0,
      start_at: nowIso,
      end_at: nowIso,
      _items: [],
    }
  );

  const report = await mod.services.reportService.getDashboardReport('default', {});
  assert.equal(report.hasMixedCurrencies, true);
  assert.equal(report.summary.currency, null);
  assert.equal(report.summary.recognizedRevenueMinor, 0);
  assert.equal(report.summary.collectedPaymentMinor, 0);
  assert.equal(report.topBranchByRevenue, null, 'Must not rank mixed currencies without FX conversion');
  assert.equal(report.byCurrency.length, 2);
  const usd = report.byCurrency.find((c) => c.currency === 'USD');
  const eur = report.byCurrency.find((c) => c.currency === 'EUR');
  assert.equal(usd.collectedPaymentMinor, 10000);
  assert.equal(eur.collectedPaymentMinor, 8000);
});

test('New UI primitives strictly use --ub-* tokens without hardcoded hex colors', () => {
  const uiDir = resolveModulePath('client/src/modules/booking/components/ui');
  for (const file of ['PageHeader.jsx', 'Modal.jsx', 'Drawer.jsx', 'BranchBadge.jsx']) {
    const content = fs.readFileSync(path.join(uiDir, file), 'utf8');
    assert.ok(!/#[0-9a-fA-F]{3,6}\b/.test(content), `${file} should not contain hardcoded hex colors`);
  }
});
