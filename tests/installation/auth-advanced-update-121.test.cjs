const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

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

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function createProject() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-auth-advanced-update-'));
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
        "import { defineConfig } from 'vite';\n" +
        "import react from '@vitejs/plugin-react';\n\n" +
        'export default defineConfig({\n' +
        '  plugins: [react()],\n' +
        '});\n'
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

test('updating a 1.2.0 installation installs email recovery fixes as 1.2.4', async () => {
    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    assert.equal(advanced.manifest.version, '1.2.4');

    const project = createProject();

    try {
        const detected = detectProjectPaths(project.root);
        const installed = await applySingleModuleSetup(
            advanced,
            detected,
            { skipDependencies: true, installAdmin: false }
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
        assert.equal(record.version, '1.2.4');

        const authEntry = record.files.find(file =>
            String(file.destination || '').replace(/\\/g, '/').endsWith(
                'modules/auth-advanced/services/AuthService.js'
            )
        );
        assert.ok(authEntry, 'AuthService.js must be recorded');

        const installedAuth = path.join(project.backendDir, ...authEntry.destination.split('/'));
        const baselineAuth = path.join(
            project.frontendDir,
            'aibit-integration',
            'auth-advanced',
            authEntry.baseline
        );

        const current = fs.readFileSync(installedAuth, 'utf8');
        assert.match(current, /verifyPassword\(byEmail\.password_hash, password\)/);

        const stale = current
            .replace(
                /const ownsAccount = await verifyPassword\(byEmail\.password_hash, password\);\r?\n\s*if \(!ownsAccount\) \{\r?\n\s*return null;\r?\n\s*\}\r?\n/,
                ''
            )
            .replace(
                'async _recoverUnverifiedRegistration({',
                'async _recoverUnverifiedRegistration(/* stale-1.2.0 */ {'
            );

        assert.doesNotMatch(stale, /verifyPassword\(byEmail\.password_hash, password\)/);

        fs.writeFileSync(installedAuth, stale, 'utf8');
        fs.writeFileSync(baselineAuth, stale, 'utf8');

        const staleHash = hashFile(installedAuth);
        record.version = '1.2.0';
        for (const file of record.files) {
            if (file.destination === authEntry.destination) {
                file.originalHash = staleHash;
                file.installedHash = staleHash;
            }
        }
        fs.writeFileSync(recordFile, JSON.stringify(record, null, 2) + '\n', 'utf8');

        const sameVersionPlan = planModuleUpdate(
            registry,
            'auth-advanced',
            detected
        );
        assert.equal(sameVersionPlan.current, false);

        const updated = await applyModuleUpdate(sameVersionPlan, {
            apply: true,
            approveDeps: true
        });
        assert.equal(updated.applied, true, JSON.stringify(updated.conflicts || updated, null, 2));

        const nextRecord = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
        assert.equal(nextRecord.version, '1.2.4');
        assert.equal(nextRecord.previousVersion, '1.2.0');

        const after = fs.readFileSync(installedAuth, 'utf8');
        assert.match(after, /verifyPassword\(byEmail\.password_hash, password\)/);
        assert.match(after, /passwordChanged: false/);
        assert.match(after, /identityChanged: false/);
        assert.doesNotMatch(after, /stale-1.2.0/);
        assert.equal(
            hashFile(installedAuth),
            hashFile(path.join(advanced.directory, 'backend/services/AuthService.js'))
        );
    } finally {
        project.cleanup();
    }
});
