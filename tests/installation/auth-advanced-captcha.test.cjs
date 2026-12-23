const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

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

async function loadBackend(relative) {
    return import(pathToFileURL(path.join(SOURCE, 'backend', relative)).href);
}

function createProject({ framework = 'vite' } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-captcha-'));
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

test('test CAPTCHA is restricted to local development and testing', async () => {
    const previous = process.env.NODE_ENV;
    const captcha = await loadBackend('utils/captcha.js');
    const providers = await loadBackend('providers/captcha/index.js');

    try {
        process.env.NODE_ENV = 'development';
        assert.equal(captcha.isLocalCaptchaTestAllowed('development'), true);
        const testProvider = providers.createCaptchaProvider({ provider: 'test', nodeEnv: 'development' });
        assert.equal(await testProvider.verify('valid-test-captcha-token'), true);
        assert.equal(await testProvider.verify('wrong'), false);

        process.env.NODE_ENV = 'production';
        assert.equal(captcha.isLocalCaptchaTestAllowed('production'), false);
        assert.throws(
            () => providers.createCaptchaProvider({ provider: 'test', nodeEnv: 'production' }),
            /restricted to local development and testing/
        );

        process.env.NODE_ENV = 'staging';
        assert.equal(captcha.isLocalCaptchaTestAllowed('staging'), false);
    } finally {
        process.env.NODE_ENV = previous;
    }
});

test('public CAPTCHA config hides secrets and disables unused widgets', async () => {
    const captcha = await loadBackend('utils/captcha.js');

    assert.deepEqual(
        captcha.publicCaptchaConfig({
            features: { captcha: false },
            captcha: { provider: 'turnstile', siteKey: 'site', secretKey: 'secret' }
        }),
        { enabled: false, provider: 'none', siteKey: '', configured: true, required: false }
    );

    const previous = process.env.NODE_ENV;
    try {
        process.env.NODE_ENV = 'development';
        const local = captcha.publicCaptchaConfig({
            features: { captcha: true },
            nodeEnv: 'development',
            captcha: { provider: 'test' }
        });
        assert.equal(local.provider, 'test');
        assert.equal(local.configured, true);
        assert.equal(local.siteKey, '');

        process.env.NODE_ENV = 'production';
        const prod = captcha.publicCaptchaConfig({
            features: { captcha: true },
            nodeEnv: 'production',
            captcha: { provider: 'test' }
        });
        assert.equal(prod.provider, 'none');
        assert.equal(prod.configured, false);
    } finally {
        process.env.NODE_ENV = previous;
    }

    const turnstile = captcha.publicCaptchaConfig({
        features: { captcha: true },
        captcha: { provider: 'turnstile', siteKey: 'site-key', secretKey: 'secret' }
    });
    assert.equal(turnstile.provider, 'turnstile');
    assert.equal(turnstile.siteKey, 'site-key');
    assert.equal(turnstile.configured, true);
    assert.equal(Object.prototype.hasOwnProperty.call(turnstile, 'secretKey'), false);
});

test('CAPTCHA enforcement is a no-op when disabled and fails closed when enabled', async () => {
    const captcha = await loadBackend('utils/captcha.js');
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';

    try {
        await captcha.enforceCaptchaIfEnabled({
            config: { features: { captcha: false } },
            captchaProvider: null,
            captchaToken: null,
            req: {}
        });

        await assert.rejects(
            () => captcha.enforceCaptchaIfEnabled({
                config: { features: { captcha: true } },
                captchaProvider: {
                    verify: async (token) => token === 'valid-test-captcha-token'
                },
                captchaToken: null,
                req: {}
            }),
            /CAPTCHA verification failed/
        );

        await captcha.enforceCaptchaIfEnabled({
            config: { features: { captcha: true } },
            captchaProvider: {
                verify: async (token) => token === 'valid-test-captcha-token'
            },
            captchaToken: 'valid-test-captcha-token',
            req: {}
        });
    } finally {
        process.env.NODE_ENV = previous;
    }
});

test('auth forms submit captchaToken and render the shared widget', () => {
    const files = [
        'frontend/components/forms/LoginForm.jsx',
        'frontend/components/forms/RegisterForm.jsx',
        'frontend/components/forms/PasswordForms.jsx',
        'frontend/components/forms/VerificationForms.jsx'
    ];

    for (const relative of files) {
        const source = read(path.join(SOURCE, relative));
        assert.match(source, /CaptchaWidget/);
        assert.match(source, /useCaptcha/);
        assert.match(source, /captcha\.payload|captchaToken/);
    }

    const widget = read(path.join(SOURCE, 'frontend/components/captcha/CaptchaWidget.jsx'));
    assert.match(widget, /turnstile/);
    assert.match(widget, /recaptcha/);
    assert.match(widget, /valid-test-captcha-token|TEST_CAPTCHA_TOKEN/);
    assert.match(widget, /Refresh CAPTCHA/);

    const login = read(path.join(SOURCE, 'frontend/components/forms/LoginForm.jsx'));
    assert.match(login, /captchaToken|\.\.\.captcha\.payload/);
    const register = read(path.join(SOURCE, 'frontend/components/forms/RegisterForm.jsx'));
    assert.match(register, /\.\.\.captcha\.payload/);
});

test('fresh CAPTCHA-disabled install does not require CAPTCHA credentials', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject({ framework: 'vite' });

    try {
        const result = await applySingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            {
                features: featureMap(advanced, ['signup']),
                skipDependencies: true,
                installAdmin: false
            }
        );
        assert.equal(result.status, 'installed', JSON.stringify(result.blockers || result, null, 2));

        const moduleDir = path.join(project.frontendDir, 'src', 'modules', 'auth-advanced');
        assert.equal(fs.existsSync(path.join(moduleDir, 'components', 'captcha', 'CaptchaWidget.jsx')), true);
        assert.match(read(path.join(moduleDir, 'components', 'forms', 'RegisterForm.jsx')), /CaptchaWidget/);

        const env = fs.existsSync(path.join(project.backendDir, '.env'))
            ? read(path.join(project.backendDir, '.env'))
            : '';
        assert.doesNotMatch(env, /CAPTCHA_PROVIDER=turnstile|CAPTCHA_PROVIDER=recaptcha|CAPTCHA_PROVIDER=test/);
    } finally {
        project.cleanup();
    }
});

test('fresh CAPTCHA-enabled install writes the development test provider', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject({ framework: 'nextjs' });

    try {
        write(path.join(project.backendDir, '.env'), 'NODE_ENV=development\n');
        const result = await applySingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            {
                features: featureMap(advanced, ['signup', 'captcha', 'forgot-password']),
                skipDependencies: true,
                installAdmin: false,
                captchaProvider: 'test',
                emailProvider: 'test'
            }
        );
        assert.equal(result.status, 'installed', JSON.stringify(result.blockers || result, null, 2));
        const env = read(path.join(project.backendDir, '.env'));
        assert.match(env, /CAPTCHA_PROVIDER=test/);
        assert.equal(result.environment?.captchaSetup?.provider, 'test');
    } finally {
        project.cleanup();
    }
});

test('enabling CAPTCHA later configures the provider without dropping customizations', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject({ framework: 'vite' });

    try {
        write(path.join(project.backendDir, '.env'), 'NODE_ENV=development\n');
        const installed = await applySingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            {
                features: featureMap(advanced, ['signup']),
                skipDependencies: true,
                installAdmin: false
            }
        );
        assert.equal(installed.status, 'installed', JSON.stringify(installed.blockers || installed, null, 2));

        const loginFile = path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth-advanced',
            'components',
            'forms',
            'LoginForm.jsx'
        );
        fs.writeFileSync(loginFile, '// CLIENT_CUSTOM_MARKER\n' + read(loginFile), 'utf8');

        const enabled = await applyEnableFeature(
            advanced,
            {
                frontendDir: project.frontendDir,
                backendDir: project.backendDir,
                frontend: { directory: project.frontendDir },
                backend: { directory: project.backendDir }
            },
            'captcha',
            { apply: true, captchaProvider: 'test' }
        );
        assert.equal(
            enabled.complete,
            true,
            JSON.stringify({ status: enabled.status, inconsistencies: enabled.inconsistencies }, null, 2)
        );
        assert.match(read(path.join(project.backendDir, '.env')), /CAPTCHA_PROVIDER=test/);
        assert.match(read(loginFile), /CLIENT_CUSTOM_MARKER/);
    } finally {
        project.cleanup();
    }
});

test('module update preserves CAPTCHA-related client customizations', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject({ framework: 'vite' });

    try {
        const installed = await applySingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            {
                features: featureMap(advanced, ['signup', 'captcha']),
                skipDependencies: true,
                installAdmin: false,
                captchaProvider: 'test',
                emailProvider: 'test'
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
        record.version = '1.2.1';
        fs.writeFileSync(recordFile, JSON.stringify(record, null, 2) + '\n');

        const plan = planModuleUpdate(registry, 'auth-advanced', detectProjectPaths(project.root));
        assert.equal(plan.current, false);
        const updated = await applyModuleUpdate(plan, { apply: true, approveDeps: true });
        assert.equal(updated.applied, true, JSON.stringify(updated.conflicts || updated, null, 2));
        assert.match(read(loginFile), /CLIENT_CUSTOM_MARKER/);
        const nextRecord = JSON.parse(read(recordFile));
        assert.equal(nextRecord.version, '1.2.6');
        assert.equal(nextRecord.features.captcha, true);
    } finally {
        project.cleanup();
    }
});
