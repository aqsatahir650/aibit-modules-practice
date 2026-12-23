const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    loadRegistry,
    loadModule,
    hashFile
} = require('../../packages/module-cli/src/source-registry');

const {
    detectProjectPaths
} = require('../../packages/module-cli/src/project-config');

const {
    applySingleModuleSetup
} = require('../../packages/module-cli/src/setup-runner');

const {
    applyEnableFeature
} = require('../../packages/module-cli/src/feature-lifecycle');

const {
    planModuleUpdate,
    applyModuleUpdate
} = require('../../packages/module-cli/src/module-update');

const {
    selectedUiRouteList
} = require('../../packages/module-cli/src/adapters/nextjs-auth-advanced');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(ROOT, 'packages', 'module-registry', 'registry');
const SOURCE = path.join(ROOT, 'registry', 'auth-advanced');

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function read(file) {
    return fs.readFileSync(file, 'utf8');
}

function createProject({ framework = 'vite' } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-logout-'));
    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

    if (framework === 'nextjs') {
        write(
            path.join(client, 'package.json'),
            JSON.stringify({
                name: 'client',
                private: true,
                dependencies: { next: '15.0.0', react: '19.0.0', 'react-dom': '19.0.0' }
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
                dependencies: { react: '19.0.0', 'react-dom': '19.0.0', vite: '6.0.0' }
            }, null, 2)
        );
        write(
            path.join(client, 'src', 'main.jsx'),
            "import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\ncreateRoot(document.getElementById('root')).render(<App />);\n"
        );
        write(path.join(client, 'src', 'App.jsx'), 'export default function App() {\n  return <div>Home</div>;\n}\n');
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
            dependencies: { express: '^5.0.0', mysql2: '^3.14.0' }
        }, null, 2)
    );
    write(
        path.join(server, 'src', 'index.js'),
        'const express = require("express");\nconst app = express();\napp.listen(4000);\n'
    );

    for (const [dir, name, version] of [
        [client, 'react', '19.0.0'],
        [client, 'react-dom', '19.0.0'],
        [client, framework === 'nextjs' ? 'next' : 'vite', framework === 'nextjs' ? '15.0.0' : '6.0.0'],
        [server, 'express', '5.0.0'],
        [server, 'mysql2', '3.14.0']
    ]) {
        write(path.join(dir, 'node_modules', name, 'package.json'), JSON.stringify({ name, version }));
    }

    return {
        root,
        frontendDir: client,
        backendDir: server,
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

test('logout button, profile screen, and session APIs stay wired together', () => {
    const button = read(path.join(SOURCE, 'frontend/components/account/LogoutButton.jsx'));
    const screen = read(path.join(SOURCE, 'frontend/components/account/ProfileScreen.jsx'));
    const profile = read(path.join(SOURCE, 'frontend/components/account/ProfileForm.jsx'));
    const context = read(path.join(SOURCE, 'frontend/context/AuthContext.jsx'));
    const hooks = read(path.join(SOURCE, 'frontend/hooks/index.js'));
    const guards = read(path.join(SOURCE, 'frontend/components/ui/Guards.jsx'));
    const sessions = read(path.join(SOURCE, 'frontend/components/account/SessionList.jsx'));
    const barrel = read(path.join(SOURCE, 'frontend/index.js'));
    const controller = read(path.join(SOURCE, 'backend/controllers/AuthController.js'));
    const routes = read(path.join(SOURCE, 'backend/routes/customerRoutes.js'));

    assert.match(button, /role="dialog"/);
    assert.match(button, /confirm = true/);
    assert.match(button, /useLogout/);
    assert.match(button, /redirectTo/);
    assert.match(button, /Stay signed in/);
    assert.match(screen, /LogoutButton/);
    assert.match(screen, /profile-management/);
    assert.match(profile, /LogoutButton/);
    assert.match(profile, /showLogout/);
    assert.match(context, /services\.logout\(\)/);
    assert.match(context, /setStatus\('unauthenticated'\)/);
    assert.match(hooks, /afterLogout/);
    assert.match(hooks, /nav\.replace/);
    assert.match(guards, /clientConfig\.routes\.login/);
    assert.match(sessions, /Log out everywhere/);
    assert.doesNotMatch(button, /revokeAllSessions|logout-all-devices/);
    assert.match(barrel, /LogoutButton/);
    assert.match(barrel, /ProfileScreen/);
    assert.match(controller, /revokeSession/);
    assert.match(controller, /clearAuthCookies/);
    assert.match(routes, /router\.post\('\/logout'/);
});

test('fresh Next.js login-only install generates a protected profile logout page', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject({ framework: 'nextjs' });

    try {
        const features = featureMap(advanced);
        const result = await applySingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            {
                features,
                skipDependencies: true,
                installAdmin: false
            }
        );
        assert.equal(result.status, 'installed', JSON.stringify(result.blockers || result, null, 2));

        const page = read(path.join(project.frontendDir, 'src', 'app', 'profile', 'page.jsx'));
        assert.match(page, /ProtectedRoute/);
        assert.match(page, /ProfileScreen/);

        const moduleDir = path.join(project.frontendDir, 'src', 'modules', 'auth-advanced');
        const barrel = read(path.join(moduleDir, 'index.js'));
        assert.match(barrel, /LogoutButton/);
        assert.match(barrel, /ProfileScreen/);
        assert.equal(fs.existsSync(path.join(moduleDir, 'components', 'account', 'LogoutButton.jsx')), true);
        assert.equal(fs.existsSync(path.join(moduleDir, 'components', 'account', 'ProfileScreen.jsx')), true);
        assert.deepEqual(selectedUiRouteList(features, false), ['/login', '/profile']);
    } finally {
        project.cleanup();
    }
});

test('fresh Vite install keeps logout available when profile management is disabled', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject({ framework: 'vite' });

    try {
        const result = await applySingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            {
                features: featureMap(advanced, ['signup', 'session-management', 'logout-all-devices']),
                skipDependencies: true,
                installAdmin: false
            }
        );
        assert.equal(result.status, 'installed', JSON.stringify(result.blockers || result, null, 2));

        const router = read(path.join(project.frontendDir, 'src', 'aibit', 'AiBitAuthAdvancedPathRouter.jsx'));
        assert.match(router, /pathname === '\/profile'/);
        assert.match(router, /ProfileScreen/);
        assert.match(router, /ProtectedRoute/);

        const sessionList = read(
            path.join(project.frontendDir, 'src', 'modules', 'auth-advanced', 'components', 'account', 'SessionList.jsx')
        );
        assert.match(sessionList, /Log out everywhere/);
        assert.doesNotMatch(sessionList, /LogoutButton/);
    } finally {
        project.cleanup();
    }
});

test('enabling profile management later keeps the reusable logout button', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject({ framework: 'nextjs' });

    try {
        const installed = await applySingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            {
                features: featureMap(advanced),
                skipDependencies: true,
                installAdmin: false
            }
        );
        assert.equal(installed.status, 'installed', JSON.stringify(installed.blockers || installed, null, 2));

        const enabled = await applyEnableFeature(
            advanced,
            {
                frontendDir: project.frontendDir,
                backendDir: project.backendDir,
                frontend: { directory: project.frontendDir },
                backend: { directory: project.backendDir }
            },
            'profile-management',
            { apply: true }
        );
        assert.equal(
            enabled.complete,
            true,
            JSON.stringify({ status: enabled.status, inconsistencies: enabled.inconsistencies }, null, 2)
        );

        const profileForm = path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth-advanced',
            'components',
            'account',
            'ProfileForm.jsx'
        );
        assert.equal(fs.existsSync(profileForm), true);
        assert.match(read(profileForm), /LogoutButton/);
        assert.match(
            read(path.join(project.frontendDir, 'src', 'app', 'profile', 'page.jsx')),
            /ProfileScreen/
        );
    } finally {
        project.cleanup();
    }
});

test('module update installs logout UI and preserves client customizations', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject({ framework: 'vite' });

    try {
        const installed = await applySingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            {
                features: featureMap(advanced, ['signup', 'profile-management']),
                skipDependencies: true,
                installAdmin: false
            }
        );
        assert.equal(installed.status, 'installed', JSON.stringify(installed.blockers || installed, null, 2));

        const recordFile = path.join(
            project.frontendDir,
            'aibit-integration',
            'auth-advanced',
            'installation.json'
        );
        const record = JSON.parse(read(recordFile));
        const loginEntry = record.files.find(file =>
            String(file.destination || '').replace(/\\/g, '/').endsWith(
                'modules/auth-advanced/components/forms/LoginForm.jsx'
            )
        );
        assert.ok(loginEntry);

        const loginFile = path.join(project.frontendDir, ...loginEntry.destination.split('/'));
        fs.writeFileSync(loginFile, '// CLIENT_CUSTOM_MARKER\n' + read(loginFile), 'utf8');
        loginEntry.installedHash = hashFile(loginFile);
        record.version = '1.2.2';
        fs.writeFileSync(recordFile, JSON.stringify(record, null, 2) + '\n');

        const plan = planModuleUpdate(registry, 'auth-advanced', detectProjectPaths(project.root));
        assert.equal(plan.current, false);
        const updated = await applyModuleUpdate(plan, { apply: true, approveDeps: true });
        assert.equal(updated.applied, true, JSON.stringify(updated.conflicts || updated, null, 2));
        assert.match(read(loginFile), /CLIENT_CUSTOM_MARKER/);

        const nextRecord = JSON.parse(read(recordFile));
        assert.equal(nextRecord.version, '1.2.4');
        assert.equal(
            fs.existsSync(
                path.join(
                    project.frontendDir,
                    'src',
                    'modules',
                    'auth-advanced',
                    'components',
                    'account',
                    'LogoutButton.jsx'
                )
            ),
            true
        );
        assert.match(
            read(
                path.join(
                    project.frontendDir,
                    'src',
                    'modules',
                    'auth-advanced',
                    'components',
                    'account',
                    'ProfileScreen.jsx'
                )
            ),
            /LogoutButton/
        );
    } finally {
        project.cleanup();
    }
});
