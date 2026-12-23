const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const {
    loadRegistry,
    loadModule
} = require('../../packages/module-cli/src/source-registry');

const {
    detectProjectPaths
} = require('../../packages/module-cli/src/project-config');

const {
    detectProject
} = require('../../packages/module-cli/src/compatibility');

const {
    applySingleModuleSetup,
    planSingleModuleSetup
} = require('../../packages/module-cli/src/setup-runner');

const {
    planMultiModuleInstallation
} = require('../../packages/module-cli/src/multi-module-planner');

const {
    createSourcePlan,
    installSource
} = require('../../packages/module-cli/src/source-installer');

const {
    applyApplicationIntegration,
    planApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

const {
    resolveFeatures,
    validateFeatureConstraints
} = require('../../packages/module-cli/src/feature-resolver');

const {
    findInstalledModules,
    checkModuleCompatibilityConflicts
} = require('../../packages/module-cli/src/module-conflicts');

const {
    ensureBackendMount
} = require('../../packages/module-cli/src/adapters/express-auth-advanced');

const {
    selectedUiRouteList
} = require('../../packages/module-cli/src/adapters/nextjs-auth-advanced');

const {
    planMigrations,
    applyMigrations,
    inspectSchemaCompatibility,
    applyTablePrefix,
    listMigrationFiles
} = require('../../packages/module-cli/src/migrate');

const ROOT = path.resolve(__dirname, '..', '..');

const REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);

const {
    plantLegacyAuthInstallation
} = require('../helpers/legacy-auth-install.cjs');

const registry = loadRegistry(REGISTRY);
const advanced = loadModule(registry, 'auth-advanced');
const basic = {
    manifest: {
        name: 'auth',
        incompatibleModules: ['auth-advanced']
    }
};

const FEATURE_IDS = Object.keys(advanced.manifest.features);

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function read(file) {
    return fs.readFileSync(file, 'utf8');
}

function onlyFeatures(enabled = []) {

    const selected = {};

    for (const id of FEATURE_IDS) {
        selected[id] = false;
    }

    selected.login = true;

    for (const id of enabled) {
        selected[id] = true;
    }

    return selected;
}

function createProject({
    language = 'javascript',
    backendModule = 'cjs',
    framework = 'nextjs'
} = {}) {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-auth-advanced-')
    );

    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

    const ext = language === 'typescript' ? 'tsx' : 'jsx';

    if (framework === 'nextjs') {

        write(
            path.join(client, 'package.json'),
            JSON.stringify({
                name: 'client',
                private: true,
                dependencies: {
                    next: '15.0.0',
                    react: '19.0.0',
                    'react-dom': '19.0.0'
                }
            }, null, 2)
        );

        write(
            path.join(client, 'src', 'app', `layout.${ext}`),
            'export default function RootLayout({ children }) {\n' +
            '  return (\n' +
            '    <html lang="en">\n' +
            '      <body>{children}</body>\n' +
            '    </html>\n' +
            '  );\n' +
            '}\n'
        );

        write(
            path.join(client, 'src', 'app', `page.${ext}`),
            'export default function Home() {\n' +
            '  return <main>Home</main>;\n' +
            '}\n'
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
                    vite: '6.0.0'
                }
            }, null, 2)
        );

        write(
            path.join(client, 'src', 'main.jsx'),
            "import React from 'react';\n" +
            "import { createRoot } from 'react-dom/client';\n" +
            "import App from './App.jsx';\n" +
            "createRoot(document.getElementById('root')).render(<App />);\n"
        );

        write(
            path.join(client, 'src', 'App.jsx'),
            'export default function App() {\n' +
            '  return <div>Home</div>;\n' +
            '}\n'
        );

        write(
            path.join(client, 'vite.config.js'),
            "import { defineConfig } from 'vite';\n" +
            "import react from '@vitejs/plugin-react';\n\n" +
            'export default defineConfig({\n' +
            '  plugins: [react()],\n' +
            '});\n'
        );

        write(
            path.join(client, 'node_modules', 'vite', 'package.json'),
            JSON.stringify({ name: 'vite', version: '6.0.0' })
        );
    }

    const stubs = [
        [client, 'react', '19.0.0'],
        [client, 'react-dom', '19.0.0'],
        [client, 'next', '15.0.0'],
        [server, 'express', '5.0.0'],
        [server, 'mysql2', '3.14.0']
    ];

    for (const [dir, name, version] of stubs) {
        write(
            path.join(dir, 'node_modules', name, 'package.json'),
            JSON.stringify({ name, version })
        );
    }

    write(
        path.join(server, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            type: backendModule === 'esm' ? 'module' : 'commonjs',
            dependencies: {
                express: '^5.0.0',
                mysql2: '^3.14.0'
            }
        }, null, 2)
    );

    write(
        path.join(server, 'src', 'index.js'),
        backendModule === 'esm'
            ? "import express from 'express';\n" +
              'const app = express();\n' +
              'const PORT = process.env.PORT || 4000;\n' +
              'app.use((_req, res) => {\n' +
              '  res.status(404).json({ error: "Not found" });\n' +
              '});\n' +
              'app.listen(PORT, () => {\n' +
              '  console.log(`listening on ${PORT}`);\n' +
              '});\n'
            : 'require("dotenv").config();\n' +
              'const express = require("express");\n' +
              'const app = express();\n' +
              'const PORT = process.env.PORT || 4000;\n' +
              'app.use((_req, res) => {\n' +
              '  res.status(404).json({ error: "Not found" });\n' +
              '});\n' +
              'app.listen(PORT, () => {\n' +
              '  console.log(`listening on ${PORT}`);\n' +
              '});\n'
    );

    return {
        root,
        frontendDir: client,
        backendDir: server,
        ext,
        cleanup() {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };
}

function listFiles(directory, base = directory, out = []) {

    if (!fs.existsSync(directory)) {
        return out;
    }

    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {

        const absolute = path.join(directory, entry.name);

        if (entry.isDirectory()) {
            listFiles(absolute, base, out);
        } else {
            out.push(
                path.relative(base, absolute).split(path.sep).join('/')
            );
        }
    }

    return out.sort();
}

function snapshot(directory) {

    const result = {};

    for (const relative of listFiles(directory)) {
        result[relative] = crypto
            .createHash('sha256')
            .update(fs.readFileSync(path.join(directory, relative)))
            .digest('hex');
    }

    return result;
}

function barrelExports(source) {

    const names = new Set();
    const pattern = /export\s*\{([^}]*)\}\s*from/g;

    let match;

    while ((match = pattern.exec(source))) {
        for (const part of match[1].split(',')) {

            const name = part
                .split(/\s+as\s+/)
                .pop()
                .trim();

            if (name) {
                names.add(name);
            }
        }
    }

    return names;
}

function importedNames(source, matcher) {

    const result = [];
    const pattern = /import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;

    let match;

    while ((match = pattern.exec(source))) {

        if (!matcher.test(match[2])) {
            continue;
        }

        for (const part of match[1].split(',')) {
            const name = part.split(/\s+as\s+/)[0].trim();

            if (name) {
                result.push(name);
            }
        }
    }

    return result;
}

function assertRelativeImportsResolve(directory) {

    const unresolved = [];

    for (const relative of listFiles(directory)) {

        if (!/\.(js|jsx)$/.test(relative)) {
            continue;
        }

        const file = path.join(directory, relative);
        const source = read(file);

        const pattern =
            /(?:from\s+|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g;

        let match;

        while ((match = pattern.exec(source))) {

            const target = path.resolve(path.dirname(file), match[1]);

            const candidates = [
                target,
                `${target}.js`,
                `${target}.jsx`,
                path.join(target, 'index.js'),
                path.join(target, 'index.jsx')
            ];

            if (!candidates.some(candidate =>
                fs.existsSync(candidate) &&
                fs.statSync(candidate).isFile()
            )) {
                unresolved.push(`${relative} -> ${match[1]}`);
            }
        }
    }

    assert.deepEqual(unresolved, []);
}

async function install(project, features, options = {}) {

    const detected = detectProjectPaths(project.root);

    return applySingleModuleSetup(
        advanced,
        detected,
        {
            features,
            skipDependencies: true,
            ...options
        }
    );
}

function assertInstalled(result) {
    assert.equal(
        result.status,
        'installed',
        JSON.stringify({
            status: result.status,
            blockers: result.blockers
        }, null, 2)
    );
}

function frontendModule(project) {
    return path.join(project.frontendDir, 'src', 'modules', 'auth-advanced');
}

function adminModule(project) {
    return path.join(project.frontendDir, 'src', 'modules', 'auth-admin');
}

function appDir(project) {
    return path.join(project.frontendDir, 'src', 'app');
}

function serverEntry(project) {
    return read(path.join(project.backendDir, 'src', 'index.js'));
}

test('installs Next.js + Express with only login and email-login', async () => {

    const project = createProject();

    try {

        const features = onlyFeatures(['email-login']);
        const result = await install(project, features);

        assertInstalled(result);

        // Source files
        assert.ok(
            fs.existsSync(
                path.join(project.backendDir, 'modules', 'auth-advanced', 'index.js')
            )
        );

        assert.ok(
            fs.existsSync(path.join(frontendModule(project), 'index.js'))
        );

        // Admin target excluded
        assert.equal(fs.existsSync(adminModule(project)), false);
        assert.equal(result.sourcePlan.adminIncluded, false);

        // Feature-aware frontend barrel
        const barrel = read(path.join(frontendModule(project), 'index.js'));

        assert.match(barrel, /LoginForm/);
        assert.doesNotMatch(barrel, /RegisterForm/);
        assert.doesNotMatch(barrel, /SocialLoginButtons/);
        assert.doesNotMatch(barrel, /PasskeyManagement/);

        // Optional files are not installed.
        const frontendFiles = listFiles(frontendModule(project));

        assert.ok(!frontendFiles.some(name => /RegisterForm/.test(name)));

        // LoginForm statically imports the social/passkey buttons, so
        // the import-closure restore keeps those files installed even
        // though the barrel no longer exports them.
        assert.ok(frontendFiles.some(name => /SocialLoginButtons/.test(name)));
        assert.ok(frontendFiles.some(name => /PasskeyManagement/.test(name)));

        // Everything that remains still resolves.
        assertRelativeImportsResolve(frontendModule(project));

        // Pages only for selected UI routes.
        assert.ok(fs.existsSync(path.join(appDir(project), 'login', `page.${project.ext}`)));
        assert.equal(fs.existsSync(path.join(appDir(project), 'register')), false);
        assert.equal(fs.existsSync(path.join(appDir(project), 'admin')), false);
        assert.ok(fs.existsSync(path.join(appDir(project), 'profile', `page.${project.ext}`)));
        assert.match(
            read(path.join(appDir(project), 'profile', `page.${project.ext}`)),
            /ProfileScreen/
        );
        assert.match(barrel, /LogoutButton/);
        assert.match(barrel, /ProfileScreen/);

        assert.deepEqual(selectedUiRouteList(features, false), ['/login', '/profile']);

        // Provider wired into the layout.
        const layout = read(path.join(appDir(project), `layout.${project.ext}`));

        assert.match(layout, /<AuthAdvancedProvider>\{children\}<\/AuthAdvancedProvider>/);
        assert.ok(
            fs.existsSync(
                path.join(project.frontendDir, 'src', 'components', `AuthAdvancedProvider.${project.ext}`)
            )
        );

        // Rewrite to backend auth prefix.
        const nextConfig = read(path.join(project.frontendDir, 'next.config.mjs'));

        assert.match(nextConfig, /\/api\/v1\/auth\/:path\*/);
        assert.match(nextConfig, /localhost:4000/);

        // Backend mount: pool-based, flags, no admin router, no sessions.
        const entry = serverEntry(project);

        assert.match(entry, /<aibit:auth-advanced>/);
        assert.match(entry, /createAuthModule/);
        assert.match(entry, /'email-login': true/);
        assert.match(entry, /'phone-login': false/);
        assert.match(entry, /'signup': false/);
        assert.match(entry, /customerRouter/);
        assert.doesNotMatch(entry, /adminRouter/);
        assert.match(entry, /admin: \{ enabled: false \}/);
        assert.doesNotMatch(entry, /express-session|mountAuthModule|SESSION_SECRET/);

        // Catch-all 404 runs after the auth mount.
        assert.ok(
            entry.indexOf('__aibitMountAuthAdvanced()') <
            entry.indexOf('status(404)')
        );

        // Environment
        const envFile = read(path.join(project.backendDir, '.env'));

        for (const name of [
            'JWT_ACCESS_SECRET',
            'JWT_REFRESH_SECRET',
            'OTP_HMAC_SECRET',
            'ENCRYPTION_KEY'
        ]) {
            assert.match(
                envFile,
                new RegExp(`^${name}=[a-f0-9]{64}$`, 'm')
            );
        }

        assert.doesNotMatch(envFile, /^GOOGLE_/m);
        assert.doesNotMatch(envFile, /^GITHUB_/m);
        assert.doesNotMatch(envFile, /^SMTP_/m);

        // Installation record
        const installed = findInstalledModules(detectProjectPaths(project.root));
        const record = installed.find(item => item.module === 'auth-advanced');

        assert.ok(record);
        assert.equal(record.features['email-login'], true);
        assert.equal(record.installAdmin, false);

        // Re-running integration is idempotent.
        const again = applyApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(project.root),
            { apply: true, features: result.features }
        );

        assert.equal(again.status, 'already-integrated');
        assert.equal(serverEntry(project), entry);

    } finally {
        project.cleanup();
    }
});

test('enabled optional features add their components and pages', async () => {

    const project = createProject();

    try {

        const features = onlyFeatures([
            'email-login',
            'signup',
            'google-login',
            'passkeys',
            'profile-management',
            'change-password',
            'session-management'
        ]);

        const result = await install(project, features);

        assertInstalled(result);

        const barrel = read(path.join(frontendModule(project), 'index.js'));

        assert.match(barrel, /RegisterForm/);
        assert.match(barrel, /SocialLoginButtons/);
        assert.match(barrel, /PasskeyManagement/);
        assert.match(barrel, /ProfileForm/);
        assert.match(barrel, /SessionList/);

        // Features that stayed off must not leak in.
        assert.doesNotMatch(barrel, /AccountSettings/);

        assertRelativeImportsResolve(frontendModule(project));

        for (const route of [
            'login',
            'register',
            'profile',
            'account/security',
            'account/sessions'
        ]) {
            assert.ok(
                fs.existsSync(path.join(appDir(project), ...route.split('/'), `page.${project.ext}`)),
                `missing page for /${route}`
            );
        }

        assert.equal(
            fs.existsSync(path.join(appDir(project), 'account', 'settings')),
            false
        );

        // Every generated page only imports what the barrel exports.
        const exported = barrelExports(barrel);

        for (const relative of listFiles(appDir(project))) {

            if (!/page\.jsx$/.test(relative)) {
                continue;
            }

            const names = importedNames(
                read(path.join(appDir(project), relative)),
                /modules\/auth-advanced$/
            );

            for (const name of names) {
                assert.ok(
                    exported.has(name),
                    `${relative} imports ${name} which the barrel does not export`
                );
            }
        }

        const security = read(
            path.join(appDir(project), 'account', 'security', `page.${project.ext}`)
        );

        assert.match(security, /ChangePasswordForm/);
        assert.match(security, /PasskeyManagement/);
        assert.doesNotMatch(security, /MFASetupForm/);

    } finally {
        project.cleanup();
    }
});

test('auto-enables prerequisite features', () => {

    const project = createProject();

    try {

        const selected = onlyFeatures([
            'email-login',
            'passwordless-login'
        ]);

        const planned = planSingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            { features: selected }
        );

        // passwordless-login requires email-otp (and login).
        assert.equal(planned.features['email-otp'], true);
        assert.equal(planned.features.login, true);
        assert.equal(planned.constraintErrors.length, 0);

    } finally {
        project.cleanup();
    }
});

test('requireAnyOf blocks installs without an identifier login method', async () => {

    const manifest = advanced.manifest;

    const none = onlyFeatures([]);
    const check = validateFeatureConstraints(
        manifest,
        resolveFeatures(manifest.features, none, {
            manifest,
            throwOnConstraintViolation: false
        }).features
    );

    assert.equal(check.ok, false);
    assert.match(
        check.errors[0],
        /At least one of the following features must be enabled: email-login, username-login, phone-login/
    );

    assert.throws(
        () => resolveFeatures(manifest.features, none, { manifest }),
        /At least one of the following features/
    );

    for (const id of ['email-login', 'username-login', 'phone-login']) {

        const ok = validateFeatureConstraints(
            manifest,
            resolveFeatures(
                manifest.features,
                onlyFeatures([id]),
                { manifest }
            ).features
        );

        assert.equal(ok.ok, true, id);
    }

    const project = createProject();

    try {

        const planned = planSingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            { features: none }
        );

        assert.ok(planned.constraintErrors.length > 0);

        const before = snapshot(project.root);

        const result = await install(project, none);

        assert.equal(result.status, 'blocked');
        assert.ok(
            result.blockers.some(item => item.type === 'feature-constraint')
        );

        assert.deepEqual(snapshot(project.root), before);

    } finally {
        project.cleanup();
    }
});

test('installed basic auth blocks auth-advanced in dry-run and apply', async () => {

    const project = createProject();

    try {

        const detectedProject = detectProject({
            frontendDir: project.frontendDir,
            backendDir: project.backendDir
        });

        plantLegacyAuthInstallation({
            frontendDir: project.frontendDir,
            backendDir: project.backendDir
        });

        const detected = detectProjectPaths(project.root);

        const installed = findInstalledModules(detected);

        assert.ok(installed.some(item => item.module === 'auth'));

        const compatibility = checkModuleCompatibilityConflicts(
            advanced.manifest,
            detected
        );

        assert.ok(
            compatibility.blockers.some(item =>
                item.type === 'incompatible-module' &&
                /auth/.test(item.message)
            ),
            JSON.stringify(compatibility.blockers)
        );

        // Dry-run planning surfaces the blocker.
        const planned = planSingleModuleSetup(
            advanced,
            detected,
            { features: onlyFeatures(['email-login']) }
        );

        assert.ok(planned.moduleConflicts.blockers.length > 0);

        const multi = planMultiModuleInstallation(
            registry,
            ['auth-advanced'],
            detected,
            { allowPreview: false, installedModules: [] }
        );

        assert.ok(
            multi.blockers.some(item => item.type === 'incompatible-module'),
            JSON.stringify(multi.blockers)
        );

        // Apply is blocked and writes nothing.
        const before = snapshot(project.root);

        const result = await install(project, onlyFeatures(['email-login']));

        assert.equal(result.status, 'blocked');
        assert.ok(
            result.blockers.some(item => item.type === 'incompatible-module')
        );

        assert.deepEqual(snapshot(project.root), before);

    } finally {
        project.cleanup();
    }
});

test('installed auth-advanced blocks basic auth', async () => {

    const project = createProject();

    try {

        const result = await install(project, onlyFeatures(['email-login']));

        assertInstalled(result);

        const detected = detectProjectPaths(project.root);

        const compatibility = checkModuleCompatibilityConflicts(
            basic.manifest,
            detected
        );

        assert.ok(
            compatibility.blockers.some(item => item.type === 'incompatible-module')
        );

        assert.throws(
            () => loadModule(registry, 'auth'),
            /no longer distributed/
        );

    } finally {
        project.cleanup();
    }
});

test('migration group 005 is included when only passkeys is selected', async () => {

    const project = createProject();

    try {

        const result = await install(
            project,
            onlyFeatures(['email-login', 'passkeys'])
        );

        assertInstalled(result);

        const sql = listFiles(project.frontendDir)
            .concat(listFiles(project.backendDir))
            .filter(name => name.endsWith('.sql'))
            .map(name => path.basename(name));

        assert.ok(sql.includes('005_mfa_and_passkeys.sql'), sql.join(', '));
        assert.ok(sql.includes('001_core_auth.sql'));
        assert.ok(sql.includes('002_sessions_and_tokens.sql'));

        // Not selected -> not installed.
        assert.ok(!sql.includes('004_social_oauth.sql'));
        assert.ok(!sql.includes('003_verification_and_resets.sql'));
        assert.ok(!sql.includes('008_multi_tenancy.sql'));

    } finally {
        project.cleanup();
    }
});

test('admin files are excluded without admin features', async () => {

    const project = createProject();

    try {

        const features = onlyFeatures([
            'email-login',
            'signup',
            'profile-management',
            'session-management'
        ]);

        const result = await install(project, features);

        assertInstalled(result);

        assert.equal(fs.existsSync(adminModule(project)), false);
        assert.equal(fs.existsSync(path.join(appDir(project), 'admin')), false);

        const installedFiles = result.sourceResult.plan.files.map(
            file => file.source
        );

        assert.equal(
            installedFiles.some(name => name.startsWith('admin/')),
            false
        );

        assert.doesNotMatch(serverEntry(project), /adminRouter/);

    } finally {
        project.cleanup();
    }
});

test('admin files are installed with admin-user-management', async () => {

    const project = createProject();

    try {

        const features = onlyFeatures([
            'email-login',
            'admin-user-management'
        ]);

        const result = await install(project, features);

        assertInstalled(result);

        // role-management is a prerequisite and is admin-owned too.
        assert.equal(result.features['role-management'], true);
        assert.equal(result.sourcePlan.adminIncluded, true);

        assert.ok(fs.existsSync(path.join(adminModule(project), 'index.js')));

        const adminBarrel = read(path.join(adminModule(project), 'index.js'));

        assert.match(adminBarrel, /AdminUserManagement/);
        assert.match(adminBarrel, /AdminRoleManagement/);
        assert.doesNotMatch(adminBarrel, /AdminAuditLogViewer/);
        assert.doesNotMatch(adminBarrel, /AdminAuthSettingsPanel/);

        assertRelativeImportsResolve(adminModule(project));

        // Admin pages only for enabled admin features.
        for (const route of ['users', 'roles']) {
            assert.ok(
                fs.existsSync(path.join(appDir(project), 'admin', route, `page.${project.ext}`)),
                route
            );
        }

        assert.equal(
            fs.existsSync(path.join(appDir(project), 'admin', 'audit-logs')),
            false
        );

        assert.ok(
            fs.existsSync(path.join(appDir(project), 'admin', `layout.${project.ext}`))
        );

        const exported = barrelExports(adminBarrel);

        for (const route of ['users', 'roles']) {

            const names = importedNames(
                read(path.join(appDir(project), 'admin', route, `page.${project.ext}`)),
                /modules\/auth-admin$/
            );

            assert.ok(names.length > 0);

            for (const name of names) {
                assert.ok(exported.has(name), name);
            }
        }

        // Backend mounts the admin router and records installAdmin.
        const entry = serverEntry(project);

        assert.match(entry, /adminRouter/);
        assert.match(entry, /admin: \{ enabled: true \}/);

        const record = findInstalledModules(detectProjectPaths(project.root))
            .find(item => item.module === 'auth-advanced');

        assert.equal(record.installAdmin, true);

    } finally {
        project.cleanup();
    }
});

test('options.installAdmin installs admin files without admin features', () => {

    const project = createProject();

    try {

        const detected = detectProject({
            frontendDir: project.frontendDir,
            backendDir: project.backendDir
        });

        const features = resolveFeatures(
            advanced.manifest.features,
            onlyFeatures(['email-login']),
            { manifest: advanced.manifest }
        ).features;

        const withoutAdmin = createSourcePlan(advanced, detected, { features });
        const withAdmin = createSourcePlan(advanced, detected, {
            features,
            installAdmin: true
        });

        assert.equal(withoutAdmin.adminIncluded, false);
        assert.equal(withAdmin.adminIncluded, true);

        assert.equal(
            withoutAdmin.files.some(file => /auth-admin/.test(file.relativeDestination || '')),
            false
        );

        assert.ok(
            withAdmin.files.some(file => /auth-admin/.test(file.relativeDestination || ''))
        );

    } finally {
        project.cleanup();
    }
});

test('ambiguous admin frontend requires an explicit admin directory', () => {

    const project = createProject();

    try {

        const detected = detectProject({
            frontendDir: project.frontendDir,
            backendDir: project.backendDir
        });

        const features = resolveFeatures(
            advanced.manifest.features,
            onlyFeatures(['email-login', 'admin-user-management']),
            { manifest: advanced.manifest }
        ).features;

        const ambiguous = createSourcePlan(advanced, detected, {
            features,
            frontendCount: 2
        });

        assert.ok(
            ambiguous.conflicts.some(item => /admin-directory/.test(item)),
            JSON.stringify(ambiguous.conflicts)
        );

        const explicit = createSourcePlan(advanced, detected, {
            features,
            frontendCount: 2,
            adminDirectory: project.frontendDir
        });

        assert.equal(
            explicit.conflicts.some(item => /admin-directory/.test(item)),
            false,
            JSON.stringify(explicit.conflicts)
        );

        // Separate admin applications are not silently accepted.
        const separate = createSourcePlan(advanced, detected, {
            features,
            adminDirectory: project.backendDir
        });

        assert.ok(separate.conflicts.length > 0);

    } finally {
        project.cleanup();
    }
});

test('dry-run does not write any files', async () => {

    const project = createProject();

    try {

        const before = snapshot(project.root);

        const detected = detectProjectPaths(project.root);

        const planned = planSingleModuleSetup(
            advanced,
            detected,
            {
                features: onlyFeatures([
                    'email-login',
                    'admin-user-management'
                ])
            }
        );

        assert.ok(planned.sourcePlan.files.length > 0);
        assert.equal(planned.sourcePlan.adminIncluded, true);
        assert.ok(planned.integrationPlan.changes.length > 0);
        assert.equal(planned.integrationPlan.applied, false);

        planMultiModuleInstallation(
            registry,
            ['auth-advanced'],
            detected,
            { allowPreview: false, installedModules: [] }
        );

        assert.deepEqual(snapshot(project.root), before);

    } finally {
        project.cleanup();
    }
});

test('Vite React frontends are supported for auth-advanced', () => {

    const vite = createProject({ framework: 'vite' });

    try {

        const plan = planApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(vite.root)
        );

        assert.equal(plan.supported, true, JSON.stringify(plan.blockers));
        assert.equal(plan.framework, 'vite-react');

        const applied = applyApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(vite.root),
            {
                apply: true,
                features: {
                    login: true,
                    'email-login': true,
                    signup: true
                },
                installAdmin: false
            }
        );

        assert.equal(applied.adapter, 'vite-react');
        assert.equal(applied.complete, true, JSON.stringify(applied));
        assert.ok(
            fs.existsSync(
                path.join(
                    vite.frontendDir,
                    'src',
                    'aibit',
                    'AuthAdvancedProvider.jsx'
                )
            )
        );
        assert.ok(
            fs.existsSync(
                path.join(
                    vite.frontendDir,
                    'src',
                    'aibit',
                    'AiBitAuthAdvancedPathRouter.jsx'
                )
            )
        );

        const viteConfig = fs.readFileSync(
            path.join(vite.frontendDir, 'vite.config.js'),
            'utf8'
        );
        assert.match(viteConfig, /\/api\/v1\/auth/);

        const main = fs.readFileSync(
            path.join(vite.frontendDir, 'src', 'main.jsx'),
            'utf8'
        );
        assert.match(main, /AuthAdvancedProvider/);
        assert.match(main, /AiBitAuthAdvancedPathRouter/);

        const provider = fs.readFileSync(
            path.join(
                vite.frontendDir,
                'src',
                'aibit',
                'AuthAdvancedProvider.jsx'
            ),
            'utf8'
        );
        assert.match(provider, /createBrowserNavigationAdapter/);
        assert.match(provider, /VITE_AUTH_API_URL/);

    } finally {
        vite.cleanup();
    }
});

test('Vite React Router apps receive injected auth routes', () => {

    const vite = createProject({ framework: 'vite' });

    try {

        write(
            path.join(vite.frontendDir, 'src', 'App.jsx'),
            "import { BrowserRouter, Routes, Route } from 'react-router-dom';\n" +
            'export default function App() {\n' +
            '  return (\n' +
            '    <BrowserRouter>\n' +
            '      <Routes>\n' +
            '        <Route path="/" element={<div>Home</div>} />\n' +
            '      </Routes>\n' +
            '    </BrowserRouter>\n' +
            '  );\n' +
            '}\n'
        );

        const applied = applyApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(vite.root),
            {
                apply: true,
                features: {
                    login: true,
                    'email-login': true,
                    signup: true
                },
                installAdmin: false
            }
        );

        assert.equal(applied.complete, true, JSON.stringify(applied));

        const app = fs.readFileSync(
            path.join(vite.frontendDir, 'src', 'App.jsx'),
            'utf8'
        );
        assert.match(app, /path=["']\/login["']/);
        assert.match(app, /LoginForm/);
        assert.doesNotMatch(app, /AiBitAuthAdvancedPathRouter/);

        const main = fs.readFileSync(
            path.join(vite.frontendDir, 'src', 'main.jsx'),
            'utf8'
        );
        assert.match(main, /AuthAdvancedProvider/);
        assert.doesNotMatch(main, /AiBitAuthAdvancedPathRouter/);

    } finally {
        vite.cleanup();
    }
});

test('full Vite setup installs sources, provider, proxy and backend mount', async () => {

    const project = createProject({ framework: 'vite' });

    try {

        const features = onlyFeatures([
            'email-login',
            'signup',
            'admin-user-management'
        ]);

        const result = await install(project, features, {
            installAdmin: true
        });

        assertInstalled(result);

        assert.ok(
            fs.existsSync(
                path.join(
                    project.backendDir,
                    'modules',
                    'auth-advanced',
                    'index.js'
                )
            )
        );
        assert.ok(fs.existsSync(frontendModule(project)));
        assert.ok(fs.existsSync(adminModule(project)));

        const provider = read(
            path.join(
                project.frontendDir,
                'src',
                'aibit',
                'AuthAdvancedProvider.jsx'
            )
        );
        assert.match(provider, /createBrowserNavigationAdapter/);
        assert.match(provider, /VITE_AUTH_API_URL/);

        const router = read(
            path.join(
                project.frontendDir,
                'src',
                'aibit',
                'AiBitAuthAdvancedPathRouter.jsx'
            )
        );
        assert.match(router, /\/login/);
        assert.match(router, /\/register/);
        assert.match(router, /\/profile/);
        assert.match(router, /ProfileScreen/);
        assert.match(router, /\/admin\/users/);
        assert.match(router, /AdminUserManagement/);

        const viteConfig = read(
            path.join(project.frontendDir, 'vite.config.js')
        );
        assert.match(viteConfig, /\/api\/v1\/auth/);

        const entry = serverEntry(project);
        assert.match(entry, /createAuthModule/);
        assert.match(entry, /'email-login': true/);
        assert.match(entry, /'signup': true/);
        assert.match(entry, /adminRouter/);

    } finally {
        project.cleanup();
    }
});

test('incompatible modules are detected before feature planning', () => {

    const {
        collectEarlyIncompatibilityBlockers
    } = require('../../packages/module-cli/src/module-conflicts');

    const blockers = collectEarlyIncompatibilityBlockers(
        [basic.manifest, advanced.manifest],
        { frontendDir: null, backendDir: null },
        { installed: [] }
    ).blockers;

    assert.ok(
        blockers.some(item =>
            item.type === 'incompatible-module' &&
            (
                (item.module === 'auth' &&
                    item.conflictsWith === 'auth-advanced') ||
                (item.module === 'auth-advanced' &&
                    item.conflictsWith === 'auth')
            )
        ),
        JSON.stringify(blockers)
    );
});

test('Next.js Pages Router remains unsupported for auth-advanced', () => {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-auth-advanced-pages-')
    );
    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

    try {

        write(
            path.join(client, 'package.json'),
            JSON.stringify({
                name: 'client',
                private: true,
                dependencies: {
                    next: '15.0.0',
                    react: '19.0.0',
                    'react-dom': '19.0.0'
                }
            }, null, 2)
        );

        write(
            path.join(client, 'pages', 'index.jsx'),
            'export default function Home() {\n' +
            '  return <main>Home</main>;\n' +
            '}\n'
        );

        for (const [dir, name, version] of [
            [client, 'react', '19.0.0'],
            [client, 'react-dom', '19.0.0'],
            [client, 'next', '15.0.0'],
            [server, 'express', '5.0.0'],
            [server, 'mysql2', '3.14.0']
        ]) {
            write(
                path.join(dir, 'node_modules', name, 'package.json'),
                JSON.stringify({ name, version })
            );
        }

        write(
            path.join(server, 'package.json'),
            JSON.stringify({
                name: 'server',
                private: true,
                dependencies: {
                    express: '^5.0.0',
                    mysql2: '^3.14.0'
                }
            }, null, 2)
        );

        write(
            path.join(server, 'src', 'index.js'),
            "const express = require('express');\n" +
            'const app = express();\n' +
            'app.listen(4000);\n'
        );

        const plan = planApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(root)
        );

        assert.equal(plan.supported, false);
        assert.ok(
            plan.blockers.some(item =>
                /App Router|Pages Router|does not support/i.test(item)
            ),
            JSON.stringify(plan.blockers)
        );

    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('backend mount is regenerated, not duplicated, when flags change', () => {

    const source =
        'import express from "express";\n' +
        'import mysql from "mysql2/promise";\n' +
        'const app = express();\n' +
        'const pool = mysql.createPool({});\n' +
        'app.use((_req, res) => res.status(404).json({}));\n' +
        'app.listen(3000);\n';

    const first = ensureBackendMount(source, {
        features: { login: true, 'email-login': true },
        installAdmin: false
    });

    assert.equal(first.complete, true);
    assert.equal(first.changed, true);

    // Reuses the host pool; no second pool and no mysql bootstrap.
    assert.match(first.source, /typeof pool\.promise === 'function'/);
    assert.doesNotMatch(first.source, /mysqlPromise/);
    assert.match(first.source, /import \{ createAuthModule \} from '\.\/modules\/auth-advanced\/index\.js'/);
    assert.doesNotMatch(first.source, /adminRouter/);

    const second = ensureBackendMount(first.source, {
        features: { login: true, 'email-login': true },
        installAdmin: false
    });

    assert.equal(second.changed, false);

    const third = ensureBackendMount(first.source, {
        features: { login: true, 'email-login': true, passkeys: true },
        installAdmin: true
    });

    assert.equal(third.changed, true);
    assert.equal(third.source.match(/<aibit:auth-advanced>/g).length, 1);
    assert.equal(third.source.match(/createAuthModule\(\{/g).length, 1);
    assert.match(third.source, /'passkeys': true/);
    assert.match(third.source, /adminRouter/);

    // Catch-all stays after the mount.
    assert.ok(
        third.source.indexOf('createAuthModule({') <
        third.source.indexOf('status(404)')
    );
});

test('migration table prefix is applied in memory with an unchanged checksum', async () => {

    const migrationsDir = path.join(REGISTRY, 'auth-advanced', 'migrations');
    const files = listMigrationFiles(migrationsDir);

    const core = files.find(file => file.name === '001_core_auth.sql');

    assert.ok(core);
    assert.match(core.content, /\{\{PREFIX\}\}/);

    const before = read(core.file);

    const prefixed = applyTablePrefix(core.content, 'auth_');

    assert.doesNotMatch(prefixed, /\{\{PREFIX\}\}/);
    assert.match(prefixed, /auth_users/);

    // The checksum is over the original content.
    assert.equal(
        core.checksum,
        crypto.createHash('sha256').update(core.content).digest('hex')
    );

    // Migration files are never rewritten.
    assert.equal(read(core.file), before);

    const executed = [];
    const tracked = [];

    const database = {
        query(sql, values, callback) {

            if (/SHOW COLUMNS FROM/.test(sql)) {
                const error = new Error('no table');
                error.code = 'ER_NO_SUCH_TABLE';
                return callback(error);
            }

            if (/SELECT migration_id/.test(sql)) {
                const error = new Error('no tracking table');
                error.code = 'ER_NO_SUCH_TABLE';
                return callback(error);
            }

            if (/INSERT INTO aibit_schema_migrations/.test(sql)) {
                tracked.push(values);
                return callback(null, {});
            }

            executed.push(sql);
            callback(null, []);
        }
    };

    const result = await applyMigrations({
        migrationsDir,
        database,
        apply: true,
        moduleName: 'auth-advanced',
        tablePrefix: 'auth_',
        features: resolveFeatures(
            advanced.manifest.features,
            onlyFeatures(['email-login']),
            { manifest: advanced.manifest }
        ).features,
        featureDefinitions: advanced.manifest.features
    });

    assert.equal(result.failed, null, JSON.stringify(result.failed));
    assert.equal(result.tablePrefix, 'auth_');
    assert.ok(executed.length > 0);
    assert.ok(executed.every(sql => !/\{\{PREFIX\}\}/.test(sql)));
    assert.ok(executed.some(sql => /auth_users/.test(sql)));

    const coreRecord = tracked.find(values => values[0] === '001_core_auth');

    assert.ok(coreRecord);
    assert.equal(coreRecord[1], core.checksum);

    // Dry-run does not execute anything.
    executed.length = 0;

    const dry = await planMigrations({
        migrationsDir,
        database,
        moduleName: 'auth-advanced',
        tablePrefix: 'auth_'
    });

    assert.equal(dry.tablePrefix, 'auth_');
    assert.equal(executed.length, 0);

    await assert.rejects(
        () => applyMigrations({
            migrationsDir,
            database,
            apply: false,
            moduleName: 'auth-advanced',
            tablePrefix: 'bad prefix;'
        }),
        /Invalid table prefix/
    );
});

test('schema compatibility distinguishes basic and advanced users tables', async () => {

    function queryFor(tables) {

        return async (sql) => {

            const match = sql.match(/SHOW COLUMNS FROM `?(\w+)`?/);

            if (match && tables[match[1]]) {
                return tables[match[1]].map(Field => ({ Field }));
            }

            const error = new Error('no table');
            error.code = 'ER_NO_SUCH_TABLE';
            throw error;
        };
    }

    const basicUsers = ['userId', 'username', 'password'];
    const advancedUsers = ['id', 'email_normalized', 'account_status'];

    // Empty database
    const empty = await inspectSchemaCompatibility({
        query: queryFor({}),
        moduleName: 'auth-advanced',
        tablePrefix: ''
    });

    assert.equal(empty.compatible, true);
    assert.equal(empty.missingTable, true);

    // Basic users table + advanced without prefix -> blocked
    const collision = await inspectSchemaCompatibility({
        query: queryFor({ users: basicUsers }),
        moduleName: 'auth-advanced',
        tablePrefix: ''
    });

    assert.equal(collision.compatible, false);
    assert.match(collision.reason, /basic auth/);
    assert.match(collision.reason, /prefix/);

    // Same database, prefixed advanced install -> fine
    const prefixed = await inspectSchemaCompatibility({
        query: queryFor({ users: basicUsers }),
        moduleName: 'auth-advanced',
        tablePrefix: 'auth_'
    });

    assert.equal(prefixed.compatible, true);

    // Prefixed table owned by basic auth -> reported
    const wrongOwner = await inspectSchemaCompatibility({
        query: queryFor({ auth_users: basicUsers }),
        moduleName: 'auth-advanced',
        tablePrefix: 'auth_'
    });

    assert.equal(wrongOwner.compatible, false);
    assert.match(wrongOwner.reason, /belongs to basic auth/);

    // Basic auth over an advanced users table -> blocked
    const reverse = await inspectSchemaCompatibility({
        query: queryFor({ users: advancedUsers }),
        moduleName: 'auth',
        tablePrefix: ''
    });

    assert.equal(reverse.compatible, false);
    assert.match(reverse.reason, /auth-advanced/);

    // Basic auth keeps its original behavior.
    const legacy = await inspectSchemaCompatibility({
        query: queryFor({ users: basicUsers }),
        moduleName: 'auth'
    });

    assert.equal(legacy.compatible, true);
});

test('feature enable after install adds optional customer files', async () => {

    const {
        applyEnableFeature
    } = require('../../packages/module-cli/src/feature-lifecycle');

    const project = createProject();

    try {
        const features = onlyFeatures(['email-login']);
        const result = await install(project, features);
        assertInstalled(result);

        const registerFile = path.join(
            frontendModule(project),
            'components',
            'forms',
            'RegisterForm.jsx'
        );

        assert.equal(fs.existsSync(registerFile), false);

        const enabled = await applyEnableFeature(
            advanced,
            project,
            'signup',
            { apply: true }
        );

        assert.equal(
            enabled.complete,
            true,
            JSON.stringify({
                status: enabled.status,
                inconsistencies: enabled.inconsistencies
            }, null, 2)
        );
        assert.equal(fs.existsSync(registerFile), true);

        const barrel = read(
            path.join(frontendModule(project), 'index.js')
        );

        assert.match(barrel, /RegisterForm/);

        const record = JSON.parse(
            read(
                path.join(
                    project.frontendDir,
                    'aibit-integration',
                    'auth-advanced',
                    'installation.json'
                )
            )
        );

        assert.equal(record.features.signup, true);
    } finally {
        fs.rmSync(project.root, { recursive: true, force: true });
    }
});
