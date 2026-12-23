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
    planModuleUpdate,
    applyModuleUpdate
} = require('../../packages/module-cli/src/module-update');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(ROOT, 'packages', 'module-registry', 'registry');
const SOURCE = path.join(ROOT, 'registry', 'auth-advanced');
const BACKEND = path.join(SOURCE, 'backend');
const FRONTEND = path.join(SOURCE, 'frontend');

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function read(file) {
    return fs.readFileSync(file, 'utf8');
}

function loadBackend(relative) {
    return import(pathToFileURL(path.join(BACKEND, relative)).href);
}

function loadFrontend(relative) {
    return import(pathToFileURL(path.join(FRONTEND, relative)).href);
}

function createProject({ framework = 'vite' } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-nav-'));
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

test('backend navigation defaults, aliases, open redirects, and loops are resolved safely', async () => {
    const { resolveNavigationConfig, DEFAULT_NAVIGATION } = await loadBackend('utils/navigation.js');
    const { resolveAndValidateConfig } = await loadBackend('config/validateConfig.js');

    const defaults = resolveNavigationConfig({ appUrl: 'http://localhost:3000' });
    assert.deepEqual(defaults, DEFAULT_NAVIGATION);
    assert.equal(defaults.autoLoginAfterRegistration, false);

    const aliased = resolveNavigationConfig({
        appUrl: 'http://localhost:3000',
        navigation: { afterRegister: '/signin' }
    });
    assert.equal(aliased.afterRegistration, '/signin');

    const unsafe = resolveNavigationConfig({
        appUrl: 'http://localhost:3000',
        navigation: {
            afterLogin: 'https://evil.example/phish',
            afterLogout: '//evil.example',
            afterRegistration: '/profile',
            afterEmailVerification: '/verify-email',
            afterPasswordReset: '/reset-password'
        }
    });
    assert.equal(unsafe.afterLogin, '/profile');
    assert.equal(unsafe.afterLogout, '/login');
    assert.equal(unsafe.afterRegistration, '/login');
    assert.equal(unsafe.afterEmailVerification, '/login');
    assert.equal(unsafe.afterPasswordReset, '/login');

    const looped = resolveNavigationConfig({
        appUrl: 'http://localhost:3000',
        navigation: { afterLogin: '/login', afterLogout: '/profile' }
    });
    assert.equal(looped.afterLogin, '/profile');
    assert.equal(looped.afterLogout, '/login');

    const allowed = resolveNavigationConfig({
        appUrl: 'http://localhost:3000',
        allowedRedirectOrigins: ['https://app.example'],
        navigation: { afterLogin: 'https://app.example/dashboard' }
    });
    assert.equal(allowed.afterLogin, 'https://app.example/dashboard');

    const resolved = resolveAndValidateConfig({
        nodeEnv: 'test',
        appUrl: 'http://localhost:3000',
        navigation: { autoLoginAfterRegistration: true, afterLogin: '/home' }
    });
    assert.equal(resolved.navigation.autoLoginAfterRegistration, true);
    assert.equal(resolved.navigation.afterLogin, '/home');
    assert.equal(resolved.email.host, '');
    assert.equal(resolved.email.pass, '');
});

test('frontend navigation helpers reject unsafe redirects and honor custom destinations', async () => {
    const {
        resolveSafeAuthRedirect,
        resolveAuthenticatedDestination,
        resolveUnauthenticatedDestination,
        applyNavigationSettings
    } = await loadFrontend('utils/navigation.js');
    const { createClientAuthConfig } = await loadFrontend('config/authConfig.js');

    assert.equal(resolveSafeAuthRedirect('https://evil.example', { fallback: '/login' }), '/login');
    assert.equal(resolveSafeAuthRedirect('//evil.example', { fallback: '/login' }), '/login');
    assert.equal(
        resolveAuthenticatedDestination(
            { routes: { afterLogin: '/profile' }, allowedRedirectOrigins: [] },
            { getSearchParam: () => '/login' }
        ),
        '/profile'
    );
    assert.equal(
        resolveUnauthenticatedDestination('/profile', { routes: { login: '/login' }, allowedRedirectOrigins: [] }, '/login'),
        '/login'
    );

    const client = createClientAuthConfig({
        routes: { afterRegister: '/welcome' }
    });
    assert.equal(client.routes.afterRegistration, '/welcome');
    assert.equal(client.routes.afterRegister, '/welcome');
    assert.equal(client.autoLoginAfterRegistration, false);

    const merged = applyNavigationSettings(
        createClientAuthConfig({}),
        { navigation: { afterLogin: '/dashboard', autoLoginAfterRegistration: true } },
        {}
    );
    assert.equal(merged.routes.afterLogin, '/dashboard');
    assert.equal(merged.autoLoginAfterRegistration, true);

    const overridden = applyNavigationSettings(
        createClientAuthConfig({ routes: { afterLogin: '/account' } }),
        { navigation: { afterLogin: '/dashboard' } },
        { routes: { afterLogin: '/account' } }
    );
    assert.equal(overridden.routes.afterLogin, '/account');
});

test('registration, login, recovery, verification, MFA, and logout flows match the navigation contract', () => {
    const authService = read(path.join(SOURCE, 'backend/services/AuthService.js'));
    const authController = read(path.join(SOURCE, 'backend/controllers/AuthController.js'));
    const configController = read(path.join(SOURCE, 'backend/controllers/ConfigController.js'));
    const passwordController = read(path.join(SOURCE, 'backend/controllers/PasswordController.js'));
    const passwordService = read(path.join(SOURCE, 'backend/services/PasswordService.js'));
    const otpService = read(path.join(SOURCE, 'backend/services/OtpService.js'));
    const hooks = read(path.join(SOURCE, 'frontend/hooks/index.js'));
    const registerForm = read(path.join(SOURCE, 'frontend/components/forms/RegisterForm.jsx'));
    const loginForm = read(path.join(SOURCE, 'frontend/components/forms/LoginForm.jsx'));
    const passwordForms = read(path.join(SOURCE, 'frontend/components/forms/PasswordForms.jsx'));
    const verificationForms = read(path.join(SOURCE, 'frontend/components/forms/VerificationForms.jsx'));
    const mfaForms = read(path.join(SOURCE, 'frontend/components/forms/MfaForms.jsx'));
    const social = read(path.join(SOURCE, 'frontend/components/social/SocialLoginButtons.jsx'));
    const logoutButton = read(path.join(SOURCE, 'frontend/components/account/LogoutButton.jsx'));
    const guards = read(path.join(SOURCE, 'frontend/components/ui/Guards.jsx'));
    const context = read(path.join(SOURCE, 'frontend/context/AuthContext.jsx'));
    const defaults = read(path.join(SOURCE, 'backend/config/defaults.js'));
    const emailDefaults = read(path.join(SOURCE, 'backend/providers/email/index.js'));

    assert.match(defaults, /autoLoginAfterRegistration: false/);
    assert.match(defaults, /afterRegistration: '\/login'/);
    assert.match(defaults, /process\.env\.SMTP_HOST/);
    assert.doesNotMatch(defaults, /SMTP_PASS \|\| '[^']+'/);
    assert.match(configController, /navigation:/);
    assert.match(authService, /autoLoginAfterRegistration/);
    assert.match(authService, /initialStatus === 'active' && autoLoginAfterRegistration/);
    assert.match(authService, /EMAIL_NOT_VERIFIED/);
    assert.match(authService, /ACCOUNT_PENDING_APPROVAL/);
    assert.match(authService, /ACCOUNT_SUSPENDED/);
    assert.match(authService, /mfaRequired: true/);
    assert.match(authController, /authenticated: Boolean\(result\.session\)/);
    assert.match(authController, /if \(result\.session\)/);
    assert.match(hooks, /requiresEmailVerification/);
    assert.match(hooks, /res\.authenticated && res\.user/);
    assert.doesNotMatch(hooks, /setAuthenticatedUser\(res\.user\);\s*nav\.push\(clientConfig\.routes\.afterRegister\)/);
    assert.match(registerForm, /requiresEmailVerification/);
    assert.match(registerForm, /requiresApproval/);
    assert.match(registerForm, /Please sign in to continue/);
    assert.match(registerForm, /invitationToken/);
    assert.match(registerForm, /ensureReady/);
    assert.match(loginForm, /EMAIL_NOT_VERIFIED/);
    assert.match(loginForm, /remember-me/);
    assert.match(hooks, /features\?\.\['remember-me'\]/);
    assert.match(mfaForms, /resolveAuthenticatedDestination/);
    assert.match(social, /resolveAuthenticatedDestination/);
    assert.match(passwordForms, /Verify Code/);
    assert.match(passwordForms, /Verify Your Email/);
    assert.match(passwordForms, /verifyResetOtp/);
    assert.match(passwordForms, /afterPasswordReset/);
    assert.match(passwordForms, /active sessions have been signed out/);
    assert.match(passwordForms, /storageReady/);
    assert.match(passwordForms, /remainingResendCooldownSeconds/);
    assert.doesNotMatch(passwordForms, /setAuthenticatedUser/);
    assert.doesNotMatch(passwordForms, /setStep\('password'\)/);
    assert.doesNotMatch(passwordForms, /Enter OTP code/);
    assert.doesNotMatch(passwordForms, /useState\(\(\) => \{/);
    assert.match(passwordService, /verifyChallenge/);
    assert.match(passwordService, /resetAuthorization/);
    assert.match(passwordService, /revokeAllUserSessions/);
    assert.match(passwordController, /clearAuthCookies/);
    assert.match(otpService, /consumed|consume/i);
    assert.match(verificationForms, /afterEmailVerification/);
    assert.match(verificationForms, /Continue to sign in/);
    assert.doesNotMatch(verificationForms, /nav\.push\(clientConfig\.routes\.profile\)/);
    assert.match(logoutButton, /confirm = true/);
    assert.match(hooks, /afterLogout/);
    assert.match(guards, /resolveUnauthenticatedDestination/);
    assert.match(context, /applyNavigationSettings/);
    assert.match(emailDefaults, /smtp|SMTP|test|webhook/);
});

test('fresh Vite and Next.js installs receive navigation files and preserve selected features', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    assert.equal(advanced.manifest.version, '1.2.6');

    for (const framework of ['vite', 'nextjs']) {
        const project = createProject({ framework });
        try {
            const features = featureMap(advanced, [
                'signup',
                'email-verification',
                'email-otp',
                'forgot-password',
                'reset-password',
                'remember-me',
                'google-login',
                'github-login',
                'two-factor-authentication',
                'passkeys',
                'profile-management'
            ]);
            const installed = await applySingleModuleSetup(
                advanced,
                detectProjectPaths(project.root),
                {
                    features,
                    skipDependencies: true,
                    installAdmin: false
                }
            );
            assert.equal(installed.status, 'installed', JSON.stringify(installed.blockers || installed, null, 2));

            const frontendNav = path.join(
                project.frontendDir,
                'src',
                'modules',
                'auth-advanced',
                'utils',
                'navigation.js'
            );
            const backendNav = path.join(
                project.backendDir,
                'modules',
                'auth-advanced',
                'utils',
                'navigation.js'
            );
            assert.equal(fs.existsSync(frontendNav), true);
            assert.equal(fs.existsSync(backendNav), true);
            assert.match(read(frontendNav), /afterRegistration/);
            assert.match(
                read(path.join(project.frontendDir, 'src', 'modules', 'auth-advanced', 'config', 'authConfig.js')),
                /autoLoginAfterRegistration/
            );
            assert.match(
                read(path.join(project.backendDir, 'modules', 'auth-advanced', 'config', 'defaults.js')),
                /autoLoginAfterRegistration: false/
            );

            const record = JSON.parse(
                read(path.join(project.frontendDir, 'aibit-integration', 'auth-advanced', 'installation.json'))
            );
            assert.equal(record.version, '1.2.6');
            assert.equal(record.features.signup, true);
            assert.equal(record.features.captcha, false);
            assert.equal(record.features['google-login'], true);
            assert.equal(record.features.passkeys, true);

            if (framework === 'nextjs') {
                assert.equal(fs.existsSync(path.join(project.frontendDir, 'src', 'app', 'login', 'page.jsx')), true);
                assert.equal(fs.existsSync(path.join(project.frontendDir, 'src', 'app', 'register', 'page.jsx')), true);
                assert.equal(fs.existsSync(path.join(project.frontendDir, 'src', 'app', 'verify-email', 'page.jsx')), true);
                assert.equal(fs.existsSync(path.join(project.frontendDir, 'src', 'app', 'profile', 'page.jsx')), true);
            }
        } finally {
            project.cleanup();
        }
    }
});

test('module update installs navigation flows and preserves client customizations and SMTP env', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createProject({ framework: 'vite' });

    try {
        const installed = await applySingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            {
                features: featureMap(advanced, ['signup', 'forgot-password', 'reset-password', 'email-verification']),
                skipDependencies: true,
                installAdmin: false
            }
        );
        assert.equal(installed.status, 'installed', JSON.stringify(installed.blockers || installed, null, 2));

        const envFile = path.join(project.backendDir, '.env');
        write(
            envFile,
            [
                'EMAIL_PROVIDER=smtp',
                'SMTP_HOST=smtp.client.example',
                'SMTP_PORT=587',
                'SMTP_USER=client-mailer',
                'SMTP_PASS=client-secret',
                'SMTP_FROM_ADDRESS=noreply@client.example',
                ''
            ].join('\n')
        );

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
        record.version = '1.2.3';
        fs.writeFileSync(recordFile, JSON.stringify(record, null, 2) + '\n');

        const plan = planModuleUpdate(registry, 'auth-advanced', detectProjectPaths(project.root));
        assert.equal(plan.current, false);
        const updated = await applyModuleUpdate(plan, { apply: true, approveDeps: true });
        assert.equal(updated.applied, true, JSON.stringify(updated.conflicts || updated, null, 2));
        assert.match(read(loginFile), /CLIENT_CUSTOM_MARKER/);

        const nextRecord = JSON.parse(read(recordFile));
        assert.equal(nextRecord.version, '1.2.6');
        assert.equal(
            fs.existsSync(
                path.join(project.frontendDir, 'src', 'modules', 'auth-advanced', 'utils', 'navigation.js')
            ),
            true
        );
        assert.equal(read(envFile).includes('SMTP_HOST=smtp.client.example'), true);
        assert.equal(read(envFile).includes('SMTP_PASS=client-secret'), true);
        assert.equal(read(envFile).includes('EMAIL_PROVIDER=smtp'), true);
    } finally {
        project.cleanup();
    }
});

const BACKEND_DEPENDENCIES = [
    'express', 'multer', 'zod', 'jose', 'argon2', 'nodemailer', 'otpauth', 'qrcode'
];

function findDependencyRoot() {
    const candidates = [
        process.env.AUTH_ADVANCED_NODE_MODULES,
        path.join(ROOT, 'node_modules'),
        path.join(
            process.env.AUTH_ADVANCED_SOURCE ||
            'E:\\Documents\\auth-module\\universal-auth',
            'server',
            'node_modules'
        )
    ].filter(Boolean);

    return candidates.find(directory =>
        BACKEND_DEPENDENCIES.every(name =>
            fs.existsSync(path.join(directory, name, 'package.json'))
        )
    ) || null;
}

const dependencyRoot = findDependencyRoot();

test(
    'public /config exposes navigation defaults without leaking SMTP secrets',
    {
        skip: dependencyRoot
            ? false
            : 'backend npm dependencies (express, multer, zod, jose, ...) are not installed; set AUTH_ADVANCED_NODE_MODULES'
    },
    async () => {
        const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-auth-advanced-nav-http-'));
        const staged = path.join(staging, 'modules', 'auth-advanced');
        fs.cpSync(BACKEND, staged, { recursive: true });
        fs.symlinkSync(dependencyRoot, path.join(staging, 'node_modules'), 'junction');

        let server = null;
        try {
            const { createAuthModule } = await import(pathToFileURL(path.join(staged, 'index.js')).href);
            const express = (await import(
                pathToFileURL(require.resolve('express', { paths: [dependencyRoot] })).href
            )).default;

            const auth = createAuthModule({
                pool: null,
                config: {
                    nodeEnv: 'test',
                    appUrl: 'http://localhost:3000',
                    csrf: { enabled: false },
                    email: { provider: 'test' },
                    navigation: {
                        autoLoginAfterRegistration: false,
                        afterLogin: '/dashboard'
                    }
                }
            });

            const app = express();
            app.use(express.json());
            app.use(auth.config.apiPrefix, auth.customerRouter);
            server = await new Promise(resolve => {
                const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
            });

            const base = `http://127.0.0.1:${server.address().port}${auth.config.apiPrefix}`;
            const response = await fetch(`${base}/config`);
            const body = await response.json();
            assert.equal(response.status, 200);
            assert.equal(body.data.navigation.autoLoginAfterRegistration, false);
            assert.equal(body.data.navigation.afterLogin, '/dashboard');
            assert.equal(body.data.navigation.afterRegistration, '/login');
            assert.equal(body.data.providers.emailProvider, 'test');
            assert.equal(JSON.stringify(body).includes('SMTP_PASS'), false);
            assert.equal(Object.prototype.hasOwnProperty.call(body.data, 'email'), false);
        } finally {
            if (server) {
                await new Promise(resolve => server.close(resolve));
            }
            fs.rmSync(staging, { recursive: true, force: true });
        }
    }
);
