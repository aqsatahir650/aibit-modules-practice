const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    filterInventoryFiles,
    shouldInstallSourceFile,
    buildFrontendIndexSource
} = require('../../packages/module-cli/src/feature-source');

const {
    createSourcePlan
} = require('../../packages/module-cli/src/source-installer');

const {
    loadRegistry,
    loadModule
} = require('../../packages/module-cli/src/source-registry');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry'
);

const MANIFEST_FEATURES = {
    login: {
        required: true,
        default: true,
        files: ['frontend/components/Login.jsx']
    },
    signup: {
        required: false,
        default: true,
        files: ['frontend/components/Register.jsx']
    }
};

test('shared files install regardless of feature selection', () => {

    assert.equal(
        shouldInstallSourceFile(
            'frontend/hooks/useAuth.js',
            {
                definitions: MANIFEST_FEATURES,
                selectedFeatures: { signup: false }
            }
        ),
        true
    );
});

test('signup-owned files are excluded when signup is disabled', () => {

    assert.equal(
        shouldInstallSourceFile(
            'frontend/components/Register.jsx',
            {
                definitions: MANIFEST_FEATURES,
                selectedFeatures: {
                    login: true,
                    signup: false
                }
            }
        ),
        false
    );

    assert.equal(
        shouldInstallSourceFile(
            'frontend/components/Login.jsx',
            {
                definitions: MANIFEST_FEATURES,
                selectedFeatures: {
                    login: true,
                    signup: false
                }
            }
        ),
        true
    );
});

test('frontend barrel omits Register when signup is disabled', () => {

    const source = buildFrontendIndexSource({
        login: true,
        signup: false
    });

    assert.match(source, /Login/);
    assert.doesNotMatch(source, /Register/);
});

test('createSourcePlan filters signup-only files', () => {

    if (!fs.existsSync(path.join(REGISTRY, 'registry.json'))) {
        return;
    }

    const registry = loadRegistry(REGISTRY);
    const moduleData = loadModule(registry, 'auth');

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-feature-src-')
    );

    const frontend = path.join(root, 'client');
    const backend = path.join(root, 'server');

    fs.mkdirSync(path.join(frontend, 'src'), {
        recursive: true
    });
    fs.mkdirSync(backend, { recursive: true });

    fs.writeFileSync(
        path.join(frontend, 'package.json'),
        JSON.stringify({ name: 'client' })
    );

    fs.writeFileSync(
        path.join(backend, 'package.json'),
        JSON.stringify({ name: 'server' })
    );

    const project = {
        frontend: { directory: frontend },
        backend: { directory: backend }
    };

    const allPlan = createSourcePlan(
        moduleData,
        project,
        {
            features: {
                login: true,
                signup: true
            }
        }
    );

    const loginOnly = createSourcePlan(
        moduleData,
        project,
        {
            features: {
                login: true,
                signup: false
            }
        }
    );

    assert.ok(
        allPlan.files.some(file =>
            file.source.includes('Register.jsx')
        )
    );

    assert.ok(
        !loginOnly.files.some(file =>
            file.source.includes('Register.jsx')
        )
    );

    assert.ok(
        loginOnly.files.some(file =>
            file.source.includes('Login.jsx')
        )
    );

    fs.rmSync(root, {
        recursive: true,
        force: true
    });
});
