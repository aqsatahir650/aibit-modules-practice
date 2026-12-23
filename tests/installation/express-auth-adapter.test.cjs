const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const {
    ensureBackendMount,
    resolveAuthModuleSpecifier,
    isCatchAllRegisteredBeforeAuthMount,
    findCatchAllNotFoundMatch
} = require('../../packages/module-cli/src/adapters/express-auth');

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
