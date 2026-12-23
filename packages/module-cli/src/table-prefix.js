const fs = require('node:fs');
const path = require('node:path');

/**
 * Table prefix resolution for modules whose manifest declares
 * `migrations.tablePrefix` (currently auth-advanced).
 *
 * Effective prefix precedence (first valid value wins):
 *   1. explicit value (CLI --table-prefix)
 *   2. prefix persisted in installation.json (`migrations.tablePrefix`)
 *   3. process environment (AUTH_TABLE_PREFIX)
 *   4. backend .env file (AUTH_TABLE_PREFIX)
 *   5. manifest default (`auth_`)
 *
 * An empty string is a valid prefix (explicitly "no prefix").
 */

// Must match auth-advanced runtime validateConfig TABLE_PREFIX_REGEX.
const TABLE_PREFIX_PATTERN = /^[A-Za-z0-9_]{0,20}$/;

function isValidTablePrefix(value) {
    return typeof value === 'string' &&
        TABLE_PREFIX_PATTERN.test(value);
}

function getTablePrefixConfig(manifest) {

    const config = manifest?.migrations?.tablePrefix;

    if (!config || typeof config !== 'object') {
        return null;
    }

    return {
        envVar: config.envVar || 'AUTH_TABLE_PREFIX',
        default: typeof config.default === 'string'
            ? config.default
            : '',
        placeholder: config.placeholder || '{{PREFIX}}'
    };
}

function readBackendEnvValue(backendDir, envName) {

    if (!backendDir) {
        return undefined;
    }

    try {

        const envFile = path.join(backendDir, '.env');

        if (!fs.existsSync(envFile)) {
            return undefined;
        }

        return require('./environment')
            .parseEnv(fs.readFileSync(envFile, 'utf8'))[envName];

    } catch (_error) {
        return undefined;
    }
}

function readRecordedTablePrefix(record) {

    const value = record?.migrations?.tablePrefix;

    return isValidTablePrefix(value) ? value : null;
}

/**
 * Reads the module's installation.json (tolerant: returns null when
 * the module is not installed or the record is unreadable).
 */
function readRawInstallationRecord(project, moduleName) {

    try {

        const frontendDir =
            project?.frontendDir ||
            project?.frontend?.directory;

        if (!frontendDir) {
            return null;
        }

        const recordFile = path.join(
            fs.realpathSync(frontendDir),
            'aibit-integration',
            moduleName,
            'installation.json'
        );

        if (!fs.existsSync(recordFile)) {
            return null;
        }

        return JSON.parse(fs.readFileSync(recordFile, 'utf8'));

    } catch (_error) {
        return null;
    }
}

/**
 * Reads the recorded prefix straight from the module's
 * installation.json without requiring a fully detected project.
 */
function readRecordedTablePrefixFromProject(
    project,
    moduleName
) {
    return readRecordedTablePrefix(
        readRawInstallationRecord(project, moduleName)
    );
}

function resolveEffectiveTablePrefix({
    explicit = null,
    record = null,
    recordedPrefix = null,
    manifest = null,
    backendDir = null,
    env = process.env
} = {}) {

    if (explicit != null && isValidTablePrefix(String(explicit))) {
        return { value: String(explicit), source: 'cli' };
    }

    const recorded =
        recordedPrefix != null
            ? (isValidTablePrefix(recordedPrefix) ? recordedPrefix : null)
            : readRecordedTablePrefix(record);

    if (recorded != null) {
        return { value: recorded, source: 'installation' };
    }

    const config = getTablePrefixConfig(manifest) || {
        envVar: 'AUTH_TABLE_PREFIX',
        default: 'auth_'
    };

    const fromProcess = env?.[config.envVar];

    if (isValidTablePrefix(fromProcess)) {
        return { value: fromProcess, source: 'environment' };
    }

    const fromEnvFile = readBackendEnvValue(
        backendDir,
        config.envVar
    );

    if (isValidTablePrefix(fromEnvFile)) {
        return { value: fromEnvFile, source: 'env-file' };
    }

    return { value: config.default, source: 'default' };
}

module.exports = {
    TABLE_PREFIX_PATTERN,
    isValidTablePrefix,
    getTablePrefixConfig,
    readBackendEnvValue,
    readRecordedTablePrefix,
    readRawInstallationRecord,
    readRecordedTablePrefixFromProject,
    resolveEffectiveTablePrefix
};
