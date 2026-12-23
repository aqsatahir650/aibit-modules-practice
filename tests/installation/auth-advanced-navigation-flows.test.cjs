const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
const BACKEND = path.join(ROOT, 'registry', 'auth-advanced', 'backend');
const MIGRATIONS = path.join(ROOT, 'registry', 'auth-advanced', 'migrations');
const PREFIX = 'auth_';
const PASSWORD = 'CorrectHorse1!';
const DEV_TOKEN = 'dev-email-token-navigation-flows';

const BACKEND_DEPENDENCIES = [
    'express', 'cookie-parser', 'multer', 'zod', 'jose', 'argon2', 'nodemailer', 'otpauth', 'qrcode', 'mysql2'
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

function applySetCookie(jar, response) {
    const cookies = typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [];
    for (const line of cookies) {
        const pair = String(line).split(';')[0];
        const eq = pair.indexOf('=');
        if (eq === -1) continue;
        jar[pair.slice(0, eq)] = pair.slice(eq + 1);
    }
}

function cookieHeader(jar) {
    return Object.entries(jar)
        .map(([key, value]) => `${key}=${value}`)
        .join('; ');
}

async function request(base, method, route, { jar = {}, headers = {}, body } = {}) {
    const response = await fetch(`${base}${route}`, {
        method,
        headers: {
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
            ...(Object.keys(jar).length ? { cookie: cookieHeader(jar) } : {}),
            ...headers
        },
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    applySetCookie(jar, response);
    const json = await response.json().catch(() => ({}));
    return { status: response.status, body: json, jar };
}

async function withCsrf(base, jar = {}) {
    const csrf = await request(base, 'GET', '/csrf', { jar });
    assert.equal(csrf.status, 200, JSON.stringify(csrf.body));
    return {
        jar: csrf.jar,
        headers: { 'x-csrf-token': csrf.body?.data?.csrfToken || csrf.jar.ua_csrf_token }
    };
}

function registrationBody(email) {
    const suffix = String(crypto.randomInt(1000, 9999));
    return {
        email,
        password: PASSWORD,
        confirmPassword: PASSWORD,
        firstName: 'Test',
        lastName: 'User',
        phoneNumber: `+1415555${suffix}`,
        dateOfBirth: '1990-01-15',
        gender: 'prefer_not_to_say',
        acceptTerms: true,
        acceptPrivacy: true
    };
}

test(
    'MySQL auth flows cover verification, auto-login, approval, MFA, recovery, and logout',
    {
        skip: dependencyRoot
            ? false
            : 'backend npm dependencies including mysql2/cookie-parser are not installed'
    },
    async (t) => {
        let mysql;
        try {
            mysql = require(require.resolve('mysql2/promise', { paths: [dependencyRoot, ROOT] }));
        } catch (error) {
            t.skip(error.message);
            return;
        }

        let admin;
        try {
            admin = await mysql.createConnection({
                host: process.env.DB_HOST || '127.0.0.1',
                user: process.env.DB_USER || 'root',
                password: process.env.DB_PASSWORD || '',
                multipleStatements: true
            });
            await admin.query('SELECT 1');
        } catch (error) {
            t.skip(error.message);
            return;
        }

        const dbName = `aibit_nav_${crypto.randomBytes(4).toString('hex')}`;
        const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-nav-flows-'));
        const staged = path.join(staging, 'modules', 'auth-advanced');
        fs.cpSync(BACKEND, staged, { recursive: true });
        fs.symlinkSync(dependencyRoot, path.join(staging, 'node_modules'), 'junction');

        const servers = [];

        async function start(configOverrides = {}) {
            const { createAuthModule } = await import(pathToFileURL(path.join(staged, 'index.js')).href);
            const express = (await import(
                pathToFileURL(require.resolve('express', { paths: [dependencyRoot] })).href
            )).default;
            const cookieParser = (await import(
                pathToFileURL(require.resolve('cookie-parser', { paths: [dependencyRoot] })).href
            )).default;
            const pool = mysql.createPool({
                host: process.env.DB_HOST || '127.0.0.1',
                user: process.env.DB_USER || 'root',
                password: process.env.DB_PASSWORD || '',
                database: dbName
            });
            const auth = createAuthModule({
                pool,
                config: {
                    nodeEnv: 'test',
                    appUrl: 'http://localhost:3000',
                    tablePrefix: PREFIX,
                    cookies: { sameSite: 'lax', secure: false },
                    email: {
                        provider: 'test',
                        devAccess: true,
                        devToken: DEV_TOKEN
                    },
                    ...configOverrides
                }
            });
            const app = express();
            app.use(express.json());
            app.use(cookieParser());
            app.use(auth.config.apiPrefix, auth.router);
            const server = await new Promise(resolve => {
                const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
            });
            servers.push({ server, pool });
            return `http://127.0.0.1:${server.address().port}${auth.config.apiPrefix}`;
        }

        try {
            await admin.query(`CREATE DATABASE \`${dbName}\``);
            await admin.query(`USE \`${dbName}\``);
            const migrationFiles = fs.readdirSync(MIGRATIONS).filter(name => name.endsWith('.sql')).sort();
            for (const file of migrationFiles) {
                const sql = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8').replace(/\{\{PREFIX\}\}/g, PREFIX);
                await admin.query(sql);
            }
            await admin.query(
                `INSERT INTO \`${PREFIX}roles\` (id, slug, name, is_system, is_admin, is_default)
                 VALUES (?, 'user', 'User', 1, 0, 1), (?, 'admin', 'Admin', 1, 1, 0)`,
                [crypto.randomUUID(), crypto.randomUUID()]
            );

            const api = await start();

            {
                const email = `plain-${Date.now()}@example.com`;
                const csrf = await withCsrf(api);
                const register = await request(api, 'POST', '/register', {
                    jar: csrf.jar,
                    headers: csrf.headers,
                    body: registrationBody(email)
                });
                assert.equal(register.status, 201, JSON.stringify(register.body));
                assert.equal(register.body?.data?.authenticated, false);
                assert.equal(register.body?.data?.requiresEmailVerification, false);
                const me = await request(api, 'GET', '/me', { jar: csrf.jar });
                assert.equal(me.status, 401);

                const loginCsrf = await withCsrf(api);
                const login = await request(api, 'POST', '/login', {
                    jar: loginCsrf.jar,
                    headers: loginCsrf.headers,
                    body: { identifier: email, password: PASSWORD, rememberMe: true }
                });
                assert.equal(login.status, 200, JSON.stringify(login.body));
                const meAfterLogin = await request(api, 'GET', '/me', { jar: loginCsrf.jar });
                assert.equal(meAfterLogin.status, 200, JSON.stringify(meAfterLogin.body));

                const logout = await request(api, 'POST', '/logout', {
                    jar: loginCsrf.jar,
                    headers: (await withCsrf(api, loginCsrf.jar)).headers
                });
                assert.equal(logout.status, 200, JSON.stringify(logout.body));
                const meAfterLogout = await request(api, 'GET', '/me', { jar: loginCsrf.jar });
                assert.equal(meAfterLogout.status, 401);
            }

            {
                const autoApi = await start({
                    navigation: { autoLoginAfterRegistration: true }
                });
                const email = `auto-${Date.now()}@example.com`;
                const csrf = await withCsrf(autoApi);
                const register = await request(autoApi, 'POST', '/register', {
                    jar: csrf.jar,
                    headers: csrf.headers,
                    body: registrationBody(email)
                });
                assert.equal(register.status, 201, JSON.stringify(register.body));
                assert.equal(register.body?.data?.authenticated, true);
                const me = await request(autoApi, 'GET', '/me', { jar: csrf.jar });
                assert.equal(me.status, 200, JSON.stringify(me.body));
            }

            {
                const verifyApi = await start({
                    verification: { requireEmailVerification: true }
                });
                const email = `verify-${Date.now()}@example.com`;
                const csrf = await withCsrf(verifyApi);
                const register = await request(verifyApi, 'POST', '/register', {
                    jar: csrf.jar,
                    headers: csrf.headers,
                    body: registrationBody(email)
                });
                assert.equal(register.status, 201, JSON.stringify(register.body));
                assert.equal(register.body?.data?.requiresEmailVerification, true);
                assert.equal(register.body?.data?.authenticated, false);

                const blockedCsrf = await withCsrf(verifyApi);
                const blocked = await request(verifyApi, 'POST', '/login', {
                    jar: blockedCsrf.jar,
                    headers: blockedCsrf.headers,
                    body: { identifier: email, password: PASSWORD }
                });
                assert.equal(blocked.status, 403, JSON.stringify(blocked.body));
                assert.equal(blocked.body?.error?.code, 'EMAIL_NOT_VERIFIED');

                const otp = await request(
                    verifyApi,
                    'GET',
                    `/dev/email-otp?to=${encodeURIComponent(email)}`,
                    { headers: { 'x-dev-email-token': DEV_TOKEN } }
                );
                assert.equal(otp.status, 200, JSON.stringify(otp.body));
                const verifyCsrf = await withCsrf(verifyApi);
                const verified = await request(verifyApi, 'POST', '/verify-email', {
                    jar: verifyCsrf.jar,
                    headers: verifyCsrf.headers,
                    body: { email, code: otp.body.data.otp }
                });
                assert.equal(verified.status, 200, JSON.stringify(verified.body));
                const meAfterVerify = await request(verifyApi, 'GET', '/me', { jar: verifyCsrf.jar });
                assert.equal(meAfterVerify.status, 401);

                const loginCsrf = await withCsrf(verifyApi);
                const login = await request(verifyApi, 'POST', '/login', {
                    jar: loginCsrf.jar,
                    headers: loginCsrf.headers,
                    body: { identifier: email, password: PASSWORD }
                });
                assert.equal(login.status, 200, JSON.stringify(login.body));
            }

            {
                const approvalApi = await start({
                    registration: { mode: 'approval_required' },
                    features: { 'account-approval': true, 'admin-user-management': true, 'role-management': true }
                });
                const email = `approve-${Date.now()}@example.com`;
                const csrf = await withCsrf(approvalApi);
                const register = await request(approvalApi, 'POST', '/register', {
                    jar: csrf.jar,
                    headers: csrf.headers,
                    body: registrationBody(email)
                });
                assert.equal(register.status, 201, JSON.stringify(register.body));
                assert.equal(register.body?.data?.requiresApproval, true);
                assert.equal(register.body?.data?.authenticated, false);
                const loginCsrf = await withCsrf(approvalApi);
                const login = await request(approvalApi, 'POST', '/login', {
                    jar: loginCsrf.jar,
                    headers: loginCsrf.headers,
                    body: { identifier: email, password: PASSWORD }
                });
                assert.equal(login.status, 403, JSON.stringify(login.body));
                assert.equal(login.body?.error?.code, 'ACCOUNT_PENDING_APPROVAL');
            }

            {
                const email = `recover-${Date.now()}@example.com`;
                const csrf = await withCsrf(api);
                const register = await request(api, 'POST', '/register', {
                    jar: csrf.jar,
                    headers: csrf.headers,
                    body: registrationBody(email)
                });
                assert.equal(register.status, 201, JSON.stringify(register.body));

                const forgotCsrf = await withCsrf(api);
                const forgot = await request(api, 'POST', '/forgot-password', {
                    jar: forgotCsrf.jar,
                    headers: forgotCsrf.headers,
                    body: { identifier: email, channel: 'email', method: 'otp' }
                });
                assert.equal(forgot.status, 200, JSON.stringify(forgot.body));
                const otp = await request(
                    api,
                    'GET',
                    `/dev/email-otp?to=${encodeURIComponent(email)}`,
                    { headers: { 'x-dev-email-token': DEV_TOKEN } }
                );
                assert.equal(otp.status, 200, JSON.stringify(otp.body));
                const directResetCsrf = await withCsrf(api);
                const directReset = await request(api, 'POST', '/reset-password', {
                    jar: directResetCsrf.jar,
                    headers: directResetCsrf.headers,
                    body: {
                        destination: email,
                        otp: otp.body.data.otp,
                        newPassword: 'CorrectHorse2!',
                        confirmPassword: 'CorrectHorse2!'
                    }
                });
                assert.notEqual(directReset.status, 200);

                const verifyCsrf = await withCsrf(api);
                const verified = await request(api, 'POST', '/forgot-password/verify', {
                    jar: verifyCsrf.jar,
                    headers: verifyCsrf.headers,
                    body: {
                        challengeId: forgot.body?.data?.challengeId,
                        destination: email,
                        otp: otp.body.data.otp
                    }
                });
                assert.equal(verified.status, 200, JSON.stringify(verified.body));
                assert.equal(verified.body?.data?.verified, true);
                assert.ok(verified.body?.data?.resetAuthorization);

                const resetCsrf = await withCsrf(api);
                const reset = await request(api, 'POST', '/reset-password', {
                    jar: resetCsrf.jar,
                    headers: resetCsrf.headers,
                    body: {
                        resetAuthorization: verified.body.data.resetAuthorization,
                        newPassword: 'CorrectHorse2!',
                        confirmPassword: 'CorrectHorse2!'
                    }
                });
                assert.equal(reset.status, 200, JSON.stringify(reset.body));
                assert.equal(reset.body?.data?.reset, true);
                const meAfterReset = await request(api, 'GET', '/me', { jar: resetCsrf.jar });
                assert.equal(meAfterReset.status, 401);

                const reuseCsrf = await withCsrf(api);
                const reused = await request(api, 'POST', '/reset-password', {
                    jar: reuseCsrf.jar,
                    headers: reuseCsrf.headers,
                    body: {
                        resetAuthorization: verified.body.data.resetAuthorization,
                        newPassword: 'CorrectHorse3!',
                        confirmPassword: 'CorrectHorse3!'
                    }
                });
                assert.notEqual(reused.status, 200);

                const loginCsrf = await withCsrf(api);
                const login = await request(api, 'POST', '/login', {
                    jar: loginCsrf.jar,
                    headers: loginCsrf.headers,
                    body: { identifier: email, password: 'CorrectHorse2!' }
                });
                assert.equal(login.status, 200, JSON.stringify(login.body));
            }

            {
                const email = `mfa-${Date.now()}@example.com`;
                const csrf = await withCsrf(api);
                await request(api, 'POST', '/register', {
                    jar: csrf.jar,
                    headers: csrf.headers,
                    body: registrationBody(email)
                });
                const loginCsrf = await withCsrf(api);
                const login = await request(api, 'POST', '/login', {
                    jar: loginCsrf.jar,
                    headers: loginCsrf.headers,
                    body: { identifier: email, password: PASSWORD }
                });
                assert.equal(login.status, 200, JSON.stringify(login.body));

                const setupCsrf = await withCsrf(api, loginCsrf.jar);
                const setup = await request(api, 'POST', '/mfa/totp/setup', {
                    jar: setupCsrf.jar,
                    headers: setupCsrf.headers,
                    body: {}
                });
                assert.equal(setup.status, 200, JSON.stringify(setup.body));
                const OTPAuth = require(require.resolve('otpauth', { paths: [dependencyRoot] }));
                const totp = new OTPAuth.TOTP({
                    algorithm: 'SHA1',
                    digits: 6,
                    period: 30,
                    secret: OTPAuth.Secret.fromBase32(setup.body.data.manualSecret)
                });
                const confirmCsrf = await withCsrf(api, setupCsrf.jar);
                const confirmed = await request(api, 'POST', '/mfa/totp/verify-setup', {
                    jar: confirmCsrf.jar,
                    headers: confirmCsrf.headers,
                    body: { code: totp.generate() }
                });
                assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));

                const logoutCsrf = await withCsrf(api, confirmCsrf.jar);
                await request(api, 'POST', '/logout', {
                    jar: logoutCsrf.jar,
                    headers: logoutCsrf.headers
                });

                const challengeLoginCsrf = await withCsrf(api);
                const challenged = await request(api, 'POST', '/login', {
                    jar: challengeLoginCsrf.jar,
                    headers: challengeLoginCsrf.headers,
                    body: { identifier: email, password: PASSWORD }
                });
                assert.equal(challenged.status, 200, JSON.stringify(challenged.body));
                assert.equal(challenged.body?.data?.mfaRequired, true);
                const meDuringMfa = await request(api, 'GET', '/me', { jar: challengeLoginCsrf.jar });
                assert.equal(meDuringMfa.status, 401);

                const mfaCsrf = await withCsrf(api, challengeLoginCsrf.jar);
                const completed = await request(api, 'POST', '/mfa/challenge', {
                    jar: mfaCsrf.jar,
                    headers: mfaCsrf.headers,
                    body: { code: totp.generate() }
                });
                assert.equal(completed.status, 200, JSON.stringify(completed.body));
                const meAfterMfa = await request(api, 'GET', '/me', { jar: mfaCsrf.jar });
                assert.equal(meAfterMfa.status, 200, JSON.stringify(meAfterMfa.body));
            }

            {
                const custom = await start({
                    navigation: {
                        afterLogin: '/dashboard',
                        afterRegistration: '/signin',
                        afterLogout: '/signin'
                    }
                });
                const config = await request(custom, 'GET', '/config');
                assert.equal(config.body?.data?.navigation?.afterLogin, '/dashboard');
                assert.equal(config.body?.data?.navigation?.afterRegistration, '/signin');
                assert.equal(config.body?.data?.navigation?.afterLogout, '/signin');
            }
        } finally {
            for (const entry of servers) {
                await new Promise(resolve => entry.server.close(resolve));
                await entry.pool.end();
            }
            try {
                await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
            } catch {
                // ignore
            }
            await admin.end();
            fs.rmSync(staging, { recursive: true, force: true });
        }
    }
);
