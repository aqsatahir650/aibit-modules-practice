const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const MANAGE = path.join(ROOT, 'packages', 'module-cli', 'bin', 'manage.js');
const REGISTRY = path.join(ROOT, 'packages', 'module-registry', 'registry');

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function createProject() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-cli-env-'));
    const frontend = path.join(root, 'frontend');
    const backend = path.join(root, 'backend');

    write(
        path.join(frontend, 'package.json'),
        JSON.stringify({
            name: 'frontend',
            dependencies: { react: '19.0.0', 'react-dom': '19.0.0', vite: '6.0.0' }
        })
    );
    write(
        path.join(frontend, 'src', 'main.jsx'),
        "import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\ncreateRoot(document.getElementById('root')).render(<App />);\n"
    );
    write(path.join(frontend, 'src', 'App.jsx'), 'export default function App() {\n  return <div>Home</div>;\n}\n');
    write(
        path.join(frontend, 'vite.config.js'),
        "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\nexport default defineConfig({ plugins: [react()] });\n"
    );
    write(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            dependencies: { express: '5.0.0', mysql2: '3.14.0' }
        })
    );
    write(
        path.join(backend, 'src', 'index.js'),
        'const express = require("express");\nconst app = express();\napp.listen(4000);\n'
    );
    write(path.join(frontend, 'node_modules', 'vite', 'package.json'), JSON.stringify({ name: 'vite', version: '6.0.0' }));
    write(path.join(frontend, 'node_modules', 'react', 'package.json'), JSON.stringify({ name: 'react', version: '19.0.0' }));
    write(path.join(frontend, 'node_modules', 'react-dom', 'package.json'), JSON.stringify({ name: 'react-dom', version: '19.0.0' }));
    write(path.join(backend, 'node_modules', 'express', 'package.json'), JSON.stringify({ name: 'express', version: '5.0.0' }));
    write(path.join(backend, 'node_modules', 'mysql2', 'package.json'), JSON.stringify({ name: 'mysql2', version: '3.14.0' }));

    return {
        root,
        cleanup() {
            fs.rmSync(root, { recursive: true, force: true });
        }
    };
}

function countMatches(text, pattern) {
    return (text.match(pattern) || []).length;
}

test('CLI prints each environment summary once', () => {
    const project = createProject();

    try {
        const result = spawnSync(
            process.execPath,
            [
                MANAGE,
                'setup',
                'auth-advanced',
                '--registry-dir',
                REGISTRY,
                '--accept-feature-defaults',
                '--verbose'
            ],
            {
                cwd: project.root,
                encoding: 'utf8',
                windowsHide: true
            }
        );

        const output = `${result.stdout || ''}\n${result.stderr || ''}`;
        assert.equal(
            countMatches(output, /Environment \(auth-advanced\)/g),
            1,
            output
        );
        assert.equal(
            countMatches(output, /Missing required database configuration \(auth-advanced\)/g),
            1,
            output
        );
        assert.equal(
            countMatches(output, /'DB_HOST'/g) <= 2,
            true,
            'verbose environment details may list DB_HOST once in the details table'
        );
        assert.doesNotMatch(
            output,
            /Missing required database configuration[\s\S]*Missing required database configuration/
        );
    } finally {
        project.cleanup();
    }
});
