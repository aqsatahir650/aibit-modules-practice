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
    resolveApplicationOriginConfig,
    ensureApplicationOriginEnv
} = require('./frontend-url');

const {
    resolveEmailSetup,
    ensureEmailEnvironment,
    promptEmailSetup
} = require('./email-setup');

const {
    resolveCaptchaSetup,
    ensureCaptchaEnvironment,
    promptCaptchaSetup
} = require('./captcha-setup');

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

const {
    collectModuleConflictBlockers
} = require('./module-conflicts');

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

function applyFeatureConfiguration(
    moduleName,
    projectPaths,
    features,
    featureDefinitions = null,
    manifest = null
) {

    if (!features) {
        return { changed: false };
    }

    // auth-advanced has no boolean flags in its client config; the
    // backend /config endpoint is the source of truth for the UI.
    if (
        moduleName === 'auth-advanced' ||
        manifest?.name === 'auth-advanced'
    ) {
        return { changed: false };
    }

    const {
        resolveModuleConfigFile,
        resolveConfigFlagEnabled:
            resolveFlag
    } = require('./feature-state');

    const configFile = resolveModuleConfigFile(
        moduleName,
        projectPaths,
        manifest
    );

    if (!configFile || !fs.existsSync(configFile)) {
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
            enabled: resolveFlag(featureId, features)
        });
    }

    if (!updates.length && moduleName === 'auth') {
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

    if (!updates.length) {
        return { changed: false };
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
    {
        features = null,
        installAdmin = false,
        adminDirectory = null,
        preset = null,
        targets = null,
        backendUrl = null
    } = {}
) {

    const project = detectProject({
        frontendDir: projectPaths.frontendDir,
        backendDir: projectPaths.backendDir || projectPaths.frontendDir
    });
    project.skipBackend = Boolean(projectPaths.skipBackend);

    if (
        project.skipBackend &&
        moduleData.manifest.name !== 'universal-booking'
    ) {
        throw new Error(
            'Frontend-only installation with --backend-url is supported for universal-booking. Other modules still require a local Express backend.'
        );
    }

    if (project.skipBackend && !backendUrl) {
        throw new Error(
            'Frontend-only Universal Booking installation requires --backend-url for a compatible booking API.'
        );
    }

    const resolved = resolveFeatures(
        moduleData.manifest.features,
        features || {},
        {
            manifest: moduleData.manifest,
            throwOnConstraintViolation: false
        }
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

    // Module collisions and feature constraints block both
    // dry-run planning and apply.
    const moduleConflicts = collectModuleConflictBlockers(
        moduleData.manifest,
        resolved.features,
        projectPaths
    );

    const constraintErrors = resolved.constraintErrors || [];

    const sourcePlan = constraintErrors.length
        ? {
            module: moduleData.manifest.name,
            version: moduleData.manifest.version,
            files: [],
            directories: [],
            conflicts: []
        }
        : createSourcePlan(
            moduleData,
            project,
            {
                features: resolved.features,
                installAdmin,
                adminDirectory,
                frontendCount:
                    projectPaths.detection?.frontends?.length || 1,
                preset,
                targets: project.skipBackend
                    ? ['web']
                    : targets
            }
        );

    const environmentPlan = project.skipBackend
        ? { variables: [], blockers: [] }
        : planEnvironment(
            moduleData.manifest,
            {
                backend: {
                    directory: projectPaths.backendDir
                }
            },
            { features: resolved.features }
        );

    const integrationPlan =
        applyApplicationIntegration(
            moduleData.manifest.name,
            projectPaths,
            {
                apply: false,
                features: resolved.features,
                installAdmin: Boolean(sourcePlan.adminIncluded),
                preset,
                backendUrl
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
        integrationPlan,
        moduleConflicts,
        constraintErrors,
        installAdmin,
        adminDirectory,
        preset,
        targets,
        backendUrl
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
        replaceInvalidSecrets = false,
        installAdmin = false,
        adminDirectory = null,
        appUrl = null,
        emailProvider = null,
        captchaProvider = null,
        preset = null,
        targets = null,
        backendUrl = null
    } = {}
) {

    const planned = planSingleModuleSetup(
        moduleData,
        projectPaths,
        { features, installAdmin, adminDirectory, preset, targets, backendUrl }
    );

    if (
        planned.dependencies.blockers.length > 0 ||
        planned.sourcePlan.conflicts.length > 0 ||
        planned.moduleConflicts.blockers.length > 0 ||
        planned.constraintErrors.length > 0
    ) {
        return {
            ...planned,
            applied: false,
            status: 'blocked',
            blockers: [
                ...planned.dependencies.blockers,
                ...planned.moduleConflicts.blockers,
                ...planned.constraintErrors.map(
                    message => ({
                        type: 'feature-constraint',
                        message
                    })
                ),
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
    updatedProject.skipBackend = Boolean(projectPaths.skipBackend);

    // Prepare environment before source so a later source failure
    // does not block automatic SESSION_SECRET generation, and a
    // successful install always has a loadable backend secret.
    let environment = null;

    if (!skipEnvironment && !projectPaths.skipBackend) {

        const envTarget = {
            backend: {
                directory: projectPaths.backendDir
            }
        };

        let promptedValues = {};
        let replaceInvalidSecrets = false;

        const plannedEnv = planEnvironment(
            moduleData.manifest,
            envTarget,
            { features: planned.features }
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

        const originConfig = resolveApplicationOriginConfig({
            frontendDir: projectPaths.frontendDir,
            backendDir: projectPaths.backendDir,
            framework: updatedProject?.frontend?.framework ||
                updatedProject?.framework ||
                null,
            projectConfig: updatedProject?.config,
            appUrl
        });

        if (originConfig.status === 'ambiguous') {
            console.warn('\nWarning: ' + originConfig.reason);
        }

        const originDefaults = {};

        if (originConfig.status === 'resolved' && originConfig.appUrl) {
            originDefaults.APP_URL = originConfig.appUrl;
        }

        environment = prepareEnvironment(
            moduleData.manifest,
            envTarget,
            {
                values: promptedValues,
                replaceInvalidSecrets,
                features: planned.features,
                resolvedDefaults: originDefaults
            }
        );

        const originWrite = ensureApplicationOriginEnv({
            frontendDir: projectPaths.frontendDir,
            backendDir: projectPaths.backendDir,
            framework: updatedProject?.frontend?.framework ||
                updatedProject?.framework ||
                null,
            projectConfig: updatedProject?.config,
            appUrl: appUrl || originConfig.appUrl || null,
            apply: true
        });

        if (originWrite.changed) {
            environment = {
                ...environment,
                applicationOrigin: originWrite
            };
        }

        let emailChoice = { emailProvider, deferred: false };

        if (!emailChoice.emailProvider) {
            const plannedEmail = resolveEmailSetup({
                features: planned.features,
                manifest: moduleData.manifest,
                backendDir: projectPaths.backendDir
            });

            if (plannedEmail.status === 'unconfigured') {
                emailChoice = await promptEmailSetup(plannedEmail);
            }
        }

        const emailWrite = ensureEmailEnvironment({
            features: planned.features,
            manifest: moduleData.manifest,
            backendDir: projectPaths.backendDir,
            emailProvider: emailChoice.emailProvider,
            apply: true
        });

        if (emailWrite.status !== 'not-required') {
            environment = {
                ...environment,
                emailSetup: emailWrite
            };
            if (emailWrite.message) {
                if (emailWrite.status === 'blocked') {
                    console.warn('\nWarning: ' + emailWrite.message);
                } else {
                    console.log('\n' + emailWrite.message);
                }
            }
        }

        let captchaChoice = { captchaProvider, deferred: false };

        if (!captchaChoice.captchaProvider) {
            const plannedCaptcha = resolveCaptchaSetup({
                features: planned.features,
                backendDir: projectPaths.backendDir
            });

            if (plannedCaptcha.status === 'unconfigured') {
                captchaChoice = await promptCaptchaSetup(plannedCaptcha);
            }
        }

        const captchaWrite = ensureCaptchaEnvironment({
            features: planned.features,
            backendDir: projectPaths.backendDir,
            captchaProvider: captchaChoice.captchaProvider,
            apply: true
        });

        if (captchaWrite.status !== 'not-required') {
            environment = {
                ...environment,
                captchaSetup: captchaWrite
            };
            if (captchaWrite.message) {
                if (captchaWrite.status === 'blocked') {
                    console.warn('\nWarning: ' + captchaWrite.message);
                } else {
                    console.log('\n' + captchaWrite.message);
                }
            }
        }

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
        {
            features: planned.features,
            installAdmin,
            adminDirectory,
            frontendCount:
                projectPaths.detection?.frontends?.length || 1,
            preset: planned.preset || preset,
            targets: updatedProject.skipBackend
                ? ['web']
                : (planned.targets || targets)
        }
    );

    const featureConfig = applyFeatureConfiguration(
        moduleData.manifest.name,
        projectPaths,
        planned.features,
        moduleData.manifest.features,
        moduleData.manifest
    );

    if (moduleData.manifest.presets && (planned.preset || preset)) {
        const presetKey = planned.preset || preset;
        const configPath = path.join(
            projectPaths.frontendDir,
            'booking.config.json'
        );
        const presetConfig =
            moduleData.manifest.presets.catalog?.[presetKey] || {};
        fs.writeFileSync(
            configPath,
            JSON.stringify({
                preset: presetKey,
                features: planned.features,
                terminology: presetConfig.terminology || null,
                bookingModels: presetConfig.bookingModels || null,
                backendUrl: planned.backendUrl || backendUrl || null
            }, null, 2) + '\n'
        );
    }

    let integration = null;

    if (!skipIntegration) {

        integration = applyApplicationIntegration(
            moduleData.manifest.name,
            projectPaths,
            {
                apply: true,
                features: planned.features,
                installAdmin: Boolean(
                    sourceResult.plan?.adminIncluded
                ),
                preset: planned.preset || preset,
                backendUrl: planned.backendUrl || backendUrl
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
        features = null,
        featureDefinitions = null,
        manifest = null,
        moduleData = null
    } = {}
) {

    const definitions =
        featureDefinitions ||
        moduleData?.manifest?.features ||
        null;

    const resolvedManifest =
        manifest ||
        moduleData?.manifest ||
        null;

    let featureConfig = { changed: false };
    let featureInconsistencies = [];

    if (features && moduleData) {

        const {
            inspectFeatureState
        } = require('./feature-state');

        const {
            normalizeFeatureDefinitions,
            resolveFeatures
        } = require('./feature-resolver');

        const normalized = normalizeFeatureDefinitions(
            moduleData.manifest.features
        );

        const resolved = resolveFeatures(
            normalized,
            features
        ).features;

        for (const [featureId, enabled] of Object.entries(
            resolved
        )) {

            if (!enabled || normalized[featureId]?.required) {
                continue;
            }

            if (!normalized[featureId]?.configurable) {
                continue;
            }

            const state = inspectFeatureState(
                moduleData,
                projectPaths,
                featureId,
                { features: resolved }
            );

            if (!state.complete) {
                featureInconsistencies.push(
                    ...state.inconsistencies
                );
            }
        }
    }

    if (apply && features) {
        featureConfig = applyFeatureConfiguration(
            moduleName,
            projectPaths,
            features,
            definitions,
            resolvedManifest
        );
    } else if (!apply && features && definitions) {

        const {
            resolveModuleConfigFile,
            readConfigBooleanFlag,
            resolveConfigFlagEnabled
        } = require('./feature-state');

        const configFile = resolveModuleConfigFile(
            moduleName,
            projectPaths,
            resolvedManifest
        );

        if (configFile && fs.existsSync(configFile)) {

            const source = fs.readFileSync(
                configFile,
                'utf8'
            );

            const normalized = normalizeFeatureDefinitions(
                definitions
            );

            for (const [featureId, definition] of
                Object.entries(normalized)
            ) {

                const key =
                    definition.integration?.configKey;

                if (!key) {
                    continue;
                }

                const expected = resolveConfigFlagEnabled(
                    featureId,
                    features
                );

                const actual = readConfigBooleanFlag(
                    source,
                    key
                );

                if (actual !== expected) {
                    featureConfig = {
                        changed: true,
                        planned: true,
                        file: configFile,
                        key,
                        expected,
                        actual
                    };
                    break;
                }
            }
        }
    }

    const inspection = inspectIntegrationState(
        moduleName,
        projectPaths,
        { features }
    );

    const hasFeatureDrift =
        featureConfig.changed ||
        featureInconsistencies.length > 0;

    if (inspection.alreadyIntegrated && !hasFeatureDrift) {
        return {
            ...inspection,
            applied: false,
            status: 'already-integrated',
            complete: true,
            featureConfig,
            featureInconsistencies
        };
    }

    const integration = applyApplicationIntegration(
        moduleName,
        projectPaths,
        {
            apply,
            features
        }
    );

    if (apply && features && !featureConfig.changed) {
        featureConfig = applyFeatureConfiguration(
            moduleName,
            projectPaths,
            features,
            definitions,
            resolvedManifest
        );
    }

    // After apply, re-check optional feature completeness when
    // module metadata is available.
    let remaining = featureInconsistencies;

    if (apply && moduleData && features) {

        const {
            inspectFeatureState
        } = require('./feature-state');

        const {
            normalizeFeatureDefinitions,
            resolveFeatures
        } = require('./feature-resolver');

        const normalized = normalizeFeatureDefinitions(
            moduleData.manifest.features
        );

        const resolved = resolveFeatures(
            normalized,
            features
        ).features;

        remaining = [];

        for (const [featureId, enabled] of Object.entries(
            resolved
        )) {

            if (!enabled || normalized[featureId]?.required) {
                continue;
            }

            if (!normalized[featureId]?.configurable) {
                continue;
            }

            const state = inspectFeatureState(
                moduleData,
                projectPaths,
                featureId,
                { features: resolved }
            );

            if (!state.complete) {
                remaining.push(...state.inconsistencies);
            }
        }
    }

    return {
        ...integration,
        featureConfig,
        featureInconsistencies: remaining,
        complete:
            Boolean(integration.complete) &&
            remaining.length === 0,
        status:
            remaining.length
                ? 'incomplete'
                : integration.status,
        applied: Boolean(
            apply &&
            (
                integration.applied ||
                featureConfig.changed
            )
        )
    };
}

module.exports = {
    installRequiredDependencies,
    applyFeatureConfiguration,
    planSingleModuleSetup,
    applySingleModuleSetup,
    repairModuleIntegration,
    normalizeFeatureDefinitions,
    setConfigBooleanFlag
};
