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
        currentFeatures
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

async function applyEnableFeature(
    moduleData,
    project,
    featureId,
    {
        apply = false,
        database = null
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
                dependencySync.applied
            ),
            status: complete
                ? 'already-enabled'
                : 'incomplete',
            complete,
            inconsistencies: reassessment.inconsistencies,
            integration,
            featureConfig,
            dependencySync,
            migrationPlan: reassessment.migrationPlan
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
            migrationPlan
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
    reconcileFeatureIntegration,
    writeEnabledFeatureFiles,
    syncFeatureDependencies
};
