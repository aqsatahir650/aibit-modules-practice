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
    installSource
} = require('../../packages/module-cli/src/source-installer');

const {
    prepareEnvironment,
    isStrongSessionSecret
} = require('../../packages/module-cli/src/environment');

const {
    buildFrontendIndexSource
} = require('../../packages/module-cli/src/feature-source');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);

const LOGIN_ONLY_FEATURES = {
    login: true,
    signup: false,
    'invitation-registration': false,
    'terms-consent': false,
    'privacy-consent': false,
    'marketing-consent': false,
    'account-approval': false
};

function createProject() {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-integrity-')
    );

    const frontend = path.join(root, 'frontend');
    const backend = path.join(root, 'backend');

    fs.mkdirSync(path.join(frontend, 'src'), {
        recursive: true
    });
    fs.mkdirSync(backend, { recursive: true });

    fs.writeFileSync(
        path.join(frontend, 'package.json'),
        JSON.stringify({ name: 'frontend' })
    );
    fs.writeFileSync(
        path.join(backend, 'package.json'),
        JSON.stringify({ name: 'backend' })
    );

    return {
        root,
        frontend: { directory: frontend },
        backend: { directory: backend },
        frontendDir: frontend,
        backendDir: backend
    };
}

test('login-only install verifies original then tracks transformed index', () => {

    const registry = loadRegistry(REGISTRY);
    const moduleData = loadModule(registry, 'auth-advanced');
    const project = createProject();

    const inventoryIndex = moduleData.inventory.files.find(
        file => file.path === 'frontend/index.js'
    );

    assert.ok(inventoryIndex);

    const originalSource = path.join(
        moduleData.directory,
        'frontend',
        'index.js'
    );

    assert.equal(
        hashFile(originalSource),
        inventoryIndex.sha256
    );

    const result = installSource(
        moduleData,
        project,
        {
            features: LOGIN_ONLY_FEATURES
        }
    );

    const installedIndex = path.join(
        project.frontendDir,
        'src',
        'modules',
        'auth-advanced',
        'index.js'
    );

    const installed = fs.readFileSync(
        installedIndex,
        'utf8'
    );

    assert.doesNotMatch(installed, /RegisterForm/);
    assert.match(installed, /LoginForm/);

    const expected = buildFrontendIndexSource(
        LOGIN_ONLY_FEATURES,
        {
            manifest: moduleData.manifest,
            moduleDirectory: moduleData.directory
        }
    );

    assert.equal(installed, expected);

    const recordFile = path.join(
        project.frontendDir,
        'aibit-integration',
        'auth-advanced',
        'installation.json'
    );

    const record = JSON.parse(
        fs.readFileSync(recordFile, 'utf8')
    );

    const indexRecord = record.files.find(
        file => file.source === 'frontend/index.js'
    );

    assert.equal(
        indexRecord.originalHash,
        inventoryIndex.sha256
    );
    assert.equal(
        indexRecord.installedHash,
        crypto.createHash('sha256')
            .update(installed, 'utf8')
            .digest('hex')
    );
    assert.notEqual(
        indexRecord.originalHash,
        indexRecord.installedHash
    );
    assert.equal(indexRecord.transformed, true);

    const baseline = path.join(
        project.frontendDir,
        'aibit-integration',
        'auth-advanced',
        'baseline',
        'frontend',
        'index.js'
    );

    assert.equal(
        fs.readFileSync(baseline, 'utf8'),
        installed
    );

    assert.equal(
        record.features.signup,
        false
    );

    assert.ok(
        !fs.existsSync(
            path.join(
                project.frontendDir,
                'src',
                'modules',
                'auth-advanced',
                'components',
                'forms',
                'RegisterForm.jsx'
            )
        )
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('login+signup+remember-me install keeps original index hash', () => {

    const registry = loadRegistry(REGISTRY);
    const moduleData = loadModule(registry, 'auth-advanced');
    const project = createProject();

    const inventoryIndex = moduleData.inventory.files.find(
        file => file.path === 'frontend/index.js'
    );

    const result = installSource(
        moduleData,
        project
    );

    const indexRecord = result.record.files.find(
        file => file.source === 'frontend/index.js'
    );

    assert.equal(
        indexRecord.originalHash,
        inventoryIndex.sha256
    );
    assert.equal(
        indexRecord.installedHash,
        inventoryIndex.sha256
    );
    assert.equal(
        indexRecord.transformed,
        undefined
    );

    const installed = fs.readFileSync(
        path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth-advanced',
            'index.js'
        ),
        'utf8'
    );

    assert.match(installed, /RegisterForm/);
    assert.match(installed, /RememberMeField/);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('failed source install rolls back module dirs without lock metadata', () => {

    const registry = loadRegistry(REGISTRY);
    const moduleData = loadModule(registry, 'auth-advanced');
    const project = createProject();

    // Pre-create destination so copy fails after first dirs.
    const authDir = path.join(
        project.frontendDir,
        'src',
        'modules',
        'auth-advanced'
    );

    fs.mkdirSync(authDir, { recursive: true });
    fs.writeFileSync(
        path.join(authDir, 'blocker.txt'),
        'client'
    );

    assert.throws(
        () => installSource(
            moduleData,
            project,
            {
                features: LOGIN_ONLY_FEATURES
            }
        ),
        /overwrite|conflict|EEXIST|Installation would overwrite/i
    );

    assert.ok(
        !fs.existsSync(
            path.join(
                project.frontendDir,
                'aibit-integration',
                'auth-advanced',
                'installation.json'
            )
        )
    );

    assert.ok(
        !fs.existsSync(
            path.join(project.root, 'aibit-lock.json')
        )
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('missing SESSION_SECRET is generated into backend .env', () => {

    const project = createProject();

    const manifest = {
        environment: {
            backend: {
                SESSION_SECRET: {
                    required: true,
                    secret: true,
                    generate: 'random-hex',
                    bytes: 32
                }
            }
        }
    };

    const result = prepareEnvironment(
        manifest,
        {
            backend: {
                directory: project.backendDir
            }
        }
    );

    const envPath = path.join(
        project.backendDir,
        '.env'
    );

    const env = fs.readFileSync(envPath, 'utf8');
    const match = env.match(
        /^SESSION_SECRET=([0-9a-f]{64})$/m
    );

    assert.ok(match);
    assert.ok(isStrongSessionSecret(match[1]));
    assert.ok(
        result.generatedSecrets.includes(
            'SESSION_SECRET'
        )
    );
    assert.equal(
        JSON.stringify(result).includes(match[1]),
        false
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});
