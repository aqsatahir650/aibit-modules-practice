/**
 * Mandatory pre-publish runtime validation against PACKAGED
 * CLI 3.0.1 + registry 3.0.1 tarballs:
 *  - Next.js production build of the CLI-generated client
 *  - Express startup + MySQL migrations
 *  - login / signup / disabled APIs / feature enable / admin auth
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '..', '..');
const RELEASES = path.join(ROOT, 'releases');
const CLI_TGZ = path.join(
    RELEASES,
    'aqsatahir650-practice-module-cli-3.0.1.tgz'
);
const REGISTRY_TGZ = path.join(
    RELEASES,
    'aqsatahir650-practice-module-registry-3.0.1.tgz'
);

const ADVANCED_FEATURES = Object.keys(
    JSON.parse(
        fs.readFileSync(
            path.join(ROOT, 'registry', 'auth-advanced', 'module.json'),
            'utf8'
        )
    ).features
);

function haveArtifacts() {
    return fs.existsSync(CLI_TGZ) && fs.existsSync(REGISTRY_TGZ);
}

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function resolveNpm() {
    const candidates = [
        process.env.npm_execpath,
        path.join(
            path.dirname(process.execPath),
            'node_modules/npm/bin/npm-cli.js'
        )
    ].filter(Boolean);
    return candidates.find(
        file => fs.existsSync(file) && /npm-cli\.js$/i.test(file)
    );
}

function featureSpec(enabledIds) {
    const enabled = new Set(enabledIds);
    return ADVANCED_FEATURES.map(
        id => `${id}=${enabled.has(id) ? 'true' : 'false'}`
    ).join(',');
}

function npmInstall(cwd, extraArgs = []) {
    const npmCli = resolveNpm();
    assert.ok(npmCli, 'npm-cli.js required');
    const result = spawnSync(
        process.execPath,
        [npmCli, 'install', '--no-fund', '--no-audit', ...extraArgs],
        {
            cwd,
            encoding: 'utf8',
            windowsHide: true,
            timeout: 600000,
            env: { ...process.env, npm_config_fund: 'false' }
        }
    );
    if (result.status !== 0) {
        throw new Error(
            `npm install failed in ${cwd}:\n` +
            `${result.stdout}\n${result.stderr}`
        );
    }
}

function createProject() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-runtime-'));
    const client = path.join(root, 'client');
    const server = path.join(root, 'server');
    const dbName = 'aibit_rt_' + crypto.randomBytes(4).toString('hex');
    const port = 4100 + (crypto.randomBytes(1)[0] % 200);

    write(
        path.join(root, 'package.json'),
        JSON.stringify({ name: 'host', private: true }, null, 2)
    );

    write(
        path.join(client, 'package.json'),
        JSON.stringify({
            name: 'client',
            private: true,
            scripts: { build: 'next build' },
            dependencies: {
                next: '15.1.0',
                react: '19.0.0',
                'react-dom': '19.0.0',
                'react-hook-form': '7.56.1',
                zod: '3.24.2'
            }
        }, null, 2)
    );

    write(
        path.join(client, 'next.config.mjs'),
        'const nextConfig = {\n' +
        '  eslint: { ignoreDuringBuilds: true },\n' +
        '  typescript: { ignoreBuildErrors: true }\n' +
        '};\nexport default nextConfig;\n'
    );

    write(
        path.join(client, 'src', 'app', 'layout.jsx'),
        'export const metadata = { title: "Runtime" };\n' +
        'export default function RootLayout({ children }) {\n' +
        '  return (<html lang="en"><body>{children}</body></html>);\n' +
        '}\n'
    );

    write(
        path.join(client, 'src', 'app', 'page.jsx'),
        'export default function Home(){ return <main>Home</main>; }\n'
    );

    write(
        path.join(server, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            type: 'commonjs',
            dependencies: {
                express: '^5.0.0',
                mysql2: '^3.14.0',
                dotenv: '^16.4.0',
                'cookie-parser': '^1.4.6',
                cors: '^2.8.5',
                helmet: '^8.0.0',
                jose: '^6.0.10',
                argon2: '^0.44.0',
                zod: '^3.24.2',
                multer: '^2.0.0',
                nodemailer: '^7.0.3',
                otpauth: '^9.4.0',
                qrcode: '^1.5.4',
                '@simplewebauthn/server': '^13.0.0'
            }
        }, null, 2)
    );

    write(
        path.join(server, 'src', 'index.js'),
        "require('dotenv').config();\n" +
        "const express = require('express');\n" +
        'const app = express();\n' +
        `const PORT = process.env.PORT || ${port};\n` +
        "app.get('/health', (_req, res) => res.json({ ok: true }));\n" +
        "app.use((_req, res) => res.status(404).json({ error: 'Not found' }));\n" +
        'if (require.main === module) {\n' +
        '  app.listen(PORT, \'127.0.0.1\', () => {\n' +
        "    console.log('READY ' + PORT);\n" +
        '  });\n' +
        '}\n' +
        'module.exports = app;\n'
    );

    write(
        path.join(server, '.env'),
        [
            'DB_HOST=127.0.0.1',
            'DB_USER=root',
            'DB_PASSWORD=',
            `DB_NAME=${dbName}`,
            'APP_URL=http://127.0.0.1:3000',
            'AUTH_TABLE_PREFIX=auth_',
            'AUTH_API_PREFIX=/api/v1/auth',
            `PORT=${port}`,
            'NODE_ENV=test',
            'COOKIE_SECURE=false',
            'COOKIE_SAMESITE=lax',
            'EMAIL_PROVIDER=test',
            ''
        ].join('\n')
    );

    return { root, client, server, dbName, port };
}

function unpackRegistry(projectRoot) {
    const registryDir = path.join(projectRoot, '.aibit-registry');
    fs.mkdirSync(registryDir, { recursive: true });
    const unpack = spawnSync(
        'tar',
        ['-xzf', REGISTRY_TGZ, '-C', registryDir],
        { encoding: 'utf8', windowsHide: true }
    );
    assert.equal(unpack.status, 0, unpack.stderr);
    return path.join(registryDir, 'package', 'registry');
}

function aibitBin(projectRoot) {
    return path.join(
        projectRoot,
        'node_modules',
        '@aqsatahir650',
        'practice-module-cli',
        'bin',
        'manage.js'
    );
}

function runAibit(projectRoot, args) {
    return spawnSync(
        process.execPath,
        [aibitBin(projectRoot), ...args],
        {
            cwd: projectRoot,
            encoding: 'utf8',
            windowsHide: true,
            timeout: 300000,
            env: { ...process.env }
        }
    );
}

function parseSetCookie(headerValue) {
    const cookies = {};
    const list = Array.isArray(headerValue)
        ? headerValue
        : headerValue
            ? [headerValue]
            : [];

    for (const entry of list) {
        const pair = String(entry).split(';')[0];
        const eq = pair.indexOf('=');
        if (eq > 0) {
            cookies[pair.slice(0, eq).trim()] =
                pair.slice(eq + 1).trim();
        }
    }

    return cookies;
}

function mergeCookies(jar, setCookieHeader) {
    Object.assign(jar, parseSetCookie(setCookieHeader));
    return jar;
}

function cookieHeader(jar) {
    return Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
}

async function request(baseUrl, method, route, {
    jar = {},
    body = null,
    headers = {}
} = {}) {
    // Avoid `new URL('/x', baseWithPath)` replacing the API prefix.
    const url = new URL(
        String(route).replace(/^\//, ''),
        baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
    );
    const payload = body == null ? null : JSON.stringify(body);
    const reqHeaders = {
        accept: 'application/json',
        origin: 'http://127.0.0.1:3000',
        ...headers
    };

    if (Object.keys(jar).length) {
        reqHeaders.cookie = cookieHeader(jar);
    }

    if (payload) {
        reqHeaders['content-type'] = 'application/json';
    }

    const response = await fetch(url, {
        method,
        headers: reqHeaders,
        body: payload
    });

    const rawSetCookie =
        typeof response.headers.getSetCookie === 'function'
            ? response.headers.getSetCookie()
            : response.headers.raw?.()?.['set-cookie'] ||
              response.headers.get('set-cookie');

    mergeCookies(jar, rawSetCookie);

    let data = null;
    const text = await response.text();
    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = { raw: text };
    }

    return { status: response.status, body: data, jar };
}

async function withCsrf(baseUrl, jar) {
    const csrf = await request(baseUrl, 'GET', '/csrf', { jar });
    assert.equal(csrf.status, 200, JSON.stringify(csrf.body));
    const token =
        csrf.body?.data?.csrfToken ||
        jar.ua_csrf_token;
    assert.ok(token, 'csrf token missing');
    return {
        jar,
        headers: { 'x-csrf-token': token }
    };
}

function waitForReady(child, port, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const started = Date.now();
        let stdout = '';
        let stderr = '';

        const finish = (error, value) => {
            if (settled) return;
            settled = true;
            clearInterval(poll);
            clearTimeout(timer);
            if (error) reject(error);
            else resolve(value);
        };

        const timer = setTimeout(() => {
            finish(
                new Error(
                    `Server did not become ready on ${port}.\n` +
                    `stdout:\n${stdout}\nstderr:\n${stderr}`
                )
            );
        }, timeoutMs);

        child.stdout.on('data', chunk => {
            stdout += chunk.toString();
            if (/READY/.test(stdout)) {
                finish(null, stdout);
            }
        });
        child.stderr.on('data', chunk => {
            stderr += chunk.toString();
        });
        child.on('exit', code => {
            finish(
                new Error(
                    `Server exited early (${code}).\n` +
                    `stdout:\n${stdout}\nstderr:\n${stderr}`
                )
            );
        });

        const poll = setInterval(() => {
            const req = http.get(
                `http://127.0.0.1:${port}/health`,
                res => {
                    res.resume();
                    if (res.statusCode === 200) {
                        finish(null, stdout || 'health');
                    }
                }
            );
            req.on('error', () => {});
            req.setTimeout(1000, () => req.destroy());
            if (Date.now() - started > timeoutMs) {
                finish(new Error('poll timeout'));
            }
        }, 500);
    });
}

async function stopServer(child) {
    if (!child || child.killed) return;
    await new Promise(resolve => {
        child.once('exit', resolve);
        child.kill('SIGTERM');
        setTimeout(() => {
            try {
                child.kill('SIGKILL');
            } catch {
                // ignore
            }
        }, 5000);
    });
}

async function withMysql(fn) {
    let mysql;
    try {
        mysql = require('mysql2/promise');
    } catch {
        return { skipped: true, reason: 'mysql2 missing' };
    }

    let admin;
    try {
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || ''
        });
        await admin.query('SELECT 1');
    } catch (error) {
        return { skipped: true, reason: error.message };
    }

    try {
        return await fn(admin, mysql);
    } finally {
        try {
            await admin.end();
        } catch {
            // ignore
        }
    }
}

test(
    'packaged runtime: Next production build + Express login/signup/disabled/admin',
    async (t) => {
        if (!haveArtifacts()) {
            t.skip('CLI 3.0.1 / registry 3.0.1 artifacts missing');
            return;
        }

        const result = await withMysql(async (admin) => {
            const project = createProject();
            let child = null;

            try {
                await admin.query(
                    `CREATE DATABASE IF NOT EXISTS \`${project.dbName}\``
                );

                npmInstall(project.root, [
                    CLI_TGZ,
                    '--no-save'
                ]);

                const registryRoot = unpackRegistry(project.root);
                npmInstall(project.client);
                npmInstall(project.server, ['--ignore-scripts']);

                // 1) Minimal install (signup disabled) then activate signup.
                const minimal = featureSpec([
                    'login',
                    'email-login'
                ]);

                let setup = runAibit(project.root, [
                    'setup',
                    'auth-advanced',
                    '--features',
                    minimal,
                    '--apply',
                    '--accept-feature-defaults',
                    '--approve-deps',
                    '--registry-dir',
                    registryRoot
                ]);
                assert.equal(
                    setup.status,
                    0,
                    setup.stdout + setup.stderr
                );

                assert.equal(
                    fs.existsSync(
                        path.join(
                            project.client,
                            'src',
                            'modules',
                            'auth-advanced',
                            'components',
                            'forms',
                            'RegisterForm.jsx'
                        )
                    ),
                    false
                );

                const enableSignup = runAibit(project.root, [
                    'feature',
                    'enable',
                    'auth-advanced',
                    'signup',
                    '--apply',
                    '--registry-dir',
                    registryRoot
                ]);
                assert.equal(
                    enableSignup.status,
                    0,
                    enableSignup.stdout + enableSignup.stderr
                );
                assert.ok(
                    fs.existsSync(
                        path.join(
                            project.client,
                            'src',
                            'modules',
                            'auth-advanced',
                            'components',
                            'forms',
                            'RegisterForm.jsx'
                        )
                    )
                );

                const enableAdmin = runAibit(project.root, [
                    'feature',
                    'enable',
                    'auth-advanced',
                    'admin-user-management',
                    '--apply',
                    '--registry-dir',
                    registryRoot
                ]);
                assert.equal(
                    enableAdmin.status,
                    0,
                    enableAdmin.stdout + enableAdmin.stderr
                );
                assert.ok(
                    fs.existsSync(
                        path.join(
                            project.client,
                            'src',
                            'modules',
                            'auth-admin'
                        )
                    )
                );

                const entry = fs.readFileSync(
                    path.join(project.server, 'src', 'index.js'),
                    'utf8'
                );
                assert.match(entry, /'signup': true/);
                assert.match(entry, /'email-otp': false/);
                assert.match(entry, /tablePrefix: 'auth_'/);
                assert.match(entry, /adminRouter|admin: \{ enabled: true \}/);

                // 2) Migrations against disposable DB.
                const migrate = runAibit(project.root, [
                    'migrate',
                    'auth-advanced',
                    '--apply',
                    '--registry-dir',
                    registryRoot
                ]);
                assert.equal(
                    migrate.status,
                    0,
                    migrate.stdout + migrate.stderr
                );

                const [tables] = await admin.query(
                    `SHOW TABLES FROM \`${project.dbName}\``
                );
                const tableNames = tables.map(
                    row => Object.values(row)[0]
                );
                assert.ok(tableNames.includes('auth_users'));
                assert.ok(tableNames.includes('auth_roles'));

                // Seed RBAC roles used by admin authorization.
                await admin.query(
                    `INSERT INTO \`${project.dbName}\`.auth_roles
                     (id, slug, name, is_system, is_admin, is_default)
                     VALUES
                     (?, 'user', 'User', 1, 0, 1),
                     (?, 'admin', 'Admin', 1, 1, 0)`,
                    [
                        crypto.randomUUID(),
                        crypto.randomUUID()
                    ]
                );

                // 3) Next.js production build of generated client.
                const npmCli = resolveNpm();
                const build = spawnSync(
                    process.execPath,
                    [npmCli, 'run', 'build'],
                    {
                        cwd: project.client,
                        encoding: 'utf8',
                        windowsHide: true,
                        timeout: 600000,
                        env: {
                            ...process.env,
                            NEXT_TELEMETRY_DISABLED: '1'
                        }
                    }
                );
                assert.equal(
                    build.status,
                    0,
                    (build.stdout || '') +
                    '\n' +
                    (build.stderr || '')
                );
                assert.ok(
                    fs.existsSync(path.join(project.client, '.next'))
                );

                // 4) Start generated Express backend.
                child = spawn(
                    process.execPath,
                    [path.join(project.server, 'src', 'index.js')],
                    {
                        cwd: project.server,
                        env: {
                            ...process.env,
                            PORT: String(project.port),
                            NODE_ENV: 'test',
                            COOKIE_SECURE: 'false',
                            COOKIE_SAMESITE: 'lax',
                            EMAIL_PROVIDER: 'test',
                            APP_URL: 'http://127.0.0.1:3000',
                            DB_HOST: '127.0.0.1',
                            DB_USER: 'root',
                            DB_PASSWORD: '',
                            DB_NAME: project.dbName,
                            AUTH_TABLE_PREFIX: 'auth_'
                        },
                        windowsHide: true,
                        stdio: ['ignore', 'pipe', 'pipe']
                    }
                );

                await waitForReady(child, project.port);

                const api =
                    `http://127.0.0.1:${project.port}/api/v1/auth`;
                const password = 'Password123!';
                const email =
                    `user_${crypto.randomBytes(3).toString('hex')}@example.com`;

                // Disabled feature APIs (email-otp / passwordless remain off).
                {
                    const jar = {};
                    const csrf = await withCsrf(api, jar);
                    const otp = await request(
                        api,
                        'POST',
                        '/otp/send',
                        {
                            jar: csrf.jar,
                            headers: csrf.headers,
                            body: {
                                channel: 'email',
                                purpose: 'email_verification',
                                destination: email
                            }
                        }
                    );
                    assert.equal(otp.status, 404, JSON.stringify(otp.body));
                    assert.equal(
                        otp.body?.error?.code,
                        'FEATURE_DISABLED'
                    );

                    const passwordless = await request(
                        api,
                        'POST',
                        '/login/otp/request',
                        {
                            jar: csrf.jar,
                            headers: csrf.headers,
                            body: { email }
                        }
                    );
                    assert.equal(
                        passwordless.status,
                        404,
                        JSON.stringify(passwordless.body)
                    );
                    assert.equal(
                        passwordless.body?.error?.code,
                        'FEATURE_DISABLED'
                    );
                }

                {
                    const config = await request(api, 'GET', '/config');
                    assert.equal(config.status, 200, JSON.stringify(config.body));
                    assert.equal(config.body?.data?.navigation?.autoLoginAfterRegistration, false);
                    assert.equal(config.body?.data?.navigation?.afterRegistration, '/login');
                    assert.equal(config.body?.data?.navigation?.afterLogin, '/profile');
                    assert.equal(config.body?.data?.navigation?.afterLogout, '/login');
                    assert.equal(config.body?.data?.navigation?.afterPasswordReset, '/login');
                    assert.equal(JSON.stringify(config.body).includes('SMTP_PASS'), false);
                }

                // Signup + login.
                let sessionJar = {};
                {
                    const csrf = await withCsrf(api, sessionJar);
                    const register = await request(
                        api,
                        'POST',
                        '/register',
                        {
                            jar: csrf.jar,
                            headers: csrf.headers,
                            body: {
                                email,
                                password,
                                confirmPassword: password,
                                firstName: 'Test',
                                lastName: 'User',
                                dateOfBirth: '1990-01-15',
                                gender: 'prefer_not_to_say'
                            }
                        }
                    );
                    assert.equal(
                        register.status,
                        201,
                        JSON.stringify(register.body)
                    );
                    assert.ok(register.body?.data?.user?.id);
                    assert.equal(register.body?.data?.authenticated, false);
                    assert.equal(Boolean(csrf.jar.ua_access_token), false);

                    const meAfterRegister = await request(
                        api,
                        'GET',
                        '/me',
                        { jar: csrf.jar }
                    );
                    assert.equal(
                        meAfterRegister.status,
                        401,
                        JSON.stringify(meAfterRegister.body)
                    );
                    sessionJar = csrf.jar;
                }

                {
                    // Fresh login path.
                    const jar = {};
                    const csrf = await withCsrf(api, jar);
                    const login = await request(
                        api,
                        'POST',
                        '/login',
                        {
                            jar: csrf.jar,
                            headers: csrf.headers,
                            body: {
                                identifier: email,
                                password
                            }
                        }
                    );
                    assert.equal(
                        login.status,
                        200,
                        JSON.stringify(login.body)
                    );
                    assert.ok(
                        csrf.jar.ua_access_token ||
                        login.body?.data?.user
                    );
                    sessionJar = csrf.jar;
                }

                {
                    const csrf = await withCsrf(api, { ...sessionJar });
                    const logout = await request(
                        api,
                        'POST',
                        '/logout',
                        { jar: csrf.jar, headers: csrf.headers }
                    );
                    assert.equal(logout.status, 200, JSON.stringify(logout.body));
                    const meAfterLogout = await request(
                        api,
                        'GET',
                        '/me',
                        { jar: csrf.jar }
                    );
                    assert.equal(meAfterLogout.status, 401);

                    const loginCsrf = await withCsrf(api, {});
                    const relogin = await request(
                        api,
                        'POST',
                        '/login',
                        {
                            jar: loginCsrf.jar,
                            headers: loginCsrf.headers,
                            body: { identifier: email, password }
                        }
                    );
                    assert.equal(relogin.status, 200, JSON.stringify(relogin.body));
                    sessionJar = loginCsrf.jar;
                }

                // Admin authorization: customer is forbidden.
                {
                    const csrf = await withCsrf(api, { ...sessionJar });
                    const denied = await request(
                        api,
                        'GET',
                        '/admin/health',
                        { jar: csrf.jar }
                    );
                    assert.equal(
                        denied.status,
                        403,
                        JSON.stringify(denied.body)
                    );
                }

                // Promote to admin and confirm authorization succeeds.
                const [users] = await admin.query(
                    `SELECT id FROM \`${project.dbName}\`.auth_users
                     WHERE email_normalized = ? LIMIT 1`,
                    [email.toLowerCase()]
                );
                assert.equal(users.length, 1);
                await admin.query(
                    `INSERT IGNORE INTO \`${project.dbName}\`.auth_user_roles
                     (user_id, role_id)
                     SELECT ?, id FROM \`${project.dbName}\`.auth_roles
                     WHERE slug = 'admin' LIMIT 1`,
                    [users[0].id]
                );

                {
                    const csrf = await withCsrf(api, { ...sessionJar });
                    const allowed = await request(
                        api,
                        'GET',
                        '/admin/health',
                        { jar: csrf.jar }
                    );
                    assert.equal(
                        allowed.status,
                        200,
                        JSON.stringify(allowed.body)
                    );
                }

                // Unauthenticated admin route.
                {
                    const anon = await request(
                        api,
                        'GET',
                        '/admin/health',
                        { jar: {} }
                    );
                    assert.equal(anon.status, 401);
                }

                return {
                    ok: true,
                    port: project.port,
                    dbName: project.dbName,
                    nextBuild: true
                };
            } finally {
                await stopServer(child);
                try {
                    await admin.query(
                        `DROP DATABASE IF EXISTS \`${project.dbName}\``
                    );
                } catch {
                    // ignore
                }
                fs.rmSync(project.root, {
                    recursive: true,
                    force: true
                });
            }
        });

        if (result?.skipped) {
            t.skip(result.reason);
            return;
        }

        assert.equal(result.ok, true);
        assert.equal(result.nextBuild, true);
    }
);
