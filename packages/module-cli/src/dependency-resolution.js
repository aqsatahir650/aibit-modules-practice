const fs = require('node:fs');
const path = require('node:path');
const semver = require('semver');

const {
    installPackages,
    runNpmCaptured,
    NpmInstallError
} = require('./installer');

const {
    detectDependency
} = require('./compatibility');

const {
    MAX_RESOLUTION_ATTEMPTS,
    parseNpmConflict,
    classifyResolutionAction,
    createPlanId,
    formatResolutionSummary,
    isProtectedPackage
} = require('./dependency-conflict');

const metadataCache = new Map();

function readPackageJson(directory) {

    const file = path.join(directory, 'package.json');

    return {
        file,
        data: JSON.parse(
            fs.readFileSync(file, 'utf8')
        )
    };
}

function detectPackageEnvironment(directory) {

    const resolved = path.resolve(directory);
    const manifestFile = path.join(
        resolved,
        'package.json'
    );

    if (!fs.existsSync(manifestFile)) {
        throw new Error(
            `No package.json found in ${resolved}`
        );
    }

    const lockCandidates = [
        'package-lock.json',
        'npm-shrinkwrap.json',
        'yarn.lock',
        'pnpm-lock.yaml'
    ];

    let lockfile = null;
    let lockfileOwner = 'local';
    let lockDirectory = resolved;

    for (const name of lockCandidates) {

        const local = path.join(resolved, name);

        if (fs.existsSync(local)) {
            lockfile = local;
            lockfileOwner = 'local';
            lockDirectory = resolved;
            break;
        }
    }

    if (!lockfile) {

        let current = path.dirname(resolved);

        while (true) {

            for (const name of lockCandidates) {

                const candidate = path.join(
                    current,
                    name
                );

                if (fs.existsSync(candidate)) {

                    const parentPkg = path.join(
                        current,
                        'package.json'
                    );

                    if (fs.existsSync(parentPkg)) {

                        const parent = JSON.parse(
                            fs.readFileSync(
                                parentPkg,
                                'utf8'
                            )
                        );

                        if (
                            parent.workspaces ||
                            parent.packages
                        ) {
                            lockfile = candidate;
                            lockfileOwner = 'workspace';
                            lockDirectory = current;
                        }
                    }

                    break;
                }
            }

            if (lockfile) {
                break;
            }

            const parent = path.dirname(current);

            if (parent === current) {
                break;
            }

            current = parent;
        }
    }

    const pkg = JSON.parse(
        fs.readFileSync(manifestFile, 'utf8')
    );

    return {
        directory: resolved,
        name: pkg.name || path.basename(resolved),
        manifestFile,
        lockfile,
        lockfileOwner,
        lockDirectory,
        hasWorkspaces: Boolean(
            pkg.workspaces || pkg.packages
        )
    };
}

function writePackageJson(file, data) {

    fs.writeFileSync(
        file,
        `${JSON.stringify(data, null, 2)}\n`
    );
}

function dependencySection(pkg, name) {

    if (pkg.dependencies?.[name] != null) {
        return 'dependencies';
    }

    if (pkg.devDependencies?.[name] != null) {
        return 'devDependencies';
    }

    if (pkg.optionalDependencies?.[name] != null) {
        return 'optionalDependencies';
    }

    return null;
}

function backupManifests(directory) {

    const backups = [];

    for (const filename of [
        'package.json',
        'package-lock.json',
        'npm-shrinkwrap.json',
        'yarn.lock',
        'pnpm-lock.yaml'
    ]) {

        const file = path.join(directory, filename);

        backups.push({
            file,
            existed: fs.existsSync(file),
            content: fs.existsSync(file)
                ? fs.readFileSync(file)
                : null
        });
    }

    return backups;
}

function restoreManifests(backups) {

    const restored = [];
    const incomplete = [];

    for (const backup of backups) {

        try {

            if (backup.existed) {
                fs.writeFileSync(
                    backup.file,
                    backup.content
                );
            } else if (fs.existsSync(backup.file)) {
                fs.rmSync(backup.file, {
                    force: true
                });
            }

            restored.push(backup.file);

        } catch (error) {

            incomplete.push({
                file: backup.file,
                message: error.message
            });
        }
    }

    return {
        restored,
        incomplete,
        nodeModulesUnchanged: true,
        note:
            incomplete.length === 0
                ? 'Restored package manifests and lockfiles. node_modules may still reflect a partial install.'
                : 'Partial restore: some manifest/lockfile files could not be restored.'
    };
}

function runNpmView(directory, args) {

    const cacheKey = `${directory}::${args.join(' ')}`;

    if (metadataCache.has(cacheKey)) {
        return metadataCache.get(cacheKey);
    }

    const result = runNpmCaptured(
        directory,
        ['view', ...args, '--json'],
        { stdio: 'pipe' }
    );

    let parsed = null;

    const text = (result.stdout || result.stderr || '').trim();

    if (text) {
        try {
            parsed = JSON.parse(text);
        } catch {
            parsed = text;
        }
    }

    const value = {
        ok: result.ok,
        data: parsed,
        raw: text,
        error: result.error
    };

    metadataCache.set(cacheKey, value);
    return value;
}

function listPackageVersions(directory, packageName) {

    const result = runNpmView(directory, [packageName, 'versions']);

    if (!result.ok || result.data == null) {
        return [];
    }

    if (Array.isArray(result.data)) {
        return result.data;
    }

    if (typeof result.data === 'string') {
        return [result.data];
    }

    return [];
}

function readPackageVersionMetadata(
    directory,
    packageName,
    version
) {

    if (!version) {
        return {
            version: null,
            deprecated: false,
            deprecationMessage: null
        };
    }

    const result = runNpmView(
        directory,
        [`${packageName}@${version}`, 'deprecated']
    );

    const deprecated =
        Boolean(result.ok) &&
        result.data != null &&
        result.data !== false &&
        result.data !== '';

    return {
        version,
        deprecated,
        deprecationMessage: deprecated
            ? String(result.data)
            : null
    };
}

function chooseCandidateVersion({
    directory,
    packageName,
    peerRange,
    preferredVersion,
    currentVersion
}) {

    const versions = listPackageVersions(
        directory,
        packageName
    ).filter(version => semver.valid(version));

    // Prefer stable releases. Only consider prereleases when the declared
    // range itself names a prerelease (e.g. ^1.0.0-beta.1).
    const allowPrerelease = Boolean(
        peerRange &&
        semver.validRange(peerRange) &&
        /-[0-9A-Za-z]/.test(String(peerRange))
    );

    function consider(version) {

        if (!version || !semver.valid(version)) {
            return null;
        }

        if (
            !allowPrerelease &&
            semver.prerelease(version)
        ) {
            return null;
        }

        if (
            peerRange &&
            semver.validRange(peerRange) &&
            !semver.satisfies(
                version,
                peerRange,
                { includePrerelease: allowPrerelease }
            )
        ) {
            return null;
        }

        return version;
    }

    function satisfiesPeer(version) {

        if (
            !allowPrerelease &&
            semver.prerelease(version)
        ) {
            return false;
        }

        if (!peerRange || !semver.validRange(peerRange)) {
            return true;
        }

        return semver.satisfies(
            version,
            peerRange,
            { includePrerelease: allowPrerelease }
        );
    }

    const candidates = [];

    const preferred = consider(preferredVersion);

    if (preferred) {
        candidates.push(preferred);
    }

    if (peerRange && semver.validRange(peerRange)) {

        const satisfying = versions
            .filter(version =>
                satisfiesPeer(version)
            )
            .sort(semver.rcompare);

        candidates.push(...satisfying);
    }

    if (
        currentVersion &&
        semver.valid(currentVersion)
    ) {
        const sameMajor = versions
            .filter(version =>
                semver.major(version) ===
                semver.major(currentVersion) &&
                satisfiesPeer(version)
            )
            .sort(semver.rcompare);

        candidates.push(...sameMajor);
    }

    candidates.push(
        ...versions
            .filter(satisfiesPeer)
            .sort(semver.rcompare)
    );

    const unique = [...new Set(candidates.filter(Boolean))];

    if (!unique.length) {
        return {
            version: preferredVersion || null,
            deprecated: false,
            deprecationMessage: null,
            skippedDeprecated: []
        };
    }

    const skippedDeprecated = [];
    const inspectLimit = Math.min(unique.length, 8);

    for (let i = 0; i < inspectLimit; i += 1) {

        const version = unique[i];

        if (!satisfiesPeer(version)) {
            continue;
        }

        const meta = readPackageVersionMetadata(
            directory,
            packageName,
            version
        );

        if (meta.deprecated) {
            skippedDeprecated.push({
                version,
                message: meta.deprecationMessage
            });
            continue;
        }

        return {
            ...meta,
            skippedDeprecated
        };
    }

    const fallbackVersion = unique.find(satisfiesPeer) || null;

    if (!fallbackVersion) {
        return {
            version: null,
            deprecated: false,
            deprecationMessage: null,
            skippedDeprecated
        };
    }

    const fallback = readPackageVersionMetadata(
        directory,
        packageName,
        fallbackVersion
    );

    return {
        ...fallback,
        skippedDeprecated
    };
}

function buildChangeFromConflict(directory, conflict) {

    if (!conflict?.packageName) {
        return null;
    }

    const { data: pkg } = readPackageJson(directory);
    const name = conflict.packageName;
    const section = dependencySection(pkg, name) ||
        'devDependencies';

    const declaredRange =
        pkg[section]?.[name] ||
        conflict.rootRequirement?.range ||
        null;

    const detected = detectDependency(directory, name);
    const fromVersion =
        conflict.installedVersion ||
        detected.installedVersion ||
        null;

    const candidate = chooseCandidateVersion({
        directory,
        packageName: name,
        peerRange: conflict.peerRange,
        preferredVersion: conflict.candidateVersion,
        currentVersion: fromVersion
    });

    const toVersion = candidate?.version || null;

    if (!toVersion) {
        return null;
    }

    const classification = classifyResolutionAction({
        name,
        currentVersion: fromVersion,
        proposedVersion: toVersion,
        declaredRange,
        dependencyType: section
    });

    const affected = [];

    if (conflict.requiredBy) {
        affected.push(
            `${conflict.requiredBy.name}@${conflict.requiredBy.version}`
        );
    }

    const risks = [];

    if (classification.isDowngrade) {
        risks.push(
            'Downgrading may remove APIs relied on by the current project tooling.'
        );
    }

    if (classification.change === 'major') {
        risks.push(
            'Major version change can break unrelated project functionality.'
        );
    }

    if (isProtectedPackage(name)) {
        risks.push(
            `${name} is a protected framework package; review carefully.`
        );
    }

    if (candidate.deprecated) {
        risks.push(
            'Selected version is deprecated; no maintained alternative satisfied the requirements.'
        );
    } else if (candidate.skippedDeprecated?.length) {
        risks.push(
            `Skipped deprecated candidates: ${
                candidate.skippedDeprecated
                    .map(item => item.version)
                    .join(', ')
            }`
        );
    }

    const reasonParts = [];

    if (conflict.requiredBy && conflict.peerRange) {
        reasonParts.push(
            `${conflict.requiredBy.name}@${conflict.requiredBy.version} requires ${name} ${conflict.peerRange}`
        );
    } else if (conflict.peerRange) {
        reasonParts.push(
            `Peer dependency requires ${name} ${conflict.peerRange}`
        );
    } else {
        reasonParts.push(
            'npm could not resolve a compatible dependency tree'
        );
    }

    return {
        name,
        fromVersion,
        toVersion,
        declaredRange,
        proposedRange: toVersion,
        section,
        dependencyType: section,
        reason: reasonParts.join('. '),
        affectedPackages: affected,
        risks,
        deprecated: Boolean(candidate.deprecated),
        deprecationMessage:
            candidate.deprecationMessage || null,
        ...classification
    };
}

function createResolutionPlan(directory, conflict, {
    packages = [],
    target = null
} = {}) {

    const environment = detectPackageEnvironment(
        directory
    );

    const change = buildChangeFromConflict(
        directory,
        conflict
    );

    const changes = change ? [change] : [];
    const needsApproval = changes.some(
        item => item.needsApproval
    );

    const resolvable = changes.length > 0;

    const plan = {
        id: createPlanId(changes),
        directory: environment.directory,
        environment,
        target,
        packages,
        conflict,
        changes,
        needsApproval,
        resolvable,
        automaticChanges: changes.filter(
            item => !item.needsApproval
        ),
        approvalChanges: changes.filter(
            item => item.needsApproval
        )
    };

    plan.summary = formatResolutionSummary(plan);

    return plan;
}

function applyPackageJsonChanges(directory, changes) {

    const { file, data } = readPackageJson(directory);
    const applied = [];

    for (const change of changes) {

        const section =
            change.section ||
            dependencySection(data, change.name) ||
            'dependencies';

        if (!data[section]) {
            data[section] = {};
        }

        const previous = data[section][change.name] || null;
        data[section][change.name] = change.proposedRange;

        applied.push({
            name: change.name,
            section,
            previous,
            next: change.proposedRange
        });
    }

    writePackageJson(file, data);

    return {
        file,
        applied
    };
}

function analyzeInstallFailure(directory, error, {
    packages = [],
    target = null
} = {}) {

    const output = [
        error?.stdout,
        error?.stderr,
        error?.message,
        error?.output
    ].filter(Boolean).join('\n');

    const conflict = parseNpmConflict(output);

    if (!conflict) {
        return {
            conflict: null,
            plan: null,
            message: error?.message || 'Dependency installation failed'
        };
    }

    const plan = createResolutionPlan(
        directory,
        conflict,
        { packages, target }
    );

    return {
        conflict,
        plan,
        message: plan.summary
    };
}

function validateInstallPlan(
    directory,
    packages,
    { dryRun = true } = {}
) {

    try {

        installPackages(
            directory,
            packages,
            {
                dryRun,
                capture: true,
                silent: true
            }
        );

        return {
            ok: true,
            error: null
        };

    } catch (error) {

        return {
            ok: false,
            error
        };
    }
}

async function resolveApproval(plan, {
    approveDeps = false,
    approvePlanId = null,
    interactiveApprover = null,
    verbose = false
} = {}) {

    if (!plan.needsApproval) {
        return {
            approved: true,
            mode: 'automatic'
        };
    }

    if (
        approveDeps === true ||
        (
            typeof approveDeps === 'string' &&
            approveDeps.length > 0 &&
            (
                approveDeps === plan.id ||
                approveDeps === 'true'
            )
        ) ||
        (
            approvePlanId &&
            approvePlanId === plan.id
        )
    ) {
        return {
            approved: true,
            mode: 'explicit-flag'
        };
    }

    if (typeof interactiveApprover === 'function') {

        const approved = await interactiveApprover(plan);

        return {
            approved: Boolean(approved),
            mode: 'interactive'
        };
    }

    if (verbose && plan.conflict?.raw) {
        console.error('\nVerbose npm conflict output:');
        console.error(plan.conflict.raw);
    }

    return {
        approved: false,
        mode: 'required'
    };
}

async function installWithConflictResolution(
    directory,
    packages,
    {
        dryRun = false,
        approveDeps = false,
        approvePlanId = null,
        interactiveApprover = null,
        verbose = false,
        maxAttempts = MAX_RESOLUTION_ATTEMPTS,
        target = null,
        reportedPlanIds = null
    } = {}
) {

    if (!packages.length) {
        return {
            installed: false,
            resolved: false,
            plan: null,
            attempts: 0
        };
    }

    let attempt = 0;
    let lastPlan = null;
    let appliedChanges = [];

    const backups = dryRun
        ? []
        : backupManifests(directory);

    try {

        while (attempt < maxAttempts) {

            attempt += 1;

            const validation = validateInstallPlan(
                directory,
                packages,
                { dryRun: true }
            );

            if (validation.ok) {

                if (dryRun) {
                    return {
                        installed: false,
                        resolved: true,
                        dryRun: true,
                        plan: lastPlan,
                        attempts: attempt,
                        appliedChanges
                    };
                }

                installPackages(
                    directory,
                    packages,
                    {
                        capture: true,
                        silent: false
                    }
                );

                return {
                    installed: true,
                    resolved: Boolean(lastPlan),
                    plan: lastPlan,
                    attempts: attempt,
                    appliedChanges
                };
            }

            const analysis = analyzeInstallFailure(
                directory,
                validation.error,
                { packages, target }
            );

            if (!analysis.plan?.resolvable) {

                const recovery = dryRun
                    ? null
                    : restoreManifests(backups);

                const failure = new Error(
                    analysis.message ||
                    'No safe dependency resolution is available'
                );

                failure.code = 'DEPENDENCY_UNRESOLVABLE';
                failure.analysis = analysis;
                failure.recovery = recovery;
                failure.npmError = validation.error;

                throw failure;
            }

            lastPlan = analysis.plan;

            const alreadyReported =
                reportedPlanIds instanceof Set &&
                reportedPlanIds.has(lastPlan.id);

            if (
                verbose ||
                !alreadyReported
            ) {
                console.log(`\n${lastPlan.summary}`);
            }

            if (reportedPlanIds instanceof Set) {
                reportedPlanIds.add(lastPlan.id);
            }

            if (dryRun) {

                return {
                    installed: false,
                    resolved: true,
                    dryRun: true,
                    plan: lastPlan,
                    attempts: attempt,
                    appliedChanges: [],
                    needsApproval: lastPlan.needsApproval,
                    approval: {
                        approved: false,
                        mode: 'dry-run'
                    }
                };
            }

            const approval = await resolveApproval(
                lastPlan,
                {
                    approveDeps,
                    approvePlanId,
                    interactiveApprover,
                    verbose
                }
            );

            if (!approval.approved) {

                restoreManifests(backups);

                const failure = new Error(
                    [
                        'Dependency resolution requires explicit approval.',
                        `Resolution plan id: ${lastPlan.id}`,
                        'Re-run with --approve-deps to apply this plan,',
                        'or approve interactively in a terminal.'
                    ].join(' ')
                );

                failure.code = 'DEPENDENCY_APPROVAL_REQUIRED';
                failure.plan = lastPlan;
                failure.approval = approval;

                throw failure;
            }

            const applied = applyPackageJsonChanges(
                directory,
                lastPlan.changes
            );

            appliedChanges = appliedChanges.concat(
                applied.applied
            );

            const postChangeValidation =
                validateInstallPlan(
                    directory,
                    packages,
                    { dryRun: true }
                );

            if (!postChangeValidation.ok) {

                const retryAnalysis =
                    analyzeInstallFailure(
                        directory,
                        postChangeValidation.error,
                        { packages, target }
                    );

                if (
                    !retryAnalysis.plan?.resolvable ||
                    retryAnalysis.plan.id === lastPlan.id
                ) {

                    const recovery =
                        restoreManifests(backups);

                    const failure = new Error(
                        'Proposed dependency resolution did not produce a valid dependency tree'
                    );

                    failure.code =
                        'DEPENDENCY_RESOLUTION_INVALID';
                    failure.plan = lastPlan;
                    failure.analysis = retryAnalysis;
                    failure.recovery = recovery;

                    throw failure;
                }

                lastPlan = retryAnalysis.plan;
                continue;
            }
        }

        const recovery = dryRun
            ? null
            : restoreManifests(backups);

        const failure = new Error(
            `Dependency resolution stopped after ${maxAttempts} attempts`
        );

        failure.code = 'DEPENDENCY_RESOLUTION_BOUNDED';
        failure.plan = lastPlan;
        failure.recovery = recovery;

        throw failure;

    } catch (error) {

        if (
            error.code === 'DEPENDENCY_APPROVAL_REQUIRED' ||
            error.code === 'DEPENDENCY_UNRESOLVABLE' ||
            error.code === 'DEPENDENCY_RESOLUTION_INVALID' ||
            error.code === 'DEPENDENCY_RESOLUTION_BOUNDED'
        ) {
            throw error;
        }

        if (!dryRun && backups.length) {

            const recovery = restoreManifests(backups);
            error.recovery = recovery;
        }

        throw error;
    }
}

function clearMetadataCache() {
    metadataCache.clear();
}

module.exports = {
    metadataCache,
    clearMetadataCache,
    detectPackageEnvironment,
    backupManifests,
    restoreManifests,
    analyzeInstallFailure,
    createResolutionPlan,
    applyPackageJsonChanges,
    validateInstallPlan,
    installWithConflictResolution,
    resolveApproval,
    chooseCandidateVersion,
    readPackageVersionMetadata,
    buildChangeFromConflict,
    listPackageVersions,
    runNpmView,
    NpmInstallError
};
