import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';

import { splitSqlStatements, listAvailableMigrationFiles } from '../scripts/migrate.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { resolveFeaturesForPreset } from '../server/src/modules/booking/config/features.js';
import { BUILTIN_PRESETS } from '../server/src/modules/booking/config/presets.js';
import { createRateLimiter } from '../server/src/modules/booking/middleware/rateLimit.js';
import { createStripePaymentAdapter } from '../server/src/modules/booking/providers/stripePaymentAdapter.js';
import { createSmtpNotificationAdapter } from '../server/src/modules/booking/providers/smtpNotificationAdapter.js';
import { createRealtimeEventBus } from '../server/src/modules/booking/services/realtimeEventBus.js';
import { createIntegrationEventService } from '../server/src/modules/booking/services/integrationEventService.js';
import { createReminderWorker } from '../server/src/modules/booking/jobs/reminderWorker.js';
import { localDateTimeToUtc } from '../server/src/modules/booking/utils/timezone.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

function weekdayAfter(days) {
  const d = new Date(Date.now() + days * 86400000);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1); // shift Sunday to Monday
  return d.toISOString().slice(0, 10);
}

async function createTestServer({ features = {}, authAdapter = {}, integrationSubscribers = [] } = {}) {
  const repos = createDevMemoryRepositories();
  const seeded = await seedDatabase(repos, 'default');
  const mod = createBookingModule({
    repositories: repos,
    features,
    authAdapter,
    integrationSubscribers,
    guestTokenSecret: 'test-enhancement-secret',
  });
  const app = express();
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        if (req.originalUrl && req.originalUrl.includes('/payments/callback')) {
          req.rawBody = buf.toString('utf8');
        }
      },
    })
  );
  app.use('/api/v1/booking', mod.router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1/booking`;
  return {
    repos,
    seeded,
    mod,
    baseUrl,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('E1. splitSqlStatements preserves comment-prefixed DDL across all 21 migrations', async () => {
  const files = await listAvailableMigrationFiles();
  assert.equal(files.length, 21);

  for (const file of files) {
    const raw = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    const stmts = splitSqlStatements(raw);
    assert.ok(stmts.length > 0, `Expected at least 1 SQL statement in ${file}`);
    for (const stmt of stmts) {
      assert.ok(!stmt.startsWith('--'), `Statement in ${file} should not start with line comment`);
      assert.ok(!stmt.startsWith('/*'), `Statement in ${file} should not start with block comment`);
    }
  }

  // Migration 015 had comment-prefixed CREATE/ALTER statements skipped by the old splitter
  const mig015 = await fs.readFile(path.join(MIGRATIONS_DIR, '015_universal_extensions.sql'), 'utf8');
  const stmts015 = splitSqlStatements(mig015);
  const joined = stmts015.join('\n').toUpperCase();
  assert.ok(joined.includes('CREATE TABLE'), 'Migration 015 must yield CREATE TABLE statements');
  assert.ok(joined.includes('BUSINESS_PRESETS'), 'Migration 015 must include business_presets');
  assert.ok(joined.includes('SERVICE_VARIANTS'), 'Migration 015 must include service_variants');
  assert.ok(joined.includes('IN_APP_NOTIFICATIONS'), 'Migration 015 must include in_app_notifications');

  // Migration 019 includes all 11 new policy columns and 4 new tables
  const mig019 = await fs.readFile(path.join(MIGRATIONS_DIR, '019_policy_fields_reviews_favorites_and_events.sql'), 'utf8');
  const stmts019 = splitSqlStatements(mig019);
  const joined019 = stmts019.join('\n').toLowerCase();
  for (const col of [
    'advance_payment_mode',
    'deposit_fixed_minor',
    'deposit_calculation_base',
    'deposit_min_minor',
    'deposit_max_minor',
    'allow_pay_at_location',
    'allow_cash_for_deposit',
    'deposit_refundable',
    'no_show_fee_bps',
    'reschedule_fee_minor',
    'refund_deadline_hours',
  ]) {
    assert.ok(joined019.includes(col), `Migration 019 missing policy column ${col}`);
  }
  for (const tbl of ['customer_favorites', 'booking_reviews', 'payment_webhook_events', 'integration_events']) {
    assert.ok(joined019.includes(tbl), `Migration 019 missing table ${tbl}`);
  }
});

test('E2. Runtime DB role_permissions enforcement blocks stripped permissions and tenant header spoofing', async () => {
  const srv = await createTestServer({
    authAdapter: {
      getAuthenticatedUser: async (req) => {
        const uid = req.headers['x-test-user'];
        if (!uid) return null;
        const roles = String(req.headers['x-test-roles'] || 'receptionist').split(',');
        return {
          id: uid,
          email: `${uid}@example.invalid`,
          tenantId: req.headers['x-user-tenant'] || 'default',
          roles,
          ...(roles.includes('admin') || roles.includes('super_admin') ? {} : { branchIds: [1] }),
        };
      },
    },
  });
  try {
    // Authenticated user sending spoofed x-tenant-id must stay scoped to their own tenant
    const spoofRes = await fetch(`${srv.baseUrl}/admin/bookings`, {
      headers: {
        'x-test-user': 'rec_1',
        'x-test-roles': 'receptionist',
        'x-user-tenant': 'default',
        'x-tenant-id': 'evil_tenant',
      },
    });
    assert.equal(spoofRes.status, 200);
    const spoofJson = await spoofRes.json();
    assert.equal(spoofJson.success, true);

    // Strip booking:front_desk from receptionist in DB RBAC matrix
    const saveRbac = await fetch(`${srv.baseUrl}/admin/rbac`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-test-user': 'admin_1',
        'x-test-roles': 'admin',
        'x-user-tenant': 'default',
      },
      body: JSON.stringify({ roleKey: 'receptionist', permissions: ['booking:read_own'] }),
    });
    assert.equal(saveRbac.status, 200);
    const deniedRes = await fetch(`${srv.baseUrl}/admin/bookings`, {
      headers: {
        'x-test-user': 'rec_1',
        'x-test-roles': 'receptionist',
        'x-user-tenant': 'default',
      },
    });
    assert.equal(deniedRes.status, 403, 'Stripped DB role permission must return HTTP 403');
  } finally {
    await srv.close();
  }
});

test('E3. Rate limiter sets X-RateLimit headers, returns 429, and prunes expired buckets', async () => {
  const limiter = createRateLimiter({ windowMs: 40, max: 2, maxBuckets: 10 });
  const makeRes = () => {
    const headers = {};
    return {
      headers,
      statusCode: 200,
      body: null,
      setHeader(k, v) { headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; },
    };
  };
  const req = { ip: '10.0.0.1', headers: {} };
  let nextCount = 0;

  const r1 = makeRes();
  await limiter(req, r1, () => { nextCount += 1; });
  assert.equal(nextCount, 1);
  assert.equal(r1.headers['X-RateLimit-Limit'], '2');
  assert.equal(r1.headers['X-RateLimit-Remaining'], '1');

  const r2 = makeRes();
  await limiter(req, r2, () => { nextCount += 1; });
  assert.equal(nextCount, 2);

  let err3 = null;
  const r3 = makeRes();
  await limiter(req, r3, (err) => { if (err) err3 = err; else nextCount += 1; });
  assert.equal(err3?.statusCode || err3?.status, 429);
  assert.ok(r3.headers['Retry-After']);

  await new Promise((resolve) => setTimeout(resolve, 60));
  const r4 = makeRes();
  await limiter(req, r4, () => { nextCount += 1; });
  assert.equal(nextCount, 3, 'Expired bucket should reset after window');
});

test('E4. Dynamic pricing rules CRUD, customer favorites, verified reviews & admin moderation', async () => {
  const srv = await createTestServer({
    features: {
      'booking-discounts': true,
      'customer-favorites': true,
      'booking-reviews': true,
      'booking-admin': true,
    },
    authAdapter: {
      getAuthenticatedUser: async (req) => {
        const uid = req.headers['x-test-user'];
        if (!uid) return null;
        return {
          id: uid,
          email: `${uid}@example.invalid`,
          tenantId: 'default',
          roles: String(req.headers['x-test-roles'] || 'customer').split(','),
          branchIds: [],
        };
      },
    },
  });
  try {
    const adminHeaders = { 'Content-Type': 'application/json', 'x-test-user': 'admin_1', 'x-test-roles': 'admin' };
    const custHeaders = { 'Content-Type': 'application/json', 'x-test-user': 'cust_demo_01', 'x-test-roles': 'customer' };
    const otherCustHeaders = { 'Content-Type': 'application/json', 'x-test-user': 'cust_other', 'x-test-roles': 'customer' };

    // Pricing rule CRUD
    const createPr = await fetch(`${srv.baseUrl}/admin/pricing-rules`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ name: 'Test Peak +15%', rule_type: 'peak', adjustment_type: 'percentage', adjustment_value: 15, is_active: true }),
    });
    assert.equal(createPr.status, 201);
    const prCreated = await createPr.json();
    const prId = prCreated.data.id;

    const listPr = await (await fetch(`${srv.baseUrl}/admin/pricing-rules`, { headers: adminHeaders })).json();
    assert.ok(listPr.data.some((r) => Number(r.id) === Number(prId)));

    const delPr = await fetch(`${srv.baseUrl}/admin/pricing-rules/${prId}`, { method: 'DELETE', headers: adminHeaders });
    assert.equal(delPr.status, 200);

    // Favorites CRUD
    const addFav = await fetch(`${srv.baseUrl}/favorites`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({ targetType: 'service', targetId: srv.seeded.services[0] }),
    });
    assert.equal(addFav.status, 201);
    const favList = await (await fetch(`${srv.baseUrl}/favorites/my`, { headers: custHeaders })).json();
    assert.equal(favList.data.length, 1);
    const rmFav = await fetch(`${srv.baseUrl}/favorites/service/${srv.seeded.services[0]}`, { method: 'DELETE', headers: custHeaders });
    assert.equal(rmFav.status, 200);

    // Create a booking and verify review rules
    const day = weekdayAfter(10);
    const bookingRes = await srv.mod.services.bookingService.createBooking(
      'default',
      {
        branchId: srv.seeded.branches[0],
        serviceId: srv.seeded.services[0],
        staffId: srv.seeded.staff[0],
        startAt: localDateTimeToUtc(day, '11:00:00', 'America/New_York').toISOString(),
        customer: { firstName: 'Maya', lastName: 'Rev', consentAccepted: true, email: 'maya@example.invalid' },
      },
      { actorRole: 'customer', customerId: 'cust_demo_01' }
    );
    const bookingId = bookingRes.booking.id;

    // Non-completed booking must be rejected
    const earlyRev = await fetch(`${srv.baseUrl}/reviews`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({ bookingId, rating: 5, comment: 'Too early' }),
    });
    assert.equal(earlyRev.status, 400, 'Review on non-completed booking must fail');

    // Mark completed
    await srv.mod.services.bookingService.transitionStatus('default', bookingId, 'completed', {
      actorUserId: 'admin_1',
      actorRole: 'admin',
    });

    // Non-owner must be rejected
    const otherRev = await fetch(`${srv.baseUrl}/reviews`, {
      method: 'POST',
      headers: otherCustHeaders,
      body: JSON.stringify({ bookingId, rating: 1, comment: 'Not mine' }),
    });
    assert.equal(otherRev.status, 403, 'Review by non-owner must be forbidden');

    // Owner submits verified completed review
    const okRev = await fetch(`${srv.baseUrl}/reviews`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({ bookingId, serviceId: srv.seeded.services[0], rating: 5, comment: 'Great visit!' }),
    });
    assert.equal(okRev.status, 201);
    const revId = (await okRev.json()).data.id;

    // Duplicate review must be rejected
    const dupRev = await fetch(`${srv.baseUrl}/reviews`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({ bookingId, rating: 4, comment: 'Duplicate' }),
    });
    assert.equal(dupRev.status, 409, 'Duplicate review for same booking must fail');

    // Admin approves with reply -> now visible on public GET /reviews
    const modRev = await fetch(`${srv.baseUrl}/admin/reviews/${revId}/moderate`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'approved', adminReply: 'Thank you for visiting!' }),
    });
    assert.equal(modRev.status, 200);
    const pubRevs = await (await fetch(`${srv.baseUrl}/reviews`)).json();
    assert.ok(pubRevs.data.some((r) => Number(r.id) === Number(revId) && r.admin_reply === 'Thank you for visiting!'));
  } finally {
    await srv.close();
  }
});

test('E5. Integration events outbox & SSE realtime hub scoping / Last-Event-ID replay', async () => {
  const received = [];
  const repos = createDevMemoryRepositories();
  const integrationSvc = createIntegrationEventService({
    repos,
    subscribers: [{ events: ['booking.completed'], handle: async (e) => received.push(e) }],
  });

  await integrationSvc.emit({
    tenantId: 'default',
    branchId: 1,
    eventName: 'booking.completed',
    entityType: 'booking',
    entityId: '42',
    idempotencyKey: 'bk-complete-42',
    payload: { totalMinor: 7500 },
  });
  await integrationSvc.emit({
    tenantId: 'default',
    branchId: 1,
    eventName: 'booking.completed',
    entityType: 'booking',
    entityId: '42',
    idempotencyKey: 'bk-complete-42',
    payload: { totalMinor: 7500 },
  });
  assert.equal(received.length, 1, 'Duplicate idempotency key must not re-enqueue/dispatch');

  // SSE realtime scoping + replay
  const bus = createRealtimeEventBus({ bufferSize: 20, heartbeatMs: 60000 });
  const cursor = bus.publish({ tenantId: 't1', customerId: 'other', branchId: 1, event: 'booking.seed', data: { id: 0 } });
  bus.publish({ tenantId: 't1', customerId: 'c1', branchId: 1, event: 'booking.updated', data: { id: 1 } });
  bus.publish({ tenantId: 't1', customerId: 'c2', branchId: 1, event: 'booking.updated', data: { id: 2 } });
  bus.publish({ tenantId: 't2', customerId: 'c1', branchId: 1, event: 'booking.updated', data: { id: 3 } });

  const chunks = [];
  const fakeReq = { headers: { 'last-event-id': String(cursor.id) }, query: {}, on() {} };
  const fakeRes = { setHeader() {}, flushHeaders() {}, write: (c) => chunks.push(c) };
  const unsub = bus.subscribe(fakeReq, fakeRes, { tenantId: 't1', scope: 'customer', userId: 'c1', customerId: 'c1' });
  unsub();

  const out = chunks.join('');
  assert.ok(out.includes('"id":1'), 'Customer c1 must receive own tenant t1 event');
  assert.ok(!out.includes('"id":2'), 'Customer c1 must NOT receive customer c2 event');
  assert.ok(!out.includes('"id":3'), 'Customer c1 in t1 must NOT receive tenant t2 event');
});

test('E6. Preset-specific default feature maps, unconfigured Stripe/SMTP honesty, and all 16 presets smoke check', () => {
  const hotel = resolveFeaturesForPreset('hotel-accommodation');
  assert.equal(hotel['overnight-reservations'], true);
  assert.equal(hotel['resource-management'], true);

  const salon = resolveFeaturesForPreset('salon-spa');
  assert.equal(salon['staff-scheduling'], true);
  assert.equal(salon['package-booking'], true);

  const gym = resolveFeaturesForPreset('gym-fitness');
  assert.equal(gym['group-bookings'], true);

  assert.equal(BUILTIN_PRESETS.length, 16);
  for (const p of BUILTIN_PRESETS) {
    const resolved = resolveFeaturesForPreset(p.key);
    assert.equal(resolved['appointment-booking'], true, `Preset ${p.key} must keep appointment-booking enabled`);
    assert.equal(resolved['service-management'], true, `Preset ${p.key} must keep service-management enabled`);
  }

  // Optional adapters honestly report unconfigured when env keys absent
  const stripe = createStripePaymentAdapter({ secretKey: '', webhookSecret: '' });
  assert.equal(stripe.isLiveConfigured, false);
  const smtp = createSmtpNotificationAdapter({ host: '' });
  assert.equal(smtp.isConfigured, false);
});

test('E7. Reminder worker overlap mutex skips concurrent tick safely', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const repos = createDevMemoryRepositories();
  const worker = createReminderWorker({
    repos,
    notificationOutboxService: {
      processDueOutbox: async () => {
        await gate;
        return { processed: 1, sent: 1, failed: 0 };
      },
    },
    integrationEventService: {
      dispatchPending: async () => ({ processed: 0, delivered: 0, failed: 0 }),
    },
  });

  const p1 = worker.runOnce();
  const p2 = await worker.runOnce();
  assert.equal(p2.skipped, true, 'Concurrent worker tick must be skipped by mutex');
  release();
  await p1;
});
