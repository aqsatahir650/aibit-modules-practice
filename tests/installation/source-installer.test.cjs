const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
    loadRegistry,
    loadModule
} = require(
    '../../packages/module-cli/src/source-registry'
);

const {
    createSourcePlan,
    installSource
} = require(
    '../../packages/module-cli/src/source-installer'
);

const REGISTRY_DIR = path.resolve(
    __dirname,
    '../../packages/module-registry/registry'
);

function createFixture(t) {

    const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-install-')
    );

    const frontendDir = path.join(
        directory,
        'frontend'
    );

    const backendDir = path.join(
        directory,
        'backend'
    );

    const registryDir = path.join(
        directory,
        'registry'
    );

    fs.mkdirSync(frontendDir);
    fs.mkdirSync(backendDir);

    fs.cpSync(
        REGISTRY_DIR,
        registryDir,
        { recursive: true }
    );

    fs.writeFileSync(
        path.join(frontendDir, 'package.json'),
        '{"name":"test-client"}'
    );

    fs.mkdirSync(
        path.join(frontendDir, 'src')
    );

    fs.writeFileSync(
        path.join(frontendDir, 'src/App.jsx'),
        '// Existing client application'
    );

    const registry = loadRegistry(registryDir);

    const moduleData = loadModule(
        registry,
        'auth',
        { allowPreview: true }
    );

    const project = {
        frontend: {
            directory: frontendDir
        },
        backend: {
            directory: backendDir
        }
    };

    t.after(() => {
        fs.rmSync(directory, {
            recursive: true,
            force: true
        });
    });

    return {
        frontendDir,
        project,
        moduleData
    };
}

test('creates a read-only installation plan', t => {

    const fixture = createFixture(t);

    const plan = createSourcePlan(
        fixture.moduleData,
        fixture.project
    );

    assert.equal(plan.files.length, 19);

    assert.equal(plan.conflicts.length, 0);

    assert.equal(
        fs.existsSync(plan.frontendDir),
        false
    );
});

test('installs editable authentication files', t => {

    const fixture = createFixture(t);

    const result = installSource(
        fixture.moduleData,
        fixture.project
    );

    assert.equal(
        fs.existsSync(
            path.join(
                result.plan.frontendDir,
                'components/Login.jsx'
            )
        ),
        true
    );

    assert.equal(
        result.record.version,
        '2.2.0'
    );
});

test('preserves existing client application', t => {

    const fixture = createFixture(t);

    installSource(
        fixture.moduleData,
        fixture.project
    );

    const content = fs.readFileSync(
        path.join(
            fixture.frontendDir,
            'src/App.jsx'
        ),
        'utf8'
    );

    assert.equal(
        content,
        '// Existing client application'
    );
});

test('creates original source baselines', t => {

    const fixture = createFixture(t);

    const result = installSource(
        fixture.moduleData,
        fixture.project
    );

    const baseline = path.join(
        result.plan.integrationDir,
        'baseline/frontend/components/Login.jsx'
    );

    assert.equal(
        fs.existsSync(baseline),
        true
    );

    const original = fs.readFileSync(
        baseline
    );

    const installed = fs.readFileSync(
        path.join(
            result.plan.frontendDir,
            'components/Login.jsx'
        )
    );

    assert.deepEqual(original, installed);
});

test('rejects overwriting installed modules', t => {

    const fixture = createFixture(t);

    const result = installSource(
        fixture.moduleData,
        fixture.project
    );

    const login = path.join(
        result.plan.frontendDir,
        'components/Login.jsx'
    );

    fs.writeFileSync(
        login,
        '// Client customization'
    );

    assert.throws(
        () => installSource(
            fixture.moduleData,
            fixture.project
        ),
        /overwrite existing files/
    );

    assert.equal(
        fs.readFileSync(login, 'utf8'),
        '// Client customization'
    );
});

test('rolls back source installation on checksum failure', t => {

    const fixture = createFixture(t);

    const file = path.join(
        fixture.moduleData.directory,
        'frontend/components/Login.jsx'
    );

    fs.appendFileSync(
        file,
        '\n// Modified source'
    );

    assert.throws(
        () => installSource(
            fixture.moduleData,
            fixture.project
        ),
        /integrity mismatch/
    );

    assert.equal(
        fs.existsSync(
            path.join(
                fixture.frontendDir,
                'src/modules/auth'
            )
        ),
        false
    );

    assert.equal(
        fs.existsSync(
            path.join(
                fixture.frontendDir,
                'aibit-integration/auth'
            )
        ),
        false
    );
});

test('installs editable backend source', t => {

    const fixture = createFixture(t);

    const result = installSource(
        fixture.moduleData,
        fixture.project
    );

    const backendFile = path.join(
        fixture.project.backend.directory,
        'modules/auth/auth.repository.js'
    );

    assert.equal(
        fs.existsSync(backendFile),
        true
    );

    assert.equal(
        result.record.backend.distribution,
        'source'
    );

    assert.equal(
        result.record.schemaVersion,
        2
    );
});

test('tracks backend files against the backend root', t => {

    const fixture = createFixture(t);

    const result = installSource(
        fixture.moduleData,
        fixture.project
    );

    const record = result.record.files.find(
        file =>
            file.source ===
            'backend/auth.repository.js'
    );

    assert.ok(record);

    assert.equal(
        record.owner,
        'backend'
    );

    assert.equal(
        record.destination,
        'modules/auth/auth.repository.js'
    );
});

test('preserves original backend source baseline', t => {

    const fixture = createFixture(t);

    const result = installSource(
        fixture.moduleData,
        fixture.project
    );

    const baseline = path.join(
        result.plan.integrationDir,
        'baseline/backend/auth.repository.js'
    );

    const installed = path.join(
        result.plan.backendDir,
        'auth.repository.js'
    );

    assert.deepEqual(
        fs.readFileSync(baseline),
        fs.readFileSync(installed)
    );
});

test('protects customized backend source on reinstall', t => {

    const fixture = createFixture(t);

    const result = installSource(
        fixture.moduleData,
        fixture.project
    );

    const backendFile = path.join(
        result.plan.backendDir,
        'auth.repository.js'
    );

    fs.writeFileSync(
        backendFile,
        '// Client-specific database queries'
    );

    assert.throws(
        () => installSource(
            fixture.moduleData,
            fixture.project
        ),

        /overwrite existing files/
    );

    assert.equal(
        fs.readFileSync(backendFile, 'utf8'),

        '// Client-specific database queries'
    );
});

test('rolls back both source roots on installation failure', t => {

    const fixture = createFixture(t);

    const damagedFile = path.join(
        fixture.moduleData.directory,
        'backend/auth.repository.js'
    );

    fs.appendFileSync(
        damagedFile,
        '\n// Damaged source'
    );

    assert.throws(
        () => installSource(
            fixture.moduleData,
            fixture.project
        ),

        /integrity mismatch/
    );

    assert.equal(
        fs.existsSync(
            path.join(
                fixture.project.backend.directory,
                'modules/auth'
            )
        ),

        false
    );

    assert.equal(
        fs.existsSync(
            path.join(
                fixture.frontendDir,
                'src/modules/auth'
            )
        ),

        false
    );

    assert.equal(
        fs.existsSync(
            path.join(
                fixture.frontendDir,
                'aibit-integration/auth'
            )
        ),

        false
    );
});