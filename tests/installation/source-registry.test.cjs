const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    loadRegistry,
    listModules,
    loadModule
} = require(
    '../../packages/module-cli/src/source-registry.js'
);

const REGISTRY_DIR = path.resolve(
    __dirname,
    '../../packages/module-registry/registry'
);

function createTemporaryRegistry(t) {

    const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-test-')
    );

    const destination = path.join(
        directory,
        'registry'
    );

    fs.cpSync(REGISTRY_DIR, destination, {
        recursive: true
    });

    t.after(() => {
        fs.rmSync(directory, {
            recursive: true,
            force: true
        });
    });

    return destination;
}

test('loads the source registry', () => {

    const registry = loadRegistry(REGISTRY_DIR);

    assert.equal(registry.version, '2.5.4');
});

test('discovers ready modules dynamically', () => {

    const registry = loadRegistry(REGISTRY_DIR);
    const modules = listModules(registry);

    assert.deepEqual(
        modules.map(module => module.name).sort(),
        ['auth', 'auth-advanced']
    );
});

test('excludes unfinished booking module', () => {

    const registry = loadRegistry(REGISTRY_DIR);
    const modules = listModules(registry);

    assert.equal(
        modules.some(module => module.name === 'booking'),
        false
    );
});

test('loads authentication without preview flag', () => {

    const registry = loadRegistry(REGISTRY_DIR);

    const result = loadModule(registry, 'auth');

    assert.equal(result.manifest.name, 'auth');

    assert.equal(result.manifest.version, '2.3.4');

    assert.equal(result.inventory.files.length, 24);
});

test('rejects preview modules when preview is disabled', () => {

    const registry = loadRegistry(REGISTRY_DIR);

    const previewRegistry = {
        ...registry,
        modules: registry.modules.map(module => ({
            ...module,
            status: 'preview'
        }))
    };

    assert.throws(
        () => loadModule(previewRegistry, 'auth'),
        /not ready/
    );
});

test('rejects unavailable modules', () => {

    const registry = loadRegistry(REGISTRY_DIR);

    assert.throws(
        () => loadModule(registry, 'unknown'),
        /Module not available/
    );
});

test('detects modified source files', t => {

    const directory = createTemporaryRegistry(t);

    const file = path.join(
        directory,
        'auth/frontend/components/Login.jsx'
    );

    const content = fs.readFileSync(file);

    content[0] ^= 1;

    fs.writeFileSync(file, content);

    const registry = loadRegistry(directory);

    assert.throws(
        () => loadModule(registry, 'auth', {
            allowPreview: true
        }),
        /Checksum mismatch/
    );
});

test('detects unexpected source files', t => {

    const directory = createTemporaryRegistry(t);

    fs.writeFileSync(
        path.join(directory, 'auth/unexpected.js'),
        '// Unexpected file'
    );

    const registry = loadRegistry(directory);

    assert.throws(
        () => loadModule(registry, 'auth', {
            allowPreview: true
        }),
        /missing or untracked/
    );
});

test('rejects unsafe inventory paths', t => {

    const directory = createTemporaryRegistry(t);

    const inventoryPath = path.join(
        directory,
        'auth/files.json'
    );

    const inventory = JSON.parse(
        fs.readFileSync(inventoryPath, 'utf8')
    );

    inventory.files[0].path = '../outside.js';

    fs.writeFileSync(
        inventoryPath,
        JSON.stringify(inventory)
    );

    const registry = loadRegistry(directory);

    assert.throws(
        () => loadModule(registry, 'auth', {
            allowPreview: true
        }),
        /Unsafe path/
    );
});