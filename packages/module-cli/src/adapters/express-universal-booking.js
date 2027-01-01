'use strict';

const fs = require('node:fs');
const path = require('node:path');

const BEGIN = '// <aibit:universal-booking>';
const END = '// </aibit:universal-booking>';
const DEFAULT_ROUTE_PREFIX = '/api/v1/booking';
const DEFAULT_MODULE_DESTINATION = 'modules/universal-booking';

function regionRange(source) {
    const start = source.indexOf(BEGIN);
    const end = source.indexOf(END);
    if (start < 0 || end < start) {
        return null;
    }
    return { start, end: end + END.length };
}

function stripRegion(source) {
    const range = regionRange(source);
    return range
        ? source.slice(0, range.start) + source.slice(range.end)
        : source;
}

function detectPoolHandle(source) {
    const match = stripRegion(source).match(
        /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:[A-Za-z_$][\w$]*\.)?createPool\s*\(/
    );
    return match ? match[1] : null;
}

function detectModuleSystem(source, backendDir) {
    if (/^\s*import\s+/m.test(source) || /export\s+/.test(source)) {
        return 'esm';
    }
    if (/require\s*\(/.test(source) || /module\.exports/.test(source)) {
        return 'cjs';
    }
    try {
        const pkg = JSON.parse(
            fs.readFileSync(path.join(backendDir, 'package.json'), 'utf8')
        );
        return pkg.type === 'module' ? 'esm' : 'cjs';
    } catch {
        return 'cjs';
    }
}

function featuresLiteral(features = {}, indent = 4) {
    const pad = ' '.repeat(indent);
    const entries = Object.entries(features);
    if (!entries.length) {
        return '{}';
    }
    return (
        '{\n' +
        entries
            .map(([id, enabled]) => `${pad}    '${id}': ${enabled ? 'true' : 'false'}`)
            .join(',\n') +
        `\n${pad}}`
    );
}

function poolExpression(poolHandle, indent = 4) {
    if (poolHandle) {
        return `typeof ${poolHandle}.promise === 'function' ? ${poolHandle}.promise() : ${poolHandle}`;
    }
    const pad = ' '.repeat(indent);
    return [
        'mysqlPromise.createPool({',
        `${pad}    host: process.env.MYSQL_HOST || process.env.DB_HOST || '127.0.0.1',`,
        `${pad}    port: Number(process.env.MYSQL_PORT || process.env.DB_PORT || 3306),`,
        `${pad}    user: process.env.MYSQL_USER || process.env.DB_USER,`,
        `${pad}    password: process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD || '',`,
        `${pad}    database: process.env.MYSQL_DATABASE || process.env.DB_NAME,`,
        `${pad}    timezone: 'Z'`,
        `${pad}})`
    ].join('\n');
}

function corsOriginLiteral(indent) {
    const pad = ' '.repeat(indent);
    return [
        `${pad}const bookingCorsOrigins = [`,
        `${pad}    ...(process.env.BOOKING_ALLOWED_ORIGINS || process.env.CORS_ORIGINS || '')`,
        `${pad}        .split(',')`,
        `${pad}        .map((value) => value.trim())`,
        `${pad}        .filter(Boolean),`,
        `${pad}    process.env.CLIENT_URL,`,
        `${pad}    process.env.APP_URL`,
        `${pad}].filter(Boolean);`
    ].join('\n');
}

function mountBody({
    features,
    presetKey,
    tablePrefix,
    routePrefix,
    poolHandle,
    indent,
    includeCors
}) {
    const pad = ' '.repeat(indent);
    const lines = [];
    if (includeCors) {
        lines.push(
            corsOriginLiteral(indent),
            `${pad}app.use(cors({`,
            `${pad}    origin: (origin, callback) => {`,
            `${pad}        if (!origin || bookingCorsOrigins.includes(origin)) {`,
            `${pad}            callback(null, true);`,
            `${pad}            return;`,
            `${pad}        }`,
            `${pad}        if (!bookingCorsOrigins.length && process.env.NODE_ENV !== 'production') {`,
            `${pad}            callback(null, true);`,
            `${pad}            return;`,
            `${pad}        }`,
            `${pad}        callback(null, false);`,
            `${pad}    },`,
            `${pad}    credentials: true`,
            `${pad}}));`
        );
    }
    lines.push(
        `${pad}const bookingModule = createBookingModule({`,
        `${pad}    pool: ${poolExpression(poolHandle, indent + 4)},`,
        `${pad}    tablePrefix: process.env.BOOKING_TABLE_PREFIX || '${tablePrefix}',`,
        presetKey
            ? `${pad}    presetKey: process.env.BOOKING_PRESET_KEY || '${presetKey}',`
            : `${pad}    presetKey: process.env.BOOKING_PRESET_KEY || undefined,`,
        `${pad}    features: ${featuresLiteral(features, indent + 4)},`,
        `${pad}    authAdapter: {`,
        `${pad}        getAuthenticatedUser: (req) => req.aibitUser || req.user || null,`,
        `${pad}        resolveTenantId: (req, user) => user?.tenantId || 'default',`,
        `${pad}        hasRole: (user, roles) => roles.some((role) => (user?.roles || [user?.role]).filter(Boolean).includes(role))`,
        `${pad}    }`,
        `${pad}});`,
        `${pad}app.use('${routePrefix}', bookingModule.router);`
    );
    return lines.join('\n');
}

function resolveModuleSpecifier(backendDir, entryFile) {
    if (!backendDir || !entryFile) {
        return `./${DEFAULT_MODULE_DESTINATION}/index.js`;
    }

    const entryDir = path.dirname(path.resolve(entryFile));
    const moduleFile = path.resolve(
        backendDir,
        DEFAULT_MODULE_DESTINATION,
        'index.js'
    );
    let relative = path.relative(entryDir, moduleFile)
        .split(path.sep)
        .join('/');
    if (!relative.startsWith('.')) {
        relative = `./${relative}`;
    }
    return relative;
}

function ensureBackendMount(source, options = {}) {
    const {
        backendDir,
        entryFile = null,
        features = {},
        presetKey = null,
        tablePrefix = 'booking_',
        routePrefix = DEFAULT_ROUTE_PREFIX
    } = options;

    const moduleSystem = detectModuleSystem(source, backendDir);
    const poolHandle = detectPoolHandle(source);
    const specifier = resolveModuleSpecifier(backendDir, entryFile);
    const stripped = stripRegion(source);
    const includeCors = !/\bcors\s*\(/.test(stripped);
    const hostHasCorsImport =
        /\bfrom\s+['"]cors['"]/.test(stripped) ||
        /\brequire\s*\(\s*['"]cors['"]\s*\)/.test(stripped);
    const body = mountBody({
        features,
        presetKey,
        tablePrefix,
        routePrefix,
        poolHandle,
        indent: moduleSystem === 'esm' ? 0 : 4,
        includeCors
    });

    const region = moduleSystem === 'esm'
        ? [
            BEGIN,
            `import { createBookingModule } from '${specifier}';`,
            poolHandle ? null : "import mysqlPromise from 'mysql2/promise';",
            includeCors && !hostHasCorsImport ? "import cors from 'cors';" : null,
            body,
            END
        ].filter(Boolean).join('\n')
        : [
            BEGIN,
            'async function __aibitMountUniversalBooking() {',
            `    const { createBookingModule } = await import('${specifier}');`,
            poolHandle ? null : "    const mysqlPromise = await import('mysql2/promise').then(mod => mod.default || mod);",
            includeCors && !hostHasCorsImport
                ? "    const cors = (await import('cors')).default;"
                : null,
            body,
            '}',
            END
        ].filter(Boolean).join('\n');

    let updated = stripped;
    if (!/\bexpress\.json\s*\(/.test(updated)) {
        updated = updated.replace(
            /(const|let|var)\s+app\s*=\s*express\s*\(\s*\)\s*;?/,
            match => `${match}\napp.use(express.json());`
        );
    }

    if (moduleSystem === 'cjs') {
        const listen = updated.match(/\bapp\.listen\s*\([\s\S]*?\);?/);
        if (!listen) {
            return {
                source,
                changed: false,
                complete: false,
                conflicts: [],
                instructions: [
                    'Add app.listen() or mount Universal Booking manually.'
                ]
            };
        }
        const bootstrap =
            `${region}\n\n` +
            'async function __aibitUniversalBookingStart() {\n' +
            '    await __aibitMountUniversalBooking();\n' +
            `    ${listen[0]}\n` +
            '}\n\n' +
            '__aibitUniversalBookingStart().catch((error) => {\n' +
            '    console.error(error);\n' +
            '    process.exit(1);\n' +
            '});\n';
        updated =
            updated.slice(0, listen.index) +
            bootstrap +
            updated.slice(listen.index + listen[0].length);
    } else if (/\bapp\.listen\s*\(/.test(updated)) {
        updated = updated.replace(
            /\bapp\.listen\s*\(/,
            `${region}\n\napp.listen(`
        );
    } else {
        updated = `${updated.replace(/\s*$/, '')}\n\n${region}\n`;
    }

    return {
        source: updated,
        changed: updated !== source,
        complete: true,
        conflicts: [],
        notes: []
    };
}

module.exports = {
    ensureBackendMount,
    BEGIN,
    END,
    DEFAULT_ROUTE_PREFIX
};
