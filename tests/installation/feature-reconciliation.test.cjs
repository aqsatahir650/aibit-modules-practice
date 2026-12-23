const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    applyEnableFeature,
    planEnableFeature
} = require('../../packages/module-cli/src/feature-lifecycle');

const {
    inspectFeatureState
} = require('../../packages/module-cli/src/feature-state');

const {
    repairModuleIntegration
} = require('../../packages/module-cli/src/setup-runner');

const {
    installSource
} = require('../../packages/module-cli/src/source-installer');

const {
    applyApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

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

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function featureMap(moduleData, enabled = []) {
    const selected = {};

    for (const id of Object.keys(moduleData.manifest.features)) {
        selected[id] = false;
    }

    selected.login = true;
    selected['email-login'] = true;

    for (const id of enabled) {
        selected[id] = true;
    }

    return selected;
}

function stubPackage(root, name, version) {
    const segments = name.startsWith('@')
        ? name.split('/')
        : [name];

    write(
        path.join(root, 'node_modules', ...segments, 'package.json'),
        JSON.stringify({ name, version })
    );
}

function createProject() {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-feature-reconcile-')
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
                'react-hook-form': '7.56.1',
                zod: '3.24.2'
            }
        })
    );

    write(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            type: 'commonjs',
            dependencies: {
                express: '5.1.0',
                mysql2: '3.14.0'
            }
        })
    );

    stubPackage(frontend, 'react', '19.0.0');
    stubPackage(frontend, 'react-dom', '19.0.0');
    stubPackage(frontend, 'vite', '6.0.0');
    stubPackage(frontend, 'react-hook-form', '7.56.1');
    stubPackage(frontend, 'zod', '3.24.2');
    stubPackage(backend, 'express', '5.1.0');
    stubPackage(backend, 'mysql2', '3.14.0');

    write(
        path.join(frontend, 'src', 'main.jsx'),
        `import { StrictMode } from 'react';\n` +
        `import { createRoot } from 'react-dom/client';\n` +
        `import App from './App.jsx';\n` +
        `createRoot(document.getElementById('root')).render(\n` +
        `  <StrictMode><App /></StrictMode>\n` +
        `);\n`
    );

    write(
        path.join(frontend, 'src', 'App.jsx'),
        `export default function App() {\n` +
        `  return <div>Home</div>;\n` +
        `}\n`
    );

    write(
        path.join(frontend, 'vite.config.js'),
        `import { defineConfig } from 'vite';\n` +
        `export default defineConfig({});\n`
    );

    write(
        path.join(backend, 'src', 'index.js'),
        `const express = require('express');\n` +
        `const app = express();\n` +
        `app.use(express.json());\n` +
        `const db = {};\n` +
        `app.listen(5055);\n`
    );

    write(
        path.join(backend, '.env'),
        'NODE_ENV=development\n'
    );

    return {
        root,
        frontendDir: frontend,
        backendDir: backend,
        frontend: { directory: frontend },
        backend: { directory: backend }
    };
}

function installSignupBase(moduleData, project) {

    const features = featureMap(moduleData);

    installSource(moduleData, project, { features });

    applyApplicationIntegration(MODULE_NAME, project, {
        apply: true,
        features
    });
}

function installationPath(project) {
    return path.join(
        project.frontendDir,
        'aibit-integration',
        MODULE_NAME,
        'installation.json'
    );
}

function markFeatureEnabledInMetadata(project, featureId) {

    const file = installationPath(project);
    const record = JSON.parse(
        fs.readFileSync(file, 'utf8')
    );

    record.features = {
        ...record.features,
        [featureId]: true
    };

    fs.writeFileSync(
        file,
        JSON.stringify(record, null, 2) + '\n',
        'utf8'
    );
}

function backendEntryPath(project) {
    return path.join(
        project.backendDir,
        'src',
        'index.js'
    );
}

function registerFormPath(project) {
    return path.join(
        project.frontendDir,
        'src',
        'modules',
        MODULE_NAME,
        'components',
        'forms',
        'RegisterForm.jsx'
    );
}

function authBarrelPath(project) {
    return path.join(
        project.frontendDir,
        'src',
        'modules',
        MODULE_NAME,
        'index.js'
    );
}

function staleSignupBackendFlag(project) {
    const entry = backendEntryPath(project);
    const source = fs.readFileSync(entry, 'utf8').replace(
        /(['"]signup['"]\s*:\s*)true/,
        '$1false'
    );
    fs.writeFileSync(entry, source, 'utf8');
}

test(
    'stale backend feature flag is reported and reconciled',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSignupBase(moduleData, project);

        const enabled = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        assert.equal(
            enabled.complete,
            true,
            JSON.stringify(enabled.inconsistencies || enabled, null, 2)
        );

        staleSignupBackendFlag(project);

        const planned = planEnableFeature(
            moduleData,
            project,
            'signup'
        );

        assert.equal(planned.alreadyEnabled, true);
        assert.equal(planned.needsReconciliation, true);
        assert.ok(
            planned.inconsistencies.some(
                item => item.type === 'stale-backend-flag'
            )
        );

        const dryRun = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: false }
        );

        assert.equal(
            dryRun.status,
            'needs-reconciliation'
        );
        assert.equal(dryRun.complete, false);
        assert.match(
            fs.readFileSync(backendEntryPath(project), 'utf8'),
            /['"]signup['"]\s*:\s*false/
        );

        const reconciled = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        assert.equal(
            reconciled.complete,
            true,
            JSON.stringify(reconciled.inconsistencies || reconciled, null, 2)
        );
        assert.equal(reconciled.status, 'reconciled');
        assert.match(
            fs.readFileSync(backendEntryPath(project), 'utf8'),
            /['"]signup['"]\s*:\s*true/
        );

        const again = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        assert.equal(again.alreadyEnabled, true);
        assert.equal(again.complete, true);
        assert.equal(again.needsReconciliation, false);

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);

test(
    'missing feature source file is reconciled on enable --apply',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSignupBase(moduleData, project);

        await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        fs.rmSync(registerFormPath(project), {
            force: true
        });

        const planned = planEnableFeature(
            moduleData,
            project,
            'signup'
        );

        assert.equal(planned.needsReconciliation, true);
        assert.ok(
            planned.inconsistencies.some(
                item => item.type === 'missing-source'
            )
        );
        assert.ok(
            planned.filesToAdd.some(file =>
                file.path.includes('RegisterForm.jsx')
            )
        );

        const reconciled = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        assert.equal(
            reconciled.complete,
            true,
            JSON.stringify(reconciled.inconsistencies || reconciled, null, 2)
        );
        assert.ok(
            fs.existsSync(registerFormPath(project))
        );

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);

test(
    'missing barrel export is reconciled',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSignupBase(moduleData, project);

        await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        const barrelFile = authBarrelPath(project);
        const barrel = fs.readFileSync(barrelFile, 'utf8')
            .split(/\r?\n/)
            .filter(line => !line.includes('RegisterForm'))
            .join('\n');

        fs.writeFileSync(barrelFile, barrel, 'utf8');

        assert.ok(
            !fs.readFileSync(barrelFile, 'utf8')
                .includes('RegisterForm')
        );

        const planned = planEnableFeature(
            moduleData,
            project,
            'signup'
        );

        assert.equal(planned.needsReconciliation, true);
        assert.ok(
            planned.inconsistencies.some(
                item => item.type === 'missing-export'
            )
        );

        const reconciled = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        assert.equal(
            reconciled.complete,
            true,
            JSON.stringify(reconciled.inconsistencies || reconciled, null, 2)
        );
        assert.match(
            fs.readFileSync(barrelFile, 'utf8'),
            /RegisterForm/
        );

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);

test(
    'metadata-only enable without source is incomplete until reconciled',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSignupBase(moduleData, project);
        markFeatureEnabledInMetadata(
            project,
            'signup'
        );

        const state = inspectFeatureState(
            moduleData,
            project,
            'signup',
            {
                features: featureMap(moduleData, ['signup'])
            }
        );

        assert.equal(state.metadataEnabled, true);
        assert.equal(state.complete, false);
        assert.ok(
            state.inconsistencies.some(
                item => item.type === 'missing-source'
            )
        );
        assert.ok(
            state.inconsistencies.some(
                item => item.type === 'stale-backend-flag'
            )
        );

        const dryRun = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: false }
        );

        assert.equal(dryRun.needsReconciliation, true);
        assert.equal(dryRun.complete, false);

        const reconciled = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        assert.equal(
            reconciled.complete,
            true,
            JSON.stringify(reconciled.inconsistencies || reconciled, null, 2)
        );
        assert.ok(
            fs.existsSync(registerFormPath(project))
        );
        assert.match(
            fs.readFileSync(backendEntryPath(project), 'utf8'),
            /['"]signup['"]\s*:\s*true/
        );

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);

test(
    'missing feature dependency is reported before completion',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSignupBase(moduleData, project);

        const patched = {
            ...moduleData,
            manifest: {
                ...moduleData.manifest,
                features: {
                    ...moduleData.manifest.features,
                    signup: {
                        ...moduleData.manifest.features.signup,
                        npmDependencies: {
                            'left-pad': '1.3.0'
                        }
                    }
                }
            }
        };

        markFeatureEnabledInMetadata(
            project,
            'signup'
        );

        write(
            registerFormPath(project),
            'export function RegisterForm() { return null; }\n'
        );

        const barrelFile = authBarrelPath(project);
        fs.writeFileSync(
            barrelFile,
            fs.readFileSync(barrelFile, 'utf8') +
                "\nexport { RegisterForm } from './components/forms/RegisterForm.jsx';\n",
            'utf8'
        );

        const state = inspectFeatureState(
            patched,
            project,
            'signup',
            {
                features: featureMap(moduleData, ['signup'])
            }
        );

        assert.ok(
            state.inconsistencies.some(
                item =>
                    item.type === 'missing-dependency' &&
                    item.name === 'left-pad'
            )
        );

        const planned = planEnableFeature(
            patched,
            project,
            'signup'
        );

        assert.equal(planned.needsReconciliation, true);

        const dryRun = await applyEnableFeature(
            patched,
            project,
            'signup',
            { apply: false }
        );

        assert.equal(dryRun.complete, false);
        assert.equal(
            dryRun.dependencySync?.missing,
            true
        );
        assert.ok(
            dryRun.dependencySync.frontendPackages.some(
                spec => spec.startsWith('left-pad@')
            )
        );

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);

test(
    'integrate repair reconciles stale backend flags without claiming already-integrated',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSignupBase(moduleData, project);

        await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        staleSignupBackendFlag(project);

        const enabledFeatures = featureMap(moduleData, ['signup']);

        const dryRun = repairModuleIntegration(
            MODULE_NAME,
            project,
            {
                apply: false,
                features: enabledFeatures,
                featureDefinitions:
                    moduleData.manifest.features,
                manifest: moduleData.manifest,
                moduleData
            }
        );

        assert.notEqual(
            dryRun.status,
            'already-integrated'
        );
        assert.ok(
            dryRun.featureConfig?.changed ||
            dryRun.featureInconsistencies?.length
        );

        const applied = repairModuleIntegration(
            MODULE_NAME,
            project,
            {
                apply: true,
                features: enabledFeatures,
                featureDefinitions:
                    moduleData.manifest.features,
                manifest: moduleData.manifest,
                moduleData
            }
        );

        assert.match(
            fs.readFileSync(backendEntryPath(project), 'utf8'),
            /['"]signup['"]\s*:\s*true/
        );
        assert.equal(
            applied.complete,
            true,
            JSON.stringify(
                applied.featureInconsistencies || applied,
                null,
                2
            )
        );

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);

test(
    'repeated enable after full activation stays complete',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, MODULE_NAME);
        const project = createProject();

        installSignupBase(moduleData, project);

        const first = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        assert.equal(
            first.complete,
            true,
            JSON.stringify(first.inconsistencies || first, null, 2)
        );

        const second = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: true }
        );

        assert.equal(second.alreadyEnabled, true);
        assert.equal(second.needsReconciliation, false);
        assert.equal(second.complete, true);
        assert.equal(second.status, 'already-enabled');

        const third = await applyEnableFeature(
            moduleData,
            project,
            'signup',
            { apply: false }
        );

        assert.equal(third.complete, true);
        assert.equal(third.status, 'already-enabled');

        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
);
