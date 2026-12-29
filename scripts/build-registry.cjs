const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const {
    validateRegistry,
    readJson,
    resolveSolutionPackageDir
} = require('./validate-registry.cjs');

const ROOT = path.resolve(__dirname, '..');

const PACKAGE_DIR = path.join(
    ROOT,
    'packages',
    'module-registry'
);

const OUTPUT_DIR = path.join(
    PACKAGE_DIR,
    'registry'
);

function writeJson(filePath, data) {
    fs.writeFileSync(
        filePath,
        JSON.stringify(data, null, 2) + '\n',
        'utf8'
    );
}

function hashFile(filePath) {
    return crypto
        .createHash('sha256')
        .update(fs.readFileSync(filePath))
        .digest('hex');
}

const PACK_UNSAFE_NAMES = {
    '.gitignore': '_gitignore',
    '.npmignore': '_npmignore'
};

function renamePackUnsafeFiles(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            renamePackUnsafeFiles(fullPath);
            continue;
        }
        const safeName = PACK_UNSAFE_NAMES[entry.name];
        if (safeName) {
            fs.renameSync(fullPath, path.join(directory, safeName));
        }
    }
}

function removePackUnsafeFiles(directory) {
    if (!fs.existsSync(directory)) {
        return;
    }
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            removePackUnsafeFiles(fullPath);
            continue;
        }
        if (PACK_UNSAFE_NAMES[entry.name]) {
            fs.rmSync(fullPath, { force: true });
        }
    }
}

function createFileInventory(directory) {
    const files = [];

    function walk(currentDirectory) {
        const entries = fs.readdirSync(
            currentDirectory,
            { withFileTypes: true }
        );

        entries.sort(
            (a, b) => a.name.localeCompare(b.name)
        );

        for (const entry of entries) {
            const fullPath = path.join(
                currentDirectory,
                entry.name
            );

            if (entry.isSymbolicLink()) {
                throw new Error(
                    `Unexpected symbolic link: ${fullPath}`
                );
            }

            if (entry.isDirectory()) {
                walk(fullPath);
                continue;
            }

            if (!entry.isFile()) {
                throw new Error(
                    `Unsupported file: ${fullPath}`
                );
            }

            files.push({
                path: path
                    .relative(directory, fullPath)
                    .split(path.sep)
                    .join('/'),

                sha256: hashFile(fullPath),

                size: fs.statSync(fullPath).size
            });
        }
    }

    walk(directory);

    return files;
}

function buildRegistry() {
    const { registry, modules, solutions = [] } = validateRegistry();

    const packageJson = readJson(
        path.join(PACKAGE_DIR, 'package.json')
    );

    if (packageJson.version !== registry.version) {
        throw new Error(
            'Registry and registry package versions must match'
        );
    }

    const stagingDir = fs.mkdtempSync(
        path.join(PACKAGE_DIR, '.registry-build-')
    );

    const preparedDir = path.join(
        stagingDir,
        'prepared-registry'
    );

    fs.mkdirSync(preparedDir);

    try {
        const outputModules = [];

        for (const moduleData of modules) {
            const {
                entry,
                manifest,
                moduleDir
            } = moduleData;

            const destination = path.join(
                preparedDir,
                manifest.name
            );

            fs.cpSync(moduleDir, destination, {
                recursive: true,
                force: false,
                errorOnExist: true
            });

            const inventory = createFileInventory(
                destination
            );

            writeJson(
                path.join(destination, 'files.json'),
                {
                    module: manifest.name,
                    version: manifest.version,
                    algorithm: 'sha256',
                    files: inventory
                }
            );

            outputModules.push({
                ...entry,

                version: manifest.version,

                inventory:
                    `${manifest.name}/files.json`
            });

            console.log(
                `Prepared ${manifest.name}: ` +
                `${inventory.length} files`
            );
        }

        const outputSolutions = [];

        for (const solutionData of solutions) {
            const {
                entry,
                manifest,
                solutionDir
            } = solutionData;

            const destination = path.join(
                preparedDir,
                manifest.name
            );

            fs.cpSync(solutionDir, destination, {
                recursive: true,
                force: false,
                errorOnExist: true
            });

            const appsDir = path.join(destination, 'apps');
            fs.mkdirSync(appsDir, { recursive: true });

            for (const target of manifest.applicationTargets) {
                fs.cpSync(
                    resolveSolutionPackageDir(
                        manifest,
                        target,
                        solutionDir
                    ),
                    path.join(appsDir, target.id),
                    {
                        recursive: true,
                        force: false,
                        errorOnExist: true
                    }
                );
            }

            renamePackUnsafeFiles(destination);

            const inventory = createFileInventory(
                destination
            );

            writeJson(
                path.join(destination, 'files.json'),
                {
                    solution: manifest.name,
                    version: manifest.version,
                    algorithm: 'sha256',
                    files: inventory
                }
            );

            outputSolutions.push({
                ...entry,
                version: manifest.version,
                inventory: `${manifest.name}/files.json`
            });

            console.log(
                `Prepared solution ${manifest.name}: ` +
                `${inventory.length} files`
            );
        }

        writeJson(
            path.join(preparedDir, 'registry.json'),
            {
                ...registry,
                modules: outputModules,
                solutions: outputSolutions
            }
        );

        // Copy into the live output directory. Avoid renaming the
        // published registry tree away — concurrent tests and Windows
        // file locks otherwise race with EPERM/ENOENT failures.
        fs.mkdirSync(OUTPUT_DIR, { recursive: true });

        fs.cpSync(preparedDir, OUTPUT_DIR, {
            recursive: true,
            force: true
        });

        removePackUnsafeFiles(OUTPUT_DIR);

        fs.rmSync(preparedDir, {
            recursive: true,
            force: true
        });

        console.log('\nRegistry build successful.');
        console.log(`Output: ${OUTPUT_DIR}`);

    } finally {
        fs.rmSync(stagingDir, {
            recursive: true,
            force: true
        });
    }
}

try {
    buildRegistry();
} catch (error) {
    console.error(
        '\nRegistry build failed:',
        error.message
    );

    process.exitCode = 1;
}