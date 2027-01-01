const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
const BACKEND = path.join(
    ROOT,
    'packages/module-registry/registry/auth-advanced/backend'
);
const TOKEN = 'dev-email-token-32chars-min';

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

function listen(server) {
    return new Promise(resolve => {
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
}

function close(server) {
    return new Promise(resolve => server.close(resolve));
}

async function request(port, urlPath, headers = {}) {
    const response = await fetch(`http://127.0.0.1:${port}${urlPath}`, { headers });
    const text = await response.text();
    let body = null;
    try {
        body = JSON.parse(text);
    } catch {
        body = text;
    }
    return { status: response.status, body };
}

function createRewriteProxy(backendPort) {
    const server = http.createServer((req, res) => {
        const upstream = http.request(
            {
                hostname: '127.0.0.1',
                port: backendPort,
                path: req.url,
                method: req.method,
                headers: {
                    ...req.headers,
                    host: `127.0.0.1:${backendPort}`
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
        req.pipe(upstream);
    });
    return listen(server).then(port => ({ server, port }));
}

async function startBackend(config) {
    const dependencyRoot = findDependencyRoot();
    if (!dependencyRoot) {
        return null;
    }

    const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-dev-email-auth-'));
    const staged = path.join(staging, 'modules', 'auth-advanced');
    fs.cpSync(BACKEND, staged, { recursive: true });
    fs.symlinkSync(dependencyRoot, path.join(staging, 'node_modules'), 'junction');

    const { createAuthModule } = await import(
        pathToFileURL(path.join(staged, 'index.js')).href
    );
    const { createEmailProvider } = await import(
        pathToFileURL(path.join(staged, 'providers/email/index.js')).href
    );
    const express = (await import(
        pathToFileURL(require.resolve('express', { paths: [dependencyRoot] })).href
    )).default;

    const emailProvider = createEmailProvider({
        provider: 'test',
        nodeEnv: config.nodeEnv || 'development'
    });

    const auth = createAuthModule({
        pool: null,
        emailProvider,
        config: {
            csrf: { enabled: false },
            appUrl: 'http://localhost:5173',
            ...config
        }
    });

    await emailProvider.send({
        to: 'dev@example.com',
        subject: 'Verify',
        text: 'Your verification code is 424242',
        purpose: 'email_verification',
        otp: '424242'
    });

    const app = express();
    app.use(auth.config.apiPrefix, auth.customerRouter);
    const server = await new Promise(resolve => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });

    return {
        auth,
        server,
        port: server.address().port,
        prefix: auth.config.apiPrefix,
        cleanup() {
            fs.rmSync(staging, { recursive: true, force: true });
        }
    };
}

const dependencyRoot = findDependencyRoot();

test(
    'unauthorized development email HTTP requests are rejected',
    {
        skip: dependencyRoot
            ? false
            : 'backend npm dependencies are not installed'
    },
    async () => {
        const open = await startBackend({
            nodeEnv: 'development',
            email: { provider: 'test' }
        });

        try {
            const noAuth = await request(
                open.port,
                `${open.prefix}/dev/email-otp?to=dev@example.com`
            );
            assert.equal(noAuth.status, 404);

            const outbox = await request(
                open.port,
                `${open.prefix}/dev/email-outbox`
            );
            assert.equal(outbox.status, 404);
        } finally {
            await close(open.server);
            open.cleanup();
        }

        const stagingEnv = await startBackend({
            nodeEnv: 'staging',
            email: {
                provider: 'test',
                devAccess: true,
                devToken: TOKEN
            }
        });

        try {
            const denied = await request(
                stagingEnv.port,
                `${stagingEnv.prefix}/dev/email-otp?to=dev@example.com`,
                { 'x-dev-email-token': TOKEN }
            );
            assert.equal(denied.status, 404);
        } finally {
            await close(stagingEnv.server);
            stagingEnv.cleanup();
        }

        const authorized = await startBackend({
            nodeEnv: 'development',
            email: {
                provider: 'test',
                devAccess: true,
                devToken: TOKEN
            }
        });

        try {
            const missingToken = await request(
                authorized.port,
                `${authorized.prefix}/dev/email-otp?to=dev@example.com`
            );
            assert.equal(missingToken.status, 401);

            const wrongToken = await request(
                authorized.port,
                `${authorized.prefix}/dev/email-outbox?to=dev@example.com`,
                { 'x-dev-email-token': 'wrong-token-value-not-valid' }
            );
            assert.equal(wrongToken.status, 401);

            const ok = await request(
                authorized.port,
                `${authorized.prefix}/dev/email-otp?to=dev@example.com`,
                { 'x-dev-email-token': TOKEN }
            );
            assert.equal(ok.status, 200);
            assert.equal(ok.body.data.otp, '424242');
        } finally {
            await close(authorized.server);
            authorized.cleanup();
        }
    }
);

test(
    'Vite proxy rejects unauthorized development email requests',
    {
        skip: dependencyRoot
            ? false
            : 'backend npm dependencies are not installed'
    },
    async () => {
        const backend = await startBackend({
            nodeEnv: 'development',
            email: {
                provider: 'test',
                devAccess: true,
                devToken: TOKEN
            }
        });

        const viteRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-vite-proxy-'));
        fs.writeFileSync(
            path.join(viteRoot, 'index.html'),
            '<!doctype html><title>proxy</title>\n',
            'utf8'
        );

        const { createServer } = await import('vite');
        const vite = await createServer({
            configFile: false,
            root: viteRoot,
            server: {
                host: '127.0.0.1',
                port: 0,
                strictPort: false,
                proxy: {
                    '/api': {
                        target: `http://127.0.0.1:${backend.port}`,
                        changeOrigin: true
                    }
                }
            }
        });
        await vite.listen();
        const vitePort = vite.httpServer.address().port;

        try {
            const denied = await request(
                vitePort,
                `${backend.prefix}/dev/email-otp?to=dev@example.com`
            );
            assert.equal(denied.status, 401);

            const allowed = await request(
                vitePort,
                `${backend.prefix}/dev/email-otp?to=dev@example.com`,
                { 'x-dev-email-token': TOKEN }
            );
            assert.equal(allowed.status, 200);
            assert.equal(allowed.body.data.otp, '424242');
        } finally {
            await vite.close();
            await close(backend.server);
            backend.cleanup();
            fs.rmSync(viteRoot, { recursive: true, force: true });
        }
    }
);

test(
    'Next.js rewrite proxy rejects unauthorized development email requests',
    {
        skip: dependencyRoot
            ? false
            : 'backend npm dependencies are not installed'
    },
    async () => {
        const backend = await startBackend({
            nodeEnv: 'development',
            email: {
                provider: 'test',
                devAccess: true,
                devToken: TOKEN
            }
        });
        const proxy = await createRewriteProxy(backend.port);

        try {
            const denied = await request(
                proxy.port,
                `${backend.prefix}/dev/email-outbox?to=dev@example.com`
            );
            assert.equal(denied.status, 401);

            const allowed = await request(
                proxy.port,
                `${backend.prefix}/dev/email-outbox?to=dev@example.com`,
                { authorization: `Bearer ${TOKEN}` }
            );
            assert.equal(allowed.status, 200);
            assert.equal(allowed.body.data.count, 1);
        } finally {
            await close(proxy.server);
            await close(backend.server);
            backend.cleanup();
        }
    }
);
