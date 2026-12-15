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

const REGISTRY_VERSION = '2.3.2';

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

function retrieveRegistry({
    archive,
    localDirectory,
    version = REGISTRY_VERSION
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
            cleanup() {}
        };
    }

    if (!/^\d+\.\d+\.\d+$/.test(version)) {

        throw new Error(
            'Registry version must be an exact version'
        );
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

        return {
            directory,
            version: registry.version,
            cleanup
        };

    } catch (error) {

        cleanup();

        throw error;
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
    withRegistry
};