const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    retrieveRegistry,
    readCachedRegistry,
    registryCacheRoot,
    REGISTRY_VERSION
} = require('../../packages/module-cli/src/registry-provider');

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

const {
    validateCliRegistryPin
} = require('../../scripts/validate-cli-registry-pin.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const BUILT_REGISTRY_PACKAGE = path.join(
    ROOT,
    'packages',
    'module-registry'
);

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function copyDir(from, to) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, { recursive: true });
}

function rewriteJson(file, mutator) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    mutator(data);
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

const REAL_REGISTRY_250 = path.join(
    os.homedir(),
    '.aibit',
    'cache',
    'registries',
    '2.5.0'
);

function refreshInventoryHashes(moduleDir) {
    const filesJson = path.join(moduleDir, 'files.json');
    const inventory = JSON.parse(fs.readFileSync(filesJson, 'utf8'));
    inventory.files = inventory.files.map(file => {
        const absolute = path.join(moduleDir, ...file.path.split('/'));
        const stat = fs.statSync(absolute);
        return {
            ...file,
            size: stat.size,
            sha256: require('node:crypto')
                .createHash('sha256')
                .update(fs.readFileSync(absolute))
                .digest('hex')
        };
    });
    fs.writeFileSync(filesJson, JSON.stringify(inventory, null, 2) + '\n');
}

function seedCache(home, version, { authAdvancedVersion } = {}) {
    const cacheRoot = path.join(
        home,
        '.aibit',
        'cache',
        'registries',
        version
    );
    fs.rmSync(cacheRoot, { recursive: true, force: true });

    if (
        version === '2.5.0' &&
        fs.existsSync(path.join(REAL_REGISTRY_250, 'package.json'))
    ) {
        copyDir(REAL_REGISTRY_250, cacheRoot);
        return cacheRoot;
    }

    fs.mkdirSync(cacheRoot, { recursive: true });
    fs.copyFileSync(
        path.join(BUILT_REGISTRY_PACKAGE, 'package.json'),
        path.join(cacheRoot, 'package.json')
    );
    rewriteJson(path.join(cacheRoot, 'package.json'), data => {
        data.version = version;
    });
    copyDir(
        path.join(BUILT_REGISTRY_PACKAGE, 'registry'),
        path.join(cacheRoot, 'registry')
    );
    rewriteJson(path.join(cacheRoot, 'registry', 'registry.json'), data => {
        data.version = version;
    });
    if (authAdvancedVersion) {
        const moduleDir = path.join(cacheRoot, 'registry', 'auth-advanced');
        rewriteJson(path.join(moduleDir, 'module.json'), data => {
            data.version = authAdvancedVersion;
        });
        rewriteJson(path.join(moduleDir, 'files.json'), data => {
            data.version = authAdvancedVersion;
        });
        rewriteJson(path.join(cacheRoot, 'registry', 'registry.json'), data => {
            const entry = data.modules.find(item => item.name === 'auth-advanced');
            if (entry) {
                entry.version = authAdvancedVersion;
            }
        });
        refreshInventoryHashes(moduleDir);
    }
    return cacheRoot;
}

async function withIsolatedHome(run) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-home-'));
    const previous = {
        HOME: process.env.HOME,
        USERPROFILE: process.env.USERPROFILE
    };
    process.env.HOME = home;
    process.env.USERPROFILE = home;

    try {
        return await run(home);
    } finally {
        if (previous.HOME === undefined) {
            delete process.env.HOME;
        } else {
            process.env.HOME = previous.HOME;
        }
        if (previous.USERPROFILE === undefined) {
            delete process.env.USERPROFILE;
        } else {
            process.env.USERPROFILE = previous.USERPROFILE;
        }
        fs.rmSync(home, { recursive: true, force: true });
    }
}

function createProject() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-cached-update-'));
    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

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
        'export default function App() {\n  return <div>Home</div>;\n}\n'
    );
    write(
        path.join(client, 'vite.config.js'),
        "import { defineConfig } from 'vite';\nexport default defineConfig({});\n"
    );

    const frontendDeps = {
        react: '19.0.0',
        'react-dom': '19.0.0',
        vite: '6.0.0',
        '@hookform/resolvers': '5.0.1',
        '@simplewebauthn/browser': '13.1.0',
        'react-hook-form': '7.56.1',
        zod: '3.24.2'
    };
    const backendDeps = {
        express: '5.0.0',
        mysql2: '3.14.0',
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

    for (const [name, version] of Object.entries(frontendDeps)) {
        write(
            path.join(client, 'node_modules', ...name.split('/'), 'package.json'),
            JSON.stringify({ name, version })
        );
    }
    for (const [name, version] of Object.entries(backendDeps)) {
        write(
            path.join(server, 'node_modules', ...name.split('/'), 'package.json'),
            JSON.stringify({ name, version })
        );
    }

    write(
        path.join(client, 'package.json'),
        JSON.stringify({
            name: 'client',
            private: true,
            dependencies: frontendDeps
        }, null, 2)
    );
    write(
        path.join(server, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            type: 'commonjs',
            dependencies: backendDeps
        }, null, 2)
    );
    write(
        path.join(server, 'src', 'index.js'),
        'require("dotenv").config();\n' +
        'const express = require("express");\n' +
        'const app = express();\n' +
        'app.listen(4000);\n'
    );

    return {
        root,
        frontendDir: client,
        backendDir: server,
        cleanup() {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };
}

test('CLI registry pin matches registry 3.0.2', () => {
    const versions = validateCliRegistryPin();
    assert.equal(REGISTRY_VERSION, '3.0.2');
    assert.equal(versions.pin, '3.0.2');
    assert.equal(versions.registryPackage, '3.0.2');
});

test('cached registry 2.5.2 is ignored when 3.0.2 is required', async () => {
    await withIsolatedHome(home => {
        seedCache(home, '2.5.0', { authAdvancedVersion: '1.2.0' });
        seedCache(home, '2.5.2', { authAdvancedVersion: '1.2.1' });
        seedCache(home, '2.5.5');
        seedCache(home, '3.0.2');

        assert.equal(registryCacheRoot('2.5.2').startsWith(home), true);
        assert.equal(readCachedRegistry('2.5.2').version, '2.5.2');

        const poisoned = path.join(
            home,
            '.aibit',
            'cache',
            'registries',
            '3.0.2',
            'package.json'
        );
        const original = fs.readFileSync(poisoned, 'utf8');
        rewriteJson(poisoned, data => {
            data.version = '2.5.2';
        });
        assert.equal(readCachedRegistry('3.0.2'), null);
        fs.writeFileSync(poisoned, original);

        const provider = retrieveRegistry();
        try {
            assert.equal(provider.version, '3.0.2');
            assert.equal(provider.cached, true);
            const registry = loadRegistry(provider.directory);
            const advanced = loadModule(registry, 'auth-advanced');
            assert.equal(registry.version, '3.0.2');
            assert.equal(advanced.manifest.version, '1.2.6');
        } finally {
            provider.cleanup();
        }
    });
});

test('auth-advanced 1.2.0 updates to 1.2.6 despite cached registry 2.5.0', async () => {
    await withIsolatedHome(async home => {
        seedCache(home, '2.5.0', { authAdvancedVersion: '1.2.0' });
        seedCache(home, '2.5.2', { authAdvancedVersion: '1.2.1' });
        seedCache(home, '2.5.5');
        seedCache(home, '3.0.2');

        const staleProvider = retrieveRegistry({ version: '2.5.0' });
        try {
            const staleRegistry = loadRegistry(staleProvider.directory);
            const staleModule = loadModule(staleRegistry, 'auth-advanced');
            assert.equal(staleModule.manifest.version, '1.2.0');
        } finally {
            staleProvider.cleanup();
        }

        const provider = retrieveRegistry();
        const registry = loadRegistry(provider.directory);
        const advanced = loadModule(registry, 'auth-advanced');
        assert.equal(provider.version, '3.0.2');
        assert.equal(advanced.manifest.version, '1.2.6');

        const project = createProject();

        try {
            const detected = detectProjectPaths(project.root);
            const features = {};
            for (const id of Object.keys(advanced.manifest.features)) {
                features[id] = Boolean(advanced.manifest.features[id].default);
            }
            features.login = true;
            features['remember-me'] = false;
            features.captcha = false;
            for (const [id, definition] of Object.entries(advanced.manifest.features)) {
                if (definition.admin === true) {
                    features[id] = false;
                }
            }

            const installed = await applySingleModuleSetup(
                advanced,
                detected,
                {
                    skipDependencies: true,
                    installAdmin: false,
                    features
                }
            );
            assert.equal(
                installed.status,
                'installed',
                JSON.stringify(installed.blockers || installed, null, 2)
            );

            const recordFile = path.join(
                project.frontendDir,
                'aibit-integration',
                'auth-advanced',
                'installation.json'
            );
            const record = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
            assert.equal(record.features['remember-me'], false);
            assert.equal(record.features.captcha, false);

            const loginEntry = record.files.find(file =>
                String(file.destination || '').replace(/\\/g, '/').endsWith(
                    'modules/auth-advanced/components/forms/LoginForm.jsx'
                )
            );
            assert.ok(loginEntry, 'LoginForm.jsx must be recorded');

            const loginFile = path.join(
                project.frontendDir,
                ...loginEntry.destination.split('/')
            );
            const baselineLogin = path.join(
                project.frontendDir,
                'aibit-integration',
                'auth-advanced',
                loginEntry.baseline
            );
            const customized =
                '// CLIENT_CUSTOM_MARKER\n' +
                fs.readFileSync(loginFile, 'utf8');
            fs.writeFileSync(loginFile, customized, 'utf8');
            loginEntry.installedHash = hashFile(loginFile);

            const authEntry = record.files.find(file =>
                String(file.destination || '').replace(/\\/g, '/').endsWith(
                    'modules/auth-advanced/services/AuthService.js'
                )
            );
            const installedAuth = path.join(
                project.backendDir,
                ...authEntry.destination.split('/')
            );
            const baselineAuth = path.join(
                project.frontendDir,
                'aibit-integration',
                'auth-advanced',
                authEntry.baseline
            );
            const current = fs.readFileSync(installedAuth, 'utf8');
            const stale = current
                .replace(
                    /const ownsAccount = await verifyPassword\(byEmail\.password_hash, password\);\r?\n\s*if \(!ownsAccount\) \{\r?\n\s*return null;\r?\n\s*\}\r?\n/,
                    ''
                )
                .replace(
                    'async _recoverUnverifiedRegistration({',
                    'async _recoverUnverifiedRegistration(/* stale-1.2.0 */ {'
                );
            fs.writeFileSync(installedAuth, stale, 'utf8');
            fs.writeFileSync(baselineAuth, stale, 'utf8');
            const staleHash = hashFile(installedAuth);

            record.version = '1.2.0';
            record.registryVersion = '2.5.0';
            for (const file of record.files) {
                if (file.destination === authEntry.destination) {
                    file.originalHash = staleHash;
                    file.installedHash = staleHash;
                }
                if (file.destination === loginEntry.destination) {
                    file.installedHash = loginEntry.installedHash;
                }
            }
            fs.writeFileSync(recordFile, JSON.stringify(record, null, 2) + '\n');

            const stalePlan = planModuleUpdate(
                loadRegistry(path.join(home, '.aibit', 'cache', 'registries', '2.5.0', 'registry')),
                'auth-advanced',
                detected
            );
            assert.equal(
                stalePlan.current,
                true,
                'cached registry 2.5.0 still reports auth-advanced 1.2.0 as current'
            );

            const plan = planModuleUpdate(registry, 'auth-advanced', detected);
            assert.equal(plan.current, false);

            const updated = await applyModuleUpdate(plan, {
                apply: true,
                approveDeps: true
            });
            assert.equal(
                updated.applied,
                true,
                JSON.stringify(updated.conflicts || updated, null, 2)
            );

            const nextRecord = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
            assert.equal(nextRecord.version, '1.2.6');
            assert.equal(nextRecord.previousVersion, '1.2.0');
            assert.equal(nextRecord.features['remember-me'], false);
            assert.equal(nextRecord.features.captcha, false);
            assert.match(fs.readFileSync(loginFile, 'utf8'), /CLIENT_CUSTOM_MARKER/);
            assert.match(
                fs.readFileSync(installedAuth, 'utf8'),
                /verifyPassword\(byEmail\.password_hash, password\)/
            );
            assert.equal(fs.existsSync(baselineLogin), true);
        } finally {
            project.cleanup();
            provider.cleanup();
        }
    });
});
