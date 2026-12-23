const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    shouldIncludeMigration,
    filterMigrationFiles,
    filterInventoryFiles
} = require('../../packages/module-cli/src/feature-source');

const {
    listMigrationFiles
} = require('../../packages/module-cli/src/migrate');

const FEATURES = {
    login: {
        required: true,
        default: true,
        files: ['frontend/components/Login.jsx'],
        migrations: [
            'migrations/001_initial_schema.sql',
            'migrations/002_sessions.sql'
        ]
    },
    signup: {
        required: false,
        default: true,
        files: ['frontend/components/Register.jsx'],
        migrations: [
            'migrations/004_signup_audit.sql'
        ]
    }
};

test('unowned migrations remain shared across feature selections', () => {

    assert.equal(
        shouldIncludeMigration(
            'migrations/003_roles_permissions.sql',
            {
                definitions: FEATURES,
                selectedFeatures: {
                    login: true,
                    signup: false
                }
            }
        ),
        true
    );
});

test('signup-owned migrations are excluded when signup is disabled', () => {

    assert.equal(
        shouldIncludeMigration(
            'migrations/004_signup_audit.sql',
            {
                definitions: FEATURES,
                selectedFeatures: {
                    login: true,
                    signup: false
                }
            }
        ),
        false
    );

    assert.equal(
        shouldIncludeMigration(
            'migrations/001_initial_schema.sql',
            {
                definitions: FEATURES,
                selectedFeatures: {
                    login: true,
                    signup: false
                }
            }
        ),
        true
    );
});

test('filterMigrationFiles keeps ordering and shared files', () => {

    const files = [
        {
            name: '001_initial_schema.sql',
            relativePath: 'migrations/001_initial_schema.sql'
        },
        {
            name: '004_signup_audit.sql',
            relativePath: 'migrations/004_signup_audit.sql'
        },
        {
            name: '002_sessions.sql',
            relativePath: 'migrations/002_sessions.sql'
        }
    ];

    const filtered = filterMigrationFiles(
        files,
        { features: FEATURES },
        { login: true, signup: false }
    );

    assert.deepEqual(
        filtered.map(file => file.name),
        [
            '001_initial_schema.sql',
            '002_sessions.sql'
        ]
    );
});

test('auth-advanced login-owned migrations stay available for login-only', () => {

    const root = path.resolve(__dirname, '..', '..');
    const migrationsDir = path.join(
        root,
        'packages',
        'module-registry',
        'registry',
        'auth-advanced',
        'migrations'
    );

    const moduleJson = JSON.parse(
        fs.readFileSync(
            path.join(
                root,
                'packages',
                'module-registry',
                'registry',
                'auth-advanced',
                'module.json'
            ),
            'utf8'
        )
    );

    const files = listMigrationFiles(migrationsDir);

    const filtered = filterMigrationFiles(
        files,
        moduleJson,
        { login: true, signup: false }
    );

    assert.ok(filtered.length > 0);
    assert.ok(
        filtered.some(file =>
            file.name.startsWith('001_')
        )
    );
    assert.ok(
        filtered.some(file =>
            file.name.startsWith('002_')
        )
    );
});

test('inventory filter still omits Register for login-only', () => {

    const filtered = filterInventoryFiles(
        [
            { path: 'frontend/components/Login.jsx' },
            { path: 'frontend/components/Register.jsx' },
            { path: 'migrations/004_signup_audit.sql' }
        ],
        { features: FEATURES },
        { login: true, signup: false }
    );

    assert.deepEqual(
        filtered.map(file => file.path),
        ['frontend/components/Login.jsx']
    );
});
