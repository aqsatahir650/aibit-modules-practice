const semver = require('semver');

const {
    detectDependency
} = require('./compatibility');

function resolveDependencies(manifest, project, compatibility) {

    const frontendPackages = [];
    const backendPackages = [];
    const reused = [];
    const warnings = [];
    const blockers = [...compatibility.blockers];

    for (const check of compatibility.frontendDependencies) {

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
                frontendPackages.push(
                    `${check.name}@${check.suggestedVersion || check.requiredRange}`
                );
                break;
        }
    }

    for (const check of compatibility.checks) {
        if (check.status === 'compatible-warning') {
            warnings.push(check.message);
        }
    }

    const backend = manifest.backend;

    if (backend?.distribution === 'package') {

        const dependency = detectDependency(
            project.backend.directory,
            backend.package
        );

        if (dependency.declaredVersion) {

            const declared = semver.validRange(
                dependency.declaredVersion
            );

            if (
                declared &&
                dependency.installedVersion === backend.version &&
                semver.satisfies(
                    backend.version,
                    declared
                )
            ) {
                reused.push(backend.package);

                if (dependency.declaredVersion !== backend.version) {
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

            backendPackages.push(
                `${backend.package}@${backend.version}`
            );
        }
    }

    return {
        compatible: blockers.length === 0,
        frontendPackages,
        backendPackages,
        reused,
        warnings,
        blockers
    };
}

module.exports = {
    resolveDependencies
};