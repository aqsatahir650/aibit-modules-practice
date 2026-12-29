const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const {
    discontinuedModuleMessage
} = require('./legacy-modules');

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

function resolveSafePath(baseDir, relativePath) {

    assert(
        typeof relativePath === 'string' &&
        relativePath.length > 0,
        'Invalid relative path'
    );

    const segments = relativePath.split('/');

    assert(
        segments.every(segment =>
            segment.length > 0 &&
            segment !== '.' &&
            segment !== '..' &&
            !/[\\:\x00-\x1f]/.test(segment) &&
            !/[. ]$/.test(segment)
        ),
        `Unsafe path: ${relativePath}`
    );

    const base = path.resolve(baseDir);

    const target = path.resolve(
        base,
        ...segments
    );

    const relative = path.relative(base, target);

    assert(
        relative &&
        relative !== '..' &&
        !relative.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(relative),
        `Path escapes allowed directory: ${relativePath}`
    );

    let current = base;

    for (const segment of segments) {

        current = path.join(current, segment);

        const stat = fs.lstatSync(current);

        assert(
            !stat.isSymbolicLink(),
            `Symbolic links are not allowed: ${current}`
        );
    }

    return target;
}

function readJson(filePath) {

    assert(
        fs.lstatSync(filePath).isFile(),
        `Expected a file: ${filePath}`
    );

    return JSON.parse(
        fs.readFileSync(filePath, 'utf8')
    );
}

function hashFile(filePath) {

    return crypto
        .createHash('sha256')
        .update(fs.readFileSync(filePath))
        .digest('hex');
}

function listFiles(directory) {

    const files = [];

    function walk(current) {

        for (const entry of fs.readdirSync(
            current,
            { withFileTypes: true }
        )) {

            const fullPath = path.join(
                current,
                entry.name
            );

            assert(
                !entry.isSymbolicLink(),
                `Unexpected symbolic link: ${fullPath}`
            );

            if (entry.isDirectory()) {
                walk(fullPath);
            } else {

                assert(
                    entry.isFile(),
                    `Unsupported file: ${fullPath}`
                );

                files.push(
                    path.relative(directory, fullPath)
                        .split(path.sep)
                        .join('/')
                );
            }
        }
    }

    walk(directory);

    return files.sort();
}

function loadRegistry(registryDirectory) {

    const registryDir = path.resolve(
        registryDirectory
    );

    assert(
        fs.lstatSync(registryDir).isDirectory(),
        'Invalid registry directory'
    );

    const registry = readJson(
        resolveSafePath(
            registryDir,
            'registry.json'
        )
    );

    assert(
        registry.schemaVersion === 1,
        'Unsupported registry schema version'
    );

    assert(
        /^\d+\.\d+\.\d+$/.test(registry.version),
        'Invalid registry version'
    );

    assert(
        Array.isArray(registry.modules),
        'Invalid registry module list'
    );

    if (registry.solutions != null) {
        assert(
            Array.isArray(registry.solutions),
            'Invalid registry solution list'
        );
    }

    const seen = new Set();

    for (const entry of registry.modules) {

        assert(
            /^[a-z][a-z0-9-]*$/.test(entry.name),
            'Invalid module identifier'
        );

        assert(
            !seen.has(entry.name),
            `Duplicate module: ${entry.name}`
        );

        seen.add(entry.name);

        assert(
            entry.manifest ===
                `${entry.name}/module.json`,
            `Invalid manifest path: ${entry.name}`
        );

        assert(
            entry.inventory ===
                `${entry.name}/files.json`,
            `Invalid inventory path: ${entry.name}`
        );

        assert(
            ['preview', 'ready'].includes(entry.status),
            `Unsupported module status: ${entry.status}`
        );
    }

    const solutionSeen = new Set();

    for (const entry of registry.solutions || []) {

        assert(
            /^[a-z][a-z0-9-]*$/.test(entry.name),
            'Invalid solution identifier'
        );

        assert(
            !solutionSeen.has(entry.name),
            `Duplicate solution: ${entry.name}`
        );

        solutionSeen.add(entry.name);

        assert(
            !seen.has(entry.name),
            `Solution identifier collides with a module: ${entry.name}`
        );

        assert(
            entry.manifest ===
                `${entry.name}/solution.json`,
            `Invalid solution manifest path: ${entry.name}`
        );

        assert(
            entry.inventory ===
                `${entry.name}/files.json`,
            `Invalid solution inventory path: ${entry.name}`
        );

        assert(
            ['preview', 'ready'].includes(entry.status),
            `Unsupported solution status: ${entry.status}`
        );
    }

    return {
        directory: registryDir,
        version: registry.version,
        modules: registry.modules,
        solutions: registry.solutions || []
    };
}

function listModules(registry) {

    return registry.modules.map(entry => ({
        name: entry.name,
        title: entry.title,
        version: entry.version,
        status: entry.status,
        kind: 'module'
    }));
}

function listSolutions(registry) {

    return (registry.solutions || []).map(entry => ({
        name: entry.name,
        title: entry.title,
        version: entry.version,
        status: entry.status,
        kind: entry.kind || 'complete-business-solution'
    }));
}

function loadModule(
    registry,
    moduleName,
    { allowPreview = false } = {}
) {

    const entry = registry.modules.find(
        item => item.name === moduleName
    );

    if (!entry) {
        const discontinued = discontinuedModuleMessage(moduleName);
        assert(
            false,
            discontinued || `Module not available: ${moduleName}`
        );
    }

    assert(
        entry.status === 'ready' ||
        (allowPreview && entry.status === 'preview'),
        `Module ${moduleName} is not ready for installation`
    );

    const moduleDir = resolveSafePath(
        registry.directory,
        moduleName
    );

    const manifest = readJson(
        resolveSafePath(
            registry.directory,
            entry.manifest
        )
    );

    const inventory = readJson(
        resolveSafePath(
            registry.directory,
            entry.inventory
        )
    );

    assert(
        manifest.name === moduleName &&
        inventory.module === moduleName,
        'Module identity mismatch'
    );

    assert(
        manifest.schemaVersion === 1,
        'Unsupported module schema'
    );

    assert(
        manifest.version === entry.version &&
        inventory.version === entry.version,
        'Module version mismatch'
    );

    assert(
        inventory.algorithm === 'sha256',
        'Unsupported checksum algorithm'
    );

    assert(
        Array.isArray(inventory.files) &&
        inventory.files.length > 0,
        'Invalid module inventory'
    );

    const verifiedFiles = [];
    const seen = new Set();

    for (const file of inventory.files) {

        const normalized = file.path.toLowerCase();

        assert(
            !seen.has(normalized),
            `Duplicate file path: ${file.path}`
        );

        seen.add(normalized);

        assert(
            /^[a-f0-9]{64}$/.test(file.sha256),
            `Invalid checksum: ${file.path}`
        );

        const filePath = resolveSafePath(
            moduleDir,
            file.path
        );

        const stat = fs.lstatSync(filePath);

        assert(
            stat.isFile(),
            `Expected a regular file: ${file.path}`
        );

        assert(
            stat.size === file.size,
            `File size mismatch: ${file.path}`
        );

        assert(
            hashFile(filePath) === file.sha256,
            `Checksum mismatch: ${file.path}`
        );

        verifiedFiles.push(file.path);
    }

    const actualFiles = listFiles(moduleDir)
        .filter(file => file !== 'files.json');

    assert(
        JSON.stringify(actualFiles) ===
        JSON.stringify(verifiedFiles.sort()),
        'Registry contains missing or untracked files'
    );

    assert(
        verifiedFiles.includes('module.json'),
        'Module manifest is missing from inventory'
    );

    return {
        directory: moduleDir,
        registryVersion: registry.version,
        manifest,
        inventory
    };
}

function loadSolution(
    registry,
    solutionName,
    { allowPreview = false } = {}
) {

    const entry = (registry.solutions || []).find(
        item => item.name === solutionName
    );

    assert(
        entry,
        `Solution not available: ${solutionName}`
    );

    assert(
        entry.status === 'ready' ||
        (allowPreview && entry.status === 'preview'),
        `Solution ${solutionName} is not ready for installation`
    );

    const solutionDir = resolveSafePath(
        registry.directory,
        solutionName
    );

    const manifest = readJson(
        resolveSafePath(
            registry.directory,
            entry.manifest
        )
    );

    const inventory = readJson(
        resolveSafePath(
            registry.directory,
            entry.inventory
        )
    );

    assert(
        manifest.name === solutionName &&
        inventory.solution === solutionName,
        'Solution identity mismatch'
    );

    assert(
        manifest.version === entry.version &&
        inventory.version === entry.version,
        'Solution version mismatch'
    );

    assert(
        inventory.algorithm === 'sha256',
        'Unsupported checksum algorithm'
    );

    assert(
        Array.isArray(inventory.files) &&
        inventory.files.length > 0,
        'Invalid solution inventory'
    );

    const verifiedFiles = [];
    const seen = new Set();

    for (const file of inventory.files) {

        const normalized = file.path.toLowerCase();

        assert(
            !seen.has(normalized),
            `Duplicate file path: ${file.path}`
        );

        seen.add(normalized);

        const filePath = resolveSafePath(
            solutionDir,
            file.path
        );

        const stat = fs.lstatSync(filePath);

        assert(stat.isFile(), `Expected a regular file: ${file.path}`);
        assert(stat.size === file.size, `File size mismatch: ${file.path}`);
        assert(
            hashFile(filePath) === file.sha256,
            `Checksum mismatch: ${file.path}`
        );

        verifiedFiles.push(file.path);
    }

    const actualFiles = listFiles(solutionDir)
        .filter(file => file !== 'files.json');

    assert(
        JSON.stringify(actualFiles) ===
        JSON.stringify(verifiedFiles.sort()),
        'Registry contains missing or untracked solution files'
    );

    const catalog = readJson(
        resolveSafePath(
            registry.directory,
            `${solutionName}/${manifest.featureCatalog}`
        )
    );

    return {
        directory: solutionDir,
        registryVersion: registry.version,
        manifest,
        inventory,
        catalog
    };
}

module.exports = {
    loadRegistry,
    listModules,
    listSolutions,
    loadModule,
    loadSolution,
    hashFile,
    resolveSafePath
};