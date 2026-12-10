const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const {
    validateRegistry,
    readJson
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
    const { registry, modules } = validateRegistry();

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

    const backupDir = path.join(
        stagingDir,
        'previous-registry'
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

        writeJson(
            path.join(preparedDir, 'registry.json'),
            {
                ...registry,
                modules: outputModules
            }
        );

        if (fs.existsSync(OUTPUT_DIR)) {
            fs.renameSync(OUTPUT_DIR, backupDir);
        }

        try {
            fs.renameSync(preparedDir, OUTPUT_DIR);
        } catch (error) {
            if (fs.existsSync(backupDir)) {
                fs.renameSync(backupDir, OUTPUT_DIR);
            }

            throw error;
        }

        console.log('\nRegistry build successful.');
        console.log(`Output: ${OUTPUT_DIR}`);

    } finally {
        // Preserve recovery files if restoration failed.
        if (
            fs.existsSync(backupDir) &&
            !fs.existsSync(OUTPUT_DIR)
        ) {
            console.error(
                `Registry backup retained: ${backupDir}`
            );
        } else {
            fs.rmSync(stagingDir, {
                recursive: true,
                force: true
            });
        }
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