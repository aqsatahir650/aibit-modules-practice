const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
    loadRegistry,
    loadModule
} = require('../../packages/module-cli/src/source-registry');

const {
    detectProjectPaths
} = require('../../packages/module-cli/src/project-config');

const {
    applySingleModuleSetup,
    repairModuleIntegration
} = require('../../packages/module-cli/src/setup-runner');

const {
    applyEnableFeature,
    applyDisableFeature,
    planDisableFeature
} = require('../../packages/module-cli/src/feature-lifecycle');

const {
    planModuleUpdate,
    applyModuleUpdate
} = require('../../packages/module-cli/src/module-update');

const {
    syncProjectLock
} = require('../../packages/module-cli/src/project-lock');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);
const MANAGE = path.join(
    ROOT,
    'packages',
    'module-cli',
    'bin',
    'manage.js'
);

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function read(file) {
    return fs.readFileSync(file, 'utf8');
}

function createProject({ framework = 'vite' } = {}) {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-feature-disable-')
    );
    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

    write(
        path.join(root, 'aibit.json'),
        JSON.stringify({
            schemaVersion: 1,
            frontend: { directory: 'client' },
            backend: { directory: 'server' }
        }, null, 2)
    );

    if (framework === 'nextjs') {
        write(
            path.join(client, 'package.json'),
            JSON.stringify({
                name: 'client',
                private: true,
                dependencies: {
                    next: '15.0.0',
                    react: '19.0.0',
                    'react-dom': '19.0.0',
                    'react-hook-form': '^7.56.1',
                    zod: '^3.24.2'
                }
            }, null, 2)
        );
        write(
            path.join(client, 'src', 'app', 'layout.jsx'),
            'export default function RootLayout({ children }) {\n  return (<html lang="en"><body>{children}</body></html>);\n}\n'
        );
        write(
            path.join(client, 'src', 'app', 'page.jsx'),
            'export default function Home() {\n  return <main>Home</main>;\n}\n'
        );
    } else {
        write(
            path.join(client, 'package.json'),
            JSON.stringify({
                name: 'client',
                private: true,
                dependencies: {
                    react: '19.0.0',
                    'react-dom': '19.0.0',
                    vite: '6.0.0',
                    'react-hook-form': '^7.56.1',
                    zod: '^3.24.2'
                }
            }, null, 2)
        );
        write(
            path.join(client, 'src', 'main.jsx'),
            "import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\ncreateRoot(document.getElementById('root')).render(<App />);\n"
        );
        write(
            path.join(client, 'src', 'App.jsx'),
            'export default function App() {\n  return <div>Home</div>;\n}\n'
        );
        write(
            path.join(client, 'vite.config.js'),
            "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\nexport default defineConfig({ plugins: [react()] });\n"
        );
    }

    write(
        path.join(server, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            type: 'commonjs',
            dependencies: {
                express: '^5.0.0',
                mysql2: '^3.14.0'
            }
        }, null, 2)
    );
    write(
        path.join(server, 'src', 'index.js'),
        'const express = require("express");\nconst app = express();\napp.listen(4000);\n'
    );

    for (const [dir, name, version] of [
        [client, 'react', '19.0.0'],
        [client, 'react-dom', '19.0.0'],
        [client, 'react-hook-form', '7.56.1'],
        [client, 'zod', '3.24.2'],
        [
            client,
            framework === 'nextjs' ? 'next' : 'vite',
            framework === 'nextjs' ? '15.0.0' : '6.0.0'
        ],
        [server, 'express', '5.0.0'],
        [server, 'mysql2', '3.14.0']
    ]) {
        write(
            path.join(dir, 'node_modules', name, 'package.json'),
            JSON.stringify({ name, version })
        );
    }

    return {
        root,
        frontendDir: client,
        backendDir: server,
        frontend: { directory: client },
        backend: { directory: server },
        cleanup() {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };
}

function featureMap(advanced, enabled = []) {
    const selected = {};
    for (const id of Object.keys(advanced.manifest.features)) {
        selected[id] = false;
    }
    selected.login = true;
    selected['email-login'] = true;
    for (const id of enabled) {
        selected[id] = true;
    }
    return selected;
}

function recordPath(project, moduleName = 'auth-advanced') {
    return path.join(
        project.frontendDir,
        'aibit-integration',
        moduleName,
        'installation.json'
    );
}

function readRecord(project, moduleName = 'auth-advanced') {
    return JSON.parse(read(recordPath(project, moduleName)));
}

function lifecycleProject(project) {
    return {
        root: project.root,
        frontendDir: project.frontendDir,
        backendDir: project.backendDir,
        frontend: { directory: project.frontendDir },
        backend: { directory: project.backendDir }
    };
}

async function installAdvanced(project, advanced, enabled) {
    write(
        path.join(project.backendDir, '.env'),
        'NODE_ENV=development\n'
    );

    const installed = await applySingleModuleSetup(
        advanced,
        detectProjectPaths(project.root),
        {
            features: featureMap(advanced, enabled),
            skipDependencies: true,
            installAdmin: false,
            captchaProvider: enabled.includes('captcha')
                ? 'test'
                : null,
            emailProvider: 'test'
        }
    );

    assert.equal(
        installed.status,
        'installed',
        JSON.stringify(installed.blockers || installed, null, 2)
    );
}

test('CLI help lists generic feature disable', () => {
    const result = spawnSync(
        process.execPath,
        [MANAGE],
        { encoding: 'utf8' }
    );

    assert.match(
        `${result.stdout}\n${result.stderr}`,
        /aibit feature disable <module> <feature>/
    );
});

test('disable dry-run leaves CAPTCHA enabled and apply turns it off', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject();

    try {
        await installAdvanced(project, advanced, [
            'signup',
            'remember-me',
            'captcha'
        ]);

        const loginFile = path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth-advanced',
            'components',
            'forms',
            'LoginForm.jsx'
        );
        fs.writeFileSync(
            loginFile,
            '// CLIENT_CUSTOM_MARKER\n' + read(loginFile),
            'utf8'
        );

        const recordsMarker = path.join(
            project.backendDir,
            'modules',
            'auth-advanced',
            'EXISTING_RECORDS.txt'
        );
        write(recordsMarker, 'keep-me\n');

        const dryRun = await applyDisableFeature(
            advanced,
            lifecycleProject(project),
            'captcha',
            { apply: false }
        );

        assert.equal(dryRun.status, 'planned');
        assert.equal(readRecord(project).features.captcha, true);

        const applied = await applyDisableFeature(
            advanced,
            lifecycleProject(project),
            'captcha',
            { apply: true }
        );

        assert.equal(
            applied.complete,
            true,
            JSON.stringify(applied, null, 2)
        );
        assert.equal(applied.status, 'disabled');
        assert.equal(readRecord(project).features.captcha, false);
        assert.match(read(loginFile), /CLIENT_CUSTOM_MARKER/);
        assert.equal(read(recordsMarker), 'keep-me\n');
        assert.match(
            read(path.join(project.backendDir, 'src', 'index.js')),
            /['"]captcha['"]\s*:\s*false/
        );

        syncProjectLock(detectProjectPaths(project.root));
        const lock = JSON.parse(
            read(path.join(project.root, 'aibit-lock.json'))
        );
        assert.equal(lock.modules['auth-advanced'].features.captcha, false);
    } finally {
        project.cleanup();
    }
});

test('required features and remaining dependents cannot be disabled', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject();

    try {
        await installAdvanced(project, advanced, [
            'signup',
            'profile-management',
            'profile-avatar'
        ]);

        assert.throws(
            () => planDisableFeature(
                advanced,
                lifecycleProject(project),
                'login'
            ),
            /required and cannot be disabled/
        );

        assert.throws(
            () => planDisableFeature(
                advanced,
                lifecycleProject(project),
                'profile-management'
            ),
            /dependent features remain enabled: profile-avatar/
        );

        assert.throws(
            () => planDisableFeature(
                advanced,
                lifecycleProject(project),
                'email-login'
            ),
            /Cannot disable email-login/
        );
    } finally {
        project.cleanup();
    }
});

test('disabling signup removes unmodified generated routes and keeps custom pages', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const viteProject = createProject({ framework: 'vite' });
    const nextProject = createProject({ framework: 'nextjs' });

    try {
        await installAdvanced(viteProject, advanced, ['signup']);

        const routerFile = path.join(
            viteProject.frontendDir,
            'src',
            'aibit',
            'AiBitAuthAdvancedPathRouter.jsx'
        );
        assert.match(read(routerFile), /\/register/);

        const disabledVite = await applyDisableFeature(
            advanced,
            lifecycleProject(viteProject),
            'signup',
            { apply: true }
        );
        assert.equal(
            disabledVite.complete,
            true,
            JSON.stringify(disabledVite.integration || disabledVite, null, 2)
        );
        assert.doesNotMatch(read(routerFile), /pathname === '\/register'/);

        await installAdvanced(nextProject, advanced, ['signup']);

        const registerPage = path.join(
            nextProject.frontendDir,
            'src',
            'app',
            'register',
            'page.jsx'
        );
        assert.equal(fs.existsSync(registerPage), true);

        const disabledNext = await applyDisableFeature(
            advanced,
            lifecycleProject(nextProject),
            'signup',
            { apply: true }
        );
        assert.equal(
            disabledNext.complete,
            true,
            JSON.stringify(disabledNext.integration || disabledNext, null, 2)
        );
        assert.equal(fs.existsSync(registerPage), false);

        const enabledAgain = await applyEnableFeature(
            advanced,
            lifecycleProject(nextProject),
            'signup',
            { apply: true }
        );
        assert.equal(
            enabledAgain.complete,
            true,
            JSON.stringify(enabledAgain.inconsistencies || enabledAgain, null, 2)
        );
        assert.equal(fs.existsSync(registerPage), true);

        fs.writeFileSync(
            registerPage,
            read(registerPage) + '\n// CUSTOM_REGISTER_PAGE\n',
            'utf8'
        );

        const disabledCustom = await applyDisableFeature(
            advanced,
            lifecycleProject(nextProject),
            'signup',
            { apply: true }
        );
        assert.equal(disabledCustom.complete, true);
        assert.equal(fs.existsSync(registerPage), true);
        assert.match(read(registerPage), /CUSTOM_REGISTER_PAGE/);
        assert.match(
            read(path.join(
                nextProject.frontendDir,
                'src',
                'modules',
                'auth-advanced',
                'index.js'
            )),
            /RegisterForm/
        );
    } finally {
        viteProject.cleanup();
        nextProject.cleanup();
    }
});

test('disabled CAPTCHA stays off after repair, update, and enabling Remember Me', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject();

    try {
        await installAdvanced(project, advanced, [
            'signup',
            'remember-me',
            'captcha'
        ]);

        const disabledCaptcha = await applyDisableFeature(
            advanced,
            lifecycleProject(project),
            'captcha',
            { apply: true }
        );
        assert.equal(disabledCaptcha.complete, true);
        assert.equal(readRecord(project).features.captcha, false);

        const repaired = repairModuleIntegration(
            'auth-advanced',
            detectProjectPaths(project.root),
            {
                apply: true,
                features: readRecord(project).features,
                featureDefinitions: advanced.manifest.features,
                manifest: advanced.manifest,
                moduleData: advanced
            }
        );
        assert.equal(
            repaired.complete,
            true,
            JSON.stringify(repaired.featureInconsistencies || repaired, null, 2)
        );
        assert.equal(readRecord(project).features.captcha, false);
        assert.match(
            read(path.join(project.backendDir, 'src', 'index.js')),
            /['"]captcha['"]\s*:\s*false/
        );

        const recordFile = recordPath(project);
        const record = readRecord(project);
        record.version = '1.2.1';
        fs.writeFileSync(
            recordFile,
            JSON.stringify(record, null, 2) + '\n'
        );

        const plan = planModuleUpdate(
            registry,
            'auth-advanced',
            detectProjectPaths(project.root)
        );
        const updated = await applyModuleUpdate(plan, {
            apply: true,
            approveDeps: true
        });
        assert.equal(
            updated.applied,
            true,
            JSON.stringify(updated.conflicts || updated, null, 2)
        );
        assert.equal(readRecord(project).features.captcha, false);

        const disabledRememberMe = await applyDisableFeature(
            advanced,
            lifecycleProject(project),
            'remember-me',
            { apply: true }
        );
        assert.equal(disabledRememberMe.complete, true);
        assert.equal(readRecord(project).features['remember-me'], false);
        assert.equal(readRecord(project).features.captcha, false);

        const enabledRememberMe = await applyEnableFeature(
            advanced,
            lifecycleProject(project),
            'remember-me',
            { apply: true }
        );
        assert.equal(
            enabledRememberMe.complete,
            true,
            JSON.stringify(
                enabledRememberMe.inconsistencies || enabledRememberMe,
                null,
                2
            )
        );
        assert.equal(readRecord(project).features['remember-me'], true);
        assert.equal(readRecord(project).features.captcha, false);
        assert.match(
            read(path.join(project.backendDir, 'src', 'index.js')),
            /['"]captcha['"]\s*:\s*false/
        );
        assert.match(
            read(path.join(project.backendDir, 'src', 'index.js')),
            /['"]remember-me['"]\s*:\s*true/
        );

        const reenabled = await applyEnableFeature(
            advanced,
            lifecycleProject(project),
            'captcha',
            { apply: true, captchaProvider: 'test' }
        );
        assert.equal(
            reenabled.complete,
            true,
            JSON.stringify(reenabled.inconsistencies || reenabled, null, 2)
        );
        assert.equal(readRecord(project).features.captcha, true);
    } finally {
        project.cleanup();
    }
});

test('CLI disable dry-run and apply synchronize lock state', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject();

    try {
        await installAdvanced(project, advanced, [
            'signup',
            'remember-me',
            'captcha'
        ]);
        syncProjectLock(detectProjectPaths(project.root));

        const dryRun = spawnSync(
            process.execPath,
            [
                MANAGE,
                'feature',
                'disable',
                'auth-advanced',
                'captcha',
                '--registry-dir',
                REGISTRY
            ],
            {
                cwd: project.root,
                encoding: 'utf8'
            }
        );

        assert.equal(
            dryRun.status,
            0,
            `${dryRun.stdout}\n${dryRun.stderr}`
        );
        assert.match(dryRun.stdout, /Dry run only/);
        assert.equal(readRecord(project).features.captcha, true);

        const applied = spawnSync(
            process.execPath,
            [
                MANAGE,
                'feature',
                'disable',
                'auth-advanced',
                'captcha',
                '--apply',
                '--registry-dir',
                REGISTRY
            ],
            {
                cwd: project.root,
                encoding: 'utf8'
            }
        );

        assert.equal(
            applied.status,
            0,
            `${applied.stdout}\n${applied.stderr}`
        );
        assert.match(applied.stdout, /Disabled feature captcha/);
        assert.equal(readRecord(project).features.captcha, false);

        const lock = JSON.parse(
            read(path.join(project.root, 'aibit-lock.json'))
        );
        assert.equal(lock.modules['auth-advanced'].features.captcha, false);
    } finally {
        project.cleanup();
    }
});
