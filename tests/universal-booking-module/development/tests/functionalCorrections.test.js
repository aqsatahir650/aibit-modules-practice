import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';
import { seedPresetCatalog } from '../scripts/seedPresetCatalog.js';
import {
  detectCrossBranchShiftConflicts,
  detectShiftConflicts,
  evaluateStaffServiceEligibility,
} from '../server/src/modules/booking/services/eligibilityService.js';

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

  async function reqJson(path, { method = 'GET', body, role = 'admin' } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-test-role': role,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json };
  }

  return {
    repos,
    reqJson,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('1 & 2. Editing staff preserves ID, record count, and external_user_id; unknown ID returns 404', async () => {
  const env = await setupEnv();
  try {
    const branches = await env.repos.branch.listBranches('default', {});
    const br1 = branches[0].id;

    // Seed an existing staff member with external_user_id
    const created = await env.repos.staff.saveStaff('default', {
      display_name: 'Elena Vance',
      title: 'Lead Stylist',
      email: 'elena@salon.test',
      external_user_id: 'ext_elena_42',
      branchIds: [br1],
      is_active: true,
      shifts: [{ branch_id: br1, day_of_week: 1, start_time: '09:00:00', end_time: '17:00:00', is_overnight: false }],
    });
    const beforeList = await env.repos.staff.listStaff('default', { activeOnly: false, presetKey: 'all' });
    const countBefore = beforeList.length;

    // Edit via PUT /admin/staff/:id omitting external_user_id
    const upd = await env.reqJson(`/admin/staff/${created}`, {
      method: 'PUT',
      body: {
        id: created,
        display_name: 'Elena Vance-Updated',
        title: 'Master Stylist',
        branchIds: [br1],
        shifts: [{ branch_id: br1, day_of_week: 1, start_time: '09:00:00', end_time: '17:00:00', is_overnight: false }],
      },
    });
    assert.equal(upd.status, 200);
    assert.equal(Number(upd.body.data.id), Number(created));
    assert.equal(upd.body.data.updated, true);

    const afterList = await env.repos.staff.listStaff('default', { activeOnly: false, presetKey: 'all' });
    assert.equal(afterList.length, countBefore, 'Editing must never duplicate staff records');
    const updated = afterList.find((s) => Number(s.id) === Number(created));
    assert.equal(updated.display_name, 'Elena Vance-Updated');
    assert.equal(updated.external_user_id, 'ext_elena_42', 'external_user_id must be preserved on partial edit');

    // Unknown ID returns 404, never silently creates a duplicate
    const missing = await env.reqJson('/admin/staff/999999', {
      method: 'PUT',
      body: { id: 999999, display_name: 'Ghost Stylist', branchIds: [br1] },
    });
    assert.equal(missing.status, 404);
    const afterMissing = await env.repos.staff.listStaff('default', { activeOnly: false, presetKey: 'all' });
    assert.equal(afterMissing.length, countBefore);
  } finally {
    await env.close();
  }
});

test('3. seedPresetCatalog for salon-spa with 2 branches produces ZERO shift conflicts', async () => {
  const repos = createDevMemoryRepositories();
  await seedDatabase(repos, 'default');
  const branches = await repos.branch.listBranches('default', {});
  if (branches.length < 2) {
    await repos.branch.saveBranch('default', {
      name: 'Westside Branch',
      code: 'WEST',
      timezone: 'America/New_York',
      currency: 'USD',
      is_active: 1,
    });
  }
  await seedPresetCatalog(repos, 'default', 'salon-spa');
  const allBranches = await repos.branch.listBranches('default', {});
  const branchNameMap = new Map(allBranches.map((b) => [Number(b.id), b.name]));
  const staff = await repos.staff.listStaff('default', { activeOnly: false, presetKey: 'salon-spa' });
  assert.ok(staff.length > 0, 'Salon preset should seed staff');
  for (const member of staff) {
    const conflicts = detectCrossBranchShiftConflicts(member.shifts || [], {
      branchNameMap,
      staffName: member.display_name,
      includeSameBranch: true,
      includeDuplicates: true,
    });
    assert.equal(conflicts.length, 0, `Expected 0 shift conflicts for ${member.display_name}, got: ${JSON.stringify(conflicts)}`);
  }
});

test('4 & 5. Shift conflict detector handles cross-branch overlap, same-branch, duplicates, adjacent valid shifts, and overnight wrap', async () => {
  const branchNameMap = new Map([
    [1, 'Downtown Salon'],
    [2, 'Uptown Spa'],
  ]);

  // Genuine cross-branch overlap on Monday
  const cross = detectCrossBranchShiftConflicts(
    [
      { branch_id: 1, day_of_week: 1, start_time: '08:30:00', end_time: '19:00:00', is_overnight: false },
      { branch_id: 2, day_of_week: 1, start_time: '08:30:00', end_time: '19:00:00', is_overnight: false },
    ],
    { branchNameMap, staffName: 'Maya' }
  );
  assert.equal(cross.length, 1);
  assert.equal(cross[0].conflictType, 'overlap');
  assert.match(cross[0].message, /Monday/);
  assert.match(cross[0].message, /Downtown Salon/);
  assert.match(cross[0].message, /Uptown Spa/);

  // Same-branch duplicate & overlap
  const dup = detectShiftConflicts(
    [
      { branch_id: 1, day_of_week: 2, start_time: '09:00:00', end_time: '17:00:00' },
      { branch_id: 1, day_of_week: 2, start_time: '09:00:00', end_time: '17:00:00' },
    ],
    { branchNameMap, includeSameBranch: true, includeDuplicates: true }
  );
  assert.equal(dup.length, 1);
  assert.equal(dup[0].conflictType, 'duplicate');
  assert.match(dup[0].message, /Tuesday/);

  // Adjacent non-overlapping shifts are valid
  const adj = detectShiftConflicts(
    [
      { branch_id: 1, day_of_week: 3, start_time: '09:00:00', end_time: '13:00:00' },
      { branch_id: 2, day_of_week: 3, start_time: '13:00:00', end_time: '17:00:00' },
    ],
    { branchNameMap, includeSameBranch: true, includeDuplicates: true }
  );
  assert.equal(adj.length, 0);

  // Overnight wrap from Monday 22:00-04:00 collides with Tuesday 02:00-08:00
  const overnight = detectShiftConflicts(
    [
      { branch_id: 1, day_of_week: 1, start_time: '22:00:00', end_time: '04:00:00', is_overnight: true },
      { branch_id: 2, day_of_week: 2, start_time: '02:00:00', end_time: '08:00:00', is_overnight: false },
    ],
    { branchNameMap }
  );
  assert.equal(overnight.length, 1);
  assert.match(overnight[0].message, /Tuesday/);
});

test('6. Integrity report detects duplicate cross-branch shifts and repairStaffShifts resolves cleanly', async () => {
  const env = await setupEnv();
  try {
    const branches = await env.repos.branch.listBranches('default', {});
    let br1 = branches[0]?.id;
    let br2 = branches[1]?.id;
    if (!br2) {
      br2 = await env.repos.branch.saveBranch('default', {
        name: 'Second Branch',
        code: 'BR2',
        timezone: 'America/New_York',
        currency: 'USD',
        is_active: 1,
      });
    }

    // Directly inject corrupted duplicate shifts (simulating legacy seed)
    const badId = await env.repos.staff.saveStaff('default', {
      display_name: 'Legacy Conflict Stylist',
      branchIds: [br1, br2],
      is_active: true,
      shifts: [
        { branch_id: br1, day_of_week: 1, start_time: '08:30:00', end_time: '19:00:00', is_overnight: false },
        { branch_id: br2, day_of_week: 1, start_time: '08:30:00', end_time: '19:00:00', is_overnight: false },
      ],
    });

    // Attempting PUT with conflicting shifts returns 409 with readable weekday name
    const blocked = await env.reqJson(`/admin/staff/${badId}`, {
      method: 'PUT',
      body: {
        id: badId,
        display_name: 'Legacy Conflict Stylist',
        branchIds: [br1, br2],
        shifts: [
          { branch_id: br1, day_of_week: 1, start_time: '08:30:00', end_time: '19:00:00', is_overnight: false },
          { branch_id: br2, day_of_week: 1, start_time: '08:30:00', end_time: '19:00:00', is_overnight: false },
        ],
      },
    });
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.error.message, /Monday/);

    // Integrity report identifies the issue
    const report = await env.reqJson('/admin/staff/integrity?presetKey=all');
    assert.equal(report.status, 200);
    assert.equal(report.body.data.hasIssues, true);
    const issue = report.body.data.shiftIssues.find((x) => Number(x.staffId) === Number(badId));
    assert.ok(issue, 'Expected badId to appear in shiftIssues');

    // Explicit authorized repair keeps br1 shifts cleanly
    const repaired = await env.reqJson(`/admin/staff/${badId}/repair-shifts`, {
      method: 'POST',
      body: { keepBranchId: br1 },
    });
    assert.equal(repaired.status, 200);

    const postReport = await env.reqJson('/admin/staff/integrity?presetKey=all');
    const postIssue = postReport.body.data.shiftIssues.find((x) => Number(x.staffId) === Number(badId));
    assert.equal(postIssue, undefined, 'Shift conflict should be resolved after repair');
  } finally {
    await env.close();
  }
});

test('7. Service validation blocks incomplete active services, allows draft, hides draft from catalog & eligibility, and duplicates as draft', async () => {
  const env = await setupEnv();
  try {
    // Missing duration & invalid group capacity rejected for active service
    const badActive = await env.reqJson('/admin/services', {
      method: 'POST',
      body: {
        name: 'Incomplete Group Class',
        status: 'active',
        booking_format: 'group_session',
        max_capacity: 1,
        duration_minutes: 0,
        price_minor: -500,
      },
    });
    assert.equal(badActive.status, 400);
    assert.ok(badActive.body.error.fieldErrors, 'Expected structured fieldErrors');

    // Saving as draft is allowed even when incomplete, and forces online_visible = 0
    const draftRes = await env.reqJson('/admin/services', {
      method: 'POST',
      body: {
        name: 'Work In Progress Facial',
        status: 'draft',
      },
    });
    assert.equal(draftRes.status, 201);
    const draftId = draftRes.body.data.id;

    // Draft hidden from public catalog
    const pubCat = await env.reqJson('/catalog');
    assert.equal(
      (pubCat.body.data.services || []).some((s) => Number(s.id) === Number(draftId)),
      false,
      'Draft service must be hidden from public catalog'
    );

    // Draft rejected by eligibility evaluator
    const elig = evaluateStaffServiceEligibility({
      staff: { id: 1, is_active: true, branchIds: [1], services: [{ service_id: draftId }] },
      service: { id: draftId, status: 'draft', category_id: null },
      branchId: 1,
    });
    assert.equal(elig.eligible, false);

    // Duplicate valid service clones as draft
    const valid = await env.reqJson('/admin/services', {
      method: 'POST',
      body: {
        name: 'Deluxe Blowout',
        status: 'active',
        price_minor: 6500,
        duration_minutes: 45,
        requires_staff: true,
      },
    });
    assert.equal(valid.status, 201);
    const validId = valid.body.data.id;

    const dup = await env.reqJson(`/admin/services/${validId}/duplicate`, { method: 'POST' });
    assert.equal(dup.status, 201);
    assert.notEqual(Number(dup.body.data.id), Number(validId));
    assert.equal(dup.body.data.status, 'draft');

    // Updating unknown service ID returns 404
    const missingSvc = await env.reqJson('/admin/services/999999', {
      method: 'PUT',
      body: { id: 999999, name: 'Ghost Service', status: 'draft' },
    });
    assert.equal(missingSvc.status, 404);
  } finally {
    await env.close();
  }
});

test('8. Package full lifecycle: create, edit, duplicate, status toggle, archive/restore, safe delete blocking when entitlements exist', async () => {
  const env = await setupEnv();
  try {
    const services = await env.repos.catalog.listServices('default', {});
    const svcId = services[0].id;

    // Create package
    const created = await env.reqJson('/admin/packages', {
      method: 'POST',
      body: {
        name: 'Glow Bundle',
        package_type: 'multi_bundle',
        price_minor: 15000,
        validity_days: 60,
        items: [{ service_id: svcId, day_number: 1, visit_label: 'Visit 1', quantity: 2, allocation_bps: 10000 }],
      },
    });
    assert.equal(created.status, 201);
    const pkgId = created.body.data.id;

    // Edit preserves ID
    const edited = await env.reqJson(`/admin/packages/${pkgId}`, {
      method: 'PUT',
      body: {
        id: pkgId,
        name: 'Glow Bundle Pro',
        package_type: 'multi_bundle',
        price_minor: 17500,
        validity_days: 90,
        items: [{ service_id: svcId, day_number: 1, visit_label: 'Visit 1', quantity: 2, allocation_bps: 10000 }],
      },
    });
    assert.equal(edited.status, 200);
    assert.equal(Number(edited.body.data.id), Number(pkgId));

    // Duplicate
    const dup = await env.reqJson(`/admin/packages/${pkgId}/duplicate`, { method: 'POST' });
    assert.equal(dup.status, 201);
    const dupId = dup.body.data.id;
    assert.notEqual(Number(dupId), Number(pkgId));

    // Unused duplicate can be deleted
    const delUnused = await env.reqJson(`/admin/packages/${dupId}`, { method: 'DELETE' });
    assert.equal(delUnused.status, 200);

    // Inject a customer entitlement referencing pkgId
    env.repos._db.customerPackages.push({
      id: 7777,
      tenant_id: 'default',
      package_id: pkgId,
      customer_email: 'vip@test.local',
      total_credits: 2,
      used_credits: 0,
      reserved_credits: 0,
      status: 'active',
    });

    // Impact reflects entitlement
    const impact = await env.reqJson(`/admin/packages/${pkgId}/impact`);
    assert.equal(impact.status, 200);
    assert.equal(impact.body.data.totalPurchases, 1);
    assert.equal(impact.body.data.canHardDelete, false);

    // Hard delete blocked with 409
    const delBlocked = await env.reqJson(`/admin/packages/${pkgId}`, { method: 'DELETE' });
    assert.equal(delBlocked.status, 409);

    // Archive and restore work cleanly
    const arch = await env.reqJson(`/admin/packages/${pkgId}/status`, {
      method: 'POST',
      body: { status: 'archived' },
    });
    assert.equal(arch.status, 200);

    const withoutArchived = await env.reqJson('/admin/packages');
    assert.equal((withoutArchived.body.data || []).some((p) => Number(p.id) === Number(pkgId)), false);

    const withArchived = await env.reqJson('/admin/packages?includeArchived=true');
    assert.equal((withArchived.body.data || []).some((p) => Number(p.id) === Number(pkgId)), true);

    const restored = await env.reqJson(`/admin/packages/${pkgId}/status`, {
      method: 'POST',
      body: { status: 'active' },
    });
    assert.equal(restored.status, 200);

    // Unknown ID returns 404 on PUT
    const missing = await env.reqJson('/admin/packages/999999', {
      method: 'PUT',
      body: {
        id: 999999,
        name: 'Ghost',
        price_minor: 1000,
        items: [{ service_id: svcId, quantity: 1, allocation_bps: 10000 }],
      },
    });
    assert.equal(missing.status, 404);
  } finally {
    await env.close();
  }
});

test('9. RBAC enforces 403 for customer role on new admin endpoints', async () => {
  const env = await setupEnv();
  try {
    assert.equal((await env.reqJson('/admin/staff/integrity', { role: 'customer' })).status, 403);
    assert.equal((await env.reqJson('/admin/staff/1/repair-shifts', { method: 'POST', role: 'customer' })).status, 403);
    assert.equal((await env.reqJson('/admin/services/1/duplicate', { method: 'POST', role: 'customer' })).status, 403);
    assert.equal((await env.reqJson('/admin/packages/1', { method: 'DELETE', role: 'customer' })).status, 403);
  } finally {
    await env.close();
  }
});
