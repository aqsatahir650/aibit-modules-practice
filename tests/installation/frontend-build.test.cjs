const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
    execNpmSync
} = require('../helpers/npm-exec.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const ADVANCED_FRONTEND = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry',
    'auth-advanced',
    'frontend'
);

const ADVANCED_FEATURES = {
    login: true,
    'email-login': true,
    signup: true
};

function frontendDependencies() {
    return {
        react: '^19.0.0',
        'react-dom': '^19.0.0',
        'react-hook-form': '^7.56.1',
        zod: '^3.24.2',
        '@hookform/resolvers': '^5.0.1',
        '@simplewebauthn/browser': '^13.1.0'
    };
}

test('auth-advanced frontend module builds with Vite', async t => {

    const temp = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-frontend-build-')
    );

    t.after(() => {
        fs.rmSync(temp, {
            recursive: true,
            force: true
        });
    });

    fs.cpSync(ADVANCED_FRONTEND, path.join(temp, 'src'), {
        recursive: true
    });

    fs.writeFileSync(
        path.join(temp, 'package.json'),
        JSON.stringify({
            name: 'aibit-auth-advanced-frontend-build',
            private: true,
            type: 'module',
            dependencies: frontendDependencies(),
            devDependencies: {
                vite: '^6.0.0',
                '@vitejs/plugin-react': '^4.3.0'
            }
        }, null, 2)
    );

    fs.writeFileSync(
        path.join(temp, 'index.html'),
        `<!doctype html><html><body><div id="root"></div><script type="module" src="/main.jsx"></script></body></html>`
    );

    fs.writeFileSync(
        path.join(temp, 'main.jsx'),
        `import React from 'react';\n` +
        `import { createRoot } from 'react-dom/client';\n` +
        `import { AuthProvider, LoginForm } from './src/index.js';\n` +
        `createRoot(document.getElementById('root')).render(\n` +
        `  <AuthProvider config={{ apiBaseUrl: '/api/v1/auth' }}>\n` +
        `    <LoginForm />\n` +
        `  </AuthProvider>\n` +
        `);\n`
    );

    fs.writeFileSync(
        path.join(temp, 'vite.config.js'),
        `import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\nexport default defineConfig({ plugins: [react()], build: { outDir: 'dist' } });\n`
    );

    execNpmSync(
        ['install', '--no-fund', '--no-audit'],
        {
            cwd: temp,
            stdio: 'pipe',
            windowsHide: true
        }
    );

    execNpmSync(
        ['exec', '--', 'vite', 'build'],
        {
            cwd: temp,
            stdio: 'pipe',
            windowsHide: true
        }
    );

    assert.ok(
        fs.existsSync(path.join(temp, 'dist'))
    );
});

test('generated no-router auth-advanced integration compiles with Vite', async t => {

    const {
        applyApplicationIntegration
    } = require('../../packages/module-cli/src/integration-engine');

    const temp = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-integrated-build-')
    );

    t.after(() => {
        fs.rmSync(temp, {
            recursive: true,
            force: true
        });
    });

    const frontend = path.join(temp, 'frontend');
    const backend = path.join(temp, 'backend');

    fs.mkdirSync(path.join(frontend, 'src', 'modules'), {
        recursive: true
    });

    fs.mkdirSync(backend, { recursive: true });

    fs.cpSync(
        ADVANCED_FRONTEND,
        path.join(frontend, 'src', 'modules', 'auth-advanced'),
        { recursive: true }
    );

    fs.writeFileSync(
        path.join(frontend, 'src', 'App.jsx'),
        `export default function App() {\n  return <div>Vite Home</div>;\n}\n`
    );

    fs.writeFileSync(
        path.join(frontend, 'src', 'main.jsx'),
        `import { StrictMode } from 'react';\n` +
        `import { createRoot } from 'react-dom/client';\n` +
        `import App from './App.jsx';\n\n` +
        `createRoot(document.getElementById('root')).render(\n` +
        `  <StrictMode>\n` +
        `    <App />\n` +
        `  </StrictMode>,\n` +
        `)\n`
    );

    fs.writeFileSync(
        path.join(frontend, 'vite.config.js'),
        `import { defineConfig } from 'vite';\n` +
        `import react from '@vitejs/plugin-react';\n` +
        `export default defineConfig({ plugins: [react()] })\n`
    );

    fs.writeFileSync(
        path.join(backend, 'index.js'),
        `import express from 'express';\n` +
        `const app = express();\n` +
        `const db = {};\n` +
        `app.listen(4000);\n`
    );

    fs.writeFileSync(
        path.join(frontend, 'package.json'),
        JSON.stringify({
            name: 'aibit-integrated-frontend',
            private: true,
            type: 'module',
            dependencies: frontendDependencies(),
            devDependencies: {
                vite: '^6.0.0',
                '@vitejs/plugin-react': '^4.3.0'
            }
        }, null, 2)
    );

    fs.writeFileSync(
        path.join(frontend, 'index.html'),
        `<!doctype html><html><body><div id="root"></div>` +
        `<script type="module" src="/src/main.jsx"></script>` +
        `</body></html>`
    );

    fs.writeFileSync(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            private: true,
            dependencies: { express: '^4.19.2' }
        })
    );

    const result = applyApplicationIntegration(
        'auth-advanced',
        {
            frontendDir: frontend,
            backendDir: backend
        },
        {
            apply: true,
            features: ADVANCED_FEATURES,
            installAdmin: false
        }
    );

    assert.equal(result.complete, true, JSON.stringify({
        status: result.status,
        blockers: result.blockers,
        instructions: result.instructions
    }));

    const appSource = fs.readFileSync(
        path.join(frontend, 'src', 'App.jsx'),
        'utf8'
    );

    const mainSource = fs.readFileSync(
        path.join(frontend, 'src', 'main.jsx'),
        'utf8'
    );

    assert.match(appSource, /Vite Home/);
    assert.match(mainSource, /AuthAdvancedProvider/);
    assert.match(mainSource, /AiBitAuthAdvancedPathRouter/);

    execNpmSync(
        ['install', '--no-fund', '--no-audit'],
        {
            cwd: frontend,
            stdio: 'pipe',
            windowsHide: true
        }
    );

    execNpmSync(
        ['exec', '--', 'vite', 'build'],
        {
            cwd: frontend,
            stdio: 'pipe',
            windowsHide: true
        }
    );

    assert.ok(
        fs.existsSync(path.join(frontend, 'dist'))
    );
});
