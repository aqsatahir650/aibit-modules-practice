const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const {
    normalizeFeatureDefinitions,
    resolveFeatures
} = require('./feature-resolver');

const {
    filterMigrationFiles
} = require('./feature-source');

const TRACKING_TABLE = 'aibit_schema_migrations';

function hashContent(content) {
    return crypto
        .createHash('sha256')
        .update(content)
        .digest('hex');
}

function listMigrationFiles(migrationsDir) {

    if (!fs.existsSync(migrationsDir)) {
        return [];
    }

    return fs.readdirSync(migrationsDir)
        .filter(name =>
            /^\d+_[\w-]+\.sql$/i.test(name)
        )
        .sort()
        .map(name => {

            const file = path.join(
                migrationsDir,
                name
            );

            const content = fs.readFileSync(
                file,
                'utf8'
            );

            return {
                id: name.replace(/\.sql$/i, ''),
                file,
                name,
                relativePath: `migrations/${name}`,
                checksum: hashContent(content),
                content
            };
        });
}

function createQuery(database) {

    return function query(sql, values = []) {

        return new Promise((resolve, reject) => {

            database.query(
                sql,
                values,
                (error, result) => {

                    if (error) {
                        reject(error);
                    } else {
                        resolve(result);
                    }
                }
            );
        });
    };
}

async function ensureTrackingTable(query) {

    await query(`
        CREATE TABLE IF NOT EXISTS ${TRACKING_TABLE} (
            migration_id VARCHAR(191) NOT NULL,
            checksum CHAR(64) NOT NULL,
            applied_at TIMESTAMP NOT NULL
                DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (migration_id)
        ) ENGINE=InnoDB
    `);
}

async function loadAppliedMigrations(query) {

    let rows;

    try {

        rows = await query(
            `SELECT migration_id, checksum
             FROM ${TRACKING_TABLE}`
        );

    } catch (error) {

        if (error.code === 'ER_NO_SUCH_TABLE') {
            return new Map();
        }

        throw error;
    }

    const map = new Map();

    for (const row of rows) {
        map.set(row.migration_id, row.checksum);
    }

    return map;
}

function splitSqlStatements(content) {

    return content
        .split(/;\s*(?:\r?\n|$)/)
        .map(part => part.trim())
        .filter(Boolean);
}

async function inspectUsersCompatibility(query) {

    try {

        const rows = await query(
            `SHOW COLUMNS FROM users`
        );

        const columns = new Set(
            rows.map(row => row.Field)
        );

        const required = [
            'userId',
            'username',
            'password'
        ];

        const missing = required.filter(
            name => !columns.has(name)
        );

        if (missing.length > 0) {

            return {
                compatible: false,
                reason:
                    `Existing users table is missing required columns: ${missing.join(', ')}`
            };
        }

        return {
            compatible: true
        };

    } catch (error) {

        if (error.code === 'ER_NO_SUCH_TABLE') {
            return {
                compatible: true,
                missingTable: true
            };
        }

        throw error;
    }
}

function resolveSelectedFeatures(
    featureDefinitions,
    selectedFeatures
) {

    if (!featureDefinitions) {
        return selectedFeatures || null;
    }

    if (!selectedFeatures) {
        return null;
    }

    return resolveFeatures(
        normalizeFeatureDefinitions(featureDefinitions),
        selectedFeatures
    ).features;
}

async function planMigrations({
    migrationsDir,
    database,
    features = null,
    featureDefinitions = null
}) {

    const query = createQuery(database);

    const compatibility =
        await inspectUsersCompatibility(query);

    if (!compatibility.compatible) {
        return {
            pending: [],
            applied: [],
            blockers: [compatibility.reason],
            compatibility,
            features: features || null,
            excludedByFeature: []
        };
    }

    const allFiles = listMigrationFiles(migrationsDir);

    const selected = resolveSelectedFeatures(
        featureDefinitions,
        features
    );

    const files = filterMigrationFiles(
        allFiles,
        { features: featureDefinitions },
        selected
    );

    const excludedByFeature = allFiles
        .filter(file =>
            !files.some(item => item.id === file.id)
        )
        .map(file => file.name);

    const applied = await loadAppliedMigrations(query);

    const pending = [];
    const recorded = [];
    const blockers = [];

    // Previously applied migrations remain immutable even when
    // a feature is later disabled — never drop tracking rows.
    for (const file of allFiles) {

        if (!applied.has(file.id)) {
            continue;
        }

        const previous = applied.get(file.id);

        if (previous !== file.checksum) {

            blockers.push(
                `Checksum mismatch for ${file.name}. ` +
                'Refusing to modify an already applied migration.'
            );
        }

        recorded.push({
            id: file.id,
            checksum: previous
        });
    }

    for (const file of files) {

        if (!applied.has(file.id)) {
            pending.push(file);
        }
    }

    return {
        pending,
        applied: recorded,
        blockers,
        compatibility,
        features: selected,
        excludedByFeature
    };
}

async function applyMigrations({
    migrationsDir,
    database,
    apply = false,
    features = null,
    featureDefinitions = null
}) {

    const plan = await planMigrations({
        migrationsDir,
        database,
        features,
        featureDefinitions
    });

    if (plan.blockers.length > 0) {
        return {
            ...plan,
            appliedNow: [],
            failed: null
        };
    }

    if (!apply) {
        return {
            ...plan,
            appliedNow: [],
            failed: null
        };
    }

    const query = createQuery(database);

    await ensureTrackingTable(query);

    const appliedNow = [];

    for (const migration of plan.pending) {

        const statements = splitSqlStatements(
            migration.content
        );

        try {

            for (const statement of statements) {

                try {

                    await query(statement);

                } catch (error) {

                    // MySQL DDL often cannot roll back.
                    error.migration = migration.name;
                    error.statement = statement;
                    throw error;
                }
            }

            await query(

                `INSERT INTO ${TRACKING_TABLE} (
                    migration_id,
                    checksum
                ) VALUES (?, ?)`,

                [migration.id, migration.checksum]
            );

            appliedNow.push(migration.id);

        } catch (error) {

            return {
                ...plan,
                appliedNow,
                failed: {
                    migration: migration.name,
                    code: error.code || null,
                    message: error.message,
                    note:
                        'MySQL DDL statements may not be transactionally reversible. Inspect the database before retrying.'
                }
            };
        }
    }

    return {
        ...plan,
        pending: [],
        appliedNow,
        failed: null
    };
}

module.exports = {
    listMigrationFiles,
    planMigrations,
    applyMigrations,
    TRACKING_TABLE
};
