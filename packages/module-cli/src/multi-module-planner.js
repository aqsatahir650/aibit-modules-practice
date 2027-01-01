const semver = require('semver');

const {
    loadModule,
    listModules
} = require('./source-registry');

const {
    resolveFeatures,
    normalizeFeatureDefinitions
} = require('./feature-resolver');

const {
    findInstalledModules,
    collectModuleConflictBlockers,
    checkSelectedModulesCompatibility
} = require('./module-conflicts');

const {
    checkModuleCompatibility,
    detectProject
} = require('./compatibility');

const {
    resolveDependencies
} = require('./dependency-resolver');

const {
    createSourcePlan
} = require('./source-installer');

const {
    applyApplicationIntegration
} = require('./integration-engine');

const {
    planEnvironment
} = require('./environment');

function assertAcyclic(moduleGraph) {

    const visiting = new Set();
    const visited = new Set();
    const order = [];

    function visit(name) {

        if (visited.has(name)) {
            return;
        }

        if (visiting.has(name)) {
            throw new Error(
                `Circular module dependency detected involving: ${name}`
            );
        }

        visiting.add(name);

        for (const dependency of
            moduleGraph.get(name)?.dependsOn || []
        ) {
            visit(dependency);
        }

        visiting.delete(name);
        visited.add(name);
        order.push(name);
    }

    for (const name of moduleGraph.keys()) {
        visit(name);
    }

    return order;
}

function collectModuleDependencies(
    registry,
    moduleNames,
    { allowPreview = false } = {}
) {

    const selected = new Set(moduleNames);
    const graph = new Map();
    const queue = [...moduleNames];

    while (queue.length > 0) {

        const name = queue.shift();

        if (graph.has(name)) {
            continue;
        }

        const moduleData = loadModule(
            registry,
            name,
            { allowPreview }
        );

        const dependsOn = [];

        const featureDefs = normalizeFeatureDefinitions(
            moduleData.manifest.features
        );

        for (const definition of Object.values(
            featureDefs
        )) {

            for (const dependency of
                definition.moduleDependencies || []
            ) {

                if (!dependsOn.includes(dependency)) {
                    dependsOn.push(dependency);
                }

                if (
                    !selected.has(dependency) &&
                    !graph.has(dependency)
                ) {
                    selected.add(dependency);
                    queue.push(dependency);
                }
            }
        }

        const declared =
            moduleData.manifest.dependencies?.modules ||
            [];

        for (const dependency of declared) {

            if (!dependsOn.includes(dependency)) {
                dependsOn.push(dependency);
            }

            if (!selected.has(dependency)) {
                selected.add(dependency);
                queue.push(dependency);
            }
        }

        graph.set(name, {
            moduleData,
            dependsOn,
            requested: moduleNames.includes(name)
        });
    }

    const order = assertAcyclic(graph);

    return {
        graph,
        order,
        selected: [...selected]
    };
}

function mergePackageRequirements(existing, incoming) {

    const merged = { ...existing };

    for (const [name, range] of Object.entries(
        incoming || {}
    )) {

        if (!merged[name]) {
            merged[name] = range;
            continue;
        }

        if (merged[name] === range) {
            continue;
        }

        const intersection = semver.intersects(
            merged[name],
            range,
            { includePrerelease: true }
        )
            ? semver.validRange(
                `${merged[name]} ${range}`
            )
            : null;

        if (!intersection) {
            return {
                ok: false,
                conflict: {
                    name,
                    left: merged[name],
                    right: range
                }
            };
        }

        merged[name] = intersection;
    }

    return {
        ok: true,
        merged
    };
}

function planMultiModuleInstallation(
    registry,
    moduleNames,
    projectPaths,
    {
        allowPreview = false,
        featureSelections = {},
        installedModules = [],
        installAdmin = false,
        adminDirectory = null
    } = {}
) {

    if (!Array.isArray(moduleNames) || !moduleNames.length) {
        throw new Error(
            'At least one module name is required'
        );
    }

    const uniqueNames = [...new Set(moduleNames)];

    const discovery = collectModuleDependencies(
        registry,
        uniqueNames,
        { allowPreview }
    );

    const project = detectProject({
        frontendDir: projectPaths.frontendDir,
        backendDir: projectPaths.backendDir
    });
    project.skipBackend = Boolean(projectPaths.skipBackend);

    if (
        project.skipBackend &&
        uniqueNames.some(name => name !== 'universal-booking')
    ) {
        throw new Error(
            'Frontend-only installation with --backend-url is supported for universal-booking. Other modules still require a local Express backend.'
        );
    }

    const installed = new Set(
        installedModules.map(item => item.module)
    );

    // Installation records / aibit-lock are authoritative for module
    // collision checks, in addition to any list the caller supplies.
    const installedForConflicts = (() => {

        const merged = new Map();

        for (const item of findInstalledModules(projectPaths)) {
            merged.set(item.module, item);
        }

        for (const item of installedModules) {
            if (!merged.has(item.module)) {
                merged.set(item.module, {
                    module: item.module,
                    version: item.version || null,
                    features: item.features || null,
                    source: 'caller'
                });
            }
        }

        return [...merged.values()];
    })();

    const modules = [];
    const blockers = [];
    const warnings = [];

    blockers.push(
        ...checkSelectedModulesCompatibility(
            discovery.order.map(
                name => discovery.graph.get(name).moduleData.manifest
            )
        ).blockers
    );
    const destinationOwners = new Map();
    const routeOwners = new Map();

    let frontendDeps = {};
    let backendDeps = {};

    const frontendPackages = new Set();
    const backendPackages = new Set();
    const reused = new Set();

    for (const name of discovery.order) {

        const node = discovery.graph.get(name);
        const moduleData = node.moduleData;
        const manifest = moduleData.manifest;

        if (installed.has(name) && node.requested) {
            warnings.push(
                `Module ${name} is already installed and will be preserved.`
            );
        }

        const featureDefinitions =
            normalizeFeatureDefinitions(
                manifest.features
            );

        const selectedFeatures =
            featureSelections[name] || {};

        const resolved = resolveFeatures(
            featureDefinitions,
            selectedFeatures,
            {
                manifest,
                throwOnConstraintViolation: false
            }
        );

        const constraintErrors = resolved.constraintErrors || [];

        for (const message of constraintErrors) {
            blockers.push({
                module: name,
                type: 'feature-constraint',
                message
            });
        }

        if (!installed.has(name)) {

            const conflictCheck = collectModuleConflictBlockers(
                manifest,
                resolved.features,
                projectPaths,
                { installed: installedForConflicts, registry }
            );

            blockers.push(
                ...conflictCheck.blockers.map(item => ({
                    ...item,
                    module: name
                }))
            );
        }

        const compatibility =
            checkModuleCompatibility(
                manifest,
                project
            );

        const dependencies = resolveDependencies(
            manifest,
            project,
            compatibility,
            { features: resolved.features }
        );

        if (!dependencies.compatible) {
            blockers.push(
                ...dependencies.blockers.map(item => ({
                    module: name,
                    ...item
                }))
            );
        }

        for (const warning of dependencies.warnings) {
            warnings.push(`${name}: ${warning}`);
        }

        for (const pkg of dependencies.frontendPackages) {
            frontendPackages.add(pkg);
        }

        for (const pkg of dependencies.backendPackages) {
            backendPackages.add(pkg);
        }

        for (const pkg of dependencies.reused) {
            reused.add(pkg);
        }

        const frontendMerge = mergePackageRequirements(
            frontendDeps,
            manifest.frontend?.dependencies || {}
        );

        if (!frontendMerge.ok) {
            blockers.push({
                module: name,
                name: frontendMerge.conflict.name,
                message:
                    `Conflicting frontend dependency ` +
                    `${frontendMerge.conflict.name}: ` +
                    `${frontendMerge.conflict.left} vs ` +
                    `${frontendMerge.conflict.right}`
            });
        } else {
            frontendDeps = frontendMerge.merged;
        }

        const backendMerge = mergePackageRequirements(
            backendDeps,
            manifest.backend?.dependencies || {}
        );

        if (!backendMerge.ok) {
            blockers.push({
                module: name,
                name: backendMerge.conflict.name,
                message:
                    `Conflicting backend dependency ` +
                    `${backendMerge.conflict.name}: ` +
                    `${backendMerge.conflict.left} vs ` +
                    `${backendMerge.conflict.right}`
            });
        } else {
            backendDeps = backendMerge.merged;
        }

        let sourcePlan = null;

        if (!installed.has(name) && !constraintErrors.length) {

            sourcePlan = createSourcePlan(
                moduleData,
                project,
                {
                    features: resolved.features,
                    installAdmin,
                    adminDirectory,
                    frontendCount:
                        projectPaths.detection?.frontends?.length || 1
                }
            );

            if (sourcePlan.conflicts?.length) {
                blockers.push(
                    ...sourcePlan.conflicts.map(
                        conflict => ({
                            module: name,
                            message: String(conflict)
                        })
                    )
                );
            }

            for (const file of sourcePlan.files) {

                const key =
                    `${file.owner}:${file.relativeDestination}`;

                if (destinationOwners.has(key)) {
                    blockers.push({
                        module: name,
                        message:
                            `Destination conflict with ` +
                            `${destinationOwners.get(key)}: ` +
                            `${file.relativeDestination}`
                    });
                } else {
                    destinationOwners.set(key, name);
                }
            }
        }

        const environmentPlan = planEnvironment(
            manifest,
            {
                backend: {
                    directory: projectPaths.backendDir
                }
            },
            { features: resolved.features }
        );

        let integrationPlan = null;

        if (
            INTEGRATION_SUPPORTED.has(name)
        ) {

            integrationPlan =
                applyApplicationIntegration(
                    name,
                    projectPaths,
                    {
                        apply: false,
                        features: resolved.features,
                        installAdmin: Boolean(
                            sourcePlan?.adminIncluded
                        )
                    }
                );

            const routePrefix =
                manifest.integration?.routePrefix ||
                (name === 'auth-advanced' ? '/api/v1/auth' : null);

            if (routePrefix) {

                if (routeOwners.has(routePrefix)) {
                    blockers.push({
                        module: name,
                        message:
                            `Route prefix conflict on ` +
                            `${routePrefix} with ` +
                            `${routeOwners.get(routePrefix)}`
                    });
                } else {
                    routeOwners.set(routePrefix, name);
                }
            }

            if (integrationPlan.blockers?.length) {
                blockers.push(
                    ...integrationPlan.blockers.map(
                        item => ({
                            module: name,
                            message: item
                        })
                    )
                );
            }
        }

        modules.push({
            name,
            version: manifest.version,
            moduleData,
            requested: node.requested,
            alreadyInstalled: installed.has(name),
            dependsOn: node.dependsOn,
            features: resolved.features,
            automaticallyEnabled:
                resolved.automaticallyEnabled,
            featureDefinitions,
            compatibility,
            dependencies,
            sourcePlan,
            environmentPlan,
            integrationPlan,
            migrationsPending: Boolean(
                manifest.migrations?.source
            )
        });
    }

    return {
        registryVersion: registry.version,
        available: listModules(registry),
        selected: uniqueNames,
        order: discovery.order,
        modules,
        frontendPackages: [...frontendPackages],
        backendPackages: [...backendPackages],
        reused: [...reused],
        warnings: [...new Set(warnings)],
        blockers,
        compatible: blockers.length === 0
    };
}

const INTEGRATION_SUPPORTED = new Set([
    'auth-advanced'
]);

module.exports = {
    collectModuleDependencies,
    planMultiModuleInstallation,
    mergePackageRequirements,
    assertAcyclic
};
