const fs = require('node:fs');
const path = require('node:path');

const {
    listInstalledTrackingModules
} = require('./tracking-paths');

const {
    normalizeFeatureDefinitions
} = require('./feature-resolver');

/**
 * Authentication modules that must never coexist in one project.
 * Used in addition to manifest.incompatibleModules so that an older
 * registry manifest without the field still protects the project.
 */
const BUILTIN_INCOMPATIBLE_MODULES = {
    auth: ['auth-advanced'],
    'auth-advanced': ['auth']
};

/**
 * UI routes owned by installed sibling authentication modules.
 * `auth` is intentionally minimal: its Login/Register pages.
 */
const BASIC_AUTH_ROUTES = ['/login', '/register'];

const ADVANCED_AUTH_DEFAULT_ROUTES = [
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
    '/verify-email',
    '/verify-otp',
    '/mfa',
    '/profile',
    '/account/security',
    '/account/sessions',
    '/account/settings'
];

function projectDirectories(project = {}) {

    const frontendDir =
        project.frontendDir ||
        project.frontend?.directory ||
        null;

    const backendDir =
        project.backendDir ||
        project.backend?.directory ||
        null;

    let root = project.root || null;

    if (!root && frontendDir && backendDir) {

        const left = path.resolve(frontendDir)
            .split(path.sep);

        const right = path.resolve(backendDir)
            .split(path.sep);

        const shared = [];

        for (let i = 0; i < Math.min(left.length, right.length); i++) {
            if (left[i] !== right[i]) {
                break;
            }
            shared.push(left[i]);
        }

        if (shared.length > 1) {
            root = shared.join(path.sep);
        }
    }

    return {
        root: root ? path.resolve(root) : null,
        frontendDir: frontendDir ? path.resolve(frontendDir) : null,
        backendDir: backendDir ? path.resolve(backendDir) : null
    };
}

function safeReadJson(file) {

    try {

        const stat = fs.lstatSync(file);

        if (!stat.isFile() || stat.isSymbolicLink()) {
            return null;
        }

        return JSON.parse(fs.readFileSync(file, 'utf8'));

    } catch {
        return null;
    }
}

/**
 * Finds modules that are already installed in the project from
 * installation records (modern .aibit layout and legacy
 * aibit-integration layout) and from aibit-lock.json.
 *
 * Never throws for missing/invalid tracking data.
 */
function findInstalledModules(project) {

    const {
        root,
        frontendDir
    } = projectDirectories(project);

    const found = new Map();

    if (frontendDir || root) {

        let tracked = [];

        try {
            tracked = listInstalledTrackingModules({
                projectRoot: root,
                frontendDir
            });
        } catch {
            tracked = [];
        }

        for (const item of tracked) {

            const record = safeReadJson(
                path.join(item.directory, 'installation.json')
            );

            found.set(item.module, {
                module: item.module,
                version: record?.version || null,
                features: record?.features || null,
                installAdmin: Boolean(record?.installAdmin),
                source: 'record',
                layout: item.layout
            });
        }
    }

    const lockCandidates = [
        root && path.join(root, 'aibit-lock.json'),
        frontendDir &&
            path.join(path.dirname(frontendDir), 'aibit-lock.json'),
        frontendDir &&
            path.join(frontendDir, 'aibit-lock.json')
    ].filter(Boolean);

    for (const lockFile of [...new Set(lockCandidates)]) {

        const lock = safeReadJson(lockFile);

        if (!lock || typeof lock.modules !== 'object') {
            continue;
        }

        for (const [name, entry] of Object.entries(lock.modules)) {

            if (
                !/^[a-z][a-z0-9-]*$/.test(name) ||
                found.has(name)
            ) {
                continue;
            }

            found.set(name, {
                module: name,
                version: entry?.version || null,
                features: entry?.features || null,
                installAdmin: false,
                source: 'lock',
                layout: entry?.trackingLayout || null
            });
        }
    }

    return [...found.values()];
}

function incompatibleModulesFor(manifest) {

    const declared = Array.isArray(manifest?.incompatibleModules)
        ? manifest.incompatibleModules
        : [];

    return [
        ...new Set([
            ...declared,
            ...(BUILTIN_INCOMPATIBLE_MODULES[manifest?.name] || [])
        ])
    ];
}

/**
 * Blocks installation of a module that is incompatible with an
 * already-installed module (manifest.incompatibleModules, the
 * built-in auth/auth-advanced pair, and optionally the reverse
 * declaration of installed modules when a registry is supplied).
 *
 * @returns {{ blockers: object[], installed: object[] }}
 */
function checkModuleCompatibilityConflicts(
    manifest,
    project,
    { installed = null, registry = null } = {}
) {

    const blockers = [];

    const installedModules = installed || findInstalledModules(project);

    const installedNames = new Set(
        installedModules.map(item => item.module)
    );

    for (const incompatible of incompatibleModulesFor(manifest)) {

        if (
            incompatible !== manifest.name &&
            installedNames.has(incompatible)
        ) {
            blockers.push({
                type: 'incompatible-module',
                module: manifest.name,
                conflictsWith: incompatible,
                message:
                    `Cannot install ${manifest.name}: ` +
                    `incompatible module "${incompatible}" is ` +
                    'already installed. Remove it before ' +
                    `installing ${manifest.name}.`
            });
        }
    }

    // Reverse declaration: an installed module that lists the
    // module being installed as incompatible.
    for (const item of installedModules) {

        if (item.module === manifest.name) {
            continue;
        }

        let reverse = BUILTIN_INCOMPATIBLE_MODULES[item.module] || [];

        if (registry) {

            try {

                const {
                    loadModule
                } = require('./source-registry');

                const installedManifest = loadModule(
                    registry,
                    item.module,
                    { allowPreview: true }
                ).manifest;

                reverse = incompatibleModulesFor(installedManifest);

            } catch {
                // Installed module may no longer be published.
            }
        }

        if (
            reverse.includes(manifest.name) &&
            !blockers.some(
                blocker => blocker.conflictsWith === item.module
            )
        ) {
            blockers.push({
                type: 'incompatible-module',
                module: manifest.name,
                conflictsWith: item.module,
                message:
                    `Cannot install ${manifest.name}: installed ` +
                    `module "${item.module}" declares it as ` +
                    'incompatible.'
            });
        }
    }

    return {
        blockers,
        installed: installedModules
    };
}

/**
 * Detects incompatible modules requested together in one batch.
 */
function checkSelectedModulesCompatibility(manifests) {

    const blockers = [];
    const names = new Set(manifests.map(item => item.name));

    for (const manifest of manifests) {

        for (const incompatible of incompatibleModulesFor(manifest)) {

            if (
                incompatible !== manifest.name &&
                names.has(incompatible) &&
                manifest.name < incompatible
            ) {
                blockers.push({
                    type: 'incompatible-module',
                    module: manifest.name,
                    conflictsWith: incompatible,
                    message:
                        `Modules ${manifest.name} and ` +
                        `${incompatible} are incompatible and ` +
                        'cannot be installed together.'
                });
            }
        }
    }

    return { blockers };
}

function selectedUiRoutes(manifest, features) {

    const definitions = normalizeFeatureDefinitions(
        manifest?.features
    );

    const routes = new Set();

    for (const [id, definition] of Object.entries(definitions)) {

        if (features && features[id] === false) {
            continue;
        }

        // Without an explicit selection, only default/required
        // features contribute routes.
        if (
            !features &&
            !definition.required &&
            !definition.defaultEnabled
        ) {
            continue;
        }

        for (const route of definition.integration?.routes || []) {
            routes.add(route);
        }
    }

    return [...routes];
}

function routesOwnedByInstalledModule(item, registry) {

    if (item.module === 'auth') {

        return item.features?.signup === false
            ? ['/login']
            : [...BASIC_AUTH_ROUTES];
    }

    if (item.module === 'auth-advanced') {

        if (registry) {

            try {

                const {
                    loadModule
                } = require('./source-registry');

                const installedManifest = loadModule(
                    registry,
                    item.module,
                    { allowPreview: true }
                ).manifest;

                return selectedUiRoutes(
                    installedManifest,
                    item.features
                );

            } catch {
                // fall through to defaults
            }
        }

        return [...ADVANCED_AUTH_DEFAULT_ROUTES];
    }

    return [];
}

const PAGE_EXTENSIONS = ['js', 'jsx', 'ts', 'tsx'];

function findExistingNextPage(frontendDir, route) {

    if (!frontendDir) {
        return null;
    }

    const segments = route.split('/').filter(Boolean);

    if (!segments.length) {
        return null;
    }

    const relative = segments.join('/');

    const candidates = [];

    for (const root of ['src/app', 'app']) {
        for (const ext of PAGE_EXTENSIONS) {
            candidates.push(`${root}/${relative}/page.${ext}`);
        }
    }

    for (const root of ['src/pages', 'pages']) {
        for (const ext of PAGE_EXTENSIONS) {
            candidates.push(`${root}/${relative}.${ext}`);
            candidates.push(`${root}/${relative}/index.${ext}`);
        }
    }

    for (const candidate of candidates) {

        const file = path.join(frontendDir, ...candidate.split('/'));

        try {

            const stat = fs.lstatSync(file);

            if (stat.isFile()) {
                return candidate;
            }

        } catch {
            // not present
        }
    }

    return null;
}

/**
 * Reports UI routes selected for this module that overlap routes
 * already provided by an installed sibling authentication module
 * (for example /login from basic auth).
 *
 * @returns {{ conflicts: object[], blockers: object[] }}
 */
function checkRouteConflicts(
    manifest,
    features,
    project,
    { installed = null, registry = null } = {}
) {

    const installedModules = installed || findInstalledModules(project);

    const siblings = installedModules.filter(item =>
        item.module !== manifest.name &&
        incompatibleModulesFor(manifest).includes(item.module)
    );

    if (!siblings.length) {
        return { conflicts: [], blockers: [] };
    }

    const selected = new Set(
        selectedUiRoutes(manifest, features)
    );

    const { frontendDir } = projectDirectories(project);

    const conflicts = [];

    for (const sibling of siblings) {

        const owned = routesOwnedByInstalledModule(
            sibling,
            registry
        );

        for (const route of owned) {

            if (!selected.has(route)) {
                continue;
            }

            const page = findExistingNextPage(frontendDir, route);

            conflicts.push({
                type: 'route-conflict',
                module: manifest.name,
                route,
                existingModule: sibling.module,
                page: page || null,
                message:
                    `Route ${route} selected by ${manifest.name} ` +
                    `is already provided by installed module ` +
                    `${sibling.module}` +
                    (page ? ` (${page})` : '') +
                    '.'
            });
        }
    }

    return {
        conflicts,
        blockers: conflicts.map(conflict => ({ ...conflict }))
    };
}

/**
 * Combined module-level conflict check used by every install
 * planning path (dry-run and apply).
 */
function collectModuleConflictBlockers(
    manifest,
    features,
    project,
    options = {}
) {

    const installed =
        options.installed || findInstalledModules(project);

    const compatibility = checkModuleCompatibilityConflicts(
        manifest,
        project,
        { ...options, installed }
    );

    const routes = checkRouteConflicts(
        manifest,
        features,
        project,
        { ...options, installed }
    );

    return {
        blockers: [
            ...compatibility.blockers,
            ...routes.blockers
        ],
        routeConflicts: routes.conflicts
    };
}

/**
 * Early incompatibility check used before optional-feature prompts.
 * Only module-vs-module conflicts (selected batch + already installed);
 * route/feature conflicts still run during full planning.
 */
function collectEarlyIncompatibilityBlockers(
    manifests,
    project,
    {
        installed = null,
        registry = null
    } = {}
) {

    const list = Array.isArray(manifests) ? manifests : [];
    const installedModules =
        installed || findInstalledModules(project);

    const blockers = [
        ...checkSelectedModulesCompatibility(list).blockers
    ];

    for (const manifest of list) {

        const againstInstalled =
            checkModuleCompatibilityConflicts(
                manifest,
                project,
                {
                    installed: installedModules,
                    registry
                }
            ).blockers;

        for (const blocker of againstInstalled) {

            const duplicate = blockers.some(item =>
                item.type === blocker.type &&
                item.module === blocker.module &&
                item.conflictsWith === blocker.conflictsWith
            );

            if (!duplicate) {
                blockers.push(blocker);
            }
        }
    }

    return { blockers };
}

module.exports = {
    BUILTIN_INCOMPATIBLE_MODULES,
    findInstalledModules,
    checkModuleCompatibilityConflicts,
    checkSelectedModulesCompatibility,
    checkRouteConflicts,
    collectModuleConflictBlockers,
    collectEarlyIncompatibilityBlockers,
    selectedUiRoutes,
    incompatibleModulesFor
};
