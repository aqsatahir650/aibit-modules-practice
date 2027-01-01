const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const {
    ensureBackendMount
} = require('../../packages/module-cli/src/adapters/express-auth-advanced');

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
    applyTablePrefix
} = require('../../packages/module-cli/src/migrate');

const {
    loadRegistry,
    loadModule
} = require('../../packages/module-cli/src/source-registry');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);
const AUTH_BACKEND = path.join(
    REGISTRY,
    'auth-advanced',
    'backend'
);
const MIGRATIONS = path.join(
    REGISTRY,
    'auth-advanced',
    'migrations'
);

const MODULE_NAME = 'auth-advanced';

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function featureMap(moduleData, enabled = []) {
    const selected = {};

    for (const id of Object.keys(moduleData.manifest.features)) {
        selected[id] = false;
    }

    selected.login = true;
    selected['email-login'] = true;

    for (const id of enabled) {
        selected[id] = true;
    }

    return selected;
}

function stubPackage(root, name, version) {
    const segments = name.startsWith('@')
        ? name.split('/')
        : [name];

    write(
        path.join(root, 'node_modules', ...segments, 'package.json'),
        JSON.stringify({ name, version })
    );
}

function createProject() {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-feature-enable-')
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
                'react-dom': '19.0.0',
                vite: '6.0.0',
                'react-hook-form': '7.56.1',
                zod: '3.24.2'
            }
        })
    );

    write(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            type: 'commonjs',
            dependencies: {
                express: '5.1.0',
                mysql2: '3.14.0'
            }
        })
    );

    stubPackage(frontend, 'react', '19.0.0');
    stubPackage(frontend, 'react-dom', '19.0.0');
    stubPackage(frontend, 'vite', '6.0.0');
    stubPackage(frontend, 'react-hook-form', '7.56.1');
    stubPackage(frontend, 'zod', '3.24.2');
    stubPackage(backend, 'express', '5.1.0');
    stubPackage(backend, 'mysql2', '3.14.0');

    write(
        path.join(frontend, 'src', 'main.jsx'),
        `import { StrictMode } from 'react';\n` +
        `import { createRoot } from 'react-dom/client';\n` +
        `import App from './App.jsx';\n` +
        `createRoot(document.getElementById('root')).render(\n` +
        `  <StrictMode><App /></StrictMode>\n` +
        `);\n`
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

    write(
        path.join(backend, '.env'),
        'NODE_ENV=development\n'
    );

    return {
        root,
        frontendDir: frontend,
        backendDir: backend,
        frontend: { directory: frontend },
        backend: { directory: backend }
    };
}

function registerFormPath(project) {
    return path.join(
        project.frontendDir,
        'src',
        'modules',
        MODULE_NAME,
        'components',
        'forms',
        'RegisterForm.jsx'
    );
}

test('ensureBackendMount updates stale signup=false auth-advanced mounts', () => {

    const source =
        `const express = require('express');\n` +
        `const app = express();\n` +
        `app.use(express.json());\n` +
        `const db = {};\n` +
        `app.listen(5055);\n`;

    const disabled = ensureBackendMount(source, {
        features: {
            login: true,
            signup: false,
            'email-login': true
        }
    });

    assert.equal(disabled.complete, true);
    assert.match(
        disabled.source,
        /['"]signup['"]\s*:\s*false/
    );

    const synced = ensureBackendMount(disabled.source, {
        features: {
            login: true,
            signup: true,
            'email-login': true
        }
    });

    assert.equal(synced.changed, true);
    assert.equal(synced.complete, true);
    assert.match(
        synced.source,
        /['"]signup['"]\s*:\s*true/
    );

    const again = ensureBackendMount(synced.source, {
        features: {
            login: true,
            signup: true,
            'email-login': true
        }
    });

    assert.equal(again.changed, false);
    assert.equal(again.complete, true);
});

test('feature enable plans RegisterForm.jsx and reconciles backend mount', async () => {

    const registry = loadRegistry(REGISTRY);
    const moduleData = loadModule(registry, MODULE_NAME);
    const project = createProject();
    const disabledFeatures = featureMap(moduleData);

    installSource(moduleData, project, {
        features: disabledFeatures
    });

    applyApplicationIntegration(MODULE_NAME, project, {
        apply: true,
        features: disabledFeatures
    });

    const entry = path.join(
        project.backendDir,
        'src',
        'index.js'
    );

    assert.match(
        fs.readFileSync(entry, 'utf8'),
        /['"]signup['"]\s*:\s*false/
    );

    assert.ok(!fs.existsSync(registerFormPath(project)));

    const planned = planEnableFeature(
        moduleData,
        project,
        'signup'
    );

    assert.equal(planned.alreadyEnabled, false);
    assert.ok(
        planned.filesToAdd.some(file =>
            file.path.includes('RegisterForm.jsx')
        )
    );

    const result = await applyEnableFeature(
        moduleData,
        project,
        'signup',
        { apply: true }
    );

    assert.equal(
        result.complete,
        true,
        JSON.stringify({
            status: result.status,
            inconsistencies: result.inconsistencies,
            integration: result.integration
        }, null, 2)
    );
    assert.equal(result.status, 'enabled');
    assert.ok(fs.existsSync(registerFormPath(project)));

    const after = fs.readFileSync(entry, 'utf8');
    assert.match(after, /['"]signup['"]\s*:\s*true/);

    const barrel = fs.readFileSync(
        path.join(
            project.frontendDir,
            'src',
            'modules',
            MODULE_NAME,
            'index.js'
        ),
        'utf8'
    );

    assert.match(barrel, /RegisterForm/);

    const again = await applyEnableFeature(
        moduleData,
        project,
        'signup',
        { apply: true }
    );

    assert.equal(again.alreadyEnabled, true);
    assert.equal(again.complete, true);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

function requestJson(port, method, urlPath, body, headers = {}) {

    return new Promise((resolve, reject) => {

        const payload = body
            ? Buffer.from(JSON.stringify(body))
            : null;

        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: urlPath,
            method,
            headers: {
                'content-type': 'application/json',
                origin: 'http://127.0.0.1:5173',
                ...(payload
                    ? { 'content-length': payload.length }
                    : {}),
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

function linkIfPresent(from, to) {
    if (!fs.existsSync(from)) {
        return false;
    }

    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.symlinkSync(from, to, 'junction');
    return true;
}

test(
    'HTTP signup is disabled then enabled after feature activation',
    {
        timeout: 120000
    },
    async t => {

        if (
            !process.env.AIBIT_TEST_DB_NAME &&
            process.env.AIBIT_ALLOW_HTTP_DB_TESTS !== '1'
        ) {
            t.skip(
                'Set AIBIT_TEST_DB_NAME to run signup enable HTTP verification.'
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

        const requiredPackages = [
            'express',
            'mysql2',
            'cookie-parser',
            'jose',
            'argon2',
            'zod'
        ];

        const missingPackages = requiredPackages.filter(
            name =>
                !fs.existsSync(
                    path.join(ROOT, 'node_modules', name)
                )
        );

        if (missingPackages.length) {
            t.skip(
                `Missing runtime packages: ${missingPackages.join(', ')}`
            );
            return;
        }

        const dbName =
            process.env.AIBIT_TEST_DB_NAME ||
            'aibit_feature_enable_test';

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
                    applyTablePrefix(
                        fs.readFileSync(
                            path.join(MIGRATIONS, name),
                            'utf8'
                        ),
                        'auth_'
                    )
                );
            }
        } finally {
            await admin.end();
        }

        const backendDir = fs.mkdtempSync(
            path.join(os.tmpdir(), 'aibit-signup-http-')
        );

        write(
            path.join(backendDir, 'package.json'),
            JSON.stringify({
                name: 'signup-http',
                private: true,
                type: 'commonjs',
                main: 'src/index.js'
            })
        );

        write(
            path.join(backendDir, '.env'),
            [
                `DB_HOST=${process.env.DB_HOST || '127.0.0.1'}`,
                `DB_USER=${process.env.DB_USER || 'root'}`,
                `DB_PASSWORD=${process.env.DB_PASSWORD || ''}`,
                `DB_NAME=${dbName}`,
                'APP_URL=http://127.0.0.1:5173',
                'COOKIE_SECURE=false',
                'COOKIE_SAMESITE=lax',
                'EMAIL_PROVIDER=test',
                'AUTH_TABLE_PREFIX=auth_',
                `JWT_ACCESS_SECRET=${'a'.repeat(64)}`,
                `JWT_REFRESH_SECRET=${'b'.repeat(64)}`,
                `OTP_HMAC_SECRET=${'c'.repeat(64)}`,
                `ENCRYPTION_KEY=${'d'.repeat(64)}`
            ].join('\n') + '\n'
        );

        fs.cpSync(
            AUTH_BACKEND,
            path.join(backendDir, 'modules', MODULE_NAME),
            { recursive: true }
        );

        for (const name of [
            'express',
            'mysql2',
            'cookie-parser',
            'jose',
            'argon2',
            'zod',
            'multer',
            'nodemailer',
            'otpauth',
            'qrcode',
            'dotenv'
        ]) {
            linkIfPresent(
                path.join(ROOT, 'node_modules', name),
                path.join(backendDir, 'node_modules', name)
            );
        }

        const simpleWebAuthn = path.join(
            ROOT,
            'node_modules',
            '@simplewebauthn',
            'server'
        );

        if (fs.existsSync(simpleWebAuthn)) {
            linkIfPresent(
                simpleWebAuthn,
                path.join(
                    backendDir,
                    'node_modules',
                    '@simplewebauthn',
                    'server'
                )
            );
        }

        const entry = path.join(
            backendDir,
            'src',
            'index.js'
        );

        const base =
            `const express = require('express');\n` +
            `const mysql = require('mysql2/promise');\n` +
            `const app = express();\n` +
            `app.use(express.json());\n` +
            `const db = mysql.createPool({\n` +
            `  host: process.env.DB_HOST,\n` +
            `  user: process.env.DB_USER,\n` +
            `  password: process.env.DB_PASSWORD || '',\n` +
            `  database: process.env.DB_NAME\n` +
            `});\n` +
            `app.get('/health', (req, res) => res.json({ ok: true }));\n` +
            `app.use((req, res) => res.status(404).json({ error: 'missing' }));\n` +
            `app.listen(0);\n`;

        const disabledFeatures = {
            login: true,
            signup: false,
            'email-login': true
        };

        const disabled = ensureBackendMount(base, {
            backendDir,
            entryFile: entry,
            features: disabledFeatures
        });

        let disabledSource = disabled.source.replace(
            /app\.listen\s*\(\s*0\s*\)\s*;/,
            'const __server = app.listen(0, "127.0.0.1", () => {\n' +
            '  console.log("PORT=" + __server.address().port);\n' +
            '});'
        );

        write(entry, disabledSource);
        assert.match(
            disabledSource,
            /['"]signup['"]\s*:\s*false/
        );

        function startServer() {

            return new Promise((resolve, reject) => {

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
                            APP_URL: 'http://127.0.0.1:5173',
                            COOKIE_SECURE: 'false',
                            COOKIE_SAMESITE: 'lax',
                            EMAIL_PROVIDER: 'test',
                            AUTH_TABLE_PREFIX: 'auth_',
                            JWT_ACCESS_SECRET: 'a'.repeat(64),
                            JWT_REFRESH_SECRET: 'b'.repeat(64),
                            OTP_HMAC_SECRET: 'c'.repeat(64),
                            ENCRYPTION_KEY: 'd'.repeat(64)
                        },
                        stdio: ['ignore', 'pipe', 'pipe']
                    }
                );

                let stdout = '';
                let settled = false;

                child.stdout.on('data', chunk => {
                    stdout += chunk.toString('utf8');
                    const match = stdout.match(
                        /PORT=(\d+)/
                    );
                    if (match && !settled) {
                        settled = true;
                        resolve({
                            child,
                            port: Number(match[1])
                        });
                    }
                });

                child.stderr.on('data', chunk => {
                    stdout += chunk.toString('utf8');
                });

                child.on('error', err => {
                    if (!settled) {
                        settled = true;
                        reject(err);
                    }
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
            });
        }

        const first = await startServer();

        try {

            const csrf = await requestJson(
                first.port,
                'GET',
                '/api/v1/auth/csrf'
            );

            assert.equal(csrf.status, 200, csrf.body);

            const cookie =
                (csrf.headers['set-cookie'] || [])
                    .map(item => item.split(';')[0])
                    .join('; ');

            const csrfToken =
                JSON.parse(csrf.body)?.data?.csrfToken ||
                JSON.parse(csrf.body)?.csrfToken;

            const blocked = await requestJson(
                first.port,
                'POST',
                '/api/v1/auth/register',
                {
                    firstName: 'New',
                    lastName: 'User',
                    email: 'newbie@example.com',
                    password: 'Password123!'
                },
                {
                    cookie,
                    'x-csrf-token': csrfToken
                }
            );

            assert.equal(blocked.status, 404, blocked.body);

        } finally {
            first.child.kill('SIGTERM');
            await new Promise(resolve => {
                first.child.on('exit', resolve);
                setTimeout(resolve, 2000);
            });
        }

        const enabled = ensureBackendMount(
            fs.readFileSync(entry, 'utf8'),
            {
                backendDir,
                entryFile: entry,
                features: {
                    login: true,
                    signup: true,
                    'email-login': true
                }
            }
        );

        let enabledSource = enabled.source;

        if (!/console\.log\("PORT="/.test(enabledSource)) {
            enabledSource = enabledSource.replace(
                /app\.listen\s*\(\s*0\s*\)\s*;/,
                'const __server = app.listen(0, "127.0.0.1", () => {\n' +
                '  console.log("PORT=" + __server.address().port);\n' +
                '});'
            );
        }

        write(entry, enabledSource);
        assert.match(
            enabledSource,
            /['"]signup['"]\s*:\s*true/
        );

        const second = await startServer();

        try {

            const csrf = await requestJson(
                second.port,
                'GET',
                '/api/v1/auth/csrf'
            );

            const cookie =
                (csrf.headers['set-cookie'] || [])
                    .map(item => item.split(';')[0])
                    .join('; ');

            const csrfToken =
                JSON.parse(csrf.body)?.data?.csrfToken ||
                JSON.parse(csrf.body)?.csrfToken;

            const created = await requestJson(
                second.port,
                'POST',
                '/api/v1/auth/register',
                {
                    firstName: 'New',
                    lastName: 'User',
                    email: 'newbie@example.com',
                    password: 'Password123!'
                },
                {
                    cookie,
                    'x-csrf-token': csrfToken
                }
            );

            assert.ok(
                created.status === 200 ||
                created.status === 201,
                `signup status ${created.status}: ${created.body}`
            );

            const loginCsrf = await requestJson(
                second.port,
                'GET',
                '/api/v1/auth/csrf'
            );

            const loginCookie =
                (loginCsrf.headers['set-cookie'] || [])
                    .map(item => item.split(';')[0])
                    .join('; ');

            const loginToken =
                JSON.parse(loginCsrf.body)?.data?.csrfToken ||
                JSON.parse(loginCsrf.body)?.csrfToken;

            const login = await requestJson(
                second.port,
                'POST',
                '/api/v1/auth/login',
                {
                    email: 'newbie@example.com',
                    password: 'Password123!'
                },
                {
                    cookie: loginCookie,
                    'x-csrf-token': loginToken
                }
            );

            assert.ok(
                login.status === 200,
                `login status ${login.status}: ${login.body}`
            );

        } finally {
            second.child.kill('SIGTERM');
            await new Promise(resolve => {
                second.child.on('exit', resolve);
                setTimeout(resolve, 2000);
            });

            try {
                fs.rmSync(backendDir, {
                    recursive: true,
                    force: true,
                    maxRetries: 5,
                    retryDelay: 200
                });
            } catch {
                // Windows may briefly lock junctions after process exit.
            }
        }
    }
);
