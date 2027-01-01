const fs = require('node:fs');
const path = require('node:path');

const {
    classifyFrontend
} = require('./framework-detect');

const {
    applyNextAuthIntegration,
    planNextAuthIntegration
} = require('./adapters/nextjs-auth');

const {
    applyNextAuthAdvancedIntegration
} = require('./adapters/nextjs-auth-advanced');

const {
    applyViteAuthAdvancedIntegration
} = require('./adapters/vite-auth-advanced');

const expressAuth = require('./adapters/express-auth');

const expressAuthAdvanced = require('./adapters/express-auth-advanced');

const expressUniversalBooking = require('./adapters/express-universal-booking');

const {
    applyViteUniversalBookingIntegration
} = require('./adapters/vite-universal-booking');

const {
    applyNextUniversalBookingIntegration
} = require('./adapters/nextjs-universal-booking');

const viteAuthRouting = require('./adapters/vite-auth-routing');

const {
    readRawInstallationRecord,
    resolveEffectiveTablePrefix
} = require('./table-prefix');

const {
    discontinuedModuleMessage
} = require('./legacy-modules');

const INTEGRATION_MANIFEST = {
    schemaVersion: 1,
    modules: {
        'auth-advanced': {
            frontend: {
                adapters: [
                    'vite-react',
                    'nextjs-app'
                ],
                markers: {
                    moduleImport: 'modules/auth-advanced',
                    provider: 'AuthAdvancedProvider',
                    pathRouter: 'AiBitAuthAdvancedPathRouter'
                }
            },
            backend: {
                adapter: 'express-mysql',
                markers: {
                    mountImport: './modules/auth-advanced/index.js',
                    mountCall: 'createAuthModule'
                },
                routePrefix: '/api/v1/auth'
            }
        },
        'universal-booking': {
            frontend: {
                adapters: [
                    'vite-react',
                    'nextjs-app'
                ],
                markers: {
                    moduleImport: 'modules/universal-booking',
                    provider: 'UniversalBookingApp'
                }
            },
            backend: {
                adapter: 'express-mysql',
                markers: {
                    mountImport: './modules/universal-booking/index.js',
                    mountCall: 'createBookingModule'
                },
                routePrefix: '/api/v1/booking'
            }
        }
    }
};

const PROVIDER_IMPORT =
    "import { AiBitProvider } from '@aqsatahir650/practice-core-react';";

function buildAuthComponentImport(signupEnabled = true) {

    const names = signupEnabled
        ? 'Login, Register, resolveAuthConfig'
        : 'Login, resolveAuthConfig';

    return `import { ${names} } from './modules/auth';`;
}

function readTextFile(file) {

    const stat = fs.lstatSync(file);

    if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error(`Unsafe file: ${file}`);
    }

    return fs.readFileSync(file, 'utf8');
}

function findEntryCandidates(root, names) {

    const found = [];

    for (const name of names) {

        const file = path.join(root, name);

        if (!fs.existsSync(file)) {
            continue;
        }

        const stat = fs.lstatSync(file);

        if (stat.isSymbolicLink() || !stat.isFile()) {
            continue;
        }

        found.push(file);
    }

    return found;
}

function detectFrontendEntries(frontendDir) {

    const classification = classifyFrontend(
        frontendDir
    );

    const appFiles = findEntryCandidates(
        frontendDir,
        [
            'src/App.jsx',
            'src/App.js',
            'src/App.tsx',
            'App.jsx',
            'App.js',
            'App.tsx'
        ]
    );

    const mainFiles = findEntryCandidates(
        frontendDir,
        [
            'src/main.jsx',
            'src/main.js',
            'src/main.tsx',
            'main.jsx',
            'main.js',
            'main.tsx'
        ]
    );

    const viteFiles = findEntryCandidates(
        frontendDir,
        [
            'vite.config.js',
            'vite.config.mjs',
            'vite.config.ts'
        ]
    );

    return {
        framework: classification?.framework || null,
        language: classification?.language || 'javascript',
        supported: Boolean(classification?.supported),
        nextRouter: classification?.nextRouter || null,
        classification,
        appFile: appFiles[0] || null,
        mainFile: mainFiles[0] || null,
        viteFile: viteFiles[0] || null,
        ambiguous:
            appFiles.length > 1 ||
            mainFiles.length > 1
    };
}

function detectBackendEntries(backendDir) {
    return expressAuth.findBackendEntry(backendDir);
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

function insertAfterLastImport(source, statement) {

    const trimmed = statement.trim();

    if (source.includes(trimmed)) {
        return {
            source,
            changed: false
        };
    }

    const lines = source.split(/\r?\n/);
    let lastImport = -1;

    for (let i = 0; i < lines.length; i++) {

        if (/^\s*import\s/.test(lines[i])) {
            lastImport = i;
        }
    }

    if (lastImport === -1) {

        return {
            source: `${statement}\n${source}`,
            changed: true
        };
    }

    lines.splice(lastImport + 1, 0, statement);

    return {
        source: lines.join('\n'),
        changed: true
    };
}

function ensureImportNamed(source, names, from) {

    const needed = names.filter(Boolean);

    if (needed.length === 0) {
        return { source, changed: false };
    }

    const fromPattern = from.replace(
        /[.*+?^${}()|[\]\\]/g,
        '\\$&'
    );

    const importRegex = new RegExp(
        `import\\s*\\{([^}]*)\\}\\s*from\\s*['"]${fromPattern}['"]`
    );

    const match = source.match(importRegex);

    if (!match) {

        const statement =
            `import { ${needed.join(', ')} } from '${from}';`;

        return insertAfterLastImport(source, statement);
    }

    const existing = match[1]
        .split(',')
        .map(part => part.trim())
        .filter(Boolean)
        .map(part => part.split(/\s+as\s+/)[0].trim());

    const missing = needed.filter(
        name => !existing.includes(name)
    );

    if (missing.length === 0) {
        return { source, changed: false };
    }

    const merged = [...existing, ...missing].join(', ');

    return {
        source: source.replace(
            importRegex,
            `import { ${merged} } from '${from}'`
        ),
        changed: true
    };
}

function parseBackendPortFromSource(source) {

    const patterns = [
        /\.listen\s*\(\s*(\d{2,5})\b/,
        /\.listen\s*\(\s*Number\(\s*process\.env\.PORT\s*\|\|\s*(\d{2,5})\s*\)/,
        /\.listen\s*\(\s*process\.env\.PORT\s*\|\|\s*(\d{2,5})\b/,
        /(?:const|let|var)\s+PORT\s*=\s*Number\(\s*process\.env\.PORT\s*\|\|\s*(\d{2,5})\s*\)/,
        /(?:const|let|var)\s+PORT\s*=\s*process\.env\.PORT\s*\|\|\s*(\d{2,5})\b/,
        /(?:const|let|var)\s+port\s*=\s*process\.env\.PORT\s*\|\|\s*(\d{2,5})\b/,
        /(?:const|let|var)\s+PORT\s*=\s*(\d{2,5})\b/,
        /(?:const|let|var)\s+port\s*=\s*(\d{2,5})\b/
    ];

    for (const pattern of patterns) {

        const match = source.match(pattern);

        if (match) {
            return Number(match[1]);
        }
    }

    return null;
}

function detectBackendPort(project, backendFile) {

    const configPort =
        project?.config?.backend?.port ??
        project?.backendPort;

    if (
        Number.isInteger(configPort) &&
        configPort >= 1 &&
        configPort <= 65535
    ) {
        return {
            port: configPort,
            source: 'aibit.json'
        };
    }

    const backendDir =
        project.backendDir ||
        project.backend?.directory;

    if (backendDir) {

        const envFile = path.join(backendDir, '.env');

        if (fs.existsSync(envFile)) {

            const {
                parseEnv
            } = require('./environment');

            const values = parseEnv(
                readTextFile(envFile)
            );

            const raw =
                values.PORT ||
                values.SERVER_PORT ||
                values.APP_PORT;

            if (raw && /^\d{2,5}$/.test(raw)) {

                return {
                    port: Number(raw),
                    source: 'backend .env'
                };
            }
        }
    }

    if (backendFile && fs.existsSync(backendFile)) {

        const fromSource = parseBackendPortFromSource(
            readTextFile(backendFile)
        );

        if (fromSource) {
            return {
                port: fromSource,
                source: path.basename(backendFile)
            };
        }
    }

    return {
        port: null,
        source: null
    };
}

function findAuthProxyBlock(source, routePrefix) {

    const escaped = routePrefix.replace(
        /[.*+?^${}()|[\]\\]/g,
        '\\$&'
    );

    const pattern = new RegExp(
        `['"]${escaped}['"]\\s*:\\s*\\{([\\s\\S]*?)\\}`,
        'm'
    );

    return source.match(pattern);
}

function ensureViteProxy(
    source,
    routePrefix,
    { backendPort = null } = {}
) {

    const existing = findAuthProxyBlock(
        source,
        routePrefix
    );

    if (existing) {

        const body = existing[1] || '';
        const targetMatch = body.match(
            /target\s*:\s*['"]([^'"]+)['"]/
        );

        if (targetMatch) {

            const target = targetMatch[1];

            if (
                backendPort &&
                !target.includes(`:${backendPort}`)
            ) {

                return {
                    source,
                    changed: false,
                    conflicts: [
                        `Existing ${routePrefix} proxy targets ${target}, ` +
                        `but the detected backend port is ${backendPort}.`
                    ]
                };
            }
        }

        return {
            source,
            changed: false,
            note: `Existing ${routePrefix} proxy retained`
        };
    }

    if (!backendPort) {
        return {
            source,
            changed: false,
            blockers: [
                'Backend port could not be determined for the Vite proxy. ' +
                'Set backend.port in aibit.json, set PORT in the backend .env, ' +
                'or use a numeric app.listen(port) in the Express entry file.'
            ]
        };
    }

    const proxyEntry =
        `'${routePrefix}': {\n` +
        `        target: 'http://localhost:${backendPort}',\n` +
        '        changeOrigin: true\n' +
        '      }';

    if (/server\s*:\s*\{/.test(source)) {

        if (/proxy\s*:\s*\{/.test(source)) {

            const updated = source.replace(
                /proxy\s*:\s*\{/,
                `proxy: {\n      ${proxyEntry},`
            );

            if (updated === source) {
                return {
                    source,
                    changed: false,
                    instructions: [
                        `Add a Vite proxy for ${routePrefix} manually.`
                    ]
                };
            }

            return {
                source: updated,
                changed: true,
                note: `Added ${routePrefix} proxy targeting port ${backendPort}`
            };
        }

        const updated = source.replace(
            /server\s*:\s*\{/,
            `server: {\n    proxy: {\n      ${proxyEntry}\n    },`
        );

        return {
            source: updated,
            changed: updated !== source,
            note: updated !== source
                ? `Added proxy under existing server for port ${backendPort}`
                : undefined,
            instructions: updated === source
                ? [
                    `Add Vite server.proxy for ${routePrefix} targeting the Express backend.`
                ]
                : undefined
        };
    }

    // Standard Vite config without a server section.
    const defineConfigMatch = source.match(
        /defineConfig\s*\(\s*\{/
    );

    if (defineConfigMatch) {

        const updated = source.replace(
            /defineConfig\s*\(\s*\{/,
            `defineConfig({\n  server: {\n    proxy: {\n      ${proxyEntry}\n    }\n  },`
        );

        if (updated !== source) {
            return {
                source: updated,
                changed: true,
                note: `Added server.proxy targeting port ${backendPort}`
            };
        }
    }

    const exportDefaultMatch = source.match(
        /export\s+default\s*\{/
    );

    if (exportDefaultMatch) {

        const updated = source.replace(
            /export\s+default\s*\{/,
            `export default {\n  server: {\n    proxy: {\n      ${proxyEntry}\n    }\n  },`
        );

        if (updated !== source) {
            return {
                source: updated,
                changed: true,
                note: `Added server.proxy targeting port ${backendPort}`
            };
        }
    }

    return {
        source,
        changed: false,
        instructions: [
            `Add Vite server.proxy for ${routePrefix} targeting http://localhost:${backendPort}.`
        ]
    };
}

function findMatchingParen(source, openIndex) {

    let depth = 1;
    let index = openIndex + 1;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;

    while (index < source.length && depth > 0) {

        const char = source[index];

        if (inSingle) {
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === "'") {
                inSingle = false;
            }
            index += 1;
            continue;
        }

        if (inDouble) {
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === '"') {
                inDouble = false;
            }
            index += 1;
            continue;
        }

        if (inTemplate) {
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === '`') {
                inTemplate = false;
            }
            index += 1;
            continue;
        }

        if (char === "'") {
            inSingle = true;
        } else if (char === '"') {
            inDouble = true;
        } else if (char === '`') {
            inTemplate = true;
        } else if (char === '(') {
            depth += 1;
        } else if (char === ')') {
            depth -= 1;
        }

        index += 1;
    }

    if (depth !== 0) {
        return -1;
    }

    return index - 1;
}

function findCreateRootRenderArgument(source) {

    const createRootMatch = source.match(
        /createRoot\s*\(/
    );

    if (!createRootMatch) {
        return null;
    }

    const createRootOpen =
        createRootMatch.index +
        createRootMatch[0].length - 1;

    const createRootClose = findMatchingParen(
        source,
        createRootOpen
    );

    if (createRootClose < 0) {
        return null;
    }

    const afterCreateRoot = source
        .slice(createRootClose + 1)
        .match(/^\s*\.\s*render\s*\(/);

    if (!afterCreateRoot) {
        return null;
    }

    const openIndex =
        createRootClose + 1 + afterCreateRoot[0].length;

    let depth = 1;
    let index = openIndex;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let inLineComment = false;
    let inBlockComment = false;

    while (index < source.length && depth > 0) {

        const char = source[index];
        const next = source[index + 1];

        if (inLineComment) {
            if (char === '\n') {
                inLineComment = false;
            }
            index += 1;
            continue;
        }

        if (inBlockComment) {
            if (char === '*' && next === '/') {
                inBlockComment = false;
                index += 2;
                continue;
            }
            index += 1;
            continue;
        }

        if (inSingle) {
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === "'") {
                inSingle = false;
            }
            index += 1;
            continue;
        }

        if (inDouble) {
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === '"') {
                inDouble = false;
            }
            index += 1;
            continue;
        }

        if (inTemplate) {
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === '`') {
                inTemplate = false;
            }
            index += 1;
            continue;
        }

        if (char === '/' && next === '/') {
            inLineComment = true;
            index += 2;
            continue;
        }

        if (char === '/' && next === '*') {
            inBlockComment = true;
            index += 2;
            continue;
        }

        if (char === "'") {
            inSingle = true;
            index += 1;
            continue;
        }

        if (char === '"') {
            inDouble = true;
            index += 1;
            continue;
        }

        if (char === '`') {
            inTemplate = true;
            index += 1;
            continue;
        }

        if (char === '(') {
            depth += 1;
        } else if (char === ')') {
            depth -= 1;
        }

        index += 1;
    }

    if (depth !== 0) {
        return null;
    }

    return {
        fullStart: createRootMatch.index,
        argStart: openIndex,
        argEnd: index - 1,
        argument: source.slice(openIndex, index - 1)
    };
}

function stripTrailingComma(argument) {
    return argument.replace(/,(\s*)$/, '$1');
}

function wrapJsxWithProvider(argument) {

    const trimmed = stripTrailingComma(argument).trim();

    if (/<AiBitProvider[\s>]/.test(trimmed)) {
        return {
            wrapped: argument,
            alreadyWrapped: true
        };
    }

    const strictMode = trimmed.match(
        /^(\(\s*)?<StrictMode>([\s\S]*)<\/StrictMode>(\s*\))?$/
    );

    if (strictMode) {

        const inner = strictMode[2].trim();

        return {
            wrapped:
                '(\n    <StrictMode>\n' +
                '      <AiBitProvider authBaseUrl="/auth">\n' +
                `        ${inner}\n` +
                '      </AiBitProvider>\n' +
                '    </StrictMode>\n  )',
            alreadyWrapped: false
        };
    }

    const parenWrapped = trimmed.match(
        /^\(\s*([\s\S]*?)\s*\)$/
    );

    const core = parenWrapped
        ? parenWrapped[1].trim()
        : trimmed;

    if (/^<StrictMode>/.test(core)) {

        const innerMatch = core.match(
            /^<StrictMode>([\s\S]*)<\/StrictMode>$/
        );

        if (innerMatch) {

            const inner = innerMatch[1].trim();

            return {
                wrapped:
                    '(\n    <StrictMode>\n' +
                    '      <AiBitProvider authBaseUrl="/auth">\n' +
                    `        ${inner}\n` +
                    '      </AiBitProvider>\n' +
                    '    </StrictMode>\n  )',
                alreadyWrapped: false
            };
        }
    }

    return {
        wrapped:
            '(\n    <AiBitProvider authBaseUrl="/auth">\n' +
            `      ${core}\n` +
            '    </AiBitProvider>\n  )',
        alreadyWrapped: false
    };
}

function wrapMainWithProvider(source) {

    const hasProviderElement =
        /<AiBitProvider[\s>]/.test(source);

    if (hasProviderElement) {
        return {
            source,
            changed: false,
            complete: true
        };
    }

    let updated = source;
    let changed = false;

    const importResult = insertAfterLastImport(
        updated,
        PROVIDER_IMPORT
    );

    updated = importResult.source;
    changed = changed || importResult.changed;

    const render = findCreateRootRenderArgument(
        updated
    );

    if (!render) {
        return {
            source: updated,
            changed,
            complete: false,
            instructions: [
                'Wrap the React root with <AiBitProvider authBaseUrl="/auth"> manually.'
            ]
        };
    }

    const wrapped = wrapJsxWithProvider(
        render.argument
    );

    if (wrapped.alreadyWrapped) {
        return {
            source: updated,
            changed,
            complete: true
        };
    }

    updated =
        updated.slice(0, render.argStart) +
        wrapped.wrapped +
        updated.slice(render.argEnd);

    return {
        source: updated,
        changed: true,
        complete: true
    };
}

function usesReactRouter(source) {
    return /react-router(?:-dom)?|BrowserRouter|HashRouter|Routes\b|createBrowserRouter/.test(
        source
    );
}

function hasLoginRoute(source) {
    return /path\s*=\s*['"]\/login['"]/.test(source) ||
        /<Login[\s/>]/.test(source) ||
        /AiBitAuthPathRouter/.test(source);
}

function hasRegisterRoute(source) {
    return /path\s*=\s*['"]\/register['"]/.test(source) ||
        /<Register[\s/>]/.test(source) ||
        /AiBitAuthPathRouter/.test(source);
}

function buildPathRouterHelper(signupEnabled) {

    const registerBranch = signupEnabled
        ? `  if (config.signupEnabled !== false && pathname === (config.signupPath || '/register')) {\n` +
          '    return <Register />;\n' +
          '  }\n'
        : '  // Registration route omitted (signup feature disabled)\n';

    return `
function AiBitAuthPathRouter({ children }) {
  const pathname = typeof window !== 'undefined'
    ? window.location.pathname
    : '/';
  const config = resolveAuthConfig();

  if (pathname === (config.loginPath || '/login')) {
    return <Login />;
  }
${registerBranch}
  return children;
}
`;
}

function ensureAuthRoutes(
    source,
    { signupEnabled = true } = {}
) {

    const alreadyRouted =
        hasLoginRoute(source) &&
        (
            !signupEnabled ||
            hasRegisterRoute(source) ||
            /AiBitAuthPathRouter/.test(source)
        );

    if (
        alreadyRouted &&
        (
            /AiBitAuthPathRouter/.test(source) ||
            usesReactRouter(source)
        )
    ) {
        return {
            source,
            changed: false,
            complete: true
        };
    }

    let updated = source;
    let changed = false;

    if (usesReactRouter(updated)) {

        const importResult = ensureImportNamed(
            updated,
            [
                'Login',
                ...(signupEnabled ? ['Register'] : [])
            ],
            './modules/auth'
        );

        updated = importResult.source;
        changed = changed || importResult.changed;

        if (/from\s+['"]react-router-dom['"]/.test(updated)) {

            const routerImport = ensureImportNamed(
                updated,
                ['Route'],
                'react-router-dom'
            );

            updated = routerImport.source;
            changed = changed || routerImport.changed;
        }

        if (/path\s*=\s*['"]\/login['"]/.test(updated)) {

            if (
                !signupEnabled &&
                /path\s*=\s*['"]\/register['"]/.test(updated)
            ) {

                const generatedRegister =
                    /<Route\s+path=["']\/register["']\s+element=\{\s*<Register\s*\/>\s*\}\s*\/>/;

                if (generatedRegister.test(updated)) {

                    updated = updated.replace(
                        /\n?[ \t]*<Route\s+path=["']\/register["']\s+element=\{\s*<Register\s*\/>\s*\}\s*\/>/,
                        ''
                    );

                    const cleaned = viteAuthRouting
                        .removeUnusedAuthComponentImports(updated);

                    return {
                        source: cleaned.source,
                        changed: true,
                        complete: true
                    };
                }

                return {
                    source: updated,
                    changed,
                    complete: true
                };
            }

            if (
                signupEnabled &&
                !/path\s*=\s*['"]\/register['"]/.test(updated)
            ) {

                if (/<Routes[^>]*>/.test(updated)) {

                    updated = updated.replace(
                        /<Routes([^>]*)>/,
                        `<Routes$1>\n      <Route path="/register" element={<Register />} />`
                    );

                    return {
                        source: updated,
                        changed: true,
                        complete: true
                    };
                }

                return {
                    source: updated,
                    changed,
                    complete: false,
                    instructions: [
                        'Insert a Register route into the existing router.'
                    ]
                };
            }

            return {
                source: updated,
                changed,
                complete: true
            };
        }

        if (/<Routes[^>]*>/.test(updated)) {

            const registerRoute = signupEnabled
                ? `\n      <Route path="/register" element={<Register />} />`
                : '';

            updated = updated.replace(
                /<Routes([^>]*)>/,
                `<Routes$1>\n      <Route path="/login" element={<Login />} />${registerRoute}`
            );

            return {
                source: updated,
                changed: true,
                complete: true
            };
        }

        return {
            source: updated,
            changed,
            complete: false,
            instructions: [
                'Insert Login and Register routes into the existing router without nesting another Router.'
            ]
        };
    }

    // Applications without React Router are handled by a dedicated
    // generated AuthPathRouter wrapper around main.jsx, not by mutating
    // complex App components. Keep App.jsx free of unused auth imports.
    const cleaned = viteAuthRouting
        .removeUnusedAuthComponentImports(updated);

    return {
        source: cleaned.source,
        changed: cleaned.changed,
        complete: false,
        deferToMainPathRouter: true,
        instructions: [
            'Authentication routes will be provided by AiBitAuthPathRouter in the application entry file.'
        ]
    };
}

function ensureBackendMount(
    source,
    options = {}
) {
    return expressAuth.ensureBackendMount(
        source,
        options
    );
}

function writeUpdatedFile(file, previous, next) {

    if (previous === next) {
        return false;
    }

    fs.mkdirSync(path.dirname(file), {
        recursive: true
    });

    const backup = `${file}.aibit-backup`;

    if (
        fs.existsSync(file) &&
        !fs.existsSync(backup)
    ) {
        fs.copyFileSync(file, backup);
    }

    fs.writeFileSync(file, next, 'utf8');
    return true;
}

function resolveFrontendFramework(project, frontend) {

    if (project.frontend?.framework) {
        return project.frontend.framework;
    }

    if (project.config?.frontend?.framework) {
        return project.config.frontend.framework;
    }

    return frontend.framework;
}

function resolveNextRouter(project, frontend) {

    return (
        project.config?.frontend?.nextRouter ||
        project.frontend?.nextRouter?.router ||
        frontend.nextRouter?.router ||
        null
    );
}

function planApplicationIntegration(
    moduleName,
    project,
    { features = null } = {}
) {

    const discontinued = discontinuedModuleMessage(moduleName);

    if (discontinued) {
        throw new Error(discontinued);
    }

    const definition =
        INTEGRATION_MANIFEST.modules[moduleName];

    if (!definition) {
        throw new Error(
            `No integration adapter for module: ${moduleName}`
        );
    }

    const frontendDir =
        project.frontendDir ||
        project.frontend?.directory;

    const backendDir =
        project.backendDir ||
        project.backend?.directory;

    const frontend = detectFrontendEntries(
        frontendDir
    );

    const backend = detectBackendEntries(
        backendDir
    );

    const blockers = [];
    const instructions = [];
    const framework = resolveFrontendFramework(
        project,
        frontend
    );

    if (!frontend.supported || !framework) {
        blockers.push(
            'Unsupported or undetected frontend framework. ' +
            'Supported: Vite React and Next.js (App Router or Pages Router).'
        );
    }

    if (
        !(project.skipBackend || project.backendUrl) &&
        (backend.ambiguous || !backend.serverFile)
    ) {
        blockers.push(
            'Ambiguous or missing backend server entry. Provide precise integration manually.'
        );
    }

    if (framework === 'vite-react') {

        if (frontend.ambiguous || !frontend.appFile) {
            blockers.push(
                'Ambiguous or missing frontend App entry. Provide precise integration manually.'
            );
        }

        if (!frontend.mainFile) {
            instructions.push(
                'Could not detect main.jsx; wrap AiBitProvider manually.'
            );
        }
    }

    if (framework === 'nextjs') {

        const router = resolveNextRouter(
            project,
            frontend
        );

        if (!router || router === 'ambiguous') {
            blockers.push(
                frontend.nextRouter?.message ||
                'Next.js router could not be determined. Set frontend.nextRouter in aibit.json.'
            );
        } else if (
            moduleName === 'auth-advanced' &&
            router !== 'app'
        ) {
            blockers.push(
                'auth-advanced supports the Next.js App Router only. ' +
                'The Pages Router is not supported.'
            );
        }
    }

    if (
        moduleName === 'auth-advanced' &&
        framework &&
        framework !== 'nextjs' &&
        framework !== 'vite-react'
    ) {
        blockers.push(
            `auth-advanced does not support ${framework} frontends. ` +
            'Supported: Vite React and Next.js (App Router).'
        );
    }

    return {
        module: moduleName,
        framework,
        frontend,
        backend,
        features: features || null,
        blockers,
        instructions,
        supported: blockers.length === 0
    };
}

function applyViteAuthIntegration(
    plan,
    project,
    {
        apply = false,
        signupEnabled = true,
        rememberMeEnabled = false
    } = {}
) {

    const changes = [];
    const instructions = [...plan.instructions];
    const notes = [];
    const blockers = [];
    let incomplete = false;

    const frontendDir =
        project.frontendDir ||
        project.frontend?.directory;

    const portInfo = detectBackendPort(
        project,
        plan.backend.serverFile
    );

    const backendDir =
        project.backendDir ||
        project.backend?.directory;

    const serverPreflightSource = readTextFile(
        plan.backend.serverFile
    );

    const serverPreflight = ensureBackendMount(
        serverPreflightSource,
        {
            backendDir,
            entryFile: plan.backend.serverFile,
            moduleDestination: 'modules/auth',
            signupEnabled,
            rememberMeEnabled
        }
    );

    if (serverPreflight.conflicts?.length) {

        return {
            ...plan,
            applied: false,
            complete: false,
            status: 'blocked',
            blockers: serverPreflight.conflicts,
            instructions,
            backendPort: portInfo
        };
    }

    const transformations = [];

    const appSource = readTextFile(
        plan.frontend.appFile
    );

    const usesRouter = usesReactRouter(appSource) ||
        (
            plan.frontend.mainFile &&
            usesReactRouter(
                readTextFile(plan.frontend.mainFile)
            )
        );

    let appResult;

    if (usesRouter) {

        appResult = ensureAuthRoutes(appSource, {
            signupEnabled
        });

        if (appResult.instructions) {
            instructions.push(...appResult.instructions);
            incomplete = true;
        }

        if (!appResult.complete) {
            incomplete = true;
        }

        transformations.push({
            file: plan.frontend.appFile,
            previous: appSource,
            next: appResult.source,
            changed: appResult.changed
        });

    } else {

        // Prefer a dedicated path-router wrapper around main.jsx so
        // complex App components keep their hooks and business logic.
        const pathRouting =
            viteAuthRouting.applyViteAuthPathRouting(
                frontendDir,
                {
                    mainFile: plan.frontend.mainFile,
                    appFile: plan.frontend.appFile,
                    signupEnabled,
                    language: plan.frontend.language
                },
                { apply: false }
            );

        if (pathRouting.instructions?.length) {
            instructions.push(
                ...pathRouting.instructions
            );
        }

        if (!pathRouting.complete) {
            incomplete = true;
        }

        if (pathRouting.notes?.length) {
            notes.push(...pathRouting.notes);
        }

        for (const file of pathRouting.changes || []) {

            let previous = '';
            let next = '';

            if (
                file === pathRouting.routerFile
            ) {
                previous = fs.existsSync(file)
                    ? readTextFile(file)
                    : '';
                next = viteAuthRouting
                    .buildAuthPathRouterSource(
                        signupEnabled
                    );
            } else if (
                plan.frontend.mainFile &&
                file === plan.frontend.mainFile
            ) {
                previous = readTextFile(file);
                next = pathRouting.mainResult.source;
            } else if (
                plan.frontend.appFile &&
                file === plan.frontend.appFile
            ) {
                previous = readTextFile(file);
                next = pathRouting.appResult.source;
            }

            transformations.push({
                file,
                previous,
                next,
                changed: true
            });
        }

        // Clean unused auth imports even when no other App changes.
        if (
            pathRouting.appResult?.changed &&
            !transformations.some(
                item =>
                    item.file === plan.frontend.appFile
            )
        ) {
            transformations.push({
                file: plan.frontend.appFile,
                previous: appSource,
                next: pathRouting.appResult.source,
                changed: true
            });
        }
    }

    if (plan.frontend.mainFile) {

        const mainSource = readTextFile(
            plan.frontend.mainFile
        );

        let mainWorking = mainSource;

        const plannedMain = transformations.find(
            item => item.file === plan.frontend.mainFile
        );

        if (plannedMain?.next) {
            mainWorking = plannedMain.next;
        }

        const mainResult =
            wrapMainWithProvider(mainWorking);

        if (mainResult.instructions) {
            instructions.push(
                ...mainResult.instructions
            );
            incomplete = true;
        }

        if (!mainResult.complete) {
            incomplete = true;
        }

        if (plannedMain) {
            plannedMain.next = mainResult.source;
            plannedMain.changed =
                plannedMain.changed ||
                mainResult.changed;
        } else {
            transformations.push({
                file: plan.frontend.mainFile,
                previous: mainSource,
                next: mainResult.source,
                changed: mainResult.changed
            });
        }

        if (!usesRouter) {

            const pathInMain =
                viteAuthRouting.ensurePathRouterInMain(
                    mainResult.source,
                    {
                        routerImportPath:
                            `./aibit/AiBitAuthPathRouter.${
                                plan.frontend.language ===
                                'typescript'
                                    ? 'tsx'
                                    : 'jsx'
                            }`,
                        signupEnabled
                    }
                );

            const target = transformations.find(
                item =>
                    item.file === plan.frontend.mainFile
            );

            if (target) {
                target.next = pathInMain.source;
                target.changed =
                    target.changed ||
                    pathInMain.changed;
            }

            if (!pathInMain.complete) {
                incomplete = true;
                if (pathInMain.instructions) {
                    instructions.push(
                        ...pathInMain.instructions
                    );
                }
            }
        }

    } else {
        incomplete = true;
    }

    if (plan.frontend.viteFile) {

        const viteSource = readTextFile(
            plan.frontend.viteFile
        );

        const viteResult = ensureViteProxy(
            viteSource,
            '/auth',
            { backendPort: portInfo.port }
        );

        if (viteResult.blockers?.length) {
            blockers.push(...viteResult.blockers);
        }

        if (viteResult.conflicts?.length) {
            blockers.push(...viteResult.conflicts);
        }

        if (viteResult.instructions) {
            instructions.push(
                ...viteResult.instructions
            );
            incomplete = true;
        }

        if (viteResult.note) {
            notes.push(viteResult.note);
        }

        if (
            !viteResult.changed &&
            (
                viteResult.blockers?.length ||
                viteResult.instructions?.length ||
                viteResult.conflicts?.length
            )
        ) {
            incomplete = true;
        }

        transformations.push({
            file: plan.frontend.viteFile,
            previous: viteSource,
            next: viteResult.source,
            changed: viteResult.changed
        });
    }

    if (serverPreflight.instructions) {
        instructions.push(
            ...serverPreflight.instructions
        );
        incomplete = true;
    }

    if (serverPreflight.notes) {
        notes.push(...serverPreflight.notes);
    }

    if (!serverPreflight.complete) {
        incomplete = true;
    }

    transformations.push({
        file: plan.backend.serverFile,
        previous: serverPreflightSource,
        next: serverPreflight.source,
        changed: serverPreflight.changed
    });

    if (blockers.length > 0) {

        return {
            ...plan,
            applied: false,
            complete: false,
            status: 'blocked',
            blockers,
            instructions,
            notes,
            backendPort: portInfo,
            changes: transformations
                .filter(item => item.changed)
                .map(item => item.file)
        };
    }

    for (const item of transformations) {

        if (!item.changed) {
            continue;
        }

        changes.push(item.file);

        if (apply) {
            writeUpdatedFile(
                item.file,
                item.previous,
                item.next
            );
        }
    }

    const complete = !incomplete;

    return {
        ...plan,
        applied: apply,
        complete,
        status: complete
            ? (
                changes.length
                    ? (apply ? 'integrated' : 'planned')
                    : 'already-integrated'
            )
            : 'incomplete',
        changes,
        instructions,
        notes,
        backendPort: portInfo,
        blockers
    };
}

function applyAuthAdvancedIntegration(
    plan,
    project,
    {
        apply = false,
        features = null,
        installAdmin = null,
        appUrl = null
    } = {}
) {

    const frontendDir =
        project.frontendDir ||
        project.frontend?.directory;

    const backendDir =
        project.backendDir ||
        project.backend?.directory;

    const routePrefix =
        INTEGRATION_MANIFEST.modules['auth-advanced']
            .backend.routePrefix;

    const adminInstalled = installAdmin === null
        ? fs.existsSync(
            path.join(
                frontendDir,
                'src',
                'modules',
                'auth-admin'
            )
        )
        : Boolean(installAdmin);

    // The generated mount must embed the FULL feature map: createAuthModule
    // fills omitted keys with manifest defaults, which would silently
    // re-enable disabled features. Fill any gaps from the installation
    // record's resolved map (explicit caller values win).
    const recordedInstall = readRawInstallationRecord(
        project,
        'auth-advanced'
    );

    const resolvedFeatures = {
        ...(recordedInstall?.features || {}),
        ...(features || {})
    };

    // Table prefix: installation record, then env, then default.
    const tablePrefix = resolveEffectiveTablePrefix({
        record: recordedInstall,
        backendDir
    }).value;

    const portInfo = detectBackendPort(
        project,
        plan.backend.serverFile
    );

    const serverSource = readTextFile(plan.backend.serverFile);

    const serverResult = expressAuthAdvanced.ensureBackendMount(
        serverSource,
        {
            backendDir,
            entryFile: plan.backend.serverFile,
            moduleDestination: 'modules/auth-advanced',
            features: resolvedFeatures,
            installAdmin: adminInstalled,
            routePrefix,
            tablePrefix
        }
    );

    if (serverResult.conflicts?.length) {
        return {
            ...plan,
            applied: false,
            complete: false,
            status: 'blocked',
            blockers: serverResult.conflicts,
            instructions: [],
            backendPort: portInfo
        };
    }

    let frontendResult;
    let adapterName;

    if (plan.framework === 'vite-react') {

        const appSource = plan.frontend.appFile
            ? readTextFile(plan.frontend.appFile)
            : '';

        const mainSource = plan.frontend.mainFile
            ? readTextFile(plan.frontend.mainFile)
            : '';

        const usesRouter =
            usesReactRouter(appSource) ||
            usesReactRouter(mainSource);

        frontendResult = applyViteAuthAdvancedIntegration(
            frontendDir,
            {
                language: plan.frontend.language,
                features: resolvedFeatures,
                installAdmin: adminInstalled,
                backendPort: portInfo.port,
                routePrefix,
                mainFile: plan.frontend.mainFile,
                appFile: plan.frontend.appFile,
                viteFile: plan.frontend.viteFile,
                usesRouter,
                ensureViteProxy
            },
            { apply }
        );

        adapterName = 'vite-react';

    } else {

        const router = resolveNextRouter(
            project,
            plan.frontend
        );

        frontendResult = applyNextAuthAdvancedIntegration(
            frontendDir,
            {
                language: plan.frontend.language,
                router,
                features: resolvedFeatures,
                installAdmin: adminInstalled,
                backendPort: portInfo.port,
                routePrefix
            },
            { apply }
        );

        adapterName = 'nextjs-app';
    }

    if (
        frontendResult.blockers?.length ||
        frontendResult.status === 'blocked'
    ) {
        return {
            ...plan,
            ...frontendResult,
            applied: false,
            complete: false,
            status: 'blocked',
            backendPort: portInfo
        };
    }

    const changes = [...(frontendResult.changes || [])];
    const instructions = [...(frontendResult.instructions || [])];
    const notes = [...(frontendResult.notes || [])];
    let incomplete = !frontendResult.complete;

    if (serverResult.instructions) {
        instructions.push(...serverResult.instructions);
        incomplete = true;
    }

    if (serverResult.notes) {
        notes.push(...serverResult.notes);
    }

    if (!serverResult.complete) {
        incomplete = true;
    }

    if (serverResult.changed) {

        changes.push(plan.backend.serverFile);

        if (apply) {
            writeUpdatedFile(
                plan.backend.serverFile,
                serverSource,
                serverResult.source
            );
        }
    }

    const {
        ensureApplicationOriginEnv
    } = require('./frontend-url');

    const originResult = ensureApplicationOriginEnv({
        frontendDir,
        backendDir,
        framework: plan.framework,
        projectConfig: project?.config,
        appUrl,
        apply
    });

    if (originResult.changed) {
        changes.push(path.join(backendDir, '.env'));
        notes.push(
            originResult.action === 'repair'
                ? `Repaired application origin configuration (${originResult.appUrl}).`
                : `Configured application origin (${originResult.appUrl}).`
        );
    } else if (originResult.status === 'ambiguous') {
        instructions.push(originResult.reason);
        incomplete = true;
    } else if (
        originResult.status === 'missing'
    ) {
        instructions.push(
            'Set APP_URL in the backend .env to your frontend origin ' +
            '(for example http://localhost:5173 for Vite).'
        );
    }

    const complete = !incomplete;

    return {
        ...plan,
        applied: apply,
        complete,
        status: complete
            ? (
                changes.length
                    ? (apply ? 'integrated' : 'planned')
                    : 'already-integrated'
            )
            : 'incomplete',
        changes: [...new Set(changes)],
        instructions,
        notes,
        routes: frontendResult.routes || [],
        installAdmin: adminInstalled,
        backendPort: portInfo,
        applicationOrigin: originResult,
        blockers: [],
        adapter: adapterName
    };
}

function applyUniversalBookingIntegration(
    plan,
    project,
    {
        apply = false,
        features = null,
        preset = null,
        backendUrl = null
    } = {}
) {
    const frontendDir =
        project.frontendDir ||
        project.frontend?.directory;
    const backendDir =
        project.backendDir ||
        project.backend?.directory;
    const skipBackend = Boolean(
        project.skipBackend || backendUrl && !plan.backend?.serverFile
    );

    let serverResult = {
        changed: false,
        complete: true,
        conflicts: [],
        notes: skipBackend
            ? ['Frontend-only installation: mount a compatible Universal Booking API separately.']
            : []
    };

    if (!skipBackend && plan.backend?.serverFile) {
        const recorded = readRawInstallationRecord(
            project,
            'universal-booking'
        );
        const resolvedFeatures = {
            ...(recorded?.features || {}),
            ...(features || {})
        };
        const tablePrefix = resolveEffectiveTablePrefix({
            record: recorded,
            backendDir,
            manifest: {
                migrations: {
                    tablePrefix: {
                        envVar: 'BOOKING_TABLE_PREFIX',
                        default: 'booking_',
                        pattern: '^[A-Za-z][A-Za-z0-9_]{0,24}$'
                    }
                }
            }
        }).value;
        const serverSource = readTextFile(plan.backend.serverFile);
        serverResult = expressUniversalBooking.ensureBackendMount(
            serverSource,
            {
                backendDir,
                entryFile: plan.backend.serverFile,
                features: resolvedFeatures,
                presetKey: preset || recorded?.preset || null,
                tablePrefix
            }
        );
        if (serverResult.changed && apply) {
            writeUpdatedFile(
                plan.backend.serverFile,
                serverSource,
                serverResult.source
            );
        }
    }

    let frontendResult;
    if (plan.framework === 'vite-react') {
        frontendResult = applyViteUniversalBookingIntegration(
            frontendDir,
            {
                language: plan.frontend.language,
                features,
                backendUrl
            },
            { apply }
        );
    } else {
        frontendResult = applyNextUniversalBookingIntegration(
            frontendDir,
            {
                features,
                backendUrl
            },
            { apply }
        );
    }

    return {
        ...plan,
        applied: apply,
        complete: Boolean(frontendResult?.complete !== false && serverResult.complete !== false),
        status: apply ? 'integrated' : 'planned',
        changes: [
            ...(frontendResult?.files || []),
            ...(serverResult.changed && plan.backend?.serverFile
                ? [plan.backend.serverFile]
                : [])
        ],
        notes: serverResult.notes || [],
        blockers: serverResult.conflicts || []
    };
}

function applyApplicationIntegration(
    moduleName,
    project,
    {
        apply = false,
        features = null,
        installAdmin = null,
        appUrl = null,
        preset = null,
        backendUrl = null
    } = {}
) {

    const plan = planApplicationIntegration(
        moduleName,
        project,
        { features }
    );

    if (!plan.supported) {
        return {
            ...plan,
            applied: false,
            complete: false,
            status: 'blocked'
        };
    }

    if (moduleName === 'auth-advanced') {
        return applyAuthAdvancedIntegration(
            plan,
            project,
            { apply, features, installAdmin, appUrl }
        );
    }

    if (moduleName === 'universal-booking') {
        return applyUniversalBookingIntegration(
            plan,
            project,
            { apply, features, preset, backendUrl }
        );
    }

    const signupEnabled =
        features?.signup !== false;

    const rememberMeEnabled =
        features?.['remember-me'] === true;

    const frontendDir =
        project.frontendDir ||
        project.frontend?.directory;

    const backendDir =
        project.backendDir ||
        project.backend?.directory;

    const portInfo = detectBackendPort(
        project,
        plan.backend.serverFile
    );

    if (plan.framework === 'nextjs') {

        const router = resolveNextRouter(
            project,
            plan.frontend
        );

        const frontendResult =
            applyNextAuthIntegration(
                frontendDir,
                {
                    language: plan.frontend.language,
                    router,
                    signupEnabled,
                    backendPort: portInfo.port,
                    routePrefix: '/auth'
                },
                { apply }
            );

        const serverSource = readTextFile(
            plan.backend.serverFile
        );

        const serverResult = ensureBackendMount(
            serverSource,
            {
                backendDir,
                entryFile: plan.backend.serverFile,
                moduleDestination: 'modules/auth',
                signupEnabled,
                rememberMeEnabled
            }
        );

        if (serverResult.conflicts?.length) {
            return {
                ...plan,
                applied: false,
                complete: false,
                status: 'blocked',
                blockers: serverResult.conflicts,
                instructions:
                    frontendResult.instructions || [],
                backendPort: portInfo
            };
        }

        if (
            frontendResult.blockers?.length ||
            frontendResult.status === 'blocked'
        ) {
            return {
                ...plan,
                ...frontendResult,
                applied: false,
                complete: false,
                status: 'blocked',
                backendPort: portInfo
            };
        }

        const changes = [
            ...(frontendResult.changes || [])
        ];

        const instructions = [
            ...(frontendResult.instructions || [])
        ];

        const notes = [
            ...(frontendResult.notes || [])
        ];

        let incomplete = !frontendResult.complete;

        if (serverResult.instructions) {
            instructions.push(
                ...serverResult.instructions
            );
            incomplete = true;
        }

        if (serverResult.notes) {
            notes.push(...serverResult.notes);
        }

        if (!serverResult.complete) {
            incomplete = true;
        }

        if (serverResult.changed) {
            changes.push(plan.backend.serverFile);

            if (apply) {
                writeUpdatedFile(
                    plan.backend.serverFile,
                    serverSource,
                    serverResult.source
                );
            }
        }

        const complete = !incomplete;

        return {
            ...plan,
            applied: apply,
            complete,
            status: complete
                ? (
                    changes.length
                        ? (apply ? 'integrated' : 'planned')
                        : 'already-integrated'
                )
                : 'incomplete',
            changes: [...new Set(changes)],
            instructions,
            notes,
            backendPort: portInfo,
            blockers: [],
            adapter: `nextjs-${router}`
        };
    }

    return applyViteAuthIntegration(
        plan,
        project,
        {
            apply,
            signupEnabled,
            rememberMeEnabled
        }
    );
}

function inspectIntegrationState(
    moduleName,
    project,
    { features = null, installAdmin = null } = {}
) {

    const dryRun = applyApplicationIntegration(
        moduleName,
        project,
        {
            apply: false,
            features,
            installAdmin
        }
    );

    return {
        ...dryRun,
        alreadyIntegrated:
            dryRun.complete &&
            (
                dryRun.status === 'already-integrated' ||
                (dryRun.changes || []).length === 0
            )
    };
}

module.exports = {
    INTEGRATION_MANIFEST,
    planApplicationIntegration,
    applyApplicationIntegration,
    inspectIntegrationState,
    detectFrontendEntries,
    detectBackendEntries,
    detectBackendPort,
    ensureAuthRoutes,
    wrapMainWithProvider,
    ensureViteProxy,
    ensureBackendMount
};
