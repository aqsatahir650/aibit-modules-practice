const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');

const {
    ensureBackendMount,
    resolveAuthModuleSpecifier,
    isCatchAllRegisteredBeforeAuthMount,
    findCatchAllNotFoundMatch
} = require('../../packages/module-cli/src/adapters/express-auth');

const ROOT = path.resolve(__dirname, '..', '..');
const AUTH_BACKEND = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry',
    'auth',
    'backend'
);
const MIGRATIONS = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry',
    'auth',
    'migrations'
);

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function assertValidJavaScript(source, label = 'generated') {

    const file = path.join(
        os.tmpdir(),
        `aibit-syntax-${process.pid}-${Date.now()}.js`
    );

    fs.writeFileSync(file, source);

    try {
        execFileSync(
            process.execPath,
            ['--check', file],
            {
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe']
            }
        );
    } catch (error) {
        const details = [
            error.stderr,
            error.stdout,
            error.message
        ].filter(Boolean).join('\n');

        assert.fail(
            `${label} failed node --check:\n${details}\n\n${source}`
        );
    } finally {
        fs.rmSync(file, { force: true });
    }
}

function brokenNestedCjsSource() {
    return [
        'require("dotenv").config();',
        'const express = require("express");',
        'const mysql = require("mysql2");',
        '',
        'const db = mysql.createConnection({',
        '    host: process.env.DB_HOST,',
        '    user: process.env.DB_USER,',
        "    password: process.env.DB_PASSWORD || '',",
        '    database: process.env.DB_NAME,',
        '    port: Number(process.env.DB_PORT || 3306)',
        '});',
        '',
        'const app = express();',
        'const PORT = process.env.PORT || 0;',
        '',
        'app.use(express.json());',
        '',
        'app.get("/api/health", (_req, res) => {',
        '  res.json({ status: "ok" });',
        '});',
        '',
        'async function __aibitMountAuth() {',
        "    const { mountAuthModule } = await import('./modules/auth/index.js');",
        '',
        '    return mountAuthModule(app, {',
        '        database: db,',
        '        sessionSecret: process.env.SESSION_SECRET,',
        "        routePrefix: '/auth',",
        '        features: { signup: true }',
        '    });',
        '}',
        '',
        'app.use((_req, res) => {',
        '  res.status(404).json({ error: "Not found" });',
        '});',
        '',
        'async function __aibitStart() {',
        '    await __aibitMountAuth();',
        '    app.listen(PORT, () => {',
        '  console.log(`Server running on http://localhost:${PORT}`);',
        '});',
        '}',
        '',
        '__aibitStart().catch((error) => {',
        '    console.error(error);',
        '    process.exit(1);',
        '});',
        ''
    ].join('\n');
}

test('resolveAuthModuleSpecifier uses nested entry relative path', () => {

    const backendDir = path.join(
        os.tmpdir(),
        'aibit-express-spec'
    );
    const entryFile = path.join(
        backendDir,
        'src',
        'index.js'
    );

    const specifier = resolveAuthModuleSpecifier({
        backendDir,
        entryFile,
        moduleDestination: 'modules/auth'
    });

    assert.equal(
        specifier,
        '../modules/auth/index.js'
    );
});

test('repairs wrong relative import and catch-all order for nested CommonJS entry', () => {

    const backendDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-express-repair-')
    );

    const entryFile = path.join(
        backendDir,
        'src',
        'index.js'
    );

    write(entryFile, brokenNestedCjsSource());

    const before = fs.readFileSync(entryFile, 'utf8');

    assert.match(
        before,
        /import\('\.\/modules\/auth\/index\.js'\)/
    );
    assert.equal(
        isCatchAllRegisteredBeforeAuthMount(before),
        true
    );

    const result = ensureBackendMount(before, {
        backendDir,
        entryFile,
        moduleDestination: 'modules/auth',
        signupEnabled: true
    });

    assert.equal(result.complete, true);
    assert.equal(result.changed, true);
    assert.match(
        result.source,
        /import\('\.\.\/modules\/auth\/index\.js'\)/
    );
    assert.doesNotMatch(
        result.source,
        /import\('\.\/modules\/auth\/index\.js'\)/
    );
    assert.equal(
        isCatchAllRegisteredBeforeAuthMount(result.source),
        false
    );

    const startBody = result.source.match(
        /async function __aibitStart\(\) \{([\s\S]*?)\n\}/
    );

    assert.ok(startBody);
    assert.match(startBody[1], /await __aibitMountAuth/);
    assert.match(startBody[1], /status\(404\)/);
    assert.ok(
        startBody[1].indexOf('await __aibitMountAuth') <
        startBody[1].indexOf('status(404)')
    );

    // Idempotent repair.
    const again = ensureBackendMount(result.source, {
        backendDir,
        entryFile,
        moduleDestination: 'modules/auth'
    });

    assert.equal(again.changed, false);
    assert.equal(again.complete, true);
    assertValidJavaScript(result.source, 'repaired nested CJS');

    fs.rmSync(backendDir, {
        recursive: true,
        force: true
    });
});

test('catch-all extraction preserves nested braces and parentheses', () => {

    const source = [
        'const app = express();',
        'app.use((_req, res) => {',
        '  const payload = {',
        '    error: "Not found",',
        '    nested: { code: 404, paths: ["/a", "/b"] }',
        '  };',
        '  res.status(404).json(payload);',
        '});',
        'app.listen(4000);',
        ''
    ].join('\n');

    const match = findCatchAllNotFoundMatch(source);

    assert.ok(match);
    assert.match(match.text, /nested:\s*\{\s*code:\s*404/);
    assert.match(match.text, /res\.status\(404\)\.json\(payload\)/);
    assert.ok(match.text.trim().endsWith('});'));

    const backendDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-express-nested-404-')
    );
    const entryFile = path.join(backendDir, 'src', 'index.js');

    const full = [
        'const express = require("express");',
        'const mysql = require("mysql2");',
        'const db = mysql.createConnection({ host: "127.0.0.1" });',
        'const app = express();',
        'app.use(express.json());',
        'app.use((_req, res) => {',
        '  const payload = {',
        '    error: "Not found",',
        '    nested: { code: 404, paths: ["/a", "/b"] }',
        '  };',
        '  res.status(404).json(payload);',
        '});',
        'app.listen(4000, () => {',
        '  console.log("ready");',
        '});',
        ''
    ].join('\n');

    const result = ensureBackendMount(full, {
        backendDir,
        entryFile,
        moduleDestination: 'modules/auth'
    });

    assert.equal(result.complete, true);
    assertValidJavaScript(result.source, 'nested brace CJS');
    assert.equal(
        isCatchAllRegisteredBeforeAuthMount(result.source),
        false
    );

    fs.rmSync(backendDir, {
        recursive: true,
        force: true
    });
});

test('fresh ESM install generates syntax-valid source with catch-all after mount', () => {

    const backendDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-express-esm-')
    );
    const entryFile = path.join(backendDir, 'index.js');

    const source = [
        'import express from "express";',
        'import mysql from "mysql2";',
        'const db = mysql.createConnection({ host: "127.0.0.1" });',
        'const app = express();',
        'app.use(express.json());',
        'app.use((_req, res) => {',
        '  res.status(404).json({ error: "Not found" });',
        '});',
        'app.listen(4000);',
        ''
    ].join('\n');

    write(
        path.join(backendDir, 'package.json'),
        JSON.stringify({ type: 'module' }, null, 2)
    );

    const result = ensureBackendMount(source, {
        backendDir,
        entryFile,
        moduleDestination: 'modules/auth'
    });

    assert.equal(result.complete, true);
    assert.match(
        result.source,
        /from '\.\/modules\/auth\/index\.js'/
    );
    assertValidJavaScript(result.source, 'fresh ESM');
    assert.equal(
        isCatchAllRegisteredBeforeAuthMount(result.source),
        false
    );

    fs.rmSync(backendDir, {
        recursive: true,
        force: true
    });
});

test('fresh nested CommonJS install places catch-all after auth mount', () => {

    const backendDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-express-fresh-')
    );

    const entryFile = path.join(
        backendDir,
        'src',
        'index.js'
    );

    write(
        entryFile,
        [
            'const express = require("express");',
            'const mysql = require("mysql2");',
            'const db = mysql.createConnection({ host: "127.0.0.1" });',
            'const app = express();',
            'app.use(express.json());',
            'app.get("/api/health", (_req, res) => res.json({ ok: true }));',
            'app.use((_req, res) => {',
            '  res.status(404).json({ error: "Not found" });',
            '});',
            'app.listen(4000);',
            ''
        ].join('\n')
    );

    const result = ensureBackendMount(
        fs.readFileSync(entryFile, 'utf8'),
        {
            backendDir,
            entryFile,
            moduleDestination: 'modules/auth'
        }
    );

    assert.equal(result.complete, true);
    assert.match(
        result.source,
        /import\('\.\.\/modules\/auth\/index\.js'\)/
    );
    assert.equal(
        isCatchAllRegisteredBeforeAuthMount(result.source),
        false
    );
    assertValidJavaScript(result.source, 'fresh nested CJS');

    fs.rmSync(backendDir, {
        recursive: true,
        force: true
    });
});

function copyAuthModule(destination) {

    fs.cpSync(AUTH_BACKEND, destination, {
        recursive: true
    });
}

function request(port, method, urlPath) {

    return new Promise((resolve, reject) => {

        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: urlPath,
            method,
            headers: {
                'content-type': 'application/json'
            }
        }, res => {

            const chunks = [];

            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => {
                resolve({
                    status: res.statusCode,
                    body: Buffer.concat(chunks)
                        .toString('utf8')
                });
            });
        });

        req.on('error', reject);
        req.end();
    });
}

test(
    'nested CommonJS generated entry serves /auth/csrf before catch-all 404',
    {
        timeout: 120000
    },
    async t => {

        if (
            !process.env.AIBIT_TEST_DB_NAME &&
            process.env.AIBIT_ALLOW_HTTP_DB_TESTS !== '1'
        ) {
            t.skip(
                'Set AIBIT_TEST_DB_NAME=aibit_auth_test to run Express runtime HTTP tests.'
            );
            return;
        }

        let mysql2;

        try {
            mysql2 = require('mysql2/promise');
        } catch {
            t.skip('mysql2 is required for Express runtime HTTP tests');
            return;
        }

        const dbName =
            process.env.AIBIT_TEST_DB_NAME ||
            'aibit_auth_test';

        const admin = await mysql2.createConnection({
            host: process.env.DB_HOST || '127.0.0.1',
            port: Number(process.env.DB_PORT || 3306),
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            multipleStatements: true
        });

        try {
            await admin.query(
                `CREATE DATABASE IF NOT EXISTS \`${dbName}\``
            );
            await admin.changeUser({ database: dbName });

            for (const name of fs.readdirSync(MIGRATIONS)
                .filter(item => item.endsWith('.sql'))
                .sort()
            ) {
                const sql = fs.readFileSync(
                    path.join(MIGRATIONS, name),
                    'utf8'
                );
                await admin.query(sql);
            }
        } finally {
            await admin.end();
        }

        const backendDir = fs.mkdtempSync(
            path.join(os.tmpdir(), 'aibit-express-http-')
        );

        write(
            path.join(backendDir, 'package.json'),
            JSON.stringify({
                name: 'express-http-fixture',
                private: true,
                type: 'commonjs',
                main: 'src/index.js',
                dependencies: {
                    express: '5.1.0',
                    mysql2: '3.11.0',
                    dotenv: '16.4.5'
                }
            }, null, 2)
        );

        const entryFile = path.join(
            backendDir,
            'src',
            'index.js'
        );

        write(entryFile, brokenNestedCjsSource());
        copyAuthModule(
            path.join(backendDir, 'modules', 'auth')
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

        const workspaceExpress = path.join(
            ROOT,
            'node_modules',
            'express'
        );
        const workspaceMysql2 = path.join(
            ROOT,
            'node_modules',
            'mysql2'
        );

        if (fs.existsSync(workspaceExpress)) {
            fs.symlinkSync(
                workspaceExpress,
                path.join(backendDir, 'node_modules', 'express'),
                'junction'
            );
        }

        if (fs.existsSync(workspaceMysql2)) {
            fs.symlinkSync(
                workspaceMysql2,
                path.join(backendDir, 'node_modules', 'mysql2'),
                'junction'
            );
        }

        for (const dep of [
            'bcryptjs',
            'express-session',
            'dotenv'
        ]) {

            const from = path.join(
                ROOT,
                'node_modules',
                dep
            );

            const to = path.join(
                backendDir,
                'node_modules',
                dep
            );

            if (
                fs.existsSync(from) &&
                !fs.existsSync(to)
            ) {
                fs.symlinkSync(from, to, 'junction');
            }
        }

        // Also stub dotenv as no-op if missing.
        if (
            !fs.existsSync(
                path.join(backendDir, 'node_modules', 'dotenv')
            )
        ) {
            write(
                path.join(
                    backendDir,
                    'node_modules',
                    'dotenv',
                    'package.json'
                ),
                JSON.stringify({
                    name: 'dotenv',
                    version: '16.0.0',
                    main: 'index.js'
                }, null, 2)
            );
            write(
                path.join(
                    backendDir,
                    'node_modules',
                    'dotenv',
                    'index.js'
                ),
                'module.exports = { config() { return {}; } };\n'
            );
        }

        const repaired = ensureBackendMount(
            fs.readFileSync(entryFile, 'utf8'),
            {
                backendDir,
                entryFile,
                moduleDestination: 'modules/auth'
            }
        );

        assert.equal(repaired.changed, true);
        assertValidJavaScript(
            repaired.source,
            'runtime repaired CJS'
        );
        fs.writeFileSync(entryFile, repaired.source);

        // Force ephemeral port and print it for the parent.
        let source = fs.readFileSync(entryFile, 'utf8');
        source = source.replace(
            /const PORT = process\.env\.PORT \|\| 0;/,
            'const PORT = 0;'
        );
        source = source.replace(
            /app\.listen\(PORT,\s*\(\)\s*=>\s*\{[\s\S]*?\}\);/,
            'const __server = app.listen(PORT, "127.0.0.1", () => {\n' +
            '  const addr = __server.address();\n' +
            '  console.log("AIBIT_LISTEN_PORT=" + addr.port);\n' +
            '});'
        );

        assertValidJavaScript(
            source,
            'runtime listen rewrite'
        );
        fs.writeFileSync(entryFile, source);

        write(
            path.join(backendDir, '.env'),
            [
                `DB_HOST=${process.env.DB_HOST || '127.0.0.1'}`,
                `DB_PORT=${process.env.DB_PORT || '3306'}`,
                `DB_USER=${process.env.DB_USER || 'root'}`,
                `DB_PASSWORD=${process.env.DB_PASSWORD || ''}`,
                `DB_NAME=${dbName}`,
                `SESSION_SECRET=${'a'.repeat(64)}`,
                ''
            ].join('\n')
        );

        const child = spawn(
            process.execPath,
            [entryFile],
            {
                cwd: backendDir,
                env: {
                    ...process.env,
                    DB_HOST: process.env.DB_HOST || '127.0.0.1',
                    DB_PORT: process.env.DB_PORT || '3306',
                    DB_USER: process.env.DB_USER || 'root',
                    DB_PASSWORD: process.env.DB_PASSWORD || '',
                    DB_NAME: dbName,
                    SESSION_SECRET: 'a'.repeat(64)
                },
                stdio: ['ignore', 'pipe', 'pipe']
            }
        );

        let port = null;
        let stderr = '';

        try {

            port = await new Promise((resolve, reject) => {

                const timer = setTimeout(() => {
                    reject(
                        new Error(
                            `Server did not start.\n${stderr}`
                        )
                    );
                }, 20000);

                child.stdout.on('data', chunk => {
                    const text = String(chunk);
                    const match = text.match(
                        /AIBIT_LISTEN_PORT=(\d+)/
                    );
                    if (match) {
                        clearTimeout(timer);
                        resolve(Number(match[1]));
                    }
                });

                child.stderr.on('data', chunk => {
                    stderr += String(chunk);
                });

                child.on('exit', code => {
                    clearTimeout(timer);
                    reject(
                        new Error(
                            `Server exited early (${code}): ${stderr}`
                        )
                    );
                });
            });

            const csrf = await request(
                port,
                'GET',
                '/auth/csrf'
            );

            assert.equal(
                csrf.status,
                200,
                csrf.body
            );
            assert.match(csrf.body, /csrfToken|token/i);

            const missing = await request(
                port,
                'GET',
                '/definitely-missing'
            );

            assert.equal(missing.status, 404);

        } finally {

            child.kill('SIGTERM');

            await new Promise(resolve => {
                child.on('exit', resolve);
                setTimeout(resolve, 2000);
            });

            fs.rmSync(backendDir, {
                recursive: true,
                force: true
            });
        }
    }
);
