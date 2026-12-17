const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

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
    applyApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

const {
    ensureBackendMount
} = require('../../packages/module-cli/src/adapters/express-auth-advanced');

const {
    applyEnableFeature
} = require('../../packages/module-cli/src/feature-lifecycle');

const {
    resolveEffectiveTablePrefix,
    readRecordedTablePrefix,
    readRecordedTablePrefixFromProject
} = require('../../packages/module-cli/src/table-prefix');

const {
    parseEnv
} = require('../../packages/module-cli/src/environment');

const ROOT = path.resolve(__dirname, '..', '..');

const registry = loadRegistry(
    path.join(ROOT, 'packages', 'module-registry', 'registry')
);

const advanced = loadModule(registry, 'auth-advanced');
const FEATURE_IDS = Object.keys(advanced.manifest.features);

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function read(file) {
    return fs.readFileSync(file, 'utf8');
}

function onlyFeatures(enabled = []) {

    const selected = {};

    for (const id of FEATURE_IDS) {
        selected[id] = false;
    }

    selected.login = true;

    for (const id of enabled) {
        selected[id] = true;
    }

    return selected;
}

function createProject() {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-auth-advanced-prefix-')
    );

    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

    write(
        path.join(client, 'package.json'),
        JSON.stringify({
            name: 'client',
            private: true,
            dependencies: { next: '15.0.0', react: '19.0.0', 'react-dom': '19.0.0' }
        }, null, 2)
    );

    write(
        path.join(client, 'src', 'app', 'layout.jsx'),
        'export default function RootLayout({ children }) {\n' +
        '  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}\n'
    );

    write(
        path.join(client, 'src', 'app', 'page.jsx'),
        'export default function Home() {\n  return <main>Home</main>;\n}\n'
    );

    for (const [dir, name, version] of [
        [client, 'react', '19.0.0'],
        [client, 'react-dom', '19.0.0'],
        [client, 'next', '15.0.0'],
        [server, 'express', '5.0.0'],
        [server, 'mysql2', '3.14.0']
    ]) {
        write(
            path.join(dir, 'node_modules', name, 'package.json'),
            JSON.stringify({ name, version })
        );
    }

    write(
        path.join(server, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            type: 'commonjs',
            dependencies: { express: '^5.0.0', mysql2: '^3.14.0' }
        }, null, 2)
    );

    write(
        path.join(server, 'src', 'index.js'),
        'require("dotenv").config();\n' +
        'const express = require("express");\n' +
        'const app = express();\n' +
        'app.use((_req, res) => {\n  res.status(404).json({ error: "Not found" });\n});\n' +
        'app.listen(4000, () => {\n  console.log("listening");\n});\n'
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

async function install(project, features) {

    const result = await applySingleModuleSetup(
        advanced,
        detectProjectPaths(project.root),
        { features, skipDependencies: true }
    );

    assert.equal(
        result.status,
        'installed',
        JSON.stringify({ status: result.status, blockers: result.blockers }, null, 2)
    );

    return result;
}

function readRecord(project) {
    return JSON.parse(
        read(
            path.join(
                project.frontendDir,
                'aibit-integration',
                'auth-advanced',
                'installation.json'
            )
        )
    );
}

function serverEntry(project) {
    return read(path.join(project.backendDir, 'src', 'index.js'));
}

async function withEnv(name, value, fn) {

    const previous = process.env[name];

    if (value === undefined) {
        delete process.env[name];
    } else {
        process.env[name] = value;
    }

    try {
        return await fn();
    } finally {
        if (previous === undefined) {
            delete process.env[name];
        } else {
            process.env[name] = previous;
        }
    }
}

function mountedFeatureKeys(entry) {

    // The only quoted `'id': true|false` pairs in the entry are the feature flags.
    const keys = {};

    for (const match of entry.matchAll(/'([a-z0-9-]+)': (true|false)/g)) {
        keys[match[1]] = match[2] === 'true';
    }

    return keys;
}

test('setup stores the default table prefix in installation.json and .env, and the mount uses it', async () => {

    const project = createProject();

    try {

        await withEnv('AUTH_TABLE_PREFIX', undefined, async () => {

            await install(project, onlyFeatures(['email-login']));

            const record = readRecord(project);

            assert.equal(record.migrations.tablePrefix, 'auth_');
            assert.equal(readRecordedTablePrefix(record), 'auth_');
            assert.equal(
                readRecordedTablePrefixFromProject(detectProjectPaths(project.root), 'auth-advanced'),
                'auth_'
            );

            const env = parseEnv(read(path.join(project.backendDir, '.env')));

            assert.equal(env.AUTH_TABLE_PREFIX, 'auth_');

            assert.match(serverEntry(project), /tablePrefix: 'auth_',/);
            assert.doesNotMatch(serverEntry(project), /process\.env\.AUTH_TABLE_PREFIX/);
        });

    } finally {
        project.cleanup();
    }
});

test('a custom AUTH_TABLE_PREFIX at setup is persisted, and the installed record wins afterwards', async () => {

    const project = createProject();

    try {

        const features = onlyFeatures(['email-login']);

        await withEnv('AUTH_TABLE_PREFIX', 'shop_', async () => {
            await install(project, features);
        });

        assert.equal(readRecord(project).migrations.tablePrefix, 'shop_');
        assert.equal(
            parseEnv(read(path.join(project.backendDir, '.env'))).AUTH_TABLE_PREFIX,
            'shop_'
        );
        assert.match(serverEntry(project), /tablePrefix: 'shop_',/);

        // Regenerating the mount later ignores a drifted environment: the record is preferred.
        const before = serverEntry(project);

        await withEnv('AUTH_TABLE_PREFIX', 'drift_', async () => {

            const again = applyApplicationIntegration(
                'auth-advanced',
                detectProjectPaths(project.root),
                { apply: true, features }
            );

            assert.equal(again.status, 'already-integrated');
        });

        assert.equal(serverEntry(project), before);

        // The migrate resolution helper does the same: CLI flag > record > env > .env > default.
        const record = readRecord(project);
        const backendDir = project.backendDir;

        await withEnv('AUTH_TABLE_PREFIX', 'drift_', async () => {

            const manifest = advanced.manifest;

            assert.deepEqual(
                resolveEffectiveTablePrefix({ record, manifest, backendDir }),
                { value: 'shop_', source: 'installation' }
            );

            assert.deepEqual(
                resolveEffectiveTablePrefix({ explicit: 'cli_', record, manifest, backendDir }),
                { value: 'cli_', source: 'cli' }
            );

            // An explicit empty prefix means "no prefix".
            assert.deepEqual(
                resolveEffectiveTablePrefix({ explicit: '', record, manifest, backendDir }),
                { value: '', source: 'cli' }
            );

            // Without a record the environment wins, then the .env file, then the default.
            assert.deepEqual(
                resolveEffectiveTablePrefix({ record: null, manifest, backendDir }),
                { value: 'drift_', source: 'environment' }
            );
        });

        await withEnv('AUTH_TABLE_PREFIX', undefined, async () => {

            assert.deepEqual(
                resolveEffectiveTablePrefix({ record: null, manifest: advanced.manifest, backendDir }),
                { value: 'shop_', source: 'env-file' }
            );

            assert.deepEqual(
                resolveEffectiveTablePrefix({
                    record: null,
                    manifest: advanced.manifest,
                    backendDir: path.join(project.root, 'missing')
                }),
                { value: 'auth_', source: 'default' }
            );

            // Invalid recorded values are ignored rather than trusted.
            assert.equal(
                resolveEffectiveTablePrefix({
                    record: { migrations: { tablePrefix: 'bad prefix;' } },
                    manifest: advanced.manifest,
                    backendDir: path.join(project.root, 'missing')
                }).source,
                'default'
            );
        });

        // The CLI migrate command resolves through the same helper.
        const manage = read(path.join(ROOT, 'packages', 'module-cli', 'bin', 'manage.js'));

        assert.match(manage, /resolveEffectiveTablePrefix\(\{\s*record: context\.record/);

    } finally {
        project.cleanup();
    }
});

test('the express adapter embeds a resolved prefix and falls back to env/default without one', () => {

    const source =
        'const express = require("express");\n' +
        'const app = express();\n' +
        'app.listen(3000);\n';

    const withPrefix = ensureBackendMount(source, {
        features: { login: true },
        tablePrefix: 'tenant_'
    });

    assert.match(withPrefix.source, /tablePrefix: 'tenant_',/);

    const without = ensureBackendMount(source, { features: { login: true } });

    assert.match(without.source, /tablePrefix: process\.env\.AUTH_TABLE_PREFIX \?\? 'auth_',/);

    // Unsafe values are never embedded into generated source.
    const unsafe = ensureBackendMount(source, {
        features: { login: true },
        tablePrefix: "x'; process.exit(1); //"
    });

    assert.doesNotMatch(unsafe.source, /process\.exit\(1\); \/\//);
    assert.doesNotMatch(unsafe.source, /x';/);
    assert.match(unsafe.source, /process\.env\.AUTH_TABLE_PREFIX/);

    // Re-running with another prefix regenerates the marked region in place.
    const rerun = ensureBackendMount(withPrefix.source, {
        features: { login: true },
        tablePrefix: 'other_'
    });

    assert.equal(rerun.source.match(/<aibit:auth-advanced>/g).length, 1);
    assert.match(rerun.source, /tablePrefix: 'other_',/);
});

test('the backend mount always embeds the full resolved feature map', async () => {

    const project = createProject();

    try {

        const features = onlyFeatures(['email-login']);

        await install(project, features);

        // setup: every manifest feature is present as an explicit true/false.
        const installed = mountedFeatureKeys(serverEntry(project));

        assert.deepEqual(Object.keys(installed).sort(), [...FEATURE_IDS].sort());
        assert.equal(installed.login, true);
        assert.equal(installed['email-login'], true);
        assert.equal(installed.passkeys, false);
        assert.equal(installed['multi-tenancy'], false);

        // integrate/repair with a PARTIAL map: gaps are filled from the installation record, so
        // disabled features are not silently re-enabled by createAuthModule defaults.
        applyApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(project.root),
            { apply: true, features: { signup: true } }
        );

        const partial = mountedFeatureKeys(serverEntry(project));

        assert.deepEqual(Object.keys(partial).sort(), [...FEATURE_IDS].sort());
        assert.equal(partial.signup, true);
        assert.equal(partial['email-login'], true);
        assert.equal(partial.passkeys, false);
        assert.equal(partial['google-login'], false);

        // integrate with no features at all: still the recorded full map (nothing to change
        // beyond the earlier partial update, which was already regenerated).
        const before = serverEntry(project);

        applyApplicationIntegration(
            'auth-advanced',
            detectProjectPaths(project.root),
            { apply: true }
        );

        const after = mountedFeatureKeys(serverEntry(project));

        assert.deepEqual(Object.keys(after).sort(), [...FEATURE_IDS].sort());
        assert.equal(after.passkeys, false);
        // The record (not the earlier one-off override) is the source of truth.
        assert.equal(after.signup, false);
        assert.notEqual(serverEntry(project), before);

    } finally {
        project.cleanup();
    }
});

test('feature enable keeps working, rewrites the mount with the full map, and keeps the recorded prefix', async () => {

    const project = createProject();

    try {

        await withEnv('AUTH_TABLE_PREFIX', 'shop_', async () => {
            await install(project, onlyFeatures(['email-login']));
        });

        const enabled = await applyEnableFeature(
            advanced,
            project,
            'signup',
            { apply: true }
        );

        assert.equal(
            enabled.complete,
            true,
            JSON.stringify({
                status: enabled.status,
                inconsistencies: enabled.inconsistencies
            }, null, 2)
        );

        const record = readRecord(project);

        assert.equal(record.features.signup, true);
        assert.equal(record.migrations.tablePrefix, 'shop_');

        const mounted = mountedFeatureKeys(serverEntry(project));

        assert.deepEqual(Object.keys(mounted).sort(), [...FEATURE_IDS].sort());
        assert.equal(mounted.signup, true);
        assert.equal(mounted.passkeys, false);
        assert.match(serverEntry(project), /tablePrefix: 'shop_',/);

    } finally {
        project.cleanup();
    }
});
