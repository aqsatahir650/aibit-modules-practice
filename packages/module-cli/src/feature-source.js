const fs = require('node:fs');
const path = require('node:path');

const {
    normalizeFeatureDefinitions,
    resolveFeatures
} = require('./feature-resolver');

function collectFeatureOwnedFiles(definitions) {

    const owned = new Map();

    function add(path, featureId) {

        const list = owned.get(path) || [];
        list.push(featureId);
        owned.set(path, list);
    }

    for (const [featureId, definition] of Object.entries(
        definitions || {}
    )) {

        for (const file of definition.files || []) {
            add(file, featureId);
        }

        // Feature-owned migrations use the same ownership model
        // as source files (shared/unowned paths always install).
        for (const migration of definition.migrations || []) {
            add(migration, featureId);
        }
    }

    return owned;
}

function collectFeatureOwnedMigrations(definitions) {

    const owned = new Map();

    for (const [featureId, definition] of Object.entries(
        definitions || {}
    )) {

        for (const migration of definition.migrations || []) {

            const list = owned.get(migration) || [];
            list.push(featureId);
            owned.set(migration, list);
        }
    }

    return owned;
}

function shouldIncludeMigration(
    migrationPath,
    {
        definitions = {},
        selectedFeatures = null
    } = {}
) {

    const owned = collectFeatureOwnedMigrations(
        definitions
    );

    // Accept bare filenames and migrations/<name> forms.
    const candidates = [
        migrationPath,
        migrationPath.replace(/^migrations\//, ''),
        migrationPath.startsWith('migrations/')
            ? migrationPath
            : `migrations/${migrationPath}`
    ];

    let owners = null;

    for (const candidate of candidates) {

        if (owned.has(candidate)) {
            owners = owned.get(candidate);
            break;
        }
    }

    if (!owners || owners.length === 0) {
        return true;
    }

    if (!selectedFeatures) {
        return true;
    }

    return owners.some(
        featureId => selectedFeatures[featureId] !== false
    );
}

function filterMigrationFiles(
    migrationFiles,
    manifest,
    selectedFeatures = null
) {

    const definitions = normalizeFeatureDefinitions(
        manifest?.features || manifest
    );

    const resolved = selectedFeatures
        ? resolveFeatures(
            definitions,
            selectedFeatures
        ).features
        : null;

    return (migrationFiles || []).filter(file => {

        const relative =
            file.relativePath ||
            file.path ||
            (
                file.name
                    ? `migrations/${file.name}`
                    : null
            );

        if (!relative) {
            return true;
        }

        return shouldIncludeMigration(relative, {
            definitions,
            selectedFeatures: resolved
        });
    });
}

function shouldInstallSourceFile(
    relativePath,
    {
        definitions = {},
        selectedFeatures = null
    } = {}
) {

    const owned = collectFeatureOwnedFiles(definitions);
    const owners = owned.get(relativePath);

    // Shared files (not exclusively owned by a feature).
    if (!owners || owners.length === 0) {
        return true;
    }

    if (!selectedFeatures) {
        return true;
    }

    return owners.some(
        featureId => selectedFeatures[featureId] !== false
    );
}

const DEFAULT_ADMIN_DESTINATION = 'src/modules/auth-admin';

function adminSourcePrefix(manifest) {

    if (!manifest?.admin) {
        return null;
    }

    return `${manifest.admin.source || 'admin'}/`;
}

function adminDestinationFor(manifest) {

    return manifest?.admin?.destination ||
        DEFAULT_ADMIN_DESTINATION;
}

/**
 * Admin target is installed only when the manifest declares it AND
 * either installation was forced or at least one selected feature
 * is flagged `admin: true`.
 */
function shouldInstallAdmin(
    manifest,
    selectedFeatures = null,
    { installAdmin = false } = {}
) {

    if (!manifest?.admin) {
        return false;
    }

    if (installAdmin === true) {
        return true;
    }

    if (!selectedFeatures) {
        return false;
    }

    const definitions = normalizeFeatureDefinitions(
        manifest.features
    );

    const resolved = resolveFeatures(
        definitions,
        selectedFeatures
    ).features;

    return Object.entries(definitions).some(
        ([id, definition]) =>
            definition.admin === true &&
            Boolean(resolved[id])
    );
}

const SOURCE_EXTENSIONS = /\.(?:js|jsx|mjs|cjs|ts|tsx)$/;

const IMPORT_SPECIFIER =
    /(?:\bimport|\bexport)\s*(?:[^'"()]*?\s*from\s*)?['"](\.{1,2}\/[^'"]+)['"]|\bimport\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;

function resolveRelativeImport(fromPath, specifier, knownPaths) {

    const base = path.posix.normalize(
        path.posix.join(
            path.posix.dirname(fromPath),
            specifier
        )
    );

    const candidates = [
        base,
        `${base}.js`,
        `${base}.jsx`,
        `${base}.ts`,
        `${base}.tsx`,
        `${base}/index.js`,
        `${base}/index.jsx`
    ];

    return candidates.find(item => knownPaths.has(item)) || null;
}

/**
 * Feature deselection can remove a file that an always-installed
 * file still imports statically (for example LoginForm importing
 * SocialLoginButtons). Re-include such files so the installed
 * source tree always builds. Barrel files are regenerated and are
 * therefore not scanned.
 */
function restoreImportedFiles({
    candidates,
    selected,
    moduleDirectory,
    skipScan = new Set()
}) {

    const byPath = new Map(
        candidates.map(file => [file.path, file])
    );

    const knownPaths = new Set(byPath.keys());
    const included = new Map(
        selected.map(file => [file.path, file])
    );

    const queue = [...included.keys()];

    while (queue.length > 0) {

        const current = queue.shift();

        if (
            skipScan.has(current) ||
            !SOURCE_EXTENSIONS.test(current)
        ) {
            continue;
        }

        let text;

        try {
            text = fs.readFileSync(
                path.join(moduleDirectory, ...current.split('/')),
                'utf8'
            );
        } catch {
            continue;
        }

        IMPORT_SPECIFIER.lastIndex = 0;

        let match;

        while ((match = IMPORT_SPECIFIER.exec(text)) !== null) {

            const target = resolveRelativeImport(
                current,
                match[1] || match[2],
                knownPaths
            );

            if (target && !included.has(target)) {
                included.set(target, byPath.get(target));
                queue.push(target);
            }
        }
    }

    // Preserve original inventory ordering.
    return candidates.filter(file => included.has(file.path));
}

function filterInventoryFiles(
    inventoryFiles,
    manifest,
    selectedFeatures = null,
    {
        installAdmin = false,
        moduleDirectory = null
    } = {}
) {

    const definitions = normalizeFeatureDefinitions(
        manifest.features
    );

    const resolved = selectedFeatures
        ? resolveFeatures(
            definitions,
            selectedFeatures
        ).features
        : null;

    let candidates = inventoryFiles || [];

    const adminPrefix = adminSourcePrefix(manifest);

    if (
        adminPrefix &&
        !shouldInstallAdmin(
            manifest,
            selectedFeatures,
            { installAdmin }
        )
    ) {
        candidates = candidates.filter(
            file => !file.path.startsWith(adminPrefix)
        );
    }

    const selected = candidates.filter(file =>
        shouldInstallSourceFile(file.path, {
            definitions,
            selectedFeatures: resolved
        })
    );

    if (
        !moduleDirectory ||
        !resolved ||
        manifest.name !== 'auth-advanced' ||
        selected.length === candidates.length
    ) {
        return selected;
    }

    const skipScan = new Set([
        `${manifest.frontend?.source}/index.js`,
        adminPrefix ? `${adminPrefix}index.js` : null
    ].filter(Boolean));

    return restoreImportedFiles({
        candidates,
        selected,
        moduleDirectory,
        skipScan
    });
}

function dropDanglingComments(lines) {

    const result = [];

    for (let i = 0; i < lines.length; i++) {

        if (/^\s*\/\//.test(lines[i])) {

            let next = i + 1;

            while (
                next < lines.length &&
                lines[next].trim() === ''
            ) {
                next += 1;
            }

            if (
                next >= lines.length ||
                /^\s*\/\//.test(lines[next])
            ) {
                continue;
            }
        }

        result.push(lines[i]);
    }

    return result;
}

/**
 * Feature-aware barrel for auth-advanced (frontend and admin).
 * Reads the published barrel and drops `export ... from` statements
 * whose target file is owned exclusively by disabled features.
 * Always-installed hooks, primitives and providers stay exported.
 */
function buildAuthAdvancedBarrelSource(
    selectedFeatures,
    {
        manifest,
        moduleDirectory,
        barrelPath = null,
        source = null
    } = {}
) {

    if (!manifest) {
        throw new Error(
            'auth-advanced barrel generation requires the module manifest'
        );
    }

    const root =
        barrelPath ||
        `${manifest.frontend?.source || 'frontend'}/index.js`;

    let text = source;

    if (text == null) {

        if (!moduleDirectory) {
            throw new Error(
                'auth-advanced barrel generation requires the module source directory'
            );
        }

        text = fs.readFileSync(
            path.join(moduleDirectory, ...root.split('/')),
            'utf8'
        );
    }

    const definitions = normalizeFeatureDefinitions(
        manifest.features
    );

    const resolved = resolveFeatures(
        definitions,
        selectedFeatures || {}
    ).features;

    const owned = collectFeatureOwnedFiles(definitions);
    const known = new Set(owned.keys());

    const statement =
        /export\s*\{[^}]*\}\s*from\s*['"]([^'"]+)['"]\s*;?[ \t]*\r?\n?/g;

    const rewritten = text.replace(
        statement,
        (whole, specifier) => {

            if (!specifier.startsWith('.')) {
                return whole;
            }

            const target = resolveRelativeImport(
                root,
                specifier,
                known
            );

            if (!target) {
                return whole;
            }

            const owners = owned.get(target) || [];

            if (
                owners.length === 0 ||
                owners.some(id => resolved[id])
            ) {
                return whole;
            }

            return '';
        }
    );

    if (rewritten === text) {
        return text;
    }

    const lines = dropDanglingComments(
        rewritten.split(/\r?\n/)
    );

    return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

function buildAuthAdvancedFrontendIndexSource(
    selectedFeatures,
    options = {}
) {
    return buildAuthAdvancedBarrelSource(
        selectedFeatures,
        options
    );
}

/**
 * Returns the authorized feature-aware replacement for a barrel
 * file, or null when the published file is installed as-is.
 */
function buildBarrelTransform(
    manifest,
    sourcePath,
    selectedFeatures,
    { moduleDirectory = null } = {}
) {

    if (!selectedFeatures) {
        return null;
    }

    if (manifest?.name === 'auth-advanced') {

        const barrels = [
            `${manifest.frontend?.source || 'frontend'}/index.js`,
            adminSourcePrefix(manifest)
                ? `${adminSourcePrefix(manifest)}index.js`
                : null
        ].filter(Boolean);

        if (!barrels.includes(sourcePath)) {
            return null;
        }

        const original = fs.readFileSync(
            path.join(moduleDirectory, ...sourcePath.split('/')),
            'utf8'
        );

        const next = buildAuthAdvancedBarrelSource(
            selectedFeatures,
            {
                manifest,
                moduleDirectory,
                barrelPath: sourcePath,
                source: original
            }
        );

        return next === original ? null : next;
    }

    if (
        manifest?.name === 'universal-booking' &&
        sourcePath === `${manifest.frontend?.source || 'frontend'}/index.js`
    ) {
        const lines = ["export * from './booking/index.js';"];
        if (selectedFeatures['booking-admin'] !== false) {
            lines.push(
                "export { AdminPanel, AdminCalendar, AdminBookings, createAdminApiClient } from './booking-admin/index.js';"
            );
        }
        if (selectedFeatures['staff-portal'] === true) {
            lines.push(
                "export { StaffPortal, createStaffApiClient } from './booking-staff/index.js';"
            );
        }
        return `${lines.join('\n')}\n`;
    }

    if (
        sourcePath === `${manifest?.frontend?.source}/index.js` &&
        (
            selectedFeatures.signup === false ||
            selectedFeatures['remember-me'] !== true
        )
    ) {
        return buildFrontendIndexSource(selectedFeatures);
    }

    return null;
}

function buildFrontendIndexSource(
    selectedFeatures = {},
    options = {}
) {

    if (options?.manifest?.name === 'auth-advanced') {
        return buildAuthAdvancedFrontendIndexSource(
            selectedFeatures,
            options
        );
    }

    const signupEnabled = selectedFeatures.signup !== false;
    const rememberMeEnabled =
        selectedFeatures['remember-me'] === true;

    const lines = [
        "export { default as Login }",
        "    from './components/Login.jsx';",
        ''
    ];

    if (signupEnabled) {
        lines.push(
            "export { default as Register }",
            "    from './components/Register.jsx';",
            ''
        );
    }

    if (rememberMeEnabled) {
        lines.push(
            "export { default as RememberMeField }",
            "    from './components/RememberMeField.jsx';",
            ''
        );
    }

    lines.push(
        'export {',
        '    default as ProtectedRoute,',
        '    PermissionGate',
        "} from './components/ProtectedRoute.jsx';",
        '',
        'export { useAuth }',
        "    from './hooks/useAuth.js';",
        '',
        'export {',
        '    createAuthApi,',
        '    getAuthErrorMessage',
        "} from './services/auth-api.js';",
        '',
        'export {',
        '    defaultAuthConfig,',
        '    resolveAuthConfig,',
        '    authThemeToCssVariables',
        "} from './config/auth.config.js';",
        ''
    );

    return lines.join('\n');
}

module.exports = {
    collectFeatureOwnedFiles,
    collectFeatureOwnedMigrations,
    shouldInstallSourceFile,
    shouldIncludeMigration,
    filterInventoryFiles,
    filterMigrationFiles,
    buildFrontendIndexSource,
    buildAuthAdvancedFrontendIndexSource,
    buildAuthAdvancedBarrelSource,
    buildBarrelTransform,
    shouldInstallAdmin,
    adminSourcePrefix,
    adminDestinationFor,
    restoreImportedFiles,
    DEFAULT_ADMIN_DESTINATION
};
