const {
    detectModuleSystem,
    hasJsonParser,
    hasRouteMount,
    findCatchAllNotFoundMatch,
    insertAfterRequiresOrImports,
    extractListenCall,
    resolveAuthModuleSpecifier
} = require('./express-auth');

const { isValidTablePrefix } = require('../table-prefix');

/*
 * Express adapter for the `auth-advanced` module.
 *
 * Differences from the basic `auth` adapter:
 *  - mounts createAuthModule({ pool, config }) from modules/auth-advanced
 *  - needs a mysql2/promise pool (reused from the host when one exists)
 *  - passes the installed feature flags
 *  - mounts the admin router only when the admin target is installed
 *  - never installs session-cookie middleware (tokens are JWT cookies)
 *
 * The generated mount lives between marker comments so reruns can
 * regenerate it (feature flags, admin toggle) without duplication.
 */

const BEGIN = '// <aibit:auth-advanced>';
const END = '// </aibit:auth-advanced>';
const DEFAULT_ROUTE_PREFIX = '/api/v1/auth';
const DEFAULT_MODULE_DESTINATION = 'modules/auth-advanced';

function regionRange(source) {

    const start = source.indexOf(BEGIN);
    const end = source.indexOf(END);

    if (start < 0 || end < start) {
        return null;
    }

    return {
        start,
        end: end + END.length
    };
}

function stripRegion(source) {

    const range = regionRange(source);

    if (!range) {
        return source;
    }

    return source.slice(0, range.start) + source.slice(range.end);
}

function detectPoolHandle(source) {

    const match = stripRegion(source).match(
        /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:[A-Za-z_$][\w$]*\.)?createPool\s*\(/
    );

    return match ? match[1] : null;
}

function detectCookieParser(source) {

    const esm = source.match(
        /import\s+([A-Za-z_$][\w$]*)\s+from\s+['"]cookie-parser['"]/
    );

    const cjs = source.match(
        /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\(\s*['"]cookie-parser['"]\s*\)/
    );

    const name = esm?.[1] || cjs?.[1] || null;

    const used = name
        ? new RegExp(`\\.use\\(\\s*${name}\\s*\\(`).test(
            stripRegion(source)
        )
        : /\bcookieParser\s*\(/.test(stripRegion(source));

    return { name, used };
}

function buildFeaturesLiteral(features = {}, indent) {

    const entries = Object.entries(features);

    if (entries.length === 0) {
        return '{}';
    }

    const pad = ' '.repeat(indent);

    return (
        '{\n' +
        entries
            .map(([id, enabled]) =>
                `${pad}    '${id}': ${enabled ? 'true' : 'false'}`
            )
            .join(',\n') +
        `\n${pad}}`
    );
}

function buildPoolExpression({
    reuseHandle,
    indent
}) {

    if (reuseHandle) {
        return (
            `typeof ${reuseHandle}.promise === 'function' ` +
            `? ${reuseHandle}.promise() : ${reuseHandle}`
        );
    }

    const pad = ' '.repeat(indent);

    return [
        'mysqlPromise.createPool({',
        `${pad}    host: process.env.DB_HOST || 'localhost',`,
        `${pad}    port: Number(process.env.DB_PORT || 3306),`,
        `${pad}    user: process.env.DB_USER,`,
        `${pad}    password: process.env.DB_PASSWORD || '',`,
        `${pad}    database: process.env.DB_NAME,`,
        `${pad}    waitForConnections: true,`,
        `${pad}    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10)`,
        `${pad}})`
    ].join('\n');
}

/**
 * A resolved prefix (installation record, then env, then manifest
 * default) is embedded literally so the runtime mount always matches
 * the prefix used for migrations. Without a resolved prefix the mount
 * falls back to AUTH_TABLE_PREFIX / 'auth_' at runtime.
 */
function buildTablePrefixExpression(tablePrefix) {

    if (isValidTablePrefix(tablePrefix)) {
        return `'${tablePrefix}'`;
    }

    return "process.env.AUTH_TABLE_PREFIX ?? 'auth_'";
}

function buildMountBody({
    indent,
    features,
    tablePrefix,
    installAdmin,
    reuseHandle,
    routePrefix,
    includeJsonParser,
    cookieParserName,
    includeCookieParser
}) {

    const pad = ' '.repeat(indent);
    const inner = `${pad}    `;

    const lines = [];

    lines.push(
        `const __aibitAuthPool = ${buildPoolExpression({ reuseHandle, indent })};`,
        '',
        'const __aibitAuth = createAuthModule({',
        `${inner}pool: __aibitAuthPool,`,
        `${inner}config: {`,
                `${inner}    ...(process.env.APP_URL || process.env.CLIENT_URL`,
        `${inner}        ? { appUrl: process.env.APP_URL || process.env.CLIENT_URL }`,
        `${inner}        : {}),`,
        `${inner}    apiPrefix: process.env.AUTH_API_PREFIX || '${routePrefix}',`,
        `${inner}    tablePrefix: ${buildTablePrefixExpression(tablePrefix)},`,
        `${inner}    corsOrigins: [`,
        `${inner}        ...(process.env.CORS_ORIGINS || '')`,
        `${inner}            .split(',')`,
        `${inner}            .map((value) => value.trim())`,
        `${inner}            .filter((value) => value && value !== '*'),`,
        `${inner}        process.env.APP_URL,`,
        `${inner}        process.env.CLIENT_URL`,
        `${inner}    ].filter(Boolean),`,
        `${inner}    cookies: {`,
        `${inner}        sameSite: process.env.COOKIE_SAMESITE || 'lax',`,
        `${inner}        secure: process.env.COOKIE_SECURE !== undefined`,
        `${inner}            ? process.env.COOKIE_SECURE !== 'false'`,
        `${inner}            : process.env.NODE_ENV === 'production'`,
        `${inner}    },`,
        `${inner}    admin: { enabled: ${installAdmin ? 'true' : 'false'} },`,
        `${inner}    features: ${buildFeaturesLiteral(features, indent + 8)}`,
        `${inner}}`,
        '});',
        '',
        "app.set('trust proxy', __aibitAuth.config.trustProxy);"
    );

    if (includeJsonParser) {
        lines.push("app.use(express.json({ limit: '1mb' }));");
    }

    if (includeCookieParser) {
        lines.push(`app.use(${cookieParserName}());`);
    }

    lines.push(
        'app.use(__aibitAuth.config.apiPrefix, __aibitAuth.customerRouter);'
    );

    if (installAdmin) {
        lines.push(
            'app.use(__aibitAuth.config.apiPrefix, __aibitAuth.adminRouter);'
        );
    }

    return lines.map(line => (line ? `${pad}${line}` : line)).join('\n');
}

function buildRegion(moduleSystem, specifier, options) {

    if (moduleSystem === 'esm') {

        return [
            BEGIN,
            buildMountBody({ ...options, indent: 0 }),
            END
        ].join('\n');
    }

    return [
        BEGIN,
        'async function __aibitMountAuthAdvanced() {',
        `    const { createAuthModule } = await import('${specifier}');`,
        '',
        buildMountBody({ ...options, indent: 4 }),
        '',
        '    return __aibitAuth;',
        '}',
        END
    ].join('\n');
}

function replaceModuleSpecifier(source, specifier) {

    return source.replace(
        /(from\s+['"])[^'"]*modules\/auth-advanced\/index\.js(['"])/g,
        `$1${specifier}$2`
    );
}

function ensureImport(source, statement, moduleSystem) {

    const result = insertAfterRequiresOrImports(
        source,
        statement,
        moduleSystem
    );

    return result;
}

function ensureBackendMount(
    source,
    {
        backendDir = null,
        entryFile = null,
        moduleDestination = DEFAULT_MODULE_DESTINATION,
        features = {},
        installAdmin = false,
        routePrefix = DEFAULT_ROUTE_PREFIX,
        tablePrefix = null
    } = {}
) {

    const specifier = backendDir && entryFile
        ? resolveAuthModuleSpecifier({
            backendDir,
            entryFile,
            moduleDestination
        })
        : `./${moduleDestination}/index.js`;

    const moduleSystem = detectModuleSystem(source, backendDir);
    const notes = [];

    const existingRegion = regionRange(source);
    const reuseHandle = detectPoolHandle(source);
    const cookieParser = detectCookieParser(source);
    const hasExpress = /\bexpress\b/.test(source);

    const includeJsonParser =
        hasExpress && !hasJsonParser(stripRegion(source));

    const cookieParserName = cookieParser.name || 'cookieParser';

    const regionOptions = {
        features,
        tablePrefix,
        installAdmin: Boolean(installAdmin),
        reuseHandle,
        routePrefix,
        includeJsonParser,
        cookieParserName,
        includeCookieParser: !cookieParser.used
    };

    const region = buildRegion(
        moduleSystem,
        specifier,
        regionOptions
    );

    let updated = source;
    let changed = false;

    // Rerun: regenerate the marked region in place.
    if (existingRegion) {

        updated =
            source.slice(0, existingRegion.start) +
            region +
            source.slice(existingRegion.end);

        if (moduleSystem === 'esm') {
            updated = replaceModuleSpecifier(updated, specifier);
        }

        changed = updated !== source;

        return {
            source: updated,
            changed,
            complete: true,
            notes: changed
                ? ['Updated auth-advanced backend mount to match installed features.']
                : []
        };
    }

    if (/\bcreateAuthModule\s*\(/.test(source)) {
        return {
            source,
            changed: false,
            complete: false,
            conflicts: [
                'Existing createAuthModule() call detected without AiBit markers. Resolve manually before automatic mounting.'
            ]
        };
    }

    if (hasRouteMount(source, routePrefix)) {
        return {
            source,
            changed: false,
            complete: false,
            conflicts: [
                `Existing ${routePrefix} route mount detected. Resolve manually before automatic mounting.`
            ]
        };
    }

    if (/\bmountAuthModule\s*\(/.test(source)) {
        return {
            source,
            changed: false,
            complete: false,
            conflicts: [
                'Basic auth mount (mountAuthModule) detected. auth and auth-advanced cannot share a backend entry.'
            ]
        };
    }

    // Imports
    const importStatements = [];

    if (moduleSystem === 'esm') {
        importStatements.push(
            `import { createAuthModule } from '${specifier}';`
        );
    }

    if (!reuseHandle) {
        importStatements.push(
            moduleSystem === 'esm'
                ? "import mysqlPromise from 'mysql2/promise';"
                : "const mysqlPromise = require('mysql2/promise');"
        );
    }

    if (!cookieParser.name) {
        importStatements.push(
            moduleSystem === 'esm'
                ? "import cookieParser from 'cookie-parser';"
                : "const cookieParser = require('cookie-parser');"
        );
    }

    for (const statement of importStatements) {

        const inserted = ensureImport(
            updated,
            statement,
            moduleSystem
        );

        updated = inserted.source;
        changed = changed || inserted.changed;
    }

    // Catch-all 404 handlers must run after the auth mount.
    const catchAll = findCatchAllNotFoundMatch(updated);
    let deferredCatchAll = null;

    if (catchAll) {

        deferredCatchAll = catchAll.text
            .replace(/^\n+/, '\n')
            .replace(/\n+$/, '\n');

        updated =
            updated.slice(0, catchAll.index) +
            updated.slice(catchAll.end);

        updated = updated.replace(/\n{3,}/g, '\n\n');
        changed = true;
    }

    if (moduleSystem === 'esm') {

        if (/\bapp\.listen\s*\(/.test(updated)) {

            updated = updated.replace(
                /\bapp\.listen\s*\(/,
                `${region}\n\n` +
                (deferredCatchAll ? `${deferredCatchAll}\n` : '') +
                'app.listen('
            );

        } else if (deferredCatchAll) {

            updated += `\n${region}\n\n${deferredCatchAll}`;

        } else {

            return {
                source,
                changed: false,
                complete: false,
                instructions: [
                    'Call createAuthModule({ pool, config }) after the Express app is created and mount auth.customerRouter at the API prefix before catch-all 404 middleware.'
                ]
            };
        }

        notes.push(
            reuseHandle
                ? `Reusing existing database handle "${reuseHandle}".`
                : 'Created a mysql2/promise pool from DB_* environment variables.'
        );

        if (!includeJsonParser) {
            notes.push(
                hasExpress
                    ? 'Existing JSON parser preserved.'
                    : 'Ensure express.json() is registered before auth routes.'
            );
        }

        return {
            source: updated,
            changed: true,
            complete: true,
            notes
        };
    }

    // CommonJS: load the ESM module through dynamic import().
    const listen = extractListenCall(updated);

    if (!listen) {

        return {
            source,
            changed: false,
            complete: false,
            instructions: [
                `Add an async bootstrap that dynamically imports ${specifier} and calls createAuthModule before app.listen().`
            ]
        };
    }

    const bootstrap =
        `${region}\n\n` +
        'async function __aibitAdvancedStart() {\n' +
        '    await __aibitMountAuthAdvanced();\n' +
        (deferredCatchAll ? `${deferredCatchAll}` : '') +
        `    ${listen.text}\n` +
        '}\n\n' +
        '__aibitAdvancedStart().catch((error) => {\n' +
        '    console.error(error);\n' +
        '    process.exit(1);\n' +
        '});\n';

    updated =
        updated.slice(0, listen.start) +
        bootstrap +
        updated.slice(listen.end);

    notes.push(
        `CommonJS entry uses dynamic import() for ${specifier}.`,
        reuseHandle
            ? `Reusing existing database handle "${reuseHandle}".`
            : 'Created a mysql2/promise pool from DB_* environment variables.'
    );

    if (deferredCatchAll) {
        notes.push(
            'Catch-all 404 middleware runs after authentication mount.'
        );
    }

    return {
        source: updated,
        changed: true,
        complete: true,
        notes
    };
}

module.exports = {
    ensureBackendMount,
    detectPoolHandle,
    buildFeaturesLiteral,
    regionRange,
    BEGIN_MARKER: BEGIN,
    END_MARKER: END,
    DEFAULT_ROUTE_PREFIX,
    DEFAULT_MODULE_DESTINATION
};
