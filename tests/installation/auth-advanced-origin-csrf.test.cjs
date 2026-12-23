const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');

async function loadCsrfMiddleware() {
    const file = path.join(
        ROOT,
        'packages/module-registry/registry/auth-advanced/backend/middleware/csrfMiddleware.js'
    );
    return import(pathToFileURL(file).href);
}

function runMiddleware(middleware, req) {
    return new Promise(resolve => {
        let error = null;
        let calledNext = false;

        middleware(req, {}, err => {
            calledNext = true;
            error = err || null;
            resolve({ error, calledNext });
        });
    });
}

test('CSRF middleware allows configured frontend origin and rejects others', async () => {
    const { createCsrfMiddleware } = await loadCsrfMiddleware();

    const middleware = createCsrfMiddleware({
        appUrl: 'http://localhost:5173',
        corsOrigins: ['http://localhost:5173'],
        csrf: { enabled: true, headerName: 'x-csrf-token' },
        cookies: {
            accessCookieName: 'ua_access_token',
            refreshCookieName: 'ua_refresh_token',
            csrfCookieName: 'ua_csrf_token'
        }
    });

    const allowed = await runMiddleware(middleware, {
        method: 'POST',
        headers: {
            origin: 'http://localhost:5173',
            'x-csrf-token': 'abc'
        },
        cookies: { ua_csrf_token: 'abc' }
    });

    assert.equal(allowed.error, null);

    const rejected = await runMiddleware(middleware, {
        method: 'POST',
        headers: {
            origin: 'http://evil.example',
            'x-csrf-token': 'abc'
        },
        cookies: { ua_csrf_token: 'abc' }
    });

    assert.ok(rejected.error);
    assert.equal(rejected.error.statusCode || rejected.error.status, 403);
    assert.match(String(rejected.error.message), /origin is not permitted/i);
});

test('proxy-style POST with wrong APP_URL is rejected; repaired APP_URL succeeds', async () => {
    // Lightweight stand-in for Express CSRF gate used by auth-advanced.
    const { createCsrfMiddleware } = await loadCsrfMiddleware();

    function createServer(appUrl) {
        const middleware = createCsrfMiddleware({
            appUrl,
            corsOrigins: [appUrl],
            csrf: { enabled: true, headerName: 'x-csrf-token' },
            cookies: {
                accessCookieName: 'ua_access_token',
                refreshCookieName: 'ua_refresh_token',
                csrfCookieName: 'ua_csrf_token'
            }
        });

        return http.createServer((req, res) => {
            const chunks = [];
            req.on('data', chunk => chunks.push(chunk));
            req.on('end', () => {
                const fakeReq = {
                    method: req.method,
                    headers: req.headers,
                    cookies: {
                        ua_csrf_token: 'test-token'
                    }
                };

                middleware(fakeReq, res, err => {
                    if (err) {
                        res.statusCode = err.statusCode || err.status || 403;
                        res.setHeader('content-type', 'application/json');
                        res.end(JSON.stringify({
                            error: err.message || 'forbidden'
                        }));
                        return;
                    }

                    res.statusCode = 200;
                    res.setHeader('content-type', 'application/json');
                    res.end(JSON.stringify({ ok: true }));
                });
            });
        });
    }

    async function post(port, origin) {
        return new Promise((resolve, reject) => {
            const req = http.request(
                {
                    hostname: '127.0.0.1',
                    port,
                    path: '/api/v1/auth/register',
                    method: 'POST',
                    headers: {
                        origin,
                        'content-type': 'application/json',
                        'x-csrf-token': 'test-token',
                        'content-length': 2
                    }
                },
                res => {
                    const chunks = [];
                    res.on('data', chunk => chunks.push(chunk));
                    res.on('end', () => {
                        resolve({
                            status: res.statusCode,
                            body: Buffer.concat(chunks).toString('utf8')
                        });
                    });
                }
            );
            req.on('error', reject);
            req.write('{}');
            req.end();
        });
    }

    const wrong = createServer('http://localhost:3000');
    await new Promise(resolve => wrong.listen(0, '127.0.0.1', resolve));
    const wrongPort = wrong.address().port;

    try {
        const denied = await post(wrongPort, 'http://localhost:5173');
        assert.equal(denied.status, 403);
        assert.match(denied.body, /origin is not permitted/i);

        wrong.close();

        const fixed = createServer('http://localhost:5173');
        await new Promise(resolve => fixed.listen(0, '127.0.0.1', resolve));
        const fixedPort = fixed.address().port;

        try {
            const allowed = await post(fixedPort, 'http://localhost:5173');
            assert.equal(allowed.status, 200);
            assert.match(allowed.body, /"ok":true/);

            const foreign = await post(fixedPort, 'http://localhost:9999');
            assert.equal(foreign.status, 403);
        } finally {
            fixed.close();
        }
    } finally {
        try {
            wrong.close();
        } catch {
            // ignore
        }
    }
});

test('generated Express mount never trusts wildcard CORS_ORIGINS', () => {
    const adapter = require(
        '../../packages/module-cli/src/adapters/express-auth-advanced'
    );

    const result = adapter.ensureBackendMount(
        [
            "const express = require('express');",
            'const app = express();',
            'app.listen(5000);'
        ].join('\n'),
        {
            features: { login: true, 'email-login': true, signup: true },
            installAdmin: false
        }
    );

    assert.match(result.source, /CORS_ORIGINS/);
    assert.match(result.source, /value !== '\*'/);
    assert.doesNotMatch(result.source, /corsOrigins:\s*\['\*'/);
});
