const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');

async function load(rel) {
    return import(
        pathToFileURL(
            path.join(
                ROOT,
                'packages/module-registry/registry/auth-advanced',
                rel
            )
        ).href
    );
}

test('test email provider stores OTP and is blocked in production', async () => {
    const {
        createEmailProvider
    } = await load('backend/providers/email/index.js');

    const provider = createEmailProvider({
        provider: 'test',
        nodeEnv: 'development'
    });

    await provider.send({
        to: 'user@example.com',
        subject: 'Verify',
        text: 'Your verification code is 424242',
        purpose: 'email_verification',
        otp: '424242'
    });

    const [latest] = provider.getOutbox({ to: 'user@example.com' });
    assert.equal(latest.otp, '424242');

    assert.throws(
        () => createEmailProvider({ provider: 'test', nodeEnv: 'production' }),
        /never be enabled in production/
    );
});

test('dev email controller returns OTP and rejects production', async () => {
    const {
        createEmailProvider
    } = await load('backend/providers/email/index.js');
    const {
        DevEmailController
    } = await load('backend/controllers/DevEmailController.js');

    const emailProvider = createEmailProvider({
        provider: 'test',
        nodeEnv: 'development'
    });

    await emailProvider.send({
        to: 'retry@example.com',
        text: 'OTP 998877',
        otp: '998877',
        purpose: 'email_verification'
    });

    const controller = new DevEmailController({
        emailProvider,
        config: {
            nodeEnv: 'development',
            email: {
                provider: 'test',
                devAccess: true,
                devToken: 'dev-email-token-32chars-min'
            }
        }
    });

    const ok = await new Promise((resolve, reject) => {
        const res = {
            statusCode: 200,
            body: null,
            json(payload) {
                this.body = payload;
                resolve(payload);
            }
        };
        controller.latestOtp(
            {
                query: { to: 'retry@example.com' },
                headers: { 'x-dev-email-token': 'dev-email-token-32chars-min' }
            },
            res,
            reject
        );
    });

    assert.equal(ok.data.otp, '998877');
    assert.equal(ok.data.developmentOnly, true);

    const prodController = new DevEmailController({
        emailProvider,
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
            prodController.listOutbox(
                { query: {}, headers: { 'x-dev-email-token': 'dev-email-token-32chars-min' } },
                {},
                reject
            );
        }),
        /Not found/
    );
});

test('dev email outbox HTTP endpoint serves captured messages', async () => {
    const {
        createEmailProvider
    } = await load('backend/providers/email/index.js');
    const {
        DevEmailController
    } = await load('backend/controllers/DevEmailController.js');

    const emailProvider = createEmailProvider({
        provider: 'test',
        nodeEnv: 'development'
    });
    await emailProvider.send({
        to: 'vite@example.com',
        subject: 'Reset',
        text: 'Use 112233',
        otp: '112233',
        purpose: 'password_reset'
    });

    const controller = new DevEmailController({
        emailProvider,
        config: {
            nodeEnv: 'development',
            email: {
                provider: 'test',
                devAccess: true,
                devToken: 'dev-email-token-32chars-min'
            }
        }
    });

    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        const fakeReq = {
            query: Object.fromEntries(url.searchParams),
            headers: req.headers
        };
        const fakeRes = {
            statusCode: 200,
            json(payload) {
                res.statusCode = this.statusCode;
                res.setHeader('content-type', 'application/json');
                res.end(JSON.stringify(payload));
            }
        };

        if (url.pathname === '/dev/email-otp') {
            controller.latestOtp(fakeReq, fakeRes, err => {
                res.statusCode = err.statusCode || 500;
                res.end(JSON.stringify({ error: err.message }));
            });
            return;
        }

        controller.listOutbox(fakeReq, fakeRes, err => {
            res.statusCode = err.statusCode || 500;
            res.end(JSON.stringify({ error: err.message }));
        });
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
        const otpRes = await fetch(
            `http://127.0.0.1:${port}/dev/email-otp?to=vite@example.com`,
            { headers: { 'x-dev-email-token': 'dev-email-token-32chars-min' } }
        );
        assert.equal(otpRes.status, 200);
        const otpJson = await otpRes.json();
        assert.equal(otpJson.data.otp, '112233');

        const listRes = await fetch(
            `http://127.0.0.1:${port}/dev/email-outbox?to=vite@example.com`,
            { headers: { 'x-dev-email-token': 'dev-email-token-32chars-min' } }
        );
        assert.equal(listRes.status, 200);
        const listJson = await listRes.json();
        assert.equal(listJson.data.count, 1);
        assert.equal(listJson.data.messages[0].purpose, 'password_reset');
    } finally {
        server.close();
    }
});

test('customer router source mounts development email routes', () => {
    const fs = require('node:fs');
    const source = fs.readFileSync(
        path.join(
            ROOT,
            'packages/module-registry/registry/auth-advanced/backend/routes/customerRoutes.js'
        ),
        'utf8'
    );

    assert.match(source, /\/dev\/email-outbox/);
    assert.match(source, /\/dev\/email-otp/);
    assert.match(source, /isLocalDevelopmentEmailInspectionAllowed\(config\)/);
});

test('AuthService source recovers unverified accounts and reports email delivery', () => {
    const fs = require('node:fs');
    const source = fs.readFileSync(
        path.join(
            ROOT,
            'packages/module-registry/registry/auth-advanced/backend/services/AuthService.js'
        ),
        'utf8'
    );

    assert.match(source, /_recoverUnverifiedRegistration/);
    assert.match(source, /_deliverRegistrationVerification/);
    assert.match(source, /emailDelivery/);
    assert.match(source, /recovered: true/);
    assert.match(source, /status: 'failed'/);
    assert.match(source, /status: 'unconfigured'/);
    assert.doesNotMatch(
        source,
        /sendEmailVerification\(user, modePref, req\)\.catch\(\(\) => null\)/
    );
});
