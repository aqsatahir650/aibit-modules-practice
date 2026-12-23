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

const FEATURES = {
    login: true,
    signup: true,
    'email-login': true,
    'remember-me': false,
    'role-management': false,
    'permission-management': false,
    'admin-user-management': false,
    'account-approval': false,
    'account-suspension': false,
    'security-audit-logs': false,
    'admin-auth-settings': false
};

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

    const frontendDeps = {
        react: '19.0.0',
        'react-dom': '19.0.0',
        vite: '6.0.0',
        axios: '1.21.1',
        '@aqsatahir650/practice-core-react': '1.0.0',
        '@hookform/resolvers': '5.0.1',
        '@simplewebauthn/browser': '13.1.0',
        'react-hook-form': '7.56.1',
        zod: '3.24.2'
    };

    const backendDeps = {
        express: '5.1.0',
        mysql2: '3.14.0',
        '@aqsatahir650/practice-core-node': '1.0.1',
        '@simplewebauthn/server': '13.1.1',
        argon2: '0.44.0',
        'cookie-parser': '1.4.7',
        jose: '6.0.10',
        multer: '2.0.0',
        nodemailer: '7.0.3',
        otpauth: '9.4.0',
        qrcode: '1.5.4',
        zod: '3.24.2'
    };

    write(
        path.join(frontend, 'package.json'),
        JSON.stringify({
            name: 'frontend',
            dependencies: frontendDeps
        })
    );

    write(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            private: true,
            type: 'commonjs',
            main: 'src/index.js',
            dependencies: backendDeps
        })
    );

    for (const [name, version] of Object.entries(frontendDeps)) {
        stubPkg(frontend, name, version);
    }
    for (const [name, version] of Object.entries(backendDeps)) {
        stubPkg(backend, name, version);
    }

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
        'auth-advanced'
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
            'auth-advanced',
            'config',
            'authConfig.js'
        ),
        loginFile: path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth-advanced',
            'components',
            'forms',
            'LoginForm.jsx'
        ),
        cssFile: path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth-advanced',
            'styles',
            'auth.module.css'
        )
    };
}

function installAuthFixture(project, features) {

    const registry = loadRegistry(REGISTRY);
    const moduleData = loadModule(registry, 'auth-advanced');

    installSource(moduleData, project, { features });
    applyApplicationIntegration('auth-advanced', project, {
        apply: true,
        features,
        installAdmin: false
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
        file.source.endsWith('config/authConfig.js')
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
    record.version = '1.2.0';
    record.registryVersion = '1.2.0';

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

    const features = { ...FEATURES };

    const {
        registry,
        moduleData
    } = installAuthFixture(project, features);

    const incomingConfig = fs.readFileSync(
        paths.configFile,
        'utf8'
    );

    // Older upstream baseline: previous labels and no remember-me label.
    const oldUpstream = incomingConfig
        .replace(
            /\n\s*rememberMe:\s*'Keep me signed in',?\r?\n/,
            '\n'
        )
        .replace(
            /loginTitle:\s*'Sign in to your account'/,
            "loginTitle: 'Login Page'"
        )
        .replace(
            /loginSubtitle:\s*'Enter your credentials to sign in.'/,
            "loginSubtitle: 'Enter Login Details'"
        )
        .replace(
            /signInBtn:\s*'Sign in'/,
            "signInBtn: 'Login'"
        );

    // Client customized the old upstream copy on the same label lines
    // that current upstream later changed.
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
            /signInBtn:\s*'Login'/,
            "signInBtn: 'Access My Account'"
        );

    assert.match(incomingConfig, /rememberMe:/);
    assert.match(
        customizedConfig,
        /Access My Account/
    );
    assert.doesNotMatch(
        oldUpstream,
        /rememberMe:/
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
        'auth-advanced',
        project
    );

    assert.equal(plan.current, false);
    assert.ok(plan.conflicts.length > 0);
    assert.ok(
        plan.conflicts.some(item =>
            String(item.source).endsWith(
                'config/authConfig.js'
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
            /loginTitle:\s*'Sign in to your account'/,
            "loginTitle: 'Welcome Back'"
        )
        .replace(
            /loginSubtitle:\s*'Enter your credentials to sign in.'/,
            "loginSubtitle: 'Sign in to continue'"
        )
        .replace(
            /signInBtn:\s*'Sign in'/,
            "signInBtn: 'Access My Account'"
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
        'auth-advanced',
        'frontend/config/authConfig.js'
    );

    assert.ok(approved.contentHash);

    const status = getUpdateStatus(project, 'auth-advanced');
    assert.equal(status.pending, true);
    assert.equal(status.unresolved.length, 0);

    const continued = await continuePendingUpdate(
        registry,
        project,
        'auth-advanced',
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
        /rememberMe:\s*'Keep me signed in'/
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

    assert.match(afterLogin, /rememberMe|RememberMeField/);

    const record = JSON.parse(
        fs.readFileSync(paths.recordFile, 'utf8')
    );

    assert.equal(record.version, '1.2.5');
    assert.equal(record.features.signup, true);
    assert.equal(
        record.features['remember-me'],
        false
    );

    const configEntry = record.files.find(file =>
        file.source.endsWith('config/authConfig.js')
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

    const afterEnable = JSON.parse(
        fs.readFileSync(paths.recordFile, 'utf8')
    );

    assert.equal(
        afterEnable.features['remember-me'],
        true
    );

    // Future planning still sees customization vs upstream baseline.
    const nextPlan = planModuleUpdate(
        registry,
        'auth-advanced',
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

    const features = { ...FEATURES };

    const { registry } = installAuthFixture(
        project,
        features
    );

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
        file.source.endsWith('config/authConfig.js')
    );
    const baselineConfig = path.join(
        paths.integrationDir,
        ...configRecord.baseline.split('/')
    );

    fs.writeFileSync(baselineConfig, syntheticBase);
    fs.writeFileSync(paths.configFile, syntheticOurs);
    configRecord.originalHash = sha256(syntheticBase);
    configRecord.installedHash = sha256(syntheticOurs);
    record.version = '1.2.0';
    fs.writeFileSync(
        paths.recordFile,
        JSON.stringify(record, null, 2) + '\n'
    );

    const plan = planModuleUpdate(
        registry,
        'auth-advanced',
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
                    source: 'frontend/config/authConfig.js',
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
        'auth-advanced',
        'frontend/config/authConfig.js',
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
        'auth-advanced',
        { apply: true }
    );

    assert.equal(continued.applied, false);
    assert.ok(
        continued.validation.stale.some(item =>
            item.source.endsWith('authConfig.js')
        )
    );

    abortPendingUpdate(project, 'auth-advanced');

    assert.equal(
        getUpdateStatus(project, 'auth-advanced').pending,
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
        ...FEATURES
    });

    const before = JSON.parse(
        fs.readFileSync(paths.recordFile, 'utf8')
    );

    // Create a pending state artificially.
    const plan = planModuleUpdate(
        registry,
        'auth-advanced',
        project
    );

    if (!plan.current) {
        if (plan.conflicts.length) {
            createPendingUpdate(plan);
        } else {
            // Force pending by downgrading version then planning.
            before.version = '1.2.0';
            fs.writeFileSync(
                paths.recordFile,
                JSON.stringify(before, null, 2) + '\n'
            );

            const bumped = planModuleUpdate(
                registry,
                'auth-advanced',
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
                                'frontend/config/authConfig.js',
                            file: before.files.find(file =>
                                file.source.endsWith(
                                    'authConfig.js'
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
        before.version = '1.2.0';
        fs.writeFileSync(
            paths.recordFile,
            JSON.stringify(before, null, 2) + '\n'
        );

        const bumped = planModuleUpdate(
            registry,
            'auth-advanced',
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
                            'frontend/config/authConfig.js',
                        file: before.files.find(file =>
                            file.source.endsWith(
                                'authConfig.js'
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
        getUpdateStatus(project, 'auth-advanced').pending,
        true
    );

    abortPendingUpdate(project, 'auth-advanced');

    const after = JSON.parse(
        fs.readFileSync(paths.recordFile, 'utf8')
    );

    assert.equal(after.version, '1.2.0');
    assert.equal(
        getUpdateStatus(project, 'auth-advanced').pending,
        false
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});
