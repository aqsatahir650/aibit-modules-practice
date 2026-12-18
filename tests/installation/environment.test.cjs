const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    planEnvironment,
    prepareEnvironment,
    isStrongSessionSecret
} = require('../../packages/module-cli/src/environment');

function tempBackend() {

    const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-env-')
    );

    return directory;
}

const manifest = {
    environment: {
        backend: {
            SESSION_SECRET: {
                required: true,
                secret: true,
                generate: 'random-hex',
                bytes: 32
            },
            DB_HOST: {
                required: true,
                secret: false
            }
        }
    }
};

test('generates missing session secrets without printing values', () => {

    const directory = tempBackend();

    const result = prepareEnvironment(
        manifest,
        { backend: { directory } }
    );

    const env = fs.readFileSync(
        path.join(directory, '.env'),
        'utf8'
    );

    assert.match(env, /SESSION_SECRET=[0-9a-f]{64}/);
    assert.ok(
        result.generatedSecrets.includes(
            'SESSION_SECRET'
        )
    );

    assert.equal(
        JSON.stringify(result).includes(
            env.match(/SESSION_SECRET=([0-9a-f]{64})/)[1]
        ),
        false
    );

    assert.ok(
        fs.existsSync(
            path.join(directory, '.gitignore')
        )
    );

    assert.ok(
        fs.readFileSync(
            path.join(directory, '.env.example'),
            'utf8'
        ).includes('SESSION_SECRET=')
    );

    fs.rmSync(directory, {
        recursive: true,
        force: true
    });
});

test('preserves existing secrets', () => {

    const directory = tempBackend();

    fs.writeFileSync(
        path.join(directory, '.env'),
        'SESSION_SECRET=existing-secret-value-0123456789abcdef\nDB_HOST=localhost\n'
    );

    const before = fs.readFileSync(
        path.join(directory, '.env'),
        'utf8'
    );

    prepareEnvironment(
        manifest,
        { backend: { directory } }
    );

    const after = fs.readFileSync(
        path.join(directory, '.env'),
        'utf8'
    );

    assert.equal(
        after.includes(
            'SESSION_SECRET=existing-secret-value-0123456789abcdef'
        ),
        true
    );

    assert.equal(
        after.match(/SESSION_SECRET=/g).length,
        1
    );

    assert.ok(before.length <= after.length);

    fs.rmSync(directory, {
        recursive: true,
        force: true
    });
});

test('detects weak and empty session secrets without exposing values', () => {

    const directory = tempBackend();

    fs.writeFileSync(
        path.join(directory, '.env'),
        'SESSION_SECRET=short\nDB_HOST=localhost\n'
    );

    const plan = planEnvironment(
        manifest,
        { backend: { directory } }
    );

    const secret = plan.variables.find(
        item => item.name === 'SESSION_SECRET'
    );

    assert.equal(secret.strength, 'weak');
    assert.equal(secret.needsReplacement, true);
    assert.equal(secret.configured, false);
    assert.ok(isStrongSessionSecret('a'.repeat(32)));
    assert.equal(isStrongSessionSecret('short'), false);

    const preserved = prepareEnvironment(
        manifest,
        { backend: { directory } },
        { replaceInvalidSecrets: false }
    );

    assert.ok(
        preserved.deferredInvalidSecrets.includes(
            'SESSION_SECRET'
        )
    );

    const env = fs.readFileSync(
        path.join(directory, '.env'),
        'utf8'
    );

    assert.match(env, /SESSION_SECRET=short/);
    assert.equal(
        JSON.stringify(preserved).includes('short'),
        false
    );

    const replaced = prepareEnvironment(
        manifest,
        { backend: { directory } },
        { replaceInvalidSecrets: true }
    );

    const after = fs.readFileSync(
        path.join(directory, '.env'),
        'utf8'
    );

    assert.match(after, /SESSION_SECRET=[0-9a-f]{64}/);
    assert.ok(
        replaced.replacedSecrets.includes(
            'SESSION_SECRET'
        )
    );
    assert.doesNotMatch(after, /SESSION_SECRET=short/);

    fs.rmSync(directory, {
        recursive: true,
        force: true
    });
});

test('preserves valid existing session secrets', () => {

    const directory = tempBackend();
    const strong =
        'existing-secret-value-0123456789abcdef';

    assert.ok(isStrongSessionSecret(strong));

    fs.writeFileSync(
        path.join(directory, '.env'),
        `SESSION_SECRET=${strong}\nDB_HOST=localhost\n`
    );

    const result = prepareEnvironment(
        manifest,
        { backend: { directory } },
        { replaceInvalidSecrets: true }
    );

    const after = fs.readFileSync(
        path.join(directory, '.env'),
        'utf8'
    );

    assert.match(
        after,
        new RegExp(`SESSION_SECRET=${strong}`)
    );
    assert.equal(
        result.replacedSecrets.length,
        0
    );

    fs.rmSync(directory, {
        recursive: true,
        force: true
    });
});

test('detects missing database configuration without inventing credentials', () => {

    const directory = tempBackend();

    const previousHost = process.env.DB_HOST;
    process.env.DB_HOST = 'shell-should-not-count';

    try {

        const plan = planEnvironment(
            manifest,
            { backend: { directory } }
        );

        const dbHost = plan.variables.find(
            item => item.name === 'DB_HOST'
        );

        assert.equal(dbHost.configured, false);
        assert.equal(dbHost.needsInput, true);

    } finally {

        if (previousHost === undefined) {
            delete process.env.DB_HOST;
        } else {
            process.env.DB_HOST = previousHost;
        }
    }

    fs.rmSync(directory, {
        recursive: true,
        force: true
    });
});
