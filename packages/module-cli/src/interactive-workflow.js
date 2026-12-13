const {
    listModules,
    loadModule
} = require('./source-registry');

const {
    selectableFeatures,
    resolveFeatures,
    normalizeFeatureDefinitions
} = require('./feature-resolver');

const {
    planMultiModuleInstallation
} = require('./multi-module-planner');

function isInteractiveTerminal() {
    return Boolean(
        process.stdin.isTTY &&
        process.stdout.isTTY
    );
}

function filterModules(modules, {
    query = '',
    includePreview = false
} = {}) {

    const normalized = String(query || '')
        .trim()
        .toLowerCase();

    return modules.filter(module => {

        if (
            module.status === 'development' ||
            module.status === 'unavailable'
        ) {
            return false;
        }

        if (
            module.status === 'preview' &&
            !includePreview
        ) {
            return false;
        }

        if (module.status !== 'ready' &&
            module.status !== 'preview'
        ) {
            return false;
        }

        if (!normalized) {
            return true;
        }

        return (
            module.name.includes(normalized) ||
            String(module.title || '')
                .toLowerCase()
                .includes(normalized) ||
            String(module.description || '')
                .toLowerCase()
                .includes(normalized)
        );
    });
}

async function runInteractiveSelection(
    registry,
    project,
    installed,
    {
        allowPreview = false
    } = {}
) {

    if (!isInteractiveTerminal()) {
        throw new Error(
            'Interactive mode requires a TTY. ' +
            'Use explicit commands such as: aibit setup <module> --apply'
        );
    }

    const { checkbox, input, confirm } =
        await import('@inquirer/prompts');

    console.log('\nDetected project:');
    console.table({
        frontend: project.frontendDir,
        backend: project.backendDir
    });

    console.log('\nInstalled modules:');
    console.table(installed.length ? installed : [
        { module: '(none)', version: '-' }
    ]);

    const allModules = listModules(registry);

    let includePreview = allowPreview;

    if (!includePreview) {

        const previewCount = allModules.filter(
            item => item.status === 'preview'
        ).length;

        if (previewCount > 0) {

            includePreview = await confirm({
                message:
                    `Include ${previewCount} preview module(s)?`,
                default: false
            });
        }
    }

    const query = await input({
        message:
            'Filter modules (leave blank for all ready modules):',
        default: ''
    });

    const candidates = filterModules(allModules, {
        query,
        includePreview
    });

    if (candidates.length === 0) {
        throw new Error(
            'No modules matched the current filter'
        );
    }

    const selected = await checkbox({
        message: 'Select modules to install:',
        pageSize: 15,
        choices: candidates.map(module => ({
            name:
                `${module.title || module.name} ` +
                `(${module.name}@${module.version}` +
                `${module.status === 'preview' ? ', preview' : ''})`,
            value: module.name
        })),
        validate: value =>
            value.length > 0 ||
            'Select at least one module'
    });

    const featureSelections = {};

    for (const name of selected) {

        const moduleData = loadModule(
            registry,
            name,
            { allowPreview: includePreview }
        );

        const optional = selectableFeatures(
            moduleData.manifest.features
        );

        if (optional.length === 0) {

            featureSelections[name] = resolveFeatures(
                moduleData.manifest.features,
                {}
            ).features;

            continue;
        }

        const chosen = await checkbox({
            message: `Optional features for ${name}:`,
            pageSize: 12,
            choices: optional.map(feature => ({
                name:
                    `${feature.label}` +
                    (feature.description
                        ? ` — ${feature.description}`
                        : ''),
                value: feature.id,
                checked: Boolean(
                    feature.defaultEnabled
                )
            }))
        });

        const selectedMap = Object.fromEntries(
            optional.map(feature => [
                feature.id,
                chosen.includes(feature.id)
            ])
        );

        featureSelections[name] = resolveFeatures(
            moduleData.manifest.features,
            selectedMap
        ).features;
    }

    const plan = planMultiModuleInstallation(
        registry,
        selected,
        project,
        {
            allowPreview: includePreview,
            featureSelections,
            installedModules: installed
        }
    );

    console.log('\nInstallation plan:');
    console.table(
        plan.modules.map(module => ({
            module: module.name,
            version: module.version,
            order: plan.order.indexOf(module.name) + 1,
            features: Object.entries(module.features)
                .filter(([, enabled]) => enabled)
                .map(([id]) => id)
                .join(', '),
            alreadyInstalled: module.alreadyInstalled
        }))
    );

    console.log('\nDependencies to install:');
    console.log({
        frontend: plan.frontendPackages,
        backend: plan.backendPackages,
        reused: plan.reused
    });

    if (plan.warnings.length) {
        console.log('\nWarnings:');
        for (const warning of plan.warnings) {
            console.log(`- ${warning}`);
        }
    }

    if (plan.blockers.length) {
        console.error('\nBlockers:');
        console.table(plan.blockers);
        throw new Error(
            'Installation cannot proceed safely'
        );
    }

    for (const module of plan.modules) {

        if (module.environmentPlan?.missingRequired?.length) {

            console.log(
                `\nMissing required environment for ${module.name}:`
            );

            console.table(
                module.environmentPlan.missingRequired
            );
        }

        if (module.migrationsPending) {
            console.log(
                `\nDatabase migrations for ${module.name} remain pending until: aibit migrate ${module.name} --apply`
            );
        }
    }

    const proceed = await confirm({
        message: 'Apply this installation plan?',
        default: false
    });

    if (!proceed) {
        return {
            cancelled: true,
            plan
        };
    }

    return {
        cancelled: false,
        plan,
        selected,
        featureSelections,
        allowPreview: includePreview
    };
}

module.exports = {
    isInteractiveTerminal,
    filterModules,
    runInteractiveSelection,
    normalizeFeatureDefinitions
};
