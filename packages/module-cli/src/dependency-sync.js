const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const semver = require('semver');

const {
    detectProject,
    checkModuleCompatibility,
    detectDependency,
    checkDependency
} = require('./compatibility');

const {
    resolveDependencies
} = require('./dependency-resolver');

const {
    normalizeFeatureDefinitions,
    resolveFeatures
} = require('./feature-resolver');

const {
    backupManifests,
    restoreManifests,
    detectPackageEnvironment,
    runNpmView
} = require('./dependency-resolution');

const {
    listInstalledTrackingModules
} = require('./tracking-paths');

function projectPaths(project) {

    return {
        frontendDir: path.resolve(
            project.frontendDir ||
            project.frontend.directory
        ),
        backendDir: path.resolve(
            project.backendDir ||
            project.backend.directory
        ),
        root: path.resolve(
            project.root ||
            project.frontendDir ||
            project.frontend.directory
        )
    };
}

function readInstalledRecords(project) {

    const paths = projectPaths(project);
    const tracked = listInstalledTrackingModules({
        projectRoot: paths.root,
        frontendDir: paths.frontendDir
    });

    const records = [];

    for (const item of tracked) {

        if (item.ambiguous) {
            continue;
        }

        const file = path.join(
            item.directory,
            'installation.json'
        );

        if (!fs.existsSync(file)) {
            continue;
        }

        records.push({
            module: item.module,
            record: JSON.parse(
                fs.readFileSync(file, 'utf8')
            ),
            recordFile: file
        });
    }

    return records;
}

function declaredDependenciesFromManifest(
    manifest,
    features = null
) {

    const frontend = {
        ...(manifest.frontend?.dependencies || {})
    };

    const backend = {
        ...(manifest.backend?.distribution === 'source'
            ? (manifest.backend.dependencies || {})
            : {})
    };

    const definitions = normalizeFeatureDefinitions(
        manifest.features
    );

    const resolved = features
        ? resolveFeatures(definitions, features).features
        : resolveFeatures(definitions, {}).features;

    for (const [featureId, enabled] of Object.entries(
        resolved
    )) {

        if (!enabled) {
            continue;
        }

        const definition = definitions[featureId];
        const npmDeps = definition?.npmDependencies || {};

        for (const [name, range] of Object.entries(npmDeps)) {

            if (
                definition.npmDependenciesTarget ===
                'backend'
            ) {
                backend[name] = range;
            } else {
                frontend[name] = range;
            }
        }
    }

    return { frontend, backend };
}

function classifyDependencyChange(
    name,
    previousRange,
    nextRange,
    directory
) {

    const dependency = detectDependency(directory, name);
    const check = checkDependency(
        dependency,
        nextRange
    );

    const previous = previousRange || null;
    const changed = previous !== nextRange;

    let kind = 'reuse';

    if (!previous) {
        kind = 'new';
    } else if (changed) {
        kind = 'upgrade';
    }

    if (
        dependency.installedVersion &&
        semver.valid(dependency.installedVersion) &&
        semver.validRange(nextRange) &&
        semver.satisfies(
            dependency.installedVersion,
            nextRange
        )
    ) {
        if (
            check.status === 'compatible' ||
            check.status === 'compatible-warning'
        ) {
            kind = changed ? 'upgrade-satisfied' : 'reuse';
        }
    }

    return {
        name,
        previousRange: previous,
        requiredRange: nextRange,
        declaredVersion: dependency.declaredVersion,
        installedVersion: dependency.installedVersion,
        status: check.status,
        message: check.message || null,
        kind,
        suggestedVersion:
            check.suggestedVersion || null
    };
}

function checkVersionAvailability(
    directory,
    name,
    range
) {

    const view = runNpmView(directory, [name, 'versions']);

    if (!view.ok) {
        return {
            name,
            range,
            available: false,
            unknown: true,
            matching: [],
            error:
                view.error?.message ||
                'Registry lookup failed'
        };
    }

    let versions = [];

    if (Array.isArray(view.data)) {
        versions = view.data;
    } else if (typeof view.data === 'string') {
        versions = [view.data];
    }

    const matching = versions.filter(version =>
        semver.valid(version) &&
        semver.satisfies(version, range)
    );

    return {
        name,
        range,
        available: matching.length > 0,
        unknown: false,
        matching,
        error: null
    };
}

function planModuleDependencySync(
    moduleData,
    project,
    {
        features = null,
        previousRecord = null,
        checkAvailability = true
    } = {}
) {

    const paths = projectPaths(project);
    const detected = detectProject({
        frontendDir: paths.frontendDir,
        backendDir: paths.backendDir
    });

    const resolvedFeatures = resolveFeatures(
        moduleData.manifest.features,
        features || previousRecord?.features || {}
    ).features;

    const declared = declaredDependenciesFromManifest(
        moduleData.manifest,
        resolvedFeatures
    );

    const previousDeclared = {
        frontend:
            previousRecord?.frontend?.dependencies || {},
        backend:
            previousRecord?.backend?.dependencies || {}
    };

    const compatibility = checkModuleCompatibility(
        moduleData.manifest,
        detected
    );

    const resolved = resolveDependencies(
        moduleData.manifest,
        detected,
        compatibility,
        { features: resolvedFeatures }
    );

    const changes = [];

    for (const [name, range] of Object.entries(
        declared.frontend
    )) {
        changes.push({
            target: 'frontend',
            ...classifyDependencyChange(
                name,
                previousDeclared.frontend[name],
                range,
                paths.frontendDir
            )
        });
    }

    for (const [name, range] of Object.entries(
        declared.backend
    )) {
        changes.push({
            target: 'backend',
            ...classifyDependencyChange(
                name,
                previousDeclared.backend[name],
                range,
                paths.backendDir
            )
        });
    }

    const trackingDrift = [];

    for (const change of changes) {

        const tracked =
            previousRecord?.[change.target]
                ?.dependencies?.[change.name] ||
            previousRecord?.[change.target]
                ?.resolvedDependencies?.[change.name] ||
            null;

        if (
            change.installedVersion &&
            tracked &&
            tracked !== change.installedVersion &&
            tracked !== change.requiredRange
        ) {
            trackingDrift.push({
                name: change.name,
                target: change.target,
                tracked,
                installed: change.installedVersion,
                required: change.requiredRange
            });
        } else if (
            change.installedVersion &&
            previousRecord?.[change.target]
                ?.dependencies?.[change.name] &&
            previousRecord[change.target].dependencies[
                change.name
            ] !== change.requiredRange &&
            semver.satisfies(
                change.installedVersion,
                change.requiredRange
            )
        ) {
            trackingDrift.push({
                name: change.name,
                target: change.target,
                tracked:
                    previousRecord[change.target]
                        .dependencies[change.name],
                installed: change.installedVersion,
                required: change.requiredRange
            });
        }
    }

    // Install only packages whose installed version does not already
    // satisfy the required range (reuse compatible installs).
    const frontendPackages = [];
    const backendPackages = [];
    const reused = [...resolved.reused];

    for (const change of changes) {

        const satisfied =
            change.installedVersion &&
            semver.valid(change.installedVersion) &&
            semver.validRange(change.requiredRange) &&
            semver.satisfies(
                change.installedVersion,
                change.requiredRange
            );

        if (satisfied) {
            if (!reused.includes(change.name)) {
                reused.push(change.name);
            }
            continue;
        }

        const spec =
            `${change.name}@` +
            (change.suggestedVersion ||
                change.requiredRange);

        if (change.target === 'backend') {
            backendPackages.push(spec);
        } else {
            frontendPackages.push(spec);
        }
    }

    const moduleOwned = new Set([
        ...Object.keys(declared.frontend),
        ...Object.keys(declared.backend)
    ]);

    const warnings = [...resolved.warnings];
    const hardBlockers = [];

    // Framework / ambient dependency checks from the shared resolver
    // should not block module-owned dependency sync when:
    // - the host already declares a compatible range (node_modules may
    //   simply be incomplete in fixtures or partial installs), or
    // - the package is not owned by this module's declared deps.
    for (const blocker of resolved.blockers) {

        const owned = moduleOwned.has(blocker.name);

        if (
            blocker.status === 'not-installed' &&
            blocker.declaredVersion &&
            semver.validRange(blocker.declaredVersion) &&
            semver.validRange(blocker.requiredRange) &&
            semver.intersects(
                blocker.declaredVersion,
                blocker.requiredRange
            )
        ) {
            warnings.push(
                `${blocker.name} is declared compatibly ` +
                `(${blocker.declaredVersion}) but is not ` +
                `present in node_modules`
            );

            if (!reused.includes(blocker.name)) {
                reused.push(blocker.name);
            }

            continue;
        }

        if (
            !owned &&
            (blocker.status === 'missing' ||
                blocker.status === 'transitive' ||
                blocker.status === 'not-installed')
        ) {
            warnings.push(
                blocker.message ||
                `${blocker.name} requires host attention ` +
                `(${blocker.status})`
            );
            continue;
        }

        if (
            owned &&
            (blocker.status === 'missing' ||
                blocker.status === 'transitive')
        ) {
            const spec =
                `${blocker.name}@` +
                (blocker.suggestedVersion ||
                    blocker.requiredRange);

            if (
                blocker.location === 'backend' ||
                declared.backend[blocker.name]
            ) {
                backendPackages.push(spec);
            } else {
                frontendPackages.push(spec);
            }

            continue;
        }

        hardBlockers.push(blocker);
    }

    const uniqueFrontend = [...new Set(frontendPackages)];
    const uniqueBackend = [...new Set(backendPackages)];

    const planId = crypto
        .createHash('sha256')
        .update(
            JSON.stringify({
                module: moduleData.manifest.name,
                version: moduleData.manifest.version,
                frontend: uniqueFrontend,
                backend: uniqueBackend,
                declared
            })
        )
        .digest('hex')
        .slice(0, 12);

    const availability = [];
    const unavailable = [];

    if (checkAvailability) {

        for (const item of [
            ...uniqueFrontend.map(spec => ({
                spec,
                directory: paths.frontendDir
            })),
            ...uniqueBackend.map(spec => ({
                spec,
                directory: paths.backendDir
            }))
        ]) {

            const at = item.spec.lastIndexOf('@');

            if (at <= 0) {
                continue;
            }

            const name = item.spec.slice(0, at);
            const range = item.spec.slice(at + 1);
            const result = checkVersionAvailability(
                item.directory,
                name,
                range
            );

            availability.push(result);

            if (result.unknown) {
                unavailable.push({
                    ...result,
                    reason: 'registry-lookup-failed'
                });
            } else if (!result.available) {
                unavailable.push({
                    ...result,
                    reason: 'version-not-found'
                });
            }
        }
    }

    return {
        module: moduleData.manifest.name,
        moduleVersion: moduleData.manifest.version,
        planId: `deps-${planId}`,
        features: resolvedFeatures,
        declared,
        previousDeclared,
        changes,
        trackingDrift,
        frontendPackages: uniqueFrontend,
        backendPackages: uniqueBackend,
        reused: [...new Set(reused)],
        warnings: [...new Set(warnings)],
        blockers: hardBlockers,
        availability,
        unavailable,
        compatible:
            hardBlockers.length === 0 &&
            unavailable.filter(
                item => item.reason === 'version-not-found'
            ).length === 0,
        needsInstall:
            uniqueFrontend.length + uniqueBackend.length > 0,
        needsMetadataRefresh:
            trackingDrift.length > 0 ||
            JSON.stringify(previousDeclared) !==
                JSON.stringify(declared)
    };
}

function buildResolvedDependencyMap(declared, directory) {

    const resolved = {};

    for (const name of Object.keys(declared || {})) {

        const dependency = detectDependency(
            directory,
            name
        );

        if (dependency.installedVersion) {
            resolved[name] = dependency.installedVersion;
        }
    }

    return resolved;
}

function refreshDependencyMetadata(
    record,
    declared,
    project
) {

    const paths = projectPaths(project);

    const frontend = {
        ...(record.frontend || {}),
        dependencies: declared.frontend,
        resolvedDependencies: buildResolvedDependencyMap(
            declared.frontend,
            paths.frontendDir
        )
    };

    const backend = {
        ...(record.backend || {}),
        dependencies: declared.backend,
        resolvedDependencies: buildResolvedDependencyMap(
            declared.backend,
            paths.backendDir
        )
    };

    return {
        ...record,
        frontend,
        backend
    };
}

function backupProjectPackageState(project) {

    const paths = projectPaths(project);
    const directories = new Set([
        paths.frontendDir,
        paths.backendDir
    ]);

    const envFront = detectPackageEnvironment(
        paths.frontendDir
    );

    if (envFront.lockDirectory) {
        directories.add(envFront.lockDirectory);
    }

    if (paths.frontendDir !== paths.backendDir) {

        const envBack = detectPackageEnvironment(
            paths.backendDir
        );

        if (envBack.lockDirectory) {
            directories.add(envBack.lockDirectory);
        }
    }

    const backups = [];

    for (const directory of directories) {
        backups.push({
            directory,
            files: backupManifests(directory)
        });
    }

    return backups;
}

function restoreProjectPackageState(backups) {

    const results = [];

    for (const entry of backups || []) {
        results.push({
            directory: entry.directory,
            ...restoreManifests(entry.files)
        });
    }

    const incomplete = results.flatMap(
        item => item.incomplete || []
    );

    return {
        results,
        complete: incomplete.length === 0,
        note: incomplete.length === 0
            ? 'Restored package manifests and lockfiles. Re-run npm install if node_modules is inconsistent.'
            : 'Partial manifest restore; manual recovery required.',
        recovery:
            'From each affected package directory, restore package.json / package-lock.json from the update backup if needed, then run npm install (or npm ci when the lockfile is authoritative).'
    };
}

async function applyModuleDependencySync(
    moduleData,
    project,
    dependencyPlan,
    {
        apply = false,
        approveDeps = false,
        approvePlanId = null,
        interactiveApprover = null,
        verbose = false,
        context = null
    } = {}
) {

    if (!apply) {
        return {
            applied: false,
            dependencyPlan,
            status: 'planned'
        };
    }

    if (!dependencyPlan.compatible) {
        return {
            applied: false,
            dependencyPlan,
            status: 'blocked',
            blockers: [
                ...dependencyPlan.blockers,
                ...dependencyPlan.unavailable
                    .filter(
                        item =>
                            item.reason ===
                            'version-not-found'
                    )
                    .map(item => ({
                        name: item.name,
                        message:
                            `Required version unavailable: ${item.name}@${item.range}`
                    }))
            ]
        };
    }

    const packageBackups = backupProjectPackageState(
        project
    );

    const {
        installRequiredDependencies
    } = require('./setup-runner');

    const detected = detectProject({
        frontendDir: projectPaths(project).frontendDir,
        backendDir: projectPaths(project).backendDir
    });

    let installResult = {
        installed: false,
        resolutions: []
    };

    try {

        if (dependencyPlan.needsInstall) {

            installResult =
                await installRequiredDependencies(
                    detected,
                    dependencyPlan.frontendPackages,
                    dependencyPlan.backendPackages,
                    {
                        dryRun: false,
                        approveDeps:
                            approveDeps ||
                            Boolean(approvePlanId) ||
                            Boolean(interactiveApprover),
                        approvePlanId,
                        interactiveApprover,
                        verbose
                    }
                );
        }

        // Re-validate after install / reuse.
        const reassessment = planModuleDependencySync(
            moduleData,
            project,
            {
                features: dependencyPlan.features,
                previousRecord: context?.record || null,
                checkAvailability: false
            }
        );

        if (reassessment.needsInstall) {
            throw new Error(
                'Dependency installation did not satisfy required package versions'
            );
        }

        let record = context?.record || null;
        let recordFile = context?.recordFile || null;

        if (!recordFile && context?.integrationDir) {
            recordFile = path.join(
                context.integrationDir,
                'installation.json'
            );
        }

        if (!record && recordFile && fs.existsSync(recordFile)) {
            record = JSON.parse(
                fs.readFileSync(recordFile, 'utf8')
            );
        }

        if (record && recordFile) {

            const refreshed = refreshDependencyMetadata(
                record,
                dependencyPlan.declared,
                project
            );

            fs.writeFileSync(
                recordFile,
                JSON.stringify(refreshed, null, 2) + '\n',
                'utf8'
            );

            record = refreshed;
        }

        return {
            applied: true,
            status: 'synchronized',
            dependencyPlan: reassessment,
            installResult,
            packageBackups,
            record
        };

    } catch (error) {

        const restore = restoreProjectPackageState(
            packageBackups
        );

        error.dependencyRestore = restore;
        error.packageBackups = packageBackups;

        throw error;
    }
}

async function repairModuleDependencies(
    moduleData,
    project,
    {
        apply = false,
        approveDeps = false,
        verbose = false
    } = {}
) {

    const {
        readInstallationRecord
    } = require('./module-update');

    const context = readInstallationRecord(
        project,
        moduleData.manifest.name
    );

    const dependencyPlan = planModuleDependencySync(
        moduleData,
        project,
        {
            features: context.record.features || null,
            previousRecord: context.record,
            checkAvailability: true
        }
    );

    if (!apply) {
        return {
            applied: false,
            status: 'planned',
            context,
            dependencyPlan,
            complete:
                dependencyPlan.compatible &&
                !dependencyPlan.needsInstall &&
                !dependencyPlan.needsMetadataRefresh
        };
    }

    const installedSatisfiesDeclared =
        dependencyPlan.changes.every(change =>
            change.installedVersion &&
            semver.valid(change.installedVersion) &&
            semver.validRange(change.requiredRange) &&
            semver.satisfies(
                change.installedVersion,
                change.requiredRange
            )
        );

    if (
        !dependencyPlan.needsInstall &&
        installedSatisfiesDeclared
    ) {

        const refreshed = refreshDependencyMetadata(
            context.record,
            dependencyPlan.declared,
            project
        );

        fs.writeFileSync(
            context.recordFile,
            JSON.stringify(refreshed, null, 2) + '\n',
            'utf8'
        );

        return {
            applied: true,
            status: dependencyPlan.needsMetadataRefresh
                ? 'metadata-repaired'
                : 'already-synchronized',
            context: {
                ...context,
                record: refreshed
            },
            dependencyPlan,
            complete: true
        };
    }

    const result = await applyModuleDependencySync(
        moduleData,
        project,
        dependencyPlan,
        {
            apply: true,
            approveDeps: approveDeps || true,
            verbose,
            context
        }
    );

    return {
        ...result,
        context: {
            ...context,
            record: result.record || context.record
        },
        complete:
            result.status === 'synchronized' ||
            result.status === 'metadata-repaired'
    };
}

module.exports = {
    projectPaths,
    readInstalledRecords,
    declaredDependenciesFromManifest,
    planModuleDependencySync,
    applyModuleDependencySync,
    repairModuleDependencies,
    refreshDependencyMetadata,
    backupProjectPackageState,
    restoreProjectPackageState,
    checkVersionAvailability,
    buildResolvedDependencyMap
};
