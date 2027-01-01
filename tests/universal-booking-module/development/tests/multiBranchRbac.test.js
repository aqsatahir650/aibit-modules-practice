import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { createDevAuthMiddleware, DEV_AUTH_ACCOUNTS } from '../server/src/fixtures/devAuthFixture.js';
import { resolveAllowedBranchIds } from '../server/src/modules/booking/middleware/authMiddleware.js';
import { seedDatabase } from '../scripts/seed.js';

async function setupTestApp() {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const [branch1Id, branch2Id] = seeded.branches;

  const nowIso = new Date().toISOString();
  const endIso = new Date(Date.now() + 3600_000).toISOString();

  // Seed deterministic records across both branches
  repos._db.bookings.push(
    {
      id: 9101,
      tenant_id: 'default',
      branch_id: branch1Id,
      reference_code: 'RBAC-B1-01',
      status: 'confirmed',
      payment_status: 'partial',
      currency: 'USD',
      total_minor: 10000,
      paid_minor: 4000,
      deposit_required_minor: 4000,
      refunded_minor: 0,
      waived_fee_minor: 0,
      customer_first_name: 'Alice',
      customer_last_name: 'BranchOne',
      customer_email: 'alice.b1@example.invalid',
      customer_phone: '+15550001001',
      start_at: nowIso,
      end_at: endIso,
      _items: [{ id: 1, service_name_snapshot: 'Cut', staff_id: seeded.staff?.[0] || 1, status: 'scheduled' }],
    },
    {
      id: 9201,
      tenant_id: 'default',
      branch_id: branch2Id,
      reference_code: 'RBAC-B2-01',
      status: 'confirmed',
      payment_status: 'unpaid',
      currency: 'USD',
      total_minor: 15000,
      paid_minor: 0,
      deposit_required_minor: 0,
      refunded_minor: 0,
      waived_fee_minor: 0,
      customer_first_name: 'Bob',
      customer_last_name: 'BranchTwo',
      customer_email: 'bob.b2@example.invalid',
      customer_phone: '+15550002001',
      start_at: nowIso,
      end_at: endIso,
      _items: [{ id: 2, service_name_snapshot: 'Color', staff_id: seeded.staff?.[1] || 2, status: 'scheduled' }],
    }
  );

  // Add branch-scoped ledger, reviews, waitlist, and blocks if tables exist
  if (Array.isArray(repos._db.ledgerEntries)) {
    repos._db.ledgerEntries.push(
      { id: 1, tenant_id: 'default', branch_id: branch1Id, booking_id: 9101, entry_type: 'charge', direction: 'debit', amount_minor: 10000, currency: 'USD', customer_email: 'alice.b1@example.invalid', created_at: nowIso },
      { id: 2, tenant_id: 'default', branch_id: branch2Id, booking_id: 9201, entry_type: 'charge', direction: 'debit', amount_minor: 15000, currency: 'USD', customer_email: 'bob.b2@example.invalid', created_at: nowIso }
    );
  }
  if (Array.isArray(repos._db.reviews)) {
    repos._db.reviews.push(
      { id: 1, tenant_id: 'default', branch_id: branch1Id, booking_id: 9101, rating: 5, comment: 'Great B1', status: 'pending', created_at: nowIso },
      { id: 2, tenant_id: 'default', branch_id: branch2Id, booking_id: 9201, rating: 4, comment: 'Great B2', status: 'pending', created_at: nowIso }
    );
  }

  const bookingModule = createBookingModule({
    repositories: repos,
    features: {
      booking_reports: true,
      booking_reviews: true,
      waiting_list: true,
      package_booking: true,
      booking_discounts: true,
      staff_portal: true,
      booking_admin: true,
      multi_branch: true,
    },
  });

  const app = express();
  app.use(express.json());
  app.use(createDevAuthMiddleware({ enabled: true }));
  // Optional dynamic header for testing custom directory users without mutating fixtures
  app.use((req, _res, next) => {
    const customEmail = req.headers['x-test-email'];
    const customRole = req.headers['x-test-role'];
    if (customEmail && customRole) {
      req.user = {
        id: `test_${customEmail}`,
        tenantId: 'default',
        roles: [String(customRole)],
        email: String(customEmail),
        name: 'Directory Test User',
        ...(req.headers['x-test-branches']
          ? { branchIds: JSON.parse(String(req.headers['x-test-branches'])) }
          : {}),
      };
    }
    next();
  });
  app.use('/api/booking', bookingModule.router);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/booking`;

  async function req(method, path, { role, headers = {}, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(role ? { 'x-dev-auth-role': role } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  }

  return {
    repos,
    branch1Id,
    branch2Id,
    req,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('resolveAllowedBranchIds fails closed for branch-scoped roles and empty arrays', () => {
  assert.equal(resolveAllowedBranchIds({ roles: ['super_admin'] }), null);
  assert.equal(resolveAllowedBranchIds({ roles: ['admin'] }), null);
  assert.deepEqual(resolveAllowedBranchIds({ roles: ['admin'], branchIds: [1] }), [1]);
  assert.deepEqual(resolveAllowedBranchIds({ roles: ['branch_admin'], branchIds: [1] }), [1]);
  assert.deepEqual(resolveAllowedBranchIds({ roles: ['branch_admin'] }), []);
  assert.deepEqual(resolveAllowedBranchIds({ roles: ['branch_manager'], branchIds: [] }), []);
  assert.deepEqual(resolveAllowedBranchIds({ roles: ['staff'], branchIds: [2, 2, 0, -1] }), [2]);
});

test('Super Admin has unrestricted access while Branch Admin 1 & 2 are strictly isolated', async () => {
  const ctx = await setupTestApp();
  const ba1Headers = {
    'x-test-email': 'branch1.admin@example.invalid',
    'x-test-role': 'branch_admin',
    'x-test-branches': JSON.stringify([ctx.branch1Id]),
  };
  const ba2Headers = {
    'x-test-email': 'branch2.admin@example.invalid',
    'x-test-role': 'branch_admin',
    'x-test-branches': JSON.stringify([ctx.branch2Id]),
  };
  const staff1Headers = {
    'x-test-email': 'branch1.staff@example.invalid',
    'x-test-role': 'staff',
    'x-test-branches': JSON.stringify([ctx.branch1Id]),
  };
  try {
    // /config exposes userAccess and scopes branches
    const supCfg = await ctx.req('GET', '/config', { role: 'super_admin' });
    assert.equal(supCfg.status, 200);
    assert.equal(supCfg.json.data.userAccess.isSuperAdmin, true);
    assert.equal(supCfg.json.data.userAccess.isBranchRestricted, false);
    assert.ok(supCfg.json.data.branches.length >= 2);

    const b1Cfg = await ctx.req('GET', '/config', { headers: ba1Headers });
    assert.equal(b1Cfg.status, 200);
    assert.equal(b1Cfg.json.data.userAccess.isSuperAdmin, false);
    assert.equal(b1Cfg.json.data.userAccess.isBranchRestricted, true);
    assert.deepEqual(b1Cfg.json.data.userAccess.allowedBranchIds, [ctx.branch1Id]);
    assert.deepEqual(b1Cfg.json.data.branches.map((b) => Number(b.id)), [ctx.branch1Id]);

    // Super admin sees both bookings
    const supBookings = await ctx.req('GET', '/admin/bookings', { role: 'super_admin' });
    assert.equal(supBookings.status, 200);
    const supRefs = (supBookings.json.data.items || []).map((b) => b.reference_code);
    assert.ok(supRefs.includes('RBAC-B1-01'));
    assert.ok(supRefs.includes('RBAC-B2-01'));

    // Branch Admin 1 sees ONLY branch 1 bookings & customers
    const b1Bookings = await ctx.req('GET', '/admin/bookings', { headers: ba1Headers });
    assert.equal(b1Bookings.status, 200);
    assert.ok(b1Bookings.json.data.items.some((b) => b.reference_code === 'RBAC-B1-01'));
    assert.ok(b1Bookings.json.data.items.every((b) => Number(b.branch_id) === ctx.branch1Id));

    const b1CrossBranch = await ctx.req('GET', `/admin/bookings?branchId=${ctx.branch2Id}`, { headers: ba1Headers });
    assert.equal(b1CrossBranch.status, 403);

    const b1Customers = await ctx.req('GET', '/admin/customers', { headers: ba1Headers });
    assert.equal(b1Customers.status, 200);
    assert.ok(b1Customers.json.data.some((c) => c.email === 'alice.b1@example.invalid'));
    assert.ok(!b1Customers.json.data.some((c) => c.email === 'bob.b2@example.invalid'));
    const alice = b1Customers.json.data.find((c) => c.email === 'alice.b1@example.invalid');
    assert.ok(alice.visitedBranchIds.includes(ctx.branch1Id));

    // Branch Admin 2 sees ONLY branch 2 bookings & dues
    const b2Bookings = await ctx.req('GET', '/admin/bookings', { headers: ba2Headers });
    assert.equal(b2Bookings.status, 200);
    assert.ok(b2Bookings.json.data.items.some((b) => b.reference_code === 'RBAC-B2-01'));
    assert.ok(b2Bookings.json.data.items.every((b) => Number(b.branch_id) === ctx.branch2Id));

    const b2CrossBranch = await ctx.req('GET', `/admin/bookings?branchId=${ctx.branch1Id}`, { headers: ba2Headers });
    assert.equal(b2CrossBranch.status, 403);

    const b1Dues = await ctx.req('GET', '/admin/dues', { headers: ba1Headers });
    assert.equal(b1Dues.status, 200);
    assert.ok(b1Dues.json.data.items.every((d) => Number(d.branchId) === ctx.branch1Id));

    const b1Ledger = await ctx.req('GET', '/admin/ledger', { headers: ba1Headers });
    assert.equal(b1Ledger.status, 200);
    assert.ok(b1Ledger.json.data.every((e) => Number(e.branch_id) === ctx.branch1Id));

    const b1Reviews = await ctx.req('GET', '/admin/reviews', { headers: ba1Headers });
    assert.equal(b1Reviews.status, 200);
    assert.ok(b1Reviews.json.data.every((r) => Number(r.branch_id) === ctx.branch1Id));

    // Branch Admin cannot access global RBAC/settings/catalog mutations or duplicate global package
    const b1Rbac = await ctx.req('GET', '/admin/rbac/users', { headers: ba1Headers });
    assert.equal(b1Rbac.status, 403);

    const b1GlobalSetting = await ctx.req('POST', '/admin/settings', {
      headers: ba1Headers,
      body: { key: 'adminAccessDirectory', value: [] },
    });
    assert.equal(b1GlobalSetting.status, 403);

    const b1CatalogMut = await ctx.req('POST', '/admin/categories', {
      headers: ba1Headers,
      body: { name: 'Unauthorized Category' },
    });
    assert.equal(b1CatalogMut.status, 403);

    // Branch Admin 1 cannot create staff with shifts referencing branch 2
    const b1BadShift = await ctx.req('POST', '/admin/staff', {
      headers: ba1Headers,
      body: {
        display_name: 'Cross Shift Attempt',
        branchIds: [ctx.branch1Id],
        shifts: [{ branch_id: ctx.branch2Id, day_of_week: 1, start_time: '09:00', end_time: '17:00' }],
      },
    });
    assert.equal(b1BadShift.status, 403);

    // Branch Admin 1 cannot access branch 2 booking mutation
    const b1StatusMut = await ctx.req('POST', '/admin/bookings/9201/status', {
      headers: ba1Headers,
      body: { status: 'completed' },
    });
    assert.equal(b1StatusMut.status, 403);

    // Settings response hides adminAccessDirectory from branch-restricted users
    const b1Settings = await ctx.req('GET', '/admin/settings', { headers: ba1Headers });
    assert.equal(b1Settings.status, 200);
    assert.equal(b1Settings.json.data.settings.adminAccessDirectory, undefined);

    // Staff cannot hit admin-only endpoints
    const staffAdmin = await ctx.req('GET', '/admin/settings', { headers: staff1Headers });
    assert.equal(staffAdmin.status, 403);
    const staffRbac = await ctx.req('GET', '/admin/rbac/users', { headers: staff1Headers });
    assert.equal(staffRbac.status, 403);
  } finally {
    await ctx.close();
  }
});

test('Empty branchIds fails closed and directory CRUD + deactivation work without passwords', async () => {
  const ctx = await setupTestApp();
  try {
    // User with branch_admin role and empty branchIds receives zero records and 403 on branch access
    const emptyHeaders = {
      'x-test-email': 'unassigned.admin@example.invalid',
      'x-test-role': 'branch_admin',
      'x-test-branches': '[]',
    };
    const emptyBookings = await ctx.req('GET', '/admin/bookings', { headers: emptyHeaders });
    assert.equal(emptyBookings.status, 200);
    assert.equal(emptyBookings.json.data.items.length, 0);

    const emptyDues = await ctx.req('GET', '/admin/dues', { headers: emptyHeaders });
    assert.equal(emptyDues.status, 200);
    assert.equal(emptyDues.json.data.items.length, 0);

    const emptyBranchQuery = await ctx.req('GET', `/admin/bookings?branchId=${ctx.branch1Id}`, { headers: emptyHeaders });
    assert.equal(emptyBranchQuery.status, 403);

    // Super Admin creates a directory access assignment (no password field stored)
    const createRes = await ctx.req('POST', '/admin/rbac/users', {
      role: 'super_admin',
      body: {
        name: 'Managed Branch Admin',
        email: 'managed.ba@example.invalid',
        role: 'branch_admin',
        branchIds: [ctx.branch1Id],
        isActive: true,
        password: 'should-never-be-stored',
      },
    });
    assert.equal(createRes.status, 201);

    const listRes = await ctx.req('GET', '/admin/rbac/users', { role: 'super_admin' });
    assert.equal(listRes.status, 200);
    const savedUser = listRes.json.data.find((u) => u.email === 'managed.ba@example.invalid');
    assert.ok(savedUser);
    assert.equal(savedUser.password, undefined);
    assert.deepEqual(savedUser.branchIds, [ctx.branch1Id]);

    // Authenticated host user with matching email gets enriched with branch_admin scope for branch 1
    const managedHeaders = {
      'x-test-email': 'managed.ba@example.invalid',
      'x-test-role': 'staff',
    };
    const managedBookings = await ctx.req('GET', '/admin/bookings', { headers: managedHeaders });
    assert.equal(managedBookings.status, 200);
    assert.ok(managedBookings.json.data.items.every((b) => Number(b.branch_id) === ctx.branch1Id));

    const managedCross = await ctx.req('GET', `/admin/bookings?branchId=${ctx.branch2Id}`, { headers: managedHeaders });
    assert.equal(managedCross.status, 403);

    // Deactivating directory user immediately blocks access with 403 (cache invalidated)
    const deactRes = await ctx.req('POST', '/admin/rbac/users', {
      role: 'super_admin',
      body: {
        name: 'Managed Branch Admin',
        email: 'managed.ba@example.invalid',
        role: 'branch_admin',
        branchIds: [ctx.branch1Id],
        isActive: false,
      },
    });
    assert.equal(deactRes.status, 200);

    const blockedRes = await ctx.req('GET', '/admin/bookings', { headers: managedHeaders });
    assert.equal(blockedRes.status, 403);

    // Self-delete protection
    const selfDelete = await ctx.req(
      'DELETE',
      `/admin/rbac/users/${encodeURIComponent(DEV_AUTH_ACCOUNTS.super_admin.email)}`,
      { role: 'super_admin' }
    );
    assert.equal(selfDelete.status, 400);

    // Delete managed directory user
    const delRes = await ctx.req(
      'DELETE',
      `/admin/rbac/users/${encodeURIComponent('managed.ba@example.invalid')}`,
      { role: 'super_admin' }
    );
    assert.equal(delRes.status, 200);

    // Duplicate global package blocked for branch_admin
    const pkgSave = await ctx.req('POST', '/admin/packages', {
      role: 'super_admin',
      body: {
        name: 'Global Test Bundle',
        price_minor: 5000,
        items: [{ service_id: 1, quantity: 1, allocation_bps: 10000 }],
      },
    });
    if (pkgSave.status === 201) {
      const dupForbidden = await ctx.req('POST', `/admin/packages/${pkgSave.json.data.id}/duplicate`, {
        role: 'branch_admin_1',
      });
      assert.equal(dupForbidden.status, 403);
    }
  } finally {
    await ctx.close();
  }
});

test('Branch Admin cannot bypass branch scope via direct booking endpoints, reports, exports, presets, themes, RBAC, or cross-tenant headers', async () => {
  const ctx = await setupTestApp();
  const ba1Headers = {
    'x-test-email': 'branch1.admin@example.invalid',
    'x-test-role': 'branch_admin',
    'x-test-branches': JSON.stringify([ctx.branch1Id]),
  };
  try {
    // 1. Direct customer/booking endpoints enforce branch scope on internal roles
    const ownBooking = await ctx.req('GET', '/bookings/9101', { headers: ba1Headers });
    assert.equal(ownBooking.status, 200);
    const otherBooking = await ctx.req('GET', '/bookings/9201', { headers: ba1Headers });
    assert.equal(otherBooking.status, 403);
    const otherInvoice = await ctx.req('GET', '/bookings/9201/invoice', { headers: ba1Headers });
    assert.equal(otherInvoice.status, 403);
    const otherIcs = await ctx.req('GET', '/bookings/9201/ics', { headers: ba1Headers });
    assert.equal(otherIcs.status, 403);
    const otherCancel = await ctx.req('POST', '/bookings/9201/cancel', { headers: ba1Headers, body: { reason: 'Cross branch' } });
    assert.equal(otherCancel.status, 403);

    // 2. Super Admin can read both directly
    const supOther = await ctx.req('GET', '/bookings/9201', { role: 'super_admin' });
    assert.equal(supOther.status, 200);

    // 3. Reports, dashboard, CSV, and ICS exports reject unauthorized branchId
    assert.equal((await ctx.req('GET', `/admin/reports?branchId=${ctx.branch2Id}`, { headers: ba1Headers })).status, 403);
    assert.equal((await ctx.req('GET', `/admin/reports/export?branchId=${ctx.branch2Id}`, { headers: ba1Headers })).status, 403);
    assert.equal((await ctx.req('GET', `/admin/dashboard/overview?branchId=${ctx.branch2Id}`, { headers: ba1Headers })).status, 403);
    assert.equal((await ctx.req('GET', `/admin/dashboard/drilldown?type=bookings&branchId=${ctx.branch2Id}`, { headers: ba1Headers })).status, 403);
    assert.equal((await ctx.req('GET', `/admin/calendar/export.ics?branchId=${ctx.branch2Id}`, { headers: ba1Headers })).status, 403);

    // 4. HQ-only mutations rejected for Branch Admin
    assert.equal((await ctx.req('POST', '/admin/branches', { headers: ba1Headers, body: { name: 'Rogue Branch', code: 'ROGUE' } })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/presets/apply', { headers: ba1Headers, body: { presetKey: 'hotel-accommodation' } })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/presets', { headers: ba1Headers, body: { presetKey: 'rogue', name: 'Rogue' } })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/rbac', { headers: ba1Headers, body: { roleKey: 'custom_ba', permissions: ['*'] } })).status, 403);
    assert.equal((await ctx.req('DELETE', '/admin/rbac/custom_ba', { headers: ba1Headers })).status, 403);
    assert.equal((await ctx.req('GET', '/admin/integration-events', { headers: ba1Headers })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/themes', { headers: ba1Headers, body: { scope: 'global', name: 'Hijack', tokens: {} } })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/themes', { headers: ba1Headers, body: { scope: 'global', branchId: ctx.branch2Id, name: 'Cross Branch Theme', tokens: {} } })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/settings', { headers: ba1Headers, body: { key: 'businessProfile', value: { businessName: 'Hijacked' } } })).status, 403);

    // 5. Cross-branch booking mutations rejected
    assert.equal((await ctx.req('POST', '/admin/bookings/9201/approve', { headers: ba1Headers, body: {} })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/bookings/9201/reject', { headers: ba1Headers, body: {} })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/bookings/9201/payments', { headers: ba1Headers, body: { amountMinor: 1000, paymentMethod: 'cash' } })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/bookings/9201/refund', { headers: ba1Headers, body: { amountMinor: 1000 } })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/bookings/9201/reassign', { headers: ba1Headers, body: {} })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/waitlist/notify', { headers: ba1Headers, body: { branchId: ctx.branch2Id } })).status, 403);
    assert.equal((await ctx.req('POST', '/admin/waitlist/notify', { headers: ba1Headers, body: {} })).status, 400);

    // 6. Branch Admin can still access own branch dashboard overview and bookings
    const ownOv = await ctx.req('GET', `/admin/dashboard/overview?branchId=${ctx.branch1Id}`, { headers: ba1Headers });
    assert.equal(ownOv.status, 200);
    const ownRep = await ctx.req('GET', `/admin/reports?branchId=${ctx.branch1Id}`, { headers: ba1Headers });
    assert.equal(ownRep.status, 200);

    // 7. Customer & Guest flows remain preserved
    const custConfig = await ctx.req('GET', '/config', { role: 'customer' });
    assert.equal(custConfig.status, 200);
    assert.equal(custConfig.json.data.userAccess.isSuperAdmin, false);
    const guestConfig = await ctx.req('GET', '/config');
    assert.equal(guestConfig.status, 200);
    assert.equal(guestConfig.json.data.userAccess, null);
  } finally {
    await ctx.close();
  }
});

test('Dev role branch overrides and universal preset-aware role labels work across industries', async () => {
  const { buildDevRoleBranchOverrides } = await import('../server/src/fixtures/devAuthFixture.js');
  const { resolveAdminRoleLabel } = await import('../server/src/modules/booking/config/adminNavigation.js');

  // Sequence-shifted branches (like devMemoryRepositories IDs 2 & 3)
  const overrides = buildDevRoleBranchOverrides([{ id: 3, name: 'Westside' }, { id: 2, name: 'Midtown' }]);
  assert.deepEqual(overrides.branch_admin_1, [2]);
  assert.deepEqual(overrides.branch_admin_2, [3]);
  assert.deepEqual(overrides.staff_branch_1, [2]);
  assert.deepEqual(overrides.staff, [2, 3]);

  // Preset-aware role labels use one reusable auth model
  assert.equal(resolveAdminRoleLabel({ presetKey: 'salon-spa', isSuperAdmin: true, userRoles: ['super_admin'] }), 'Super Admin · HQ');
  assert.equal(resolveAdminRoleLabel({ presetKey: 'salon-spa', terminology: { branchSingular: 'Branch' }, isSuperAdmin: false, userRoles: ['branch_admin'] }), 'Salon Branch Admin');
  assert.equal(resolveAdminRoleLabel({ presetKey: 'hotel-accommodation', terminology: { branchSingular: 'Property' }, isSuperAdmin: false, userRoles: ['branch_admin'] }), 'Hotel Property Admin');
  assert.equal(resolveAdminRoleLabel({ presetKey: 'car-wash-detailing', terminology: { branchSingular: 'Station' }, isSuperAdmin: false, userRoles: ['branch_admin'] }), 'Car Wash Station Admin');
  assert.equal(resolveAdminRoleLabel({ presetKey: 'car-vehicle-rental', terminology: { branchSingular: 'Depot' }, isSuperAdmin: false, userRoles: ['branch_admin'] }), 'Vehicle Rental Depot Admin');
  assert.equal(resolveAdminRoleLabel({ presetKey: 'restaurant-reservations', terminology: { branchSingular: 'Location' }, isSuperAdmin: false, userRoles: ['branch_admin'] }), 'Restaurant Location Admin');
  assert.equal(resolveAdminRoleLabel({ presetKey: 'hospital-clinic', terminology: { branchSingular: 'Branch' }, isSuperAdmin: false, userRoles: ['branch_admin'] }), 'Clinic Branch Admin');
});

