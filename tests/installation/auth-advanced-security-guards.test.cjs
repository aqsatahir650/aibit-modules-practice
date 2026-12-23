/**
 * Targeted security guards for advanced auth:
 * - production blocks for development email/OTP endpoints
 * - registration recovery must not overwrite identity without ownership proof
 * - OTP expiry, single-use, and resend cooldown remain enforced
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
const ADV = path.join(
    ROOT,
    'packages/module-registry/registry/auth-advanced'
);

async function load(rel) {
    return import(pathToFileURL(path.join(ADV, rel)).href);
}

function readSource(rel) {
    return fs.readFileSync(path.join(ADV, rel), 'utf8');
}

function extractMethod(source, methodName) {
    const start = source.indexOf('async ' + methodName + '(');
    assert.ok(start >= 0, 'missing method ' + methodName);
    const sigEnd = source.indexOf(') {', start);
    assert.ok(sigEnd >= 0, 'missing signature end for ' + methodName);
    const brace = sigEnd + 2;
    assert.equal(source[brace], '{');
    let depth = 0;
    for (let i = brace; i < source.length; i += 1) {
        const ch = source[i];
        if (ch === '{') depth += 1;
        else if (ch === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(start, i + 1);
        }
    }
    throw new Error('unclosed method ' + methodName);
}

test('advanced auth module version is reported', () => {
    const manifest = JSON.parse(
        fs.readFileSync(path.join(ADV, 'module.json'), 'utf8')
    );
    assert.equal(typeof manifest.version, 'string');
    assert.match(manifest.version, /^\d+\.\d+\.\d+/);
    console.log(`advanced auth module version: ${manifest.version}`);
});

test('development email routes are not mounted in production', async () => {
    const routes = readSource('backend/routes/customerRoutes.js');
    assert.match(routes, /\/dev\/email-outbox/);
    assert.match(routes, /\/dev\/email-otp/);
    assert.match(routes, /isLocalDevelopmentEmailInspectionAllowed\(config\)/);

    const {
        DevEmailController
    } = await load('backend/controllers/DevEmailController.js');
    const {
        createEmailProvider
    } = await load('backend/providers/email/index.js');

    const provider = createEmailProvider({
        provider: 'test',
        nodeEnv: 'development'
    });
    await provider.send({
        to: 'dev@example.com',
        text: 'code 121212',
        otp: '121212'
    });

    const prodCtrl = new DevEmailController({
        emailProvider: provider,
        config: {
            nodeEnv: 'production',
            email: {
                provider: 'test',
                devAccess: true,
                devToken: 'dev-email-token-32chars-min'
            }
        }
    });

    await assert.rejects(
        () => new Promise((resolve, reject) => {
            prodCtrl.listOutbox({ query: {}, headers: {} }, {}, reject);
        }),
        (err) => err.statusCode === 404
    );

    await assert.rejects(
        () => new Promise((resolve, reject) => {
            prodCtrl.latestOtp(
                { query: { to: 'dev@example.com' }, headers: {} },
                {},
                reject
            );
        }),
        (err) => err.statusCode === 404
    );

    const smtpCtrl = new DevEmailController({
        emailProvider: {
            isConfigured: () => true
        },
        config: {
            nodeEnv: 'development',
            email: { provider: 'smtp' }
        }
    });

    await assert.rejects(
        () => new Promise((resolve, reject) => {
            smtpCtrl.latestOtp(
                { query: { to: 'dev@example.com' }, headers: {} },
                {},
                reject
            );
        }),
        (err) => err.statusCode === 404
    );
});

test('registration recovery requires password proof and never overwrites identity', () => {
    const source = readSource('backend/services/AuthService.js');
    const recoverBody = extractMethod(source, '_recoverUnverifiedRegistration');

    assert.match(recoverBody, /verifyPassword\(byEmail\.password_hash, password\)/);
    assert.match(recoverBody, /passwordChanged: false/);
    assert.match(recoverBody, /identityChanged: false/);
    assert.doesNotMatch(recoverBody, /passwordHash/);
    assert.doesNotMatch(recoverBody, /updatePassword/);
    assert.doesNotMatch(recoverBody, /assignRole/);
    assert.match(
        recoverBody,
        /byEmail\.username_normalized !== usernameNormalized/
    );
    assert.match(recoverBody, /byEmail\.phone_e164 !== phoneE164/);
    assert.match(recoverBody, /byUsername\.id !== byEmail\.id/);
    assert.match(recoverBody, /byPhone\.id !== byEmail\.id/);
});

test('OTP service enforces expiry, single-use consumption, and resend cooldown', () => {
    const source = readSource('backend/services/OtpService.js');

    assert.match(source, /OTP_COOLDOWN/);
    assert.match(source, /resend_available_at/);
    assert.match(source, /resendCooldownSeconds/);
    assert.match(source, /OTP_EXPIRED/);
    assert.match(source, /expires_at/);
    assert.match(source, /ttlSeconds/);
    assert.match(source, /consumeChallengeAtomic/);
    assert.match(source, /already been used/);
    assert.match(source, /OTP_MAX_ATTEMPTS/);
    assert.match(source, /maxAttempts/);
    assert.match(source, /consumed_at/);
    assert.match(source, /invalidated_at/);

    const defaults = readSource('backend/config/defaults.js');
    assert.match(defaults, /ttlSeconds:\s*5\s*\*\s*60/);
    assert.match(defaults, /resendCooldownSeconds:\s*60/);
    assert.match(defaults, /maxAttempts:\s*5/);
});

test('customer OTP routes retain dedicated rate limiters', () => {
    const routes = readSource('backend/routes/customerRoutes.js');
    assert.match(routes, /rateLimiters\.otp/);
    assert.match(routes, /\/otp\/send/);
    assert.match(routes, /\/otp\/resend/);
    assert.match(routes, /\/verify-email\/resend/);
    assert.match(routes, /\/forgot-password/);
});
