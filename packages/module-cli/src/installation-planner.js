
function createInstallationPlan(
    catalog,
    selectedModuleIds,
    statuses
) {

    const frontendPackages = new Set();
    const backendPackages = new Set();

    const modules = [];

    for (const id of selectedModuleIds) {

        const definition = catalog[id];

        if (!definition) {
            throw new Error(`Unknown module: ${id}`);
        }

        const status = statuses[id];

        const installFrontend =
            !status.frontend.isCurrent;

        const installBackend =
            !status.backend.isCurrent;

        if (installFrontend) {

            frontendPackages.add(
                definition.packages.frontend
            );
        }

        if (installBackend) {

            backendPackages.add(
                definition.packages.backend
            );
        }

        modules.push({

            id,

            name: definition.name,

            installFrontend,

            installBackend
        });
    }

    return {

        modules,

        frontendPackages: [...frontendPackages],

        backendPackages: [...backendPackages]
    };
}

module.exports = {
    createInstallationPlan
};
