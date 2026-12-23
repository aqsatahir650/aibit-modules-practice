const fs = require('node:fs');
const path = require('node:path');

const {
    CUSTOMER_PAGES,
    ADMIN_PAGES,
    customerPageParts,
    selectedUiRouteList,
    PROVIDER_NAME,
    DEFAULT_ROUTE_PREFIX,
    DEFAULT_MODULE_DESTINATION,
    DEFAULT_ADMIN_DESTINATION
} = require('./nextjs-auth-advanced');

const {
    insertAfterLastImport,
    ensurePathRouterInMain
} = require('./vite-auth-routing');

/*
 * Vite React adapter for `auth-advanced`.
 *
 * Reuses the Next App Router page/feature tables and Express mount.
 * Generates a Vite-friendly AuthAdvancedProvider (browser navigation
 * adapter + relative API base) and either:
 *   - injects React Router routes when the app already uses a router, or
 *   - installs a path-based AiBitAuthAdvancedPathRouter wrapper.
 */

function extensionForLanguage(language) {
    return language === 'typescript' ? 'tsx' : 'jsx';
}

function enabled(features, ids) {

    if (!ids) {
        return true;
    }

    return ids.some(id => features?.[id] === true);
}

function importPathFor(fromFile, frontendDir, destination) {

    const target = path.join(
        frontendDir,
        ...destination.split('/')
    );

    let relative = path
        .relative(path.dirname(fromFile), target)
        .split(path.sep)
        .join('/');

    if (!relative.startsWith('.')) {
        relative = `./${relative}`;
    }

    return relative;
}

function readTextFile(file) {

    const stat = fs.lstatSync(file);

    if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error(`Unsafe file: ${file}`);
    }

    return fs.readFileSync(file, 'utf8');
}

function writeUpdatedFile(file, _previous, next) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, next, 'utf8');
}

function providerSource(language, importPath, routePrefix) {

    const typed = language === 'typescript';

    return (
        (typed ? "import type { ReactNode } from 'react';\n" : '') +
        `import { AuthProvider, createBrowserNavigationAdapter } from '${importPath}';\n\n` +
        'const authConfig = {\n' +
        `  apiBaseUrl: (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_AUTH_API_URL) || '${routePrefix}'\n` +
        '};\n\n' +
        'const navigationAdapter = createBrowserNavigationAdapter();\n\n' +
        (
            typed
                ? `export function ${PROVIDER_NAME}({ children }: { children: ReactNode }) {\n`
                : `export function ${PROVIDER_NAME}({ children }) {\n`
        ) +
        '  return (\n' +
        '    <AuthProvider\n' +
        '      config={authConfig}\n' +
        '      navigationAdapter={navigationAdapter}\n' +
        '    >\n' +
        '      {children}\n' +
        '    </AuthProvider>\n' +
        '  );\n' +
        '}\n\n' +
        `export default ${PROVIDER_NAME};\n`
    );
}

function pageElementSource(page, features, isAdmin) {

    if (isAdmin) {
        return `<${page.tag} />`;
    }

    const parts = customerPageParts(page, features);
    const chunks = [];

    if (page.protected) {
        chunks.push('<ProtectedRoute>');
    }

    if (page.layout) {
        chunks.push('<AuthLayout>');
    }

    for (const part of parts) {
        chunks.push(`<${part.tag} />`);
    }

    if (page.layout) {
        chunks.push('</AuthLayout>');
    }

    if (page.protected) {
        chunks.push('</ProtectedRoute>');
    }

    return chunks.join('');
}

function collectRouteDefs(features, installAdmin) {

    const customer = CUSTOMER_PAGES
        .filter(page =>
            enabled(features, page.anyOf) &&
            customerPageParts(page, features).length > 0
        )
        .map(page => ({
            ...page,
            admin: false,
            element: pageElementSource(page, features, false)
        }));

    const admin = installAdmin
        ? ADMIN_PAGES
            .filter(page => enabled(features, page.anyOf))
            .map(page => ({
                ...page,
                admin: true,
                element: pageElementSource(page, features, true)
            }))
        : [];

    return [...customer, ...admin];
}

function collectImportNames(routes, features) {

    const names = new Set();

    for (const page of routes) {

        if (page.admin) {
            names.add(page.tag);
            continue;
        }

        if (page.layout) {
            names.add('AuthLayout');
        }

        if (page.protected) {
            names.add('ProtectedRoute');
        }

        for (const part of customerPageParts(page, features)) {
            names.add(part.tag);
        }
    }

    return [...names];
}

function buildAdvancedPathRouterSource({
    features,
    installAdmin,
    moduleImport,
    adminImport
}) {

    const routes = collectRouteDefs(features, installAdmin);
    const customerNames = collectImportNames(
        routes.filter(route => !route.admin),
        features
    );
    const adminNames = collectImportNames(
        routes.filter(route => route.admin),
        features
    );

    const lines = [];

    lines.push("import { useEffect, useState } from 'react';");

    if (customerNames.length) {
        lines.push(
            `import { ${customerNames.join(', ')} } from '${moduleImport}';`
        );
    }

    if (adminNames.length) {
        lines.push(
            `import { ${adminNames.join(', ')}, AuthAdminProvider, AdminGuard } from '${adminImport}';`
        );
        lines.push('');
        lines.push('const adminConfig = {');
        lines.push(
            `  apiBaseUrl: (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_AUTH_API_URL) || '${DEFAULT_ROUTE_PREFIX}'`
        );
        lines.push('};');
    }

    lines.push('');
    lines.push('');
    lines.push('function readBrowserLocation() {');
    lines.push("  if (typeof window === 'undefined') {");
    lines.push("    return { pathname: '/', search: '', hash: '' };");
    lines.push('  }');
    lines.push('  return {');
    lines.push('    pathname: window.location.pathname,');
    lines.push('    search: window.location.search,');
    lines.push('    hash: window.location.hash');
    lines.push('  };');
    lines.push('}');
    lines.push('');
    lines.push('function useBrowserLocation() {');
    lines.push('  const [location, setLocation] = useState(readBrowserLocation);');
    lines.push('');
    lines.push('  useEffect(() => {');
    lines.push('    const sync = () => setLocation(readBrowserLocation());');
    lines.push("    window.addEventListener('popstate', sync);");
    lines.push("    window.addEventListener('hashchange', sync);");
    lines.push('    return () => {');
    lines.push("      window.removeEventListener('popstate', sync);");
    lines.push("      window.removeEventListener('hashchange', sync);");
    lines.push('    };');
    lines.push('  }, []);');
    lines.push('');
    lines.push('  return location;');
    lines.push('}');
    lines.push('');
    lines.push(
        'export function AiBitAuthAdvancedPathRouter({ children }) {'
    );
    lines.push('  const { pathname } = useBrowserLocation();');
    lines.push('');

    for (const page of routes.filter(route => !route.admin)) {
        lines.push(`  if (pathname === '${page.route}') {`);
        lines.push(`    return (${page.element});`);
        lines.push('  }');
        lines.push('');
    }

    for (const page of routes.filter(route => route.admin)) {
        lines.push(`  if (pathname === '${page.route}') {`);
        lines.push('    return (');
        lines.push('      <AuthAdminProvider config={adminConfig}>');
        lines.push('        <AdminGuard>');
        lines.push(`          ${page.element}`);
        lines.push('        </AdminGuard>');
        lines.push('      </AuthAdminProvider>');
        lines.push('    );');
        lines.push('  }');
        lines.push('');
    }

    lines.push('  return children;');
    lines.push('}');
    lines.push('');
    lines.push('export default AiBitAuthAdvancedPathRouter;');
    lines.push('');

    return lines.join('\n');
}

function allUiFeatures() {

    const features = {};

    for (const page of [...CUSTOMER_PAGES, ...ADMIN_PAGES]) {

        for (const id of page.anyOf || []) {
            features[id] = true;
        }

        for (const part of page.parts || []) {
            for (const id of part.anyOf || []) {
                features[id] = true;
            }
        }
    }

    return features;
}

function generatedRouteSnippet(page) {

    if (page.admin) {
        return (
            `      <Route path="${page.route}" element={(\n` +
            '        <AuthAdminProvider config={{ apiBaseUrl: (typeof import.meta !== \'undefined\' && import.meta.env && import.meta.env.VITE_AUTH_API_URL) || \'/api/v1/auth\' }}>\n' +
            '          <AdminGuard>\n' +
            `            <${page.tag} />\n` +
            '          </AdminGuard>\n' +
            '        </AuthAdminProvider>\n' +
            '      )} />'
        );
    }

    return (
        `      <Route path="${page.route}" element={<>${page.element}</>} />`
    );
}

function looksLikeGeneratedAuthRoute(snippet, page) {

    if (page.admin) {
        return /AuthAdminProvider/.test(snippet) &&
            new RegExp(`<${page.tag}\\s*/>`).test(snippet);
    }

    return /element=\{\s*<>/.test(snippet) &&
        (
            /AuthLayout|ProtectedRoute/.test(snippet) ||
            new RegExp(
                (page.parts || [])
                    .map(part => part.tag)
                    .concat(['LoginForm', 'RegisterForm', 'ProfileScreen'])
                    .join('|')
            ).test(snippet)
        );
}

function isGeneratedAdvancedPathRouter(source) {

    return (
        /import \{ useEffect, useState \} from 'react';/.test(source) &&
        /export function AiBitAuthAdvancedPathRouter/.test(source) &&
        /export default AiBitAuthAdvancedPathRouter;/.test(source)
    );
}

function ensureAdvancedAuthRoutes(
    source,
    routes,
    features = null,
    allRoutes = null
) {

    let updated = source;
    let changed = false;
    const missing = [];

    if (!/<Routes[^>]*>/.test(updated)) {
        return {
            source,
            changed: false,
            complete: false,
            instructions: [
                'Add React Router <Routes> entries for authentication pages, or remove react-router so AiBit can install a path router.'
            ]
        };
    }

    const selected = new Set(routes.map(page => page.route));
    const candidates = allRoutes || routes;

    for (const page of candidates) {

        const escaped = page.route.replace(
            /[.*+?^${}()|[\]\\]/g,
            '\\$&'
        );
        const routePattern = new RegExp(
            `\\n?[ \\t]*<Route\\s+path=["']${escaped}["'][\\s\\S]*?/>`
        );
        const match = updated.match(routePattern);

        if (!selected.has(page.route)) {

            if (match && looksLikeGeneratedAuthRoute(match[0], page)) {
                updated = updated.replace(match[0], '');
                changed = true;
            }

            continue;
        }

        if (!match) {
            missing.push(page);
            continue;
        }

        const desired = generatedRouteSnippet({
            ...page,
            element: page.element || pageElementSource(
                page,
                features,
                Boolean(page.admin)
            )
        });

        if (
            match[0].trim() !== desired.trim() &&
            looksLikeGeneratedAuthRoute(match[0], page)
        ) {
            updated = updated.replace(match[0], `\n${desired}`);
            changed = true;
        }
    }

    if (!missing.length) {
        return {
            source: updated,
            changed,
            complete: true
        };
    }

    const allCustomer = [
        ...new Set(
            missing
                .filter(page => !page.admin)
                .flatMap(page => {
                    const tags = [];
                    if (page.layout) tags.push('AuthLayout');
                    if (page.protected) tags.push('ProtectedRoute');
                    tags.push(
                        ...customerPageParts(page, features)
                            .map(part => part.tag)
                    );
                    return tags;
                })
        )
    ];

    const allAdmin = [
        ...new Set(
            missing
                .filter(page => page.admin)
                .map(page => page.tag)
        )
    ];

    if (allCustomer.length) {

        const statement =
            `import { ${allCustomer.join(', ')} } from './modules/auth-advanced';`;

        if (!updated.includes("from './modules/auth-advanced'") &&
            !updated.includes('from "./modules/auth-advanced"')
        ) {
            const inserted = insertAfterLastImport(
                updated,
                statement
            );
            updated = inserted.source;
            changed = changed || inserted.changed;
        }
    }

    if (allAdmin.length) {

        const statement =
            `import { ${allAdmin.join(', ')}, AuthAdminProvider, AdminGuard } from './modules/auth-admin';`;

        if (!updated.includes("from './modules/auth-admin'") &&
            !updated.includes('from "./modules/auth-admin"')
        ) {
            const inserted = insertAfterLastImport(
                updated,
                statement
            );
            updated = inserted.source;
            changed = changed || inserted.changed;
        }
    }

    const routeSnippets = missing.map(page =>
        generatedRouteSnippet(page)
    ).join('\n');

    const next = updated.replace(
        /<Routes([^>]*)>/,
        `<Routes$1>\n${routeSnippets}`
    );

    if (next === updated) {
        return {
            source: updated,
            changed,
            complete: false,
            instructions: [
                'Could not inject authentication routes into <Routes>. Add them manually.'
            ]
        };
    }

    return {
        source: next,
        changed: true,
        complete: true
    };
}

function wrapMainWithAdvancedProvider(source, providerImportPath) {

    const {
        wrapCreateRootWithProvider
    } = require('./react-root');

    return wrapCreateRootWithProvider(source, {
        providerName: PROVIDER_NAME,
        providerImportPath,
        openTag: PROVIDER_NAME,
        closeTag: PROVIDER_NAME
    });
}

function ensureAdvancedPathRouterInMain(source, routerImportPath) {

    // Reuse basic-auth wrapper heuristics with the advanced router name.
    const renamed = source
        .replace(/AiBitAuthPathRouter/g, 'AiBitAuthAdvancedPathRouter');

    // If we already swapped names incorrectly on a basic router, start fresh.
    void renamed;

    let updated = source;
    let changed = false;

    const importStatement =
        `import { AiBitAuthAdvancedPathRouter } from '${routerImportPath}';`;

    if (!updated.includes('AiBitAuthAdvancedPathRouter')) {
        const inserted = insertAfterLastImport(
            updated,
            importStatement
        );
        updated = inserted.source;
        changed = changed || inserted.changed;
    }

    if (/<AiBitAuthAdvancedPathRouter[\s>]/.test(updated)) {
        const providerPresent = new RegExp(
            '<' + PROVIDER_NAME + '[\\s>]'
        ).test(updated);

        return {
            source: updated,
            changed,
            complete: providerPresent,
            instructions: providerPresent
                ? undefined
                : [
                    'AuthAdvancedProvider import is present but the ' +
                    'provider element is missing around the path router.'
                ]
        };
    }

    if (new RegExp(`<${PROVIDER_NAME}([^>]*)>`).test(updated)) {

        const next = updated.replace(
            new RegExp(
                `<${PROVIDER_NAME}([^>]*)>([\\s\\S]*?)<\\/${PROVIDER_NAME}>`
            ),
            (full, attrs, inner) => {

                if (/AiBitAuthAdvancedPathRouter/.test(inner)) {
                    return full;
                }

                const trimmed = inner.trim();

                return (
                    `<${PROVIDER_NAME}${attrs}>\n` +
                    '        <AiBitAuthAdvancedPathRouter>\n' +
                    `          ${trimmed}\n` +
                    '        </AiBitAuthAdvancedPathRouter>\n' +
                    `      </${PROVIDER_NAME}>`
                );
            }
        );

        if (next !== updated) {
            return {
                source: next,
                changed: true,
                complete: true
            };
        }
    }

    // Fall back to the basic path-router insert helpers by temporarily
    // aliasing the component name through ensurePathRouterInMain-like wraps.
    const withAlias = ensurePathRouterInMain(
        updated.replace(
            /AiBitAuthAdvancedPathRouter/g,
            'AiBitAuthPathRouter'
        ),
        {
            routerImportPath,
            signupEnabled: true
        }
    );

    const restored = {
        ...withAlias,
        source: withAlias.source
            .replace(/AiBitAuthPathRouter/g, 'AiBitAuthAdvancedPathRouter')
    };

    return {
        source: restored.source,
        changed: changed || restored.changed,
        complete: restored.complete,
        instructions: restored.instructions
    };
}

function applyViteAuthAdvancedIntegration(
    frontendDir,
    {
        language = 'javascript',
        features = null,
        installAdmin = false,
        backendPort = null,
        routePrefix = DEFAULT_ROUTE_PREFIX,
        mainFile = null,
        appFile = null,
        viteFile = null,
        usesRouter = false,
        ensureViteProxy
    } = {},
    { apply = false } = {}
) {

    const ext = extensionForLanguage(language);
    const changes = [];
    const notes = [];
    const instructions = [];
    const blockers = [];
    let incomplete = false;

    const moduleDestination = DEFAULT_MODULE_DESTINATION;
    const adminDestination = DEFAULT_ADMIN_DESTINATION;

    const providerRelative = `src/aibit/${PROVIDER_NAME}.${ext}`;
    const providerFile = path.join(
        frontendDir,
        ...providerRelative.split('/')
    );

    const routerRelative =
        `src/aibit/AiBitAuthAdvancedPathRouter.${ext}`;
    const routerFile = path.join(
        frontendDir,
        ...routerRelative.split('/')
    );

    const routes = collectRouteDefs(features, installAdmin);
    const routeList = selectedUiRouteList(features, installAdmin);

    const write = (file, next) => {
        changes.push(file);
        if (apply) {
            writeUpdatedFile(file, null, next);
        }
    };

    // 1) Provider
    const providerImport = importPathFor(
        providerFile,
        frontendDir,
        moduleDestination
    );

    const desiredProvider = providerSource(
        language,
        providerImport,
        routePrefix
    );

    if (!fs.existsSync(providerFile)) {
        write(providerFile, desiredProvider);
    } else {
        const current = readTextFile(providerFile);
        if (current !== desiredProvider) {
            if (new RegExp(PROVIDER_NAME).test(current)) {
                notes.push('Existing AuthAdvancedProvider retained');
            } else {
                blockers.push(
                    `Existing ${providerRelative} is not an AiBit-generated provider.`
                );
            }
        }
    }

    if (blockers.length) {
        return {
            applied: false,
            complete: false,
            status: 'blocked',
            blockers,
            changes: [],
            instructions,
            notes,
            routes: routeList
        };
    }

    // 2) Routing
    if (usesRouter && appFile && fs.existsSync(appFile)) {

        const appSource = readTextFile(appFile);
        const routeResult = ensureAdvancedAuthRoutes(
            appSource,
            routes,
            features,
            collectRouteDefs(allUiFeatures(), true)
        );

        if (routeResult.instructions) {
            instructions.push(...routeResult.instructions);
        }

        if (!routeResult.complete) {
            incomplete = true;
        }

        if (routeResult.changed) {
            write(appFile, routeResult.source);
        }

    } else {

        const moduleImport = importPathFor(
            routerFile,
            frontendDir,
            moduleDestination
        );

        const adminImport = importPathFor(
            routerFile,
            frontendDir,
            adminDestination
        );

        const desiredRouter = buildAdvancedPathRouterSource({
            features,
            installAdmin,
            moduleImport,
            adminImport
        });

        if (!fs.existsSync(routerFile)) {
            write(routerFile, desiredRouter);
        } else {
            const currentRouter = readTextFile(routerFile);

            if (currentRouter === desiredRouter) {
                // already synchronized
            } else if (isGeneratedAdvancedPathRouter(currentRouter)) {
                write(routerFile, desiredRouter);
            } else {
                notes.push(
                    'Existing AuthAdvanced path router retained'
                );
            }
        }
    }

    // 3) Wrap main with provider (+ path router when needed)
    if (mainFile && fs.existsSync(mainFile)) {

        let mainSource = readTextFile(mainFile);

        const providerFromMain = `./${path.relative(
            path.dirname(mainFile),
            providerFile
        ).split(path.sep).join('/')}`;

        const providerWrap = wrapMainWithAdvancedProvider(
            mainSource,
            providerFromMain
        );

        mainSource = providerWrap.source;

        if (providerWrap.instructions) {
            instructions.push(...providerWrap.instructions);
        }

        if (!providerWrap.complete) {
            incomplete = true;
        }

        if (!usesRouter) {

            const routerFromMain = `./${path.relative(
                path.dirname(mainFile),
                routerFile
            ).split(path.sep).join('/')}`;

            const routerWrap = ensureAdvancedPathRouterInMain(
                mainSource,
                routerFromMain
            );

            mainSource = routerWrap.source;

            if (routerWrap.instructions) {
                instructions.push(...routerWrap.instructions);
            }

            if (!routerWrap.complete) {
                incomplete = true;
            }
        }

        if (mainSource !== readTextFile(mainFile)) {
            write(mainFile, mainSource);
        }

    } else {
        incomplete = true;
        instructions.push(
            `Wrap the application root with <${PROVIDER_NAME}> manually.`
        );
    }

    // 4) Vite proxy
    if (viteFile && fs.existsSync(viteFile) && ensureViteProxy) {

        const viteSource = readTextFile(viteFile);
        const viteResult = ensureViteProxy(
            viteSource,
            routePrefix,
            { backendPort }
        );

        if (viteResult.blockers?.length) {
            blockers.push(...viteResult.blockers);
        }

        if (viteResult.conflicts?.length) {
            blockers.push(...viteResult.conflicts);
        }

        if (viteResult.instructions) {
            instructions.push(...viteResult.instructions);
            incomplete = true;
        }

        if (viteResult.note) {
            notes.push(viteResult.note);
        }

        if (viteResult.changed) {
            write(viteFile, viteResult.source);
        }
    } else if (!viteFile) {
        incomplete = true;
        instructions.push(
            `Add a Vite proxy for ${routePrefix} targeting the Express backend.`
        );
    }

    if (blockers.length) {
        return {
            applied: false,
            complete: false,
            status: 'blocked',
            blockers,
            changes,
            instructions,
            notes,
            routes: routeList
        };
    }

    const complete = !incomplete;

    return {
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
        blockers: [],
        routes: routeList,
        adapter: 'vite-react'
    };
}

module.exports = {
    applyViteAuthAdvancedIntegration,
    buildAdvancedPathRouterSource,
    providerSource,
    collectRouteDefs,
    ensureAdvancedAuthRoutes,
    isGeneratedAdvancedPathRouter,
    PROVIDER_NAME,
    DEFAULT_ROUTE_PREFIX
};
