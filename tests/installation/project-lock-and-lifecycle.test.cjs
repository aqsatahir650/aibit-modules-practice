const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    syncProjectLock
} = require('../../packages/module-cli/src/project-lock');

const {
    threeWayMergeText
} = require('../../packages/module-cli/src/source-merge');

test('writes aibit-lock.json from installation records', () => {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-lock-')
    );

    const frontend = path.join(root, 'frontend');

    const recordDir = path.join(
        frontend,
        'aibit-integration',
        'auth'
    );

    fs.mkdirSync(recordDir, { recursive: true });

    fs.writeFileSync(
        path.join(recordDir, 'installation.json'),
        JSON.stringify({
            schemaVersion: 2,
            module: 'auth',
            version: '2.3.0',
            registryVersion: '2.3.0',
            backend: {
                distribution: 'source'
            },
            files: []
        }, null, 2)
    );

    const lock = syncProjectLock({
        root,
        frontendDir: frontend
    });

    assert.equal(lock.modules.auth.version, '2.3.0');
    assert.ok(
        fs.existsSync(
            path.join(root, 'aibit-lock.json')
        )
    );

    fs.rmSync(root, {
        recursive: true,
        force: true
    });
});

test('update conflict detection rejects overlapping edits', () => {

    const result = threeWayMergeText(
        'base content\n',
        'customized content\n',
        'upstream content\n'
    );

    assert.equal(result.ok, false);
});

test('module destination mapping is not hardcoded to auth', () => {

    const moduleUpdate = fs.readFileSync(
        path.join(
            __dirname,
            '..',
            '..',
            'packages',
            'module-cli',
            'src',
            'module-update.js'
        ),
        'utf8'
    );

    assert.match(
        moduleUpdate,
        /modules\/\$\{moduleName\}\//
    );

    assert.doesNotMatch(
        moduleUpdate,
        /modules\/auth\//
    );
});
