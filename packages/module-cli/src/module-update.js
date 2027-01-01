const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const semver = require('semver');

const {
    resolveSafePath,
    hashFile,
    loadModule
} = require('./source-registry');

const {
    threeWayMergeFiles,
    hashBuffer
} = require('./source-merge');

function readInstallationRecord(project, moduleName) {

    const frontendRoot = fs.realpathSync(
        project.frontendDir ||
        project.frontend.directory
    );

    const recordFile = path.join(
        frontendRoot,
        'aibit-integration',
        moduleName,
        'installation.json'
    );

    if (!fs.existsSync(recordFile)) {
        throw new Error(
            `Module is not installed: ${moduleName}`
        );
    }

    const record = JSON.parse(
        fs.readFileSync(recordFile, 'utf8')
    );

    if (![1, 2].includes(record.schemaVersion)) {
        throw new Error(
            `Unsupported installation record schema: ${record.schemaVersion}`
        );
    }

    if (record.module !== moduleName) {
        throw new Error(
            'Installation record module mismatch'
        );
    }

    return {
        record,
        recordFile,
        integrationDir: path.dirname(recordFile),
        frontendRoot,
        backendRoot: fs.realpathSync(
            project.backendDir ||
            project.backend.directory
        )
    };
}

function assertSafeFile(filePath) {

    const stat = fs.lstatSync(filePath);

    if (stat.isSymbolicLink()) {
        throw new Error(
            `Symbolic link is not allowed: ${filePath}`
        );
    }

    return stat;
}

function resolveInstalledPath(context, file) {

    const owner = file.owner || 'frontend';
    const root = owner === 'backend'
        ? context.backendRoot
        : context.frontendRoot;

    const segments = String(file.destination || '')
        .split('/');

    if (
        segments.some(segment =>
            !segment ||
            segment === '.' ||
            segment === '..'
        )
    ) {
        throw new Error(
            `Unsafe destination in installation record: ${file.destination}`
        );
    }

    const destination = path.join(
        root,
        ...segments
    );

    const relative = path.relative(root, destination);

    if (
        !relative ||
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
    ) {
        throw new Error(
            `Destination escapes project root: ${file.destination}`
        );
    }

    return destination;
}

function restoreMissingManagedFiles(
    moduleData,
    project,
    { apply = false } = {}
) {

    const context = readInstallationRecord(
        project,
        moduleData.manifest.name
    );

    const missing = [];

    for (const file of context.record.files || []) {

        if (
            file.owner === 'backend' &&
            !(project.backendDir || project.backend?.directory)
        ) {
            continue;
        }

        const destination = resolveInstalledPath(
            context,
            file
        );

        if (fs.existsSync(destination)) {
            continue;
        }

        missing.push({
            source: file.source,
            destination: file.destination,
            owner: file.owner || 'frontend'
        });

        if (!apply) {
            continue;
        }

        const source = resolveSafePath(
            moduleData.directory,
            file.source
        );

        fs.mkdirSync(path.dirname(destination), {
            recursive: true
        });
        fs.copyFileSync(source, destination);
    }

    return {
        missing,
        restored: apply ? missing.length : 0
    };
}

function moduleDestinationForSource(
    moduleName,
    sourcePath,
    manifest = null
) {

    if (sourcePath.startsWith('admin/')) {

        // Admin target is owned by the frontend project and lives in
        // its own module directory (manifest.admin.destination).
        const destination =
            manifest?.admin?.destination ||
            'src/modules/auth-admin';

        return {
            owner: 'frontend',
            destination:
                `${destination}/` +
                sourcePath.slice('admin/'.length)
        };
    }

    if (sourcePath.startsWith('backend/')) {
        return {
            owner: 'backend',
            destination:
                `modules/${moduleName}/` +
                sourcePath.slice('backend/'.length)
        };
    }

    if (sourcePath.startsWith('frontend/')) {
        return {
            owner: 'frontend',
            destination:
                `src/modules/${moduleName}/` +
                sourcePath.slice('frontend/'.length)
        };
    }

    if (sourcePath.startsWith('migrations/')) {
        return {
            owner: 'frontend',
            destination:
                `aibit-integration/${moduleName}/migrations/` +
                sourcePath.slice('migrations/'.length)
        };
    }

    if (sourcePath.startsWith('templates/')) {
        return {
            owner: 'frontend',
            destination:
                `aibit-integration/${moduleName}/templates/` +
                sourcePath.slice('templates/'.length)
        };
    }

    return null;
}

function createBackup(context, moduleName) {

    const backupRoot = path.join(
        context.integrationDir,
        'backups',
        `update-${Date.now()}`
    );

    fs.mkdirSync(backupRoot, { recursive: true });

    fs.copyFileSync(
        context.recordFile,
        path.join(backupRoot, 'installation.json')
    );

    for (const file of context.record.files) {

        const current = resolveInstalledPath(
            context,
            file
        );

        if (!fs.existsSync(current)) {
            continue;
        }

        assertSafeFile(current);

        const target = path.join(
            backupRoot,
            'files',
            file.owner || 'frontend',
            ...file.destination.split('/')
        );

        fs.mkdirSync(path.dirname(target), {
            recursive: true
        });

        fs.copyFileSync(current, target);
    }

    const baselineDir = path.join(
        context.integrationDir,
        'baseline'
    );

    if (fs.existsSync(baselineDir)) {

        const baselineBackup = path.join(
            backupRoot,
            'baseline'
        );

        fs.cpSync(baselineDir, baselineBackup, {
            recursive: true
        });
    }

    fs.writeFileSync(
        path.join(backupRoot, 'backup.json'),
        JSON.stringify({
            module: moduleName,
            createdAt: new Date().toISOString(),
            version: context.record.version
        }, null, 2) + '\n'
    );

    return backupRoot;
}

function planModuleUpdate(
    registry,
    moduleName,
    project,
    options = {}
) {

    const context = readInstallationRecord(
        project,
        moduleName
    );

    const moduleData = loadModule(
        registry,
        moduleName,
        {
            allowPreview: options.preview
        }
    );

    if (
        semver.lt(
            moduleData.manifest.version,
            context.record.version
        )
    ) {
        throw new Error(
            'Refusing to downgrade module version automatically'
        );
    }

    const {
        planModuleDependencySync
    } = require('./dependency-sync');

    const dependencyPlan = planModuleDependencySync(
        moduleData,
        project,
        {
            features: context.record.features || null,
            previousRecord: context.record,
            checkAvailability: true
        }
    );

    if (
        moduleData.manifest.version ===
        context.record.version
    ) {
        return {
            context,
            moduleData,
            current: true,
            actions: [],
            conflicts: [],
            dependencyPlan
        };
    }

    const {
        filterInventoryFiles,
        shouldInstallSourceFile
    } = require('./feature-source');

    const {
        normalizeFeatureDefinitions
    } = require('./feature-resolver');

    const selectedFeatures =
        context.record.features || null;

    const featureDefinitions =
        normalizeFeatureDefinitions(
            moduleData.manifest.features
        );

    const allowedInventory = filterInventoryFiles(
        moduleData.inventory.files,
        moduleData.manifest,
        selectedFeatures,
        {
            installAdmin: Boolean(context.record.installAdmin),
            moduleDirectory: moduleData.directory
        }
    ).filter(file =>
        moduleDestinationForSource(
            moduleName,
            file.path,
            moduleData.manifest
        )
    );

    const incomingBySource = new Map(
        allowedInventory.map(file => [
            file.path,
            file
        ])
    );

    const actions = [];
    const conflicts = [];
    const seen = new Set();

    for (const file of context.record.files) {

        seen.add(file.source);

        const baseline = path.join(
            context.integrationDir,
            ...file.baseline.split('/')
        );

        if (!fs.existsSync(baseline)) {
            conflicts.push({
                type: 'missing-baseline',
                source: file.source
            });
            continue;
        }

        // Transformed installs store post-transform content in the
        // baseline, so integrity must use installedHash for those files.
        const expectedBaselineHash = file.transformed
            ? (
                file.installedHash ||
                file.originalHash
            )
            : file.originalHash;

        if (hashFile(baseline) !== expectedBaselineHash) {
            conflicts.push({
                type: 'baseline-integrity',
                source: file.source
            });
            continue;
        }

        const current = resolveInstalledPath(
            context,
            file
        );

        const featureAllowed = shouldInstallSourceFile(
            file.source,
            {
                definitions: featureDefinitions,
                selectedFeatures
            }
        );

        // Preserve deselected feature source in place.
        // Do not restore it from upstream or delete it on update.
        if (!featureAllowed) {
            continue;
        }

        const incoming = incomingBySource.get(
            file.source
        );

        if (!incoming) {

            const expectedHash =
                file.installedHash ||
                file.originalHash;

            if (
                fs.existsSync(current) &&
                hashFile(current) !== expectedHash
            ) {
                conflicts.push({
                    type: 'removed-but-customized',
                    source: file.source
                });
            } else {
                actions.push({
                    type: 'remove',
                    file
                });
            }

            continue;
        }

        const incomingFile = resolveSafePath(
            moduleData.directory,
            incoming.path
        );

        let mergeIncoming = incomingFile;
        let tempIncoming = null;

        // Re-apply the same authorized feature transform used at
        // install so updates merge against the transformed baseline.
        const {
            buildFrontendIndexSource,
            buildBarrelTransform
        } = require('./feature-source');

        let transformed = buildBarrelTransform(
            moduleData.manifest,
            file.source,
            selectedFeatures,
            { moduleDirectory: moduleData.directory }
        );

        if (transformed == null && file.transformed) {

            transformed =
                moduleData.manifest.name === 'auth-advanced'
                    ? fs.readFileSync(incomingFile, 'utf8')
                    : buildFrontendIndexSource(
                        selectedFeatures
                    );
        }

        if (transformed != null) {

            tempIncoming = path.join(
                os.tmpdir(),
                `aibit-incoming-${process.pid}-${Date.now()}.js`
            );

            fs.writeFileSync(
                tempIncoming,
                transformed,
                'utf8'
            );

            mergeIncoming = tempIncoming;
        }

        const baselineBuffer = fs.readFileSync(baseline);
        const currentBuffer = fs.readFileSync(current);
        const incomingBuffer = fs.readFileSync(
            mergeIncoming
        );

        let merge;

        try {

            merge = threeWayMergeFiles({
                baselineFile: baseline,
                currentFile: current,
                incomingFile: mergeIncoming
            });

        } finally {

            if (tempIncoming && fs.existsSync(tempIncoming)) {
                fs.rmSync(tempIncoming, { force: true });
            }
        }

        if (!merge.ok) {
            conflicts.push({
                type: merge.conflict?.type ||
                    'merge-conflict',
                source: file.source,
                file,
                detail: merge.conflict,
                conflictText: merge.conflictText || '',
                baselineBuffer,
                currentBuffer,
                incomingBuffer
            });
            continue;
        }

        actions.push({
            type: 'update',
            file,
            incoming,
            buffer: merge.buffer,
            strategy: merge.strategy
        });
    }

    for (const [source, incoming] of incomingBySource) {

        if (seen.has(source)) {
            continue;
        }

        actions.push({
            type: 'add',
            incoming
        });
    }

    const migrationDir = path.join(
        moduleData.directory,
        moduleData.manifest.migrations?.source ||
            'migrations'
    );

    const migrations = fs.existsSync(migrationDir)
        ? fs.readdirSync(migrationDir)
            .filter(name => name.endsWith('.sql'))
            .sort()
            .map(name => `migrations/${name}`)
        : [];

    const configChanges = actions.filter(action =>
        String(
            action.file?.source ||
            action.incoming?.path ||
            ''
        ).includes('config/')
    );

    const integrationChanges = actions.filter(action => {
        const source = String(
            action.file?.source ||
            action.incoming?.path ||
            ''
        );
        return (
            source.includes('index.js') ||
            source.includes('routes')
        );
    });

    return {
        context,
        moduleData,
        current: false,
        actions,
        conflicts,
        dependencyPlan,
        migrations,
        configChanges,
        integrationChanges
    };
}

async function applyModuleUpdate(
    plan,
    {
        apply = false,
        preserveDestinations = [],
        approveDeps = true,
        verbose = false
    } = {}
) {

    if (plan.current) {
        return {
            ...plan,
            applied: false,
            backupDir: null
        };
    }

    if (plan.conflicts.length > 0) {
        return {
            ...plan,
            applied: false,
            backupDir: null
        };
    }

    if (!apply) {
        return {
            ...plan,
            applied: false,
            backupDir: null
        };
    }

    const {
        applyModuleDependencySync,
        refreshDependencyMetadata
    } = require('./dependency-sync');

    let dependencyResult = null;

    if (plan.dependencyPlan) {

        if (!plan.dependencyPlan.compatible) {
            return {
                ...plan,
                applied: false,
                backupDir: null,
                status: 'blocked-dependencies',
                blockers: [
                    ...(plan.dependencyPlan.blockers || []),
                    ...(plan.dependencyPlan.unavailable || [])
                        .filter(item =>
                            item.reason === 'version-not-found'
                        )
                        .map(item => ({
                            name: item.name,
                            message:
                                `Required dependency unavailable: ` +
                                `${item.name}@${item.range}`
                        }))
                ]
            };
        }

        try {

            dependencyResult =
                await applyModuleDependencySync(
                    plan.moduleData,
                    {
                        frontendDir:
                            plan.context.frontendRoot,
                        backendDir:
                            plan.context.backendRoot,
                        root: plan.context.frontendRoot,
                        frontend: {
                            directory:
                                plan.context.frontendRoot
                        },
                        backend: {
                            directory:
                                plan.context.backendRoot
                        }
                    },
                    plan.dependencyPlan,
                    {
                        apply: true,
                        approveDeps,
                        verbose,
                        context: plan.context
                    }
                );

            if (dependencyResult.record) {
                plan.context.record =
                    dependencyResult.record;
            }

        } catch (error) {

            return {
                ...plan,
                applied: false,
                backupDir: null,
                status: 'dependency-failed',
                dependencyError: error,
                dependencyRestore:
                    error.dependencyRestore || null,
                complete: false
            };
        }
    }

    const preserved = new Set(
        (preserveDestinations || []).map(item =>
            String(item).split('\\').join('/')
        )
    );

    const backupDir = createBackup(
        plan.context,
        plan.moduleData.manifest.name
    );

    try {

        for (const action of plan.actions) {

            if (action.type === 'remove') {

                const target = resolveInstalledPath(
                    plan.context,
                    action.file
                );

                fs.rmSync(target, { force: true });
                continue;
            }

            if (action.type === 'add') {

                const mapped = moduleDestinationForSource(
                    plan.moduleData.manifest.name,
                    action.incoming.path,
                    plan.moduleData.manifest
                );

                if (!mapped) {
                    throw new Error(
                        `Unsupported added source path: ${action.incoming.path}`
                    );
                }

                const destination = path.join(
                    mapped.owner === 'backend'
                        ? plan.context.backendRoot
                        : plan.context.frontendRoot,
                    ...mapped.destination.split('/')
                );

                if (
                    preserved.has(
                        mapped.destination
                    ) &&
                    fs.existsSync(destination)
                ) {
                    continue;
                }

                fs.mkdirSync(
                    path.dirname(destination),
                    { recursive: true }
                );

                if (fs.existsSync(destination)) {
                    fs.copyFileSync(
                        resolveSafePath(
                            plan.moduleData.directory,
                            action.incoming.path
                        ),
                        destination
                    );
                } else {
                    fs.copyFileSync(
                        resolveSafePath(
                            plan.moduleData.directory,
                            action.incoming.path
                        ),
                        destination,
                        fs.constants.COPYFILE_EXCL
                    );
                }

                continue;
            }

            if (action.type === 'update') {

                const destination =
                    resolveInstalledPath(
                        plan.context,
                        action.file
                    );

                const relativeDestination =
                    String(action.file.destination || '')
                        .split('\\')
                        .join('/');

                if (preserved.has(relativeDestination)) {
                    continue;
                }

                fs.mkdirSync(
                    path.dirname(destination),
                    { recursive: true }
                );

                fs.writeFileSync(
                    destination,
                    action.buffer
                );
            }
        }

        const {
            filterInventoryFiles,
            buildBarrelTransform
        } = require('./feature-source');

        const selectedFeatures =
            plan.selectedFeatures ||
            plan.context.record.features ||
            null;

        const allowedInventory = filterInventoryFiles(
            plan.moduleData.inventory.files,
            plan.moduleData.manifest,
            selectedFeatures,
            {
                installAdmin: Boolean(
                    plan.context.record.installAdmin
                ),
                moduleDirectory: plan.moduleData.directory
            }
        ).filter(file =>
            moduleDestinationForSource(
                plan.moduleData.manifest.name,
                file.path,
                plan.moduleData.manifest
            )
        );

        // Refresh baselines from upstream registry content.
        // Destination installedHash stays as customized/merged content.
        const nextFiles = [];

        for (const file of allowedInventory) {

            const mapped = moduleDestinationForSource(
                plan.moduleData.manifest.name,
                file.path,
                plan.moduleData.manifest
            );

            if (!mapped) {
                continue;
            }

            const owner = mapped.owner;
            const destination = mapped.destination;

            const absolute = path.join(
                owner === 'backend'
                    ? plan.context.backendRoot
                    : plan.context.frontendRoot,
                ...destination.split('/')
            );

            if (!fs.existsSync(absolute)) {
                continue;
            }

            const baseline = path.join(
                plan.context.integrationDir,
                'baseline',
                ...file.path.split('/')
            );

            fs.mkdirSync(path.dirname(baseline), {
                recursive: true
            });

            let transformed = false;

            const barrel = buildBarrelTransform(
                plan.moduleData.manifest,
                file.path,
                selectedFeatures,
                { moduleDirectory: plan.moduleData.directory }
            );

            if (barrel != null) {
                fs.writeFileSync(
                    baseline,
                    barrel,
                    'utf8'
                );
                transformed = true;
            } else {
                fs.copyFileSync(
                    resolveSafePath(
                        plan.moduleData.directory,
                        file.path
                    ),
                    baseline
                );
            }

            nextFiles.push({
                source: file.path,
                owner,
                destination,
                baseline: `baseline/${file.path}`,
                originalHash: hashFile(baseline),
                installedHash: hashFile(absolute),
                transformed: transformed || undefined
            });
        }

        let nextRecord = {
            ...plan.context.record,
            schemaVersion: 2,
            version:
                plan.moduleData.manifest.version,
            registryVersion:
                plan.moduleData.registryVersion,
            features: selectedFeatures ||
                plan.context.record.features ||
                null,
            updatedAt: new Date().toISOString(),
            previousVersion:
                plan.context.record.version,
            lastBackup: path.relative(
                plan.context.integrationDir,
                backupDir
            ).split(path.sep).join('/'),
            files: nextFiles
        };

        if (plan.dependencyPlan?.declared) {
            nextRecord = refreshDependencyMetadata(
                nextRecord,
                plan.dependencyPlan.declared,
                {
                    frontendDir:
                        plan.context.frontendRoot,
                    backendDir:
                        plan.context.backendRoot,
                    frontend: {
                        directory:
                            plan.context.frontendRoot
                    },
                    backend: {
                        directory:
                            plan.context.backendRoot
                    }
                }
            );
        }

        fs.writeFileSync(
            plan.context.recordFile,
            JSON.stringify(nextRecord, null, 2) + '\n'
        );

        return {
            ...plan,
            applied: true,
            backupDir,
            record: nextRecord,
            dependencyResult,
            complete: true,
            status: 'updated'
        };

    } catch (error) {

        error.backupDir = backupDir;

        if (dependencyResult?.packageBackups) {

            const {
                restoreProjectPackageState
            } = require('./dependency-sync');

            error.dependencyRestore =
                restoreProjectPackageState(
                    dependencyResult.packageBackups
                );
        }

        error.complete = false;
        error.status = 'source-failed-after-deps';
        throw error;
    }
}

function planRollback(project, moduleName) {

    const context = readInstallationRecord(
        project,
        moduleName
    );

    if (!context.record.lastBackup) {
        throw new Error(
            'No update backup is available for rollback'
        );
    }

    const backupDir = path.join(
        context.integrationDir,
        ...context.record.lastBackup.split('/')
    );

    if (!fs.existsSync(backupDir)) {
        throw new Error(
            'Rollback backup directory is missing'
        );
    }

    const blockers = [];

    // Compare current files against the post-update record
    // hashes; if diverged from record and from backup, block.
    for (const file of context.record.files) {

        const current = resolveInstalledPath(
            context,
            file
        );

        const backupFile = path.join(
            backupDir,
            'files',
            file.owner || 'frontend',
            ...file.destination.split('/')
        );

        if (!fs.existsSync(current)) {
            continue;
        }

        const currentHash = hashFile(current);

        if (currentHash !== file.originalHash) {

            if (
                fs.existsSync(backupFile) &&
                currentHash !== hashFile(backupFile)
            ) {
                blockers.push({
                    type: 'post-update-modification',
                    source: file.source
                });
            }
        }
    }

    return {
        context,
        backupDir,
        blockers
    };
}

function applyRollback(plan, { apply = false } = {}) {

    if (plan.blockers.length > 0) {
        return {
            ...plan,
            applied: false
        };
    }

    if (!apply) {
        return {
            ...plan,
            applied: false
        };
    }

    const previousRecord = JSON.parse(
        fs.readFileSync(
            path.join(
                plan.backupDir,
                'installation.json'
            ),
            'utf8'
        )
    );

    const backupFilesDir = path.join(
        plan.backupDir,
        'files'
    );

    function restoreTree(owner) {

        const root = owner === 'backend'
            ? plan.context.backendRoot
            : plan.context.frontendRoot;

        const sourceRoot = path.join(
            backupFilesDir,
            owner
        );

        if (!fs.existsSync(sourceRoot)) {
            return;
        }

        function walk(current, relative = '') {

            for (const entry of fs.readdirSync(
                current,
                { withFileTypes: true }
            )) {

                const next = path.join(
                    current,
                    entry.name
                );

                const rel = relative
                    ? `${relative}/${entry.name}`
                    : entry.name;

                if (entry.isDirectory()) {
                    walk(next, rel);
                    continue;
                }

                const destination = path.join(
                    root,
                    ...rel.split('/')
                );

                fs.mkdirSync(
                    path.dirname(destination),
                    { recursive: true }
                );

                fs.copyFileSync(next, destination);
            }
        }

        walk(sourceRoot);
    }

    restoreTree('frontend');
    restoreTree('backend');

    const previousSources = new Set(
        (previousRecord.files || []).map(
            file => `${file.owner || 'frontend'}:${file.destination}`
        )
    );

    for (const file of plan.context.record.files) {

        const key =
            `${file.owner || 'frontend'}:${file.destination}`;

        if (previousSources.has(key)) {
            continue;
        }

        const added = resolveInstalledPath(
            plan.context,
            file
        );

        if (fs.existsSync(added)) {
            assertSafeFile(added);
            fs.rmSync(added, { force: true });
        }
    }

    const baselineBackup = path.join(
        plan.backupDir,
        'baseline'
    );

    const baselineDir = path.join(
        plan.context.integrationDir,
        'baseline'
    );

    if (fs.existsSync(baselineBackup)) {

        fs.rmSync(baselineDir, {
            recursive: true,
            force: true
        });

        fs.cpSync(baselineBackup, baselineDir, {
            recursive: true
        });
    }

    fs.writeFileSync(
        plan.context.recordFile,
        JSON.stringify(previousRecord, null, 2) + '\n'
    );

    return {
        ...plan,
        applied: true,
        record: previousRecord,
        note:
            'Source files, baselines, and installation metadata were restored. Database migrations are not rolled back.'
    };
}

module.exports = {
    readInstallationRecord,
    planModuleUpdate,
    applyModuleUpdate,
    planRollback,
    applyRollback,
    moduleDestinationForSource,
    resolveInstalledPath,
    restoreMissingManagedFiles,
    createBackup
};
