/**
 * Vite production build after a fresh auth-advanced install.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const {
    loadRegistry,
    loadModule
} = require('../../packages/module-cli/src/source-registry');

const {
    detectProjectPaths
} = require('../../packages/module-cli/src/project-config');

const {
    applySingleModuleSetup
} = require('../../packages/module-cli/src/setup-runner');

const {
    resolveFeatures
} = require('../../packages/module-cli/src/feature-resolver');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function resolveNpm() {
    const candidates = [
        process.env.npm_execpath,
        path.join(
            path.dirname(process.execPath),
            'node_modules/npm/bin/npm-cli.js'
        )
    ].filter(Boolean);

    return candidates.find(
        file => fs.existsSync(file) && /npm-cli\.js$/i.test(file)
    );
}

function execNpmSync(args, options) {
    const npmCli = resolveNpm();
    assert.ok(npmCli, 'npm-cli.js required');

    return execFileSync(
        process.execPath,
        [npmCli, ...args],
        {
            encoding: 'utf8',
            windowsHide: true,
            ...options
        }
    );
}

function createViteProject() {
    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-adv-vite-build-')
    );
    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

    write(
        path.join(client, 'package.json'),
        JSON.stringify({
            name: 'client',
            private: true,
            type: 'module',
            dependencies: {
                react: '^19.0.0',
                'react-dom': '^19.0.0'
            },
            devDependencies: {
                vite: '^6.0.0',
                '@vitejs/plugin-react': '^4.3.0'
            }
        }, null, 2)
    );

    write(
        path.join(client, 'index.html'),
        '<!doctype html><html><body><div id="root"></div>' +
        '<script type="module" src="/src/main.jsx"></script>' +
        '</body></html>'
    );

    write(
        path.join(client, 'src', 'main.jsx'),
        "import { StrictMode } from 'react';\n" +
        "import { createRoot } from 'react-dom/client';\n" +
        "import App from './App.jsx';\n\n" +
        "createRoot(document.getElementById('root')).render(\n" +
        '  <StrictMode>\n' +
        '    <App />\n' +
        '  </StrictMode>\n' +
        ');\n'
    );

    write(
        path.join(client, 'src', 'App.jsx'),
        'export default function App() {\n' +
        '  return <div>Vite Home</div>;\n' +
        '}\n'
    );

    write(
        path.join(client, 'vite.config.js'),
        "import { defineConfig } from 'vite';\n" +
        "import react from '@vitejs/plugin-react';\n" +
        'export default defineConfig({ plugins: [react()] });\n'
    );

    write(
        path.join(server, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            type: 'module',
            dependencies: {
                express: '^5.0.0',
                mysql2: '^3.14.0'
            }
        }, null, 2)
    );

    write(
        path.join(server, 'src', 'index.js'),
        "import express from 'express';\n" +
        'const app = express();\n' +
        'const PORT = process.env.PORT || 4000;\n' +
        'app.use((_req, res) => {\n' +
        '  res.status(404).json({ error: "Not found" });\n' +
        '});\n' +
        'app.listen(PORT);\n'
    );

    // Stub only backend package detection; frontend installs real deps for build.
    for (const [name, version] of [
        ['express', '5.0.0'],
        ['mysql2', '3.14.0']
    ]) {
        write(
            path.join(server, 'node_modules', name, 'package.json'),
            JSON.stringify({ name, version })
        );
    }

    write(
        path.join(client, 'node_modules', 'react', 'package.json'),
        JSON.stringify({ name: 'react', version: '19.0.0' })
    );
    write(
        path.join(client, 'node_modules', 'react-dom', 'package.json'),
        JSON.stringify({ name: 'react-dom', version: '19.0.0' })
    );
    write(
        path.join(client, 'node_modules', 'vite', 'package.json'),
        JSON.stringify({ name: 'vite', version: '6.0.0' })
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

test('Vite auth-advanced install produces a production build', async () => {

    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const project = createViteProject();

    try {

        const features = resolveFeatures(
            advanced.manifest.features,
            {
                login: true,
                'email-login': true,
                signup: true
            }
        ).features;

        const result = await applySingleModuleSetup(
            advanced,
            detectProjectPaths(project.root),
            {
                features,
                skipDependencies: true,
                installAdmin: false
            }
        );

        assert.equal(
            result.status,
            'installed',
            JSON.stringify(result.blockers || result, null, 2)
        );

        const pkgPath = path.join(
            project.frontendDir,
            'package.json'
        );
        const pkg = JSON.parse(
            fs.readFileSync(pkgPath, 'utf8')
        );
        pkg.dependencies = {
            ...pkg.dependencies,
            'react-hook-form': '^7.56.1',
            zod: '^3.24.2',
            '@hookform/resolvers': '^5.0.1',
            '@simplewebauthn/browser': '^13.1.0'
        };
        fs.writeFileSync(
            pkgPath,
            JSON.stringify(pkg, null, 2)
        );

        assert.match(
            fs.readFileSync(
                path.join(
                    project.frontendDir,
                    'src',
                    'main.jsx'
                ),
                'utf8'
            ),
            /AuthAdvancedProvider/
        );

        assert.match(
            fs.readFileSync(
                path.join(project.frontendDir, 'vite.config.js'),
                'utf8'
            ),
            /\/api\/v1\/auth/
        );

        // Replace detection stubs with a real install for the production build.
        fs.rmSync(
            path.join(project.frontendDir, 'node_modules'),
            { recursive: true, force: true }
        );

        execNpmSync(
            ['install', '--no-fund', '--no-audit'],
            {
                cwd: project.frontendDir,
                stdio: 'pipe'
            }
        );

        const viteBin = path.join(
            project.frontendDir,
            'node_modules',
            'vite',
            'bin',
            'vite.js'
        );

        assert.ok(fs.existsSync(viteBin), 'vite binary missing after install');

        execFileSync(
            process.execPath,
            [viteBin, 'build'],
            {
                cwd: project.frontendDir,
                encoding: 'utf8',
                stdio: 'pipe',
                windowsHide: true
            }
        );

        assert.ok(
            fs.existsSync(path.join(project.frontendDir, 'dist'))
        );

    } finally {
        project.cleanup();
    }
});
