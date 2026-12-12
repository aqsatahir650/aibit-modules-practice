const fs = require('node:fs');
const path = require('node:path');

const INTEGRATION_MANIFEST = {
    schemaVersion: 1,
    modules: {
        auth: {
            frontend: {
                adapter: 'vite-react-auth',
                markers: {
                    providerImport:
                        '@aqsatahir650/practice-core-react',
                    moduleImport: './modules/auth',
                    provider: 'AiBitProvider'
                }
            },
            backend: {
                adapter: 'express-mysql-auth',
                markers: {
                    mountImport: './modules/auth/index.js',
                    mountCall: 'mountAuthModule'
                },
                routePrefix: '/auth'
            }
        }
    }
};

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

    const appFiles = findEntryCandidates(
        frontendDir,
        [
            'src/App.jsx',
            'src/App.js',
            'src/App.tsx',
            'App.jsx',
            'App.js'
        ]
    );

    const mainFiles = findEntryCandidates(
        frontendDir,
        [
            'src/main.jsx',
            'src/main.js',
            'src/main.tsx',
            'main.jsx',
            'main.js'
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
        appFile: appFiles[0] || null,
        mainFile: mainFiles[0] || null,
        viteFile: viteFiles[0] || null,
        ambiguous:
            appFiles.length > 1 ||
            mainFiles.length > 1
    };
}

function detectBackendEntries(backendDir) {

    const serverFiles = findEntryCandidates(
        backendDir,
        [
            'index.js',
            'server.js',
            'src/index.js',
            'src/server.js',
            'app.js',
            'src/app.js'
        ]
    );

    return {
        serverFile: serverFiles[0] || null,
        ambiguous: serverFiles.length > 1
    };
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

    if (source.includes(statement.trim())) {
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

function ensureViteProxy(source, routePrefix) {

    if (source.includes(`${routePrefix}`)) {

        if (
            /proxy\s*:\s*\{[\s\S]*?['"]\/auth['"]/.test(
                source
            )
        ) {
            return {
                source,
                changed: false,
                note: 'Existing /auth proxy retained'
            };
        }
    }

    if (/server\s*:\s*\{/.test(source)) {

        if (/proxy\s*:\s*\{/.test(source)) {

            const updated = source.replace(
                /proxy\s*:\s*\{/,
                `proxy: {\n      '${routePrefix}': {\n        target: 'http://localhost:5000',\n        changeOrigin: true\n      },`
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
                changed: true
            };
        }

        const updated = source.replace(
            /server\s*:\s*\{/,
            `server: {\n    proxy: {\n      '${routePrefix}': {\n        target: 'http://localhost:5000',\n        changeOrigin: true\n      }\n    },`
        );

        return {
            source: updated,
            changed: updated !== source
        };
    }

    return {
        source,
        changed: false,
        instructions: [
            `Add Vite server.proxy for ${routePrefix} targeting the Express backend.`
        ]
    };
}

function wrapMainWithProvider(source) {

    if (source.includes('AiBitProvider')) {
        return {
            source,
            changed: false
        };
    }

    let updated = source;
    let changed = false;

    const importResult = insertAfterLastImport(
        updated,
        "import { AiBitProvider } from '@aqsatahir650/practice-core-react';"
    );

    updated = importResult.source;
    changed = changed || importResult.changed;

    if (
        /createRoot\([^)]*\)\.render\(\s*\(\s*<StrictMode>\s*<App\s*\/>\s*<\/StrictMode>\s*\)\s*\)/.test(
            updated
        )
    ) {

        updated = updated.replace(
            /createRoot\(([^)]*)\)\.render\(\s*\(\s*<StrictMode>\s*<App\s*\/>\s*<\/StrictMode>\s*\)\s*\)/,
            'createRoot($1).render(\n  (\n    <StrictMode>\n      <AiBitProvider authBaseUrl="/auth">\n        <App />\n      </AiBitProvider>\n    </StrictMode>\n  )\n)'
        );

        return {
            source: updated,
            changed: true
        };
    }

    if (
        /createRoot\([^)]*\)\.render\(\s*<App\s*\/>\s*\)/.test(
            updated
        )
    ) {

        updated = updated.replace(
            /createRoot\(([^)]*)\)\.render\(\s*<App\s*\/>\s*\)/,
            'createRoot($1).render(\n  <AiBitProvider authBaseUrl="/auth">\n    <App />\n  </AiBitProvider>\n)'
        );

        return {
            source: updated,
            changed: true
        };
    }

    return {
        source: updated,
        changed,
        instructions: [
            'Wrap the React root with <AiBitProvider authBaseUrl="/auth"> manually.'
        ]
    };
}

function ensureAuthRoutes(source) {

    if (
        source.includes('./modules/auth') ||
        source.includes('src/modules/auth')
    ) {
        return {
            source,
            changed: false
        };
    }

    let updated = source;
    let changed = false;

    const importResult = insertAfterLastImport(
        updated,
        "import { Login, Register } from './modules/auth';"
    );

    updated = importResult.source;
    changed = changed || importResult.changed;

    if (!/react-router|BrowserRouter|Routes/.test(updated)) {

        return {
            source: updated,
            changed,
            instructions: [
                'Add Login/Register routes using the installed auth module components.'
            ]
        };
    }

    if (/<Routes[^>]*>/.test(updated)) {

        updated = updated.replace(
            /<Routes([^>]*)>/,
            `<Routes$1>\n      <Route path="/login" element={<Login apiUrl="/auth" />} />\n      <Route path="/register" element={<Register apiUrl="/auth" />} />`
        );

        return {
            source: updated,
            changed: true
        };
    }

    return {
        source: updated,
        changed,
        instructions: [
            'Insert Login and Register routes into the existing router.'
        ]
    };
}

function ensureBackendMount(source) {

    if (source.includes('mountAuthModule')) {
        return {
            source,
            changed: false
        };
    }

    let updated = source;
    let changed = false;

    const importResult = insertAfterLastImport(
        updated,
        "import { mountAuthModule } from './modules/auth/index.js';"
    );

    updated = importResult.source;
    changed = changed || importResult.changed;

    if (hasRouteMount(updated, '/auth')) {
        return {
            source: updated,
            changed,
            conflicts: [
                'Existing /auth route mount detected. Resolve manually before automatic mounting.'
            ]
        };
    }

    const mountBlock = `

const auth = mountAuthModule(app, {
    database: db,
    sessionSecret: process.env.SESSION_SECRET,
    routePrefix: '/auth'
});
`;

    if (/\bapp\.listen\s*\(/.test(updated)) {

        updated = updated.replace(
            /\bapp\.listen\s*\(/,
            `${mountBlock}\napp.listen(`
        );

        return {
            source: updated,
            changed: true,
            notes: hasJsonParser(updated)
                ? ['Existing JSON parser preserved']
                : [
                    'Ensure express.json() is registered before auth routes if not already present.'
                ]
        };
    }

    return {
        source: updated,
        changed,
        instructions: [
            'Call mountAuthModule(app, { database: db }) after the Express app and MySQL connection are created.'
        ]
    };
}

function writeUpdatedFile(file, previous, next) {

    if (previous === next) {
        return false;
    }

    const backup = `${file}.aibit-backup`;

    if (!fs.existsSync(backup)) {
        fs.copyFileSync(file, backup);
    }

    fs.writeFileSync(file, next, 'utf8');
    return true;
}

function planApplicationIntegration(
    moduleName,
    project
) {

    const definition =
        INTEGRATION_MANIFEST.modules[moduleName];

    if (!definition) {
        throw new Error(
            `No integration adapter for module: ${moduleName}`
        );
    }

    const frontend = detectFrontendEntries(
        project.frontendDir ||
        project.frontend.directory
    );

    const backend = detectBackendEntries(
        project.backendDir ||
        project.backend.directory
    );

    const blockers = [];
    const instructions = [];

    if (frontend.ambiguous || !frontend.appFile) {
        blockers.push(
            'Ambiguous or missing frontend App entry. Provide precise integration manually.'
        );
    }

    if (backend.ambiguous || !backend.serverFile) {
        blockers.push(
            'Ambiguous or missing backend server entry. Provide precise integration manually.'
        );
    }

    if (!frontend.mainFile) {
        instructions.push(
            'Could not detect main.jsx; wrap AiBitProvider manually.'
        );
    }

    return {
        module: moduleName,
        frontend,
        backend,
        blockers,
        instructions,
        supported: blockers.length === 0
    };
}

function applyApplicationIntegration(
    moduleName,
    project,
    { apply = false } = {}
) {

    const plan = planApplicationIntegration(
        moduleName,
        project
    );

    if (!plan.supported) {
        return {
            ...plan,
            applied: false
        };
    }

    const changes = [];
    const instructions = [...plan.instructions];

    const serverPreflightSource = readTextFile(
        plan.backend.serverFile
    );
    
    const serverPreflight = ensureBackendMount(
        serverPreflightSource
    );
    
    if (serverPreflight.conflicts?.length) {
    
        return {
            ...plan,
            applied: false,
            blockers: serverPreflight.conflicts,
            instructions
        };
    }

    const appSource = readTextFile(plan.frontend.appFile);
    const appResult = ensureAuthRoutes(appSource);

    if (appResult.instructions) {
        instructions.push(...appResult.instructions);
    }

    if (apply && appResult.changed) {
        writeUpdatedFile(
            plan.frontend.appFile,
            appSource,
            appResult.source
        );
        changes.push(plan.frontend.appFile);
    } else if (appResult.changed) {
        changes.push(plan.frontend.appFile);
    }

    if (plan.frontend.mainFile) {

        const mainSource = readTextFile(
            plan.frontend.mainFile
        );

        const mainResult =
            wrapMainWithProvider(mainSource);

        if (mainResult.instructions) {
            instructions.push(
                ...mainResult.instructions
            );
        }

        if (apply && mainResult.changed) {
            writeUpdatedFile(
                plan.frontend.mainFile,
                mainSource,
                mainResult.source
            );
            changes.push(plan.frontend.mainFile);
        } else if (mainResult.changed) {
            changes.push(plan.frontend.mainFile);
        }
    }

    if (plan.frontend.viteFile) {

        const viteSource = readTextFile(
            plan.frontend.viteFile
        );

        const viteResult = ensureViteProxy(
            viteSource,
            '/auth'
        );

        if (viteResult.instructions) {
            instructions.push(
                ...viteResult.instructions
            );
        }

        if (apply && viteResult.changed) {
            writeUpdatedFile(
                plan.frontend.viteFile,
                viteSource,
                viteResult.source
            );
            changes.push(plan.frontend.viteFile);
        } else if (viteResult.changed) {
            changes.push(plan.frontend.viteFile);
        }
    }

    const serverSource = readTextFile(
        plan.backend.serverFile
    );

    const serverResult =
        ensureBackendMount(serverSource);

    if (serverResult.conflicts) {
        return {
            ...plan,
            applied: false,
            blockers: serverResult.conflicts,
            instructions
        };
    }

    if (serverResult.instructions) {
        instructions.push(
            ...serverResult.instructions
        );
    }

    if (apply && serverResult.changed) {
        writeUpdatedFile(
            plan.backend.serverFile,
            serverSource,
            serverResult.source
        );
        changes.push(plan.backend.serverFile);
    } else if (serverResult.changed) {
        changes.push(plan.backend.serverFile);
    }

    return {
        ...plan,
        applied: apply,
        changes,
        instructions
    };
}

module.exports = {
    INTEGRATION_MANIFEST,
    planApplicationIntegration,
    applyApplicationIntegration,
    detectFrontendEntries,
    detectBackendEntries
};
