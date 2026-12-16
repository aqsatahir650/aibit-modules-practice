const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const {
    installSource
} = require('../../packages/module-cli/src/source-installer');

const {
    applyApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

const {
    loadRegistry,
    loadModule,
    hashFile
} = require('../../packages/module-cli/src/source-registry');

const {
    planModuleUpdate,
    applyModuleUpdate
} = require('../../packages/module-cli/src/module-update');

const {
    createPendingUpdate,
    resolvePendingConflict,
    continuePendingUpdate,
    abortPendingUpdate,
    getUpdateStatus,
    containsConflictMarkers
} = require('../../packages/module-cli/src/update-lifecycle');

const {
    applyEnableFeature
} = require('../../packages/module-cli/src/feature-lifecycle');

const {
    threeWayMergeText
} = require('../../packages/module-cli/src/source-merge');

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

function sha256(text) {
    return crypto
        .createHash('sha256')
        .update(text)
        .digest('hex');
}

function createProject() {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-update-lifecycle-')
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
            dependencies: {
                react: '19.0.0',
                vite: '6.0.0',
                axios: '1.21.1',
                '@aqsatahir650/practice-core-react': '1.0.0'
            }
        })
    );

    write(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            private: true,
            type: 'commonjs',
            main: 'src/index.js',
            dependencies: {
                express: '5.1.0',
                mysql2: '3.11.0',
                '@aqsatahir650/practice-core-node': '1.0.1'
            }
        })
    );

    function stubPkg(root, name, version) {
        const parts = name.startsWith('@')
            ? name.split('/')
            : [name];
        write(
            path.join(
                root,
                'node_modules',
                ...parts,
                'package.json'
            ),
            JSON.stringify({ name, version })
        );
    }

    stubPkg(backend, '@aqsatahir650/practice-core-node', '1.0.1');
    stubPkg(backend, 'mysql2', '3.11.0');
    stubPkg(frontend, 'axios', '1.21.1');
    stubPkg(frontend, '@aqsatahir650/practice-core-react', '1.0.0');

    write(
        path.join(frontend, 'src', 'main.jsx'),
        `import React from 'react';\n` +
        `import { createRoot } from 'react-dom/client';\n` +
        `import App from './App.jsx';\n` +
        `createRoot(document.getElementById('root'))` +
        `.render(<App />);\n`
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

function pathsFor(project) {

    const integrationDir = path.join(
        project.frontendDir,
        'aibit-integration',
        'auth'
    );

    return {
        integrationDir,
        recordFile: path.join(
            integrationDir,
            'installation.json'
        ),
        configFile: path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth',
            'config',
            'auth.config.js'
        ),
        loginFile: path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth',
            'components',
            'Login.jsx'
        ),
        cssFile: path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth',
            'styles',
            'auth.module.css'
        )
    };
}

function installAuthFixture(project, features) {

    const registry = loadRegistry(REGISTRY);
    const moduleData = loadModule(registry, 'auth');

    installSource(moduleData, project, { features });
    applyApplicationIntegration('auth', project, {
        apply: true,
        features
    });

    return {
        registry,
        moduleData
    };
}

function simulateVersionBump(project, paths, {
    oldConfig,
    customizedConfig
}) {

    const record = JSON.parse(
        fs.readFileSync(paths.recordFile, 'utf8')
    );

    const configRecord = record.files.find(file =>
        file.source.endsWith('config/auth.config.js')
    );

    assert.ok(configRecord);

    const baselineConfig = path.join(
        paths.integrationDir,
        ...configRecord.baseline.split('/')
    );

    fs.writeFileSync(baselineConfig, oldConfig);
    fs.writeFileSync(paths.configFile, customizedConfig);

    configRecord.originalHash = sha256(oldConfig);
    configRecord.installedHash = sha256(customizedConfig);
    record.version = '2.3.2';
    record.registryVersion = '2.3.2';

    fs.writeFileSync(
        paths.recordFile,
        JSON.stringify(record, null, 2) + '\n'
    );
}

test('merge-file conflict text is returned for review', () => {

    const result = threeWayMergeText(
        'label: Login\n',
        'label: Access My Account\n',
        'label: Login\nrememberMe: Remember me\n'
    );

    assert.equal(result.ok, false);
    assert.match(result.conflictText, /<<<<<<</);
});

test('auth.config conflict can be resolved and continued', async () => {

    const project = createProject();
    const paths = pathsFor(project);

    const features = {
        login: true,
        signup: true,
        'remember-me': false
    };

    const {
        registry,
        moduleData
    } = installAuthFixture(project, features);

    const incomingConfig = fs.readFileSync(
        paths.configFile,
        'utf8'
    );

    // Auth 2.3.2-style upstream baseline: no remember-me fields.
    const oldUpstream = incomingConfig
        .replace(
            /\n\s*rememberMeEnabled:\s*(true|false),?\r?\n/,
            '\n'
        )
        .replace(
            /\n\s*rememberMeMaxAgeMs:[^\n]+\r?\n/,
            '\n'
        )
        .replace(
            /\n\s*rememberMe:\s*'Remember me',?\r?\n/,
            '\n'
        );

    // Client customized the old upstream copy.
    const customizedConfig = oldUpstream
        .replace(
            /loginTitle:\s*'Login Page'/,
            "loginTitle: 'Welcome Back'"
        )
        .replace(
            /loginSubtitle:\s*'Enter Login Details'/,
            "loginSubtitle: 'Sign in to continue'"
        )
        .replace(
            /loginButton:\s*'Login'/,
            "loginButton: 'Access My Account'"
        );

    assert.match(incomingConfig, /rememberMe:/);
    assert.match(
        customizedConfig,
        /Access My Account/
    );
    assert.doesNotMatch(
        oldUpstream,
        /rememberMeEnabled/
    );

    simulateVersionBump(project, paths, {
        oldConfig: oldUpstream,
        customizedConfig
    });

    // Also customize CSS with a client marker that should survive.
    const css = fs.readFileSync(paths.cssFile, 'utf8');
    fs.writeFileSync(
        paths.cssFile,
        css + '\n/* CLIENT_PURPLE_BUTTON */\n'
    );

    const plan = planModuleUpdate(
        registry,
        'auth',
        project
    );

    assert.equal(plan.current, false);
    assert.ok(plan.conflicts.length > 0);
    assert.ok(
        plan.conflicts.some(item =>
            String(item.source).endsWith(
                'config/auth.config.js'
            )
        )
    );

    const blocked = await applyModuleUpdate(plan, {
        apply: true
    });

    assert.equal(blocked.applied, false);

    const pending = createPendingUpdate(plan);

    assert.ok(
        fs.existsSync(pending.pendingFile)
    );

    // Manually resolve using the real incoming file as a base while
    // preserving client copy customizations (actual client workflow).
    const resolvedConfig = incomingConfig
        .replace(
            /loginTitle:\s*'Login Page'/,
            "loginTitle: 'Welcome Back'"
        )
        .replace(
            /loginSubtitle:\s*'Enter Login Details'/,
            "loginSubtitle: 'Sign in to continue'"
        )
        .replace(
            /loginButton:\s*'Login'/,
            "loginButton: 'Access My Account'"
        );

    write(paths.configFile, resolvedConfig);

    assert.equal(
        containsConflictMarkers(
            fs.readFileSync(paths.configFile, 'utf8')
        ),
        false
    );

    const approved = resolvePendingConflict(
        project,
        'auth',
        'frontend/config/auth.config.js'
    );

    assert.ok(approved.contentHash);

    const status = getUpdateStatus(project, 'auth');
    assert.equal(status.pending, true);
    assert.equal(status.unresolved.length, 0);

    const continued = await continuePendingUpdate(
        registry,
        project,
        'auth',
        { apply: true }
    );

    assert.equal(continued.applied, true);
    assert.equal(continued.pendingCleared, true);

    const afterConfig = fs.readFileSync(
        paths.configFile,
        'utf8'
    );

    assert.match(
        afterConfig,
        /Access My Account/
    );
    assert.match(
        afterConfig,
        /Welcome Back/
    );
    assert.match(
        afterConfig,
        /rememberMeEnabled:\s*false/
    );

    const afterCss = fs.readFileSync(
        paths.cssFile,
        'utf8'
    );

    assert.match(afterCss, /CLIENT_PURPLE_BUTTON/);

    const afterLogin = fs.readFileSync(
        paths.loginFile,
        'utf8'
    );

    assert.match(afterLogin, /showPassword|passwordToggle/);

    const record = JSON.parse(
        fs.readFileSync(paths.recordFile, 'utf8')
    );

    assert.equal(record.version, '2.3.4');
    assert.equal(record.features.signup, true);
    assert.equal(
        record.features['remember-me'],
        false
    );

    const configEntry = record.files.find(file =>
        file.source.endsWith('config/auth.config.js')
    );

    assert.ok(configEntry);
    assert.equal(
        configEntry.installedHash,
        hashFile(paths.configFile)
    );

    const baselineConfig = path.join(
        paths.integrationDir,
        ...configEntry.baseline.split('/')
    );

    // Baseline must remain upstream, not the customized destination.
    assert.notEqual(
        hashFile(baselineConfig),
        configEntry.installedHash
    );
    assert.equal(
        configEntry.originalHash,
        hashFile(baselineConfig)
    );

    assert.equal(
        fs.existsSync(
            path.join(
                paths.integrationDir,
                'pending-update.json'
            )
        ),
        false
    );

    const enabled = await applyEnableFeature(
        moduleData,
        project,
        'remember-me',
        { apply: true }
    );

    assert.equal(enabled.complete, true);

    const stillCustom = fs.readFileSync(
        paths.configFile,
        'utf8'
    );

    assert.match(stillCustom, /Access My Account/);
    assert.match(
        stillCustom,
        /rememberMeEnabled:\s*true/
    );

    // Future planning still sees customization vs upstream baseline.
    const nextPlan = planModuleUpdate(
        registry,
        'auth',
        project
    );

    assert.equal(nextPlan.current, true);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('stale resolution is rejected before continue', async () => {

    const project = createProject();
    const paths = pathsFor(project);

    const features = {
        login: true,
        signup: true,
        'remember-me': false
    };

    const { registry } = installAuthFixture(
        project,
        features
    );

    const currentConfig = fs.readFileSync(
        paths.configFile,
        'utf8'
    );

    const oldConfig = currentConfig.replace(
        /loginButton:\s*'Login'/,
        "loginButton: 'Login'"
    );

    const customizedConfig = currentConfig.replace(
        /loginButton:\s*'Login'/,
        "loginButton: 'Access My Account'"
    );

    // Force a conflict by making baseline and current diverge from
    // incoming on the same region using a synthetic baseline.
    const syntheticBase =
        "export const defaultAuthConfig = {\n" +
        "    loginButton: 'Login'\n" +
        "};\n";
    const syntheticOurs =
        "export const defaultAuthConfig = {\n" +
        "    loginButton: 'Access My Account'\n" +
        "};\n";
    const syntheticTheirs =
        "export const defaultAuthConfig = {\n" +
        "    loginButton: 'Login',\n" +
        "    rememberMe: 'Remember me'\n" +
        "};\n";

    const record = JSON.parse(
        fs.readFileSync(paths.recordFile, 'utf8')
    );
    const configRecord = record.files.find(file =>
        file.source.endsWith('config/auth.config.js')
    );
    const baselineConfig = path.join(
        paths.integrationDir,
        ...configRecord.baseline.split('/')
    );

    fs.writeFileSync(baselineConfig, syntheticBase);
    fs.writeFileSync(paths.configFile, syntheticOurs);
    configRecord.originalHash = sha256(syntheticBase);
    configRecord.installedHash = sha256(syntheticOurs);
    record.version = '2.3.2';
    fs.writeFileSync(
        paths.recordFile,
        JSON.stringify(record, null, 2) + '\n'
    );

    // Point incoming to synthetic theirs via a temporary module copy
    // is heavy; instead create pending from a crafted conflict plan.
    const plan = planModuleUpdate(
        registry,
        'auth',
        project
    );

    // If automatic merge does not conflict against real registry,
    // synthesize a pending conflict using createPendingUpdate shape.
    if (!plan.conflicts.length) {
        const fakePlan = {
            ...plan,
            conflicts: [
                {
                    type: 'merge-conflict',
                    source: 'frontend/config/auth.config.js',
                    file: configRecord,
                    detail: {
                        type: 'merge-conflict',
                        message: 'synthetic'
                    },
                    conflictText:
                        '<<<<<<< ours\nAccess\n=======\nRemember\n>>>>>>> theirs\n',
                    baselineBuffer: Buffer.from(
                        syntheticBase
                    ),
                    currentBuffer: Buffer.from(
                        syntheticOurs
                    ),
                    incomingBuffer: Buffer.from(
                        syntheticTheirs
                    )
                }
            ],
            actions: plan.actions
        };

        createPendingUpdate(fakePlan);
    } else {
        createPendingUpdate(plan);
    }

    write(
        paths.configFile,
        syntheticTheirs.replace(
            "'Login'",
            "'Access My Account'"
        )
    );

    resolvePendingConflict(
        project,
        'auth',
        'frontend/config/auth.config.js',
        { registry }
    );

    // Change file after approval.
    write(
        paths.configFile,
        fs.readFileSync(paths.configFile, 'utf8') +
        '\n// changed after resolve\n'
    );

    const continued = await continuePendingUpdate(
        registry,
        project,
        'auth',
        { apply: true }
    );

    assert.equal(continued.applied, false);
    assert.ok(
        continued.validation.stale.some(item =>
            item.source.endsWith('auth.config.js')
        )
    );

    abortPendingUpdate(project, 'auth');

    assert.equal(
        getUpdateStatus(project, 'auth').pending,
        false
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('abort leaves installation version unchanged', () => {

    const project = createProject();
    const paths = pathsFor(project);

    const { registry } = installAuthFixture(project, {
        login: true,
        signup: true,
        'remember-me': false
    });

    const before = JSON.parse(
        fs.readFileSync(paths.recordFile, 'utf8')
    );

    // Create a pending state artificially.
    const plan = planModuleUpdate(
        registry,
        'auth',
        project
    );

    if (!plan.current) {
        if (plan.conflicts.length) {
            createPendingUpdate(plan);
        } else {
            // Force pending by downgrading version then planning.
            before.version = '2.3.2';
            fs.writeFileSync(
                paths.recordFile,
                JSON.stringify(before, null, 2) + '\n'
            );

            const bumped = planModuleUpdate(
                registry,
                'auth',
                project
            );

            if (bumped.conflicts.length) {
                createPendingUpdate(bumped);
            } else {
                createPendingUpdate({
                    ...bumped,
                    conflicts: [
                        {
                            type: 'merge-conflict',
                            source:
                                'frontend/config/auth.config.js',
                            file: before.files.find(file =>
                                file.source.endsWith(
                                    'auth.config.js'
                                )
                            ),
                            baselineBuffer: Buffer.from(
                                'base\n'
                            ),
                            currentBuffer: Buffer.from(
                                'ours\n'
                            ),
                            incomingBuffer: Buffer.from(
                                'theirs\n'
                            ),
                            conflictText: '<<<<<<\n'
                        }
                    ]
                });
            }
        }
    } else {
        before.version = '2.3.2';
        fs.writeFileSync(
            paths.recordFile,
            JSON.stringify(before, null, 2) + '\n'
        );

        const bumped = planModuleUpdate(
            registry,
            'auth',
            project
        );

        createPendingUpdate({
            ...bumped,
            conflicts: bumped.conflicts.length
                ? bumped.conflicts
                : [
                    {
                        type: 'merge-conflict',
                        source:
                            'frontend/config/auth.config.js',
                        file: before.files.find(file =>
                            file.source.endsWith(
                                'auth.config.js'
                            )
                        ),
                        baselineBuffer: Buffer.from('a\n'),
                        currentBuffer: Buffer.from('b\n'),
                        incomingBuffer: Buffer.from('c\n'),
                        conflictText: '<<<<<<\n'
                    }
                ]
        });
    }

    assert.equal(
        getUpdateStatus(project, 'auth').pending,
        true
    );

    abortPendingUpdate(project, 'auth');

    const after = JSON.parse(
        fs.readFileSync(paths.recordFile, 'utf8')
    );

    assert.equal(after.version, '2.3.2');
    assert.equal(
        getUpdateStatus(project, 'auth').pending,
        false
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});
