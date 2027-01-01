'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    listMigrationFiles,
    planMigrations,
    UNIVERSAL_BOOKING_020_ID,
    UNIVERSAL_BOOKING_020_CURRENT_CHECKSUM,
    UNIVERSAL_BOOKING_020_HISTORICAL_CHECKSUMS
} = require('../../packages/module-cli/src/migrate');

const ROOT = path.resolve(__dirname, '..', '..');
const SOURCE_MIGRATIONS = path.join(
    ROOT,
    'registry',
    'universal-booking',
    'migrations'
);
const ORIGINAL_020_CHECKSUM =
    '3ab9e5f6d54f994375ea75262fe15be4a2b1d39be6ab507324d2df7e1ebb5f70';
const PREFIX = 'ubck_';

function copyCurrentMigrations() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-ub-020-'));
    for (const name of fs.readdirSync(SOURCE_MIGRATIONS)) {
        if (!name.endsWith('.sql')) {
            continue;
        }
        fs.copyFileSync(
            path.join(SOURCE_MIGRATIONS, name),
            path.join(dir, name)
        );
    }
    return dir;
}

function complete020Schema() {
    const tables = new Set([
        `${PREFIX}staff_profiles`,
        `${PREFIX}business_presets`,
        `${PREFIX}staff_category_specializations`,
        `${PREFIX}staff_service_exclusions`,
        `${PREFIX}themes`,
        `${PREFIX}theme_versions`,
        `${PREFIX}booking_item_material_refs`,
        `${PREFIX}packages`,
        `${PREFIX}package_items`
    ]);
    const columns = new Set([
        `${PREFIX}staff_profiles.customer_visible`,
        `${PREFIX}staff_profiles.experience_years`,
        `${PREFIX}business_presets.status`,
        `${PREFIX}packages.package_type`,
        `${PREFIX}packages.policy_overrides_json`,
        `${PREFIX}packages.payment_methods_json`,
        `${PREFIX}packages.redemption_limit_per_visit`
    ]);
    return { tables, columns };
}

function mockDatabase({
    applied,
    tables,
    columns
}) {
    return {
        query(sql, values, callback) {
            if (typeof values === 'function') {
                callback = values;
                values = [];
            }

            if (/SHOW COLUMNS FROM users/.test(sql)) {
                const error = new Error('no users table');
                error.code = 'ER_NO_SUCH_TABLE';
                return callback(error);
            }

            if (/FROM aibit_schema_migrations/.test(sql)) {
                return callback(
                    null,
                    [...applied.entries()].map(([migration_id, checksum]) => ({
                        migration_id,
                        checksum
                    }))
                );
            }

            if (/information_schema\.TABLES/.test(sql)) {
                const tableName = values[0];
                return callback(
                    null,
                    tables.has(tableName) ? [{ present: 1 }] : []
                );
            }

            if (/information_schema\.COLUMNS/.test(sql)) {
                const key = `${values[0]}.${values[1]}`;
                return callback(
                    null,
                    columns.has(key) ? [{ present: 1 }] : []
                );
            }

            return callback(null, []);
        }
    };
}

test('current 020 and original 020 checksums are the verified pair', () => {
    const files = listMigrationFiles(SOURCE_MIGRATIONS);
    const current = files.find(file => file.id === UNIVERSAL_BOOKING_020_ID);
    assert.ok(current);
    assert.equal(current.checksum, UNIVERSAL_BOOKING_020_CURRENT_CHECKSUM);
    assert.equal(
        UNIVERSAL_BOOKING_020_HISTORICAL_CHECKSUMS.has(ORIGINAL_020_CHECKSUM),
        true
    );
    assert.equal(UNIVERSAL_BOOKING_020_HISTORICAL_CHECKSUMS.size, 1);
});

test('original applied 020 checksum is accepted after schema validation', async () => {
    const migrationsDir = copyCurrentMigrations();
    const schema = complete020Schema();
    const applied = new Map([
        [UNIVERSAL_BOOKING_020_ID, ORIGINAL_020_CHECKSUM]
    ]);

    const plan = await planMigrations({
        migrationsDir,
        database: mockDatabase({ applied, ...schema }),
        moduleName: 'universal-booking',
        tablePrefix: PREFIX
    });

    assert.deepEqual(plan.blockers, []);
    assert.equal(
        plan.applied.find(row => row.id === UNIVERSAL_BOOKING_020_ID).checksum,
        ORIGINAL_020_CHECKSUM
    );
    assert.equal(
        plan.pending.some(file => file.id === UNIVERSAL_BOOKING_020_ID),
        false
    );
    assert.match(
        (plan.compatibility.warnings || []).join('\n'),
        /verified historical checksum/
    );
});

test('unknown 020 checksum remains blocked', async () => {
    const migrationsDir = copyCurrentMigrations();
    const schema = complete020Schema();
    const applied = new Map([
        [UNIVERSAL_BOOKING_020_ID, '0'.repeat(64)]
    ]);

    const plan = await planMigrations({
        migrationsDir,
        database: mockDatabase({ applied, ...schema }),
        moduleName: 'universal-booking',
        tablePrefix: PREFIX
    });

    assert.equal(plan.blockers.length, 1);
    assert.match(plan.blockers[0], /Checksum mismatch/);
    assert.equal(
        plan.applied.find(row => row.id === UNIVERSAL_BOOKING_020_ID).checksum,
        '0'.repeat(64)
    );
});

test('historical 020 checksum is rejected when package schema is incomplete', async () => {
    const migrationsDir = copyCurrentMigrations();
    const schema = complete020Schema();
    schema.tables.delete(`${PREFIX}package_items`);
    const applied = new Map([
        [UNIVERSAL_BOOKING_020_ID, ORIGINAL_020_CHECKSUM]
    ]);

    const plan = await planMigrations({
        migrationsDir,
        database: mockDatabase({ applied, ...schema }),
        moduleName: 'universal-booking',
        tablePrefix: PREFIX
    });

    assert.equal(plan.blockers.length, 1);
    assert.match(plan.blockers[0], /schema is incomplete/);
    assert.match(plan.blockers[0], /package_items/);
});

test('historical 020 checksum is not accepted without universal-booking', async () => {
    const migrationsDir = copyCurrentMigrations();
    const schema = complete020Schema();
    const applied = new Map([
        [UNIVERSAL_BOOKING_020_ID, ORIGINAL_020_CHECKSUM]
    ]);

    const plan = await planMigrations({
        migrationsDir,
        database: mockDatabase({ applied, ...schema }),
        moduleName: null,
        tablePrefix: PREFIX
    });

    assert.equal(plan.blockers.length, 1);
    assert.match(plan.blockers[0], /Checksum mismatch/);
});
