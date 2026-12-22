const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    featuresRequireCaptcha,
    resolveCaptchaSetup,
    ensureCaptchaEnvironment
} = require('../../packages/module-cli/src/captcha-setup');

function tempBackend() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-captcha-setup-'));
}

test('captcha is not required when the feature is disabled', () => {
    assert.equal(featuresRequireCaptcha({ login: true, captcha: false }), false);
    const resolved = resolveCaptchaSetup({
        features: { login: true, captcha: false }
    });
    assert.equal(resolved.status, 'not-required');
});

test('reuses existing Turnstile credentials', () => {
    const backendDir = tempBackend();
    try {
        fs.writeFileSync(
            path.join(backendDir, '.env'),
            'NODE_ENV=development\nCAPTCHA_PROVIDER=turnstile\nCAPTCHA_SITE_KEY=site\nCAPTCHA_SECRET_KEY=secret\n'
        );
        const resolved = resolveCaptchaSetup({
            features: { captcha: true },
            backendDir
        });
        assert.equal(resolved.status, 'configured');
        assert.equal(resolved.action, 'preserve');
        assert.equal(resolved.provider, 'turnstile');
    } finally {
        fs.rmSync(backendDir, { recursive: true, force: true });
    }
});

test('writes development test CAPTCHA provider when selected', () => {
    const backendDir = tempBackend();
    try {
        fs.writeFileSync(path.join(backendDir, '.env'), 'NODE_ENV=development\n');
        const written = ensureCaptchaEnvironment({
            features: { captcha: true },
            backendDir,
            captchaProvider: 'test',
            apply: true
        });
        assert.equal(written.changed, true);
        assert.equal(written.provider, 'test');
        const env = fs.readFileSync(path.join(backendDir, '.env'), 'utf8');
        assert.match(env, /CAPTCHA_PROVIDER=test/);
    } finally {
        fs.rmSync(backendDir, { recursive: true, force: true });
    }
});

test('refuses test CAPTCHA provider in production', () => {
    const backendDir = tempBackend();
    try {
        fs.writeFileSync(path.join(backendDir, '.env'), 'NODE_ENV=production\n');
        const resolved = resolveCaptchaSetup({
            features: { captcha: true },
            backendDir,
            captchaProvider: 'test'
        });
        assert.equal(resolved.status, 'blocked');
        assert.equal(resolved.action, 'none');
        const written = ensureCaptchaEnvironment({
            features: { captcha: true },
            backendDir,
            captchaProvider: 'test',
            apply: true
        });
        assert.equal(written.changed, false);
        const env = fs.readFileSync(path.join(backendDir, '.env'), 'utf8');
        assert.doesNotMatch(env, /CAPTCHA_PROVIDER=test/);
    } finally {
        fs.rmSync(backendDir, { recursive: true, force: true });
    }
});

test('reports unconfigured CAPTCHA when no provider is selected', () => {
    const backendDir = tempBackend();
    try {
        fs.writeFileSync(path.join(backendDir, '.env'), 'NODE_ENV=development\n');
        const resolved = resolveCaptchaSetup({
            features: { captcha: true },
            backendDir
        });
        assert.equal(resolved.status, 'unconfigured');
        assert.match(resolved.message, /CAPTCHA is enabled/);
    } finally {
        fs.rmSync(backendDir, { recursive: true, force: true });
    }
});
