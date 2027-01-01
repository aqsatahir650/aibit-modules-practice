/**
 * Regression: Vite auth-advanced provider wrap + export reconciliation.
 * Reproduces the real React+Vite main.jsx from E:\\Documents\\react.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    applyApplicationIntegration,
    planApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

const {
    wrapCreateRootWithProvider
} = require('../../packages/module-cli/src/adapters/react-root');

const {
    classifyExportTarget
} = require('../../packages/module-cli/src/feature-state');

const {
    loadRegistry,
    loadModule
} = require('../../packages/module-cli/src/source-registry');

const {
    detectProjectPaths
} = require('../../packages/module-cli/src/project-config');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);

const REAL_PARTIAL_MAIN =
    "import { StrictMode } from 'react'\n" +
    "import { createRoot } from 'react-dom/client'\n" +
    "import './index.css'\n" +
    "import App from './App.jsx'\n" +
    "import { AuthAdvancedProvider } from './aibit/AuthAdvancedProvider.jsx';\n" +
    "import { AiBitAuthAdvancedPathRouter } from './aibit/AiBitAuthAdvancedPathRouter.jsx';\n" +
    '\n' +
    "createRoot(document.getElementById('root')).render(\n" +
    '  <StrictMode>\n' +
    '      <AiBitAuthAdvancedPathRouter>\n' +
    '        <App />\n' +
    '      </AiBitAuthAdvancedPathRouter>\n' +
    '    </StrictMode>,\n' +
    ')\n';

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function createViteProject(mainSource = null) {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-vite-provider-')
    );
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
        })
    );

    write(
        path.join(client, 'src', 'main.jsx'),
        mainSource ||
        "import { StrictMode } from 'react';\n" +
        "import { createRoot } from 'react-dom/client';\n" +
        "import App from './App.jsx';\n" +
        "createRoot(document.getElementById('root')).render(\n" +
        '  <StrictMode>\n' +
        '    <App />\n' +
        '  </StrictMode>,\n' +
        ')\n'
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
        "import react from '@vitejs/plugin-react';\n" +
        'export default defineConfig({ plugins: [react()] });\n'
    );

    write(
        path.join(server, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            dependencies: {
                express: '5.0.0',
                mysql2: '3.14.0'
            }
        })
    );

    write(
        path.join(server, 'src', 'index.js'),
        "const express = require('express');\n" +
        'const app = express();\n' +
        'app.listen(4000);\n'
    );

    for (const [dir, name, version] of [
        [client, 'react', '19.0.0'],
        [client, 'react-dom', '19.0.0'],
        [client, 'vite', '6.0.0'],
        [server, 'express', '5.0.0'],
        [server, 'mysql2', '3.14.0']
    ]) {
        write(
            path.join(dir, 'node_modules', name, 'package.json'),
            JSON.stringify({ name, version })
        );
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

function assertProviderNesting(source) {
    assert.match(source, /<AuthAdvancedProvider[\s>]/);
    assert.match(source, /<AiBitAuthAdvancedPathRouter[\s>]/);
    assert.match(
        source,
        /<AuthAdvancedProvider[\s>][\s\S]*<AiBitAuthAdvancedPathRouter[\s>][\s\S]*<\/AiBitAuthAdvancedPathRouter>[\s\S]*<\/AuthAdvancedProvider>/
    );
    assert.equal(
        (source.match(/<AuthAdvancedProvider[\s>]/g) || []).length,
        1
    );
}

test('wrapCreateRootWithProvider repairs imported-but-unused AuthAdvancedProvider', () => {

    const result = wrapCreateRootWithProvider(REAL_PARTIAL_MAIN, {
        providerName: 'AuthAdvancedProvider',
        providerImportPath: './aibit/AuthAdvancedProvider.jsx'
    });

    assert.equal(result.complete, true);
    assert.equal(result.changed, true);
    assertProviderNesting(result.source);
    assert.equal(
        (result.source.match(
            /import \{ AuthAdvancedProvider \}/g
        ) || []).length,
        1
    );
});

test('fresh Vite auth-advanced integration nests provider around path router', () => {

    const project = createViteProject();

    try {

        const planned = planApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(project.root)
        );
        assert.equal(planned.supported, true);

        const applied = applyApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(project.root),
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
        assert.equal(applied.adapter, 'vite-react');

        const main = fs.readFileSync(
            path.join(project.frontendDir, 'src', 'main.jsx'),
            'utf8'
        );
        assertProviderNesting(main);

        const again = applyApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(project.root),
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

        assert.equal(again.complete, true);
        const mainAfter = fs.readFileSync(
            path.join(project.frontendDir, 'src', 'main.jsx'),
            'utf8'
        );
        assertProviderNesting(mainAfter);
        assert.equal(
            (mainAfter.match(/<AuthAdvancedProvider[\s>]/g) || []).length,
            1
        );

    } finally {
        project.cleanup();
    }
});

test('integrate --apply repairs partial provider state from real client', () => {

    const project = createViteProject(REAL_PARTIAL_MAIN);

    try {

        write(
            path.join(
                project.frontendDir,
                'src',
                'aibit',
                'AuthAdvancedProvider.jsx'
            ),
            "export function AuthAdvancedProvider({ children }) {\n" +
            '  return children;\n' +
            '}\n'
        );

        write(
            path.join(
                project.frontendDir,
                'src',
                'aibit',
                'AiBitAuthAdvancedPathRouter.jsx'
            ),
            'export function AiBitAuthAdvancedPathRouter({ children }) {\n' +
            '  return children;\n' +
            '}\n'
        );

        const applied = applyApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(project.root),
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

        const main = fs.readFileSync(
            path.join(project.frontendDir, 'src', 'main.jsx'),
            'utf8'
        );
        assertProviderNesting(main);
        assert.match(main, /<App \/>/);

    } finally {
        project.cleanup();
    }
});

test('admin feature exports are reconciled against the admin barrel', () => {

    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const features = advanced.manifest.features;

    assert.equal(
        classifyExportTarget(
            'useRoles',
            features['role-management']
        ),
        'frontend'
    );
    assert.equal(
        classifyExportTarget(
            'AdminRoleManagement',
            features['role-management']
        ),
        'admin'
    );
    assert.equal(
        classifyExportTarget(
            'PermissionGuard',
            features['permission-management']
        ),
        'frontend'
    );
    assert.equal(
        classifyExportTarget(
            'AdminInvitationManagement',
            features['invitation-registration']
        ),
        'admin'
    );
    assert.equal(
        classifyExportTarget(
            'RegisterForm',
            features['invitation-registration']
        ),
        'frontend'
    );
});
