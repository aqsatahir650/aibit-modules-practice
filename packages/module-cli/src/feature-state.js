const fs = require('node:fs');
const path = require('node:path');

const {
    normalizeFeatureDefinitions,
    resolveFeatures
} = require('./feature-resolver');

const {
    filterInventoryFiles,
    filterMigrationFiles,
    buildFrontendIndexSource
} = require('./feature-source');

const {
    listMigrationFiles
} = require('./migrate');

const {
    detectProject,
    checkModuleCompatibility,
    detectDependency,
    checkDependency
} = require('./compatibility');

function projectRoots(project) {

    return {
        frontendRoot: fs.realpathSync(
            project.frontendDir ||
            project.frontend.directory
        ),
        backendRoot: fs.realpathSync(
            project.backendDir ||
            project.backend.directory
        )
    };
}

function mapFeatureSourceDestination(
    moduleName,
    sourcePath,
    {
        frontendRoot,
        backendRoot
    },
    manifest = null
) {

    let destinationRoot = frontendRoot;
    let relative = null;

    if (sourcePath.startsWith('frontend/')) {
        relative =
            `src/modules/${moduleName}/` +
            sourcePath.slice('frontend/'.length);
        destinationRoot = frontendRoot;
    } else if (sourcePath.startsWith('admin/')) {
        const adminDestination =
            manifest?.admin?.destination ||
            'src/modules/auth-admin';
        relative =
            `${adminDestination.replace(/\/$/, '')}/` +
            sourcePath.slice('admin/'.length);
        destinationRoot = frontendRoot;
    } else if (sourcePath.startsWith('backend/')) {
        relative =
            `modules/${moduleName}/` +
            sourcePath.slice('backend/'.length);
        destinationRoot = backendRoot;
    } else if (sourcePath.startsWith('migrations/')) {
        relative =
            `aibit-integration/${moduleName}/` +
            sourcePath;
        destinationRoot = frontendRoot;
    } else if (sourcePath.startsWith('assets/')) {
        relative =
            `public/${sourcePath}`;
        destinationRoot = frontendRoot;
    } else {
        return null;
    }

    const destination = path.join(
        destinationRoot,
        ...relative.split('/')
    );

    return {
        source: sourcePath,
        relative: relative.replace(/\\/g, '/'),
        absolute: destination,
        owner: sourcePath.startsWith('backend/')
            ? 'backend'
            : 'frontend'
    };
}

function resolveModuleConfigFile(
    moduleName,
    project,
    manifest = null
) {

    const { frontendRoot } = projectRoots(project);

    const configured =
        manifest?.configuration?.file ||
        null;

    if (
        configured &&
        configured.startsWith('frontend/')
    ) {

        return path.join(
            frontendRoot,
            'src',
            'modules',
            moduleName,
            ...configured
                .slice('frontend/'.length)
                .split('/')
        );
    }

    const fallback = path.join(
        frontendRoot,
        'src',
        'modules',
        moduleName,
        'config',
        `${moduleName}.config.js`
    );

    if (fs.existsSync(fallback)) {
        return fallback;
    }

    if (moduleName === 'auth') {
        return path.join(
            frontendRoot,
            'src',
            'modules',
            'auth',
            'config',
            'auth.config.js'
        );
    }

    return null;
}

function readConfigBooleanFlag(source, key) {

    if (typeof source !== 'string' || !key) {
        return null;
    }

    const pattern = new RegExp(
        `${key}\\s*:\\s*(true|false)`
    );

    const match = source.match(pattern);

    if (!match) {
        return null;
    }

    return match[1] === 'true';
}

function extractBackendFeatureFlag(
    source,
    featureKey,
    fallback = false
) {

    if (typeof source !== 'string' || !featureKey) {
        return fallback;
    }

    const escaped = featureKey.replace(
        /[.*+?^${}()|[\]\\]/g,
        '\\$&'
    );

    const patterns = [
        new RegExp(
            `features\\s*:\\s*\\{[^}]*['"]${escaped}['"]\\s*:\\s*(true|false)`
        ),
        new RegExp(
            `features\\s*:\\s*\\{[^}]*\\b${escaped}\\s*:\\s*(true|false)`
        )
    ];

    for (const pattern of patterns) {

        const match = source.match(pattern);

        if (match) {
            return match[1] === 'true';
        }
    }

    return fallback;
}

function expectedExportNames(definition) {

    if (
        Array.isArray(definition?.integration?.exports) &&
        definition.integration.exports.length
    ) {
        return definition.integration.exports;
    }

    return (definition?.files || [])
        .filter(file =>
            file.startsWith('frontend/components/')
        )
        .map(file => path.basename(file, path.extname(file)))
        .filter(Boolean);
}

function isAdminExportName(name) {
    return (
        name === 'AuthAdminProvider' ||
        name === 'AdminGuard' ||
        name === 'useAuthAdmin' ||
        name === 'useAdminTheme' ||
        /^Admin[A-Z]/.test(name) ||
        /^useAdmin[A-Z]/.test(name)
    );
}

function classifyExportTarget(name, definition) {

    if (isAdminExportName(name)) {
        return 'admin';
    }

    const files = definition?.files || [];
    const hasFrontendFiles = files.some(file =>
        file.startsWith('frontend/')
    );
    const hasAdminFiles = files.some(file =>
        file.startsWith('admin/')
    );

    // Pure admin features may still declare shared customer hooks
    // (useRoles, PermissionGuard, …). Those live on the frontend barrel.
    if (definition?.admin && !hasFrontendFiles && hasAdminFiles) {
        return 'frontend';
    }

    if (definition?.admin && !hasFrontendFiles) {
        return 'admin';
    }

    return 'frontend';
}

function resolveExportBarrelPath(
    target,
    roots,
    moduleName,
    moduleData
) {

    if (target === 'admin') {

        const adminDestination =
            moduleData.manifest?.admin?.destination ||
            'src/modules/auth-admin';

        return path.join(
            roots.frontendRoot,
            ...adminDestination.split('/'),
            'index.js'
        );
    }

    return path.join(
        roots.frontendRoot,
        'src',
        'modules',
        moduleName,
        'index.js'
    );
}

function inspectFeatureExports(
    definition,
    roots,
    moduleName,
    moduleData
) {

    const exportsNeeded = expectedExportNames(definition);

    if (!exportsNeeded.length) {
        return [];
    }

    const byTarget = {
        frontend: [],
        admin: []
    };

    for (const name of exportsNeeded) {
        byTarget[classifyExportTarget(name, definition)]
            .push(name);
    }

    const inconsistencies = [];

    for (const [target, names] of Object.entries(byTarget)) {

        if (!names.length) {
            continue;
        }

        const indexFile = resolveExportBarrelPath(
            target,
            roots,
            moduleName,
            moduleData
        );

        const label = target === 'admin' ? 'Admin' : 'Frontend';

        if (!fs.existsSync(indexFile)) {
            inconsistencies.push({
                type: 'missing-export',
                featureId: definition.id,
                target,
                exports: names,
                message:
                    `Missing ${target} barrel exports for ` +
                    names.join(', ')
            });
            continue;
        }

        const barrel = fs.readFileSync(indexFile, 'utf8');
        const missingExports = names.filter(
            name => !barrel.includes(name)
        );

        if (missingExports.length) {
            inconsistencies.push({
                type: 'missing-export',
                featureId: definition.id,
                target,
                exports: missingExports,
                file: indexFile,
                message:
                    `${label} barrel is missing exports: ` +
                    missingExports.join(', ')
            });
        }
    }

    return inconsistencies;
}

function resolveConfigFlagEnabled(featureId, features) {

    if (featureId === 'signup') {
        return features.signup !== false;
    }

    return features[featureId] === true;
}

function findBackendEntryCandidates(backendRoot) {

    return [
        path.join(backendRoot, 'src', 'index.js'),
        path.join(backendRoot, 'src', 'server.js'),
        path.join(backendRoot, 'server.js'),
        path.join(backendRoot, 'index.js'),
        path.join(backendRoot, 'app.js'),
        path.join(backendRoot, 'src', 'app.js')
    ].filter(file => fs.existsSync(file));
}

function inspectFeatureDependencies(
    moduleData,
    project,
    features,
    featureId
) {

    const definitions = normalizeFeatureDefinitions(
        moduleData.manifest.features
    );

    const definition = definitions[featureId];
    const missing = [];

    if (!definition?.npmDependencies) {
        return missing;
    }

    const { frontendRoot, backendRoot } =
        projectRoots(project);

    for (const [name, range] of Object.entries(
        definition.npmDependencies
    )) {

        const targetDir =
            definition.npmDependenciesTarget === 'backend'
                ? backendRoot
                : frontendRoot;

        const dependency = detectDependency(
            targetDir,
            name
        );

        const check = checkDependency(dependency, range);

        if (
            check.status === 'missing' ||
            check.status === 'transitive' ||
            check.status === 'incompatible'
        ) {
            missing.push({
                type: 'missing-dependency',
                featureId,
                name,
                range,
                target:
                    definition.npmDependenciesTarget ===
                        'backend'
                        ? 'backend'
                        : 'frontend',
                status: check.status,
                message:
                    check.message ||
                    `Dependency ${name}@${range} is not satisfied (${check.status})`
            });
        }
    }

    return missing;
}

function inspectFeatureState(
    moduleData,
    project,
    featureId,
    {
        database = null,
        features = null
    } = {}
) {

    const definitions = normalizeFeatureDefinitions(
        moduleData.manifest.features
    );

    const definition = definitions[featureId];

    if (!definition) {
        throw new Error(`Unknown feature: ${featureId}`);
    }

    const resolvedFeatures = resolveFeatures(
        definitions,
        features || {}
    ).features;

    const metadataEnabled =
        Boolean(definition.required) ||
        resolvedFeatures[featureId] === true;

    const inconsistencies = [];
    const roots = projectRoots(project);
    const moduleName = moduleData.manifest.name;

    const filesMissing = [];

    for (const sourcePath of definition.files || []) {

        const mapped = mapFeatureSourceDestination(
            moduleName,
            sourcePath,
            roots,
            moduleData.manifest
        );

        if (!mapped) {
            continue;
        }

        if (!fs.existsSync(mapped.absolute)) {
            filesMissing.push(mapped);
            inconsistencies.push({
                type: 'missing-source',
                featureId,
                path: sourcePath,
                destination: mapped.relative,
                message:
                    `Missing feature source file: ${mapped.relative}`
            });
        }
    }

    const configKey = definition.integration?.configKey;

    // auth-advanced client config has no per-feature boolean flags;
    // runtime feature state comes from the backend /config endpoint.
    if (
        configKey &&
        metadataEnabled &&
        moduleName !== 'auth-advanced'
    ) {

        const configFile = resolveModuleConfigFile(
            moduleName,
            project,
            moduleData.manifest
        );

        if (!configFile || !fs.existsSync(configFile)) {
            inconsistencies.push({
                type: 'missing-config',
                featureId,
                key: configKey,
                message:
                    `Missing frontend configuration file for ${configKey}`
            });
        } else {

            const source = fs.readFileSync(
                configFile,
                'utf8'
            );

            const expected = resolveConfigFlagEnabled(
                featureId,
                resolvedFeatures
            );

            const actual = readConfigBooleanFlag(
                source,
                configKey
            );

            if (actual !== expected) {
                inconsistencies.push({
                    type: 'stale-config',
                    featureId,
                    key: configKey,
                    file: configFile,
                    expected,
                    actual,
                    message:
                        `Frontend flag ${configKey} is ` +
                        `${actual == null ? 'missing' : actual}, ` +
                        `expected ${expected}`
                });
            }
        }
    }

    const backendFeatureKey =
        definition.integration?.backendFeatureKey;

    if (backendFeatureKey && metadataEnabled) {

        const candidates = findBackendEntryCandidates(
            roots.backendRoot
        );

        let foundMount = false;
        let flagMatched = false;

        for (const entry of candidates) {

            const source = fs.readFileSync(entry, 'utf8');

            const isBasicMount =
                /mountAuthModule\s*\(/.test(source) ||
                /__aibitMountAuth\s*\(/.test(source);

            const isAdvancedMount =
                /createAuthModule\s*\(/.test(source) ||
                /aibit:auth-advanced/.test(source) ||
                /__aibitMountAuthAdvanced\s*\(/.test(source);

            if (!isBasicMount && !isAdvancedMount) {
                continue;
            }

            foundMount = true;

            let actual = extractBackendFeatureFlag(
                source,
                backendFeatureKey,
                null
            );

            // Advanced mounts encode flags as 'feature-id': true/false.
            if (actual === null && isAdvancedMount) {
                const advanced = source.match(
                    new RegExp(
                        `['"]${backendFeatureKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]\\s*:\\s*(true|false)`
                    )
                );
                actual = advanced
                    ? advanced[1] === 'true'
                    : null;
            }

            const expected = true;

            if (actual === expected) {
                flagMatched = true;
                break;
            }

            if (actual !== null) {
                inconsistencies.push({
                    type: 'stale-backend-flag',
                    featureId,
                    key: backendFeatureKey,
                    file: entry,
                    expected,
                    actual,
                    message:
                        `Backend flag '${backendFeatureKey}' is ` +
                        `${actual}, expected ${expected}`
                });
                flagMatched = true;
                break;
            }
        }

        if (foundMount && !flagMatched) {
            inconsistencies.push({
                type: 'stale-backend-flag',
                featureId,
                key: backendFeatureKey,
                expected: true,
                actual: null,
                message:
                    `Backend flag '${backendFeatureKey}' is missing from the auth mount`
            });
        }
    }

    if (metadataEnabled) {
        inconsistencies.push(
            ...inspectFeatureExports(
                { ...definition, id: featureId },
                roots,
                moduleName,
                moduleData
            ).map(item => ({
                ...item,
                featureId
            }))
        );
    }

    if (metadataEnabled) {
        inconsistencies.push(
            ...inspectFeatureDependencies(
                moduleData,
                project,
                resolvedFeatures,
                featureId
            )
        );
    }

    const migrationsDir = path.join(
        roots.frontendRoot,
        'aibit-integration',
        moduleName,
        'migrations'
    );

    const onDisk = fs.existsSync(migrationsDir)
        ? listMigrationFiles(migrationsDir)
        : [];

    const requiredMigrations = filterMigrationFiles(
        (definition.migrations || []).map(name => ({
            name: path.basename(name),
            relativePath: name.startsWith('migrations/')
                ? name
                : `migrations/${name}`
        })),
        moduleData.manifest,
        {
            ...resolvedFeatures,
            [featureId]: true
        }
    );

    for (const migration of requiredMigrations) {

        const name = migration.name ||
            path.basename(
                migration.relativePath || migration.path || ''
            );

        const present = onDisk.some(
            file => file.name === name
        );

        if (!present) {
            inconsistencies.push({
                type: 'missing-migration',
                featureId,
                migration: name,
                message:
                    `Missing migration file for feature: ${name}`
            });
        }
    }

    // Live migration planning is async (mysql2). Callers that hold a DB
    // connection must invoke planMigrations themselves and merge blockers
    // into the enable/repair result. Calling it here without await used to
    // race manage.js database.end() and crash feature enable.
    const migrationPlan = null;

    void database;
    void migrationsDir;

    const complete =
        metadataEnabled &&
        inconsistencies.length === 0;

    return {
        featureId,
        metadataEnabled,
        required: Boolean(definition.required),
        complete,
        inconsistencies,
        filesMissing,
        migrationPlan,
        features: resolvedFeatures,
        definition
    };
}

function planFeatureFileAdditions(
    moduleData,
    project,
    featureId,
    currentFeatures
) {

    const definitions = normalizeFeatureDefinitions(
        moduleData.manifest.features
    );

    const nextFeatures = resolveFeatures(
        definitions,
        {
            ...currentFeatures,
            [featureId]: true
        }
    ).features;

    const before = new Set(
        filterInventoryFiles(
            moduleData.inventory.files,
            moduleData.manifest,
            currentFeatures
        ).map(file => file.path)
    );

    const after = filterInventoryFiles(
        moduleData.inventory.files,
        moduleData.manifest,
        nextFeatures
    );

    const fromInventory = after.filter(
        file => !before.has(file.path)
    );

    const state = inspectFeatureState(
        moduleData,
        project,
        featureId,
        { features: nextFeatures }
    );

    const missingPaths = new Set(
        state.filesMissing.map(item => item.source)
    );

    const merged = [...fromInventory];

    for (const file of moduleData.inventory.files || []) {

        if (
            missingPaths.has(file.path) &&
            !merged.some(item => item.path === file.path)
        ) {
            merged.push(file);
        }
    }

    for (const missing of state.filesMissing) {

        if (
            !merged.some(
                item => item.path === missing.source
            )
        ) {
            merged.push({
                path: missing.source
            });
        }
    }

    return {
        nextFeatures,
        filesToAdd: merged,
        state
    };
}

module.exports = {
    projectRoots,
    mapFeatureSourceDestination,
    resolveModuleConfigFile,
    readConfigBooleanFlag,
    extractBackendFeatureFlag,
    expectedExportNames,
    classifyExportTarget,
    isAdminExportName,
    inspectFeatureExports,
    resolveConfigFlagEnabled,
    inspectFeatureState,
    inspectFeatureDependencies,
    planFeatureFileAdditions,
    buildFrontendIndexSource
};
