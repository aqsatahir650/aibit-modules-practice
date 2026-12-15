const fs = require('node:fs');
const path = require('node:path');

const {
    resolveSafePath,
    hashFile
} = require('./source-registry');

const {
    filterInventoryFiles,
    buildFrontendIndexSource
} = require('./feature-source');

const {
    resolveFeatures,
    normalizeFeatureDefinitions
} = require('./feature-resolver');

const {
    readInstallationRecord
} = require('./module-update');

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
            filesToAdd: []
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

    return {
        context,
        featureId,
        alreadyEnabled: false,
        features: nextFeatures,
        filesToAdd
    };
}

function applyEnableFeature(
    moduleData,
    project,
    featureId,
    { apply = false } = {}
) {

    const plan = planEnableFeature(
        moduleData,
        project,
        featureId
    );

    if (plan.alreadyEnabled) {
        return {
            ...plan,
            applied: false,
            status: 'already-enabled'
        };
    }

    if (!apply) {
        return {
            ...plan,
            applied: false,
            status: 'planned'
        };
    }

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

    if (
        moduleData.manifest.name === 'auth' &&
        plan.features.signup !== false
    ) {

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
        plan.features
    );

    return {
        ...plan,
        applied: true,
        status: 'enabled',
        added,
        record
    };
}

module.exports = {
    planEnableFeature,
    applyEnableFeature
};
