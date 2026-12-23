const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
    execNpmSync
} = require('../helpers/npm-exec.cjs');

const {
    withRegistry,
    retrieveRegistry
} = require('../../packages/module-cli/src/registry-provider');

const {
    loadModule,
    loadRegistry
} = require('../../packages/module-cli/src/source-registry');

const ROOT = path.resolve(__dirname, '..', '..');

function createLocalRegistryFixture() {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-local-registry-')
    );

    const moduleDir = path.join(root, 'auth');

    fs.mkdirSync(moduleDir, { recursive: true });

    const manifest = {
        schemaVersion: 1,
        name: 'auth',
        title: 'Authentication',
        version: '9.9.9',
        description: 'Fixture auth module',
        distribution: 'hybrid',
        features: {
            login: {
                label: 'Login',
                required: true,
                default: true
            }
        },
        environment: { backend: {} },
        compatibility: {
            node: '^22.0.0 || ^24.0.0 || ^26.0.0',
            react: '^18.2.0 || ^19.0.0',
            reactDom: '^18.2.0 || ^19.0.0',
            express: '^4.0.0 || ^5.0.0',
            frameworks: ['vite', 'nextjs'],
            languages: ['javascript', 'typescript'],
            databases: ['mysql']
        },
        backend: {
            distribution: 'source',
            source: 'backend',
            destination: 'modules/auth',
            dependencies: {}
        },
        frontend: {
            distribution: 'source',
            source: 'frontend',
            destination: 'src/modules/auth',
            dependencies: {}
        },
        migrations: {
            source: 'migrations',
            automatic: false
        },
        integration: {
            templates: 'templates',
            adapters: ['vite-react']
        }
    };

    fs.writeFileSync(
        path.join(moduleDir, 'module.json'),
        JSON.stringify(manifest, null, 2) + '\n'
    );

    fs.mkdirSync(path.join(moduleDir, 'frontend'), {
        recursive: true
    });

    fs.writeFileSync(
        path.join(moduleDir, 'frontend', 'index.js'),
        "export const name = 'auth';\n"
    );

    fs.mkdirSync(path.join(moduleDir, 'backend'), {
        recursive: true
    });

    fs.writeFileSync(
        path.join(moduleDir, 'backend', 'index.js'),
        'export function mountAuthModule() {}\n'
    );

    const files = [
        'module.json',
        'frontend/index.js',
        'backend/index.js'
    ].map(relative => {

        const absolute = path.join(
            moduleDir,
            ...relative.split('/')
        );

        const buffer = fs.readFileSync(absolute);

        return {
            path: relative,
            sha256: require('node:crypto')
                .createHash('sha256')
                .update(buffer)
                .digest('hex'),
            size: buffer.length
        };
    });

    fs.writeFileSync(
        path.join(moduleDir, 'files.json'),
        JSON.stringify({
            module: 'auth',
            version: '9.9.9',
            algorithm: 'sha256',
            files
        }, null, 2) + '\n'
    );

    fs.writeFileSync(
        path.join(root, 'registry.json'),
        JSON.stringify({
            schemaVersion: 1,
            name: 'Fixture Registry',
            version: '9.9.9',
            description: 'Async cleanup fixture',
            modules: [
                {
                    name: 'auth',
                    title: 'Authentication',
                    manifest: 'auth/module.json',
                    status: 'ready',
                    version: '9.9.9',
                    inventory: 'auth/files.json'
                }
            ]
        }, null, 2) + '\n'
    );

    return root;
}

test('built and packed registry packages contain auth-advanced source', () => {

    const builtAuth = path.join(
        ROOT,
        'packages',
        'module-registry',
        'registry',
        'auth-advanced'
    );

    assert.ok(
        fs.existsSync(builtAuth),
        'built registry must contain auth-advanced/'
    );

    assert.ok(
        fs.existsSync(
            path.join(builtAuth, 'frontend')
        )
    );

    assert.ok(
        fs.existsSync(
            path.join(builtAuth, 'backend')
        )
    );

    assert.equal(
        fs.existsSync(
            path.join(
                ROOT,
                'packages',
                'module-registry',
                'registry',
                'auth'
            )
        ),
        false
    );
});

test('withRegistry keeps sources available during async selection', async () => {

    const registryDir = createLocalRegistryFixture();

    let existedDuringAwait = false;

    await withRegistry(
        { localDirectory: registryDir },
        async (registry) => {

            await new Promise(resolve =>
                setTimeout(resolve, 75)
            );

            existedDuringAwait = fs.existsSync(
                path.join(
                    registryDir,
                    'auth',
                    'module.json'
                )
            );

            const moduleData = loadModule(
                registry,
                'auth'
            );

            assert.equal(
                moduleData.manifest.name,
                'auth'
            );
        }
    );

    assert.equal(existedDuringAwait, true);

    fs.rmSync(registryDir, {
        recursive: true,
        force: true
    });
});

test('withRegistry cleans retrieved archive registry only after async handler completes', async () => {

    const packDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-pack-registry-')
    );

    execNpmSync(
        [
            'pack',
            '--ignore-scripts',
            '--pack-destination',
            packDir
        ],
        {
            cwd: path.join(
                ROOT,
                'packages',
                'module-registry'
            ),
            stdio: 'pipe',
            windowsHide: true
        }
    );

    const archiveName = fs.readdirSync(packDir)
        .find(name =>
            name.includes('practice-module-registry') &&
            name.endsWith('.tgz')
        );

    assert.ok(archiveName, 'registry tarball missing');

    const archive = path.join(packDir, archiveName);

    let tempDirectory = null;
    let existedDuringAwait = false;

    await withRegistry(
        {
            archive,
            version: '3.0.1'
        },
        async (registry, provider) => {

            tempDirectory = provider.directory;

            const authPath = path.join(
                tempDirectory,
                'auth-advanced'
            );

            assert.ok(fs.existsSync(authPath));

            // Simulate interactive prompt latency.
            await new Promise(resolve =>
                setTimeout(resolve, 100)
            );

            existedDuringAwait = fs.existsSync(
                authPath
            );

            const moduleData = loadModule(
                registry,
                'auth-advanced'
            );

            assert.equal(
                moduleData.manifest.name,
                'auth-advanced'
            );

            assert.ok(
                fs.existsSync(
                    path.join(
                        moduleData.directory,
                        'frontend'
                    )
                )
            );
        }
    );

    assert.equal(existedDuringAwait, true);
    assert.ok(tempDirectory);
    assert.equal(
        fs.existsSync(tempDirectory),
        false,
        'temporary registry must be cleaned after completion'
    );

    fs.rmSync(packDir, {
        recursive: true,
        force: true
    });
});

test('legacy non-awaited async handler deletes registry before await completes', async () => {

    // Documents the 2.0.1 race: returning a Promise from try/finally
    // without await runs cleanup before async work finishes.

    const registryDir = createLocalRegistryFixture();
    const tempCopy = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-async-bug-')
    );

    fs.cpSync(registryDir, tempCopy, {
        recursive: true
    });

    const buggyProvider = {
        directory: tempCopy,
        cleanup() {
            fs.rmSync(tempCopy, {
                recursive: true,
                force: true
            });
        }
    };

    function buggyWithRegistry(handler) {

        try {
            return handler(
                loadRegistry(buggyProvider.directory),
                buggyProvider
            );
        } finally {
            buggyProvider.cleanup();
        }
    }

    let existedAfterDelay = true;

    const pending = buggyWithRegistry(async () => {

        await new Promise(resolve =>
            setTimeout(resolve, 50)
        );

        existedAfterDelay = fs.existsSync(
            path.join(tempCopy, 'auth')
        );
    });

    await pending;

    assert.equal(
        existedAfterDelay,
        false,
        'documents the pre-fix race'
    );

    fs.rmSync(registryDir, {
        recursive: true,
        force: true
    });
});

test(
    'unavailable registry versions surface actionable recovery guidance',
    () => {

        assert.throws(
            () => retrieveRegistry({
                version: '0.0.0',
                forceRefresh: true
            }),
            error => {
                assert.match(
                    String(error.message),
                    /Module registry 0\.0\.0 is unavailable/
                );
                assert.match(
                    String(error.message),
                    /--registry-dir/
                );
                assert.match(
                    String(error.message),
                    /--registry-file/
                );
                return true;
            }
        );
    }
);
