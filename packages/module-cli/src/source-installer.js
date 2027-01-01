const fs = require('node:fs');
const path = require('node:path');

const {
    resolveSafePath,
    hashFile
} = require('./source-registry');

const {
    writeInstallationRecord
} = require('./module-tracker');

const {
    filterInventoryFiles,
    buildBarrelTransform,
    shouldInstallAdmin,
    adminSourcePrefix,
    adminDestinationFor
} = require('./feature-source');

const {
    resolveFeatures,
    validateFeatureConstraints
} = require('./feature-resolver');

function safeDestination(root, relativePath) {

    const segments = relativePath.split('/');

    const invalid = segments.some(segment =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        /[<>:"\\|?*\x00-\x1f]/.test(segment) ||
        /[. ]$/.test(segment) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment)
    );

    if (invalid) {
        throw new Error(
            `Unsafe destination: ${relativePath}`
        );
    }

    const base = fs.realpathSync(root);

    let current = base;

    for (const segment of segments) {

        current = path.join(current, segment);

        let stat;

        try {
            stat = fs.lstatSync(current);
        } catch (error) {
            if (error.code === 'ENOENT') {
                continue;
            }

            throw error;
        }

        if (stat.isSymbolicLink()) {
            throw new Error(
                `Symbolic link is not allowed: ${current}`
            );
        }
    }

    return current;
}

function pathExists(target) {
    try {
        fs.lstatSync(target);
        return true;
    } catch (error) {
        if (error.code === 'ENOENT') {
            return false;
        }

        throw error;
    }
}

function createSourcePlan(
    moduleData,
    project,
    {
        features = null,
        installAdmin = false,
        adminDirectory = null,
        frontendCount = 1,
        preset = null,
        targets = null
    } = {}
) {

    const manifest = moduleData.manifest;
    const name = manifest.name;

    if (!/^[a-z][a-z0-9-]*$/.test(name)) {
        throw new Error('Invalid module name');
    }

    if (features && manifest.featureConstraints) {

        const constraints = validateFeatureConstraints(
            manifest,
            resolveFeatures(
                manifest.features,
                features
            ).features
        );

        if (!constraints.ok) {
            throw new Error(constraints.errors.join('\n'));
        }
    }

    const frontendRoot = fs.realpathSync(
        project.frontend.directory
    );

    const skipBackend = Boolean(
        project.skipBackend ||
        (
            manifest.name === 'universal-booking' &&
            Array.isArray(targets) &&
            !targets.includes('server')
        )
    );

    const backendRoot = skipBackend
        ? null
        : fs.realpathSync(
            project.backend.directory
        );

    const expectedFrontend =
        `src/modules/${name}`;

    const expectedBackend =
        `modules/${name}`;

    if (
        manifest.frontend.destination !==
        expectedFrontend
    ) {
        throw new Error(
            'Unsupported frontend destination'
        );
    }

    const frontendDir = safeDestination(
        frontendRoot,
        expectedFrontend
    );

    // Tracking remains under the frontend tree for this release so
    // baseline ownership, migrations, and three-way merge stay
    // portable. Dual-layout (.aibit) read support lives in
    // tracking-paths.js; full write migration is deferred.
    const integrationDir = safeDestination(
        frontendRoot,
        `aibit-integration/${name}`
    );

    const backendIsSource =
        manifest.backend.distribution === 'source' &&
        !skipBackend;

    let backendDir = null;

    if (backendIsSource) {

        if (
            manifest.backend.destination !==
            expectedBackend
        ) {
            throw new Error(
                'Unsupported backend destination'
            );
        }

        backendDir = safeDestination(
            backendRoot,
            expectedBackend
        );
    }

    const conflicts = [];

    // Optional admin target: installed only when an admin feature is
    // selected or the caller explicitly forces it.
    const includeAdmin = shouldInstallAdmin(
        manifest,
        features,
        { installAdmin }
    );

    let adminDir = null;
    let adminDestination = null;
    let adminInstallable = false;

    if (includeAdmin) {

        adminDestination = adminDestinationFor(manifest);

        if (
            !/^src\/modules\/[a-z][a-z0-9-]*$/.test(
                adminDestination
            ) ||
            adminDestination === expectedFrontend
        ) {
            throw new Error(
                'Unsupported admin destination'
            );
        }

        if (adminDirectory) {

            let requested;

            try {
                requested = fs.realpathSync(
                    path.resolve(adminDirectory)
                );
            } catch {
                requested = null;
            }

            if (!requested) {
                conflicts.push(
                    `Admin directory does not exist: ${adminDirectory}`
                );
            } else if (
                requested.toLowerCase() !==
                    frontendRoot.toLowerCase()
            ) {
                conflicts.push(
                    'Installing the admin target into a separate ' +
                    'frontend application is not supported yet. ' +
                    `Use the module frontend (${frontendRoot}) ` +
                    'as the admin directory.'
                );
            } else {
                adminInstallable = true;
            }

        } else if (frontendCount > 1) {

            conflicts.push(
                'Multiple frontend applications were detected. ' +
                'Choose the admin frontend explicitly with ' +
                '--admin-directory <path> (adminDirectory option).'
            );

        } else {
            adminInstallable = true;
        }

        if (adminInstallable) {
            adminDir = safeDestination(
                frontendRoot,
                adminDestination
            );
        }
    }

    const directories = [
        frontendDir,
        integrationDir,
        backendDir,
        adminDir
    ].filter(Boolean);

    for (const directory of directories) {

        if (pathExists(directory)) {
            conflicts.push(directory);
        }
    }

    const mappings = [
        {
            prefix: `${manifest.frontend.source}/`,
            root: frontendRoot,
            owner: 'frontend',
            destination: expectedFrontend
        }
    ];

    if (adminInstallable) {

        mappings.push({
            prefix: adminSourcePrefix(manifest),
            root: frontendRoot,
            owner: 'frontend',
            destination: adminDestination
        });
    }

    if (manifest.migrations?.source) {

        mappings.push({
            prefix: `${manifest.migrations.source}/`,
            root: frontendRoot,
            owner: 'frontend',
            destination:
                `aibit-integration/${name}/migrations`
        });
    }

    if (manifest.integration?.templates) {

        mappings.push({
            prefix: `${manifest.integration.templates}/`,
            root: frontendRoot,
            owner: 'frontend',
            destination:
                `aibit-integration/${name}/templates`
        });
    }

    if (manifest.assets?.source) {

        mappings.push({
            prefix: `${manifest.assets.source}/`,
            root: frontendRoot,
            owner: 'frontend',
            destination:
                manifest.assets.destination ||
                `public/${manifest.assets.source}`
        });
    }

    if (backendIsSource) {

        mappings.push({
            prefix: `${manifest.backend.source}/`,
            root: backendRoot,
            owner: 'backend',
            destination: expectedBackend
        });
    }

    const inventoryFiles = filterInventoryFiles(
        moduleData.inventory.files,
        manifest,
        features,
        {
            installAdmin,
            moduleDirectory: moduleData.directory
        }
    );

    const files = [];
    const seen = new Set();

    for (const file of inventoryFiles) {

        const mapping = mappings.find(item =>
            file.path.startsWith(item.prefix)
        );

        if (!mapping) {
            continue;
        }

        const relativeDestination =
            `${mapping.destination}/` +
            file.path.slice(mapping.prefix.length);

        const destination = safeDestination(
            mapping.root,
            relativeDestination
        );

        const normalized =
            destination.toLowerCase();

        if (seen.has(normalized)) {

            throw new Error(
                `Duplicate destination: ${destination}`
            );
        }

        seen.add(normalized);

        if (pathExists(destination)) {

            conflicts.push(destination);
        }

        files.push({
            source: file.path,
            destination,
            owner: mapping.owner,
            relativeDestination,
            sha256: file.sha256
        });
    }

    if (!files.some(
        file => file.source ===
            `${manifest.frontend.source}/index.js`
    )) {
        throw new Error(
            'Missing installable frontend entry point'
        );
    }

    if (
        backendIsSource &&
        !files.some(
            file => file.source ===
                `${manifest.backend.source}/index.js`
        )
    ) {
        throw new Error(
            'Missing installable backend entry point'
        );
    }

    // Installation roots must not overlap.

    for (let i = 0; i < directories.length; i++) {

        for (
            let j = i + 1;
            j < directories.length;
            j++
        ) {

            const first =
                directories[i].toLowerCase();

            const second =
                directories[j].toLowerCase();

            if (
                first === second ||
                first.startsWith(second + path.sep) ||
                second.startsWith(first + path.sep)
            ) {
                throw new Error(
                    'Overlapping module destinations'
                );
            }
        }
    }

    return {
        module: name,
        version: manifest.version,

        frontendDir,
        backendDir,
        integrationDir,
        directories,
        files,

        adminIncluded: adminInstallable,
        adminDir,
        adminDestination: adminInstallable
            ? adminDestination
            : null,

        conflicts: [...new Set(conflicts)]
    };
}

function installSource(
    moduleData,
    project,
    {
        features = null,
        preset = null,
        installAdmin = false,
        adminDirectory = null,
        frontendCount = 1,
        targets = null
    } = {}
) {

    // Recalculate the plan before making changes
    const plan = createSourcePlan(
        moduleData,
        project,
        {
            features,
            installAdmin,
            adminDirectory,
            frontendCount,
            preset,
            targets
        }
    );

    if (plan.conflicts.length > 0) {
        throw new Error(
            'Installation would overwrite existing files:\n' +
            plan.conflicts.join('\n')
        );
    }

    const createdDirectories = [];

    try {

        // Reserve new module directories exclusively
        for (const directory of plan.directories) {

            fs.mkdirSync(path.dirname(directory), {
                recursive: true
            });

            fs.mkdirSync(directory);

            createdDirectories.push(directory);
        }

        const installedFiles = [];

        for (const file of plan.files) {

            const source = resolveSafePath(
                moduleData.directory,
                file.source
            );

            // Always verify published registry bytes first.
            if (
                hashFile(source) !== file.sha256
            ) {
                throw new Error(
                    `Source integrity mismatch: ${file.source}`
                );
            }

            fs.mkdirSync(
                path.dirname(file.destination),
                { recursive: true }
            );

            fs.copyFileSync(
                source,
                file.destination,
                fs.constants.COPYFILE_EXCL
            );

            if (
                hashFile(file.destination) !==
                file.sha256
            ) {
                throw new Error(
                    `Installed file verification failed: ${file.source}`
                );
            }

            let installedHash = file.sha256;
            let transformed = false;

            // Authorized feature transforms run only after the
            // original inventory checksum has been verified.
            // Full feature sets keep the inventory barrel as-is.
            const next = buildBarrelTransform(
                moduleData.manifest,
                file.source,
                features,
                { moduleDirectory: moduleData.directory }
            );

            if (next != null) {

                fs.writeFileSync(
                    file.destination,
                    next,
                    'utf8'
                );

                installedHash = hashFile(
                    file.destination
                );
                transformed = true;
            }

            installedFiles.push({
                ...file,
                originalHash: file.sha256,
                installedHash,
                transformed
            });
        }

        const record = writeInstallationRecord(
            plan.integrationDir,
            moduleData,
            project,
            installedFiles,
            {
                features,
                installAdmin: plan.adminIncluded,
                adminDestination: plan.adminDestination,
                preset
            }
        );

        return {
            plan,
            record
        };

    } catch (error) {

        // Remove only module directories created
        // by this installation attempt.
        for (const directory of
            createdDirectories.reverse()
        ) {
            fs.rmSync(directory, {
                recursive: true,
                force: true
            });
        }

        throw error;
    }
}

module.exports = {
    createSourcePlan,
    installSource,
    safeDestination,
    pathExists
};