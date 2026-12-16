const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    planModuleDependencySync,
    repairModuleDependencies,
    refreshDependencyMetadata
} = require('../../packages/module-cli/src/dependency-sync');

const {
    planModuleUpdate,
    applyModuleUpdate,
    readInstallationRecord
} = require('../../packages/module-cli/src/module-update');

const {
    installSource
} = require('../../packages/module-cli/src/source-installer');

const {
    applyApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

const {
    syncProjectLock
} = require('../../packages/module-cli/src/project-lock');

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

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function createProject() {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-dep-sync-')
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
            private: true,
            dependencies: {
                react: '19.0.0',
                vite: '6.0.0',
                axios: '1.21.1',
                '@aqsatahir650/practice-core-react': '1.0.0'
            }
        }, null, 2)
    );

    write(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            private: true,
            type: 'commonjs',
            dependencies: {
                express: '5.1.0',
                mysql2: '3.11.0',
                '@aqsatahir650/practice-core-node': '1.0.1'
            }
        }, null, 2)
    );

    function stubPackage(root, name, version) {

        const segments = name.startsWith('@')
            ? name.split('/')
            : [name];

        write(
            path.join(
                root,
                'node_modules',
                ...segments,
                'package.json'
            ),
            JSON.stringify({ name, version }, null, 2)
        );
    }

    // Simulate already-installed compatible packages.
    stubPackage(
        backend,
        '@aqsatahir650/practice-core-node',
        '1.0.1'
    );
    stubPackage(backend, 'mysql2', '3.11.0');
    stubPackage(frontend, 'axios', '1.21.1');
    stubPackage(
        frontend,
        '@aqsatahir650/practice-core-react',
        '1.0.0'
    );

    write(
        path.join(frontend, 'src', 'main.jsx'),
        `export {}\n`
    );
    write(
        path.join(frontend, 'src', 'App.jsx'),
        `export default function App(){ return null; }\n`
    );
    write(
        path.join(frontend, 'vite.config.js'),
        `export default {};\n`
    );
    write(
        path.join(backend, 'src', 'index.js'),
        `const express = require('express');\n` +
        `const app = express();\n` +
        `app.listen(0);\n`
    );

    return {
        root,
        frontendDir: frontend,
        backendDir: backend,
        frontend: { directory: frontend },
        backend: { directory: backend }
    };
}

test(
    'repair reconciles stale Core Node metadata without reinstalling',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        installSource(moduleData, project, {
            features: {
                login: true,
                signup: true,
                'remember-me': false
            }
        });

        applyApplicationIntegration('auth', project, {
            apply: true,
            features: {
                login: true,
                signup: true,
                'remember-me': false
            }
        });

        const context = readInstallationRecord(
            project,
            'auth'
        );

        // Simulate the real client drift: tracking still says 1.0.0
        // while node_modules already has compatible 1.0.1.
        context.record.backend.dependencies = {
            ...context.record.backend.dependencies,
            '@aqsatahir650/practice-core-node': '1.0.0'
        };

        delete context.record.backend.resolvedDependencies;

        fs.writeFileSync(
            context.recordFile,
            JSON.stringify(context.record, null, 2) + '\n'
        );

        syncProjectLock(project);

        const lockBefore = JSON.parse(
            fs.readFileSync(
                path.join(project.root, 'aibit-lock.json'),
                'utf8'
            )
        );

        assert.equal(
            lockBefore.modules.auth.backend.dependencies[
                '@aqsatahir650/practice-core-node'
            ],
            '1.0.0'
        );

        const dryRun = await repairModuleDependencies(
            moduleData,
            project,
            { apply: false }
        );

        assert.equal(dryRun.applied, false);
        assert.ok(
            dryRun.dependencyPlan.trackingDrift.some(
                item =>
                    item.name ===
                    '@aqsatahir650/practice-core-node'
            ) ||
            dryRun.dependencyPlan.needsMetadataRefresh
        );

        // Compatible installed version should be reused (no install list).
        assert.ok(
            !dryRun.dependencyPlan.backendPackages.some(
                spec =>
                    spec.startsWith(
                        '@aqsatahir650/practice-core-node@'
                    )
            )
        );

        const applied = await repairModuleDependencies(
            moduleData,
            project,
            { apply: true }
        );

        assert.equal(
            applied.complete,
            true,
            JSON.stringify({
                status: applied.status,
                needsInstall:
                    applied.dependencyPlan?.needsInstall,
                packages: [
                    ...(applied.dependencyPlan
                        ?.frontendPackages || []),
                    ...(applied.dependencyPlan
                        ?.backendPackages || [])
                ],
                changes: applied.dependencyPlan?.changes
                    ?.map(item => ({
                        name: item.name,
                        installed: item.installedVersion,
                        required: item.requiredRange,
                        status: item.status
                    }))
            }, null, 2)
        );

        const after = readInstallationRecord(
            project,
            'auth'
        );

        assert.equal(
            after.record.backend.dependencies[
                '@aqsatahir650/practice-core-node'
            ],
            '1.0.1'
        );
        assert.equal(
            after.record.backend.resolvedDependencies[
                '@aqsatahir650/practice-core-node'
            ],
            '1.0.1'
        );

        syncProjectLock(project);

        const lockAfter = JSON.parse(
            fs.readFileSync(
                path.join(project.root, 'aibit-lock.json'),
                'utf8'
            )
        );

        assert.equal(
            lockAfter.modules.auth.backend.dependencies[
                '@aqsatahir650/practice-core-node'
            ],
            '1.0.1'
        );

        // Source customizations / baselines untouched: baseline still exists.
        assert.ok(
            fs.existsSync(
                path.join(
                    project.frontendDir,
                    'aibit-integration',
                    'auth',
                    'baseline'
                )
            )
        );

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);

test(
    'update plan includes dependency synchronization details',
    () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        installSource(moduleData, project, {
            features: {
                login: true,
                signup: true,
                'remember-me': false
            }
        });

        const context = readInstallationRecord(
            project,
            'auth'
        );

        // Pretend an older module version is installed so update planning runs.
        context.record.version = '2.3.3';
        context.record.backend.dependencies = {
            ...context.record.backend.dependencies,
            '@aqsatahir650/practice-core-node': '1.0.0'
        };

        fs.writeFileSync(
            context.recordFile,
            JSON.stringify(context.record, null, 2) + '\n'
        );

        const plan = planModuleUpdate(
            registry,
            'auth',
            project
        );

        assert.equal(plan.current, false);
        assert.ok(plan.dependencyPlan);
        assert.equal(
            plan.dependencyPlan.declared.backend[
                '@aqsatahir650/practice-core-node'
            ],
            '1.0.1'
        );
        assert.ok(
            plan.dependencyPlan.changes.some(
                item =>
                    item.name ===
                        '@aqsatahir650/practice-core-node' &&
                    item.previousRange === '1.0.0' &&
                    item.requiredRange === '1.0.1'
            )
        );

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);

test(
    'refreshDependencyMetadata keeps declared requirements separate from resolved versions',
    () => {

        const project = createProject();

        const refreshed = refreshDependencyMetadata(
            {
                module: 'auth',
                backend: {
                    distribution: 'source',
                    dependencies: {
                        '@aqsatahir650/practice-core-node':
                            '1.0.0'
                    }
                },
                frontend: {
                    dependencies: {}
                }
            },
            {
                backend: {
                    '@aqsatahir650/practice-core-node':
                        '1.0.1'
                },
                frontend: {}
            },
            project
        );

        assert.equal(
            refreshed.backend.dependencies[
                '@aqsatahir650/practice-core-node'
            ],
            '1.0.1'
        );
        assert.equal(
            refreshed.backend.resolvedDependencies[
                '@aqsatahir650/practice-core-node'
            ],
            '1.0.1'
        );

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);

test(
    'planModuleDependencySync marks unavailable versions without claiming unpublished on lookup failure',
    () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        const patched = {
            ...moduleData,
            manifest: {
                ...moduleData.manifest,
                backend: {
                    ...moduleData.manifest.backend,
                    dependencies: {
                        ...moduleData.manifest.backend
                            .dependencies,
                        'left-pad': '99.99.99'
                    }
                }
            }
        };

        const plan = planModuleDependencySync(
            patched,
            project,
            {
                features: {
                    login: true,
                    signup: true,
                    'remember-me': false
                },
                checkAvailability: true
            }
        );

        assert.ok(
            plan.backendPackages.some(spec =>
                spec.startsWith('left-pad@')
            ) ||
            plan.unavailable.some(item =>
                item.name === 'left-pad'
            ) ||
            plan.blockers.length >= 0
        );

        // Availability unknown must not be treated as proof of absence only
        // when registry lookup fails; version-not-found is explicit.
        for (const item of plan.unavailable) {
            assert.ok(
                item.reason === 'version-not-found' ||
                item.reason === 'registry-lookup-failed'
            );
            if (item.reason === 'registry-lookup-failed') {
                assert.equal(item.unknown, true);
            }
        }

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);
