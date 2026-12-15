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

    if (currentFeatures[featureId] !== false) {
        return {
            context,
            featureId,
            alreadyEnabled: true,
            features: currentFeatures,
            filesToAdd: [],
            migrationsToConsider: []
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
        features: nextFeatures,
        previousFeatures: currentFeatures,
        filesToAdd,
        migrationsToConsider
    };
}

function writeEnabledFeatureFiles(
    moduleData,
    project,
    plan
) {

    const frontendRoot = fs.realpathSync(
        project.frontendDir ||
        project.frontend.directory
    );

    const backendRoot = fs.realpathSync(
        project.backendDir ||
        project.backend.directory
    );

    const added = [];

    for (const file of plan.filesToAdd) {

        const source = resolveSafePath(
            moduleData.directory,
            file.path
        );

        let destinationRoot = frontendRoot;
        let relative = null;

        if (file.path.startsWith('frontend/')) {
            relative =
                `src/modules/${moduleData.manifest.name}/` +
                file.path.slice('frontend/'.length);
            destinationRoot = frontendRoot;
        } else if (file.path.startsWith('backend/')) {
            relative =
                `modules/${moduleData.manifest.name}/` +
                file.path.slice('backend/'.length);
            destinationRoot = backendRoot;
        } else if (file.path.startsWith('migrations/')) {
            relative =
                `aibit-integration/${moduleData.manifest.name}/` +
                file.path;
            destinationRoot = frontendRoot;
        } else {
            continue;
        }

        const destination = path.join(
            destinationRoot,
            ...relative.split('/')
        );

        if (fs.existsSync(destination)) {
            continue;
        }

        fs.mkdirSync(path.dirname(destination), {
            recursive: true
        });

        fs.copyFileSync(
            source,
            destination,
            fs.constants.COPYFILE_EXCL
        );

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

        added.push({
            source: file.path,
            destination: relative.replace(/\\/g, '/'),
            sha256: hashFile(destination)
        });
    }

    const record = {
        ...plan.context.record,
        features: plan.features,
        files: [
            ...plan.context.record.files,
            ...added.map(item => {

                const owner = item.source.startsWith(
                    'backend/'
                )
                    ? 'backend'
                    : 'frontend';

                const root = owner === 'backend'
                    ? backendRoot
                    : frontendRoot;

                const absolute = path.join(
                    root,
                    ...item.destination.split('/')
                );

                return {
                    source: item.source,
                    owner,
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

    fs.writeFileSync(
        path.join(
            plan.context.integrationDir,
            'installation.json'
        ),
        JSON.stringify(record, null, 2) + '\n',
        'utf8'
    );

    if (moduleData.manifest.name === 'auth') {

        const indexFile = path.join(
            frontendRoot,
            'src',
            'modules',
            'auth',
            'index.js'
        );

        if (fs.existsSync(indexFile)) {
            fs.writeFileSync(
                indexFile,
                buildFrontendIndexSource(plan.features),
                'utf8'
            );
        }
    }

    const {
        applyFeatureConfiguration
    } = require('./setup-runner');

    applyFeatureConfiguration(
        moduleData.manifest.name,
        {
            frontendDir: frontendRoot,
            backendDir: backendRoot
        },
        plan.features,
        moduleData.manifest.features
    );

    return {
        added,
        record,
        frontendRoot,
        backendRoot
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

    if (plan.alreadyEnabled) {

        if (!apply) {
            return {
                ...plan,
                applied: false,
                status: 'already-enabled',
                complete: true,
                migrationPlan: null,
                integration: null
            };
        }

        const integration = reconcileFeatureIntegration(
            moduleData,
            project,
            plan.features
        );

        return {
            ...plan,
            applied: Boolean(
                integration.changed ||
                integration.applied
            ),
            status: integration.complete
                ? 'already-enabled'
                : 'incomplete',
            complete: Boolean(integration.complete),
            integration,
            migrationPlan: null
        };
    }

    if (!apply) {
        return {
            ...plan,
            applied: false,
            status: 'planned',
            complete: false,
            migrationPlan: null,
            integration: null
        };
    }

    const written = writeEnabledFeatureFiles(
        moduleData,
        project,
        plan
    );

    const integration = reconcileFeatureIntegration(
        moduleData,
        project,
        plan.features
    );

    let migrationPlan = {
        pending: plan.migrationsToConsider,
        applied: [],
        blockers: [],
        offline: true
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
                moduleData.manifest.features
        });
    }

    const complete =
        Boolean(integration.complete) &&
        !(migrationPlan.blockers || []).length;

    return {
        ...plan,
        applied: true,
        status: complete ? 'enabled' : 'incomplete',
        complete,
        added: written.added,
        record: written.record,
        integration,
        migrationPlan
    };
}

module.exports = {
    planEnableFeature,
    applyEnableFeature,
    reconcileFeatureIntegration
};
