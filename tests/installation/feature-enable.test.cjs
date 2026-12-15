const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');

const {
    ensureBackendMount,
    syncBackendFeatureFlags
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
                vite: '6.0.0'
            }
        })
    );

    write(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            type: 'commonjs',
            dependencies: {
                express: '5.1.0'
            }
        })
    );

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

    return {
        root,
        frontendDir: frontend,
        backendDir: backend,
        frontend: { directory: frontend },
        backend: { directory: backend }
    };
}

test('syncBackendFeatureFlags updates stale signup=false mounts', () => {

    const source =
        `async function __aibitMountAuth() {\n` +
        `  return mountAuthModule(app, {\n` +
        `    database: db,\n` +
        `    sessionSecret: process.env.SESSION_SECRET,\n` +
        `    routePrefix: '/auth',\n` +
        `    features: { signup: false }\n` +
        `  });\n` +
        `}\n`;

    const synced = syncBackendFeatureFlags(source, {
        signupEnabled: true,
        rememberMeEnabled: false
    });

    assert.equal(synced.changed, true);
    assert.match(
        synced.source,
        /features:\s*\{\s*signup:\s*true,\s*'remember-me':\s*false\s*\}/
    );

    const repaired = ensureBackendMount(source, {
        signupEnabled: true,
        rememberMeEnabled: false
    });

    assert.equal(repaired.changed, true);
    assert.equal(repaired.complete, true);
    assert.match(
        repaired.source,
        /features:\s*\{\s*signup:\s*true,\s*'remember-me':\s*false\s*\}/
    );

    const again = ensureBackendMount(repaired.source, {
        signupEnabled: true,
        rememberMeEnabled: false
    });

    assert.equal(again.changed, false);
    assert.equal(again.complete, true);
});

test('feature enable plans Register.jsx and reconciles backend mount', async () => {

    const registry = loadRegistry(REGISTRY);
    const moduleData = loadModule(registry, 'auth');
    const project = createProject();

    installSource(moduleData, project, {
        features: { login: true, signup: false }
    });

    applyApplicationIntegration('auth', project, {
        apply: true,
        features: { login: true, signup: false }
    });

    const entry = path.join(
        project.backendDir,
        'src',
        'index.js'
    );

    assert.match(
        fs.readFileSync(entry, 'utf8'),
        /signup:\s*false/
    );
    assert.match(
        fs.readFileSync(entry, 'utf8'),
        /['"]remember-me['"]\s*:\s*false/
    );

    assert.ok(
        !fs.existsSync(
            path.join(
                project.frontendDir,
                'src',
                'modules',
                'auth',
                'components',
                'Register.jsx'
            )
        )
    );

    const planned = planEnableFeature(
        moduleData,
        project,
        'signup'
    );

    assert.equal(planned.alreadyEnabled, false);
    assert.ok(
        planned.filesToAdd.some(file =>
            file.path.includes('Register.jsx')
        )
    );

    const result = await applyEnableFeature(
        moduleData,
        project,
        'signup',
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
                'Register.jsx'
            )
        )
    );

    const after = fs.readFileSync(entry, 'utf8');
    assert.match(after, /signup:\s*true/);
    assert.match(
        after,
        /['"]remember-me['"]\s*:\s*false/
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

    assert.match(config, /signupEnabled:\s*true/);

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

    assert.match(barrel, /Register/);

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
                `SESSION_SECRET=${'a'.repeat(64)}`
            ].join('\n') + '\n'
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

        const disabled = ensureBackendMount(base, {
            backendDir,
            entryFile: entry,
            signupEnabled: false
        });

        let disabledSource = disabled.source.replace(
            /app\.listen\s*\(\s*0\s*\)\s*;/,
            'const __server = app.listen(0, "127.0.0.1", () => {\n' +
            '  console.log("PORT=" + __server.address().port);\n' +
            '});'
        );

        write(entry, disabledSource);
        assert.match(disabledSource, /signup:\s*false/);
        assert.match(
            disabledSource,
            /['"]remember-me['"]\s*:\s*false/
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
                            SESSION_SECRET: 'a'.repeat(64)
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
                '/auth/csrf'
            );

            assert.equal(csrf.status, 200);

            const cookie =
                (csrf.headers['set-cookie'] || [])
                    .map(item => item.split(';')[0])
                    .join('; ');

            const csrfToken = JSON.parse(csrf.body)
                .csrfToken;

            const blocked = await requestJson(
                first.port,
                'POST',
                '/auth/signup',
                {
                    username: 'newbie',
                    password: 'password123'
                },
                {
                    cookie,
                    'x-csrf-token': csrfToken
                }
            );

            assert.equal(blocked.status, 404);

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
                signupEnabled: true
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
        assert.match(enabledSource, /signup:\s*true/);

        const second = await startServer();

        try {

            const csrf = await requestJson(
                second.port,
                'GET',
                '/auth/csrf'
            );

            const cookie =
                (csrf.headers['set-cookie'] || [])
                    .map(item => item.split(';')[0])
                    .join('; ');

            const csrfToken = JSON.parse(csrf.body)
                .csrfToken;

            const created = await requestJson(
                second.port,
                'POST',
                '/auth/signup',
                {
                    username: 'newbie',
                    password: 'password123'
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
                '/auth/csrf'
            );

            const loginCookie =
                (loginCsrf.headers['set-cookie'] || [])
                    .map(item => item.split(';')[0])
                    .join('; ');

            const loginToken = JSON.parse(
                loginCsrf.body
            ).csrfToken;

            const login = await requestJson(
                second.port,
                'POST',
                '/auth/login',
                {
                    username: 'newbie',
                    password: 'password123'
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
