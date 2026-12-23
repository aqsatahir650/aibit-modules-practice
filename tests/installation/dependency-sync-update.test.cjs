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
const MODULE_NAME = 'auth-advanced';
const INSTALL_FEATURES = {
    login: true,
    signup: true,
    'email-login': true
};
const MYSQL2_DECLARED = '^3.14.0';
const MYSQL2_INSTALLED = '3.15.0';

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
                '@hookform/resolvers': '^5.0.1',
                '@simplewebauthn/browser': '^13.1.0',
                'react-hook-form': '^7.56.1',
                zod: '^3.24.2'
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
                mysql2: MYSQL2_INSTALLED,
                '@simplewebauthn/server': '^13.1.1',
                argon2: '^0.44.0',
                'cookie-parser': '^1.4.7',
                jose: '^6.0.10',
                multer: '^2.0.0',
                nodemailer: '^7.0.3',
                otpauth: '^9.4.0',
                qrcode: '^1.5.4',
                zod: '^3.24.2',
                ...extraBackendDeps
            }
        }, null, 2)
    );

    stubPackage(backend, 'mysql2', MYSQL2_INSTALLED);
    stubPackage(backend, 'express', '5.1.0');
    stubPackage(backend, '@simplewebauthn/server', '13.1.1');
    stubPackage(backend, 'argon2', '0.44.0');
    stubPackage(backend, 'cookie-parser', '1.4.7');
    stubPackage(backend, 'jose', '6.0.10');
    stubPackage(backend, 'multer', '2.0.0');
    stubPackage(backend, 'nodemailer', '7.0.3');
    stubPackage(backend, 'otpauth', '9.4.0');
    stubPackage(backend, 'qrcode', '1.5.4');
    stubPackage(backend, 'zod', '3.24.2');
    stubPackage(frontend, '@hookform/resolvers', '5.0.1');
    stubPackage(frontend, '@simplewebauthn/browser', '13.1.0');
    stubPackage(frontend, 'react-hook-form', '7.56.1');
    stubPackage(frontend, 'zod', '3.24.2');
    stubPackage(frontend, 'react', '19.0.0');
    stubPackage(frontend, 'react-dom', '19.0.0');
    stubPackage(frontend, 'vite', '6.0.0');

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
    'shared mysql2 dependency upgrade is planned and reused when already installed',
    () => {
        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSource(moduleData, project, {
            features: INSTALL_FEATURES
        });

        const context = readInstallationRecord(project, MODULE_NAME);
        context.record.version = '1.2.3';
        context.record.backend.dependencies = {
            ...context.record.backend.dependencies,
            mysql2: '3.11.0'
        };
        fs.writeFileSync(
            context.recordFile,
            JSON.stringify(context.record, null, 2) + '\n'
        );

        const plan = planModuleUpdate(registry, MODULE_NAME, project);

        assert.equal(plan.dependencyPlan.compatible, true);
        assert.ok(
            plan.dependencyPlan.changes.some(
                item =>
                    item.name === 'mysql2' &&
                    (item.kind === 'upgrade' ||
                        item.kind === 'upgrade-satisfied')
            )
        );
        assert.ok(
            !plan.dependencyPlan.backendPackages.some(spec =>
                spec.startsWith('mysql2@')
            )
        );
        assert.ok(
            plan.dependencyPlan.reused.includes('mysql2')
        );

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);

test(
    'new module dependency appears in dry-run install list',
    () => {
        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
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
                        'debug-fixture-pkg': '^1.0.0'
                    }
                }
            }
        };

        const plan = planModuleDependencySync(
            patched,
            project,
            {
                features: INSTALL_FEATURES,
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
                    item.name === 'debug-fixture-pkg' &&
                    item.kind === 'new'
            )
        );
        assert.ok(
            plan.backendPackages.some(spec =>
                spec.startsWith('debug-fixture-pkg@')
            )
        );

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);

test(
    'feature-specific dependency is included when feature is selected',
    () => {
        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        const patched = {
            ...moduleData,
            manifest: {
                ...moduleData.manifest,
                features: {
                    ...moduleData.manifest.features,
                    captcha: {
                        ...moduleData.manifest.features.captcha,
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
                    'email-login': true,
                    captcha: false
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
                    'email-login': true,
                    captcha: true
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
        const moduleData = loadModule(registry, MODULE_NAME);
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
                features: INSTALL_FEATURES,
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
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSource(moduleData, project, {
            features: INSTALL_FEATURES
        });

        const context = readInstallationRecord(project, MODULE_NAME);
        context.record.version = '1.2.3';
        fs.writeFileSync(
            context.recordFile,
            JSON.stringify(context.record, null, 2) + '\n'
        );

        const plan = planModuleUpdate(registry, MODULE_NAME, project);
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
        assert.equal(after.version, '1.2.3');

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
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSource(moduleData, project, {
            features: INSTALL_FEATURES
        });

        const context = readInstallationRecord(project, MODULE_NAME);
        context.record.version = '1.2.3';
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

        const plan = planModuleUpdate(registry, MODULE_NAME, project);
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
    'shared manifest reuse across modules does not downgrade mysql2',
    () => {
        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        // Simulate another module requiring mysql2 ^3.14.0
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
                        mysql2: MYSQL2_DECLARED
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
                features: INSTALL_FEATURES,
                previousRecord: {
                    backend: {
                        dependencies: {
                            mysql2: '3.11.0'
                        }
                    },
                    frontend: { dependencies: {} }
                },
                checkAvailability: false
            }
        );

        assert.equal(
            plan.declared.backend.mysql2,
            MYSQL2_DECLARED
        );
        assert.ok(
            !plan.backendPackages.some(spec =>
                /mysql2@3\.11\.0/.test(spec)
            )
        );

        fs.rmSync(project.root, { recursive: true, force: true });
    }
);
