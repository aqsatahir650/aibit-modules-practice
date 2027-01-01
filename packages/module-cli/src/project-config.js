const fs = require('node:fs');
const path = require('node:path');

const {
    scanProjectStructure,
    describeDetectionError,
    classifyFrontend,
    classifyBackend,
    readPackage
} = require('./framework-detect');

const CONFIG_FILE = 'aibit.json';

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

function relativeToRoot(root, directory) {
    return (
        path.relative(root, directory) || '.'
    ).split(path.sep).join('/');
}

function findProjectRoot(
    currentDirectory = process.cwd()
) {

    let current = fs.realpathSync(currentDirectory);

    for (let depth = 0; depth < 4; depth++) {

        const scan = scanProjectStructure(current);

        if (
            scan.frontends.length > 0 ||
            scan.backends.length > 0 ||
            fs.existsSync(
                path.join(current, CONFIG_FILE)
            )
        ) {
            return current;
        }

        const parent = path.dirname(current);

        if (parent === current) {
            break;
        }

        current = parent;
    }

    return fs.realpathSync(currentDirectory);
}

function buildConfig(root, frontend, backend, extras = {}) {

    return {
        schemaVersion: 1,

        frontend: {
            directory: relativeToRoot(
                root,
                frontend.directory
            ),
            framework: frontend.framework,
            language: frontend.language,
            ...(frontend.nextRouter?.router
                ? {
                    nextRouter: frontend.nextRouter.router
                }
                : {}),
            ...(extras.frontend || {})
        },

        backend: {
            directory: relativeToRoot(
                root,
                backend.directory
            ),
            framework: backend.framework,
            language: backend.language,
            ...(extras.backend || {})
        },

        styling: {
            defaultMode: 'original'
        }
    };
}

function detectProjectPaths(
    currentDirectory = process.cwd(),
    {
        allowAmbiguous = false,
        allowMissingBackend = false
    } = {}
) {

    const started = fs.realpathSync(
        currentDirectory
    );

    const root = findProjectRoot(started);

    const configPath = path.join(
        root,
        CONFIG_FILE
    );

    if (fs.existsSync(configPath)) {

        const config = JSON.parse(
            fs.readFileSync(configPath, 'utf8')
        );

        if (config.schemaVersion !== 1) {
            throw new Error(
                'Unsupported AiBit configuration version'
            );
        }

        const frontendDir = resolveProjectDirectory(
            root,
            config.frontend.directory
        );

        const backendDir = resolveProjectDirectory(
            root,
            config.backend.directory
        );

        const frontend =
            classifyFrontend(frontendDir);

        const backend =
            classifyBackend(backendDir);

        if (!frontend?.supported) {
            throw new Error(
                'Configured frontend.directory is not a supported Vite React or Next.js application.'
            );
        }

        if (!backend?.supported) {
            throw new Error(
                'Configured backend.directory is not a supported Express application.'
            );
        }

        if (
            frontend.framework === 'nextjs' &&
            frontend.nextRouter?.router === 'ambiguous' &&
            !config.frontend.nextRouter
        ) {
            throw new Error(
                frontend.nextRouter.message
            );
        }

        if (
            frontend.framework === 'nextjs' &&
            config.frontend.nextRouter
        ) {
            frontend.nextRouter = {
                ...frontend.nextRouter,
                router: config.frontend.nextRouter
            };
        }

        return {
            root,
            frontendDir,
            backendDir,
            frontend,
            backend,
            config,
            existingConfig: true,
            detection: {
                unique: true,
                frontends: [frontend],
                backends: [backend]
            }
        };
    }

    const detection = scanProjectStructure(root);

    if (
        allowMissingBackend &&
        detection.frontends.length === 1 &&
        detection.backends.length === 0
    ) {
        detection.unique = true;
        detection.ambiguous = false;
        detection.skipBackend = true;
    }

    if (!detection.unique) {

        const error = new Error(
            describeDetectionError(detection)
        );

        error.code = 'AIBIT_PROJECT_AMBIGUOUS';
        error.detection = detection;

        if (!allowAmbiguous) {
            throw error;
        }

        return {
            root,
            frontendDir: null,
            backendDir: null,
            frontend: null,
            backend: null,
            config: null,
            existingConfig: false,
            detection,
            ambiguous: true,
            error
        };
    }

    const frontend = detection.frontends[0];
    const backend = detection.backends[0] || (
        detection.skipBackend
            ? {
                directory: frontend.directory,
                framework: 'external',
                language: frontend.language,
                relative: frontend.relative
            }
            : null
    );

    if (!backend) {
        throw new Error(describeDetectionError(detection));
    }

    if (
        frontend.framework === 'nextjs' &&
        frontend.nextRouter?.router === 'ambiguous'
    ) {
        throw new Error(frontend.nextRouter.message);
    }

    if (
        frontend.framework === 'nextjs' &&
        !frontend.nextRouter?.router
    ) {
        throw new Error(
            frontend.nextRouter?.message ||
            'Next.js router could not be detected.'
        );
    }

    const config = buildConfig(
        root,
        frontend,
        backend
    );

    return {
        root,
        frontendDir: frontend.directory,
        backendDir: backend.directory,
        frontend,
        backend,
        config,
        existingConfig: false,
        skipBackend: Boolean(detection.skipBackend),
        detection
    };
}

function resolveAmbiguousProject(
    detection,
    {
        frontendRelative,
        backendRelative,
        nextRouter = null
    }
) {

    const frontend = detection.frontends.find(
        item => item.relative === frontendRelative
    );

    const backend = detection.backends.find(
        item => item.relative === backendRelative
    );

    if (!frontend || !backend) {
        throw new Error(
            'Selected frontend/backend directories are not among detected candidates.'
        );
    }

    if (
        frontend.framework === 'nextjs' &&
        frontend.nextRouter?.router === 'ambiguous'
    ) {

        if (
            nextRouter !== 'app' &&
            nextRouter !== 'pages'
        ) {
            throw new Error(
                'Set nextRouter to "app" or "pages".'
            );
        }

        frontend.nextRouter = {
            ...frontend.nextRouter,
            router: nextRouter
        };
    }

    const config = buildConfig(
        detection.root,
        frontend,
        backend,
        nextRouter
            ? { frontend: { nextRouter } }
            : {}
    );

    return {
        root: detection.root,
        frontendDir: frontend.directory,
        backendDir: backend.directory,
        frontend,
        backend,
        config,
        existingConfig: false,
        detection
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
    CONFIG_FILE,
    detectProjectPaths,
    resolveAmbiguousProject,
    saveProjectConfig,
    findProjectRoot,
    resolveProjectDirectory
};
