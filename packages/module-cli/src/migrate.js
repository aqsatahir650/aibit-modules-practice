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

// Verified Universal Booking 3.2.0 checksums for migration 020.
// Original 020 always altered {{PREFIX}}packages and cannot be
// restored without breaking selective installs that omitted that
// table. The current file is the selective-safe correction.
// Databases that already applied the original 020 keep their
// stored checksum; migrate accepts it only after schema checks.
const UNIVERSAL_BOOKING_020_ID =
    '020_staff_eligibility_themes_presets_and_recipes';
const UNIVERSAL_BOOKING_020_CURRENT_CHECKSUM =
    'b1a13c079392e74520222fa83cf3ec7559f91c1963813f65b15baa4ccec14de6';
const UNIVERSAL_BOOKING_020_HISTORICAL_CHECKSUMS = new Set([
    '3ab9e5f6d54f994375ea75262fe15be4a2b1d39be6ab507324d2df7e1ebb5f70'
]);

const UNIVERSAL_BOOKING_020_REQUIRED_TABLES = [
    'staff_profiles',
    'business_presets',
    'staff_category_specializations',
    'staff_service_exclusions',
    'themes',
    'theme_versions',
    'booking_item_material_refs'
];

const UNIVERSAL_BOOKING_020_REQUIRED_COLUMNS = [
    ['staff_profiles', 'customer_visible'],
    ['staff_profiles', 'experience_years'],
    ['business_presets', 'status']
];

const UNIVERSAL_BOOKING_020_PACKAGE_COLUMNS = [
    'package_type',
    'policy_overrides_json',
    'payment_methods_json',
    'redemption_limit_per_visit'
];

async function bookingTableExists(query, tableName) {

    const rows = await query(
        `SELECT 1 AS present
         FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
         LIMIT 1`,
        [tableName]
    );

    return Array.isArray(rows) && rows.length > 0;
}

async function bookingColumnExists(query, tableName, columnName) {

    const rows = await query(
        `SELECT 1 AS present
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND COLUMN_NAME = ?
         LIMIT 1`,
        [tableName, columnName]
    );

    return Array.isArray(rows) && rows.length > 0;
}

async function validateHistoricalUniversalBooking020Schema(
    query,
    tablePrefix
) {

    const prefix = tablePrefix || '';
    const missing = [];

    for (const suffix of UNIVERSAL_BOOKING_020_REQUIRED_TABLES) {

        const tableName = `${prefix}${suffix}`;

        if (!(await bookingTableExists(query, tableName))) {
            missing.push(tableName);
        }
    }

    for (const [suffix, column] of UNIVERSAL_BOOKING_020_REQUIRED_COLUMNS) {

        const tableName = `${prefix}${suffix}`;

        if (!(await bookingColumnExists(query, tableName, column))) {
            missing.push(`${tableName}.${column}`);
        }
    }

    const packagesTable = `${prefix}packages`;

    // Original 020 always altered packages, so a recorded original
    // checksum is valid only when that package schema is present.
    if (!(await bookingTableExists(query, packagesTable))) {
        missing.push(packagesTable);
    } else {

        for (const column of UNIVERSAL_BOOKING_020_PACKAGE_COLUMNS) {

            if (!(await bookingColumnExists(query, packagesTable, column))) {
                missing.push(`${packagesTable}.${column}`);
            }
        }

        const packageItems = `${prefix}package_items`;

        if (!(await bookingTableExists(query, packageItems))) {
            missing.push(packageItems);
        }
    }

    return {
        valid: missing.length === 0,
        missing
    };
}

async function acceptHistoricalMigrationChecksum({
    query,
    moduleName,
    file,
    previousChecksum,
    tablePrefix
}) {

    if (moduleName !== 'universal-booking') {
        return { accepted: false };
    }

    if (file.id !== UNIVERSAL_BOOKING_020_ID) {
        return { accepted: false };
    }

    if (file.checksum !== UNIVERSAL_BOOKING_020_CURRENT_CHECKSUM) {
        return { accepted: false };
    }

    if (!UNIVERSAL_BOOKING_020_HISTORICAL_CHECKSUMS.has(previousChecksum)) {
        return { accepted: false };
    }

    const schema = await validateHistoricalUniversalBooking020Schema(
        query,
        tablePrefix
    );

    if (!schema.valid) {
        return {
            accepted: false,
            reason:
                `Checksum mismatch for ${file.name}. ` +
                'Historical checksum was recognized, but the ' +
                'affected schema is incomplete: ' +
                schema.missing.join(', ') +
                '. Refusing to modify an already applied migration.'
        };
    }

    return {
        accepted: true,
        warning:
            `Accepted verified historical checksum for ${file.name} ` +
            'after schema validation. The stored migration checksum ' +
            'was left unchanged.'
    };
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

/**
 * Quote- and comment-aware SQL splitter. Semicolons inside strings
 * or comments stay intact, including PREPARE/EXECUTE batches that
 * Universal Booking migrations write on a single line.
 */
function splitSqlStatements(content) {

    const statements = [];
    let current = '';
    let i = 0;
    const sql = String(content || '');
    const len = sql.length;
    let inSingle = false;
    let inDouble = false;
    let inBacktick = false;
    let inLineComment = false;
    let inBlockComment = false;

    while (i < len) {
        const ch = sql[i];
        const next = i + 1 < len ? sql[i + 1] : '';

        if (inLineComment) {
            if (ch === '\n') {
                inLineComment = false;
                current += '\n';
            }
            i += 1;
            continue;
        }

        if (inBlockComment) {
            if (ch === '*' && next === '/') {
                inBlockComment = false;
                i += 2;
            } else {
                i += 1;
            }
            continue;
        }

        if (inSingle) {
            current += ch;
            if (ch === '\\' && next) {
                current += next;
                i += 2;
                continue;
            }
            if (ch === "'" && next === "'") {
                current += next;
                i += 2;
                continue;
            }
            if (ch === "'") {
                inSingle = false;
            }
            i += 1;
            continue;
        }

        if (inDouble) {
            current += ch;
            if (ch === '\\' && next) {
                current += next;
                i += 2;
                continue;
            }
            if (ch === '"' && next === '"') {
                current += next;
                i += 2;
                continue;
            }
            if (ch === '"') {
                inDouble = false;
            }
            i += 1;
            continue;
        }

        if (inBacktick) {
            current += ch;
            if (ch === '`' && next === '`') {
                current += next;
                i += 2;
                continue;
            }
            if (ch === '`') {
                inBacktick = false;
            }
            i += 1;
            continue;
        }

        if (
            ch === '-' &&
            next === '-' &&
            (i + 2 >= len || /\s/.test(sql[i + 2]))
        ) {
            inLineComment = true;
            i += 2;
            continue;
        }

        if (ch === '#') {
            inLineComment = true;
            i += 1;
            continue;
        }

        if (ch === '/' && next === '*') {
            inBlockComment = true;
            i += 2;
            continue;
        }

        if (ch === "'") {
            inSingle = true;
            current += ch;
            i += 1;
            continue;
        }

        if (ch === '"') {
            inDouble = true;
            current += ch;
            i += 1;
            continue;
        }

        if (ch === '`') {
            inBacktick = true;
            current += ch;
            i += 1;
            continue;
        }

        if (ch === ';') {
            const trimmed = current.trim();
            if (trimmed.length > 0) {
                statements.push(trimmed);
            }
            current = '';
            i += 1;
            continue;
        }

        current += ch;
        i += 1;
    }

    const tail = current.trim();
    if (tail.length > 0) {
        statements.push(tail);
    }

    return statements;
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
const BOOKING_TABLE_PREFIX_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,24}$/;

const ADVANCED_SCHEMA_MODULES = new Set(['auth-advanced']);

// Prefixed booking tables do not share or inspect host `users`.
const INDEPENDENT_SCHEMA_MODULES = new Set(['universal-booking']);

/**
 * Resolves the table prefix: explicit option, then
 * AUTH_TABLE_PREFIX, then an empty prefix.
 */
function prefixPatternForModule(moduleName) {
    return INDEPENDENT_SCHEMA_MODULES.has(moduleName)
        ? BOOKING_TABLE_PREFIX_PATTERN
        : TABLE_PREFIX_PATTERN;
}

function resolveTablePrefix(tablePrefix, moduleName = null) {

    const value =
        tablePrefix != null
            ? tablePrefix
            : (
                INDEPENDENT_SCHEMA_MODULES.has(moduleName)
                    ? (process.env.BOOKING_TABLE_PREFIX ?? 'booking_')
                    : (process.env.AUTH_TABLE_PREFIX ?? '')
            );

    const pattern = prefixPatternForModule(moduleName);

    if (
        typeof value !== 'string' ||
        !pattern.test(value)
    ) {
        throw new Error(
            INDEPENDENT_SCHEMA_MODULES.has(moduleName)
                ? 'Invalid table prefix. Use 1-25 letters, digits, or underscores, starting with a letter.'
                : 'Invalid table prefix. Use up to 32 letters, digits, or underscores.'
        );
    }

    return value;
}

/**
 * Substitutes {{PREFIX}} for execution only. Checksums are always
 * computed from the original file content; migration files are
 * never rewritten.
 */
function applyTablePrefix(content, tablePrefix, moduleName = null) {

    const prefix = resolveTablePrefix(tablePrefix, moduleName);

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

    const prefix = resolveTablePrefix(tablePrefix, moduleName);

    if (INDEPENDENT_SCHEMA_MODULES.has(moduleName)) {
        return {
            compatible: true,
            schemaFamily: 'independent',
            tablePrefix: prefix,
            warnings: []
        };
    }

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

    const resolvedPrefix = resolveTablePrefix(tablePrefix, moduleName);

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

            const historical = await acceptHistoricalMigrationChecksum({
                query,
                moduleName,
                file,
                previousChecksum: previous,
                tablePrefix: resolvedPrefix
            });

            if (!historical.accepted) {
                blockers.push(
                    historical.reason ||
                    (
                        `Checksum mismatch for ${file.name}. ` +
                        'Refusing to modify an already applied migration.'
                    )
                );
            } else if (historical.warning) {
                if (!Array.isArray(compatibility.warnings)) {
                    compatibility.warnings = [];
                }
                compatibility.warnings.push(historical.warning);
            }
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
                plan.tablePrefix,
                moduleName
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
    splitSqlStatements,
    TABLE_PREFIX_PLACEHOLDER,
    TRACKING_TABLE,
    UNIVERSAL_BOOKING_020_ID,
    UNIVERSAL_BOOKING_020_CURRENT_CHECKSUM,
    UNIVERSAL_BOOKING_020_HISTORICAL_CHECKSUMS
};
