const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
    execFileSync
} = require('node:child_process');

const {
    loadRegistry
} = require('./source-registry');

const REGISTRY_PACKAGE =
    '@aqsatahir650/practice-module-registry';

const REGISTRY_VERSION = '2.5.4';

function runNpm(args, directory) {

    const possibleNpmPaths = [
        process.env.npm_execpath,

        path.join(
            path.dirname(process.execPath),
            'node_modules/npm/bin/npm-cli.js'
        )
    ].filter(Boolean);

    const npmCli = possibleNpmPaths.find(file =>
        fs.existsSync(file) &&
        /npm-cli\.js$/i.test(file)
    );

    const options = {
        cwd: directory,
        stdio: 'inherit',
        windowsHide: true
    };

    if (npmCli) {

        execFileSync(
            process.execPath,
            [npmCli, ...args],
            options
        );

        return;
    }

    if (process.platform === 'win32') {

        throw new Error(
            'Cannot locate npm-cli.js. ' +
            'Run the CLI through npm or npx.'
        );
    }

    execFileSync(
        'npm',
        args,
        options
    );
}

function registryCacheRoot(version) {

    return path.join(
        os.homedir(),
        '.aibit',
        'cache',
        'registries',
        version
    );
}

function readCachedRegistry(version) {

    const cacheRoot = registryCacheRoot(version);
    const packageFile = path.join(
        cacheRoot,
        'package.json'
    );
    const directory = path.join(
        cacheRoot,
        'registry'
    );

    if (
        !fs.existsSync(packageFile) ||
        !fs.existsSync(
            path.join(directory, 'registry.json')
        )
    ) {
        return null;
    }

    const packageInfo = JSON.parse(
        fs.readFileSync(packageFile, 'utf8')
    );

    if (
        packageInfo.name !== REGISTRY_PACKAGE ||
        packageInfo.version !== version
    ) {
        return null;
    }

    const registry = loadRegistry(directory);

    if (registry.version !== version) {
        return null;
    }

    if (packageInfo.version !== registry.version) {
        return null;
    }

    return {
        directory,
        version: registry.version,
        cached: true,
        cleanup() {}
    };
}

function writeRegistryCache(version, packageDirectory) {

    const cacheRoot = registryCacheRoot(version);
    const staging = `${cacheRoot}.staging-${process.pid}`;

    fs.rmSync(staging, {
        recursive: true,
        force: true
    });

    fs.mkdirSync(staging, { recursive: true });

    fs.cpSync(
        packageDirectory,
        staging,
        { recursive: true }
    );

    fs.rmSync(cacheRoot, {
        recursive: true,
        force: true
    });

    fs.renameSync(staging, cacheRoot);

    return path.join(cacheRoot, 'registry');
}

function retrieveRegistry({
    archive,
    localDirectory,
    version = REGISTRY_VERSION,
    forceRefresh = false
} = {}) {

    // Local registry directory for development.

    if (localDirectory) {

        const directory = fs.realpathSync(
            localDirectory
        );

        const registry = loadRegistry(directory);

        return {
            directory,
            version: registry.version,
            cached: false,
            cleanup() {}
        };
    }

    if (!/^\d+\.\d+\.\d+$/.test(version)) {

        throw new Error(
            'Registry version must be an exact version'
        );
    }

    if (!archive && !forceRefresh) {

        const cached = readCachedRegistry(version);

        if (cached) {
            if (cached.version !== version) {
                throw new Error(
                    `Cached registry version ${cached.version} does not match required version ${version}`
                );
            }

            console.log(
                `\nUsing cached module registry ${version}.`
            );
            return cached;
        }
    }

    const temporaryDirectory =
        fs.mkdtempSync(
            path.join(os.tmpdir(), 'aibit-registry-')
        );

    function cleanup() {

        fs.rmSync(temporaryDirectory, {
            recursive: true,
            force: true
        });
    }

    try {

        const specification = archive

            ? fs.realpathSync(archive)

            : `${REGISTRY_PACKAGE}@${version}`;

        fs.writeFileSync(
            path.join(
                temporaryDirectory,
                'package.json'
            ),

            JSON.stringify({
                name: 'aibit-registry-cache',
                version: '1.0.0',
                private: true
            })
        );

        console.log(
            '\nRetrieving module registry...'
        );

        runNpm([
            'install',
            '--no-save',
            '--package-lock=false',
            '--ignore-scripts',
            '--no-audit',
            '--no-fund',
            '--workspaces=false',
            specification
        ], temporaryDirectory);

        const packageDirectory = path.join(
            temporaryDirectory,
            'node_modules',
            REGISTRY_PACKAGE
        );

        const packageInfo = JSON.parse(
            fs.readFileSync(
                path.join(
                    packageDirectory,
                    'package.json'
                ),
                'utf8'
            )
        );

        if (
            packageInfo.name !== REGISTRY_PACKAGE ||
            packageInfo.version !== version
        ) {

            throw new Error(
                'Unexpected registry package identity or version'
            );
        }

        const directory = path.join(
            packageDirectory,
            'registry'
        );

        const registry = loadRegistry(directory);

        if (registry.version !== packageInfo.version) {

            throw new Error(
                'Registry metadata version mismatch'
            );
        }

        if (!archive) {

            const cachedDirectory = writeRegistryCache(
                version,
                packageDirectory
            );

            cleanup();

            return {
                directory: cachedDirectory,
                version: registry.version,
                cached: false,
                cleanup() {}
            };
        }

        return {
            directory,
            version: registry.version,
            cached: false,
            cleanup
        };

    } catch (error) {

        cleanup();

        const detail =
            error?.message ||
            String(error);

        throw new Error(
            `Module registry ${version} is unavailable ` +
            `(${REGISTRY_PACKAGE}@${version}). ` +
            'Use --registry-dir <path>, --registry-file <archive>, ' +
            'or --registry-version <published-version>. ' +
            `Details: ${detail}`
        );
    }
}

async function withRegistry(options, handler) {

    const provider = retrieveRegistry(options);

    try {
        // Await so temporary registry cleanup cannot run while an
        // async interactive/planning handler is still using sources.
        return await handler(
            loadRegistry(provider.directory),
            provider
        );
    } finally {
        provider.cleanup();
    }
}

module.exports = {
    REGISTRY_PACKAGE,
    REGISTRY_VERSION,
    retrieveRegistry,
    withRegistry,
    registryCacheRoot,
    readCachedRegistry
};
