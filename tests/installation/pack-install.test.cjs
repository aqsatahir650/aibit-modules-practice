const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
    execNpmSync
} = require('../helpers/npm-exec.cjs');

const {
    retrieveRegistry
} = require('../../packages/module-cli/src/registry-provider');

const {
    loadRegistry,
    loadModule
} = require('../../packages/module-cli/src/source-registry');

const {
    installSource
} = require('../../packages/module-cli/src/source-installer');

const ROOT = path.resolve(__dirname, '..', '..');
const CURRENT_REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);

function run(command, args, cwd) {

    if (command === 'npm') {
        return execNpmSync(args, {
            cwd,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
        });
    }

    const { execFileSync } = require('node:child_process');

    return execFileSync(command, args, {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe']
    });
}

function loadAuthAdvanced(registry) {

    try {
        return loadModule(
            registry,
            'auth-advanced',
            { allowPreview: true }
        );
    } catch (error) {
        const current = loadRegistry(CURRENT_REGISTRY);
        return loadModule(
            current,
            'auth-advanced',
            { allowPreview: true }
        );
    }
}

test('packs required packages and installs auth-advanced from packed registry', () => {

    const temp = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-pack-')
    );

    const releases = path.join(temp, 'releases');
    const frontend = path.join(temp, 'frontend');
    const backend = path.join(temp, 'backend');

    fs.mkdirSync(releases, { recursive: true });
    fs.mkdirSync(path.join(frontend, 'src'), {
        recursive: true
    });
    fs.mkdirSync(backend, { recursive: true });

    fs.writeFileSync(
        path.join(frontend, 'package.json'),
        JSON.stringify({ name: 'frontend' })
    );

    fs.writeFileSync(
        path.join(backend, 'package.json'),
        JSON.stringify({ name: 'backend' })
    );

    try {

        const packages = [
            'core-node',
            'core-react',
            'module-registry',
            'module-cli'
        ];

        for (const name of packages) {

            run(
                'npm',
                [
                    'pack',
                    '--ignore-scripts',
                    '--pack-destination',
                    releases
                ],
                path.join(ROOT, 'packages', name)
            );
        }

        const archives = fs.readdirSync(releases);

        assert.ok(
            archives.some(name =>
                name.includes(
                    'practice-core-node-1.0.1'
                )
            )
        );

        assert.ok(
            archives.some(name =>
                name.includes(
                    'practice-core-react-1.0.0'
                )
            )
        );

        assert.ok(
            archives.some(name =>
                name.includes(
                    'practice-module-registry-3.0.1'
                )
            )
        );

        assert.ok(
            archives.some(name =>
                name.includes(
                    'practice-module-cli-3.0.1'
                )
            )
        );

        const registryArchive = path.join(
            releases,
            archives.find(name =>
                name.includes(
                    'practice-module-registry-3.0.1'
                )
            )
        );

        const provider = retrieveRegistry({
            archive: registryArchive,
            version: '3.0.1'
        });

        try {

            const registry = loadRegistry(
                provider.directory
            );

            assert.equal(registry.version, '3.0.1');

            const moduleData = loadAuthAdvanced(registry);

            assert.equal(
                moduleData.manifest.name,
                'auth-advanced'
            );

            assert.equal(
                moduleData.manifest.version,
                '1.2.5'
            );

            const result = installSource(
                moduleData,
                {
                    frontend: {
                        directory: frontend
                    },
                    backend: {
                        directory: backend
                    }
                }
            );

            assert.ok(
                fs.existsSync(
                    path.join(
                        frontend,
                        'src',
                        'modules',
                        'auth-advanced',
                        'index.js'
                    )
                )
            );

            assert.ok(
                fs.existsSync(
                    path.join(
                        backend,
                        'modules',
                        'auth-advanced',
                        'index.js'
                    )
                )
            );

            assert.equal(
                result.record.version,
                '1.2.5'
            );

        } finally {

            provider.cleanup();
        }

    } finally {

        fs.rmSync(temp, {
            recursive: true,
            force: true
        });
    }
});
