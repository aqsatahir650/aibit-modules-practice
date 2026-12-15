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

function filterInventoryFiles(
    inventoryFiles,
    manifest,
    selectedFeatures = null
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

    return (inventoryFiles || []).filter(file =>
        shouldInstallSourceFile(file.path, {
            definitions,
            selectedFeatures: resolved
        })
    );
}

function buildFrontendIndexSource(selectedFeatures = {}) {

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
    buildFrontendIndexSource
};
