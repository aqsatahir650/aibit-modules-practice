const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const REGISTRY_DIR = path.join(ROOT, 'registry');

function readJson(filePath) {
    if (!fs.existsSync(filePath)) {
        throw new Error(`Missing file: ${filePath}`);
    }

    try {
        return JSON.parse(
            fs.readFileSync(filePath, 'utf8')
        );
    } catch (error) {
        throw new Error(
            `Invalid JSON in ${filePath}: ${error.message}`
        );
    }
}

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

function isObject(value) {
    return value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value);
}

function resolveInside(base, relativePath) {
    assert(
        typeof relativePath === 'string' &&
        relativePath.trim().length > 0,
        'A relative path is required'
    );

    assert(
        !path.isAbsolute(relativePath),
        `Absolute paths are not allowed: ${relativePath}`
    );

    const target = path.resolve(base, relativePath);
    const relative = path.relative(base, target);

    assert(
        relative &&
        relative !== '..' &&
        !relative.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(relative),
        `Path escapes its allowed directory: ${relativePath}`
    );

    return target;
}

function validateFileTree(directory) {
    assert(
        fs.existsSync(directory),
        `Missing directory: ${directory}`
    );

    const stat = fs.lstatSync(directory);

    assert(
        stat.isDirectory() && !stat.isSymbolicLink(),
        `Expected a regular directory: ${directory}`
    );

    let fileCount = 0;

    for (const entry of fs.readdirSync(directory, {
        withFileTypes: true
    })) {
        const fullPath = path.join(directory, entry.name);

        assert(
            !entry.isSymbolicLink(),
            `Symbolic links are not allowed: ${fullPath}`
        );

        assert(
            ![
                'node_modules',
                '.git',
                'dist',
                '.npmrc'
            ].includes(entry.name) &&
            !(
                entry.name.startsWith('.env') &&
                entry.name !== '.env.example'
            ),
            `Excluded file or directory: ${fullPath}`
        );

        if (entry.isDirectory()) {
            fileCount += validateFileTree(fullPath);
        } else {
            assert(
                entry.isFile(),
                `Unsupported file: ${fullPath}`
            );

            fileCount++;
        }
    }

    return fileCount;
}

function validateModule(entry) {
    assert(
        /^[a-z][a-z0-9-]*$/.test(entry.name),
        `Invalid module identifier: ${entry.name}`
    );

    const manifestPath = resolveInside(
        REGISTRY_DIR,
        entry.manifest
    );

    const moduleDir = path.dirname(manifestPath);

    assert(
        entry.manifest === `${entry.name}/module.json`,
        `Unexpected manifest location: ${entry.manifest}`
    );

    validateFileTree(moduleDir);

    const manifest = readJson(manifestPath);

    assert(
        manifest.schemaVersion === 1,
        `Unsupported schema version: ${entry.name}`
    );

    assert(
        manifest.name === entry.name,
        `Module name mismatch: ${entry.name}`
    );

    assert(
        /^\d+\.\d+\.\d+$/.test(manifest.version),
        `Invalid module version: ${entry.name}`
    );

    assert(
        manifest.distribution === 'hybrid',
        `${entry.name} must use hybrid distribution`
    );

    assert(
        isObject(manifest.compatibility),
        `Missing compatibility configuration: ${entry.name}`
    );

    assert(
        ['package', 'source'].includes(
            manifest.backend?.distribution
        ),
        `Invalid backend distribution: ${entry.name}`
    );
    
    if (manifest.backend.distribution === 'package') {
    
        assert(
            typeof manifest.backend.package === 'string' &&
            manifest.backend.package.startsWith('@aqsatahir650/'),
            `Invalid backend package: ${entry.name}`
        );
    
        assert(
            /^\d+\.\d+\.\d+$/.test(manifest.backend.version),
            `Invalid backend version: ${entry.name}`
        );
    
    } else {
    
        assert(
            manifest.backend.source === 'backend',
            `Invalid backend source: ${entry.name}`
        );
    
        assert(
            manifest.backend.destination ===
                `modules/${entry.name}`,
            `Invalid backend destination: ${entry.name}`
        );
    
        assert(
            isObject(manifest.backend.dependencies),
            `Missing backend dependencies: ${entry.name}`
        );
    
        const backendDir = resolveInside(
            moduleDir,
            manifest.backend.source
        );
    
        const backendCount =
            validateFileTree(backendDir);
    
        assert(
            backendCount > 0,
            `Empty backend source: ${entry.name}`
        );
    
        assert(
            fs.existsSync(
                path.join(backendDir, 'index.js')
            ),
            `Missing backend entry point: ${entry.name}`
        );
    
        console.log(
            `  Backend files: ${backendCount}`
        );
    }

    assert(
        manifest.frontend?.distribution === 'source',
        `Invalid frontend distribution: ${entry.name}`
    );

    assert(
        manifest.frontend.destination ===
            `src/modules/${entry.name}`,
        `Invalid frontend destination: ${entry.name}`
    );

    assert(
        isObject(manifest.frontend.dependencies),
        `Missing frontend dependencies: ${entry.name}`
    );

    assert(
        manifest.styling?.globalStyles === false,
        `Global styles are not permitted: ${entry.name}`
    );

    assert(
        manifest.migrations?.automatic === false,
        `Automatic migrations are not permitted: ${entry.name}`
    );

    const frontendDir = resolveInside(
        moduleDir,
        manifest.frontend.source
    );

    const migrationsDir = resolveInside(
        moduleDir,
        manifest.migrations.source
    );

    const templatesDir = resolveInside(
        moduleDir,
        manifest.integration.templates
    );

    const frontendCount = validateFileTree(frontendDir);
    const migrationCount = validateFileTree(migrationsDir);
    const templateCount = validateFileTree(templatesDir);

    assert(
        frontendCount > 0,
        `Empty frontend directory: ${entry.name}`
    );

    assert(
        fs.existsSync(path.join(frontendDir, 'index.js')),
        `Missing frontend entry point: ${entry.name}`
    );

    assert(
        migrationCount > 0,
        `Missing migration files: ${entry.name}`
    );

    assert(
        templateCount > 0,
        `Missing integration templates: ${entry.name}`
    );

    if (manifest.featuresManifest) {
        readJson(
            resolveInside(moduleDir, manifest.featuresManifest)
        );
    } else {
        assert(
            isObject(manifest.features),
            `Missing feature definitions: ${entry.name}`
        );
    }

    return {
        entry,
        manifest,
        moduleDir,
        frontendCount,
        migrationCount,
        templateCount
    };
}

function resolveSolutionPackageDir(manifest, target, solutionDir) {
    const bundled = path.join(solutionDir, 'apps', target.id);
    if (fs.existsSync(path.join(bundled, 'package.json'))) {
        return bundled;
    }

    if (target.packageDirectory) {
        return resolveInside(ROOT, target.packageDirectory);
    }

    const prefix = '@aqsatahir650/practice-';
    if (
        typeof target.package === 'string' &&
        target.package.startsWith(prefix)
    ) {
        return path.join(
            ROOT,
            'packages',
            target.package.slice(prefix.length)
        );
    }

    throw new Error(
        `Cannot resolve package source for ${manifest.name}:${target.id}`
    );
}

function validateSolution(entry) {
    assert(
        /^[a-z][a-z0-9-]*$/.test(entry.name),
        `Invalid solution identifier: ${entry.name}`
    );

    const manifestPath = resolveInside(
        REGISTRY_DIR,
        entry.manifest
    );

    assert(
        entry.manifest === `${entry.name}/solution.json`,
        `Unexpected solution manifest location: ${entry.manifest}`
    );

    const solutionDir = path.dirname(manifestPath);
    validateFileTree(solutionDir);

    const manifest = readJson(manifestPath);

    assert(
        manifest.schemaVersion === 1,
        `Unsupported solution schema: ${entry.name}`
    );
    assert(
        manifest.name === entry.name,
        `Solution name mismatch: ${entry.name}`
    );
    assert(
        manifest.kind === 'complete-business-solution',
        `${entry.name} must be a complete business solution`
    );
    assert(
        /^\d+\.\d+\.\d+$/.test(manifest.version),
        `Invalid solution version: ${entry.name}`
    );
    assert(
        manifest.selectiveInstallation === 'runtime-only',
        `${entry.name} must use runtime-only feature selection`
    );
    assert(
        Array.isArray(manifest.applicationTargets) &&
        manifest.applicationTargets.length > 0,
        `${entry.name} must declare application targets`
    );
    assert(
        Array.isArray(manifest.mandatoryModuleDependencies) &&
        manifest.mandatoryModuleDependencies.length === 0,
        `${entry.name} must remain independently functional`
    );

    const catalog = readJson(
        resolveInside(solutionDir, manifest.featureCatalog)
    );
    const ownership = readJson(
        resolveInside(solutionDir, manifest.featureOwnership)
    );

    assert(
        Array.isArray(catalog.features) && catalog.features.length > 0,
        `${entry.name} must declare catalog features`
    );
    if (entry.name === 'salon') {
        assert(
            catalog.features.length === 28,
            `${entry.name} must declare 28 catalog features`
        );
        assert(
            catalog.features.filter(item => item.required).length === 9,
            `${entry.name} must declare 9 required features`
        );
        assert(
            catalog.features.filter(item => !item.required).length === 19,
            `${entry.name} must declare 19 optional features`
        );
    }
    assert(
        ownership.physicalExclusionPolicy,
        `${entry.name} feature ownership is incomplete`
    );

    const targetIds = new Set();
    for (const target of manifest.applicationTargets) {
        assert(
            target && typeof target.id === 'string' && target.id.length > 0,
            `${entry.name} target id is required`
        );
        assert(
            !targetIds.has(target.id),
            `Duplicate ${entry.name} target: ${target.id}`
        );
        targetIds.add(target.id);
        const packageDir = resolveSolutionPackageDir(
            manifest,
            target,
            solutionDir
        );
        const packageJson = readJson(path.join(packageDir, 'package.json'));
        if (target.package) {
            assert(
                packageJson.name === target.package,
                `Package name mismatch for ${target.id}`
            );
        }
        if (target.packageVersion) {
            assert(
                packageJson.version === target.packageVersion,
                `Package version mismatch for ${target.id}`
            );
        }
        const fileCount = validateFileTree(packageDir);
        assert(fileCount > 0, `Empty ${entry.name} package: ${target.id}`);
        assert(
            fs.existsSync(path.join(packageDir, '.env.example')),
            `Missing .env.example in ${target.id}`
        );
        assert(
            !fs.existsSync(path.join(packageDir, '.env')),
            `Real environment file leaked into ${target.id}`
        );
        console.log(`  ${target.id} files: ${fileCount}`);
    }

    if (entry.name === 'salon') {
        const serverTarget = manifest.applicationTargets.find(
            item => item.id === 'server'
        );
        const serverDir = resolveSolutionPackageDir(
            manifest,
            serverTarget,
            solutionDir
        );
        assert(
            fs.existsSync(path.join(serverDir, 'scripts', 'bootstrap.ts')),
            'Salon server bootstrap script is missing'
        );
        const migrations = fs.readdirSync(
            path.join(serverDir, 'database', 'migrations')
        ).filter(name => name.endsWith('.ts'));
        assert(migrations.length > 0, 'Salon migrations are missing');
    }

    return {
        entry,
        manifest,
        solutionDir,
        catalog
    };
}

function validateRegistry() {
    const registry = readJson(
        path.join(REGISTRY_DIR, 'registry.json')
    );

    assert(
        registry.schemaVersion === 1,
        'Unsupported registry schema version'
    );

    assert(
        Array.isArray(registry.modules),
        'Registry modules must be an array'
    );

    if (registry.solutions != null) {
        assert(
            Array.isArray(registry.solutions),
            'Registry solutions must be an array'
        );
    }

    const validatedModules = [];
    const validatedSolutions = [];
    const seen = new Set();

    for (const entry of registry.modules) {
        assert(
            !seen.has(entry.name),
            `Duplicate module: ${entry.name}`
        );

        seen.add(entry.name);

        if (!['preview', 'ready'].includes(entry.status)) {
            console.log(
                `Skipping ${entry.name}: ${entry.status}`
            );

            continue;
        }

        const result = validateModule(entry);

        validatedModules.push(result);

        console.log(
            `Validated ${entry.name}@${result.manifest.version}`
        );

        console.log(
            `  Frontend files: ${result.frontendCount}`
        );

        console.log(
            `  Migration files: ${result.migrationCount}`
        );

        console.log(
            `  Template files: ${result.templateCount}`
        );
    }

    assert(
        validatedModules.length > 0,
        'No distributable modules found'
    );

    const solutionSeen = new Set();
    for (const entry of registry.solutions || []) {
        assert(
            !solutionSeen.has(entry.name),
            `Duplicate solution: ${entry.name}`
        );
        solutionSeen.add(entry.name);
        assert(
            !seen.has(entry.name),
            `Solution identifier collides with a module: ${entry.name}`
        );

        if (!['preview', 'ready'].includes(entry.status)) {
            console.log(
                `Skipping ${entry.name}: ${entry.status}`
            );
            continue;
        }

        const result = validateSolution(entry);
        validatedSolutions.push(result);
        console.log(
            `Validated solution ${entry.name}@${result.manifest.version}`
        );
    }

    return {
        registry,
        modules: validatedModules,
        solutions: validatedSolutions
    };
}

if (require.main === module) {
    try {
        validateRegistry();

        console.log('\nRegistry validation successful.');
    } catch (error) {
        console.error(
            '\nRegistry validation failed:',
            error.message
        );

        process.exitCode = 1;
    }
}

module.exports = {
    readJson,
    resolveInside,
    validateRegistry,
    resolveSolutionPackageDir
};