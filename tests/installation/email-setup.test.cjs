const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    featuresRequireEmail,
    hasValidSmtpConfig,
    resolveEmailSetup,
    ensureEmailEnvironment
} = require('../../packages/module-cli/src/email-setup');

function tempBackend() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-email-setup-'));
}

test('detects features that require email delivery', () => {
    const need = featuresRequireEmail({
        login: true,
        'email-verification': true,
        'forgot-password': true
    });

    assert.equal(need.required, true);
    assert.ok(need.features.includes('email-verification'));
    assert.ok(need.features.includes('forgot-password'));
});

test('reuses SMTP configuration that uses SMTP_FROM_EMAIL', () => {
    const backendDir = tempBackend();

    try {
        fs.writeFileSync(
            path.join(backendDir, '.env'),
            'SMTP_HOST=smtp.example.com\nSMTP_FROM_EMAIL=auth@example.com\n'
        );

        const resolved = resolveEmailSetup({
            features: { 'email-verification': true, 'email-otp': true },
            backendDir
        });

        assert.equal(resolved.status, 'configured');
        assert.equal(resolved.action, 'preserve');
        assert.equal(resolved.provider, 'smtp');
        assert.ok(hasValidSmtpConfig({
            SMTP_HOST: 'smtp.example.com',
            SMTP_FROM_EMAIL: 'auth@example.com'
        }));
    } finally {
        fs.rmSync(backendDir, { recursive: true, force: true });
    }
});

test('reuses valid existing SMTP configuration', () => {
    const backendDir = tempBackend();

    try {
        fs.writeFileSync(
            path.join(backendDir, '.env'),
            'SMTP_HOST=smtp.example.com\nSMTP_FROM_ADDRESS=auth@example.com\n'
        );

        const resolved = resolveEmailSetup({
            features: { 'email-verification': true, 'email-otp': true },
            backendDir
        });

        assert.equal(resolved.status, 'configured');
        assert.equal(resolved.action, 'preserve');
        assert.equal(resolved.provider, 'smtp');
        assert.ok(hasValidSmtpConfig({
            SMTP_HOST: 'smtp.example.com',
            SMTP_FROM_ADDRESS: 'auth@example.com'
        }));
    } finally {
        fs.rmSync(backendDir, { recursive: true, force: true });
    }
});

test('writes development test provider when explicitly selected', () => {
    const backendDir = tempBackend();

    try {
        fs.writeFileSync(path.join(backendDir, '.env'), 'NODE_ENV=development\n');

        const written = ensureEmailEnvironment({
            features: {
                'email-verification': true,
                'forgot-password': true
            },
            backendDir,
            emailProvider: 'test',
            apply: true
        });

        assert.equal(written.changed, true);
        assert.equal(written.provider, 'test');

        const env = fs.readFileSync(path.join(backendDir, '.env'), 'utf8');
        assert.match(env, /EMAIL_PROVIDER=test/);
        assert.match(env, /SMTP_FROM_ADDRESS=/);
        assert.match(env, /AUTH_DEV_EMAIL_ACCESS=true/);
        assert.match(env, /AUTH_DEV_EMAIL_TOKEN=[0-9a-f]{64}/);
    } finally {
        fs.rmSync(backendDir, { recursive: true, force: true });
    }
});

test('refuses test email provider in production', () => {
    const backendDir = tempBackend();

    try {
        fs.writeFileSync(path.join(backendDir, '.env'), 'NODE_ENV=production\n');

        const resolved = resolveEmailSetup({
            features: { 'email-verification': true },
            backendDir,
            emailProvider: 'test'
        });

        assert.equal(resolved.status, 'blocked');
        assert.equal(resolved.action, 'none');
    } finally {
        fs.rmSync(backendDir, { recursive: true, force: true });
    }
});

test('reports unconfigured email when SMTP is missing', () => {
    const backendDir = tempBackend();

    try {
        fs.writeFileSync(path.join(backendDir, '.env'), '');

        const resolved = resolveEmailSetup({
            features: { 'email-otp': true, 'forgot-password': true },
            backendDir
        });

        assert.equal(resolved.status, 'unconfigured');
        assert.match(resolved.message, /Email delivery is required/);
    } finally {
        fs.rmSync(backendDir, { recursive: true, force: true });
    }
});
