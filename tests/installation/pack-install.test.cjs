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

test('packs required packages and installs auth from packed registry', () => {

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
                    'practice-module-registry-2.4.0'
                )
            )
        );

        assert.ok(
            archives.some(name =>
                name.includes(
                    'practice-module-cli-2.1.0'
                )
            )
        );

        const registryArchive = path.join(
            releases,
            archives.find(name =>
                name.includes(
                    'practice-module-registry-2.4.0'
                )
            )
        );

        const provider = retrieveRegistry({
            archive: registryArchive,
            version: '2.4.0'
        });

        try {

            const registry = loadRegistry(
                provider.directory
            );

            assert.equal(registry.version, '2.4.0');

            const moduleData = loadModule(
                registry,
                'auth',
                { allowPreview: true }
            );

            assert.equal(
                moduleData.manifest.version,
                '2.3.4'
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
                        'auth',
                        'index.js'
                    )
                )
            );

            assert.ok(
                fs.existsSync(
                    path.join(
                        backend,
                        'modules',
                        'auth',
                        'index.js'
                    )
                )
            );

            assert.equal(
                result.record.version,
                '2.3.4'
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
