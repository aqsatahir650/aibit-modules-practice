const fs = require('node:fs');
const path = require('node:path');

/**
 * Dual-layout tracking resolver.
 *
 * Preferred (project-level):
 *   <root>/.aibit/modules/<module>/
 *
 * Legacy (frontend-local):
 *   <frontend>/aibit-integration/<module>/
 *
 * New installs prefer .aibit when a project root is known.
 * Existing legacy installations continue to work without deletion.
 */

function legacyModuleDir(frontendDir, moduleName) {
    return path.join(
        frontendDir,
        'aibit-integration',
        moduleName
    );
}

function modernModuleDir(projectRoot, moduleName) {
    return path.join(
        projectRoot,
        '.aibit',
        'modules',
        moduleName
    );
}

function hasInstallationRecord(directory) {

    if (!directory || !fs.existsSync(directory)) {
        return false;
    }

    const record = path.join(
        directory,
        'installation.json'
    );

    return fs.existsSync(record);
}

function resolveModuleTrackingDir({
    projectRoot = null,
    frontendDir,
    moduleName,
    preferModern = true
} = {}) {

    if (!moduleName || !/^[a-z][a-z0-9-]*$/.test(moduleName)) {
        throw new Error(`Invalid module name: ${moduleName}`);
    }

    const legacy = frontendDir
        ? legacyModuleDir(frontendDir, moduleName)
        : null;

    const modern = projectRoot
        ? modernModuleDir(projectRoot, moduleName)
        : null;

    const legacyExists = hasInstallationRecord(legacy);
    const modernExists = hasInstallationRecord(modern);

    if (legacyExists && modernExists) {
        return {
            directory: modern,
            layout: 'modern',
            ambiguous: true,
            legacyDirectory: legacy,
            modernDirectory: modern,
            warning:
                'Both .aibit and aibit-integration tracking ' +
                'records exist. Using .aibit; resolve the conflict ' +
                'before updating modules.'
        };
    }

    if (modernExists) {
        return {
            directory: modern,
            layout: 'modern',
            ambiguous: false,
            legacyDirectory: legacy,
            modernDirectory: modern
        };
    }

    if (legacyExists) {
        return {
            directory: legacy,
            layout: 'legacy',
            ambiguous: false,
            legacyDirectory: legacy,
            modernDirectory: modern
        };
    }

    if (preferModern && modern) {
        return {
            directory: modern,
            layout: 'modern',
            ambiguous: false,
            legacyDirectory: legacy,
            modernDirectory: modern,
            creating: true
        };
    }

    return {
        directory: legacy,
        layout: 'legacy',
        ambiguous: false,
        legacyDirectory: legacy,
        modernDirectory: modern,
        creating: true
    };
}

function listInstalledTrackingModules({
    projectRoot = null,
    frontendDir
} = {}) {

    const found = new Map();

    function scan(parent, layout) {

        if (!parent || !fs.existsSync(parent)) {
            return;
        }

        const entries = fs.readdirSync(parent, {
            withFileTypes: true
        });

        for (const entry of entries) {

            if (
                !entry.isDirectory() ||
                entry.isSymbolicLink() ||
                !/^[a-z][a-z0-9-]*$/.test(entry.name)
            ) {
                continue;
            }

            const directory = path.join(
                parent,
                entry.name
            );

            if (!hasInstallationRecord(directory)) {
                continue;
            }

            const previous = found.get(entry.name);

            if (previous && previous.layout !== layout) {
                previous.ambiguous = true;
                previous.warning =
                    'Conflicting tracking layouts detected';
                if (layout === 'modern') {
                    previous.directory = directory;
                    previous.layout = 'modern';
                }
                continue;
            }

            found.set(entry.name, {
                module: entry.name,
                directory,
                layout,
                ambiguous: false
            });
        }
    }

    if (frontendDir) {
        scan(
            path.join(frontendDir, 'aibit-integration'),
            'legacy'
        );
    }

    if (projectRoot) {
        scan(
            path.join(projectRoot, '.aibit', 'modules'),
            'modern'
        );
    }

    return [...found.values()];
}

module.exports = {
    legacyModuleDir,
    modernModuleDir,
    hasInstallationRecord,
    resolveModuleTrackingDir,
    listInstalledTrackingModules
};
