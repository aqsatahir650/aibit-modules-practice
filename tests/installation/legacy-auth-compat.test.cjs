const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
    loadRegistry,
    loadModule,
    listModules
} = require('../../packages/module-cli/src/source-registry');

const {
    discontinuedModuleMessage
} = require('../../packages/module-cli/src/legacy-modules');

const {
    findInstalledModules,
    checkModuleCompatibilityConflicts
} = require('../../packages/module-cli/src/module-conflicts');

const {
    inspectSchemaCompatibility
} = require('../../packages/module-cli/src/migrate');

const {
    plantLegacyAuthInstallation
} = require('../helpers/legacy-auth-install.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);
const MANAGE = path.join(
    ROOT,
    'packages',
    'module-cli',
    'bin',
    'manage.js'
);

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function createProject() {
    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-legacy-auth-')
    );
    const frontend = path.join(root, 'frontend');
    const backend = path.join(root, 'backend');

    write(
        path.join(frontend, 'package.json'),
        JSON.stringify({
            name: 'frontend',
            dependencies: { react: '19.0.0', vite: '6.0.0' }
        })
    );
    write(
        path.join(frontend, 'src', 'main.jsx'),
        "import App from './App.jsx';\n"
    );
    write(
        path.join(frontend, 'src', 'App.jsx'),
        'export default function App(){ return null; }\n'
    );
    write(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            type: 'commonjs',
            dependencies: { express: '4.19.2' }
        })
    );
    write(
        path.join(backend, 'src', 'index.js'),
        'const express = require("express");\nconst app = express();\napp.listen(4000);\n'
    );

    return {
        root,
        frontendDir: frontend,
        backendDir: backend,
        frontend: { directory: frontend },
        backend: { directory: backend }
    };
}

test('current registry no longer distributes basic auth', () => {
    const registry = loadRegistry(REGISTRY);
    const names = listModules(registry).map(item => item.name);

    assert.equal(names.includes('auth'), false);
    assert.equal(names.includes('auth-advanced'), true);

    assert.throws(
        () => loadModule(registry, 'auth'),
        /no longer distributed/
    );
});

test('legacy CLI commands explain historical recovery', () => {
    const message = discontinuedModuleMessage('auth');
    assert.match(message, /practice-module-cli@2\.2\.8/);
    assert.match(message, /practice-module-registry@2\.2\.8/);
    assert.match(message, /will not convert/);

    const result = spawnSync(
        process.execPath,
        [MANAGE, 'setup', 'auth'],
        { encoding: 'utf8' }
    );

    assert.notEqual(result.status, 0);
    assert.match(
        `${result.stderr}\n${result.stdout}`,
        /no longer distributed/
    );
});

test('leftover basic auth installations remain detectable', () => {
    const project = createProject();

    try {
        plantLegacyAuthInstallation(project);

        const installed = findInstalledModules(project);
        assert.ok(installed.some(item => item.module === 'auth'));

        const advanced = loadModule(
            loadRegistry(REGISTRY),
            'auth-advanced'
        );
        const compatibility = checkModuleCompatibilityConflicts(
            advanced.manifest,
            project
        );

        assert.ok(
            compatibility.blockers.some(item =>
                item.type === 'incompatible-module'
            )
        );
    } finally {
        fs.rmSync(project.root, { recursive: true, force: true });
    }
});

test('basic auth schema collision is still reported', async () => {
    const basicUsers = [
        { Field: 'userId' },
        { Field: 'username' },
        { Field: 'password' }
    ];

    const result = await inspectSchemaCompatibility({
        query: async (sql) => {
            if (/SHOW COLUMNS FROM `users`/.test(sql)) {
                return basicUsers;
            }
            const error = new Error('no table');
            error.code = 'ER_NO_SUCH_TABLE';
            throw error;
        },
        moduleName: 'auth-advanced',
        tablePrefix: ''
    });

    assert.equal(result.compatible, false);
    assert.match(result.reason, /basic auth/);
});
