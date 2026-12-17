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

const TABLE_PREFIX_PLACEHOLDER = '{{PREFIX}}';

// Must match auth-advanced runtime validateConfig TABLE_PREFIX_REGEX.
const TABLE_PREFIX_PATTERN = /^[A-Za-z0-9_]{0,20}$/;

const ADVANCED_SCHEMA_MODULES = new Set(['auth-advanced']);

/**
 * Resolves the table prefix: explicit option, then
 * AUTH_TABLE_PREFIX, then an empty prefix.
 */
function resolveTablePrefix(tablePrefix) {

    const value =
        tablePrefix != null
            ? tablePrefix
            : (process.env.AUTH_TABLE_PREFIX ?? '');

    if (
        typeof value !== 'string' ||
        !TABLE_PREFIX_PATTERN.test(value)
    ) {
        throw new Error(
            'Invalid table prefix. Use up to 32 letters, ' +
            'digits, or underscores.'
        );
    }

    return value;
}

/**
 * Substitutes {{PREFIX}} for execution only. Checksums are always
 * computed from the original file content; migration files are
 * never rewritten.
 */
function applyTablePrefix(content, tablePrefix) {

    const prefix = resolveTablePrefix(tablePrefix);

    return content.split(TABLE_PREFIX_PLACEHOLDER).join(prefix);
}

function isAdvancedSchemaModule(moduleName) {
    return ADVANCED_SCHEMA_MODULES.has(moduleName);
}

async function readTableColumns(query, table) {

    try {

        const rows = await query(
            `SHOW COLUMNS FROM \`${table}\``
        );

        return new Set(rows.map(row => row.Field));

    } catch (error) {

        if (error.code === 'ER_NO_SUCH_TABLE') {
            return null;
        }

        throw error;
    }
}

function looksLikeBasicUsers(columns) {
    return columns.has('userId');
}

function looksLikeAdvancedUsers(columns) {
    return (
        columns.has('id') &&
        columns.has('email_normalized') &&
        columns.has('account_status')
    );
}

/**
 * Module-aware schema compatibility check.
 *
 * - auth-advanced: inspects `<prefix>users`. A basic-auth `users`
 *   table (userId column) blocks an unprefixed install; a prefixed
 *   table that has the wrong shape is reported.
 * - other modules: keeps the basic-auth users check and additionally
 *   reports when `users` already belongs to auth-advanced.
 */
async function inspectSchemaCompatibility({
    query,
    moduleName = null,
    tablePrefix = null
} = {}) {

    const prefix = resolveTablePrefix(tablePrefix);

    if (!isAdvancedSchemaModule(moduleName)) {

        if (moduleName == null) {

            return {
                ...(await inspectUsersCompatibility(query)),
                schemaFamily: 'basic',
                tablePrefix: prefix,
                warnings: []
            };
        }

        const warnings = [];

        const columns = await readTableColumns(query, 'users');

        if (columns && looksLikeAdvancedUsers(columns)) {
            return {
                compatible: false,
                reason:
                    'Existing users table belongs to auth-advanced ' +
                    '(id/email_normalized columns). Installing ' +
                    `${moduleName} would conflict with it.`,
                schemaFamily: 'basic',
                tablePrefix: prefix,
                warnings
            };
        }

        const basic = await inspectUsersCompatibility(query);

        if (!basic.compatible) {
            return {
                ...basic,
                schemaFamily: 'basic',
                tablePrefix: prefix,
                warnings
            };
        }

        if (prefix) {

            const prefixed = await readTableColumns(
                query,
                `${prefix}users`
            );

            if (prefixed && looksLikeAdvancedUsers(prefixed)) {
                warnings.push(
                    `Table ${prefix}users belongs to auth-advanced; ` +
                    `${moduleName} uses unprefixed tables and will ` +
                    'not share it.'
                );
            }
        }

        return {
            ...basic,
            schemaFamily: 'basic',
            tablePrefix: prefix,
            warnings
        };
    }

    const table = `${prefix}users`;

    const columns = await readTableColumns(query, table);

    if (!columns) {
        return {
            compatible: true,
            missingTable: true,
            schemaFamily: 'advanced',
            tablePrefix: prefix,
            warnings: []
        };
    }

    if (looksLikeAdvancedUsers(columns)) {
        return {
            compatible: true,
            schemaFamily: 'advanced',
            tablePrefix: prefix,
            warnings: []
        };
    }

    if (looksLikeBasicUsers(columns)) {

        return {
            compatible: false,
            reason: prefix
                ? `Table ${table} belongs to basic auth ` +
                  '(userId column), not auth-advanced. ' +
                  'Choose a different table prefix.'
                : 'Existing users table belongs to basic auth ' +
                  '(userId column). Install auth-advanced with a ' +
                  'table prefix (for example --table-prefix auth_ ' +
                  'or AUTH_TABLE_PREFIX=auth_) so it does not ' +
                  'collide with basic auth tables.',
            schemaFamily: 'advanced',
            tablePrefix: prefix,
            warnings: []
        };
    }

    return {
        compatible: false,
        reason:
            `Existing table ${table} does not match the ` +
            'auth-advanced schema. Choose a different table prefix.',
        schemaFamily: 'advanced',
        tablePrefix: prefix,
        warnings: []
    };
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
    featureDefinitions = null,
    moduleName = null,
    tablePrefix = null
}) {

    const query = createQuery(database);

    const resolvedPrefix = resolveTablePrefix(tablePrefix);

    // Modules that predate table prefixes keep the original
    // users-table check; named modules use the schema-aware one.
    const compatibility = moduleName == null
        ? await inspectUsersCompatibility(query)
        : await inspectSchemaCompatibility({
            query,
            moduleName,
            tablePrefix: resolvedPrefix
        });

    if (!compatibility.compatible) {
        return {
            pending: [],
            applied: [],
            blockers: [compatibility.reason],
            compatibility,
            features: features || null,
            excludedByFeature: [],
            tablePrefix: resolvedPrefix
        };
    }

    const allFiles = listMigrationFiles(migrationsDir);

    const selected = resolveSelectedFeatures(
        featureDefinitions,
        features
    );

    const files = featureDefinitions
        ? filterMigrationFiles(
            allFiles,
            { features: featureDefinitions },
            selected
        )
        : allFiles;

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
        excludedByFeature,
        tablePrefix: resolvedPrefix
    };
}

async function applyMigrations({
    migrationsDir,
    database,
    apply = false,
    features = null,
    featureDefinitions = null,
    moduleName = null,
    tablePrefix = null
}) {

    const plan = await planMigrations({
        migrationsDir,
        database,
        features,
        featureDefinitions,
        moduleName,
        tablePrefix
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

        // Prefix substitution happens only on the in-memory copy
        // used for execution; checksum was computed from the
        // original file content.
        const statements = splitSqlStatements(
            applyTablePrefix(
                migration.content,
                plan.tablePrefix
            )
        );

        if (statements.some(
            statement => /\{\{[A-Z_]+\}\}/.test(statement)
        )) {
            return {
                ...plan,
                appliedNow,
                failed: {
                    migration: migration.name,
                    code: null,
                    message:
                        'Unresolved template placeholder in migration SQL.',
                    note: 'No statements from this migration were executed.'
                }
            };
        }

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
    inspectSchemaCompatibility,
    resolveTablePrefix,
    applyTablePrefix,
    TABLE_PREFIX_PLACEHOLDER,
    TRACKING_TABLE
};
