const fs = require('node:fs');
const path = require('node:path');

function readTextFile(file) {

    const stat = fs.lstatSync(file);

    if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error(`Unsafe file: ${file}`);
    }

    return fs.readFileSync(file, 'utf8');
}

function detectModuleSystem(source, backendDir) {

    if (
        /^\s*import\s+/m.test(source) ||
        /export\s+(default|\{|async|function|const|class)/.test(
            source
        )
    ) {
        return 'esm';
    }

    if (
        /require\s*\(/.test(source) ||
        /module\.exports/.test(source)
    ) {
        return 'cjs';
    }

    try {

        const pkg = JSON.parse(
            fs.readFileSync(
                path.join(backendDir, 'package.json'),
                'utf8'
            )
        );

        return pkg.type === 'module' ? 'esm' : 'cjs';
    } catch {
        return 'cjs';
    }
}

function hasJsonParser(source) {
    return /express\.json\s*\(|bodyParser\.json\s*\(/.test(
        source
    );
}

function hasRouteMount(source, routePrefix) {

    const escaped = routePrefix.replace(
        /[.*+?^${}()|[\]\\]/g,
        '\\$&'
    );

    return new RegExp(
        `\\.(?:use|get|post|put|delete)\\(\\s*['"]${escaped}['"]`
    ).test(source);
}

function hasDatabaseHandle(source) {
    return /\b(?:const|let|var)\s+(?:db|pool|connection|database)\b/.test(
        source
    ) ||
        /\bcreatePool\s*\(/.test(source) ||
        /\bcreateConnection\s*\(/.test(source);
}

function databaseHandleName(source) {

    const match = source.match(
        /\b(?:const|let|var)\s+(db|pool|connection|database)\b/
    );

    return match?.[1] || 'db';
}

function insertAfterRequiresOrImports(
    source,
    statement,
    moduleSystem
) {

    if (source.includes(statement.trim())) {
        return {
            source,
            changed: false
        };
    }

    const lines = source.split(/\r?\n/);
    let last = -1;

    for (let i = 0; i < lines.length; i++) {

        const line = lines[i];

        if (moduleSystem === 'esm') {

            if (/^\s*import\s/.test(line)) {
                last = i;
            }

        } else if (
            /^\s*(?:const|let|var).*=\s*require\s*\(/.test(
                line
            ) ||
            /^\s*require\s*\(/.test(line)
        ) {
            last = i;
        }
    }

    if (last === -1) {
        return {
            source: `${statement}\n${source}`,
            changed: true
        };
    }

    lines.splice(last + 1, 0, statement);

    return {
        source: lines.join('\n'),
        changed: true
    };
}

function buildMysqlBootstrap(moduleSystem) {

    if (moduleSystem === 'esm') {

        return [
            "import mysql from 'mysql2';",
            '',
            'const db = mysql.createConnection({',
            '    host: process.env.DB_HOST,',
            '    user: process.env.DB_USER,',
            "    password: process.env.DB_PASSWORD || '',",
            '    database: process.env.DB_NAME,',
            '    port: Number(process.env.DB_PORT || 3306)',
            '});'
        ].join('\n');
    }

    return [
        "const mysql = require('mysql2');",
        '',
        'const db = mysql.createConnection({',
        '    host: process.env.DB_HOST,',
        '    user: process.env.DB_USER,',
        "    password: process.env.DB_PASSWORD || '',",
        '    database: process.env.DB_NAME,',
        '    port: Number(process.env.DB_PORT || 3306)',
        '});'
    ].join('\n');
}

function findCatchAllNotFoundIndex(source) {

    const pattern =
        /\napp\.use\(\s*\(\s*[_a-zA-Z][\w]*\s*,\s*res\b[\s\S]*?status\(\s*404\s*\)/;

    const match = source.match(pattern);

    if (match && match.index !== undefined) {
        return match.index + 1;
    }

    return -1;
}

function extractListenCall(source) {

    const start = source.search(/\bapp\.listen\s*\(/);

    if (start < 0) {
        return null;
    }

    let index = source.indexOf('(', start);
    let depth = 0;
    let end = -1;

    for (; index < source.length; index++) {

        const char = source[index];

        if (char === '(') {
            depth += 1;
        } else if (char === ')') {
            depth -= 1;

            if (depth === 0) {
                end = index;
                break;
            }
        }
    }

    if (end < 0) {
        return null;
    }

    let close = end + 1;

    while (
        close < source.length &&
        /\s/.test(source[close])
    ) {
        close += 1;
    }

    if (source[close] === ';') {
        close += 1;
    }

    return {
        start,
        end: close,
        text: source.slice(start, close)
    };
}

function ensureBackendMount(
    source,
    {
        backendDir = null,
        signupEnabled = true
    } = {}
) {

    if (
        /mountAuthModule\s*\(/.test(source) ||
        /__aibitMountAuth\s*\(/.test(source)
    ) {
        return {
            source,
            changed: false,
            complete: true
        };
    }

    const moduleSystem = detectModuleSystem(
        source,
        backendDir
    );

    let updated = source;
    let changed = false;
    const notes = [];

    if (moduleSystem === 'esm') {

        const importResult =
            insertAfterRequiresOrImports(
                updated,
                "import { mountAuthModule } from './modules/auth/index.js';",
                'esm'
            );

        updated = importResult.source;
        changed = changed || importResult.changed;
    }

    if (hasRouteMount(updated, '/auth')) {
        return {
            source: updated,
            changed,
            complete: false,
            conflicts: [
                'Existing /auth route mount detected. Resolve manually before automatic mounting.'
            ]
        };
    }

    if (!hasDatabaseHandle(updated)) {

        const bootstrap = buildMysqlBootstrap(
            moduleSystem
        );

        const insert = insertAfterRequiresOrImports(
            updated,
            bootstrap,
            moduleSystem
        );

        updated = insert.source;
        changed = true;
        notes.push(
            'Inserted mysql2 connection bootstrap from environment variables.'
        );
    }

    const databaseName = databaseHandleName(updated);
    const featuresLiteral =
        `{ signup: ${signupEnabled ? 'true' : 'false'} }`;

    const notFoundIndex =
        findCatchAllNotFoundIndex(updated);

    if (moduleSystem === 'esm') {

        const mountBlock = `

const auth = mountAuthModule(app, {
    database: ${databaseName},
    sessionSecret: process.env.SESSION_SECRET,
    routePrefix: '/auth',
    features: ${featuresLiteral}
});
`;

        if (notFoundIndex >= 0) {

            updated =
                updated.slice(0, notFoundIndex) +
                mountBlock +
                '\n' +
                updated.slice(notFoundIndex);

        } else if (/\bapp\.listen\s*\(/.test(updated)) {

            updated = updated.replace(
                /\bapp\.listen\s*\(/,
                `${mountBlock}\napp.listen(`
            );

        } else {

            return {
                source: updated,
                changed,
                complete: false,
                instructions: [
                    'Call mountAuthModule(app, { database: db, features }) after the Express app and MySQL connection are created, and before catch-all 404 middleware.'
                ]
            };
        }

        return {
            source: updated,
            changed: true,
            complete: true,
            notes: [
                ...notes,
                ...(hasJsonParser(updated)
                    ? ['Existing JSON parser preserved']
                    : [
                        'Ensure express.json() is registered before auth routes if not already present.'
                    ])
            ]
        };
    }

    // CommonJS servers load the ESM auth module through dynamic import.
    const helper = `
async function __aibitMountAuth() {
    const { mountAuthModule } = await import('./modules/auth/index.js');

    return mountAuthModule(app, {
        database: ${databaseName},
        sessionSecret: process.env.SESSION_SECRET,
        routePrefix: '/auth',
        features: ${featuresLiteral}
    });
}
`;

    if (notFoundIndex >= 0) {
        updated =
            updated.slice(0, notFoundIndex) +
            helper +
            '\n' +
            updated.slice(notFoundIndex);
    } else {
        const listen = extractListenCall(updated);

        if (!listen) {
            return {
                source: updated,
                changed,
                complete: false,
                instructions: [
                    'Add an async bootstrap that dynamically imports ./modules/auth/index.js and calls mountAuthModule before app.listen().'
                ]
            };
        }

        updated =
            updated.slice(0, listen.start) +
            helper +
            '\n' +
            updated.slice(listen.start);
    }

    const listen = extractListenCall(updated);

    if (!listen) {
        return {
            source: updated,
            changed: true,
            complete: false,
            instructions: [
                'Could not rewrite app.listen for CommonJS auth bootstrap. Mount authentication manually with dynamic import().'
            ]
        };
    }

    const bootstrap =
        `\nasync function __aibitStart() {\n` +
        '    await __aibitMountAuth();\n' +
        `    ${listen.text}\n` +
        '}\n\n' +
        '__aibitStart().catch((error) => {\n' +
        '    console.error(error);\n' +
        '    process.exit(1);\n' +
        '});\n';

    updated =
        updated.slice(0, listen.start) +
        bootstrap +
        updated.slice(listen.end);

    return {
        source: updated,
        changed: true,
        complete: true,
        notes: [
            ...notes,
            'CommonJS entry uses dynamic import() for the ESM auth module.',
            ...(hasJsonParser(updated)
                ? ['Existing JSON parser preserved']
                : [
                    'Ensure express.json() is registered before auth routes if not already present.'
                ])
        ]
    };
}

function findBackendEntry(backendDir) {

    const names = [
        'index.js',
        'server.js',
        'src/index.js',
        'src/server.js',
        'app.js',
        'src/app.js',
        'index.ts',
        'server.ts',
        'src/index.ts',
        'src/server.ts',
        'app.ts',
        'src/app.ts'
    ];

    const found = [];

    for (const name of names) {

        const file = path.join(backendDir, name);

        if (!fs.existsSync(file)) {
            continue;
        }

        const stat = fs.lstatSync(file);

        if (stat.isSymbolicLink() || !stat.isFile()) {
            continue;
        }

        found.push(file);
    }

    return {
        serverFile: found[0] || null,
        ambiguous: found.length > 1,
        candidates: found
    };
}

module.exports = {
    ensureBackendMount,
    findBackendEntry,
    detectModuleSystem,
    hasDatabaseHandle,
    hasRouteMount,
    hasJsonParser,
    readTextFile
};
