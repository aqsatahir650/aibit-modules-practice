import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_ROLE_OPTIONS,
  DEMO_USERS,
  createDemoAuthAdapter,
} from '../client/src/modules/booking/fixtures/demoAuthFixture.js';
import { createBookingAuthAdapter } from '../client/src/modules/booking/adapters/authAdapter.js';
import { createStandaloneApp } from '../server/src/app.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';
import { DEV_AUTH_ACCOUNTS, buildDevRoleBranchOverrides } from '../server/src/fixtures/devAuthFixture.js';

test('shared demo role selector matches the preview fixture roles', () => {
  assert.deepEqual(
    DEMO_ROLE_OPTIONS.map((opt) => opt.key),
    ['customer', 'staff', 'branch_admin_1', 'branch_admin_2', 'super_admin', 'guest']
  );
  assert.deepEqual(
    DEMO_ROLE_OPTIONS.map((opt) => opt.label),
    ['Customer', 'Staff', 'Branch Admin (Branch 1)', 'Branch Admin (Branch 2)', 'Super Admin', 'Guest']
  );
  for (const opt of DEMO_ROLE_OPTIONS) {
    if (opt.key === 'guest') {
      assert.equal(DEMO_USERS.guest, null);
      assert.equal(DEV_AUTH_ACCOUNTS.guest, undefined);
    } else {
      assert.ok(DEMO_USERS[opt.key], `missing client fixture ${opt.key}`);
      assert.ok(DEV_AUTH_ACCOUNTS[opt.key], `missing server fixture ${opt.key}`);
      assert.deepEqual(DEMO_USERS[opt.key].roles, DEV_AUTH_ACCOUNTS[opt.key].roles);
    }
  }
});

test('demo auth adapter sends the selected development role header', () => {
  const adapter = createDemoAuthAdapter('branch_admin_2', createBookingAuthAdapter);
  assert.equal(adapter.getCurrentUser().email, 'branch2.admin@example.invalid');
  assert.deepEqual(adapter.getHeaders(), { 'x-dev-auth-role': 'branch_admin_2' });
  const guest = createDemoAuthAdapter('guest', createBookingAuthAdapter);
  assert.equal(guest.getCurrentUser(), null);
  assert.deepEqual(guest.getHeaders(), {});
});

test('standalone server maps branch admins onto seeded branches and keeps production auth closed', async () => {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const overrides = buildDevRoleBranchOverrides(
    seeded.branches.map((id) => ({ id }))
  );

  const { app } = createStandaloneApp({
    repositories: repos,
    enableDevAuth: true,
    roleBranchOverrides: overrides,
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1/booking`;

  try {
    const branch1 = await fetch(`${baseUrl}/config`, {
      headers: { 'x-dev-auth-role': 'branch_admin_1' },
    }).then((res) => res.json());
    const branch2 = await fetch(`${baseUrl}/config`, {
      headers: { 'x-dev-auth-role': 'branch_admin_2' },
    }).then((res) => res.json());
    const superAdmin = await fetch(`${baseUrl}/admin/bookings`, {
      headers: { 'x-dev-auth-role': 'super_admin' },
    });
    const customerAdmin = await fetch(`${baseUrl}/admin/bookings`, {
      headers: { 'x-dev-auth-role': 'customer' },
    });

    assert.equal(branch1.data.userAccess.isBranchRestricted, true);
    assert.deepEqual(branch1.data.userAccess.allowedBranchIds, [Number(seeded.branches[0])]);
    assert.deepEqual(branch2.data.userAccess.allowedBranchIds, [Number(seeded.branches[1])]);
    assert.equal(superAdmin.status, 200);
    assert.equal(customerAdmin.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  const closed = createStandaloneApp({
    repositories: repos,
    enableDevAuth: false,
  });
  const closedServer = await new Promise((resolve) => {
    const s = closed.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const res = await fetch(`http://127.0.0.1:${closedServer.address().port}/api/v1/booking/admin/bookings`, {
      headers: { 'x-dev-auth-role': 'super_admin' },
    });
    assert.equal(res.status, 401);
  } finally {
    await new Promise((resolve) => closedServer.close(resolve));
  }
});
