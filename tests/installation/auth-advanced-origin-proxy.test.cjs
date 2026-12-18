/**
 * Verifies trusted-origin behaviour for POSTs that arrive through a
 * same-origin frontend proxy (Vite / Next style) with a browser Origin.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');

async function loadCsrf() {
    const file = path.join(
        ROOT,
        'packages/module-registry/registry/auth-advanced/backend/middleware/csrfMiddleware.js'
    );
    return import(pathToFileURL(file).href);
}

function listen(server) {
    return new Promise(resolve => {
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
}

function request(port, method, urlPath, { origin, headers = {}, body = '' } = {}) {
    return new Promise((resolve, reject) => {
        const payload = body || '';
        const req = http.request(
            {
                hostname: '127.0.0.1',
                port,
                path: urlPath,
                method,
                headers: {
                    ...(origin ? { origin } : {}),
                    ...headers,
                    'content-length': Buffer.byteLength(payload)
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
        if (payload) {
            req.write(payload);
        }
        req.end();
    });
}

async function createBackend(appUrl) {
    const { createCsrfMiddleware } = await loadCsrf();
    const csrf = createCsrfMiddleware({
        appUrl,
        corsOrigins: [appUrl],
        csrf: { enabled: true, headerName: 'x-csrf-token' },
        cookies: {
            accessCookieName: 'ua_access_token',
            refreshCookieName: 'ua_refresh_token',
            csrfCookieName: 'ua_csrf_token'
        }
    });

    const server = http.createServer((req, res) => {
        if (req.method === 'GET' && req.url === '/api/v1/auth/csrf') {
            res.statusCode = 200;
            res.setHeader('set-cookie', 'ua_csrf_token=proxy-token; Path=/');
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ data: { csrfToken: 'proxy-token' } }));
            return;
        }

        const fakeReq = {
            method: req.method,
            headers: req.headers,
            cookies: { ua_csrf_token: 'proxy-token' }
        };

        csrf(fakeReq, res, err => {
            if (err) {
                res.statusCode = err.statusCode || 403;
                res.setHeader('content-type', 'application/json');
                res.end(JSON.stringify({ error: err.message }));
                return;
            }

            res.statusCode = 200;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({
                ok: true,
                route: req.url,
                origin: req.headers.origin || null
            }));
        });
    });

    const port = await listen(server);
    return { server, port };
}

function createFrontendProxy(backendPort, frontendOriginHost = '127.0.0.1') {
    const server = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => {
            const payload = Buffer.concat(chunks);
            const upstream = http.request(
                {
                    hostname: '127.0.0.1',
                    port: backendPort,
                    path: req.url,
                    method: req.method,
                    headers: {
                        ...req.headers,
                        host: `127.0.0.1:${backendPort}`,
                        // Browsers send the frontend origin through the proxy.
                        origin: req.headers.origin || `http://${frontendOriginHost}`
                    }
                },
                upRes => {
                    res.writeHead(upRes.statusCode, upRes.headers);
                    upRes.pipe(res);
                }
            );
            upstream.on('error', error => {
                res.statusCode = 502;
                res.end(String(error));
            });
            if (payload.length) {
                upstream.write(payload);
            }
            upstream.end();
        });
    });

    return listen(server).then(port => ({ server, port }));
}

test('Vite-style proxy POSTs succeed only for configured frontend origin', async () => {
    const frontendOrigin = 'http://localhost:5173';
    const backend = await createBackend(frontendOrigin);
    const proxy = await createFrontendProxy(backend.port);

    try {
        const csrf = await request(proxy.port, 'GET', '/api/v1/auth/csrf', {
            origin: frontendOrigin
        });
        assert.equal(csrf.status, 200);

        for (const route of [
            '/api/v1/auth/register',
            '/api/v1/auth/login',
            '/api/v1/auth/forgot-password'
        ]) {
            const ok = await request(proxy.port, 'POST', route, {
                origin: frontendOrigin,
                headers: {
                    'content-type': 'application/json',
                    'x-csrf-token': 'proxy-token'
                },
                body: '{}'
            });
            assert.equal(ok.status, 200, `${route} should pass: ${ok.body}`);
        }

        const denied = await request(proxy.port, 'POST', '/api/v1/auth/register', {
            origin: 'http://localhost:9999',
            headers: {
                'content-type': 'application/json',
                'x-csrf-token': 'proxy-token'
            },
            body: '{}'
        });
        assert.equal(denied.status, 403);
        assert.match(denied.body, /origin is not permitted/i);
    } finally {
        proxy.server.close();
        backend.server.close();
    }
});

test('Next-style proxy POSTs succeed for localhost:3000 APP_URL', async () => {
    const frontendOrigin = 'http://localhost:3000';
    const backend = await createBackend(frontendOrigin);
    const proxy = await createFrontendProxy(backend.port);

    try {
        const ok = await request(proxy.port, 'POST', '/api/v1/auth/login', {
            origin: frontendOrigin,
            headers: {
                'content-type': 'application/json',
                'x-csrf-token': 'proxy-token'
            },
            body: '{}'
        });
        assert.equal(ok.status, 200);

        const denied = await request(proxy.port, 'POST', '/api/v1/auth/login', {
            origin: 'https://attacker.example',
            headers: {
                'content-type': 'application/json',
                'x-csrf-token': 'proxy-token'
            },
            body: '{}'
        });
        assert.equal(denied.status, 403);
    } finally {
        proxy.server.close();
        backend.server.close();
    }
});
