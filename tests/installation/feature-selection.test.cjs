const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
    parseFeaturesOption,
    mergeFeatureSelections,
    resolveFeatures,
    selectableFeatures,
    defaultFeatureSelections
} = require('../../packages/module-cli/src/feature-resolver');

const {
    applyApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

const {
    syncProjectLock
} = require('../../packages/module-cli/src/project-lock');

const {
    detectProjectPaths
} = require('../../packages/module-cli/src/project-config');

const ROOT = path.resolve(__dirname, '..', '..');
const MANAGE = path.join(
    ROOT,
    'packages',
    'module-cli',
    'bin',
    'manage.js'
);
const REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);

const AUTH_FEATURES = {
    login: {
        label: 'Login',
        required: true,
        default: true,
        configurable: false
    },
    signup: {
        label: 'Registration',
        required: false,
        default: true,
        configurable: true
    }
};

function writeJson(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
        file,
        JSON.stringify(data, null, 2) + '\n'
    );
}

function stripAnsi(value) {
    return String(value || '').replace(
        // eslint-disable-next-line no-control-regex
        /\u001b\[[0-9;]*m/g,
        ''
    );
}

function cliTestEnv(extra = {}) {
    return {
        ...process.env,
        CI: '1',
        NO_COLOR: '1',
        FORCE_COLOR: '0',
        ...extra
    };
}

function createViteProject() {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-feature-vite-')
    );

    const frontendDir = path.join(root, 'frontend');
    const backendDir = path.join(root, 'backend');

    writeJson(path.join(frontendDir, 'package.json'), {
        name: 'frontend',
        private: true,
        dependencies: {
            react: '19.0.0',
            'react-dom': '19.0.0'
        },
        devDependencies: {
            vite: '6.0.0'
        }
    });

    writeJson(path.join(backendDir, 'package.json'), {
        name: 'backend',
        private: true,
        dependencies: {
            express: '5.1.0'
        }
    });

    fs.mkdirSync(path.join(frontendDir, 'src'), {
        recursive: true
    });

    fs.writeFileSync(
        path.join(frontendDir, 'src', 'main.jsx'),
        [
            'import React from "react";',
            'import { createRoot } from "react-dom/client";',
            'import App from "./App.jsx";',
            'createRoot(document.getElementById("root")).render(<App />);',
            ''
        ].join('\n')
    );

    fs.writeFileSync(
        path.join(frontendDir, 'src', 'App.jsx'),
        [
            'export default function App() {',
            '  return <div>Home</div>;',
            '}',
            ''
        ].join('\n')
    );

    fs.writeFileSync(
        path.join(frontendDir, 'vite.config.js'),
        'export default {};\n'
    );

    fs.writeFileSync(
        path.join(backendDir, 'server.js'),
        [
            'const express = require("express");',
            'const app = express();',
            'app.listen(4000);',
            ''
        ].join('\n')
    );

    return { root, frontendDir, backendDir };
}

test('parseFeaturesOption supports bare and module-prefixed specs', () => {

    assert.deepEqual(
        parseFeaturesOption('signup=false', ['auth']),
        { auth: { signup: false } }
    );

    assert.deepEqual(
        parseFeaturesOption(
            'auth:signup=false,inventory:foo=true',
            ['auth', 'inventory']
        ),
        {
            auth: { signup: false },
            inventory: { foo: true }
        }
    );

    assert.throws(
        () => parseFeaturesOption(
            'signup=false',
            ['auth', 'inventory']
        ),
        /module prefix/
    );
});

test('required features cannot be deselected', () => {

    const resolved = resolveFeatures(
        AUTH_FEATURES,
        { login: false, signup: false }
    );

    assert.equal(resolved.features.login, true);
    assert.equal(resolved.features.signup, false);
});

test('selectableFeatures exposes only optional configurable features', () => {

    const optional = selectableFeatures(AUTH_FEATURES);

    assert.deepEqual(
        optional.map(item => item.id),
        ['signup']
    );
});

test('multiple modules keep independent feature selections', () => {

    const merged = mergeFeatureSelections(
        parseFeaturesOption(
            'auth:signup=false,demo:beta=true',
            ['auth', 'demo']
        )
    );

    assert.equal(merged.auth.signup, false);
    assert.equal(merged.demo.beta, true);
});

test('non-interactive manage setup accepts explicit features without hanging', () => {

    if (!fs.existsSync(path.join(REGISTRY, 'registry.json'))) {
        return;
    }

    const project = createViteProject();

    try {

        const result = spawnSync(
            process.execPath,
            [
                MANAGE,
                'setup',
                'auth-advanced',
                '--features',
                'signup=false',
                '--registry-dir',
                REGISTRY
            ],
            {
                cwd: project.root,
                encoding: 'utf8',
                env: cliTestEnv(),
                timeout: 120000
            }
        );

        const output = stripAnsi(
            `${result.stdout}\n${result.stderr}`
        );

        // Fixture has no installed node_modules, so compatibility
        // blockers for react/react-dom/express are expected and
        // setup must stop before applying changes.
        assert.notEqual(result.status, 0);
        assert.match(output, /not-installed/);
        assert.match(output, /Installation blockers|cannot proceed safely/i);

        assert.match(
            output,
            /auth-advanced@1\.2\.4/
        );
        assert.match(
            output,
            /signup=false|signup.*disabled|features enabled/i
        );
        assert.doesNotMatch(
            output,
            /Optional features for/
        );

    } finally {
        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
});

test('accept-feature-defaults uses registry defaults without prompting', () => {

    if (!fs.existsSync(path.join(REGISTRY, 'registry.json'))) {
        return;
    }

    const project = createViteProject();

    try {

        const result = spawnSync(
            process.execPath,
            [
                MANAGE,
                'setup',
                'auth-advanced',
                '--accept-feature-defaults',
                '--registry-dir',
                REGISTRY
            ],
            {
                cwd: project.root,
                encoding: 'utf8',
                env: cliTestEnv(),
                timeout: 120000
            }
        );

        const output = stripAnsi(
            `${result.stdout}\n${result.stderr}`
        );

        // Same fixture scope: plan prints defaults, then stops on
        // missing installed framework packages.
        assert.notEqual(result.status, 0);
        assert.match(output, /not-installed/);

        assert.match(
            output,
            /auth-advanced@1\.2\.4/
        );
        assert.doesNotMatch(
            output,
            /Optional features for/
        );

    } finally {
        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
});

test('disabling signup plans without registration routes on Vite', () => {

    const project = createViteProject();

    try {

        const result = applyApplicationIntegration(
            'auth-advanced',
            {
                root: project.root,
                frontendDir: project.frontendDir,
                backendDir: project.backendDir
            },
            {
                apply: false,
                features: {
                    login: true,
                    signup: false,
                    'email-login': true
                }
            }
        );

        assert.equal(result.status, 'planned');
        assert.equal(result.applied, false);

        const changeText = JSON.stringify(result.changes);

        assert.doesNotMatch(
            changeText,
            /register/i
        );

    } finally {
        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
});

test('dry-run integration is labeled planned rather than integrated', () => {

    const project = createViteProject();

    try {

        const result = applyApplicationIntegration(
            'auth-advanced',
            {
                root: project.root,
                frontendDir: project.frontendDir,
                backendDir: project.backendDir
            },
            {
                apply: false,
                features: {
                    login: true,
                    signup: true,
                    'email-login': true
                }
            }
        );

        assert.equal(result.applied, false);
        assert.equal(result.complete, true);
        assert.ok(result.changes.length > 0);
        assert.equal(result.status, 'planned');

    } finally {
        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
});

test('project lock persists selected features', () => {

    const project = createViteProject();
    const integrationDir = path.join(
        project.frontendDir,
        'aibit-integration',
        'auth'
    );

    fs.mkdirSync(integrationDir, { recursive: true });

    writeJson(
        path.join(integrationDir, 'installation.json'),
        {
            schemaVersion: 2,
            module: 'auth',
            version: '2.3.4',
            registryVersion: '2.3.4',
            backend: {
                distribution: 'source',
                destination: 'modules/auth'
            },
            features: {
                login: true,
                signup: false
            },
            files: []
        }
    );

    try {

        const lock = syncProjectLock({
            root: project.root,
            frontendDir: project.frontendDir,
            backendDir: project.backendDir
        });

        assert.deepEqual(
            lock.modules.auth.features,
            {
                login: true,
                signup: false
            }
        );

        const lockFile = JSON.parse(
            fs.readFileSync(
                path.join(project.root, 'aibit-lock.json'),
                'utf8'
            )
        );

        assert.equal(
            lockFile.modules.auth.features.signup,
            false
        );

    } finally {
        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
});

test('defaultFeatureSelections follows registry metadata defaults', () => {

    const defaults = defaultFeatureSelections(AUTH_FEATURES);

    assert.equal(defaults.login, true);
    assert.equal(defaults.signup, true);
});

function createNextProject(router = 'app') {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-feature-next-')
    );

    const client = path.join(root, 'client');
    const server = path.join(root, 'server');
    const ext = 'jsx';

    writeJson(path.join(client, 'package.json'), {
        name: 'client',
        private: true,
        dependencies: {
            next: '15.0.0',
            react: '19.0.0',
            'react-dom': '19.0.0'
        }
    });

    if (router === 'app') {

        const appDir = path.join(client, 'src', 'app');

        fs.mkdirSync(appDir, { recursive: true });

        fs.writeFileSync(
            path.join(appDir, `layout.${ext}`),
            'export default function RootLayout({ children }) {\n' +
            '  return <html><body>{children}</body></html>;\n}\n'
        );

        fs.writeFileSync(
            path.join(appDir, `page.${ext}`),
            'export default function Home(){return <main>Home</main>;}\n'
        );

    } else {

        const pagesDir = path.join(client, 'pages');
        fs.mkdirSync(pagesDir, { recursive: true });

        fs.writeFileSync(
            path.join(pagesDir, `index.${ext}`),
            'export default function Home(){return <main>Home</main>;}\n'
        );
    }

    writeJson(path.join(server, 'package.json'), {
        name: 'server',
        private: true,
        dependencies: {
            express: '5.1.0',
            mysql2: '3.11.0'
        }
    });

    fs.mkdirSync(path.join(server, 'src'), {
        recursive: true
    });

    fs.writeFileSync(
        path.join(server, 'src', 'index.js'),
        [
            'const express = require("express");',
            'const app = express();',
            'app.use(express.json());',
            'const PORT = process.env.PORT || 4000;',
            'app.listen(PORT);',
            ''
        ].join('\n')
    );

    writeJson(path.join(root, 'aibit.json'), {
        schemaVersion: 1,
        frontend: { directory: 'client' },
        backend: { directory: 'server', port: 4000 }
    });

    return {
        root,
        frontendDir: client,
        backendDir: server
    };
}

function assertNoRegisterIntegrationChanges(result) {

    const files = (result.changes || [])
        .map(item =>
            typeof item === 'string'
                ? item
                : item.file || item.next || ''
        )
        .join('\n');

    assert.doesNotMatch(files, /register/i);
}

test('Next.js App Router dry-run omits register pages when signup disabled', () => {

    const project = createNextProject('app');
    const detected = detectProjectPaths(project.root);

    try {

        const result = applyApplicationIntegration(
            'auth-advanced',
            detected,
            {
                apply: false,
                features: {
                    login: true,
                    signup: false,
                    'email-login': true
                }
            }
        );

        assert.equal(result.status, 'planned');
        assert.equal(result.complete, true);
        assertNoRegisterIntegrationChanges(result);

    } finally {
        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
});

test('Next.js Pages Router dry-run is blocked for auth-advanced', () => {

    const project = createNextProject('pages');
    const detected = detectProjectPaths(project.root);

    try {

        const result = applyApplicationIntegration(
            'auth-advanced',
            detected,
            {
                apply: false,
                features: {
                    login: true,
                    signup: false,
                    'email-login': true
                }
            }
        );

        assert.equal(result.supported, false);
        assert.equal(result.applied, false);
        assert.match(
            (result.blockers || []).join('\n'),
            /App Router only/
        );

    } finally {
        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    }
});
