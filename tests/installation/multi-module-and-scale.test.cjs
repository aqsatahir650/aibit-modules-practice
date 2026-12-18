const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const {
    planMultiModuleInstallation,
    collectModuleDependencies,
    mergePackageRequirements
} = require('../../packages/module-cli/src/multi-module-planner');

const {
    resolveFeatures,
    selectableFeatures,
    normalizeFeatureDefinitions
} = require('../../packages/module-cli/src/feature-resolver');

const {
    filterModules,
    isInteractiveTerminal
} = require('../../packages/module-cli/src/interactive-workflow');

const {
    loadRegistry
} = require('../../packages/module-cli/src/source-registry');

function createSyntheticRegistry(moduleCount) {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-scale-registry-')
    );

    const modules = [];

    for (let i = 1; i <= moduleCount; i++) {

        const name = `mod${String(i).padStart(3, '0')}`;
        const dependsOn = [];

        if (i > 1 && i % 7 === 0) {
            dependsOn.push(
                `mod${String(i - 1).padStart(3, '0')}`
            );
        }

        if (i === 6) {
            dependsOn.push('mod001');
        }

        const moduleDir = path.join(root, name);
        fs.mkdirSync(moduleDir, { recursive: true });

        const features = {
            core: {
                label: 'Core',
                required: true,
                default: true
            }
        };

        if (i % 5 === 0) {
            features.extra = {
                label: 'Extra',
                required: false,
                default: false,
                moduleDependencies: dependsOn
            };
        }

        const manifest = {
            schemaVersion: 1,
            name,
            title: `Module ${i}`,
            version: '1.0.0',
            description: `Synthetic module ${i}`,
            distribution: 'hybrid',
            features,
            dependencies: {
                modules: dependsOn
            },
            environment: {
                backend: {}
            },
            compatibility: {
                node: '^22.0.0 || ^24.0.0 || ^26.0.0',
                react: '^18.2.0 || ^19.0.0',
                reactDom: '^18.2.0 || ^19.0.0',
                express: '^4.0.0 || ^5.0.0',
                frameworks: ['vite'],
                languages: ['javascript'],
                databases: ['mysql']
            },
            backend: {
                distribution: 'source',
                source: 'backend',
                destination: `modules/${name}`,
                dependencies: {
                    '@aqsatahir650/practice-core-node': '1.0.0'
                }
            },
            frontend: {
                distribution: 'source',
                source: 'frontend',
                destination: `src/modules/${name}`,
                dependencies: {
                    '@aqsatahir650/practice-core-react': '1.0.0'
                }
            },
            migrations: {
                source: 'migrations',
                automatic: false
            },
            integration: {
                adapters: []
            }
        };

        fs.writeFileSync(
            path.join(moduleDir, 'module.json'),
            JSON.stringify(manifest, null, 2) + '\n'
        );

        fs.mkdirSync(
            path.join(moduleDir, 'frontend'),
            { recursive: true }
        );

        fs.writeFileSync(
            path.join(moduleDir, 'frontend', 'index.js'),
            `export const name = '${name}';\n`
        );

        fs.mkdirSync(
            path.join(moduleDir, 'backend'),
            { recursive: true }
        );

        fs.writeFileSync(
            path.join(moduleDir, 'backend', 'index.js'),
            `export function mount() {}\n`
        );

        const files = [
            'module.json',
            'frontend/index.js',
            'backend/index.js'
        ];

        const inventoryFiles = files.map(filePath => {

            const absolute = path.join(
                moduleDir,
                ...filePath.split('/')
            );

            const buffer = fs.readFileSync(absolute);

            return {
                path: filePath,
                sha256: require('node:crypto')
                    .createHash('sha256')
                    .update(buffer)
                    .digest('hex'),
                size: buffer.length
            };
        });

        fs.writeFileSync(
            path.join(moduleDir, 'files.json'),
            JSON.stringify({
                module: name,
                version: '1.0.0',
                algorithm: 'sha256',
                files: inventoryFiles
            }, null, 2) + '\n'
        );

        // Rebuild inventory after writing files.json itself?
        // source-registry expects inventory to list all files except files.json.
        // Good - files.json is excluded from verification list.

        modules.push({
            name,
            title: `Module ${i}`,
            manifest: `${name}/module.json`,
            status: i % 11 === 0 ? 'preview' : 'ready',
            version: '1.0.0',
            inventory: `${name}/files.json`
        });
    }

    fs.writeFileSync(
        path.join(root, 'registry.json'),
        JSON.stringify({
            schemaVersion: 1,
            name: 'Synthetic Registry',
            version: '9.9.9',
            description: 'Scale test registry',
            modules
        }, null, 2) + '\n'
    );

    return root;
}

function createProjectFixture() {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-multi-project-')
    );

    const frontend = path.join(root, 'frontend');
    const backend = path.join(root, 'backend');

    fs.mkdirSync(path.join(frontend, 'src'), {
        recursive: true
    });

    fs.mkdirSync(backend, { recursive: true });

    fs.writeFileSync(
        path.join(frontend, 'package.json'),
        JSON.stringify({
            name: 'frontend',
            dependencies: {
                react: '19.0.0',
                'react-dom': '19.0.0',
                vite: '6.0.0',
                '@aqsatahir650/practice-core-react': '1.0.0'
            }
        })
    );

    fs.writeFileSync(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            dependencies: {
                express: '4.19.2',
                mysql2: '3.11.0',
                '@aqsatahir650/practice-core-node': '1.0.0'
            }
        })
    );

    fs.writeFileSync(
        path.join(frontend, 'src', 'App.jsx'),
        'export default function App(){ return <div>Home</div>; }\n'
    );

    fs.writeFileSync(
        path.join(frontend, 'src', 'main.jsx'),
        'import { createRoot } from "react-dom/client";\n' +
        'import App from "./App.jsx";\n' +
        'createRoot(document.getElementById("root")).render(<App />);\n'
    );

    fs.writeFileSync(
        path.join(frontend, 'vite.config.js'),
        'export default { plugins: [] }\n'
    );

    fs.writeFileSync(
        path.join(backend, 'index.js'),
        'import express from "express";\n' +
        'const app = express();\n' +
        'const db = {};\n' +
        'app.listen(5000);\n'
    );

    return {
        root,
        frontendDir: frontend,
        backendDir: backend
    };
}

test('resolves required and optional features with conflicts', () => {

    const definitions = {
        login: {
            label: 'Login',
            required: true,
            default: true
        },
        signup: {
            label: 'Signup',
            required: false,
            default: true
        },
        inviteOnly: {
            label: 'Invite only',
            required: false,
            default: false,
            conflicts: ['signup']
        }
    };

    const enabled = resolveFeatures(definitions, {
        signup: true
    });

    assert.equal(enabled.features.login, true);
    assert.equal(enabled.features.signup, true);

    assert.throws(() => resolveFeatures(definitions, {
        signup: true,
        inviteOnly: true
    }));

    const optional = selectableFeatures(definitions);
    assert.equal(optional.length, 2);
});

test('detects circular module dependencies', () => {

    const registryDir = createSyntheticRegistry(3);

    // Force a cycle in manifests.
    const mod1 = JSON.parse(
        fs.readFileSync(
            path.join(registryDir, 'mod001', 'module.json'),
            'utf8'
        )
    );

    const mod2 = JSON.parse(
        fs.readFileSync(
            path.join(registryDir, 'mod002', 'module.json'),
            'utf8'
        )
    );

    mod1.dependencies.modules = ['mod002'];
    mod2.dependencies.modules = ['mod001'];

    fs.writeFileSync(
        path.join(registryDir, 'mod001', 'module.json'),
        JSON.stringify(mod1, null, 2) + '\n'
    );

    fs.writeFileSync(
        path.join(registryDir, 'mod002', 'module.json'),
        JSON.stringify(mod2, null, 2) + '\n'
    );

    // Refresh inventories checksums for module.json
    for (const name of ['mod001', 'mod002']) {

        const moduleDir = path.join(registryDir, name);
        const inventory = JSON.parse(
            fs.readFileSync(
                path.join(moduleDir, 'files.json'),
                'utf8'
            )
        );

        inventory.files = inventory.files.map(file => {

            const absolute = path.join(
                moduleDir,
                ...file.path.split('/')
            );

            const buffer = fs.readFileSync(absolute);

            return {
                ...file,
                sha256: require('node:crypto')
                    .createHash('sha256')
                    .update(buffer)
                    .digest('hex'),
                size: buffer.length
            };
        });

        fs.writeFileSync(
            path.join(moduleDir, 'files.json'),
            JSON.stringify(inventory, null, 2) + '\n'
        );
    }

    const registry = loadRegistry(registryDir);

    assert.throws(() => collectModuleDependencies(
        registry,
        ['mod001']
    ));

    fs.rmSync(registryDir, {
        recursive: true,
        force: true
    });
});

test('plans six modules from a 60+ registry with dependency dedupe', () => {

    const started = Date.now();
    const registryDir = createSyntheticRegistry(64);
    const registry = loadRegistry(registryDir);
    const project = createProjectFixture();

    assert.ok(registry.modules.length >= 60);

    const selected = [
        'mod001',
        'mod002',
        'mod003',
        'mod004',
        'mod005',
        'mod006'
    ];

    const plan = planMultiModuleInstallation(
        registry,
        selected,
        project,
        { allowPreview: false }
    );

    const elapsed = Date.now() - started;

    assert.ok(plan.order.includes('mod001'));
    assert.ok(plan.order.indexOf('mod001') <
        plan.order.indexOf('mod006'));

    assert.deepEqual(
        plan.frontendPackages.filter(item =>
            item.startsWith(
                '@aqsatahir650/practice-core-react'
            )
        ).length <= 1,
        true
    );

    assert.ok(elapsed < 15000, `planning took ${elapsed}ms`);

    const listed = filterModules(registry.modules, {
        query: 'mod00',
        includePreview: false
    });

    assert.ok(listed.length >= 5);
    assert.ok(
        listed.every(item => item.status === 'ready')
    );

    fs.rmSync(registryDir, {
        recursive: true,
        force: true
    });

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('detects conflicting dependency ranges across modules', () => {

    const left = mergePackageRequirements(
        { axios: '^1.6.0' },
        { axios: '^1.7.0' }
    );

    assert.equal(left.ok, true);

    const conflict = mergePackageRequirements(
        { axios: '^1.0.0' },
        { axios: '^2.0.0' }
    );

    assert.equal(conflict.ok, false);
    assert.equal(conflict.conflict.name, 'axios');
});

test('non-interactive CLI without args prints help and exits nonzero', () => {

    const manage = path.join(
        __dirname,
        '..',
        '..',
        'packages',
        'module-cli',
        'bin',
        'manage.js'
    );

    let output = '';
    let code = 0;

    try {

        output = execFileSync(
            process.execPath,
            [manage],
            {
                encoding: 'utf8',
                env: {
                    ...process.env,
                    CI: '1'
                },
                stdio: [
                    'ignore',
                    'pipe',
                    'pipe'
                ]
            }
        );

        code = 0;

    } catch (error) {
        code = error.status;
        output =
            String(error.stdout || '') +
            String(error.stderr || '');
    }

    assert.notEqual(code, 0);
    assert.match(output, /AiBit Module Manager/i);
});

test('isInteractiveTerminal reflects TTY state', () => {
    assert.equal(
        typeof isInteractiveTerminal(),
        'boolean'
    );
});
