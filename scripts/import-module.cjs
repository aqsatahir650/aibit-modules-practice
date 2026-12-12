const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

const REGISTRY = path.join(ROOT, 'registry');

const MODULE_NAME = process.argv[2];

const APPLY = process.argv.includes('--apply');

function readJson(file) {

    return JSON.parse(
        fs.readFileSync(file, 'utf8')
    );
}

function writeJson(file, data) {

    fs.writeFileSync(
        file,
        JSON.stringify(data, null, 4) + '\n'
    );
}

function validateSource(directory) {

    const stat = fs.lstatSync(directory);

    if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error(`Invalid source: ${directory}`);
    }

    for (const entry of fs.readdirSync(directory, {
        withFileTypes: true
    })) {

        const location = path.join(
            directory,
            entry.name
        );

        if (
            entry.isSymbolicLink() ||
            ['node_modules', '.git', 'dist', '.npmrc'].includes(
                entry.name
            ) ||
            entry.name.startsWith('.env')
        ) {

            throw new Error(
                `Unsafe source entry: ${location}`
            );
        }

        if (entry.isDirectory()) {

            validateSource(location);

        } else if (!entry.isFile()) {

            throw new Error(
                `Unsupported source entry: ${location}`
            );
        }
    }
}

function countFiles(directory) {

    let total = 0;

    for (const entry of fs.readdirSync(directory, {
        withFileTypes: true
    })) {

        if (entry.isDirectory()) {

            total += countFiles(
                path.join(directory, entry.name)
            );

        } else {

            total++;
        }
    }

    return total;
}

function main() {

    if (
        !MODULE_NAME ||
        !/^[a-z][a-z0-9-]*$/.test(MODULE_NAME)
    ) {

        throw new Error(
            'Usage: npm run module:import -- <name> [--apply]'
        );
    }

    const name = MODULE_NAME;

    const frontendPackageDir = path.join(
        ROOT,
        'packages',
        `${name}-react`
    );

    const backendPackageDir = path.join(
        ROOT,
        'packages',
        `${name}-node`
    );

    const frontendSource = path.join(
        frontendPackageDir,
        'src'
    );

    const backendSource = path.join(
        backendPackageDir,
        'src'
    );

    const moduleDirectory = path.join(
        REGISTRY,
        name
    );

    const manifestFile = path.join(
        moduleDirectory,
        'module.json'
    );

    const frontendDestination = path.join(
        moduleDirectory,
        'frontend'
    );

    const backendDestination = path.join(
        moduleDirectory,
        'backend'
    );

    const frontendPackage = readJson(
        path.join(frontendPackageDir, 'package.json')
    );

    const backendPackage = readJson(
        path.join(backendPackageDir, 'package.json')
    );

    const manifest = readJson(manifestFile);

    validateSource(frontendSource);

    validateSource(backendSource);

    const plan = {

        module: name,

        frontendFiles: countFiles(frontendSource),

        backendFiles: countFiles(backendSource),

        frontendDependencies:
            frontendPackage.dependencies || {},

        backendDependencies:
            backendPackage.dependencies || {},

        frontendPeers:
            frontendPackage.peerDependencies || {},

        backendPeers:
            backendPackage.peerDependencies || {}
    };

    console.log('\nModule import plan:');

    console.log(JSON.stringify(plan, null, 4));

    console.log('\nSource destinations:');

    console.log(frontendDestination);

    console.log(backendDestination);

    if (!APPLY) {

        console.log(
            '\nDry run completed. No files changed.'
        );

        return;
    }

    for (const destination of [
        frontendDestination,
        backendDestination
    ]) {

        if (
            fs.existsSync(destination) &&
            fs.readdirSync(destination).length > 0
        ) {

            throw new Error(
                `Existing source will not be overwritten: ${destination}`
            );
        }
    }

    const originalManifest =
        fs.readFileSync(manifestFile);

    const created = [];

    try {

        for (const [source, destination] of [

            [frontendSource, frontendDestination],

            [backendSource, backendDestination]

        ]) {

            if (fs.existsSync(destination)) {

                fs.rmdirSync(destination);
            }

            fs.mkdirSync(destination);

            created.push(destination);

            fs.cpSync(source, destination, {

                recursive: true,

                force: false,

                errorOnExist: true
            });
        }

        const backendMetadata = path.join(
            backendDestination,
            'package.json'
        );

        if (!fs.existsSync(backendMetadata)) {

            writeJson(backendMetadata, {

                private: true,

                type: backendPackage.type || 'commonjs'
            });
        }

        manifest.backend = {

            distribution: 'source',

            source: 'backend',

            destination: `modules/${name}`,

            dependencies:
                backendPackage.dependencies || {}
        };

        manifest.frontend = {

            distribution: 'source',

            source: 'frontend',

            destination: `src/modules/${name}`,

            dependencies:
                frontendPackage.dependencies || {}
        };

        writeJson(manifestFile, manifest);

        console.log(
            '\nModule source imported successfully.'
        );

        console.log(
            'Review imports, configuration and styling before enabling the module.'
        );

    } catch (error) {

        for (const directory of created.reverse()) {

            fs.rmSync(directory, {

                recursive: true,

                force: true
            });
        }

        fs.writeFileSync(
            manifestFile,
            originalManifest
        );

        throw error;
    }
}

try {

    main();

} catch (error) {

    console.error(
        '\nModule import failed:',
        error.message
    );

    process.exitCode = 1;
}