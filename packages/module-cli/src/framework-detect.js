const fs = require('node:fs');
const path = require('node:path');

const IGNORED_DIR_NAMES = new Set([
    'node_modules',
    '.git',
    '.next',
    'dist',
    'build',
    'coverage',
    '.turbo',
    '.vercel',
    'out',
    '.cache'
]);

function readPackage(directory) {

    const file = path.join(directory, 'package.json');

    if (!fs.existsSync(file)) {
        return null;
    }

    try {
        return JSON.parse(
            fs.readFileSync(file, 'utf8')
        );
    } catch {
        return null;
    }
}

function hasDependency(pkg, name) {
    return Boolean(
        pkg?.dependencies?.[name] ||
        pkg?.devDependencies?.[name]
    );
}

function pathExists(file) {
    try {
        return fs.lstatSync(file).isFile() ||
            fs.lstatSync(file).isDirectory();
    } catch {
        return false;
    }
}

function detectLanguage(directory) {

    if (
        pathExists(path.join(directory, 'tsconfig.json')) ||
        hasDependency(readPackage(directory), 'typescript')
    ) {
        return 'typescript';
    }

    return 'javascript';
}

function detectNextRouter(directory) {

    const candidates = [
        {
            router: 'app',
            paths: ['app', 'src/app']
        },
        {
            router: 'pages',
            paths: ['pages', 'src/pages']
        }
    ];

    const found = [];

    for (const candidate of candidates) {

        for (const relative of candidate.paths) {

            const absolute = path.join(
                directory,
                relative
            );

            if (
                fs.existsSync(absolute) &&
                fs.lstatSync(absolute).isDirectory()
            ) {
                found.push({
                    router: candidate.router,
                    directory: absolute,
                    relative
                });
            }
        }
    }

    const app = found.find(item => item.router === 'app');
    const pages = found.find(item => item.router === 'pages');

    if (app && pages) {
        return {
            router: 'ambiguous',
            app,
            pages,
            message:
                'Both App Router and Pages Router directories exist. ' +
                'Set frontend.nextRouter to "app" or "pages" in aibit.json.'
        };
    }

    if (app) {
        return {
            router: 'app',
            ...app
        };
    }

    if (pages) {
        return {
            router: 'pages',
            ...pages
        };
    }

    return {
        router: null,
        message:
            'Next.js was detected but no app/ or pages/ directory was found.'
    };
}

function classifyFrontend(directory, pkg = null) {

    const packageJson = pkg || readPackage(directory);

    if (!packageJson) {
        return null;
    }

    const language = detectLanguage(directory);
    const hasReact = hasDependency(packageJson, 'react');
    const hasVite = hasDependency(packageJson, 'vite');
    const hasNext = hasDependency(packageJson, 'next');
    const hasVue = hasDependency(packageJson, 'vue');
    const hasAngular = hasDependency(
        packageJson,
        '@angular/core'
    );
    const hasSvelte = hasDependency(
        packageJson,
        'svelte'
    );

    if (hasNext && hasReact) {

        const nextRouter = detectNextRouter(directory);

        return {
            kind: 'frontend',
            framework: 'nextjs',
            supported: Boolean(
                nextRouter.router === 'app' ||
                nextRouter.router === 'pages'
            ),
            language,
            nextRouter,
            directory,
            reasons: ['next', 'react']
        };
    }

    if (hasVite && hasReact) {

        return {
            kind: 'frontend',
            framework: 'vite-react',
            supported: true,
            language,
            directory,
            reasons: ['vite', 'react']
        };
    }

    if (hasVue || hasAngular || hasSvelte) {

        return {
            kind: 'frontend',
            framework: hasVue
                ? 'vue'
                : hasAngular
                    ? 'angular'
                    : 'svelte',
            supported: false,
            language,
            directory,
            reasons: ['unsupported-framework']
        };
    }

    if (hasReact && !hasVite && !hasNext) {

        return {
            kind: 'frontend',
            framework: 'react-unknown',
            supported: false,
            language,
            directory,
            reasons: [
                'react-without-supported-bundler'
            ]
        };
    }

    return null;
}

function classifyBackend(directory, pkg = null) {

    const packageJson = pkg || readPackage(directory);

    if (!packageJson) {
        return null;
    }

    const language = detectLanguage(directory);
    const hasExpress = hasDependency(
        packageJson,
        'express'
    );
    const hasNest = hasDependency(
        packageJson,
        '@nestjs/core'
    );

    if (hasNest) {
        return {
            kind: 'backend',
            framework: 'nestjs',
            supported: false,
            language,
            directory,
            reasons: ['unsupported-framework']
        };
    }

    if (hasExpress) {
        return {
            kind: 'backend',
            framework: 'express',
            supported: true,
            language,
            moduleSystem:
                packageJson.type === 'module'
                    ? 'esm'
                    : 'cjs',
            directory,
            reasons: ['express']
        };
    }

    return null;
}

function classifyFastifyBackend(directory, pkg = null) {

    const packageJson = pkg || readPackage(directory);

    if (!packageJson) {
        return null;
    }

    if (!hasDependency(packageJson, 'fastify')) {
        return null;
    }

    return {
        kind: 'backend',
        framework: 'fastify',
        supported: true,
        language: detectLanguage(directory),
        moduleSystem:
            packageJson.type === 'module'
                ? 'esm'
                : 'cjs',
        directory,
        reasons: ['fastify']
    };
}

function listCandidateDirectories(root) {

    const relativeCandidates = [
        '.',
        'frontend',
        'client',
        'web',
        'app',
        'backend',
        'server',
        'api',
        'apps/web',
        'apps/api',
        'apps/frontend',
        'apps/backend',
        'apps/client',
        'apps/server',
        'packages/web',
        'packages/api',
        'packages/frontend',
        'packages/backend'
    ];

    const found = [];

    for (const relative of relativeCandidates) {

        const absolute = path.join(root, relative);

        if (!fs.existsSync(absolute)) {
            continue;
        }

        let stat;

        try {
            stat = fs.lstatSync(absolute);
        } catch {
            continue;
        }

        if (stat.isSymbolicLink() || !stat.isDirectory()) {
            continue;
        }

        const base = path.basename(absolute);

        if (IGNORED_DIR_NAMES.has(base)) {
            continue;
        }

        if (!fs.existsSync(
            path.join(absolute, 'package.json')
        )) {
            continue;
        }

        found.push({
            relative: relative === '.'
                ? '.'
                : relative.split(path.sep).join('/'),
            directory: fs.realpathSync(absolute),
            pkg: readPackage(absolute)
        });
    }

    return found;
}

function describeDetectionError(result) {

    if (result.frontendUnsupported?.length) {

        return (
            'Unsupported frontend framework detected: ' +
            result.frontendUnsupported
                .map(item =>
                    `${item.framework} (${item.relative})`
                )
                .join(', ') +
            '. Supported frontends: Vite React and Next.js.'
        );
    }

    if (result.backendUnsupported?.length) {

        return (
            'Unsupported backend framework detected: ' +
            result.backendUnsupported
                .map(item =>
                    `${item.framework} (${item.relative})`
                )
                .join(', ') +
            '. Supported backend: Express.'
        );
    }

    if (!result.frontends.length) {
        return (
            'No supported frontend found. ' +
            'Expected a Vite React or Next.js package.json under the project root ' +
            'or a common child directory (client, frontend, web, apps/web, ...).'
        );
    }

    if (result.frontends.length > 1) {
        return (
            'Multiple supported frontend applications found: ' +
            result.frontends
                .map(item => item.relative)
                .join(', ') +
            '. Specify frontend.directory in aibit.json ' +
            'or choose one interactively.'
        );
    }

    if (!result.backends.length) {
        return (
            'No supported Express backend found. ' +
            'Expected an Express package.json under the project root ' +
            'or a common child directory (server, backend, api, apps/api, ...).'
        );
    }

    if (result.backends.length > 1) {
        return (
            'Multiple supported backend applications found: ' +
            result.backends
                .map(item => item.relative)
                .join(', ') +
            '. Specify backend.directory in aibit.json ' +
            'or choose one interactively.'
        );
    }

    return 'Project structure could not be detected safely.';
}

function scanProjectStructure(root) {

    const candidates = listCandidateDirectories(root);
    const frontends = [];
    const backends = [];
    const frontendUnsupported = [];
    const backendUnsupported = [];

    for (const candidate of candidates) {

        const frontend = classifyFrontend(
            candidate.directory,
            candidate.pkg
        );

        if (frontend) {

            const entry = {
                ...frontend,
                relative: candidate.relative
            };

            if (frontend.supported) {
                frontends.push(entry);
            } else {
                frontendUnsupported.push(entry);
            }
        }

        const backend = classifyBackend(
            candidate.directory,
            candidate.pkg
        );

        if (backend) {

            const entry = {
                ...backend,
                relative: candidate.relative
            };

            if (backend.supported) {
                backends.push(entry);
            } else {
                backendUnsupported.push(entry);
            }
        }
    }

    const uniqueFrontends = [
        ...new Map(
            frontends.map(item => [
                item.directory,
                item
            ])
        ).values()
    ];

    const uniqueBackends = [
        ...new Map(
            backends.map(item => [
                item.directory,
                item
            ])
        ).values()
    ];

    return {
        root,
        frontends: uniqueFrontends,
        backends: uniqueBackends,
        frontendUnsupported,
        backendUnsupported,
        ambiguous:
            uniqueFrontends.length !== 1 ||
            uniqueBackends.length !== 1,
        unique:
            uniqueFrontends.length === 1 &&
            uniqueBackends.length === 1
    };
}

module.exports = {
    IGNORED_DIR_NAMES,
    readPackage,
    hasDependency,
    detectLanguage,
    detectNextRouter,
    classifyFrontend,
    classifyBackend,
    classifyFastifyBackend,
    listCandidateDirectories,
    scanProjectStructure,
    describeDetectionError
};
