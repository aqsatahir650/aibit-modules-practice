const fs = require('node:fs');
const path = require('node:path');

const {
    resolveSafePath,
    hashFile
} = require('./source-registry');

const {
    filterInventoryFiles,
    filterMigrationFiles,
    buildFrontendIndexSource
} = require('./feature-source');

const {
    resolveFeatures,
    normalizeFeatureDefinitions
} = require('./feature-resolver');

const {
    readInstallationRecord
} = require('./module-update');

const {
    listMigrationFiles,
    planMigrations
} = require('./migrate');

const {
    readRecordedTablePrefix
} = require('./table-prefix');

const {
    inspectFeatureState,
    planFeatureFileAdditions,
    projectRoots,
    mapFeatureSourceDestination
} = require('./feature-state');

function planEnableFeature(
    moduleData,
    project,
    featureId
) {

    const context = readInstallationRecord(
        project,
        moduleData.manifest.name
    );

    const definitions = normalizeFeatureDefinitions(
        moduleData.manifest.features
    );

    if (!definitions[featureId]) {
        throw new Error(
            `Unknown feature: ${featureId}`
        );
    }

    if (definitions[featureId].required) {
        throw new Error(
            `Feature ${featureId} is required and already enabled`
        );
    }

    const currentFeatures =
        context.record.features ||
        resolveFeatures(definitions, {}).features;

    // Explicit selections win; missing keys use manifest defaults.
    const resolvedCurrent = resolveFeatures(
        definitions,
        currentFeatures,
        { manifest: moduleData.manifest }
    ).features;

    if (resolvedCurrent[featureId] === true) {

        const assessment = inspectFeatureState(
            moduleData,
            project,
            featureId,
            { features: resolvedCurrent }
        );

        if (assessment.complete) {
            return {
                context,
                featureId,
                alreadyEnabled: true,
                needsReconciliation: false,
                complete: true,
                features: resolvedCurrent,
                inconsistencies: [],
                filesToAdd: [],
                migrationsToConsider: []
            };
        }

        const planned = planFeatureFileAdditions(
            moduleData,
            project,
            featureId,
            resolvedCurrent
        );

        const migrationsDir = path.join(
            context.integrationDir,
            'migrations'
        );

        const onDisk = listMigrationFiles(migrationsDir);

        const migrationsToConsider = filterMigrationFiles(
            onDisk,
            moduleData.manifest,
            planned.nextFeatures
        ).filter(file =>
            assessment.inconsistencies.some(
                item =>
                    item.type === 'missing-migration' &&
                    item.migration === file.name
            )
        );

        return {
            context,
            featureId,
            alreadyEnabled: true,
            needsReconciliation: true,
            complete: false,
            features: planned.nextFeatures,
            previousFeatures: resolvedCurrent,
            inconsistencies: assessment.inconsistencies,
            filesToAdd: planned.filesToAdd,
            migrationsToConsider
        };
    }

    const nextFeatures = resolveFeatures(
        definitions,
        {
            ...currentFeatures,
            [featureId]: true
        },
        { manifest: moduleData.manifest }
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

    const filesToAdd = after.filter(
        file => !before.has(file.path)
    );

    const migrationsDir = path.join(
        context.integrationDir,
        'migrations'
    );

    const onDisk = listMigrationFiles(migrationsDir);

    const beforeMigrations = new Set(
        filterMigrationFiles(
            onDisk,
            moduleData.manifest,
            currentFeatures
        ).map(file => file.name)
    );

    const afterMigrations = filterMigrationFiles(
        onDisk,
        moduleData.manifest,
        nextFeatures
    );

    const migrationsToConsider = afterMigrations.filter(
        file => !beforeMigrations.has(file.name)
    );

    return {
        context,
        featureId,
        alreadyEnabled: false,
        needsReconciliation: false,
        complete: false,
        features: nextFeatures,
        previousFeatures: currentFeatures,
        inconsistencies: [],
        filesToAdd,
        migrationsToConsider
    };
}

function writeEnabledFeatureFiles(
    moduleData,
    project,
    plan
) {

    const { frontendRoot, backendRoot } =
        projectRoots(project);

    const added = [];
    const existingSources = new Set(
        (plan.context.record.files || []).map(
            file => file.source
        )
    );

    for (const file of plan.filesToAdd) {

        const source = resolveSafePath(
            moduleData.directory,
            file.path
        );

        const mapped = mapFeatureSourceDestination(
            moduleData.manifest.name,
            file.path,
            { frontendRoot, backendRoot },
            moduleData.manifest
        );

        if (!mapped) {
            continue;
        }

        const destination = mapped.absolute;

        if (!fs.existsSync(destination)) {

            fs.mkdirSync(path.dirname(destination), {
                recursive: true
            });

            fs.copyFileSync(
                source,
                destination,
                fs.constants.COPYFILE_EXCL
            );
        }

        const baseline = path.join(
            plan.context.integrationDir,
            'baseline',
            ...file.path.split('/')
        );

        fs.mkdirSync(path.dirname(baseline), {
            recursive: true
        });

        if (!fs.existsSync(baseline)) {
            fs.copyFileSync(source, baseline);
        }

        if (existingSources.has(file.path)) {
            continue;
        }

        const sha256 = hashFile(destination);

        added.push({
            source: file.path,
            destination: mapped.relative,
            owner: mapped.owner,
            sha256
        });

        existingSources.add(file.path);
    }

    const record = {
        ...plan.context.record,
        features: plan.features,
        files: [
            ...plan.context.record.files,
            ...added.map(item => {

                const root = item.owner === 'backend'
                    ? backendRoot
                    : frontendRoot;

                const absolute = path.join(
                    root,
                    ...item.destination.split('/')
                );

                return {
                    source: item.source,
                    owner: item.owner,
                    destination: path.relative(
                        root,
                        absolute
                    ).split(path.sep).join('/'),
                    baseline: `baseline/${item.source}`,
                    originalHash: item.sha256,
                    installedHash: item.sha256
                };
            })
        ]
    };

    const installationFile = path.join(
        plan.context.integrationDir,
        'installation.json'
    );

    const previousInstallation = fs.existsSync(
        installationFile
    )
        ? fs.readFileSync(installationFile, 'utf8')
        : null;

    fs.writeFileSync(
        installationFile,
        JSON.stringify(record, null, 2) + '\n',
        'utf8'
    );

    const indexFile = path.join(
        frontendRoot,
        'src',
        'modules',
        moduleData.manifest.name,
        'index.js'
    );

    let previousBarrel = null;
    let previousAdminBarrel = null;
    let adminIndexFile = null;

    if (
        (moduleData.manifest.name === 'auth' ||
            moduleData.manifest.name === 'auth-advanced') &&
        fs.existsSync(indexFile)
    ) {
        previousBarrel = fs.readFileSync(
            indexFile,
            'utf8'
        );

        fs.writeFileSync(
            indexFile,
            buildFrontendIndexSource(plan.features, {
                manifest: moduleData.manifest,
                moduleDirectory: moduleData.directory
            }),
            'utf8'
        );
    }

    if (
        moduleData.manifest.name === 'auth-advanced' &&
        moduleData.manifest.admin
    ) {
        const {
            buildAuthAdvancedBarrelSource,
            shouldInstallAdmin
        } = require('./feature-source');

        if (
            shouldInstallAdmin(
                moduleData.manifest,
                plan.features
            )
        ) {
            adminIndexFile = path.join(
                frontendRoot,
                ...(moduleData.manifest.admin.destination ||
                    'src/modules/auth-admin').split('/'),
                'index.js'
            );

            if (fs.existsSync(adminIndexFile)) {
                previousAdminBarrel = fs.readFileSync(
                    adminIndexFile,
                    'utf8'
                );

                fs.writeFileSync(
                    adminIndexFile,
                    buildAuthAdvancedBarrelSource(
                        plan.features,
                        {
                            manifest: moduleData.manifest,
                            moduleDirectory:
                                moduleData.directory,
                            barrelPath: `${moduleData.manifest.admin.source || 'admin'}/index.js`
                        }
                    ),
                    'utf8'
                );
            }
        }
    }

    const {
        applyFeatureConfiguration
    } = require('./setup-runner');

    let featureConfig;

    try {

        featureConfig = applyFeatureConfiguration(
            moduleData.manifest.name,
            {
                frontendDir: frontendRoot,
                backendDir: backendRoot
            },
            plan.features,
            moduleData.manifest.features,
            moduleData.manifest
        );

    } catch (error) {

        if (previousInstallation != null) {
            fs.writeFileSync(
                installationFile,
                previousInstallation,
                'utf8'
            );
        }

        if (previousBarrel != null) {
            fs.writeFileSync(
                indexFile,
                previousBarrel,
                'utf8'
            );
        }

        if (
            previousAdminBarrel != null &&
            adminIndexFile
        ) {
            fs.writeFileSync(
                adminIndexFile,
                previousAdminBarrel,
                'utf8'
            );
        }

        throw error;
    }

    return {
        added,
        record,
        frontendRoot,
        backendRoot,
        featureConfig,
        previousInstallation,
        previousBarrel,
        previousAdminBarrel,
        indexFile,
        adminIndexFile,
        installationFile
    };
}

function reconcileFeatureIntegration(
    moduleData,
    project,
    features
) {

    const {
        applyApplicationIntegration
    } = require('./integration-engine');

    return applyApplicationIntegration(
        moduleData.manifest.name,
        project,
        {
            apply: true,
            features
        }
    );
}

async function syncFeatureDependencies(
    moduleData,
    project,
    features,
    {
        apply = false,
        featureId = null
    } = {}
) {

    const {
        installRequiredDependencies
    } = require('./setup-runner');

    const {
        inspectFeatureDependencies,
        projectRoots
    } = require('./feature-state');

    const {
        detectProject
    } = require('./compatibility');

    const definitions = normalizeFeatureDefinitions(
        moduleData.manifest.features
    );

    const featureIds = featureId
        ? [featureId]
        : Object.keys(features || {}).filter(
            id => features[id] === true
        );

    const issues = [];

    for (const id of featureIds) {

        if (!definitions[id]) {
            continue;
        }

        issues.push(
            ...inspectFeatureDependencies(
                moduleData,
                project,
                features,
                id
            )
        );
    }

    const frontendPackages = [];
    const backendPackages = [];
    const blockers = [];

    for (const issue of issues) {

        if (issue.status === 'incompatible') {
            blockers.push(issue);
            continue;
        }

        const spec = `${issue.name}@${issue.range}`;

        if (issue.target === 'backend') {
            if (!backendPackages.includes(spec)) {
                backendPackages.push(spec);
            }
        } else if (!frontendPackages.includes(spec)) {
            frontendPackages.push(spec);
        }
    }

    const packageCount =
        frontendPackages.length + backendPackages.length;

    if (!apply) {
        return {
            applied: false,
            frontendPackages,
            backendPackages,
            blockers,
            missing: packageCount > 0 || blockers.length > 0,
            issues
        };
    }

    if (blockers.length) {
        return {
            applied: false,
            blockers,
            frontendPackages,
            backendPackages,
            missing: true,
            issues
        };
    }

    if (packageCount === 0) {
        return {
            applied: false,
            frontendPackages: [],
            backendPackages: [],
            blockers: [],
            missing: false,
            issues: []
        };
    }

    const roots = projectRoots(project);

    const detected = detectProject({
        frontendDir: roots.frontendRoot,
        backendDir: roots.backendRoot
    });

    const installResult = await installRequiredDependencies(
        detected,
        frontendPackages,
        backendPackages,
        {
            dryRun: false,
            approveDeps: true
        }
    );

    return {
        applied: Boolean(installResult.installed),
        frontendPackages,
        backendPackages,
        blockers: [],
        missing: false,
        issues: [],
        installResult
    };
}

async function configureEnabledProviderEnvironment(
    moduleData,
    project,
    features,
    {
        emailProvider = null,
        captchaProvider = null
    } = {}
) {
    const roots = projectRoots(project);
    const {
        ensureEmailEnvironment,
        resolveEmailSetup,
        promptEmailSetup
    } = require('./email-setup');
    const {
        ensureCaptchaEnvironment,
        resolveCaptchaSetup,
        promptCaptchaSetup
    } = require('./captcha-setup');

    const emailPlan = resolveEmailSetup({
        features,
        manifest: moduleData.manifest,
        backendDir: roots.backendRoot
    });
    let nextEmailProvider = emailProvider;
    if (!nextEmailProvider && emailPlan.status === 'unconfigured') {
        const emailChoice = await promptEmailSetup(emailPlan);
        nextEmailProvider = emailChoice.emailProvider;
    }
    const emailSetup = ensureEmailEnvironment({
        features,
        manifest: moduleData.manifest,
        backendDir: roots.backendRoot,
        emailProvider: nextEmailProvider,
        apply: true
    });

    const captchaPlan = resolveCaptchaSetup({
        features,
        backendDir: roots.backendRoot
    });
    let nextCaptchaProvider = captchaProvider;
    if (!nextCaptchaProvider && captchaPlan.status === 'unconfigured') {
        const captchaChoice = await promptCaptchaSetup(captchaPlan);
        nextCaptchaProvider = captchaChoice.captchaProvider;
    }
    const captchaSetup = ensureCaptchaEnvironment({
        features,
        backendDir: roots.backendRoot,
        captchaProvider: nextCaptchaProvider,
        apply: true
    });

    if (emailSetup.message && emailSetup.status !== 'not-required') {
        console.log('\n' + emailSetup.message);
    }
    if (captchaSetup.message && captchaSetup.status !== 'not-required') {
        console.log('\n' + captchaSetup.message);
    }

    return { emailSetup, captchaSetup };
}

async function applyEnableFeature(
    moduleData,
    project,
    featureId,
    {
        apply = false,
        database = null,
        emailProvider = null,
        captchaProvider = null
    } = {}
) {

    const plan = planEnableFeature(
        moduleData,
        project,
        featureId
    );

    if (plan.alreadyEnabled && !plan.needsReconciliation) {

        if (!apply) {
            return {
                ...plan,
                applied: false,
                status: 'already-enabled',
                complete: true,
                migrationPlan: null,
                integration: null,
                dependencySync: null
            };
        }

        const integration = reconcileFeatureIntegration(
            moduleData,
            project,
            plan.features
        );

        preserveBarrelExportsForRemainingConsumers(
            moduleData,
            project,
            plan.features
        );

        const {
            applyFeatureConfiguration
        } = require('./setup-runner');

        const roots = projectRoots(project);

        const featureConfig = applyFeatureConfiguration(
            moduleData.manifest.name,
            {
                frontendDir: roots.frontendRoot,
                backendDir: roots.backendRoot
            },
            plan.features,
            moduleData.manifest.features,
            moduleData.manifest
        );

        const dependencySync = await syncFeatureDependencies(
            moduleData,
            project,
            plan.features,
            { apply: true, featureId }
        );

        const reassessment = inspectFeatureState(
            moduleData,
            project,
            featureId,
            {
                features: plan.features,
                database
            }
        );

        const providerSetup = await configureEnabledProviderEnvironment(
            moduleData,
            project,
            plan.features,
            { emailProvider, captchaProvider }
        );

        const complete =
            reassessment.complete &&
            Boolean(integration.complete) &&
            !(dependencySync.blockers || []).length &&
            !dependencySync.missing;

        return {
            ...plan,
            applied: Boolean(
                integration.changed ||
                integration.applied ||
                featureConfig.changed ||
                dependencySync.applied ||
                providerSetup.emailSetup?.changed ||
                providerSetup.captchaSetup?.changed
            ),
            status: complete
                ? 'already-enabled'
                : 'incomplete',
            complete,
            inconsistencies: reassessment.inconsistencies,
            integration,
            featureConfig,
            dependencySync,
            migrationPlan: reassessment.migrationPlan,
            emailSetup: providerSetup.emailSetup,
            captchaSetup: providerSetup.captchaSetup
        };
    }

    if (!apply) {
        const dependencySync = await syncFeatureDependencies(
            moduleData,
            project,
            plan.features,
            { apply: false, featureId }
        );

        return {
            ...plan,
            applied: false,
            status: plan.needsReconciliation
                ? 'needs-reconciliation'
                : 'planned',
            complete: false,
            migrationPlan: null,
            integration: null,
            dependencySync
        };
    }

    let written = null;

    try {

        written = writeEnabledFeatureFiles(
            moduleData,
            project,
            plan
        );

        const integration = reconcileFeatureIntegration(
            moduleData,
            project,
            plan.features
        );

        preserveBarrelExportsForRemainingConsumers(
            moduleData,
            project,
            plan.features
        );

        if (!integration.complete) {

            return {
                ...plan,
                applied: true,
                status: 'incomplete',
                complete: false,
                added: written.added,
                record: written.record,
                integration,
                featureConfig: written.featureConfig,
                dependencySync: null,
                migrationPlan: {
                    pending: plan.migrationsToConsider,
                    applied: [],
                    blockers: integration.blockers || [],
                    offline: true
                }
            };
        }

        const dependencySync = await syncFeatureDependencies(
            moduleData,
            project,
            plan.features,
            { apply: true, featureId }
        );

        let migrationPlan = {
            pending: plan.migrationsToConsider,
            applied: [],
            blockers: [],
            offline: !database
        };

        if (database) {

            migrationPlan = await planMigrations({
                migrationsDir: path.join(
                    plan.context.integrationDir,
                    'migrations'
                ),
                database,
                features: plan.features,
                featureDefinitions:
                    moduleData.manifest.features,
                // Prefixed modules (auth-advanced) plan against the
                // prefix stored at install time.
                ...(readRecordedTablePrefix(plan.context.record) != null
                    ? {
                        moduleName: moduleData.manifest.name,
                        tablePrefix: readRecordedTablePrefix(
                            plan.context.record
                        )
                    }
                    : {})
            });
        }

        const reassessment = inspectFeatureState(
            moduleData,
            project,
            featureId,
            {
                features: plan.features
            }
        );

        const migrationInconsistencies = (
            migrationPlan.blockers || []
        ).map(blocker => ({
            type: 'migration-blocker',
            featureId,
            message: blocker.message || String(blocker)
        }));

        const inconsistencies = [
            ...(reassessment.inconsistencies || []),
            ...migrationInconsistencies
        ];

        const providerSetup = await configureEnabledProviderEnvironment(
            moduleData,
            project,
            plan.features,
            { emailProvider, captchaProvider }
        );

        const complete =
            reassessment.complete &&
            migrationInconsistencies.length === 0 &&
            Boolean(integration.complete) &&
            !(dependencySync.blockers || []).length &&
            !dependencySync.missing;

        return {
            ...plan,
            applied: true,
            status: complete
                ? (
                    plan.needsReconciliation
                        ? 'reconciled'
                        : 'enabled'
                )
                : 'incomplete',
            complete,
            inconsistencies,
            added: written.added,
            record: written.record,
            integration,
            featureConfig: written.featureConfig,
            dependencySync,
            migrationPlan,
            emailSetup: providerSetup.emailSetup,
            captchaSetup: providerSetup.captchaSetup
        };

    } catch (error) {

        if (written?.previousInstallation != null) {
            fs.writeFileSync(
                written.installationFile,
                written.previousInstallation,
                'utf8'
            );
        }

        if (
            written?.previousBarrel != null &&
            written?.indexFile
        ) {
            fs.writeFileSync(
                written.indexFile,
                written.previousBarrel,
                'utf8'
            );
        }

        if (
            written?.previousAdminBarrel != null &&
            written?.adminIndexFile
        ) {
            fs.writeFileSync(
                written.adminIndexFile,
                written.previousAdminBarrel,
                'utf8'
            );
        }

        throw error;
    }
}

function collectImportedNames(source, modulePattern) {

    const names = new Set();
    const pattern =
        /import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g;

    let match;

    while ((match = pattern.exec(source))) {

        if (!modulePattern.test(match[2])) {
            continue;
        }

        for (const part of match[1].split(',')) {

            const cleaned = part
                .trim()
                .replace(/^type\s+/, '')
                .split(/\s+as\s+/)
                .pop()
                .trim();

            if (cleaned) {
                names.add(cleaned);
            }
        }
    }

    return names;
}

function barrelExportNames(source) {

    const names = new Set();
    const named =
        /export\s*\{([^}]+)\}/g;
    let match;

    while ((match = named.exec(source))) {
        for (const part of match[1].split(',')) {
            const cleaned = part
                .trim()
                .replace(/^default\s+as\s+/, '')
                .split(/\s+as\s+/)
                .pop()
                .trim();
            if (cleaned) {
                names.add(cleaned);
            }
        }
    }

    const defaults =
        /export\s*\{\s*default\s+as\s+([A-Za-z0-9_]+)/g;

    while ((match = defaults.exec(source))) {
        names.add(match[1]);
    }

    return names;
}

function exportStatementsFor(fullSource, missingNames) {

    const statements = [];
    const blocks = fullSource.match(
        /export\s*\{[\s\S]*?\}\s*from\s*['"][^'"]+['"]\s*;?/g
    ) || [];

    for (const block of blocks) {
        const exported = barrelExportNames(block);
        if ([...missingNames].some(name => exported.has(name))) {
            statements.push(block.trim());
        }
    }

    return statements;
}

function listConsumerFiles(frontendRoot) {

    const files = [];
    const roots = [
        path.join(frontendRoot, 'src', 'app'),
        path.join(frontendRoot, 'app'),
        path.join(frontendRoot, 'src', 'pages'),
        path.join(frontendRoot, 'pages'),
        path.join(frontendRoot, 'src', 'aibit')
    ];

    function walk(directory) {

        if (!fs.existsSync(directory)) {
            return;
        }

        for (const entry of fs.readdirSync(directory, {
            withFileTypes: true
        })) {

            const absolute = path.join(directory, entry.name);

            if (entry.isDirectory()) {
                walk(absolute);
                continue;
            }

            if (/\.(jsx|tsx|js|ts)$/.test(entry.name)) {
                files.push(absolute);
            }
        }
    }

    for (const root of roots) {
        walk(root);
    }

    for (const candidate of [
        path.join(frontendRoot, 'src', 'App.jsx'),
        path.join(frontendRoot, 'src', 'App.tsx'),
        path.join(frontendRoot, 'src', 'App.js'),
        path.join(frontendRoot, 'src', 'main.jsx'),
        path.join(frontendRoot, 'src', 'main.tsx')
    ]) {
        if (fs.existsSync(candidate)) {
            files.push(candidate);
        }
    }

    return files;
}

function preserveBarrelExportsForRemainingConsumers(
    moduleData,
    project,
    features
) {

    const { frontendRoot } = projectRoots(project);
    const moduleName = moduleData.manifest.name;

    if (moduleName !== 'auth' && moduleName !== 'auth-advanced') {
        return { changed: false };
    }

    const indexFile = path.join(
        frontendRoot,
        'src',
        'modules',
        moduleName,
        'index.js'
    );

    if (!fs.existsSync(indexFile)) {
        return { changed: false };
    }

    const allEnabled = Object.fromEntries(
        Object.keys(
            normalizeFeatureDefinitions(
                moduleData.manifest.features
            )
        ).map(id => [id, true])
    );

    const fullBarrel = buildFrontendIndexSource(allEnabled, {
        manifest: moduleData.manifest,
        moduleDirectory: moduleData.directory
    });
    const currentBarrel = fs.readFileSync(indexFile, 'utf8');
    const currentExports = barrelExportNames(currentBarrel);
    const needed = new Set();
    const modulePattern = moduleName === 'auth-advanced'
        ? /modules\/auth-(advanced|admin)/
        : /modules\/auth(?:['"/]|$)/;

    for (const file of listConsumerFiles(frontendRoot)) {
        const source = fs.readFileSync(file, 'utf8');
        for (const name of collectImportedNames(
            source,
            modulePattern
        )) {
            if (!currentExports.has(name)) {
                needed.add(name);
            }
        }
    }

    if (!needed.size) {
        return { changed: false };
    }

    const additions = exportStatementsFor(fullBarrel, needed);

    if (!additions.length) {
        return { changed: false };
    }

    fs.writeFileSync(
        indexFile,
        `${currentBarrel.trimEnd()}\n\n${additions.join('\n')}\n`,
        'utf8'
    );

    return {
        changed: true,
        restored: [...needed]
    };
}

function enabledDependents(definitions, features, featureId) {

    return Object.keys(definitions).filter(id =>
        id !== featureId &&
        features[id] === true &&
        (definitions[id].dependencies || []).includes(featureId)
    );
}

function planDisableFeature(
    moduleData,
    project,
    featureId
) {

    const context = readInstallationRecord(
        project,
        moduleData.manifest.name
    );

    const definitions = normalizeFeatureDefinitions(
        moduleData.manifest.features
    );

    if (!definitions[featureId]) {
        throw new Error(
            `Unknown feature: ${featureId}`
        );
    }

    if (definitions[featureId].required) {
        throw new Error(
            `Feature ${featureId} is required and cannot be disabled`
        );
    }

    if (definitions[featureId].configurable === false) {
        throw new Error(
            `Feature ${featureId} is not configurable and cannot be disabled`
        );
    }

    const currentFeatures =
        context.record.features ||
        resolveFeatures(definitions, {}).features;

    const resolvedCurrent = resolveFeatures(
        definitions,
        currentFeatures,
        { manifest: moduleData.manifest }
    ).features;

    if (resolvedCurrent[featureId] !== true) {
        return {
            context,
            featureId,
            alreadyDisabled: true,
            complete: true,
            features: resolvedCurrent,
            previousFeatures: resolvedCurrent,
            dependents: [],
            filesToKeep: context.record.files || []
        };
    }

    const dependents = enabledDependents(
        definitions,
        resolvedCurrent,
        featureId
    );

    if (dependents.length) {
        throw new Error(
            `Cannot disable ${featureId} while dependent features remain enabled: ` +
            dependents.join(', ')
        );
    }

    let nextFeatures;

    try {
        nextFeatures = resolveFeatures(
            definitions,
            {
                ...resolvedCurrent,
                [featureId]: false
            },
            { manifest: moduleData.manifest }
        ).features;
    } catch (error) {
        throw new Error(
            `Cannot disable ${featureId}: ${error.message}`
        );
    }

    if (nextFeatures[featureId] === true) {
        throw new Error(
            `Cannot disable ${featureId} because another enabled feature still requires it`
        );
    }

    return {
        context,
        featureId,
        alreadyDisabled: false,
        complete: false,
        features: nextFeatures,
        previousFeatures: resolvedCurrent,
        dependents: [],
        filesToKeep: context.record.files || []
    };
}

function writeDisabledFeatureState(
    moduleData,
    project,
    plan
) {

    const { frontendRoot, backendRoot } =
        projectRoots(project);

    const record = {
        ...plan.context.record,
        features: plan.features
    };

    const installationFile = path.join(
        plan.context.integrationDir,
        'installation.json'
    );

    const previousInstallation = fs.existsSync(
        installationFile
    )
        ? fs.readFileSync(installationFile, 'utf8')
        : null;

    fs.writeFileSync(
        installationFile,
        JSON.stringify(record, null, 2) + '\n',
        'utf8'
    );

    const indexFile = path.join(
        frontendRoot,
        'src',
        'modules',
        moduleData.manifest.name,
        'index.js'
    );

    let previousBarrel = null;
    let previousAdminBarrel = null;
    let adminIndexFile = null;

    if (
        (moduleData.manifest.name === 'auth' ||
            moduleData.manifest.name === 'auth-advanced') &&
        fs.existsSync(indexFile)
    ) {
        previousBarrel = fs.readFileSync(
            indexFile,
            'utf8'
        );

        fs.writeFileSync(
            indexFile,
            buildFrontendIndexSource(plan.features, {
                manifest: moduleData.manifest,
                moduleDirectory: moduleData.directory
            }),
            'utf8'
        );
    }

    if (
        moduleData.manifest.name === 'auth-advanced' &&
        moduleData.manifest.admin
    ) {
        const {
            buildAuthAdvancedBarrelSource,
            shouldInstallAdmin
        } = require('./feature-source');

        if (
            shouldInstallAdmin(
                moduleData.manifest,
                plan.features
            )
        ) {
            adminIndexFile = path.join(
                frontendRoot,
                ...(moduleData.manifest.admin.destination ||
                    'src/modules/auth-admin').split('/'),
                'index.js'
            );

            if (fs.existsSync(adminIndexFile)) {
                previousAdminBarrel = fs.readFileSync(
                    adminIndexFile,
                    'utf8'
                );

                fs.writeFileSync(
                    adminIndexFile,
                    buildAuthAdvancedBarrelSource(
                        plan.features,
                        {
                            manifest: moduleData.manifest,
                            moduleDirectory:
                                moduleData.directory,
                            barrelPath: `${moduleData.manifest.admin.source || 'admin'}/index.js`
                        }
                    ),
                    'utf8'
                );
            }
        }
    }

    const {
        applyFeatureConfiguration
    } = require('./setup-runner');

    let featureConfig;

    try {

        featureConfig = applyFeatureConfiguration(
            moduleData.manifest.name,
            {
                frontendDir: frontendRoot,
                backendDir: backendRoot
            },
            plan.features,
            moduleData.manifest.features,
            moduleData.manifest
        );

    } catch (error) {

        if (previousInstallation != null) {
            fs.writeFileSync(
                installationFile,
                previousInstallation,
                'utf8'
            );
        }

        if (previousBarrel != null) {
            fs.writeFileSync(
                indexFile,
                previousBarrel,
                'utf8'
            );
        }

        if (
            previousAdminBarrel != null &&
            adminIndexFile
        ) {
            fs.writeFileSync(
                adminIndexFile,
                previousAdminBarrel,
                'utf8'
            );
        }

        throw error;
    }

    return {
        record,
        frontendRoot,
        backendRoot,
        featureConfig,
        previousInstallation,
        previousBarrel,
        previousAdminBarrel,
        indexFile,
        adminIndexFile,
        installationFile
    };
}

async function applyDisableFeature(
    moduleData,
    project,
    featureId,
    {
        apply = false
    } = {}
) {

    const plan = planDisableFeature(
        moduleData,
        project,
        featureId
    );

    if (plan.alreadyDisabled) {

        if (!apply) {
            return {
                ...plan,
                applied: false,
                status: 'already-disabled',
                complete: true,
                integration: null
            };
        }

        const written = writeDisabledFeatureState(
            moduleData,
            project,
            plan
        );

        const integration = reconcileFeatureIntegration(
            moduleData,
            project,
            plan.features
        );

        preserveBarrelExportsForRemainingConsumers(
            moduleData,
            project,
            plan.features
        );

        const complete = Boolean(integration.complete);

        return {
            ...plan,
            applied: Boolean(
                integration.changed ||
                integration.applied ||
                written.featureConfig?.changed
            ),
            status: complete
                ? 'already-disabled'
                : 'incomplete',
            complete,
            record: written.record,
            integration,
            featureConfig: written.featureConfig
        };
    }

    if (!apply) {
        return {
            ...plan,
            applied: false,
            status: 'planned',
            complete: false,
            integration: null
        };
    }

    let written = null;

    try {

        written = writeDisabledFeatureState(
            moduleData,
            project,
            plan
        );

        const integration = reconcileFeatureIntegration(
            moduleData,
            project,
            plan.features
        );

        preserveBarrelExportsForRemainingConsumers(
            moduleData,
            project,
            plan.features
        );

        const complete = Boolean(integration.complete);

        return {
            ...plan,
            applied: true,
            status: complete ? 'disabled' : 'incomplete',
            complete,
            record: written.record,
            integration,
            featureConfig: written.featureConfig
        };

    } catch (error) {

        if (written?.previousInstallation != null) {
            fs.writeFileSync(
                written.installationFile,
                written.previousInstallation,
                'utf8'
            );
        }

        if (
            written?.previousBarrel != null &&
            written?.indexFile
        ) {
            fs.writeFileSync(
                written.indexFile,
                written.previousBarrel,
                'utf8'
            );
        }

        if (
            written?.previousAdminBarrel != null &&
            written?.adminIndexFile
        ) {
            fs.writeFileSync(
                written.adminIndexFile,
                written.previousAdminBarrel,
                'utf8'
            );
        }

        throw error;
    }
}

module.exports = {
    planEnableFeature,
    applyEnableFeature,
    planDisableFeature,
    applyDisableFeature,
    reconcileFeatureIntegration,
    writeEnabledFeatureFiles,
    writeDisabledFeatureState,
    preserveBarrelExportsForRemainingConsumers,
    syncFeatureDependencies
};
