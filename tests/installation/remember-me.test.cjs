const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const {
    ensureBackendMount
} = require('../../packages/module-cli/src/adapters/express-auth');

const {
    applyEnableFeature,
    planEnableFeature
} = require('../../packages/module-cli/src/feature-lifecycle');

const {
    installSource
} = require('../../packages/module-cli/src/source-installer');

const {
    applyApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

const {
    loadRegistry,
    loadModule
} = require('../../packages/module-cli/src/source-registry');

const DEFAULT_SESSION_MAX_AGE = 8 * 60 * 60 * 1000;
const DEFAULT_REMEMBER_ME_MAX_AGE =
    30 * 24 * 60 * 60 * 1000;
const MIN_REMEMBER_ME_MAX_AGE = 24 * 60 * 60 * 1000;
const MAX_REMEMBER_ME_MAX_AGE =
    90 * 24 * 60 * 60 * 1000;

function clampRememberMeMaxAge(value) {
    const numeric = Number(value);
    if (!Number.isSafeInteger(numeric)) {
        return DEFAULT_REMEMBER_ME_MAX_AGE;
    }
    return Math.min(
        MAX_REMEMBER_ME_MAX_AGE,
        Math.max(MIN_REMEMBER_ME_MAX_AGE, numeric)
    );
}

function resolveLoginSessionMaxAge({
    rememberMeRequested = false,
    rememberMeEnabled = false,
    sessionMaxAge = DEFAULT_SESSION_MAX_AGE,
    rememberMeMaxAge = DEFAULT_REMEMBER_ME_MAX_AGE
} = {}) {
    if (
        !rememberMeEnabled ||
        rememberMeRequested !== true
    ) {
        return sessionMaxAge;
    }
    return clampRememberMeMaxAge(rememberMeMaxAge);
}

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);
const AUTH_BACKEND = path.join(
    REGISTRY,
    'auth',
    'backend'
);
const MIGRATIONS = path.join(
    REGISTRY,
    'auth',
    'migrations'
);

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function createProject() {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-remember-me-')
    );

    const frontend = path.join(root, 'frontend');
    const backend = path.join(root, 'backend');

    fs.mkdirSync(path.join(frontend, 'src'), {
        recursive: true
    });
    fs.mkdirSync(path.join(backend, 'src'), {
        recursive: true
    });

    write(
        path.join(frontend, 'package.json'),
        JSON.stringify({
            name: 'frontend',
            dependencies: {
                react: '19.0.0',
                vite: '6.0.0'
            }
        })
    );

    write(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            private: true,
            type: 'commonjs',
            main: 'src/index.js'
        })
    );

    write(
        path.join(frontend, 'src', 'main.jsx'),
        `import React from 'react';\n` +
        `import { createRoot } from 'react-dom/client';\n` +
        `import App from './App.jsx';\n` +
        `createRoot(document.getElementById('root'))` +
        `.render(<App />);\n`
    );

    write(
        path.join(frontend, 'src', 'App.jsx'),
        `export default function App() {\n` +
        `  return <div>Home</div>;\n` +
        `}\n`
    );

    write(
        path.join(frontend, 'vite.config.js'),
        `import { defineConfig } from 'vite';\n` +
        `export default defineConfig({});\n`
    );

    write(
        path.join(backend, 'src', 'index.js'),
        `const express = require('express');\n` +
        `const app = express();\n` +
        `app.use(express.json());\n` +
        `const db = {};\n` +
        `app.listen(5055);\n`
    );

    return {
        root,
        frontendDir: frontend,
        backendDir: backend,
        frontend: { directory: frontend },
        backend: { directory: backend }
    };
}

function parseSessionLifetime(setCookie = []) {

    for (const entry of setCookie) {

        if (!/^aibit\.sid=/i.test(entry)) {
            continue;
        }

        const maxAge = entry.match(
            /Max-Age=(\d+)/i
        );

        if (maxAge) {
            return {
                maxAgeSeconds: Number(maxAge[1]),
                raw: entry
            };
        }

        const expires = entry.match(
            /Expires=([^;]+)/i
        );

        if (expires) {
            const expiresAt = Date.parse(
                expires[1]
            );

            if (!Number.isNaN(expiresAt)) {
                return {
                    maxAgeSeconds: Math.round(
                        (expiresAt - Date.now()) /
                        1000
                    ),
                    raw: entry
                };
            }
        }

        return {
            maxAgeSeconds: null,
            raw: entry
        };
    }

    return null;
}

function requestJson(
    port,
    method,
    urlPath,
    body,
    headers = {}
) {

    return new Promise((resolve, reject) => {

        const payload = body === undefined
            ? null
            : JSON.stringify(body);

        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: urlPath,
            method,
            headers: {
                'content-type': 'application/json',
                ...(
                    payload
                        ? {
                            'content-length':
                                Buffer.byteLength(payload)
                        }
                        : {}
                ),
                ...headers
            }
        }, res => {

            const chunks = [];

            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => {
                resolve({
                    status: res.statusCode,
                    headers: res.headers,
                    body: Buffer.concat(chunks)
                        .toString('utf8')
                });
            });
        });

        req.on('error', reject);

        if (payload) {
            req.write(payload);
        }

        req.end();
    });
}

test('session lifetime helpers bound remember-me values', () => {

    assert.equal(
        resolveLoginSessionMaxAge({
            rememberMeRequested: true,
            rememberMeEnabled: false
        }),
        DEFAULT_SESSION_MAX_AGE
    );

    assert.equal(
        resolveLoginSessionMaxAge({
            rememberMeRequested: true,
            rememberMeEnabled: true
        }),
        DEFAULT_REMEMBER_ME_MAX_AGE
    );

    assert.equal(
        resolveLoginSessionMaxAge({
            rememberMeRequested: false,
            rememberMeEnabled: true
        }),
        DEFAULT_SESSION_MAX_AGE
    );

    assert.equal(
        resolveLoginSessionMaxAge({
            rememberMeRequested: true,
            rememberMeEnabled: true,
            rememberMeMaxAge: 1
        }),
        MIN_REMEMBER_ME_MAX_AGE
    );

    assert.equal(
        resolveLoginSessionMaxAge({
            rememberMeRequested: true,
            rememberMeEnabled: true,
            rememberMeMaxAge:
                200 * 24 * 60 * 60 * 1000
        }),
        MAX_REMEMBER_ME_MAX_AGE
    );
});

test('fresh install keeps remember-me off by default', () => {

    const registry = loadRegistry(REGISTRY);
    const moduleData = loadModule(registry, 'auth');
    const project = createProject();

    installSource(moduleData, project, {
        features: {
            login: true,
            signup: true,
            'remember-me': false
        }
    });

    applyApplicationIntegration('auth', project, {
        apply: true,
        features: {
            login: true,
            signup: true,
            'remember-me': false
        }
    });

    const rememberField = path.join(
        project.frontendDir,
        'src',
        'modules',
        'auth',
        'components',
        'RememberMeField.jsx'
    );

    assert.equal(fs.existsSync(rememberField), false);

    const config = fs.readFileSync(
        path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth',
            'config',
            'auth.config.js'
        ),
        'utf8'
    );

    assert.match(config, /rememberMeEnabled:\s*false/);

    const barrel = fs.readFileSync(
        path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth',
            'index.js'
        ),
        'utf8'
    );

    assert.doesNotMatch(barrel, /RememberMeField/);

    const entry = fs.readFileSync(
        path.join(
            project.backendDir,
            'src',
            'index.js'
        ),
        'utf8'
    );

    assert.match(
        entry,
        /['"]remember-me['"]\s*:\s*false/
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('feature enable installs remember-me without reinstalling auth', async () => {

    const registry = loadRegistry(REGISTRY);
    const moduleData = loadModule(registry, 'auth');
    const project = createProject();

    installSource(moduleData, project, {
        features: {
            login: true,
            signup: true,
            'remember-me': false
        }
    });

    applyApplicationIntegration('auth', project, {
        apply: true,
        features: {
            login: true,
            signup: true,
            'remember-me': false
        }
    });

    const planned = planEnableFeature(
        moduleData,
        project,
        'remember-me'
    );

    assert.equal(planned.alreadyEnabled, false);
    assert.ok(
        planned.filesToAdd.some(file =>
            file.path.includes('RememberMeField.jsx')
        )
    );

    const result = await applyEnableFeature(
        moduleData,
        project,
        'remember-me',
        { apply: true }
    );

    assert.equal(result.complete, true);
    assert.equal(result.status, 'enabled');

    assert.ok(
        fs.existsSync(
            path.join(
                project.frontendDir,
                'src',
                'modules',
                'auth',
                'components',
                'RememberMeField.jsx'
            )
        )
    );

    const config = fs.readFileSync(
        path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth',
            'config',
            'auth.config.js'
        ),
        'utf8'
    );

    assert.match(config, /rememberMeEnabled:\s*true/);

    const entry = fs.readFileSync(
        path.join(
            project.backendDir,
            'src',
            'index.js'
        ),
        'utf8'
    );

    assert.match(
        entry,
        /['"]remember-me['"]\s*:\s*true/
    );

    const barrel = fs.readFileSync(
        path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth',
            'index.js'
        ),
        'utf8'
    );

    assert.match(barrel, /RememberMeField/);

    const again = await applyEnableFeature(
        moduleData,
        project,
        'remember-me',
        { apply: true }
    );

    assert.equal(again.alreadyEnabled, true);
    assert.equal(again.complete, true);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test(
    'HTTP remember-me respects feature flag and cookie max-age',
    {
        timeout: 120000
    },
    async t => {

        if (
            !process.env.AIBIT_TEST_DB_NAME &&
            process.env.AIBIT_ALLOW_HTTP_DB_TESTS !== '1'
        ) {
            t.skip(
                'Set AIBIT_TEST_DB_NAME to run remember-me HTTP verification.'
            );
            return;
        }

        let mysql2;

        try {
            mysql2 = require('mysql2/promise');
        } catch {
            t.skip('mysql2 required');
            return;
        }

        const dbName =
            `aibit_remember_${Date.now().toString(36)}`;

        const admin = await mysql2.createConnection({
            host: process.env.DB_HOST || '127.0.0.1',
            port: Number(process.env.DB_PORT || 3306),
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            multipleStatements: true
        });

        try {
            await admin.query(
                `DROP DATABASE IF EXISTS \`${dbName}\``
            );
            await admin.query(
                `CREATE DATABASE \`${dbName}\``
            );
            await admin.changeUser({ database: dbName });

            for (const name of fs.readdirSync(MIGRATIONS)
                .filter(item => item.endsWith('.sql'))
                .sort()
            ) {
                await admin.query(
                    fs.readFileSync(
                        path.join(MIGRATIONS, name),
                        'utf8'
                    )
                );
            }

        } finally {
            await admin.end();
        }

        const backendDir = fs.mkdtempSync(
            path.join(os.tmpdir(), 'aibit-remember-http-')
        );

        write(
            path.join(backendDir, 'package.json'),
            JSON.stringify({
                name: 'remember-http',
                private: true,
                type: 'commonjs',
                main: 'src/index.js'
            })
        );

        fs.cpSync(
            AUTH_BACKEND,
            path.join(backendDir, 'modules', 'auth'),
            { recursive: true }
        );

        fs.mkdirSync(
            path.join(
                backendDir,
                'node_modules',
                '@aqsatahir650'
            ),
            { recursive: true }
        );

        fs.symlinkSync(
            path.join(ROOT, 'packages', 'core-node'),
            path.join(
                backendDir,
                'node_modules',
                '@aqsatahir650',
                'practice-core-node'
            ),
            'junction'
        );

        for (const name of [
            'express',
            'mysql2',
            'bcryptjs',
            'express-session',
            'dotenv'
        ]) {
            const from = path.join(ROOT, 'node_modules', name);
            if (fs.existsSync(from)) {
                fs.symlinkSync(
                    from,
                    path.join(backendDir, 'node_modules', name),
                    'junction'
                );
            }
        }

        const entry = path.join(
            backendDir,
            'src',
            'index.js'
        );

        const base =
            `const express = require('express');\n` +
            `const mysql = require('mysql2');\n` +
            `const app = express();\n` +
            `app.use(express.json());\n` +
            `const db = mysql.createConnection({\n` +
            `  host: process.env.DB_HOST,\n` +
            `  user: process.env.DB_USER,\n` +
            `  password: process.env.DB_PASSWORD || '',\n` +
            `  database: process.env.DB_NAME\n` +
            `});\n` +
            `app.get('/health', (req, res) => res.json({ ok: true }));\n` +
            `app.use((req, res) => res.status(404).json({ error: 'missing' }));\n` +
            `app.listen(0);\n`;

        async function runWithFeatures(rememberMeEnabled) {

            const mounted = ensureBackendMount(base, {
                backendDir,
                entryFile: entry,
                signupEnabled: true,
                rememberMeEnabled
            });

            let source = mounted.source.replace(
                /app\.listen\s*\(\s*0\s*\)\s*;/,
                'const __server = app.listen(0, "127.0.0.1", () => {\n' +
                '  console.log("PORT=" + __server.address().port);\n' +
                '});'
            );

            write(entry, source);

            const child = spawn(
                process.execPath,
                [entry],
                {
                    cwd: backendDir,
                    env: {
                        ...process.env,
                        DB_HOST:
                            process.env.DB_HOST ||
                            '127.0.0.1',
                        DB_USER:
                            process.env.DB_USER ||
                            'root',
                        DB_PASSWORD:
                            process.env.DB_PASSWORD ||
                            '',
                        DB_NAME: dbName,
                        SESSION_SECRET: 'a'.repeat(64)
                    },
                    stdio: ['ignore', 'pipe', 'pipe']
                }
            );

            const port = await new Promise(
                (resolve, reject) => {

                    let stdout = '';
                    let settled = false;

                    child.stdout.on('data', chunk => {
                        stdout += chunk.toString('utf8');
                        const match = stdout.match(
                            /PORT=(\d+)/
                        );
                        if (match && !settled) {
                            settled = true;
                            resolve(Number(match[1]));
                        }
                    });

                    child.stderr.on('data', chunk => {
                        stdout += chunk.toString('utf8');
                    });

                    child.on('exit', code => {
                        if (!settled) {
                            settled = true;
                            reject(
                                new Error(
                                    `server exited ${code}: ${stdout}`
                                )
                            );
                        }
                    });

                    setTimeout(() => {
                        if (!settled) {
                            settled = true;
                            reject(
                                new Error(
                                    `server start timeout: ${stdout}`
                                )
                            );
                        }
                    }, 20000);
                }
            );

            try {

                let csrf = await requestJson(
                    port,
                    'GET',
                    '/auth/csrf'
                );

                let cookie =
                    (csrf.headers['set-cookie'] || [])
                        .map(item => item.split(';')[0])
                        .join('; ');

                let csrfToken = JSON.parse(csrf.body)
                    .csrfToken;

                const username =
                    `remember-user-${rememberMeEnabled ? 'on' : 'off'}`;

                const signup = await requestJson(
                    port,
                    'POST',
                    '/auth/signup',
                    {
                        username,
                        password: 'password123'
                    },
                    {
                        cookie,
                        'x-csrf-token': csrfToken
                    }
                );

                assert.ok(
                    signup.status === 200 ||
                    signup.status === 201,
                    `signup ${signup.status}: ${signup.body}`
                );

                csrf = await requestJson(
                    port,
                    'GET',
                    '/auth/csrf'
                );

                cookie =
                    (csrf.headers['set-cookie'] || [])
                        .map(item => item.split(';')[0])
                        .join('; ');

                csrfToken = JSON.parse(csrf.body)
                    .csrfToken;

                const login = await requestJson(
                    port,
                    'POST',
                    '/auth/login',
                    {
                        username,
                        password: 'password123',
                        rememberMe: true
                    },
                    {
                        cookie,
                        'x-csrf-token': csrfToken
                    }
                );

                assert.equal(
                    login.status,
                    200,
                    login.body
                );

                const lifetime = parseSessionLifetime(
                    login.headers['set-cookie'] || []
                );

                const expectedMs = rememberMeEnabled
                    ? DEFAULT_REMEMBER_ME_MAX_AGE
                    : DEFAULT_SESSION_MAX_AGE;

                const expectedSeconds = Math.floor(
                    expectedMs / 1000
                );

                if (
                    lifetime?.maxAgeSeconds != null
                ) {
                    assert.ok(
                        Math.abs(
                            lifetime.maxAgeSeconds -
                            expectedSeconds
                        ) <= 5,
                        `expected ~${expectedSeconds}s, got ${lifetime.maxAgeSeconds}s (${lifetime.raw})`
                    );
                } else {
                    const probe =
                        await mysql2.createConnection({
                            host:
                                process.env.DB_HOST ||
                                '127.0.0.1',
                            user:
                                process.env.DB_USER ||
                                'root',
                            password:
                                process.env.DB_PASSWORD ||
                                '',
                            database: dbName
                        });

                    try {
                        const [rows] = await probe.query(
                            'SELECT expires_at FROM aibit_sessions ORDER BY expires_at DESC LIMIT 1'
                        );

                        assert.ok(rows.length > 0);

                        const remainingMs =
                            Number(rows[0].expires_at) -
                            Date.now();

                        assert.ok(
                            Math.abs(
                                remainingMs - expectedMs
                            ) <= 15000,
                            `expected store expiry ~${expectedMs}ms, got ${remainingMs}ms; cookies=${JSON.stringify(login.headers['set-cookie'] || [])}`
                        );
                    } finally {
                        await probe.end();
                    }
                }

                const loginCookie =
                    (login.headers['set-cookie'] || [])
                        .map(item => item.split(';')[0])
                        .join('; ');

                const logoutCsrf = await requestJson(
                    port,
                    'GET',
                    '/auth/csrf',
                    undefined,
                    { cookie: loginCookie }
                );

                const logoutToken = JSON.parse(
                    logoutCsrf.body
                ).csrfToken;

                const logoutCookie =
                    [
                        ...(logoutCsrf.headers[
                            'set-cookie'
                        ] || []),
                        ...(login.headers[
                            'set-cookie'
                        ] || [])
                    ]
                        .map(item => item.split(';')[0])
                        .join('; ');

                const loggedOut = await requestJson(
                    port,
                    'POST',
                    '/auth/logout',
                    {},
                    {
                        cookie: logoutCookie,
                        'x-csrf-token': logoutToken
                    }
                );

                assert.equal(loggedOut.status, 200);

                const me = await requestJson(
                    port,
                    'GET',
                    '/auth/me',
                    undefined,
                    { cookie: logoutCookie }
                );

                assert.equal(me.status, 401);

            } finally {
                child.kill('SIGTERM');
                await new Promise(resolve => {
                    child.on('exit', resolve);
                    setTimeout(resolve, 2000);
                });
            }
        }

        try {
            await runWithFeatures(false);
            await runWithFeatures(true);
        } finally {
            try {
                fs.rmSync(backendDir, {
                    recursive: true,
                    force: true,
                    maxRetries: 5,
                    retryDelay: 200
                });
            } catch {
                // ignore Windows junction locks
            }

            try {
                const cleanup =
                    await mysql2.createConnection({
                        host:
                            process.env.DB_HOST ||
                            '127.0.0.1',
                        user:
                            process.env.DB_USER ||
                            'root',
                        password:
                            process.env.DB_PASSWORD ||
                            ''
                    });

                await cleanup.query(
                    `DROP DATABASE IF EXISTS \`${dbName}\``
                );
                await cleanup.end();
            } catch {
                // ignore cleanup failures
            }
        }
    }
);
