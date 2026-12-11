const fs = require('node:fs');
const path = require('node:path');

const {
    resolveSafePath,
    hashFile
} = require('./source-registry');

const {
    writeInstallationRecord
} = require('./module-tracker');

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

function createSourcePlan(moduleData, project) {

    const manifest = moduleData.manifest;

    const name = manifest.name;

    if (!/^[a-z][a-z0-9-]*$/.test(name)) {
        throw new Error('Invalid module name');
    }

    const frontendRoot = fs.realpathSync(
        project.frontend.directory
    );

    const expectedDestination =
        `src/modules/${name}`;

    if (
        manifest.frontend.destination !==
        expectedDestination
    ) {
        throw new Error(
            'Unsupported frontend destination'
        );
    }

    const frontendDir = safeDestination(
        frontendRoot,
        expectedDestination
    );

    const integrationDir = safeDestination(
        frontendRoot,
        `aibit-integration/${name}`
    );

    const conflicts = [];

    for (const directory of [
        frontendDir,
        integrationDir
    ]) {
        if (pathExists(directory)) {
            conflicts.push(directory);
        }
    }

    const sourcePrefix =
        `${manifest.frontend.source}/`;

    const migrationPrefix =
        `${manifest.migrations.source}/`;

    const templatePrefix =
        `${manifest.integration.templates}/`;

    const files = [];
    const seen = new Set();

    for (const file of moduleData.inventory.files) {

        let relativeDestination;

        if (file.path.startsWith(sourcePrefix)) {

            relativeDestination =
                `${expectedDestination}/` +
                file.path.slice(sourcePrefix.length);

        } else if (
            file.path.startsWith(migrationPrefix)
        ) {

            relativeDestination =
                `aibit-integration/${name}/migrations/` +
                file.path.slice(migrationPrefix.length);

        } else if (
            file.path.startsWith(templatePrefix)
        ) {

            relativeDestination =
                `aibit-integration/${name}/templates/` +
                file.path.slice(templatePrefix.length);

        } else {
            continue;
        }

        const destination = safeDestination(
            frontendRoot,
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
            sha256: file.sha256
        });
    }

    if (files.length === 0) {
        throw new Error(
            'No installable files found'
        );
    }

    return {
        module: name,
        version: manifest.version,
        frontendDir,
        integrationDir,
        files,
        conflicts: [...new Set(conflicts)]
    };
}

function installSource(moduleData, project) {

    // Recalculate the plan before making changes
    const plan = createSourcePlan(
        moduleData,
        project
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
        for (const directory of [
            plan.frontendDir,
            plan.integrationDir
        ]) {

            fs.mkdirSync(path.dirname(directory), {
                recursive: true
            });

            fs.mkdirSync(directory);

            createdDirectories.push(directory);
        }

        for (const file of plan.files) {

            const source = resolveSafePath(
                moduleData.directory,
                file.source
            );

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
                    `Installed file verification failed`
                );
            }
        }

        const record = writeInstallationRecord(
            plan.integrationDir,
            moduleData,
            project,
            plan.files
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
    installSource
};