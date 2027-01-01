/**
 * Historical modules that remain detectable in client projects
 * but are no longer distributed by the current registry/CLI.
 *
 * Detection is intentionally read-only. The current CLI never
 * converts Basic Authentication files or databases to
 * auth-advanced.
 */

const DISCONTINUED_MODULES = {
    auth: {
        title: 'Basic Authentication',
        lastCli: '2.2.8',
        lastRegistry: '2.2.8'
    }
};

function isDiscontinuedModule(moduleName) {
    return Object.prototype.hasOwnProperty.call(
        DISCONTINUED_MODULES,
        moduleName
    );
}

function discontinuedModuleMessage(moduleName) {

    const info = DISCONTINUED_MODULES[moduleName];

    if (!info) {
        return null;
    }

    return (
        `The legacy ${info.title} module "${moduleName}" is no longer ` +
        'distributed in the current AiBit registry.\n\n' +
        'Existing installations are left unchanged. This CLI will not ' +
        'treat Basic Authentication as Advanced Authentication, and it ' +
        'will not convert Basic Authentication files or databases.\n\n' +
        'To continue managing an existing Basic Authentication installation, ' +
        'use a compatible historical CLI and registry, for example:\n' +
        `  npx --yes --package=@aqsatahir650/practice-module-cli@${info.lastCli} aibit\n` +
        `  registry @aqsatahir650/practice-module-registry@${info.lastRegistry}\n\n` +
        'To adopt Advanced Authentication, remove the legacy module with that ' +
        'historical toolchain, then install "auth-advanced". Do not install ' +
        'both authentication modules in one project.'
    );
}

function assertDistributedModule(moduleName) {

    const message = discontinuedModuleMessage(moduleName);

    if (message) {
        throw new Error(message);
    }
}

function installedDiscontinuedModules(installed = []) {

    return (installed || []).filter(item =>
        isDiscontinuedModule(item.module || item.name)
    );
}

function formatInstalledDiscontinuedWarning(installed = []) {

    const matches = installedDiscontinuedModules(installed);

    if (!matches.length) {
        return null;
    }

    const names = matches
        .map(item => item.module || item.name)
        .join(', ');

    return (
        `Detected legacy module installation: ${names}. ` +
        discontinuedModuleMessage(matches[0].module || matches[0].name)
    );
}

module.exports = {
    DISCONTINUED_MODULES,
    isDiscontinuedModule,
    discontinuedModuleMessage,
    assertDistributedModule,
    installedDiscontinuedModules,
    formatInstalledDiscontinuedWarning
};
