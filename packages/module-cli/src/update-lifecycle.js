const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const {
    resolveSafePath,
    hashFile,
    loadModule
} = require('./source-registry');

const {
    readInstallationRecord,
    planModuleUpdate,
    applyModuleUpdate,
    moduleDestinationForSource,
    resolveInstalledPath
} = require('./module-update');

const PENDING_DIR = 'pending-update';
const PENDING_FILE = 'pending-update.json';

const CONFLICT_MARKER_PATTERN =
    /^(<<<<<<<|=======|>>>>>>>)/m;

function sha256Buffer(buffer) {
    return crypto
        .createHash('sha256')
        .update(buffer)
        .digest('hex');
}

function pendingRoot(context) {
    return path.join(context.integrationDir, PENDING_DIR);
}

function pendingRecordPath(context) {
    return path.join(context.integrationDir, PENDING_FILE);
}

function readPendingUpdate(project, moduleName) {

    const context = readInstallationRecord(
        project,
        moduleName
    );

    const file = pendingRecordPath(context);

    if (!fs.existsSync(file)) {
        return null;
    }

    const pending = JSON.parse(
        fs.readFileSync(file, 'utf8')
    );

    if (pending.module !== moduleName) {
        throw new Error(
            'Pending update module mismatch'
        );
    }

    return {
        context,
        pending,
        pendingFile: file,
        pendingDir: pendingRoot(context)
    };
}

function clearPendingUpdate(context) {

    const dir = pendingRoot(context);
    const file = pendingRecordPath(context);

    if (fs.existsSync(dir)) {
        fs.rmSync(dir, {
            recursive: true,
            force: true
        });
    }

    if (fs.existsSync(file)) {
        fs.rmSync(file, { force: true });
    }
}

function serializeActions(actions, pendingDir) {

    const actionsDir = path.join(
        pendingDir,
        'actions'
    );

    fs.mkdirSync(actionsDir, { recursive: true });

    return actions.map((action, index) => {

        if (action.type === 'update') {

            const bufferFile =
                `actions/update-${index}.bin`;

            fs.writeFileSync(
                path.join(pendingDir, bufferFile),
                action.buffer
            );

            return {
                type: 'update',
                source: action.file.source,
                strategy: action.strategy || null,
                bufferFile,
                file: {
                    source: action.file.source,
                    owner: action.file.owner,
                    destination: action.file.destination,
                    baseline: action.file.baseline,
                    originalHash: action.file.originalHash,
                    installedHash:
                        action.file.installedHash,
                    transformed: action.file.transformed
                },
                incomingPath: action.incoming?.path || null
            };
        }

        if (action.type === 'add') {
            return {
                type: 'add',
                incomingPath: action.incoming.path
            };
        }

        if (action.type === 'remove') {
            return {
                type: 'remove',
                file: {
                    source: action.file.source,
                    owner: action.file.owner,
                    destination: action.file.destination
                }
            };
        }

        return {
            type: action.type
        };
    });
}

function writeConflictReview(
    pendingDir,
    conflict
) {

    const safeSource = String(conflict.source)
        .split('\\')
        .join('/');

    const reviewDir = path.join(
        pendingDir,
        'review',
        ...safeSource.split('/')
    );

    fs.mkdirSync(reviewDir, { recursive: true });

    const baseRel =
        `review/${safeSource}/base`;
    const oursRel =
        `review/${safeSource}/ours`;
    const theirsRel =
        `review/${safeSource}/theirs`;
    const proposedRel =
        `review/${safeSource}/proposed`;

    fs.writeFileSync(
        path.join(pendingDir, baseRel),
        conflict.baselineBuffer
    );
    fs.writeFileSync(
        path.join(pendingDir, oursRel),
        conflict.currentBuffer
    );
    fs.writeFileSync(
        path.join(pendingDir, theirsRel),
        conflict.incomingBuffer
    );
    fs.writeFileSync(
        path.join(pendingDir, proposedRel),
        conflict.conflictText ||
        'Automatic merge could not produce a proposed file.\n'
    );

    return {
        base: baseRel,
        ours: oursRel,
        theirs: theirsRel,
        proposed: proposedRel
    };
}

function createPendingUpdate(plan) {

    if (!plan.conflicts?.length) {
        throw new Error(
            'Pending update requires conflicts'
        );
    }

    const context = plan.context;
    const pendingDir = pendingRoot(context);

    clearPendingUpdate(context);

    fs.mkdirSync(pendingDir, { recursive: true });

    const conflicts = plan.conflicts.map(conflict => {

        const review = conflict.baselineBuffer
            ? writeConflictReview(pendingDir, conflict)
            : null;

        return {
            type: conflict.type,
            source: conflict.source,
            destination: conflict.file?.destination || null,
            owner: conflict.file?.owner || 'frontend',
            detail: conflict.detail || null,
            review
        };
    });

    const actions = serializeActions(
        plan.actions || [],
        pendingDir
    );

    const pending = {
        schemaVersion: 1,
        module: plan.moduleData.manifest.name,
        fromVersion: context.record.version,
        toVersion: plan.moduleData.manifest.version,
        registryVersion:
            plan.moduleData.registryVersion ||
            plan.moduleData.manifest.version,
        createdAt: new Date().toISOString(),
        features: context.record.features || null,
        compatibleUpdates: actions.length,
        conflictingFiles: conflicts.length,
        conflicts,
        actions,
        resolutions: {}
    };

    fs.writeFileSync(
        pendingRecordPath(context),
        JSON.stringify(pending, null, 2) + '\n'
    );

    return {
        context,
        pending,
        pendingDir,
        pendingFile: pendingRecordPath(context)
    };
}

function normalizeResolvePath(value) {
    return String(value || '')
        .trim()
        .split('\\')
        .join('/')
        .replace(/^\.\//, '');
}

function matchConflict(pending, filePath) {

    const target = normalizeResolvePath(filePath);

    return pending.conflicts.find(conflict => {

        const source = normalizeResolvePath(
            conflict.source
        );
        const destination = normalizeResolvePath(
            conflict.destination
        );

        return (
            target === source ||
            target === destination ||
            target.endsWith(`/${source}`) ||
            (
                destination &&
                target.endsWith(`/${destination}`)
            ) ||
            source.endsWith(`/${target}`) ||
            (
                destination &&
                destination.endsWith(`/${target}`)
            )
        );
    });
}

function containsConflictMarkers(text) {
    return CONFLICT_MARKER_PATTERN.test(text);
}

function resolvePendingConflict(
    project,
    moduleName,
    filePath,
    {
        registry = null,
        preview = false
    } = {}
) {

    let state = readPendingUpdate(project, moduleName);

    if (!state) {

        if (!registry) {
            throw new Error(
                'No pending update found. Run ' +
                '`aibit update <module> --apply` first to open conflict resolution.'
            );
        }

        const plan = planModuleUpdate(
            registry,
            moduleName,
            project,
            { preview }
        );

        if (plan.current) {
            throw new Error(
                'Module is already up to date'
            );
        }

        if (!plan.conflicts.length) {
            throw new Error(
                'Update has no conflicts to resolve'
            );
        }

        state = createPendingUpdate(plan);
    }

    const {
        context,
        pending
    } = state;

    let moduleData = null;

    if (
        pending.toVersion &&
        registry
    ) {
        moduleData = loadModule(
            registry,
            moduleName,
            { allowPreview: preview }
        );

        if (
            moduleData.manifest.version !==
            pending.toVersion
        ) {
            throw new Error(
                `Pending update targets ${pending.toVersion}, ` +
                `but registry provides ${moduleData.manifest.version}. ` +
                'Abort the pending update or use the matching registry version.'
            );
        }
    }

    const conflict = matchConflict(pending, filePath);

    if (!conflict) {
        throw new Error(
            `No pending conflict matches: ${filePath}`
        );
    }

    const fileRecord = {
        source: conflict.source,
        owner: conflict.owner || 'frontend',
        destination: conflict.destination
    };

    if (!fileRecord.destination) {
        const mapped = moduleDestinationForSource(
            moduleName,
            conflict.source,
            moduleData?.manifest || null
        );

        if (!mapped) {
            throw new Error(
                `Cannot resolve destination for ${conflict.source}`
            );
        }

        fileRecord.owner = mapped.owner;
        fileRecord.destination = mapped.destination;
    }

    const absolute = resolveInstalledPath(
        context,
        fileRecord
    );

    if (!fs.existsSync(absolute)) {
        throw new Error(
            `Resolved file does not exist: ${fileRecord.destination}`
        );
    }

    const content = fs.readFileSync(absolute);

    if (
        !content.includes(0) &&
        containsConflictMarkers(content.toString('utf8'))
    ) {
        throw new Error(
            'Resolved file still contains unresolved conflict markers'
        );
    }

    const contentHash = sha256Buffer(content);

    pending.resolutions[conflict.source] = {
        source: conflict.source,
        destination: fileRecord.destination,
        owner: fileRecord.owner,
        approvedAt: new Date().toISOString(),
        contentHash,
        fromVersion: pending.fromVersion,
        toVersion: pending.toVersion
    };

    fs.writeFileSync(
        state.pendingFile,
        JSON.stringify(pending, null, 2) + '\n'
    );

    return {
        context,
        pending,
        conflict,
        contentHash,
        destination: fileRecord.destination
    };
}

function listUnresolvedConflicts(pending) {

    return pending.conflicts.filter(conflict =>
        !pending.resolutions?.[conflict.source]
    );
}

function validateResolutions(context, pending) {

    const stale = [];
    const missing = [];
    const marked = [];

    for (const conflict of pending.conflicts) {

        const resolution =
            pending.resolutions?.[conflict.source];

        if (!resolution) {
            missing.push(conflict.source);
            continue;
        }

        const absolute = resolveInstalledPath(
            context,
            {
                owner: resolution.owner || 'frontend',
                destination: resolution.destination
            }
        );

        if (!fs.existsSync(absolute)) {
            stale.push({
                source: conflict.source,
                reason: 'missing-file'
            });
            continue;
        }

        const currentHash = hashFile(absolute);

        if (currentHash !== resolution.contentHash) {
            stale.push({
                source: conflict.source,
                reason: 'content-changed'
            });
            continue;
        }

        const text = fs.readFileSync(absolute, 'utf8');

        if (containsConflictMarkers(text)) {
            marked.push(conflict.source);
        }
    }

    return {
        missing,
        stale,
        marked,
        complete:
            missing.length === 0 &&
            stale.length === 0 &&
            marked.length === 0
    };
}

function hydrateActions(pending, pendingDir, moduleData) {

    return (pending.actions || []).map(action => {

        if (action.type === 'update') {

            return {
                type: 'update',
                strategy: action.strategy,
                file: action.file,
                incoming: action.incomingPath
                    ? { path: action.incomingPath }
                    : null,
                buffer: fs.readFileSync(
                    path.join(
                        pendingDir,
                        action.bufferFile
                    )
                )
            };
        }

        if (action.type === 'add') {
            return {
                type: 'add',
                incoming: {
                    path: action.incomingPath
                }
            };
        }

        if (action.type === 'remove') {
            return {
                type: 'remove',
                file: action.file
            };
        }

        return action;
    });
}

async function continuePendingUpdate(
    registry,
    project,
    moduleName,
    {
        preview = false,
        apply = true,
        approveDeps = true,
        verbose = false
    } = {}
) {

    const state = readPendingUpdate(
        project,
        moduleName
    );

    if (!state) {
        throw new Error(
            'No pending update to continue'
        );
    }

    const {
        context,
        pending,
        pendingDir
    } = state;

    const moduleData = loadModule(
        registry,
        moduleName,
        { allowPreview: preview }
    );

    if (
        moduleData.manifest.version !==
        pending.toVersion
    ) {
        throw new Error(
            `Pending update targets ${pending.toVersion}, ` +
            `but registry provides ${moduleData.manifest.version}`
        );
    }

    if (
        context.record.version !==
        pending.fromVersion
    ) {
        throw new Error(
            `Installed version changed since the pending update was created ` +
            `(expected ${pending.fromVersion}, found ${context.record.version})`
        );
    }

    const validation = validateResolutions(
        context,
        pending
    );

    if (!validation.complete) {
        return {
            applied: false,
            pending: true,
            validation,
            pendingState: pending
        };
    }

    if (!apply) {
        return {
            applied: false,
            pending: true,
            validation,
            pendingState: pending,
            ready: true
        };
    }

    const actions = hydrateActions(
        pending,
        pendingDir,
        moduleData
    );

    const {
        planModuleDependencySync
    } = require('./dependency-sync');

    const dependencyPlan = planModuleDependencySync(
        moduleData,
        project,
        {
            features: pending.features ||
                context.record.features ||
                null,
            previousRecord: context.record,
            checkAvailability: true
        }
    );

    const plan = {
        context,
        moduleData,
        current: false,
        actions,
        conflicts: [],
        pendingResolutions: pending.resolutions,
        selectedFeatures: pending.features,
        dependencyPlan
    };

    const result = await applyModuleUpdate(plan, {
        apply: true,
        approveDeps,
        verbose,
        preserveDestinations: Object.values(
            pending.resolutions
        ).map(item => item.destination)
    });

    if (!result.applied) {
        return {
            ...result,
            pendingCleared: false,
            resolutionsApplied: []
        };
    }

    clearPendingUpdate(context);

    return {
        ...result,
        pendingCleared: true,
        resolutionsApplied: Object.keys(
            pending.resolutions
        )
    };
}

function abortPendingUpdate(project, moduleName) {

    const context = readInstallationRecord(
        project,
        moduleName
    );

    const existed = fs.existsSync(
        pendingRecordPath(context)
    );

    clearPendingUpdate(context);

    return {
        aborted: existed,
        module: moduleName,
        fromVersion: context.record.version
    };
}

function getUpdateStatus(project, moduleName) {

    const context = readInstallationRecord(
        project,
        moduleName
    );

    const state = readPendingUpdate(
        project,
        moduleName
    );

    if (!state) {
        return {
            pending: false,
            module: moduleName,
            installedVersion: context.record.version,
            features: context.record.features || null
        };
    }

    const validation = validateResolutions(
        context,
        state.pending
    );

    return {
        pending: true,
        module: moduleName,
        installedVersion: context.record.version,
        fromVersion: state.pending.fromVersion,
        toVersion: state.pending.toVersion,
        compatibleUpdates:
            state.pending.compatibleUpdates,
        conflictingFiles:
            state.pending.conflictingFiles,
        conflicts: state.pending.conflicts,
        resolutions: state.pending.resolutions,
        unresolved: listUnresolvedConflicts(
            state.pending
        ),
        validation,
        pendingDir: state.pendingDir,
        features: state.pending.features
    };
}

module.exports = {
    createPendingUpdate,
    readPendingUpdate,
    resolvePendingConflict,
    continuePendingUpdate,
    abortPendingUpdate,
    getUpdateStatus,
    listUnresolvedConflicts,
    validateResolutions,
    containsConflictMarkers,
    clearPendingUpdate
};
