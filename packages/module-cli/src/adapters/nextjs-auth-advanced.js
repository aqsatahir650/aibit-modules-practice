const fs = require('node:fs');
const path = require('node:path');

const {
    findNextConfig,
    ensureNextAuthRewrite,
    createDefaultNextConfig,
    writeUpdatedFile,
    readTextFile,
    resolveProviderImportFrom
} = require('./nextjs-auth');

/*
 * Next.js App Router adapter for `auth-advanced`.
 *
 * - Generates an AuthAdvancedProvider client wrapper and wires it into
 *   the root layout.
 * - Generates pages only for the UI routes the selected features need.
 * - Generates /admin/* pages (plus an admin layout) only when the admin
 *   target is installed.
 * - Adds an API rewrite from the backend auth prefix to the backend.
 *
 * Only the App Router is supported for Next.js. The Pages Router is
 * reported as a blocker. Vite React projects use vite-auth-advanced.
 *
 * PAGE FEATURE REQUIREMENTS mirror the module manifest's file/route
 * ownership. The auth-advanced install test verifies that every
 * generated page only imports exports that exist in the installed,
 * feature-filtered barrels.
 */

const DEFAULT_ROUTE_PREFIX = '/api/v1/auth';
const DEFAULT_MODULE_DESTINATION = 'src/modules/auth-advanced';
const DEFAULT_ADMIN_DESTINATION = 'src/modules/auth-admin';
const PROVIDER_NAME = 'AuthAdvancedProvider';

const CUSTOMER_PAGES = [
    {
        route: '/login',
        component: 'LoginPage',
        anyOf: null,
        layout: true,
        // Only the always-installed LoginForm; social/passkey
        // buttons are rendered inside it when their features exist.
        parts: [{ tag: 'LoginForm' }]
    },
    {
        route: '/register',
        component: 'RegisterPage',
        anyOf: ['signup'],
        layout: true,
        parts: [{ tag: 'RegisterForm' }]
    },
    {
        route: '/forgot-password',
        component: 'ForgotPasswordPage',
        anyOf: ['forgot-password'],
        layout: true,
        parts: [{ tag: 'ForgotPasswordForm' }]
    },
    {
        route: '/reset-password',
        component: 'ResetPasswordPage',
        anyOf: ['reset-password'],
        layout: true,
        parts: [{ tag: 'ResetPasswordForm' }]
    },
    {
        route: '/verify-email',
        component: 'VerifyEmailPage',
        anyOf: ['email-verification'],
        layout: true,
        parts: [{ tag: 'EmailVerificationForm' }]
    },
    {
        route: '/verify-otp',
        component: 'VerifyOtpPage',
        anyOf: ['email-otp', 'passwordless-login'],
        layout: true,
        parts: [{ tag: 'OtpVerificationForm' }]
    },
    {
        route: '/mfa',
        component: 'MfaChallengePage',
        anyOf: ['two-factor-authentication', 'recovery-codes'],
        layout: true,
        parts: [{ tag: 'MFAChallengeForm' }]
    },
    {
        route: '/profile',
        component: 'ProfilePage',
        anyOf: null,
        layout: true,
        protected: true,
        parts: [{ tag: 'ProfileScreen' }]
    },
    {
        route: '/account/security',
        component: 'AccountSecurityPage',
        anyOf: [
            'change-password',
            'two-factor-authentication',
            'passkeys'
        ],
        layout: true,
        protected: true,
        parts: [
            { tag: 'ChangePasswordForm', anyOf: ['change-password'] },
            { tag: 'MFASetupForm', anyOf: ['two-factor-authentication'] },
            { tag: 'PasskeyManagement', anyOf: ['passkeys'] }
        ]
    },
    {
        route: '/account/sessions',
        component: 'AccountSessionsPage',
        anyOf: ['session-management'],
        layout: true,
        protected: true,
        parts: [{ tag: 'SessionList' }]
    },
    {
        route: '/account/settings',
        component: 'AccountSettingsPage',
        anyOf: [
            'change-email',
            'logout-all-devices',
            'account-deactivation',
            'account-deletion'
        ],
        layout: true,
        protected: true,
        parts: [{ tag: 'AccountSettings' }]
    }
];

const ADMIN_PAGES = [
    {
        route: '/admin/users',
        component: 'AdminUsersPage',
        anyOf: ['admin-user-management'],
        tag: 'AdminUserManagement'
    },
    {
        route: '/admin/roles',
        component: 'AdminRolesPage',
        anyOf: ['role-management'],
        tag: 'AdminRoleManagement'
    },
    {
        route: '/admin/permissions',
        component: 'AdminPermissionsPage',
        anyOf: ['permission-management'],
        tag: 'AdminPermissionManagement'
    },
    {
        route: '/admin/invitations',
        component: 'AdminInvitationsPage',
        anyOf: ['invitation-registration'],
        tag: 'AdminInvitationManagement'
    },
    {
        route: '/admin/audit-logs',
        component: 'AdminAuditLogsPage',
        anyOf: ['security-audit-logs'],
        tag: 'AdminAuditLogViewer'
    },
    {
        route: '/admin/settings',
        component: 'AdminSettingsPage',
        anyOf: ['admin-auth-settings'],
        tag: 'AdminAuthSettingsPanel'
    }
];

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

function routeFile(appRoot, route, ext) {
    return path.join(
        appRoot,
        ...route.split('/').filter(Boolean),
        `page.${ext}`
    );
}

function providerSource(language, importPath) {

    const typed = language === 'typescript';

    return (
        "'use client';\n\n" +
        (typed ? "import type { ReactNode } from 'react';\n" : '') +
        "import { useRouter } from 'next/navigation';\n" +
        `import { AuthProvider, createNextNavigationAdapter } from '${importPath}';\n\n` +
        '// Kept at module level so the client config identity is stable.\n' +
        'const authConfig = {\n' +
        `  apiBaseUrl: process.env.NEXT_PUBLIC_AUTH_API_URL || '${DEFAULT_ROUTE_PREFIX}'\n` +
        '};\n\n' +
        (
            typed
                ? `export function ${PROVIDER_NAME}({ children }: { children: ReactNode }) {\n`
                : `export function ${PROVIDER_NAME}({ children }) {\n`
        ) +
        '  const router = useRouter();\n\n' +
        '  return (\n' +
        '    <AuthProvider\n' +
        '      config={authConfig}\n' +
        '      navigationAdapter={createNextNavigationAdapter(router)}\n' +
        '    >\n' +
        '      {children}\n' +
        '    </AuthProvider>\n' +
        '  );\n' +
        '}\n'
    );
}

function customerPageParts(page, features) {
    return (page.parts || []).filter(part =>
        enabled(features, part.anyOf || null)
    );
}

function customerPageSource(page, features, importPath) {

    const parts = customerPageParts(page, features);
    const names = [
        ...(page.layout ? ['AuthLayout'] : []),
        ...(page.protected ? ['ProtectedRoute'] : []),
        ...parts.map(part => part.tag)
    ];

    const lines = [];
    let indent = 4;

    const open = (tag) => {
        lines.push(`${' '.repeat(indent)}<${tag}>`);
        indent += 2;
    };

    const close = (tag) => {
        indent -= 2;
        lines.push(`${' '.repeat(indent)}</${tag}>`);
    };

    if (page.protected) open('ProtectedRoute');
    if (page.layout) open('AuthLayout');

    for (const part of parts) {
        lines.push(`${' '.repeat(indent)}<${part.tag} />`);
    }

    if (page.layout) close('AuthLayout');
    if (page.protected) close('ProtectedRoute');

    return (
        "'use client';\n\n" +
        `import { ${names.join(', ')} } from '${importPath}';\n\n` +
        `export default function ${page.component}() {\n` +
        '  return (\n' +
        `${lines.join('\n')}\n` +
        '  );\n' +
        '}\n'
    );
}

function adminPageSource(page, importPath) {

    return (
        "'use client';\n\n" +
        `import { ${page.tag} } from '${importPath}';\n\n` +
        `export default function ${page.component}() {\n` +
        `  return <${page.tag} />;\n` +
        '}\n'
    );
}

function adminLayoutSource(language, importPath) {

    const typed = language === 'typescript';

    return (
        "'use client';\n\n" +
        (typed ? "import type { ReactNode } from 'react';\n" : '') +
        `import { AuthAdminProvider, AdminGuard } from '${importPath}';\n\n` +
        'const adminConfig = {\n' +
        `  apiBaseUrl: process.env.NEXT_PUBLIC_AUTH_API_URL || '${DEFAULT_ROUTE_PREFIX}'\n` +
        '};\n\n' +
        (
            typed
                ? 'export default function AdminLayout({ children }: { children: ReactNode }) {\n'
                : 'export default function AdminLayout({ children }) {\n'
        ) +
        '  return (\n' +
        '    <AuthAdminProvider config={adminConfig}>\n' +
        '      <AdminGuard>{children}</AdminGuard>\n' +
        '    </AuthAdminProvider>\n' +
        '  );\n' +
        '}\n'
    );
}

function ensureProviderInLayout(source, providerImport) {

    const wrapped = new RegExp(`<${PROVIDER_NAME}>`);

    if (wrapped.test(source)) {
        return { source, changed: false, complete: true };
    }

    if (new RegExp(PROVIDER_NAME).test(source)) {
        return {
            source,
            changed: false,
            complete: false,
            instructions: [
                `Wrap layout children with <${PROVIDER_NAME}> manually.`
            ]
        };
    }

    let updated = source;
    const importLine =
        `import { ${PROVIDER_NAME} } from '${providerImport}';`;

    if (/^import\s/m.test(updated)) {

        const lines = updated.split(/\r?\n/);
        let lastImport = -1;

        for (let i = 0; i < lines.length; i++) {
            if (/^\s*import\s/.test(lines[i])) {
                lastImport = i;
            }
        }

        lines.splice(lastImport + 1, 0, importLine);
        updated = lines.join('\n');

    } else {
        updated = `${importLine}\n${updated}`;
    }

    if (/\{children\}/.test(updated)) {

        updated = updated.replace(
            /\{children\}/,
            `<${PROVIDER_NAME}>{children}</${PROVIDER_NAME}>`
        );

        return {
            source: updated,
            changed: updated !== source,
            complete: true
        };
    }

    return {
        source: updated,
        changed: updated !== source,
        complete: false,
        instructions: [
            `Wrap layout children with <${PROVIDER_NAME}> manually.`
        ]
    };
}

function findAppRoot(frontendDir) {

    return ['src/app', 'app']
        .map(relative => path.join(frontendDir, relative))
        .find(absolute =>
            fs.existsSync(absolute) &&
            fs.lstatSync(absolute).isDirectory()
        ) || null;
}

function buildPageEntries({
    frontendDir,
    appRoot,
    ext,
    features,
    installAdmin,
    language,
    moduleDestination,
    adminDestination
}) {

    const entries = [];

    for (const page of CUSTOMER_PAGES) {

        if (!enabled(features, page.anyOf)) {
            continue;
        }

        if (customerPageParts(page, features).length === 0) {
            continue;
        }

        const file = routeFile(appRoot, page.route, ext);

        entries.push({
            kind: 'page',
            route: page.route,
            file,
            desired: customerPageSource(
                page,
                features,
                importPathFor(file, frontendDir, moduleDestination)
            )
        });
    }

    if (installAdmin) {

        const adminPages = ADMIN_PAGES.filter(page =>
            enabled(features, page.anyOf)
        );

        if (adminPages.length > 0) {

            const layoutFile = path.join(
                appRoot,
                'admin',
                `layout.${ext}`
            );

            entries.push({
                kind: 'admin-layout',
                route: '/admin',
                file: layoutFile,
                desired: adminLayoutSource(
                    language,
                    importPathFor(
                        layoutFile,
                        frontendDir,
                        adminDestination
                    )
                )
            });

            for (const page of adminPages) {

                const file = routeFile(appRoot, page.route, ext);

                entries.push({
                    kind: 'admin-page',
                    route: page.route,
                    file,
                    desired: adminPageSource(
                        page,
                        importPathFor(
                            file,
                            frontendDir,
                            adminDestination
                        )
                    )
                });
            }
        }
    }

    return entries;
}

function isOwnedFile(source) {
    return /modules\/auth-(advanced|admin)/.test(source);
}

function featureIdsForPage(page) {

    const ids = new Set(page.anyOf || []);

    for (const part of page.parts || []) {
        for (const id of part.anyOf || []) {
            ids.add(id);
        }
    }

    return [...ids];
}

function generatedCustomerPageVariants(page, importPath) {

    const ids = featureIdsForPage(page);
    const variants = new Set();
    const total = ids.length === 0 ? 1 : (1 << ids.length);

    for (let mask = 0; mask < total; mask += 1) {

        const features = {};

        ids.forEach((id, index) => {
            features[id] = ids.length === 0
                ? true
                : Boolean(mask & (1 << index));
        });

        if (page.anyOf && !enabled(features, page.anyOf)) {
            continue;
        }

        if (customerPageParts(page, features).length === 0) {
            continue;
        }

        variants.add(customerPageSource(page, features, importPath));
    }

    return variants;
}

function isUnmodifiedGeneratedPage(current, page, importPath, admin) {

    if (admin) {
        return current === adminPageSource(page, importPath);
    }

    return generatedCustomerPageVariants(page, importPath).has(current);
}

function isInsideDirectory(parent, child) {

    const relative = path.relative(parent, child);

    return Boolean(relative) &&
        !relative.startsWith('..') &&
        !path.isAbsolute(relative);
}

function removeGeneratedPageFile(file, appRoot) {

    if (!fs.existsSync(file)) {
        return;
    }

    fs.unlinkSync(file);

    let directory = path.dirname(file);

    while (
        directory !== appRoot &&
        isInsideDirectory(appRoot, directory)
    ) {

        if (
            !fs.existsSync(directory) ||
            fs.readdirSync(directory).length > 0
        ) {
            break;
        }

        fs.rmdirSync(directory);
        directory = path.dirname(directory);
    }
}

function allPossiblePageEntries({
    frontendDir,
    appRoot,
    ext,
    moduleDestination,
    adminDestination
}) {

    const entries = [];

    for (const page of CUSTOMER_PAGES) {

        const file = routeFile(appRoot, page.route, ext);

        entries.push({
            kind: 'page',
            route: page.route,
            file,
            page,
            admin: false,
            importPath: importPathFor(
                file,
                frontendDir,
                moduleDestination
            )
        });
    }

    const layoutFile = path.join(
        appRoot,
        'admin',
        `layout.${ext}`
    );

    entries.push({
        kind: 'admin-layout',
        route: '/admin',
        file: layoutFile,
        page: null,
        admin: true,
        importPath: importPathFor(
            layoutFile,
            frontendDir,
            adminDestination
        )
    });

    for (const page of ADMIN_PAGES) {

        const file = routeFile(appRoot, page.route, ext);

        entries.push({
            kind: 'admin-page',
            route: page.route,
            file,
            page,
            admin: true,
            importPath: importPathFor(
                file,
                frontendDir,
                adminDestination
            )
        });
    }

    return entries;
}

function planNextAuthAdvancedIntegration(
    frontendDir,
    {
        language = 'javascript',
        router = 'app',
        features = {},
        installAdmin = false,
        backendPort = null,
        routePrefix = DEFAULT_ROUTE_PREFIX,
        moduleDestination = DEFAULT_MODULE_DESTINATION,
        adminDestination = DEFAULT_ADMIN_DESTINATION
    } = {}
) {

    const ext = extensionForLanguage(language);
    const blockers = [];
    const instructions = [];
    const notes = [];

    const base = {
        framework: 'nextjs',
        router,
        language,
        features,
        installAdmin: Boolean(installAdmin),
        backendPort,
        routePrefix,
        moduleDestination,
        adminDestination,
        instructions,
        notes
    };

    if (router !== 'app') {
        blockers.push(
            'auth-advanced supports the Next.js App Router only. ' +
            'The Pages Router is not supported.'
        );

        return {
            ...base,
            blockers,
            plannedFiles: [],
            complete: false
        };
    }

    const appRoot = findAppRoot(frontendDir);

    if (!appRoot) {
        blockers.push('Next.js App Router directory was not found.');

        return {
            ...base,
            blockers,
            plannedFiles: [],
            complete: false
        };
    }

    const layoutFile = [
        `layout.${ext}`,
        'layout.tsx',
        'layout.jsx',
        'layout.js',
        'layout.ts'
    ]
        .map(name => path.join(appRoot, name))
        .find(file => fs.existsSync(file));

    if (!layoutFile) {
        blockers.push('Next.js root layout was not found.');
    }

    const providerFile = path.join(
        appRoot.endsWith(path.join('src', 'app'))
            ? path.dirname(appRoot)
            : frontendDir,
        'components',
        `${PROVIDER_NAME}.${ext}`
    );

    const pages = buildPageEntries({
        frontendDir,
        appRoot,
        ext,
        features,
        installAdmin,
        language,
        moduleDestination,
        adminDestination
    });

    for (const page of pages) {

        if (!fs.existsSync(page.file)) {
            continue;
        }

        if (!isOwnedFile(readTextFile(page.file))) {
            blockers.push(
                `Existing ${page.route} page conflicts with authentication integration.`
            );
        }
    }

    // A same-route page in a different extension would shadow ours.
    for (const page of pages) {
        for (const other of ['jsx', 'tsx', 'js', 'ts']) {

            if (other === ext) {
                continue;
            }

            const sibling = page.file.replace(
                new RegExp(`\\.${ext}$`),
                `.${other}`
            );

            if (fs.existsSync(sibling) && !isOwnedFile(readTextFile(sibling))) {
                blockers.push(
                    `Existing ${page.route} page (${path.basename(sibling)}) conflicts with authentication integration.`
                );
            }
        }
    }

    if (!backendPort) {
        blockers.push(
            'Backend port could not be determined for Next.js rewrites.'
        );
    }

    const configFile = findNextConfig(frontendDir);

    const plannedFiles = [
        { kind: 'provider', file: providerFile },
        ...(layoutFile ? [{ kind: 'layout', file: layoutFile }] : []),
        ...pages.map(({ kind, route, file }) => ({ kind, route, file })),
        {
            kind: 'next-config',
            file: configFile || path.join(frontendDir, 'next.config.mjs'),
            create: !configFile
        }
    ];

    return {
        ...base,
        appRoot,
        layoutFile,
        providerFile,
        pages,
        routes: pages.map(page => page.route),
        blockers,
        plannedFiles,
        complete: blockers.length === 0
    };
}

function applyNextAuthAdvancedIntegration(
    frontendDir,
    options = {},
    { apply = false } = {}
) {

    const plan = planNextAuthAdvancedIntegration(
        frontendDir,
        options
    );

    if (!plan.complete) {
        return {
            ...plan,
            applied: false,
            changes: [],
            status: 'blocked'
        };
    }

    const changedFiles = [];
    const instructions = [...plan.instructions];
    const notes = [...plan.notes];
    let incomplete = false;

    const write = (file, previous, next) => {
        changedFiles.push(file);

        if (apply) {
            writeUpdatedFile(file, previous, next);
        }
    };

    // Provider wrapper
    const providerImportToModule = importPathFor(
        plan.providerFile,
        frontendDir,
        plan.moduleDestination
    );

    const desiredProvider = providerSource(
        plan.language,
        providerImportToModule
    );

    const currentProvider = fs.existsSync(plan.providerFile)
        ? readTextFile(plan.providerFile)
        : null;

    if (currentProvider === null) {
        write(plan.providerFile, '', desiredProvider);
    } else if (currentProvider !== desiredProvider) {

        if (new RegExp(PROVIDER_NAME).test(currentProvider)) {
            notes.push('Existing AuthAdvancedProvider retained');
        } else {
            return {
                ...plan,
                applied: false,
                complete: false,
                status: 'blocked',
                blockers: [
                    `Existing ${path.relative(frontendDir, plan.providerFile)} is not an AiBit-generated provider.`
                ],
                changes: [],
                instructions,
                notes
            };
        }
    }

    // Root layout
    const layoutSource = readTextFile(plan.layoutFile);

    const layoutResult = ensureProviderInLayout(
        layoutSource,
        resolveProviderImportFrom(
            plan.layoutFile,
            plan.providerFile
        )
    );

    if (layoutResult.instructions) {
        instructions.push(...layoutResult.instructions);
    }

    if (!layoutResult.complete) {
        incomplete = true;
    }

    if (layoutResult.changed) {
        write(plan.layoutFile, layoutSource, layoutResult.source);
    }

    // Pages
    for (const page of plan.pages) {

        if (!fs.existsSync(page.file)) {
            write(page.file, '', page.desired);
            continue;
        }

        const current = readTextFile(page.file);

        if (current === page.desired) {
            continue;
        }

        const importPath = importPathFor(
            page.file,
            frontendDir,
            page.kind === 'admin-layout' || page.kind === 'admin-page'
                ? plan.adminDestination
                : plan.moduleDestination
        );
        const definition = page.kind === 'admin-layout'
            ? null
            : (
                page.kind === 'admin-page'
                    ? ADMIN_PAGES.find(item => item.route === page.route)
                    : CUSTOMER_PAGES.find(item => item.route === page.route)
            );

        const unmodified = page.kind === 'admin-layout'
            ? current === adminLayoutSource(plan.language, importPath)
            : (
                definition &&
                isUnmodifiedGeneratedPage(
                    current,
                    definition,
                    importPath,
                    page.kind === 'admin-page'
                )
            );

        if (unmodified) {
            write(page.file, current, page.desired);
            continue;
        }

        // Customized owned pages stay in place.
        notes.push(`Existing ${page.route} page retained`);
    }

    const neededFiles = new Set(plan.pages.map(page => page.file));

    for (const entry of allPossiblePageEntries({
        frontendDir,
        appRoot: plan.appRoot,
        ext: extensionForLanguage(plan.language),
        moduleDestination: plan.moduleDestination,
        adminDestination: plan.adminDestination
    })) {

        if (neededFiles.has(entry.file) || !fs.existsSync(entry.file)) {
            continue;
        }

        const current = readTextFile(entry.file);
        const unmodified = entry.kind === 'admin-layout'
            ? current === adminLayoutSource(
                plan.language,
                entry.importPath
            )
            : isUnmodifiedGeneratedPage(
                current,
                entry.page,
                entry.importPath,
                entry.admin
            );

        if (!unmodified) {
            if (isOwnedFile(current)) {
                notes.push(
                    `Customized ${entry.route} page retained after feature disable`
                );
            }
            continue;
        }

        changedFiles.push(entry.file);

        if (apply) {
            removeGeneratedPageFile(entry.file, plan.appRoot);
        }

        notes.push(`Removed unmodified generated ${entry.route} page`);
    }

    // next.config rewrite
    const configEntry = plan.plannedFiles.find(
        item => item.kind === 'next-config'
    );

    if (configEntry.create && !fs.existsSync(configEntry.file)) {

        write(
            configEntry.file,
            '',
            createDefaultNextConfig(
                plan.backendPort,
                plan.routePrefix
            )
        );

        notes.push(
            `Created next.config with ${plan.routePrefix} rewrite`
        );

    } else {

        const configSource = readTextFile(configEntry.file);

        const rewriteResult = ensureNextAuthRewrite(
            configSource,
            plan.routePrefix,
            { backendPort: plan.backendPort }
        );

        const rewriteBlockers = [
            ...(rewriteResult.blockers || []),
            ...(rewriteResult.conflicts || [])
        ];

        if (rewriteBlockers.length) {
            return {
                ...plan,
                applied: false,
                complete: false,
                status: 'blocked',
                blockers: rewriteBlockers,
                changes: changedFiles,
                instructions,
                notes
            };
        }

        if (rewriteResult.instructions) {
            instructions.push(...rewriteResult.instructions);
            incomplete = true;
        }

        if (rewriteResult.note) {
            notes.push(rewriteResult.note);
        }

        if (rewriteResult.changed) {
            write(
                configEntry.file,
                configSource,
                rewriteResult.source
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
                changedFiles.length
                    ? (apply ? 'integrated' : 'planned')
                    : 'already-integrated'
            )
            : 'incomplete',
        changes: [...new Set(changedFiles)],
        instructions,
        notes,
        blockers: []
    };
}

function selectedUiRouteList(features, installAdmin) {

    return [
        ...CUSTOMER_PAGES
            .filter(page =>
                enabled(features, page.anyOf) &&
                customerPageParts(page, features).length > 0
            )
            .map(page => page.route),
        ...(
            installAdmin
                ? ADMIN_PAGES
                    .filter(page => enabled(features, page.anyOf))
                    .map(page => page.route)
                : []
        )
    ];
}

module.exports = {
    planNextAuthAdvancedIntegration,
    applyNextAuthAdvancedIntegration,
    selectedUiRouteList,
    buildPageEntries,
    customerPageParts,
    CUSTOMER_PAGES,
    ADMIN_PAGES,
    isUnmodifiedGeneratedPage,
    PROVIDER_NAME,
    DEFAULT_ROUTE_PREFIX,
    DEFAULT_MODULE_DESTINATION,
    DEFAULT_ADMIN_DESTINATION
};
