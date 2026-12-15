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
    planEnvironment,
    promptMissingEnvironment
} = require('./environment');

const {
    isInteractiveTerminal
} = require('./terminal');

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
        verbose = false,
        reportedPlanIds = null
    } = {}
) {

    const frontendDir = path.resolve(
        project.frontend.directory
    );

    const backendDir = path.resolve(
        project.backend.directory
    );

    const sharedManifest = frontendDir === backendDir;

    let targets;

    if (sharedManifest) {

        const merged = [
            ...new Set([
                ...frontendPackages,
                ...backendPackages
            ])
        ];

        targets = merged.length
            ? [{
                name: 'shared',
                directory: frontendDir,
                packages: merged
            }]
            : [];

    } else {

        targets = [
            {
                name: 'frontend',
                directory: frontendDir,
                packages: frontendPackages
            },
            {
                name: 'backend',
                directory: backendDir,
                packages: backendPackages
            }
        ].filter(target => target.packages.length > 0);
    }

    if (targets.length === 0) {
        return {
            installed: false,
            targets: [],
            resolutions: []
        };
    }

    const sharedReported =
        reportedPlanIds instanceof Set
            ? reportedPlanIds
            : new Set();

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
                target: target.name,
                reportedPlanIds: sharedReported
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
        resolutions,
        reportedPlanIds: sharedReported
    };
}

function setConfigBooleanFlag(source, key, enabled) {

    const desired = `${key}: ${enabled ? 'true' : 'false'}`;
    const pattern = new RegExp(
        `${key}\\s*:\\s*(true|false)`
    );

    if (pattern.test(source)) {
        return source.replace(pattern, desired);
    }

    if (/signupEnabled\s*:\s*(true|false)/.test(source)) {
        return source.replace(
            /(signupEnabled\s*:\s*(?:true|false)\s*,?)/,
            `$1\n\n    ${desired},`
        );
    }

    if (/apiUrl\s*:\s*['"][^'"]*['"]\s*,?/.test(source)) {
        return source.replace(
            /(apiUrl\s*:\s*['"][^'"]*['"]\s*,?)/,
            `$1\n\n    ${desired},`
        );
    }

    return source;
}

function resolveConfigFlagEnabled(featureId, features) {

    if (featureId === 'signup') {
        return features.signup !== false;
    }

    return features[featureId] === true;
}

function applyFeatureConfiguration(
    moduleName,
    projectPaths,
    features,
    featureDefinitions = null
) {

    if (moduleName !== 'auth' || !features) {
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

    let source = fs.readFileSync(configFile, 'utf8');
    const original = source;

    const definitions = normalizeFeatureDefinitions(
        featureDefinitions || {}
    );

    const updates = [];

    for (const [featureId, definition] of Object.entries(
        definitions
    )) {

        const key = definition.integration?.configKey;

        if (!key) {
            continue;
        }

        updates.push({
            key,
            enabled: resolveConfigFlagEnabled(
                featureId,
                features
            )
        });
    }

    if (!updates.length) {
        updates.push({
            key: 'signupEnabled',
            enabled: features.signup !== false
        });

        if (
            Object.prototype.hasOwnProperty.call(
                features,
                'remember-me'
            )
        ) {
            updates.push({
                key: 'rememberMeEnabled',
                enabled: features['remember-me'] === true
            });
        }
    }

    for (const item of updates) {
        source = setConfigBooleanFlag(
            source,
            item.key,
            item.enabled
        );
    }

    if (source === original) {
        return { changed: false };
    }

    const backup = `${configFile}.aibit-backup`;

    if (!fs.existsSync(backup)) {
        fs.copyFileSync(configFile, backup);
    }

    fs.writeFileSync(configFile, source, 'utf8');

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
        compatibility,
        { features: resolved.features }
    );

    const sourcePlan = createSourcePlan(
        moduleData,
        project,
        { features: resolved.features }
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
        verbose = false,
        replaceInvalidSecrets = false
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

    // Prepare environment before source so a later source failure
    // does not block automatic SESSION_SECRET generation, and a
    // successful install always has a loadable backend secret.
    let environment = null;

    if (!skipEnvironment) {

        const envTarget = {
            backend: {
                directory: projectPaths.backendDir
            }
        };

        let promptedValues = {};
        let replaceInvalidSecrets = false;

        const plannedEnv = planEnvironment(
            moduleData.manifest,
            envTarget
        );

        if (
            plannedEnv.processConflicts?.length
        ) {
            console.warn(
                '\nWarning: process environment values conflict ' +
                'with backend .env for: ' +
                plannedEnv.processConflicts
                    .map(item => item.name)
                    .join(', ') +
                '. The project .env file is authoritative.'
            );
        }

        if (
            plannedEnv.missingRequired?.length &&
            isInteractiveTerminal()
        ) {

            const prompted =
                await promptMissingEnvironment(
                    plannedEnv
                );

            promptedValues = prompted.values || {};
        }

        if (plannedEnv.invalidSecrets?.length) {

            console.warn(
                '\nInvalid session secret detected in backend .env ' +
                `(${plannedEnv.invalidSecrets.map(item => item.name).join(', ')}). ` +
                'Core Node requires at least 32 UTF-8 bytes.'
            );

            if (replaceInvalidSecrets) {
                // explicit non-interactive approval
            } else if (isInteractiveTerminal()) {

                const { confirm } =
                    await import('@inquirer/prompts');

                replaceInvalidSecrets = await confirm({
                    message:
                        'Generate and replace the invalid session secret?',
                    default: false
                });
            }
        }

        environment = prepareEnvironment(
            moduleData.manifest,
            envTarget,
            {
                values: promptedValues,
                replaceInvalidSecrets
            }
        );

        if (environment.deferredInvalidSecrets?.length) {
            console.warn(
                '\nEnvironment incomplete: invalid session secret was preserved. ' +
                'Re-run interactively to approve replacement, or set a strong ' +
                'SESSION_SECRET (32+ UTF-8 bytes) in the backend .env file.'
            );
        }
    }

    const sourceResult = installSource(
        moduleData,
        updatedProject,
        { features: planned.features }
    );

    const featureConfig = applyFeatureConfiguration(
        moduleData.manifest.name,
        projectPaths,
        planned.features,
        moduleData.manifest.features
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
