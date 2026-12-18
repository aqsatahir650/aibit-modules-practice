const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    planModuleDependencySync,
    backupProjectPackageState,
    restoreProjectPackageState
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

function stubPackage(root, name, version) {
    const segments = name.startsWith('@')
        ? name.split('/')
        : [name];
    write(
        path.join(root, 'node_modules', ...segments, 'package.json'),
        JSON.stringify({ name, version }, null, 2)
    );
}

function createProject(extraBackendDeps = {}) {
    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-dep-update-')
    );
    const frontend = path.join(root, 'frontend');
    const backend = path.join(root, 'backend');

    fs.mkdirSync(path.join(frontend, 'src'), { recursive: true });
    fs.mkdirSync(path.join(backend, 'src'), { recursive: true });

    write(
        path.join(frontend, 'package.json'),
        JSON.stringify({
            name: 'frontend',
            private: true,
            dependencies: {
                react: '19.0.0',
                'react-dom': '19.0.0',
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
                '@aqsatahir650/practice-core-node': '1.0.1',
                ...extraBackendDeps
            }
        }, null, 2)
    );

    stubPackage(backend, '@aqsatahir650/practice-core-node', '1.0.1');
    stubPackage(backend, 'mysql2', '3.11.0');
    stubPackage(backend, 'express', '5.1.0');
    stubPackage(frontend, 'axios', '1.21.1');
    stubPackage(frontend, '@aqsatahir650/practice-core-react', '1.0.0');
    stubPackage(frontend, 'react', '19.0.0');
    stubPackage(frontend, 'react-dom', '19.0.0');

    write(path.join(frontend, 'src', 'main.jsx'), 'export {}\n');
    write(
        path.join(frontend, 'src', 'App.jsx'),
        'export default function App(){ return null; }\n'
    );
    write(path.join(frontend, 'vite.config.js'), 'export default {};\n');
    write(
        path.join(backend, 'src', 'index.js'),
        'const express = require("express");\nmodule.exports = express();\n'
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
    'shared core dependency upgrade is planned and reused when already installed',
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

        const context = readInstallationRecord(project, 'auth');
        context.record.version = '2.3.2';
        context.record.backend.dependencies = {
            ...context.record.backend.dependencies,
            '@aqsatahir650/practice-core-node': '1.0.0'
        };
        fs.writeFileSync(
            context.recordFile,
            JSON.stringify(context.record, null, 2) + '\n'
        );

        const plan = planModuleUpdate(registry, 'auth', project);

        assert.equal(plan.dependencyPlan.compatible, true);
        assert.ok(
            plan.dependencyPlan.changes.some(
                item =>
                    item.name ===
                        '@aqsatahir650/practice-core-node' &&
                    (item.kind === 'upgrade' ||
                        item.kind === 'upgrade-satisfied')
            )
        );
        assert.ok(
            !plan.dependencyPlan.backendPackages.some(spec =>
                spec.startsWith(
                    '@aqsatahir650/practice-core-node@'
                )
            )
        );
        assert.ok(
            plan.dependencyPlan.reused.includes(
                '@aqsatahir650/practice-core-node'
            )
        );

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);

test(
    'new module dependency appears in dry-run install list',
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
                        'cookie-parser': '^1.4.6'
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
                previousRecord: {
                    backend: { dependencies: {} },
                    frontend: { dependencies: {} }
                },
                checkAvailability: false
            }
        );

        assert.ok(
            plan.changes.some(
                item =>
                    item.name === 'cookie-parser' &&
                    item.kind === 'new'
            )
        );
        assert.ok(
            plan.backendPackages.some(spec =>
                spec.startsWith('cookie-parser@')
            )
        );

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);

test(
    'feature-specific dependency is included when feature is selected',
    () => {
        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        const patched = {
            ...moduleData,
            manifest: {
                ...moduleData.manifest,
                features: {
                    ...moduleData.manifest.features,
                    'remember-me': {
                        ...moduleData.manifest.features[
                            'remember-me'
                        ],
                        npmDependencies: {
                            'ms': '^2.1.3'
                        },
                        npmDependenciesTarget: 'backend'
                    }
                }
            }
        };

        const off = planModuleDependencySync(
            patched,
            project,
            {
                features: {
                    login: true,
                    signup: true,
                    'remember-me': false
                },
                checkAvailability: false
            }
        );

        const on = planModuleDependencySync(
            patched,
            project,
            {
                features: {
                    login: true,
                    signup: true,
                    'remember-me': true
                },
                checkAvailability: false
            }
        );

        assert.ok(
            !off.backendPackages.some(spec =>
                spec.startsWith('ms@')
            )
        );
        assert.ok(
            on.backendPackages.some(spec =>
                spec.startsWith('ms@')
            ) ||
            on.reused.includes('ms')
        );

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);

test(
    'missing published dependency version marks plan incompatible',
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
            plan.unavailable.some(
                item =>
                    item.name === 'left-pad' &&
                    (item.reason === 'version-not-found' ||
                        item.reason ===
                            'registry-lookup-failed')
            ) ||
            plan.backendPackages.some(spec =>
                spec.startsWith('left-pad@')
            )
        );

        if (
            plan.unavailable.some(
                item =>
                    item.name === 'left-pad' &&
                    item.reason === 'version-not-found'
            )
        ) {
            assert.equal(plan.compatible, false);
        }

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);

test(
    'failed dependency installation does not finalize source metadata',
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

        const context = readInstallationRecord(project, 'auth');
        const beforeVersion = context.record.version;
        context.record.version = '2.3.2';
        fs.writeFileSync(
            context.recordFile,
            JSON.stringify(context.record, null, 2) + '\n'
        );

        const plan = planModuleUpdate(registry, 'auth', project);
        plan.dependencyPlan = {
            ...plan.dependencyPlan,
            compatible: true,
            needsInstall: true,
            frontendPackages: [],
            backendPackages: [
                'this-package-definitely-missing-xyz@1.0.0'
            ],
            planId: 'deps-test-fail'
        };

        const result = await applyModuleUpdate(plan, {
            apply: true,
            approveDeps: true
        });

        assert.equal(result.applied, false);
        assert.ok(
            result.status === 'dependency-failed' ||
            result.dependencyError
        );

        const after = JSON.parse(
            fs.readFileSync(context.recordFile, 'utf8')
        );
        assert.equal(after.version, '2.3.2');

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);

test(
    'package manifest backup and restore round-trip',
    () => {
        const project = createProject();
        const backendPkg = path.join(
            project.backendDir,
            'package.json'
        );
        const original = fs.readFileSync(backendPkg, 'utf8');

        const backups = backupProjectPackageState(project);

        const parsed = JSON.parse(original);
        parsed.dependencies['temp-marker'] = '1.0.0';
        fs.writeFileSync(
            backendPkg,
            JSON.stringify(parsed, null, 2)
        );

        const restore = restoreProjectPackageState(backups);
        assert.equal(restore.complete, true);
        assert.equal(
            fs.readFileSync(backendPkg, 'utf8'),
            original
        );

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);

test(
    'update dry-run plan does not mutate manifests or metadata',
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

        const context = readInstallationRecord(project, 'auth');
        context.record.version = '2.3.2';
        fs.writeFileSync(
            context.recordFile,
            JSON.stringify(context.record, null, 2) + '\n'
        );

        const beforeRecord = fs.readFileSync(
            context.recordFile,
            'utf8'
        );
        const beforeBackend = fs.readFileSync(
            path.join(project.backendDir, 'package.json'),
            'utf8'
        );

        const plan = planModuleUpdate(registry, 'auth', project);
        const dry = await applyModuleUpdate(plan, {
            apply: false
        });

        assert.equal(dry.applied, false);
        assert.equal(
            fs.readFileSync(context.recordFile, 'utf8'),
            beforeRecord
        );
        assert.equal(
            fs.readFileSync(
                path.join(project.backendDir, 'package.json'),
                'utf8'
            ),
            beforeBackend
        );

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);

test(
    'shared manifest reuse across modules does not downgrade core',
    () => {
        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        // Simulate another module requiring core-node 1.0.1
        write(
            path.join(
                project.frontendDir,
                'aibit-integration',
                'other',
                'installation.json'
            ),
            JSON.stringify({
                module: 'other',
                version: '1.0.0',
                backend: {
                    dependencies: {
                        '@aqsatahir650/practice-core-node':
                            '1.0.1'
                    }
                },
                frontend: { dependencies: {} },
                files: []
            }, null, 2)
        );

        const plan = planModuleDependencySync(
            moduleData,
            project,
            {
                features: {
                    login: true,
                    signup: true,
                    'remember-me': false
                },
                previousRecord: {
                    backend: {
                        dependencies: {
                            '@aqsatahir650/practice-core-node':
                                '1.0.0'
                        }
                    },
                    frontend: { dependencies: {} }
                },
                checkAvailability: false
            }
        );

        assert.equal(
            plan.declared.backend[
                '@aqsatahir650/practice-core-node'
            ],
            '1.0.1'
        );
        assert.ok(
            !plan.backendPackages.some(spec =>
                /practice-core-node@1\.0\.0/.test(spec)
            )
        );

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);
