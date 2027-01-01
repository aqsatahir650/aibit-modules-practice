const semver = require('semver');

const {
    detectDependency,
    checkDependency
} = require('./compatibility');

function resolveDependencies(
    manifest,
    project,
    compatibility,
    { features = null } = {}
) {

    const frontendPackages = [];
    const backendPackages = [];
    const reused = [];
    const warnings = [];
    const blockers = [...compatibility.blockers];

    const {
        normalizeFeatureDefinitions
    } = require('./feature-resolver');

    const definitions = normalizeFeatureDefinitions(
        manifest.features
    );

    if (features && definitions) {

        for (const [featureId, enabled] of Object.entries(
            features
        )) {

            if (enabled === false) {
                continue;
            }

            const definition = definitions[featureId];

            if (!definition?.npmDependencies) {
                continue;
            }

            for (const [name, range] of Object.entries(
                definition.npmDependencies
            )) {

                const target =
                    definition.npmDependenciesTarget ===
                        'backend'
                        ? backendPackages
                        : frontendPackages;

                const dependency = detectDependency(
                    definition.npmDependenciesTarget ===
                        'backend'
                        ? project.backend.directory
                        : project.frontend.directory,
                    name
                );

                const check = checkDependency(
                    dependency,
                    range
                );

                resolveCheck(
                    check,
                    target,
                    definition.npmDependenciesTarget ===
                        'backend'
                        ? 'backend'
                        : 'frontend'
                );
            }
        }
    }

    function resolveCheck(
        check,
        target,
        location
    ) {

        switch (check.status) {

            case 'compatible':

                reused.push(check.name);
                break;

            case 'compatible-warning':

                reused.push(check.name);
                warnings.push(check.message);
                break;

            case 'transitive':
            case 'missing':

                target.push(
                    `${check.name}@${check.suggestedVersion || check.requiredRange}`
                );

                break;

            default:

                blockers.push({
                    ...check,
                    location
                });

                break;
        }
    }

    for (const check of
        compatibility.frontendDependencies
    ) {

        resolveCheck(
            check,
            frontendPackages,
            'frontend'
        );
    }

    for (const check of compatibility.checks) {

        if (
            check.status === 'compatible-warning'
        ) {
            warnings.push(check.message);
        }
    }

    const backend = manifest.backend;

    if (project.skipBackend) {
        return {
            frontendPackages,
            backendPackages: [],
            reused,
            warnings,
            blockers
        };
    }

    if (backend.distribution === 'source') {

        for (const [name, range] of Object.entries(
            backend.dependencies || {}
        )) {

            const dependency = detectDependency(
                project.backend.directory,
                name
            );

            const check = checkDependency(
                dependency,
                range
            );

            resolveCheck(
                check,
                backendPackages,
                'backend'
            );
        }

    } else if (
        backend.distribution === 'package'
    ) {

        const dependency = detectDependency(
            project.backend.directory,
            backend.package
        );

        if (!dependency.declaredVersion) {

            backendPackages.push(
                `${backend.package}@${backend.version}`
            );

        } else if (
            semver.validRange(
                dependency.declaredVersion
            ) &&
            dependency.installedVersion ===
                backend.version &&
            semver.satisfies(
                backend.version,
                dependency.declaredVersion
            )
        ) {

            reused.push(backend.package);

            if (
                dependency.declaredVersion !==
                backend.version
            ) {
                warnings.push(
                    `${backend.package} is not pinned to an exact version`
                );
            }

        } else {

            blockers.push({
                name: backend.package,
                message:
                    'Existing backend version requires a reviewed update'
            });
        }

    } else {

        blockers.push({
            name: manifest.name,
            message: 'Unsupported backend distribution'
        });
    }

    const uniqueBlockers = [
        ...new Map(
            blockers.map(item => [
                `${item.name}:${item.message}`,
                item
            ])
        ).values()
    ];

    return {
        compatible: uniqueBlockers.length === 0,

        frontendPackages: [
            ...new Set(frontendPackages)
        ],

        backendPackages: [
            ...new Set(backendPackages)
        ],

        reused: [...new Set(reused)],

        warnings: [...new Set(warnings)],

        blockers: uniqueBlockers
    };
}

module.exports = {
    resolveDependencies
};