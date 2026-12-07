
const fs = require('node:fs');
const path = require('node:path');

function readProjectPackage(directory) {

    const packagePath = path.join(
        directory,
        'package.json'
    );

    if (!fs.existsSync(packagePath)) {
        throw new Error(
            `No package.json found in ${directory}`
        );
    }

    return JSON.parse(
        fs.readFileSync(packagePath, 'utf8')
    );
}

function parsePackageSpec(packageSpec) {

    const separator = packageSpec.lastIndexOf('@');

    if (separator <= 0) {
        throw new Error(
            `Expected a versioned package: ${packageSpec}`
        );
    }

    return {
        name: packageSpec.slice(0, separator),
        version: packageSpec.slice(separator + 1)
    };
}

function findInstalledVersion(directory, packageName) {

    let current = path.resolve(directory);

    while (true) {

        const packagePath = path.join(
            current,
            'node_modules',
            packageName,
            'package.json'
        );

        if (fs.existsSync(packagePath)) {

            const data = JSON.parse(
                fs.readFileSync(packagePath, 'utf8')
            );

            return data.version;
        }

        const parent = path.dirname(current);

        if (parent === current) {
            return null;
        }

        current = parent;
    }
}

function detectPackage(directory, packageSpec) {

    const project = readProjectPackage(directory);

    const { name, version } =
        parsePackageSpec(packageSpec);

    const declaredVersion =
        project.dependencies?.[name] ||
        project.devDependencies?.[name] ||
        null;

    const installedVersion =
        findInstalledVersion(directory, name);

    return {

        name,

        targetVersion: version,

        declaredVersion,

        installedVersion,

        isCurrent:
            declaredVersion === version &&
            installedVersion === version
    };
}

function detectModule(
    moduleDefinition,
    frontendDir,
    backendDir
) {

    const frontend = detectPackage(
        frontendDir,
        moduleDefinition.packages.frontend
    );

    const backend = detectPackage(
        backendDir,
        moduleDefinition.packages.backend
    );

    let status = 'Not installed';

    if (frontend.isCurrent && backend.isCurrent) {

        status = 'Installed (current)';

    } else if (
        frontend.installedVersion ||
        backend.installedVersion ||
        frontend.declaredVersion ||
        backend.declaredVersion
    ) {

        status = 'Partially installed or different version';
    }

    return {
        frontend,
        backend,
        status
    };
}

module.exports = {
    readProjectPackage,
    parsePackageSpec,
    detectPackage,
    detectModule
};
