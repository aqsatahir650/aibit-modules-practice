const path = require('node:path');
const fs = require('node:fs');

const {
    detectProject,
    checkModuleCompatibility
} = require('./compatibility');

const {
    resolveDependencies
} = require('./dependency-resolver');

const {
    installWithConflictResolution
} = require('./dependency-resolution');

const {
    createSourcePlan,
    installSource
} = require('./source-installer');

const {
    prepareEnvironment,
    planEnvironment
} = require('./environment');

const {
    applyApplicationIntegration,
    inspectIntegrationState
} = require('./integration-engine');

const {
    resolveFeatures,
    normalizeFeatureDefinitions
} = require('./feature-resolver');

async function installRequiredDependencies(
    project,
    frontendPackages,
    backendPackages,
    {
        dryRun = false,
        approveDeps = false,
        approvePlanId = null,
        interactiveApprover = null,
        verbose = false
    } = {}
) {

    const targets = [
        {
            name: 'frontend',
            directory: project.frontend.directory,
            packages: frontendPackages
        },
        {
            name: 'backend',
            directory: project.backend.directory,
            packages: backendPackages
        }
    ].filter(target => target.packages.length > 0);

    if (targets.length === 0) {
        return {
            installed: false,
            targets: [],
            resolutions: []
        };
    }

    const resolutions = [];

    for (const target of targets) {

        const result = await installWithConflictResolution(
            target.directory,
            target.packages,
            {
                dryRun,
                approveDeps,
                approvePlanId,
                interactiveApprover,
                verbose,
                target: target.name
            }
        );

        resolutions.push({
            target: target.name,
            directory: target.directory,
            ...result
        });
    }

    return {
        installed: resolutions.some(
            item => item.installed
        ),
        targets,
        resolutions
    };
}

function applyFeatureConfiguration(
    moduleName,
    projectPaths,
    features
) {

    if (moduleName !== 'auth' || !features) {
        return { changed: false };
    }

    if (features.signup !== false) {
        return { changed: false };
    }

    const configFile = path.join(
        projectPaths.frontendDir,
        'src',
        'modules',
        'auth',
        'config',
        'auth.config.js'
    );

    if (!fs.existsSync(configFile)) {
        return { changed: false };
    }

    const source = fs.readFileSync(configFile, 'utf8');

    if (/signupEnabled\s*:\s*false/.test(source)) {
        return { changed: false };
    }

    if (!/signupEnabled\s*:\s*true/.test(source)) {
        return { changed: false };
    }

    const backup = `${configFile}.aibit-backup`;

    if (!fs.existsSync(backup)) {
        fs.copyFileSync(configFile, backup);
    }

    const updated = source.replace(
        /signupEnabled\s*:\s*true/,
        'signupEnabled: false'
    );

    fs.writeFileSync(configFile, updated, 'utf8');

    return {
        changed: true,
        file: configFile
    };
}

function planSingleModuleSetup(
    moduleData,
    projectPaths,
    { features = null } = {}
) {

    const project = detectProject({
        frontendDir: projectPaths.frontendDir,
        backendDir: projectPaths.backendDir
    });

    const resolved = resolveFeatures(
        moduleData.manifest.features,
        features || {}
    );

    const compatibility = checkModuleCompatibility(
        moduleData.manifest,
        project
    );

    const dependencies = resolveDependencies(
        moduleData.manifest,
        project,
        compatibility
    );

    const sourcePlan = createSourcePlan(
        moduleData,
        project
    );

    const environmentPlan = planEnvironment(
        moduleData.manifest,
        {
            backend: {
                directory: projectPaths.backendDir
            }
        }
    );

    const integrationPlan =
        applyApplicationIntegration(
            moduleData.manifest.name,
            projectPaths,
            {
                apply: false,
                features: resolved.features
            }
        );

    return {
        moduleData,
        project,
        features: resolved.features,
        compatibility,
        dependencies,
        sourcePlan,
        environmentPlan,
        integrationPlan
    };
}

async function applySingleModuleSetup(
    moduleData,
    projectPaths,
    {
        features = null,
        skipDependencies = false,
        skipEnvironment = false,
        skipIntegration = false,
        approveDeps = false,
        approvePlanId = null,
        interactiveApprover = null,
        verbose = false
    } = {}
) {

    const planned = planSingleModuleSetup(
        moduleData,
        projectPaths,
        { features }
    );

    if (
        planned.dependencies.blockers.length > 0 ||
        planned.sourcePlan.conflicts.length > 0
    ) {
        return {
            ...planned,
            applied: false,
            status: 'blocked',
            blockers: [
                ...planned.dependencies.blockers,
                ...planned.sourcePlan.conflicts.map(
                    item => ({ message: item })
                )
            ]
        };
    }

    let dependencyInstall = null;

    if (!skipDependencies) {

        dependencyInstall = await installRequiredDependencies(
            planned.project,
            planned.dependencies.frontendPackages,
            planned.dependencies.backendPackages,
            {
                approveDeps,
                approvePlanId,
                interactiveApprover,
                verbose
            }
        );
    }

    const updatedProject = detectProject({
        frontendDir: projectPaths.frontendDir,
        backendDir: projectPaths.backendDir
    });

    const sourceResult = installSource(
        moduleData,
        updatedProject,
        { features: planned.features }
    );

    let environment = null;

    if (!skipEnvironment) {

        environment = prepareEnvironment(
            moduleData.manifest,
            {
                backend: {
                    directory: projectPaths.backendDir
                }
            }
        );
    }

    const featureConfig = applyFeatureConfiguration(
        moduleData.manifest.name,
        projectPaths,
        planned.features
    );

    let integration = null;

    if (!skipIntegration) {

        integration = applyApplicationIntegration(
            moduleData.manifest.name,
            projectPaths,
            {
                apply: true,
                features: planned.features
            }
        );
    }

    return {
        ...planned,
        applied: true,
        status: 'installed',
        dependencyInstall,
        sourceResult,
        environment,
        featureConfig,
        integration
    };
}

function repairModuleIntegration(
    moduleName,
    projectPaths,
    {
        apply = false,
        features = null
    } = {}
) {

    const inspection = inspectIntegrationState(
        moduleName,
        projectPaths,
        { features }
    );

    if (inspection.alreadyIntegrated) {
        return {
            ...inspection,
            applied: false,
            status: 'already-integrated',
            complete: true
        };
    }

    return applyApplicationIntegration(
        moduleName,
        projectPaths,
        {
            apply,
            features
        }
    );
}

module.exports = {
    installRequiredDependencies,
    applyFeatureConfiguration,
    planSingleModuleSetup,
    applySingleModuleSetup,
    repairModuleIntegration,
    normalizeFeatureDefinitions
};
