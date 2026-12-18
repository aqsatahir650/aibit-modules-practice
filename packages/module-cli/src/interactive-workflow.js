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

const {
    detectProject
} = require('./compatibility');

const {
    collectEarlyIncompatibilityBlockers
} = require('./module-conflicts');

const {
    isInteractiveTerminal
} = require('./terminal');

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

async function promptOptionalFeatures(
    registry,
    moduleNames,
    {
        allowPreview = false,
        existingSelections = {}
    } = {}
) {

    if (!isInteractiveTerminal()) {
        throw new Error(
            'Feature selection prompts require a TTY'
        );
    }

    const { checkbox } =
        await import('@inquirer/prompts');

    const featureSelections = {
        ...existingSelections
    };

    for (const name of moduleNames) {

        if (
            existingSelections[name] &&
            Object.keys(existingSelections[name]).length
        ) {
            continue;
        }

        const moduleData = loadModule(
            registry,
            name,
            { allowPreview }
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

    return featureSelections;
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

    const selectedManifests = selected.map(name =>
        loadModule(registry, name, {
            allowPreview: includePreview
        }).manifest
    );

    const earlyConflicts = collectEarlyIncompatibilityBlockers(
        selectedManifests,
        project,
        {
            installed,
            registry
        }
    );

    if (earlyConflicts.blockers.length) {
        console.error('\nIncompatible modules:');
        console.table(earlyConflicts.blockers);
        throw new Error(
            'Resolve module conflicts before selecting features'
        );
    }

    const featureSelections = await promptOptionalFeatures(
        registry,
        selected,
        { allowPreview: includePreview }
    );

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

    const {
        printCompactModulePlan,
        printCompactDependencyPlan,
        printEnvironmentOverview
    } = require('./cli-output');

    printCompactModulePlan(plan.modules);
    printCompactDependencyPlan(plan);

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

        printEnvironmentOverview(
            module.environmentPlan
        );

        if (module.environmentPlan?.missingRequired?.length) {

            console.log(
                `\nMissing required environment for ${module.name}:`
            );

            for (const item of
                module.environmentPlan.missingRequired
            ) {
                console.log(`  - ${item.name}`);
            }
        }

        if (module.migrationsPending) {
            const {
                formatNpxCommand
            } = require('./cli-output');
            const {
                version: cliVersion
            } = require('../package.json');

            console.log(
                `\nDatabase migrations for ${module.name} remain pending until:`
            );
            console.log(
                '  ' +
                formatNpxCommand(
                    cliVersion,
                    ['migrate', module.name, '--apply']
                )
            );
        }
    }

    let dependencyProbe = null;

    if (
        plan.frontendPackages.length ||
        plan.backendPackages.length
    ) {

        console.log(
            '\nAnalyzing dependency compatibility...'
        );

        const detected = detectProject({
            frontendDir: project.frontendDir,
            backendDir: project.backendDir
        });

        try {

            const {
                installRequiredDependencies
            } = require('./setup-runner');

            dependencyProbe =
                await installRequiredDependencies(
                    detected,
                    plan.frontendPackages,
                    plan.backendPackages,
                    { dryRun: true }
                );

            for (const resolution of
                dependencyProbe.resolutions || []
            ) {

                if (resolution.plan?.changes?.length) {

                    const reported =
                        dependencyProbe.reportedPlanIds;

                    if (
                        !(reported instanceof Set) ||
                        !reported.has(resolution.plan.id)
                    ) {
                        console.log(
                            `\nProposed dependency resolution (${resolution.target}):`
                        );
                        console.log(resolution.plan.summary);
                    }

                    if (reported instanceof Set) {
                        reported.add(resolution.plan.id);
                    }
                }
            }

        } catch (error) {

            if (error.code === 'DEPENDENCY_UNRESOLVABLE') {
                console.error(
                    `\n${error.message}`
                );
                throw error;
            }

            throw error;
        }
    }

    const pendingApprovals = (dependencyProbe?.resolutions || [])
        .filter(item =>
            item.plan?.needsApproval &&
            item.plan?.changes?.length
        )
        .map(item => item.plan);

    let confirmMessage = 'Apply this installation plan?';

    if (pendingApprovals.length) {

        confirmMessage =
            'Apply this installation plan and approve the ' +
            `dependency change${pendingApprovals.length > 1 ? 's' : ''} ` +
            `(${pendingApprovals.map(item => item.id).join(', ')})?`;
    }

    const proceed = await confirm({
        message: confirmMessage,
        default: false
    });

    if (!proceed) {
        return {
            cancelled: true,
            plan,
            dependencyProbe
        };
    }

    return {
        cancelled: false,
        plan,
        selected,
        featureSelections,
        allowPreview: includePreview,
        dependencyProbe,
        approvedDependencyPlanIds: pendingApprovals.map(
            item => item.id
        )
    };
}

module.exports = {
    isInteractiveTerminal,
    filterModules,
    promptOptionalFeatures,
    runInteractiveSelection,
    normalizeFeatureDefinitions
};
