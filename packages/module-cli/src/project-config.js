const fs = require('node:fs');
const path = require('node:path');

const CONFIG_FILE = 'aibit.json';

function readPackage(directory) {

    const file = path.join(directory, 'package.json');

    if (!fs.existsSync(file)) {
        return null;
    }

    return JSON.parse(
        fs.readFileSync(file, 'utf8')
    );
}

function hasDependency(pkg, name) {

    return Boolean(
        pkg?.dependencies?.[name] ||
        pkg?.devDependencies?.[name]
    );
}

function resolveProjectDirectory(root, relative) {

    if (
        typeof relative !== 'string' ||
        !relative ||
        path.isAbsolute(relative)
    ) {
        throw new Error('Invalid project directory');
    }

    const directory = fs.realpathSync(
        path.resolve(root, relative)
    );

    const difference = path.relative(
        root,
        directory
    );

    if (
        difference === '..' ||
        difference.startsWith(`..${path.sep}`) ||
        path.isAbsolute(difference)
    ) {
        throw new Error(
            'Project directory is outside the project root'
        );
    }

    if (!readPackage(directory)) {
        throw new Error(
            `Missing package.json in ${directory}`
        );
    }

    return directory;
}

function detectProjectPaths(
    currentDirectory = process.cwd()
) {

    const root = fs.realpathSync(
        currentDirectory
    );

    const configPath = path.join(
        root,
        CONFIG_FILE
    );

    // Reuse saved project configuration.

    if (fs.existsSync(configPath)) {

        const config = JSON.parse(
            fs.readFileSync(configPath, 'utf8')
        );

        if (config.schemaVersion !== 1) {
            throw new Error(
                'Unsupported AiBit configuration version'
            );
        }

        return {
            root,

            frontendDir: resolveProjectDirectory(
                root,
                config.frontend.directory
            ),

            backendDir: resolveProjectDirectory(
                root,
                config.backend.directory
            ),

            config,

            existingConfig: true
        };
    }

    // Detect common project structures.

    const candidates = [
        '.',
        'frontend',
        'client',
        'web',
        'backend',
        'server',
        'api',
        'apps/web',
        'apps/api',
        'apps/frontend',
        'apps/backend'
    ];

    const projects = [];

    for (const candidate of candidates) {

        const directory = path.join(
            root,
            candidate
        );

        if (!fs.existsSync(
            path.join(directory, 'package.json')
        )) {
            continue;
        }

        const safeDirectory =
            resolveProjectDirectory(root, candidate);

        const pkg = readPackage(safeDirectory);

        projects.push({
            directory: safeDirectory,
            pkg
        });
    }

    const frontendCandidates = [
        ...new Set(
            projects.filter(project =>
                hasDependency(project.pkg, 'react') &&
                hasDependency(project.pkg, 'vite')
            ).map(project => project.directory)
        )
    ];

    const backendCandidates = [
        ...new Set(
            projects.filter(project =>
                hasDependency(project.pkg, 'express')
            ).map(project => project.directory)
        )
    ];

    if (frontendCandidates.length !== 1) {

        throw new Error(
            'Cannot uniquely detect frontend. ' +
            'Specify frontend.directory in aibit.json.'
        );
    }

    if (backendCandidates.length !== 1) {

        throw new Error(
            'Cannot uniquely detect backend. ' +
            'Specify backend.directory in aibit.json.'
        );
    }

    const frontendDir = frontendCandidates[0];
    const backendDir = backendCandidates[0];

    function relative(directory) {

        return (
            path.relative(root, directory) || '.'
        ).split(path.sep).join('/');
    }

    const config = {
        schemaVersion: 1,

        frontend: {
            directory: relative(frontendDir)
        },

        backend: {
            directory: relative(backendDir)
        },

        styling: {
            defaultMode: 'original'
        }
    };

    return {
        root,
        frontendDir,
        backendDir,
        config,
        existingConfig: false
    };
}

function saveProjectConfig(project) {

    const destination = path.join(
        project.root,
        CONFIG_FILE
    );

    if (project.existingConfig) {
        return destination;
    }

    fs.writeFileSync(
        destination,
        JSON.stringify(
            project.config,
            null,
            2
        ) + '\n',

        {
            encoding: 'utf8',
            flag: 'wx'
        }
    );

    return destination;
}

module.exports = {
    detectProjectPaths,
    saveProjectConfig
};