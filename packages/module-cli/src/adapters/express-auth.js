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

function resolveAuthModuleSpecifier({
    backendDir,
    entryFile,
    moduleDestination = 'modules/auth'
} = {}) {

    if (!backendDir || !entryFile) {
        return './modules/auth/index.js';
    }

    const entryDir = path.dirname(
        path.resolve(entryFile)
    );

    const moduleFile = path.resolve(
        backendDir,
        moduleDestination,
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

function buildAuthFeaturesLiteral({
    signupEnabled = true,
    rememberMeEnabled = false
} = {}) {

    return (
        `{ signup: ${signupEnabled ? 'true' : 'false'}, ` +
        `'remember-me': ${rememberMeEnabled ? 'true' : 'false'} }`
    );
}

function extractSignupFeature(source, fallback = true) {

    const match = source.match(
        /features\s*:\s*\{[^}]*\bsignup\s*:\s*(true|false)/
    );

    if (!match) {
        return fallback;
    }

    return match[1] === 'true';
}

function extractRememberMeFeature(
    source,
    fallback = false
) {

    const match = source.match(
        /features\s*:\s*\{[^}]*['"]remember-me['"]\s*:\s*(true|false)/
    );

    if (!match) {
        return fallback;
    }

    return match[1] === 'true';
}

function syncBackendFeatureFlags(
    source,
    {
        signupEnabled = true,
        rememberMeEnabled = false
    } = {}
) {

    const desired = buildAuthFeaturesLiteral({
        signupEnabled,
        rememberMeEnabled
    });

    const pattern =
        /features\s*:\s*\{[^}]*\bsignup\s*:\s*(true|false)[^}]*\}/;

    if (!pattern.test(source)) {
        return {
            source,
            changed: false,
            signupEnabled,
            rememberMeEnabled
        };
    }

    const updated = source.replace(
        pattern,
        `features: ${desired}`
    );

    return {
        source: updated,
        changed: updated !== source,
        signupEnabled,
        rememberMeEnabled
    };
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

function scanBalancedCall(source, openParenIndex) {

    if (source[openParenIndex] !== '(') {
        return null;
    }

    let parenDepth = 0;
    let braceDepth = 0;
    let bracketDepth = 0;
    let quote = null;
    let escaped = false;
    let templateExprDepth = 0;

    for (let i = openParenIndex; i < source.length; i++) {

        const char = source[i];
        const next = source[i + 1];

        if (quote === '`') {

            if (escaped) {
                escaped = false;
                continue;
            }

            if (char === '\\') {
                escaped = true;
                continue;
            }

            if (char === '`' && templateExprDepth === 0) {
                quote = null;
                continue;
            }

            if (char === '$' && next === '{') {
                templateExprDepth += 1;
                i += 1;
                continue;
            }

            if (char === '}' && templateExprDepth > 0) {
                templateExprDepth -= 1;
                continue;
            }

            if (templateExprDepth === 0) {
                continue;
            }
        }

        if (quote === '"' || quote === "'") {

            if (escaped) {
                escaped = false;
                continue;
            }

            if (char === '\\') {
                escaped = true;
                continue;
            }

            if (char === quote) {
                quote = null;
            }

            continue;
        }

        if (quote === null) {

            if (char === '"' || char === "'" || char === '`') {
                quote = char;
                continue;
            }

            if (char === '(') {
                parenDepth += 1;
            } else if (char === ')') {
                parenDepth -= 1;

                if (
                    parenDepth === 0 &&
                    braceDepth === 0 &&
                    bracketDepth === 0
                ) {

                    let end = i + 1;

                    while (
                        end < source.length &&
                        /\s/.test(source[end])
                    ) {
                        end += 1;
                    }

                    if (source[end] === ';') {
                        end += 1;
                    }

                    return { end };
                }

            } else if (char === '{') {
                braceDepth += 1;
            } else if (char === '}') {
                braceDepth -= 1;
            } else if (char === '[') {
                bracketDepth += 1;
            } else if (char === ']') {
                bracketDepth -= 1;
            }
        } else if (quote === '`' && templateExprDepth > 0) {

            if (char === '{') {
                braceDepth += 1;
            } else if (char === '}') {
                if (braceDepth > 0) {
                    braceDepth -= 1;
                }
            } else if (char === '(') {
                parenDepth += 1;
            } else if (char === ')') {
                parenDepth -= 1;
            }
        }
    }

    return null;
}

function findCatchAllNotFoundMatch(source) {

    const starter =
        /\n?app\.use\(\s*\(\s*[_a-zA-Z][\w]*\s*,\s*[_a-zA-Z][\w]*\b/;

    let searchFrom = 0;

    while (searchFrom < source.length) {

        const slice = source.slice(searchFrom);
        const header = slice.match(starter);

        if (!header || header.index === undefined) {
            return null;
        }

        const absoluteIndex = searchFrom + header.index;
        const useIndex = source.indexOf(
            'app.use',
            absoluteIndex
        );

        if (useIndex < 0) {
            return null;
        }

        const openParen = source.indexOf('(', useIndex);

        if (openParen < 0) {
            return null;
        }

        const balanced = scanBalancedCall(
            source,
            openParen
        );

        if (!balanced) {
            searchFrom = absoluteIndex + header[0].length;
            continue;
        }

        const text = source.slice(
            absoluteIndex,
            balanced.end
        );

        if (/status\(\s*404\s*\)/.test(text)) {
            return {
                index: absoluteIndex,
                text,
                end: balanced.end
            };
        }

        searchFrom = balanced.end;
    }

    return null;
}

function findCatchAllNotFoundIndex(source) {

    const match = findCatchAllNotFoundMatch(source);
    return match ? match.index : -1;
}

function findFunctionBodyRange(source, functionName) {

    const header = new RegExp(
        `async\\s+function\\s+${functionName}\\s*\\(`
    );

    const headerMatch = source.match(header);

    if (!headerMatch || headerMatch.index === undefined) {
        return null;
    }

    const braceStart = source.indexOf(
        '{',
        headerMatch.index
    );

    if (braceStart < 0) {
        return null;
    }

    let depth = 0;

    for (let i = braceStart; i < source.length; i++) {

        const char = source[i];

        if (char === '{') {
            depth += 1;
        } else if (char === '}') {
            depth -= 1;

            if (depth === 0) {
                return {
                    start: braceStart + 1,
                    end: i,
                    headerStart: headerMatch.index,
                    headerEnd: braceStart
                };
            }
        }
    }

    return null;
}

function isCatchAllRegisteredBeforeAuthMount(source) {

    const catchAll = findCatchAllNotFoundMatch(source);

    if (!catchAll) {
        return false;
    }

    const startRange = findFunctionBodyRange(
        source,
        '__aibitStart'
    );

    if (startRange) {

        const insideStart =
            catchAll.index >= startRange.start &&
            catchAll.index < startRange.end;

        if (insideStart) {

            const mountCall = source
                .slice(startRange.start, startRange.end)
                .search(/await\s+__aibitMountAuth\s*\(/);

            const localCatchAll =
                catchAll.index - startRange.start;

            return (
                mountCall >= 0 &&
                localCatchAll < mountCall
            );
        }

        // Top-level catch-all runs at module load, before
        // the async start bootstrap mounts authentication.
        return true;
    }

    const mountIdx = source.search(
        /\bmountAuthModule\s*\(/
    );

    if (mountIdx < 0) {
        return false;
    }

    return catchAll.index < mountIdx;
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

function replaceAuthImportSpecifiers(source, specifier) {

    let updated = source;
    let changed = false;

    const patterns = [
        {
            regex: /from\s+(['"])(\.\/|\.\.\/)[^'"]*modules\/auth\/index\.js\1/g,
            replace: `from $1${specifier}$1`
        },
        {
            regex: /import\(\s*(['"])(\.\/|\.\.\/)[^'"]*modules\/auth\/index\.js\1\s*\)/g,
            replace: `import($1${specifier}$1)`
        }
    ];

    for (const item of patterns) {

        const next = updated.replace(
            item.regex,
            item.replace
        );

        if (next !== updated) {
            updated = next;
            changed = true;
        }
    }

    return {
        source: updated,
        changed
    };
}

function moveCatchAllAfterAuthMount(source) {

    const catchAll = findCatchAllNotFoundMatch(source);

    if (!catchAll) {
        return {
            source,
            changed: false
        };
    }

    if (!isCatchAllRegisteredBeforeAuthMount(source)) {
        return {
            source,
            changed: false
        };
    }

    let updated =
        source.slice(0, catchAll.index) +
        source.slice(catchAll.end);

    updated = updated.replace(/\n{3,}/g, '\n\n');

    const startRange = findFunctionBodyRange(
        updated,
        '__aibitStart'
    );

    const catchAllBlock = catchAll.text.replace(
        /^\n+/,
        '\n'
    ).replace(/\n+$/, '\n');

    if (startRange) {

        const body = updated.slice(
            startRange.start,
            startRange.end
        );

        const mountMatch = body.match(
            /await\s+__aibitMountAuth\s*\(\s*\)\s*;?/
        );

        if (mountMatch && mountMatch.index !== undefined) {

            const insertAt =
                startRange.start +
                mountMatch.index +
                mountMatch[0].length;

            updated =
                updated.slice(0, insertAt) +
                '\n' +
                catchAllBlock +
                updated.slice(insertAt);

            return {
                source: updated,
                changed: true
            };
        }

        updated =
            updated.slice(0, startRange.start) +
            '\n' +
            catchAllBlock +
            updated.slice(startRange.start);

        return {
            source: updated,
            changed: true
        };
    }

    // ESM: place catch-all after the sync mountAuthModule call.
    const mountMatch = updated.match(
        /\b(?:const|let|var)\s+\w+\s*=\s*mountAuthModule\s*\([\s\S]*?\)\s*;?/
    );

    if (mountMatch && mountMatch.index !== undefined) {

        const insertAt =
            mountMatch.index + mountMatch[0].length;

        updated =
            updated.slice(0, insertAt) +
            '\n' +
            catchAllBlock +
            updated.slice(insertAt);

        return {
            source: updated,
            changed: true
        };
    }

    return {
        source,
        changed: false,
        instructions: [
            'Move catch-all 404 middleware so it runs after mountAuthModule / __aibitMountAuth.'
        ]
    };
}

function repairExistingBackendMount(
    source,
    {
        authSpecifier,
        notes,
        signupEnabled = true,
        rememberMeEnabled = false
    }
) {

    let updated = source;
    let changed = false;
    const localNotes = [...notes];

    const importFix = replaceAuthImportSpecifiers(
        updated,
        authSpecifier
    );

    updated = importFix.source;
    changed = changed || importFix.changed;

    if (importFix.changed) {
        localNotes.push(
            `Corrected authentication import path to ${authSpecifier}`
        );
    }

    // Selected features are authoritative over previously
    // generated mount literals (e.g. signup / remember-me).
    const featureFix = syncBackendFeatureFlags(
        updated,
        {
            signupEnabled,
            rememberMeEnabled
        }
    );

    updated = featureFix.source;
    changed = changed || featureFix.changed;

    if (featureFix.changed) {
        localNotes.push(
            'Updated authentication feature flags ' +
            `(signup=${signupEnabled}, remember-me=${rememberMeEnabled}).`
        );
    }

    const orderFix = moveCatchAllAfterAuthMount(updated);

    if (orderFix.instructions) {
        return {
            source: updated,
            changed,
            complete: false,
            notes: localNotes,
            instructions: orderFix.instructions
        };
    }

    updated = orderFix.source;
    changed = changed || orderFix.changed;

    if (orderFix.changed) {
        localNotes.push(
            'Moved catch-all 404 middleware after authentication mount.'
        );
    }

    return {
        source: updated,
        changed,
        complete: true,
        notes: localNotes
    };
}

function ensureBackendMount(
    source,
    {
        backendDir = null,
        entryFile = null,
        moduleDestination = 'modules/auth',
        signupEnabled = true,
        rememberMeEnabled = false
    } = {}
) {

    const authSpecifier = resolveAuthModuleSpecifier({
        backendDir,
        entryFile,
        moduleDestination
    });

    // Installation/feature selection is authoritative. Do not keep a
    // stale generated features literal after enable/disable.
    const resolvedSignup = Boolean(signupEnabled);
    const resolvedRememberMe = Boolean(rememberMeEnabled);

    const notes = [];

    if (
        /mountAuthModule\s*\(/.test(source) ||
        /__aibitMountAuth\s*\(/.test(source)
    ) {

        return repairExistingBackendMount(source, {
            authSpecifier,
            notes,
            signupEnabled: resolvedSignup,
            rememberMeEnabled: resolvedRememberMe
        });
    }

    const moduleSystem = detectModuleSystem(
        source,
        backendDir
    );

    let updated = source;
    let changed = false;

    if (moduleSystem === 'esm') {

        const importResult =
            insertAfterRequiresOrImports(
                updated,
                `import { mountAuthModule } from '${authSpecifier}';`,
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
    const featuresLiteral = buildAuthFeaturesLiteral({
        signupEnabled: resolvedSignup,
        rememberMeEnabled: resolvedRememberMe
    });

    const catchAll = findCatchAllNotFoundMatch(updated);
    let deferredCatchAll = null;

    if (catchAll) {
        deferredCatchAll = catchAll.text.replace(
            /^\n+/,
            '\n'
        ).replace(/\n+$/, '\n');

        updated =
            updated.slice(0, catchAll.index) +
            updated.slice(catchAll.end);

        updated = updated.replace(/\n{3,}/g, '\n\n');
        changed = true;
    }

    if (moduleSystem === 'esm') {

        const mountBlock = `

const auth = mountAuthModule(app, {
    database: ${databaseName},
    sessionSecret: process.env.SESSION_SECRET,
    routePrefix: '/auth',
    features: ${featuresLiteral}
});
`;

        if (/\bapp\.listen\s*\(/.test(updated)) {

            updated = updated.replace(
                /\bapp\.listen\s*\(/,
                `${mountBlock}\n` +
                (
                    deferredCatchAll
                        ? `${deferredCatchAll}\n`
                        : ''
                ) +
                'app.listen('
            );

        } else if (deferredCatchAll) {

            updated += `${mountBlock}\n${deferredCatchAll}`;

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
    const { mountAuthModule } = await import('${authSpecifier}');

    return mountAuthModule(app, {
        database: ${databaseName},
        sessionSecret: process.env.SESSION_SECRET,
        routePrefix: '/auth',
        features: ${featuresLiteral}
    });
}
`;

    const listen = extractListenCall(updated);

    if (!listen) {
        return {
            source: updated,
            changed,
            complete: false,
            instructions: [
                `Add an async bootstrap that dynamically imports ${authSpecifier} and calls mountAuthModule before app.listen().`
            ]
        };
    }

    const bootstrap =
        `${helper}\n` +
        `async function __aibitStart() {\n` +
        '    await __aibitMountAuth();\n' +
        (
            deferredCatchAll
                ? `${deferredCatchAll}`
                : ''
        ) +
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
            `CommonJS entry uses dynamic import() for ${authSpecifier}.`,
            ...(deferredCatchAll
                ? [
                    'Catch-all 404 middleware runs after authentication mount.'
                ]
                : []),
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

    try {

        const pkg = JSON.parse(
            fs.readFileSync(
                path.join(backendDir, 'package.json'),
                'utf8'
            )
        );

        if (
            typeof pkg.main === 'string' &&
            pkg.main &&
            !names.includes(pkg.main.replace(/^\.\//, ''))
        ) {
            names.unshift(pkg.main.replace(/^\.\//, ''));
        }

    } catch {
        // ignore missing package.json
    }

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
    readTextFile,
    resolveAuthModuleSpecifier,
    findCatchAllNotFoundMatch,
    insertAfterRequiresOrImports,
    extractListenCall,
    scanBalancedCall,
    isCatchAllRegisteredBeforeAuthMount,
    replaceAuthImportSpecifiers,
    moveCatchAllAfterAuthMount,
    extractSignupFeature,
    extractRememberMeFeature,
    buildAuthFeaturesLiteral,
    syncBackendFeatureFlags
};
