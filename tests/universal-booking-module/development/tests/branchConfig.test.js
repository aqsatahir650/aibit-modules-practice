import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { createDevAuthMiddleware, buildDevRoleBranchOverrides } from '../server/src/fixtures/devAuthFixture.js';
import { seedDatabase } from '../scripts/seed.js';
import {
  getEffectiveSettingsMap,
  isBranchOverrideAllowed,
  normalizeBranchConfigPolicy,
  resolveEffectiveTheme,
} from '../server/src/modules/booking/services/branchConfigService.js';

async function setupTestApp() {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const [branch1Id, branch2Id] = seeded.branches;
  const serviceId = seeded.services[0];
  const branches = await repos.branch.listBranches('default', { activeOnly: false });

  const bookingModule = createBookingModule({
    repositories: repos,
    features: {
      booking_reports: true,
      booking_admin: true,
      multi_branch: true,
      staff_scheduling: true,
      service_management: true,
    },
  });

  const app = express();
  app.use(express.json());
  app.use(createDevAuthMiddleware({ enabled: true, roleBranchOverrides: buildDevRoleBranchOverrides(branches) }));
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
    serviceId,
    req,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('branch config policy defaults allow overrides and honor locks', () => {
  const policy = normalizeBranchConfigPolicy({});
  assert.equal(policy.allowBranchProfileOverrides, true);
  assert.equal(isBranchOverrideAllowed(policy, 'businessProfile'), true);
  const locked = normalizeBranchConfigPolicy({ lockedKeys: ['taxRules'] });
  assert.equal(isBranchOverrideAllowed(locked, 'taxRules'), false);
  assert.equal(isBranchOverrideAllowed({ allowBranchTaxOverrides: false }, 'taxRules'), false);
});

test('effective theme prefers branch surface then branch global then HQ', () => {
  const themes = [
    { scope: 'global', branch_id: null, tokens_json: { brandName: 'HQ Global' } },
    { scope: 'customer_booking', branch_id: null, tokens_json: { brandName: 'HQ Booking' } },
    { scope: 'global', branch_id: 2, tokens_json: { brandName: 'Branch Global' } },
    { scope: 'customer_booking', branch_id: 2, tokens_json: { brandName: 'Branch Booking' } },
  ];
  assert.equal(resolveEffectiveTheme(themes, { branchId: 2, surface: 'customer_booking' }).brandName, 'Branch Booking');
  assert.equal(resolveEffectiveTheme(themes.filter((t) => t.scope !== 'customer_booking' || t.branch_id == null), { branchId: 2 }).brandName, 'Branch Global');
  assert.equal(resolveEffectiveTheme(themes.filter((t) => t.branch_id == null), { branchId: 2 }).brandName, 'HQ Booking');
});

test('branch admin can override profile, tax, dues and theme for assigned branch only', async () => {
  const ctx = await setupTestApp();
  try {
    await ctx.req('POST', '/admin/settings', {
      role: 'super_admin',
      body: { key: 'businessProfile', isPublic: true, value: { businessName: 'HQ Clinic' } },
    });
    await ctx.req('POST', '/admin/settings', {
      role: 'super_admin',
      body: { key: 'taxRules', isPublic: true, value: [{ id: 'hq-tax', name: 'HQ Tax', rateBps: 500, mode: 'exclusive', enabled: true }] },
    });

    const hqDenied = await ctx.req('POST', '/admin/settings', {
      role: 'branch_admin_1',
      body: { key: 'businessProfile', value: { businessName: 'Hijacked HQ' } },
    });
    assert.equal(hqDenied.status, 403);

    const cross = await ctx.req('POST', '/admin/settings', {
      role: 'branch_admin_1',
      body: { key: 'businessProfile', branchId: ctx.branch2Id, value: { businessName: 'Other Branch' } },
    });
    assert.equal(cross.status, 403);

    const own = await ctx.req('POST', '/admin/settings', {
      role: 'branch_admin_1',
      body: { key: 'businessProfile', branchId: ctx.branch1Id, isPublic: true, value: { businessName: 'Branch One Studio' } },
    });
    assert.equal(own.status, 200);

    const tax = await ctx.req('POST', '/admin/settings', {
      role: 'branch_admin_1',
      body: {
        key: 'taxRules',
        branchId: ctx.branch1Id,
        value: [{ id: 'b1-tax', name: 'Local Tax', rateBps: 1250, mode: 'exclusive', enabled: true }],
      },
    });
    assert.equal(tax.status, 200);

    const theme = await ctx.req('POST', '/admin/themes', {
      role: 'branch_admin_1',
      body: {
        scope: 'customer_booking',
        branchId: ctx.branch1Id,
        name: 'Branch One Theme',
        tokens: { brandName: 'Branch One', mode: 'light', colors: { primary: '#112233', accent: '#0d9488', background: '#ffffff', surface: '#ffffff', text: '#111827', mutedText: '#6b7280', border: '#e5e7eb', secondary: '#334155', success: '#059669', warning: '#d97706', error: '#dc2626' } },
      },
    });
    assert.ok([200, 201].includes(theme.status), `theme save status ${theme.status}: ${theme.json?.error?.message || theme.json?.message || ''}`);

    const hqCfg = await ctx.req('GET', '/config');
    assert.equal(hqCfg.json.data.settings.businessName || hqCfg.json.data.settings.businessProfile?.businessName, 'HQ Clinic');

    const b1Cfg = await ctx.req('GET', `/config?branchId=${ctx.branch1Id}`);
    assert.equal(b1Cfg.json.data.settings.businessProfile.businessName, 'Branch One Studio');
    assert.equal(b1Cfg.json.data.settings.businessName, 'Branch One Studio');
    assert.equal(b1Cfg.json.data.brandingTheme.brandName, 'Branch One');

    const b2Cfg = await ctx.req('GET', `/config?branchId=${ctx.branch2Id}`);
    assert.equal(b2Cfg.json.data.settings.businessProfile?.businessName, 'HQ Clinic');

    const quote1 = await ctx.req('POST', '/pricing/quote', {
      body: {
        branchId: ctx.branch1Id,
        items: [{ serviceId: ctx.serviceId }],
      },
    });
    const quote2 = await ctx.req('POST', '/pricing/quote', {
      body: {
        branchId: ctx.branch2Id,
        items: [{ serviceId: ctx.serviceId }],
      },
    });
    assert.equal(quote1.status, 200);
    assert.equal(quote2.status, 200);
    assert.ok(Number(quote1.json.data.taxMinor || 0) > Number(quote2.json.data.taxMinor || 0));

    const reset = await ctx.req('POST', '/admin/settings/reset', {
      role: 'branch_admin_1',
      body: { key: 'businessProfile', branchId: ctx.branch1Id },
    });
    assert.equal(reset.status, 200);
    const afterReset = await ctx.req('GET', `/config?branchId=${ctx.branch1Id}`);
    assert.equal(afterReset.json.data.settings.businessProfile.businessName, 'HQ Clinic');
  } finally {
    await ctx.close();
  }
});

test('HQ can lock branch overrides and reset restores defaults without rewriting HQ', async () => {
  const ctx = await setupTestApp();
  try {
    await ctx.req('POST', '/admin/settings', {
      role: 'super_admin',
      body: { key: 'duesPolicy', value: { restrictEnabled: false, maxUnpaidBookings: null, maxUnpaidMinor: null, requireReasonForWaiver: true } },
    });
    await ctx.req('POST', '/admin/settings', {
      role: 'branch_admin_1',
      body: { key: 'duesPolicy', branchId: ctx.branch1Id, value: { restrictEnabled: true, maxUnpaidBookings: 1, maxUnpaidMinor: 1000, requireReasonForWaiver: true } },
    });
    await ctx.req('POST', '/admin/settings', {
      role: 'super_admin',
      body: {
        key: 'branchConfigPolicy',
        isPublic: false,
        value: { allowBranchDuesOverrides: false, lockedKeys: ['duesPolicy'] },
      },
    });
    const blocked = await ctx.req('POST', '/admin/settings', {
      role: 'branch_admin_1',
      body: { key: 'duesPolicy', branchId: ctx.branch1Id, value: { restrictEnabled: true, maxUnpaidBookings: 2 } },
    });
    assert.equal(blocked.status, 403);

    const lockedReset = await ctx.req('POST', '/admin/settings/reset', {
      role: 'branch_admin_1',
      body: { key: 'duesPolicy', branchId: ctx.branch1Id },
    });
    assert.equal(lockedReset.status, 403);

    const hqReset = await ctx.req('POST', '/admin/settings/reset', {
      role: 'super_admin',
      body: { key: 'duesPolicy', branchId: ctx.branch1Id },
    });
    assert.equal(hqReset.status, 200);

    const effective = await getEffectiveSettingsMap(ctx.repos, 'default', ctx.branch1Id);
    assert.equal(effective.duesPolicy.value.restrictEnabled, false);

    const policyCreate = await ctx.req('POST', '/admin/policies', {
      role: 'branch_admin_1',
      body: {
        name: 'Branch One Cancel',
        branch_id: ctx.branch1Id,
        cancellation_deadline_hours: 48,
        allow_cancellation: true,
      },
    });
    assert.ok([200, 201].includes(policyCreate.status), `policy save ${policyCreate.status}`);

    const globalPolicy = await ctx.req('POST', '/admin/policies', {
      role: 'branch_admin_1',
      body: { name: 'Global Hijack', cancellation_deadline_hours: 1 },
    });
    assert.equal(globalPolicy.status, 403);
  } finally {
    await ctx.close();
  }
});

test('branch admin navigation includes settings and themes but not presets', async () => {
  const ctx = await setupTestApp();
  try {
    const cfg = await ctx.req('GET', '/config', { role: 'branch_admin_1' });
    const tabs = cfg.json.data.adminExperience.allowedTabIds || [];
    assert.ok(tabs.includes('settings'), 'Branch admin should see settings');
    assert.ok(tabs.includes('themes'), 'Branch admin should see themes');
    assert.ok(!tabs.includes('presets'), 'Branch admin must not switch industry presets');
  } finally {
    await ctx.close();
  }
});
