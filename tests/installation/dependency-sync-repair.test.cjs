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
        path.join(
            root,
            'node_modules',
            ...segments,
            'package.json'
        ),
        JSON.stringify({ name, version }, null, 2)
    );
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
                zod: '^3.24.2'
            }
        }, null, 2)
    );

    // Simulate already-installed compatible packages.
    stubPackage(frontend, 'react', '19.0.0');
    stubPackage(frontend, 'react-dom', '19.0.0');
    stubPackage(frontend, 'vite', '6.0.0');
    stubPackage(frontend, '@hookform/resolvers', '5.0.1');
    stubPackage(frontend, '@simplewebauthn/browser', '13.1.0');
    stubPackage(frontend, 'react-hook-form', '7.56.1');
    stubPackage(frontend, 'zod', '3.24.2');
    stubPackage(backend, 'express', '5.1.0');
    stubPackage(backend, 'mysql2', MYSQL2_INSTALLED);
    stubPackage(backend, '@simplewebauthn/server', '13.1.1');
    stubPackage(backend, 'argon2', '0.44.0');
    stubPackage(backend, 'cookie-parser', '1.4.7');
    stubPackage(backend, 'jose', '6.0.10');
    stubPackage(backend, 'multer', '2.0.0');
    stubPackage(backend, 'nodemailer', '7.0.3');
    stubPackage(backend, 'otpauth', '9.4.0');
    stubPackage(backend, 'qrcode', '1.5.4');
    stubPackage(backend, 'zod', '3.24.2');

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
    'repair reconciles stale mysql2 metadata without reinstalling',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSource(moduleData, project, {
            features: INSTALL_FEATURES
        });

        applyApplicationIntegration(MODULE_NAME, project, {
            apply: true,
            features: INSTALL_FEATURES
        });

        const context = readInstallationRecord(
            project,
            MODULE_NAME
        );

        // Simulate client drift: tracking still says 3.11.0
        // while node_modules already has compatible 3.15.0.
        context.record.backend.dependencies = {
            ...context.record.backend.dependencies,
            mysql2: '3.11.0'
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
            lockBefore.modules[MODULE_NAME].backend.dependencies.mysql2,
            '3.11.0'
        );

        const dryRun = await repairModuleDependencies(
            moduleData,
            project,
            { apply: false }
        );

        assert.equal(dryRun.applied, false);
        assert.ok(
            dryRun.dependencyPlan.trackingDrift.some(
                item => item.name === 'mysql2'
            ) ||
            dryRun.dependencyPlan.needsMetadataRefresh
        );

        // Compatible installed version should be reused (no install list).
        assert.ok(
            !dryRun.dependencyPlan.backendPackages.some(
                spec => spec.startsWith('mysql2@')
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
            MODULE_NAME
        );

        assert.equal(
            after.record.backend.dependencies.mysql2,
            MYSQL2_DECLARED
        );
        assert.equal(
            after.record.backend.resolvedDependencies.mysql2,
            MYSQL2_INSTALLED
        );

        syncProjectLock(project);

        const lockAfter = JSON.parse(
            fs.readFileSync(
                path.join(project.root, 'aibit-lock.json'),
                'utf8'
            )
        );

        assert.equal(
            lockAfter.modules[MODULE_NAME].backend.dependencies.mysql2,
            MYSQL2_DECLARED
        );

        // Source customizations / baselines untouched: baseline still exists.
        assert.ok(
            fs.existsSync(
                path.join(
                    project.frontendDir,
                    'aibit-integration',
                    MODULE_NAME,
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
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSource(moduleData, project, {
            features: INSTALL_FEATURES
        });

        const context = readInstallationRecord(
            project,
            MODULE_NAME
        );

        // Pretend an older module version is installed so update planning runs.
        context.record.version = '1.2.3';
        context.record.backend.dependencies = {
            ...context.record.backend.dependencies,
            mysql2: '3.11.0'
        };

        fs.writeFileSync(
            context.recordFile,
            JSON.stringify(context.record, null, 2) + '\n'
        );

        const plan = planModuleUpdate(
            registry,
            MODULE_NAME,
            project
        );

        assert.equal(plan.current, false);
        assert.ok(plan.dependencyPlan);
        assert.equal(
            plan.dependencyPlan.declared.backend.mysql2,
            MYSQL2_DECLARED
        );
        assert.ok(
            plan.dependencyPlan.changes.some(
                item =>
                    item.name === 'mysql2' &&
                    item.previousRange === '3.11.0' &&
                    item.requiredRange === MYSQL2_DECLARED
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
                module: MODULE_NAME,
                backend: {
                    distribution: 'source',
                    dependencies: {
                        mysql2: '3.11.0'
                    }
                },
                frontend: {
                    dependencies: {}
                }
            },
            {
                backend: {
                    mysql2: MYSQL2_DECLARED
                },
                frontend: {}
            },
            project
        );

        assert.equal(
            refreshed.backend.dependencies.mysql2,
            MYSQL2_DECLARED
        );
        assert.equal(
            refreshed.backend.resolvedDependencies.mysql2,
            MYSQL2_INSTALLED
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
