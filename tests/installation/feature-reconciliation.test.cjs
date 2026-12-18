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

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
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
                vite: '6.0.0'
            }
        })
    );

    write(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            type: 'commonjs',
            dependencies: {
                express: '5.1.0'
            }
        })
    );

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

    return {
        root,
        frontendDir: frontend,
        backendDir: backend,
        frontend: { directory: frontend },
        backend: { directory: backend }
    };
}

function installRememberMeBase(moduleData, project) {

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
}

function installationPath(project) {
    return path.join(
        project.frontendDir,
        'aibit-integration',
        'auth',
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

function authConfigPath(project) {
    return path.join(
        project.frontendDir,
        'src',
        'modules',
        'auth',
        'config',
        'auth.config.js'
    );
}

function rememberMeComponentPath(project) {
    return path.join(
        project.frontendDir,
        'src',
        'modules',
        'auth',
        'components',
        'RememberMeField.jsx'
    );
}

function authBarrelPath(project) {
    return path.join(
        project.frontendDir,
        'src',
        'modules',
        'auth',
        'index.js'
    );
}

test(
    'stale frontend config is reported and reconciled',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        installRememberMeBase(moduleData, project);

        const enabled = await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: true }
        );

        assert.equal(enabled.complete, true);

        const configFile = authConfigPath(project);
        let config = fs.readFileSync(configFile, 'utf8');
        config = config.replace(
            /rememberMeEnabled:\s*true/,
            'rememberMeEnabled: false'
        );
        fs.writeFileSync(configFile, config, 'utf8');

        const planned = planEnableFeature(
            moduleData,
            project,
            'remember-me'
        );

        assert.equal(planned.alreadyEnabled, true);
        assert.equal(planned.needsReconciliation, true);
        assert.ok(
            planned.inconsistencies.some(
                item => item.type === 'stale-config'
            )
        );

        const dryRun = await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: false }
        );

        assert.equal(
            dryRun.status,
            'needs-reconciliation'
        );
        assert.equal(dryRun.complete, false);
        assert.match(
            fs.readFileSync(configFile, 'utf8'),
            /rememberMeEnabled:\s*false/
        );

        const reconciled = await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: true }
        );

        assert.equal(reconciled.complete, true);
        assert.equal(reconciled.status, 'reconciled');
        assert.match(
            fs.readFileSync(configFile, 'utf8'),
            /rememberMeEnabled:\s*true/
        );

        const again = await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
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
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        installRememberMeBase(moduleData, project);

        await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: true }
        );

        fs.rmSync(rememberMeComponentPath(project), {
            force: true
        });

        const planned = planEnableFeature(
            moduleData,
            project,
            'remember-me'
        );

        assert.equal(planned.needsReconciliation, true);
        assert.ok(
            planned.inconsistencies.some(
                item => item.type === 'missing-source'
            )
        );
        assert.ok(
            planned.filesToAdd.some(file =>
                file.path.includes('RememberMeField.jsx')
            )
        );

        const reconciled = await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: true }
        );

        assert.equal(reconciled.complete, true);
        assert.ok(
            fs.existsSync(rememberMeComponentPath(project))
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
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        installRememberMeBase(moduleData, project);

        await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: true }
        );

        const barrelFile = authBarrelPath(project);
        const barrel = fs.readFileSync(barrelFile, 'utf8')
            .replace(
                /export \{ default as RememberMeField \}[\s\S]*?from '\.\/components\/RememberMeField\.jsx';\s*/m,
                ''
            );

        fs.writeFileSync(barrelFile, barrel, 'utf8');

        assert.ok(
            !fs.readFileSync(barrelFile, 'utf8')
                .includes('RememberMeField')
        );

        const planned = planEnableFeature(
            moduleData,
            project,
            'remember-me'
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
            'remember-me',
            { apply: true }
        );

        assert.equal(reconciled.complete, true);
        assert.match(
            fs.readFileSync(barrelFile, 'utf8'),
            /RememberMeField/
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
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        installRememberMeBase(moduleData, project);
        markFeatureEnabledInMetadata(
            project,
            'remember-me'
        );

        const state = inspectFeatureState(
            moduleData,
            project,
            'remember-me',
            {
                features: {
                    login: true,
                    signup: true,
                    'remember-me': true
                }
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
                item => item.type === 'stale-config'
            )
        );

        const dryRun = await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: false }
        );

        assert.equal(dryRun.needsReconciliation, true);
        assert.equal(dryRun.complete, false);

        const reconciled = await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: true }
        );

        assert.equal(reconciled.complete, true);
        assert.ok(
            fs.existsSync(rememberMeComponentPath(project))
        );
        assert.match(
            fs.readFileSync(authConfigPath(project), 'utf8'),
            /rememberMeEnabled:\s*true/
        );
        assert.match(
            fs.readFileSync(
                path.join(
                    project.backendDir,
                    'src',
                    'index.js'
                ),
                'utf8'
            ),
            /['"]remember-me['"]\s*:\s*true/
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
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        installRememberMeBase(moduleData, project);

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
                            'left-pad': '1.3.0'
                        }
                    }
                }
            }
        };

        markFeatureEnabledInMetadata(
            project,
            'remember-me'
        );

        write(
            rememberMeComponentPath(project),
            'export default function RememberMeField() { return null; }\n'
        );

        const configFile = authConfigPath(project);
        fs.writeFileSync(
            configFile,
            fs.readFileSync(configFile, 'utf8').replace(
                /rememberMeEnabled:\s*false/,
                'rememberMeEnabled: true'
            ),
            'utf8'
        );

        const state = inspectFeatureState(
            patched,
            project,
            'remember-me',
            {
                features: {
                    login: true,
                    signup: true,
                    'remember-me': true
                }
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
            'remember-me'
        );

        assert.equal(planned.needsReconciliation, true);

        const dryRun = await applyEnableFeature(
            patched,
            project,
            'remember-me',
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
    'integrate repair reconciles stale config without claiming already-integrated',
    async () => {

        const registry = loadRegistry(REGISTRY);
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        installRememberMeBase(moduleData, project);

        await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: true }
        );

        const configFile = authConfigPath(project);
        fs.writeFileSync(
            configFile,
            fs.readFileSync(configFile, 'utf8').replace(
                /rememberMeEnabled:\s*true/,
                'rememberMeEnabled: false'
            ),
            'utf8'
        );

        const dryRun = repairModuleIntegration(
            'auth',
            project,
            {
                apply: false,
                features: {
                    login: true,
                    signup: true,
                    'remember-me': true
                },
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
            'auth',
            project,
            {
                apply: true,
                features: {
                    login: true,
                    signup: true,
                    'remember-me': true
                },
                featureDefinitions:
                    moduleData.manifest.features,
                manifest: moduleData.manifest,
                moduleData
            }
        );

        assert.match(
            fs.readFileSync(configFile, 'utf8'),
            /rememberMeEnabled:\s*true/
        );
        assert.equal(applied.complete, true);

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
        const moduleData = loadModule(registry, 'auth');
        const project = createProject();

        installRememberMeBase(moduleData, project);

        const first = await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: true }
        );

        assert.equal(first.complete, true);

        const second = await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
            { apply: true }
        );

        assert.equal(second.alreadyEnabled, true);
        assert.equal(second.needsReconciliation, false);
        assert.equal(second.complete, true);
        assert.equal(second.status, 'already-enabled');

        const third = await applyEnableFeature(
            moduleData,
            project,
            'remember-me',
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
