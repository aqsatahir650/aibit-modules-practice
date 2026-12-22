const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

/*
 * Focused tests for the auth-advanced backend source (registry/auth-advanced/backend):
 *  - portable DB helper (no ../../../src/database imports)
 *  - purpose-aware OTP feature gating
 *  - requireAnyFeature
 *  - tenant members listing (repository, service, middleware, route wiring)
 *  - features.js / module.json API route metadata
 *  - optional end-to-end mount of createAuthModule (needs the backend's npm
 *    dependencies; skipped when they cannot be resolved)
 *
 * These modules are dependency-free ESM, so they are imported straight from the
 * registry source.
 */

const ROOT = path.resolve(__dirname, '..', '..');
const SOURCE = path.join(ROOT, 'registry', 'auth-advanced');
const BACKEND = path.join(SOURCE, 'backend');
const BUILT_BACKEND = path.join(
    ROOT, 'packages', 'module-registry', 'registry', 'auth-advanced', 'backend'
);

function load(relative, base = BACKEND) {
    return import(pathToFileURL(path.join(base, relative)).href);
}

function walk(directory, out = []) {

    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {

        const full = path.join(directory, entry.name);

        if (entry.isDirectory()) {
            walk(full, out);
        } else {
            out.push(full);
        }
    }

    return out;
}

function invoke(middleware, req = {}) {

    return new Promise((resolve) => {
        const result = middleware(req, {}, (error) => resolve(error || null));

        if (result && typeof result.then === 'function') {
            result.catch((error) => resolve(error));
        }
    });
}

/* ------------------------------------------------------------------ */
/* A. Portable DB helper                                               */
/* ------------------------------------------------------------------ */

test('no auth-advanced backend file imports the host-only src/database/pool.js', () => {

    const offenders = [];
    const importers = [];

    for (const file of walk(BACKEND).filter(name => name.endsWith('.js'))) {

        const source = fs.readFileSync(file, 'utf8');

        if (/src\/database/.test(source) || /\.\.\/\.\.\/\.\.\//.test(source)) {
            offenders.push(path.relative(BACKEND, file));
        }

        if (/\bwithTransaction\b/.test(source) && /from '\.\.\/utils\/db\.js'/.test(source)) {
            importers.push(path.relative(BACKEND, file));
        }
    }

    assert.deepEqual(offenders, []);
    assert.ok(importers.length >= 10, `expected services to use utils/db.js, got ${importers}`);

    assert.ok(fs.existsSync(path.join(BACKEND, 'utils', 'db.js')));
    assert.ok(fs.existsSync(path.join(BUILT_BACKEND, 'utils', 'db.js')));
});

test('utils/db.js withTransaction commits, rolls back, and reports a missing pool', async () => {

    const { withTransaction, withConnection } = await load('utils/db.js');
    const { AuthError, ERROR_CODES } = await load('utils/errors.js');

    function createPool() {

        const calls = [];

        const connection = {
            beginTransaction: async () => calls.push('begin'),
            commit: async () => calls.push('commit'),
            rollback: async () => calls.push('rollback'),
            release: () => calls.push('release')
        };

        return { calls, pool: { getConnection: async () => connection } };
    }

    const ok = createPool();

    assert.equal(await withTransaction(ok.pool, async () => 'done'), 'done');
    assert.deepEqual(ok.calls, ['begin', 'commit', 'release']);

    const failing = createPool();

    await assert.rejects(
        () => withTransaction(failing.pool, async () => { throw new Error('boom'); }),
        /boom/
    );
    assert.deepEqual(failing.calls, ['begin', 'rollback', 'release']);

    await assert.rejects(
        () => withConnection(null, async () => null),
        (error) =>
            error instanceof AuthError &&
            error.code === ERROR_CODES.DATABASE_NOT_CONFIGURED
    );

    const unreachable = {
        getConnection: async () => {
            const error = new Error('down');
            error.code = 'ECONNREFUSED';
            throw error;
        }
    };

    await assert.rejects(
        () => withConnection(unreachable, async () => null),
        (error) => error.code === ERROR_CODES.DATABASE_UNREACHABLE
    );
});

/* ------------------------------------------------------------------ */
/* B. Feature guards and OTP purpose gating                            */
/* ------------------------------------------------------------------ */

test('requireAnyFeature passes when any listed feature is enabled and 404s otherwise', async () => {

    const { requireAnyFeature, requireFeature } = await load('middleware/featureGuard.js');

    const config = { features: { a: false, b: true, c: false } };

    assert.equal(await invoke(requireAnyFeature(config, 'a', 'b')), null);
    assert.equal(await invoke(requireAnyFeature(config, ['c', 'b'])), null);

    const denied = await invoke(requireAnyFeature(config, 'a', 'c'));

    assert.equal(denied.code, 'FEATURE_DISABLED');
    assert.equal(denied.statusCode, 404);

    const none = await invoke(requireAnyFeature(config));

    assert.equal(none.code, 'FEATURE_DISABLED');

    // Existing helper keeps working.
    assert.equal(await invoke(requireFeature(config, 'b')), null);
    assert.equal((await invoke(requireFeature(config, 'a'))).statusCode, 404);
});

test('OTP purposes are gated by the specific enabled operation', async () => {

    const {
        OTP_PURPOSE_FEATURE_RULES,
        assertOtpPurposeEnabled,
        requireOtpPurposeFeature
    } = await load('middleware/otpPurposeGuard.js');

    const { FEATURE_DEFINITIONS } = await load('config/features.js');
    const schemas = fs.readFileSync(path.join(BACKEND, 'validation', 'schemas.js'), 'utf8');

    // Every purpose accepted by otpSendSchema has a rule, and rules only use real features.
    for (const purpose of [
        'email_verification',
        'passwordless_login',
        'magic_link_login',
        'password_reset',
        'mfa_challenge',
        'change_email'
    ]) {
        assert.ok(OTP_PURPOSE_FEATURE_RULES[purpose], purpose);
        assert.match(schemas, new RegExp(`'${purpose}'`));
    }

    for (const rule of Object.values(OTP_PURPOSE_FEATURE_RULES)) {
        for (const id of [...(rule.all || []), ...(rule.any || [])]) {
            assert.ok(FEATURE_DEFINITIONS[id], `unknown feature ${id}`);
        }
    }

    function expectDisabled(config, purpose) {
        assert.throws(
            () => assertOtpPurposeEnabled(config, purpose),
            (error) =>
                error.code === 'FEATURE_DISABLED' &&
                error.statusCode === 404
        );
    }

    // email_verification needs email-verification AND the email-otp service.
    assertOtpPurposeEnabled(
        { features: { 'email-verification': true, 'email-otp': true } },
        'email_verification'
    );
    expectDisabled(
        { features: { 'email-verification': true, 'email-otp': false } },
        'email_verification'
    );
    expectDisabled(
        { features: { 'email-verification': false, 'email-otp': true } },
        'email_verification'
    );

    // password_reset: email-otp plus forgot-password OR reset-password.
    assertOtpPurposeEnabled(
        { features: { 'email-otp': true, 'forgot-password': true, 'reset-password': false } },
        'password_reset'
    );
    assertOtpPurposeEnabled(
        { features: { 'email-otp': true, 'forgot-password': false, 'reset-password': true } },
        'password_reset'
    );
    expectDisabled(
        { features: { 'email-otp': true, 'forgot-password': false, 'reset-password': false } },
        'password_reset'
    );
    expectDisabled(
        { features: { 'email-otp': false, 'forgot-password': true, 'reset-password': true } },
        'password_reset'
    );

    // Remaining purposes map to their dedicated feature.
    for (const [purpose, feature] of [
        ['passwordless_login', 'passwordless-login'],
        ['magic_link_login', 'magic-link-login'],
        ['change_email', 'change-email'],
        ['mfa_challenge', 'two-factor-authentication']
    ]) {
        assertOtpPurposeEnabled({ features: { [feature]: true, 'email-otp': true } }, purpose);
        expectDisabled({ features: { [feature]: false, 'email-otp': true } }, purpose);
        expectDisabled({ features: { [feature]: true, 'email-otp': false } }, purpose);
    }

    // Unknown purposes are rejected as validation errors, not silently allowed.
    assert.throws(
        () => assertOtpPurposeEnabled({ features: {} }, 'made_up'),
        (error) => error.code === 'VALIDATION_ERROR' && error.statusCode === 400
    );

    // Route middleware: gates when a purpose is present, falls through otherwise.
    const config = { features: { 'email-otp': true, 'email-verification': false } };
    const middleware = requireOtpPurposeFeature(config);

    assert.equal((await invoke(middleware, { body: { purpose: 'email_verification' } })).code, 'FEATURE_DISABLED');
    assert.equal(await invoke(middleware, { body: {} }), null);
    assert.equal(await invoke(middleware, {}), null);
});

test('customer routes guard /otp/*, mount tenant members, and tenant routes keep feature guards', () => {

    const routes = fs.readFileSync(path.join(BACKEND, 'routes', 'customerRoutes.js'), 'utf8');

    for (const route of ['/otp/send', '/otp/verify', '/otp/resend']) {

        const line = routes.split('\n').find(item => item.includes(`'${route}'`));

        assert.ok(line, route);
        assert.match(line, /feat\('email-otp'\)/);
        assert.match(line, /otpPurpose/);
    }

    const members = routes
        .split('\n')
        .find(item => item.includes("'/tenants/:tenantId/members'"));

    assert.ok(members);
    assert.match(members, /router\.get/);
    assert.match(members, /authRequired/);
    assert.match(members, /feat\('multi-tenancy'\)/);
    assert.match(members, /tenantParamContext/);
    assert.match(members, /tenantCtrl\.listMembers/);
});

/* ------------------------------------------------------------------ */
/* C. Tenant members                                                   */
/* ------------------------------------------------------------------ */

function fakeTenantRepo({ membership, members = [] }) {

    const calls = [];

    return {
        calls,
        verifyMembership: async (userId, tenantId) => {
            calls.push(['verifyMembership', userId, tenantId]);
            return membership;
        },
        listMembers: async (organizationId) => {
            calls.push(['listMembers', organizationId]);
            return members;
        }
    };
}

test('TenantService.listMembers requires membership and a tenant permission', async () => {

    const { TenantService } = await load('services/TenantService.js');

    const members = [{ userId: 'u1', email: 'a@example.com', roles: ['owner'] }];

    function service(membership) {

        const repo = fakeTenantRepo({ membership, members });

        return {
            repo,
            service: new TenantService({
                pool: null,
                tenantRepo: repo,
                sessionRepo: {},
                auditRepo: {},
                config: {}
            })
        };
    }

    // Not a member.
    const outsider = service(null);

    await assert.rejects(
        () => outsider.service.listMembers('u9', 'org-1'),
        (error) => error.code === 'TENANT_ACCESS_DENIED' && error.statusCode === 403
    );
    assert.equal(outsider.repo.calls.some(call => call[0] === 'listMembers'), false);

    // Member without any qualifying permission.
    const unprivileged = service({
        organization_id: 'org-1',
        permissions: ['billing:read'],
        roles: ['guest']
    });

    await assert.rejects(
        () => unprivileged.service.listMembers('u2', 'org-1'),
        (error) => error.code === 'FORBIDDEN' && error.statusCode === 403
    );
    assert.equal(unprivileged.repo.calls.some(call => call[0] === 'listMembers'), false);

    // Each qualifying permission is enough.
    for (const permission of ['tenant:read', 'tenant:manage', 'tenant:members:write']) {

        const allowed = service({
            organization_id: 'org-1',
            permissions: [permission],
            roles: ['member']
        });

        assert.deepEqual(await allowed.service.listMembers('u1', 'org-1'), members);
        assert.deepEqual(allowed.repo.calls.at(-1), ['listMembers', 'org-1']);
    }
});

test('TenantRepository.listMembers uses the table prefix and returns only safe fields', async () => {

    const { TenantRepository } = await load('repositories/TenantRepository.js');

    const queries = [];

    const conn = {
        async query(sql, params) {

            queries.push({ sql, params });

            if (/organization_memberships/.test(sql) && /JOIN `pre_users`/.test(sql)) {
                return [[
                    {
                        membership_id: 'm1',
                        user_id: 'u1',
                        membership_status: 'active',
                        joined_at: '2026-01-01',
                        email: 'owner@example.com',
                        username: null,
                        display_name: 'Owner'
                    },
                    {
                        membership_id: 'm2',
                        user_id: 'u2',
                        membership_status: 'invited',
                        joined_at: '2026-01-02',
                        email: null,
                        username: 'bob',
                        display_name: null
                    }
                ]];
            }

            return [[
                { membership_id: 'm1', slug: 'owner' },
                { membership_id: 'm1', slug: 'member' }
            ]];
        }
    };

    const repo = new TenantRepository(conn, 'pre_');
    const members = await repo.listMembers('org-1', conn);

    assert.equal(queries.length, 2);
    assert.ok(queries.every(item => item.params[0] === 'org-1'));
    assert.ok(queries.every(item => !/password|secret|token|phone/i.test(item.sql)));
    assert.match(queries[0].sql, /`pre_organization_memberships`/);
    assert.match(queries[0].sql, /`pre_users`/);
    assert.match(queries[1].sql, /`pre_tenant_role_assignments`/);

    assert.deepEqual(members, [
        {
            membershipId: 'm1',
            userId: 'u1',
            email: 'owner@example.com',
            username: null,
            displayName: 'Owner',
            status: 'active',
            joinedAt: '2026-01-01',
            roles: ['owner', 'member']
        },
        {
            membershipId: 'm2',
            userId: 'u2',
            email: null,
            username: 'bob',
            displayName: null,
            status: 'invited',
            joinedAt: '2026-01-02',
            roles: []
        }
    ]);

    // Empty organizations short-circuit before the roles query.
    const emptyQueries = [];
    const empty = new TenantRepository(
        { query: async (sql) => { emptyQueries.push(sql); return [[]]; } },
        'pre_'
    );

    assert.deepEqual(await empty.listMembers('org-2'), []);
    assert.equal(emptyQueries.length, 1);
});

test('tenant param middleware uses :tenantId and verifies membership', async () => {

    const { createTenantParamMiddleware } = await load('middleware/tenantMiddleware.js');

    const membership = { organization_id: 'org-1', permissions: ['tenant:read'] };
    const repo = fakeTenantRepo({ membership });

    const middleware = createTenantParamMiddleware({
        config: { features: { 'multi-tenancy': true } },
        tenantRepo: repo
    });

    const req = {
        params: { tenantId: 'org-1' },
        headers: { 'x-tenant-id': 'some-other-org' },
        auth: { userId: 'u1', tenantId: 'another' }
    };

    assert.equal(await invoke(middleware, req), null);
    assert.equal(req.tenant, membership);
    assert.deepEqual(repo.calls[0], ['verifyMembership', 'u1', 'org-1']);

    const denied = await invoke(
        createTenantParamMiddleware({
            config: { features: { 'multi-tenancy': true } },
            tenantRepo: fakeTenantRepo({ membership: null })
        }),
        { params: { tenantId: 'org-9' }, headers: {}, auth: { userId: 'u1' } }
    );

    assert.equal(denied.code, 'TENANT_ACCESS_DENIED');

    const disabled = await invoke(
        createTenantParamMiddleware({
            config: { features: { 'multi-tenancy': false } },
            tenantRepo: repo
        }),
        { params: { tenantId: 'org-1' }, headers: {}, auth: { userId: 'u1' } }
    );

    assert.equal(disabled.code, 'FEATURE_DISABLED');
});

/* ------------------------------------------------------------------ */
/* D. Route metadata and version                                       */
/* ------------------------------------------------------------------ */

test('resolveAndValidateConfig syncs identifiers from login feature flags', async () => {

    const { resolveAndValidateConfig } = await load('config/validateConfig.js');

    const config = resolveAndValidateConfig({
        nodeEnv: 'test',
        appUrl: 'http://localhost:3000',
        email: { provider: 'test' },
        features: {
            login: true,
            'email-login': true,
            'username-login': false,
            'phone-login': false,
            signup: false,
            'remember-me': false,
            'email-verification': false,
            'email-otp': false,
            'forgot-password': false,
            'reset-password': false,
            'change-password': false,
            'change-email': false,
            'password-strength': false,
            'password-visibility': false,
            'google-login': false,
            'github-login': false,
            'two-factor-authentication': false,
            'recovery-codes': false,
            passkeys: false,
            captcha: false,
            'profile-management': false,
            'profile-avatar': false,
            'session-management': false,
            'device-management': false,
            'logout-all-devices': false,
            'role-management': false,
            'permission-management': false,
            'admin-user-management': false,
            'account-approval': false,
            'account-suspension': false,
            'invitation-registration': false,
            'account-deactivation': false,
            'account-deletion': false,
            'security-audit-logs': false,
            'login-notifications': false,
            'terms-consent': false,
            'privacy-consent': false,
            'marketing-consent': false,
            'multi-tenancy': false,
            'admin-auth-settings': false,
            'passwordless-login': false,
            'magic-link-login': false
        }
    });

    assert.equal(config.identifiers.email, true);
    assert.equal(config.identifiers.username, false);
    assert.equal(config.identifiers.phone, false);
    assert.equal(config.multiTenancy.enabled, false);
});

test('features.js and module.json agree on API routes and the module version', async () => {

    const { FEATURE_DEFINITIONS } = await load('config/features.js');

    const manifest = JSON.parse(
        fs.readFileSync(path.join(SOURCE, 'module.json'), 'utf8')
    );

    assert.equal(manifest.version, '1.2.3');

    const api = id => FEATURE_DEFINITIONS[id].requiredRoutes.api;

    assert.deepEqual(api('recovery-codes'), [
        '/mfa/recovery-codes/regenerate',
        '/mfa/challenge'
    ]);
    assert.ok(!api('recovery-codes').some(route => /recovery-codes\/verify/.test(route)));
    assert.deepEqual(api('email-otp'), ['/otp/send', '/otp/verify', '/otp/resend']);
    assert.ok(api('multi-tenancy').includes('/tenants/:tenantId/members'));

    for (const [id, feature] of Object.entries(manifest.features)) {
        assert.deepEqual(
            feature.integration.apiRoutes || [],
            FEATURE_DEFINITIONS[id].requiredRoutes.api,
            `module.json integration.apiRoutes drifted from features.js for ${id}`
        );
    }

    // Every documented API route that is a concrete path is actually mounted.
    const routes = fs.readFileSync(path.join(BACKEND, 'routes', 'customerRoutes.js'), 'utf8');

    for (const id of ['recovery-codes', 'email-otp', 'multi-tenancy']) {
        for (const route of api(id)) {
            assert.ok(routes.includes(`'${route}'`), `${id}: ${route} is not mounted`);
        }
    }

    // The built registry carries the same version.
    const built = JSON.parse(
        fs.readFileSync(
            path.join(BUILT_BACKEND, '..', 'module.json'),
            'utf8'
        )
    );

    assert.equal(built.version, '1.2.3');
});

/* ------------------------------------------------------------------ */
/* E. createAuthModule end-to-end (needs backend npm dependencies)     */
/* ------------------------------------------------------------------ */

const BACKEND_DEPENDENCIES = [
    'express', 'multer', 'zod', 'jose', 'argon2', 'nodemailer', 'otpauth', 'qrcode'
];

function findDependencyRoot() {

    const candidates = [
        process.env.AUTH_ADVANCED_NODE_MODULES,
        path.join(ROOT, 'node_modules'),
        path.join(
            process.env.AUTH_ADVANCED_SOURCE ||
            'E:\\Documents\\auth-module\\universal-auth',
            'server',
            'node_modules'
        )
    ].filter(Boolean);

    return candidates.find(directory =>
        BACKEND_DEPENDENCIES.every(name =>
            fs.existsSync(path.join(directory, name, 'package.json'))
        )
    ) || null;
}

const dependencyRoot = findDependencyRoot();

test(
    'createAuthModule: generic /otp/* honours purpose-aware feature gating over HTTP',
    {
        skip: dependencyRoot
            ? false
            : 'backend npm dependencies (express, multer, zod, jose, ...) are not installed; set AUTH_ADVANCED_NODE_MODULES'
    },
    async () => {

        // Stage the backend as it is installed in a host project: modules/auth-advanced.
        const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-auth-advanced-http-'));
        const staged = path.join(staging, 'modules', 'auth-advanced');

        fs.cpSync(BACKEND, staged, { recursive: true });
        fs.symlinkSync(dependencyRoot, path.join(staging, 'node_modules'), 'junction');

        let server = null;

        try {

            const { createAuthModule } = await import(
                pathToFileURL(path.join(staged, 'index.js')).href
            );

            const express = (await import(
                pathToFileURL(
                    require.resolve('express', { paths: [dependencyRoot] })
                ).href
            )).default;

            async function start(features) {

                const auth = createAuthModule({
                    pool: null,
                    config: {
                        nodeEnv: 'test',
                        appUrl: 'http://localhost:3000',
                        csrf: { enabled: false },
                        email: { provider: 'test' },
                        features
                    }
                });

                const app = express();

                app.use(express.json());
                app.use(auth.config.apiPrefix, auth.customerRouter);

                const listening = await new Promise((resolve) => {
                    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
                });

                server = listening;

                const base = `http://127.0.0.1:${listening.address().port}${auth.config.apiPrefix}`;

                const post = async (route, body) => {

                    const response = await fetch(`${base}${route}`, {
                        method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify(body)
                    });

                    return { status: response.status, body: await response.json() };
                };

                return { auth, post };
            }

            async function stop() {

                if (server) {
                    await new Promise(resolve => server.close(resolve));
                    server = null;
                }
            }

            const payload = {
                channel: 'email',
                purpose: 'email_verification',
                destination: 'user@example.com'
            };

            // email-otp disabled: generic endpoints are 404, dedicated routes stay mounted.
            // (forgot-password requires email-otp, so it is disabled with it.)
            let ctx = await start({
                'email-otp': false,
                'forgot-password': false,
                'email-verification': true
            });

            assert.equal(ctx.auth.config.features['email-otp'], false);
            assert.equal(ctx.auth.config.features['email-verification'], true);

            for (const route of ['/otp/send', '/otp/resend']) {

                const response = await ctx.post(route, payload);

                assert.equal(response.status, 404, route);
                assert.equal(response.body.error.code, 'FEATURE_DISABLED');
            }

            const verifyDisabled = await ctx.post('/otp/verify', {
                purpose: 'email_verification',
                destination: 'user@example.com',
                channel: 'email',
                code: '123456'
            });

            assert.equal(verifyDisabled.status, 404);
            assert.equal(verifyDisabled.body.error.code, 'FEATURE_DISABLED');

            // The dedicated endpoint is still available (it reaches the database layer, which is
            // intentionally unconfigured here, so anything but FEATURE_DISABLED proves it is mounted).
            const dedicated = await ctx.post('/verify-email/resend', { email: 'user@example.com' });

            assert.notEqual(dedicated.body?.error?.code, 'FEATURE_DISABLED');

            await stop();

            // email-otp + email-verification enabled: purpose passes the gate.
            ctx = await start({ 'email-otp': true, 'email-verification': true });

            const allowed = await ctx.post('/otp/send', payload);

            assert.notEqual(allowed.body?.error?.code, 'FEATURE_DISABLED');

            // Other purposes stay gated by their own feature.
            // (passwordless-login and magic-link-login default to disabled.)
            for (const purpose of ['passwordless_login', 'magic_link_login']) {

                const gated = await ctx.post('/otp/send', { ...payload, purpose });

                assert.equal(gated.status, 404, purpose);
                assert.equal(gated.body.error.code, 'FEATURE_DISABLED');
            }

            await stop();

            // email-verification disabled: the shared endpoint refuses that purpose.
            ctx = await start({ 'email-otp': true, 'email-verification': false, 'change-email': false });

            const noVerification = await ctx.post('/otp/send', payload);

            assert.equal(noVerification.status, 404);
            assert.equal(noVerification.body.error.code, 'FEATURE_DISABLED');

            await stop();

            // Tenant members route is only mounted behind multi-tenancy + auth.
            ctx = await start({ 'multi-tenancy': true });

            const response = await fetch(
                `http://127.0.0.1:${server.address().port}${ctx.auth.config.apiPrefix}/tenants/org-1/members`
            );

            assert.equal(response.status, 401);

            await stop();

        } finally {

            if (server) {
                await new Promise(resolve => server.close(resolve));
            }

            fs.rmSync(staging, { recursive: true, force: true });
        }
    }
);
