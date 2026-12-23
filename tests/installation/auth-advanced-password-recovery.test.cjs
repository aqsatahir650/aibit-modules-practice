const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
const BACKEND = path.join(ROOT, 'registry', 'auth-advanced', 'backend');
const FRONTEND = path.join(ROOT, 'registry', 'auth-advanced', 'frontend');
const MIGRATIONS = path.join(ROOT, 'registry', 'auth-advanced', 'migrations');
const PREFIX = 'auth_';
const PASSWORD = 'CorrectHorse1!';
const NEW_PASSWORD = 'CorrectHorse2!';
const DEV_TOKEN = 'dev-email-token-password-recovery';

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

async function post(api, route, body, jar = {}) {
    const csrf = await withCsrf(api, jar);
    return request(api, 'POST', route, {
        jar: csrf.jar,
        headers: csrf.headers,
        body
    });
}

async function latestOtp(api, email) {
    const otp = await request(
        api,
        'GET',
        `/dev/email-otp?to=${encodeURIComponent(email)}`,
        { headers: { 'x-dev-email-token': DEV_TOKEN } }
    );
    assert.equal(otp.status, 200, JSON.stringify(otp.body));
    return otp.body.data.otp;
}

test('SMTP_FROM_EMAIL is accepted as a from-address alias', async () => {
    const previousAddress = process.env.SMTP_FROM_ADDRESS;
    const previousEmail = process.env.SMTP_FROM_EMAIL;
    delete process.env.SMTP_FROM_ADDRESS;
    process.env.SMTP_FROM_EMAIL = 'alias@example.com';

    try {
        const { SmtpEmailProvider, createEmailProvider } = await import(
            pathToFileURL(path.join(BACKEND, 'providers/email/index.js')).href
        );
        const smtp = new SmtpEmailProvider({ host: 'smtp.example.com' });
        assert.equal(smtp.fromAddress, 'alias@example.com');
        assert.equal(smtp.isConfigured(), true);

        const configured = createEmailProvider({
            provider: 'smtp',
            host: 'smtp.example.com',
            nodeEnv: 'development'
        });
        assert.equal(configured.fromAddress, 'alias@example.com');
        assert.equal(configured.isConfigured(), true);
    } finally {
        if (previousAddress === undefined) delete process.env.SMTP_FROM_ADDRESS;
        else process.env.SMTP_FROM_ADDRESS = previousAddress;
        if (previousEmail === undefined) delete process.env.SMTP_FROM_EMAIL;
        else process.env.SMTP_FROM_EMAIL = previousEmail;
    }
});

test('recovery forms verify OTP on the backend before showing the password step', () => {
    const forms = fs.readFileSync(path.join(FRONTEND, 'components/forms/PasswordForms.jsx'), 'utf8');
    const recovery = fs.readFileSync(path.join(FRONTEND, 'utils/passwordRecovery.js'), 'utf8');
    assert.match(forms, /Verify Your Email/);
    assert.match(forms, /Verify Code/);
    assert.match(forms, /Resend Code/);
    assert.match(forms, /Change Email/);
    assert.match(forms, /Back to Sign In/);
    assert.match(forms, /verifyResetOtp/);
    assert.match(forms, /resetAuthorization/);
    assert.match(forms, /storageReady/);
    assert.match(forms, /remainingResendCooldownSeconds/);
    assert.match(forms, /useState\(null\)/);
    assert.doesNotMatch(forms, /useState\(\(\) => \{/);
    assert.doesNotMatch(forms, /setStep\('password'\)/);
    assert.doesNotMatch(forms, /Enter OTP code/);
    assert.doesNotMatch(forms, /Re-enter verification code/);
    assert.doesNotMatch(recovery, /Date\.now\(\)/);
});

test('password recovery helpers keep expiry and cooldown checks deterministic until a clock is supplied', async () => {
    const recovery = await import(pathToFileURL(path.join(FRONTEND, 'utils/passwordRecovery.js')).href);
    assert.equal(recovery.remainingResendCooldownSeconds(Date.now() + 5000, null), 0);
    assert.equal(recovery.hasResetAuthorization({ resetAuthorization: 'token', authorizationExpiresAt: 1 }, null), true);
    assert.equal(recovery.hasResetAuthorization({ resetAuthorization: 'token', authorizationExpiresAt: 1 }, 2), false);
    assert.equal(recovery.remainingResendCooldownSeconds(10_000, 7_100), 3);
});

test(
    'password recovery verifies OTP, issues single-use authorization, and rejects unsafe resets',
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

        const dbName = `aibit_recover_${crypto.randomBytes(4).toString('hex')}`;
        const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-recover-'));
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
                    otp: {
                        resendCooldownSeconds: 1,
                        ttlSeconds: 300,
                        maxAttempts: 5,
                        length: 6
                    },
                    passwordReset: {
                        authorizationTtlSeconds: 600
                    },
                    rateLimits: {
                        loginMax: 500,
                        otpMax: 500,
                        generalMax: 500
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
            servers.push({ server, pool, emailProvider: auth.emailProvider });
            return {
                api: `http://127.0.0.1:${server.address().port}${auth.config.apiPrefix}`,
                emailProvider: auth.emailProvider
            };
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

            const { api } = await start();

            const registeredEmail = `known-${Date.now()}@example.com`;
            const unknownEmail = `missing-${Date.now()}@example.com`;

            const register = await post(api, '/register', registrationBody(registeredEmail));
            assert.equal(register.status, 201, JSON.stringify(register.body));

            const knownForgot = await post(api, '/forgot-password', {
                identifier: registeredEmail,
                channel: 'email',
                method: 'otp'
            });
            const unknownForgot = await post(api, '/forgot-password', {
                identifier: unknownEmail,
                channel: 'email',
                method: 'otp'
            });
            assert.equal(knownForgot.status, 200, JSON.stringify(knownForgot.body));
            assert.equal(unknownForgot.status, 200, JSON.stringify(unknownForgot.body));
            assert.deepEqual(
                Object.keys(knownForgot.body.data).sort(),
                Object.keys(unknownForgot.body.data).sort()
            );
            assert.equal(knownForgot.body.data.message, unknownForgot.body.data.message);
            assert.equal(knownForgot.body.data.accepted, true);
            assert.equal(unknownForgot.body.data.accepted, true);
            assert.ok(knownForgot.body.data.challengeId);
            assert.ok(unknownForgot.body.data.challengeId);
            assert.ok(knownForgot.body.data.destinationMasked);
            assert.equal(knownForgot.body.data.destinationMasked.includes(registeredEmail), false);

            const invalidEmail = await post(api, '/forgot-password', {
                identifier: 'not-an-email',
                channel: 'email',
                method: 'otp'
            });
            assert.equal(invalidEmail.status, 400);

            const unknownVerify = await post(api, '/forgot-password/verify', {
                challengeId: unknownForgot.body.data.challengeId,
                destination: unknownEmail,
                otp: '123456'
            });
            assert.notEqual(unknownVerify.status, 200);

            const registeredOtp = await latestOtp(api, registeredEmail);
            const randomOtp = registeredOtp === '000000' ? '111111' : '000000';
            const wrongVerify = await post(api, '/forgot-password/verify', {
                challengeId: knownForgot.body.data.challengeId,
                destination: registeredEmail,
                otp: randomOtp
            });
            assert.equal(wrongVerify.status, 400, JSON.stringify(wrongVerify.body));
            assert.equal(wrongVerify.body?.data?.resetAuthorization, undefined);

            const lengthOnly = await post(api, '/forgot-password/verify', {
                challengeId: knownForgot.body.data.challengeId,
                destination: registeredEmail,
                otp: '1234'
            });
            assert.notEqual(lengthOnly.status, 200);

            const correctVerify = await post(api, '/forgot-password/verify', {
                challengeId: knownForgot.body.data.challengeId,
                destination: registeredEmail,
                otp: registeredOtp
            });
            assert.equal(correctVerify.status, 200, JSON.stringify(correctVerify.body));
            assert.equal(correctVerify.body.data.verified, true);
            const authorization = correctVerify.body.data.resetAuthorization;
            assert.ok(authorization);
            assert.equal(String(correctVerify.body.data.resetAuthorization).includes(registeredEmail), false);

            const reusedOtp = await post(api, '/forgot-password/verify', {
                challengeId: knownForgot.body.data.challengeId,
                destination: registeredEmail,
                otp: registeredOtp
            });
            assert.notEqual(reusedOtp.status, 200);

            const directReset = await post(api, '/reset-password', {
                destination: registeredEmail,
                otp: registeredOtp,
                newPassword: NEW_PASSWORD,
                confirmPassword: NEW_PASSWORD
            });
            assert.notEqual(directReset.status, 200);

            const weakReset = await post(api, '/reset-password', {
                resetAuthorization: authorization,
                newPassword: 'short',
                confirmPassword: 'short'
            });
            assert.equal(weakReset.status, 400, JSON.stringify(weakReset.body));

            const loginBefore = await post(api, '/login', {
                identifier: registeredEmail,
                password: PASSWORD
            });
            assert.equal(loginBefore.status, 200, JSON.stringify(loginBefore.body));
            const sessionJar = loginBefore.jar;
            const meBefore = await request(api, 'GET', '/me', { jar: sessionJar });
            assert.equal(meBefore.status, 200);

            const policyStillValid = await post(api, '/reset-password', {
                resetAuthorization: authorization,
                newPassword: NEW_PASSWORD,
                confirmPassword: NEW_PASSWORD
            });
            assert.equal(policyStillValid.status, 200, JSON.stringify(policyStillValid.body));
            assert.equal(policyStillValid.body.data.reset, true);

            const meAfter = await request(api, 'GET', '/me', { jar: sessionJar });
            assert.equal(meAfter.status, 401);

            const reusedAuth = await post(api, '/reset-password', {
                resetAuthorization: authorization,
                newPassword: 'CorrectHorse3!',
                confirmPassword: 'CorrectHorse3!'
            });
            assert.notEqual(reusedAuth.status, 200);

            const oldLogin = await post(api, '/login', {
                identifier: registeredEmail,
                password: PASSWORD
            });
            assert.notEqual(oldLogin.status, 200);

            const newLogin = await post(api, '/login', {
                identifier: registeredEmail,
                password: NEW_PASSWORD
            });
            assert.equal(newLogin.status, 200, JSON.stringify(newLogin.body));

            const outbox = await request(
                api,
                'GET',
                `/dev/email-outbox?to=${encodeURIComponent(registeredEmail)}`,
                { headers: { 'x-dev-email-token': DEV_TOKEN } }
            );
            assert.equal(outbox.status, 200, JSON.stringify(outbox.body));
            const messages = outbox.body?.data?.messages || outbox.body?.data || [];
            assert.ok(
                JSON.stringify(messages).toLowerCase().includes('password'),
                'expected a password-change notification in the development outbox'
            );

            const secondEmail = `second-${Date.now()}@example.com`;
            assert.equal((await post(api, '/register', registrationBody(secondEmail))).status, 201);
            const firstForgot = await post(api, '/forgot-password', {
                identifier: registeredEmail,
                channel: 'email',
                method: 'otp'
            });
            await new Promise(resolve => setTimeout(resolve, 1100));
            const secondForgot = await post(api, '/forgot-password', {
                identifier: secondEmail,
                channel: 'email',
                method: 'otp'
            });
            const firstOtp = await latestOtp(api, registeredEmail);
            const secondOtp = await latestOtp(api, secondEmail);
            const crossAccount = await post(api, '/forgot-password/verify', {
                challengeId: firstForgot.body.data.challengeId,
                destination: registeredEmail,
                otp: secondOtp
            });
            assert.notEqual(crossAccount.status, 200);

            const otherPurposeEmail = `purpose-${Date.now()}@example.com`;
            const verifyApi = (await start({
                verification: { requireEmailVerification: true, emailMethod: 'otp' }
            })).api;
            const purposeRegister = await post(verifyApi, '/register', registrationBody(otherPurposeEmail));
            assert.equal(purposeRegister.status, 201, JSON.stringify(purposeRegister.body));
            const verificationOtp = await latestOtp(verifyApi, otherPurposeEmail);
            const purposeForgot = await post(verifyApi, '/forgot-password', {
                identifier: otherPurposeEmail,
                channel: 'email',
                method: 'otp'
            });
            assert.equal(purposeForgot.status, 200, JSON.stringify(purposeForgot.body));
            const wrongPurpose = await post(verifyApi, '/forgot-password/verify', {
                challengeId: purposeForgot.body.data.challengeId,
                destination: otherPurposeEmail,
                otp: verificationOtp
            });
            assert.notEqual(wrongPurpose.status, 200);

            const genericVerify = await post(api, '/otp/verify', {
                challengeId: firstForgot.body.data.challengeId,
                channel: 'email',
                purpose: 'password_reset',
                destination: registeredEmail,
                code: firstOtp
            });
            assert.notEqual(genericVerify.status, 200);

            const expiredEmail = `expired-${Date.now()}@example.com`;
            assert.equal((await post(api, '/register', registrationBody(expiredEmail))).status, 201);
            const expiredForgot = await post(api, '/forgot-password', {
                identifier: expiredEmail,
                channel: 'email',
                method: 'otp'
            });
            const expiredOtp = await latestOtp(api, expiredEmail);
            await admin.query(
                `UPDATE \`${PREFIX}verification_challenges\`
                 SET expires_at = DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 1 MINUTE)
                 WHERE id = ?`,
                [expiredForgot.body.data.challengeId]
            );
            const expiredVerify = await post(api, '/forgot-password/verify', {
                challengeId: expiredForgot.body.data.challengeId,
                destination: expiredEmail,
                otp: expiredOtp
            });
            assert.notEqual(expiredVerify.status, 200);

            const attemptsEmail = `attempts-${Date.now()}@example.com`;
            assert.equal((await post(api, '/register', registrationBody(attemptsEmail))).status, 201);
            const attemptsForgot = await post(api, '/forgot-password', {
                identifier: attemptsEmail,
                channel: 'email',
                method: 'otp'
            });
            const attemptsOtp = await latestOtp(api, attemptsEmail);
            for (let i = 0; i < 5; i += 1) {
                const failed = await post(api, '/forgot-password/verify', {
                    challengeId: attemptsForgot.body.data.challengeId,
                    destination: attemptsEmail,
                    otp: attemptsOtp === '000000' ? '111111' : '000000'
                });
                assert.notEqual(failed.status, 200);
            }
            const locked = await post(api, '/forgot-password/verify', {
                challengeId: attemptsForgot.body.data.challengeId,
                destination: attemptsEmail,
                otp: attemptsOtp
            });
            assert.notEqual(locked.status, 200);

            const resendEmail = `resend-${Date.now()}@example.com`;
            assert.equal((await post(api, '/register', registrationBody(resendEmail))).status, 201);
            const resendForgot = await post(api, '/forgot-password', {
                identifier: resendEmail,
                channel: 'email',
                method: 'otp'
            });
            const firstResendOtp = await latestOtp(api, resendEmail);
            const cooldown = await post(api, '/forgot-password/resend', {
                identifier: resendEmail,
                channel: 'email',
                method: 'otp'
            });
            assert.equal(cooldown.status, 429, JSON.stringify(cooldown.body));
            await new Promise(resolve => setTimeout(resolve, 1100));
            const resent = await post(api, '/forgot-password/resend', {
                identifier: resendEmail,
                channel: 'email',
                method: 'otp'
            });
            assert.equal(resent.status, 200, JSON.stringify(resent.body));
            const secondResendOtp = await latestOtp(api, resendEmail);
            const staleOtp = await post(api, '/forgot-password/verify', {
                challengeId: resent.body.data.challengeId,
                destination: resendEmail,
                otp: firstResendOtp
            });
            assert.notEqual(staleOtp.status, 200);
            const freshOtp = await post(api, '/forgot-password/verify', {
                challengeId: resent.body.data.challengeId,
                destination: resendEmail,
                otp: secondResendOtp
            });
            assert.equal(freshOtp.status, 200, JSON.stringify(freshOtp.body));

            await admin.query(
                `UPDATE \`${PREFIX}password_reset_tokens\`
                 SET expires_at = DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 1 MINUTE)
                 WHERE used_at IS NULL AND invalidated_at IS NULL`
            );
            const expiredAuth = await post(api, '/reset-password', {
                resetAuthorization: freshOtp.body.data.resetAuthorization,
                newPassword: NEW_PASSWORD,
                confirmPassword: NEW_PASSWORD
            });
            assert.notEqual(expiredAuth.status, 200);

            const concurrentEmail = `concurrent-${Date.now()}@example.com`;
            assert.equal((await post(api, '/register', registrationBody(concurrentEmail))).status, 201);
            const concurrentForgot = await post(api, '/forgot-password', {
                identifier: concurrentEmail,
                channel: 'email',
                method: 'otp'
            });
            const concurrentOtp = await latestOtp(api, concurrentEmail);
            const concurrentVerify = await post(api, '/forgot-password/verify', {
                challengeId: concurrentForgot.body.data.challengeId,
                destination: concurrentEmail,
                otp: concurrentOtp
            });
            assert.equal(concurrentVerify.status, 200, JSON.stringify(concurrentVerify.body));
            const concurrentAuth = concurrentVerify.body.data.resetAuthorization;
            const [firstConcurrent, secondConcurrent] = await Promise.all([
                post(api, '/reset-password', {
                    resetAuthorization: concurrentAuth,
                    newPassword: NEW_PASSWORD,
                    confirmPassword: NEW_PASSWORD
                }),
                post(api, '/reset-password', {
                    resetAuthorization: concurrentAuth,
                    newPassword: 'CorrectHorse3!',
                    confirmPassword: 'CorrectHorse3!'
                })
            ]);
            const successes = [firstConcurrent, secondConcurrent].filter(result => result.status === 200);
            assert.equal(successes.length, 1, JSON.stringify({ firstConcurrent, secondConcurrent }));

            const supersededEmail = `supersede-${Date.now()}@example.com`;
            assert.equal((await post(api, '/register', registrationBody(supersededEmail))).status, 201);
            const firstIssueForgot = await post(api, '/forgot-password', {
                identifier: supersededEmail,
                channel: 'email',
                method: 'otp'
            });
            const firstIssueOtp = await latestOtp(api, supersededEmail);
            const firstIssue = await post(api, '/forgot-password/verify', {
                challengeId: firstIssueForgot.body.data.challengeId,
                destination: supersededEmail,
                otp: firstIssueOtp
            });
            assert.equal(firstIssue.status, 200, JSON.stringify(firstIssue.body));
            await new Promise(resolve => setTimeout(resolve, 1100));
            const secondIssueForgot = await post(api, '/forgot-password', {
                identifier: supersededEmail,
                channel: 'email',
                method: 'otp'
            });
            const secondIssueOtp = await latestOtp(api, supersededEmail);
            const secondIssue = await post(api, '/forgot-password/verify', {
                challengeId: secondIssueForgot.body.data.challengeId,
                destination: supersededEmail,
                otp: secondIssueOtp
            });
            assert.equal(secondIssue.status, 200, JSON.stringify(secondIssue.body));
            const supersededReset = await post(api, '/reset-password', {
                resetAuthorization: firstIssue.body.data.resetAuthorization,
                newPassword: NEW_PASSWORD,
                confirmPassword: NEW_PASSWORD
            });
            assert.notEqual(supersededReset.status, 200);
            const currentReset = await post(api, '/reset-password', {
                resetAuthorization: secondIssue.body.data.resetAuthorization,
                newPassword: NEW_PASSWORD,
                confirmPassword: NEW_PASSWORD
            });
            assert.equal(currentReset.status, 200, JSON.stringify(currentReset.body));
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
