const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');

test('auth frontend module builds with Vite', async t => {

    const temp = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-frontend-build-')
    );

    t.after(() => {
        fs.rmSync(temp, {
            recursive: true,
            force: true
        });
    });

    const source = path.join(
        ROOT,
        'registry',
        'auth',
        'frontend'
    );

    fs.cpSync(source, path.join(temp, 'src'), {
        recursive: true
    });

    fs.writeFileSync(
        path.join(temp, 'package.json'),
        JSON.stringify({
            name: 'aibit-auth-frontend-build',
            private: true,
            type: 'module',
            dependencies: {
                react: '^19.0.0',
                'react-dom': '^19.0.0',
                axios: '^1.7.0',
                '@aqsatahir650/practice-core-react':
                    `file:${path.join(
                        ROOT,
                        'packages',
                        'core-react'
                    ).replace(/\\/g, '/')}`
            },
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
        `import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport { Login } from './src/index.js';\ncreateRoot(document.getElementById('root')).render(<Login apiUrl="/auth" />);\n`
    );

    fs.writeFileSync(
        path.join(temp, 'vite.config.js'),
        `import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\nexport default defineConfig({ plugins: [react()], build: { outDir: 'dist' } });\n`
    );

    execFileSync(
        'npm',
        ['install', '--no-fund', '--no-audit'],
        {
            cwd: temp,
            stdio: 'pipe',
            windowsHide: true,
            shell: process.platform === 'win32'
        }
    );

    execFileSync(
        'npx',
        ['vite', 'build'],
        {
            cwd: temp,
            stdio: 'pipe',
            windowsHide: true,
            shell: process.platform === 'win32'
        }
    );

    assert.ok(
        fs.existsSync(path.join(temp, 'dist'))
    );
});
