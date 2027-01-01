const fs = require('node:fs');
const path = require('node:path');
const semver = require('semver');

function readProjectPackage(directory) {

    const file = path.join(
        directory,
        'package.json'
    );

    if (!fs.existsSync(file)) {
        throw new Error(
            `No package.json found in ${directory}`
        );
    }

    return JSON.parse(
        fs.readFileSync(file, 'utf8')
    );
}

function getDeclaredVersion(project, packageName) {

    return (
        project.dependencies?.[packageName] ||
        project.devDependencies?.[packageName] ||
        null
    );
}

function getInstalledVersion(directory, packageName) {

    let current = path.resolve(directory);

    while (true) {

        const packageFile = path.join(
            current,
            'node_modules',
            packageName,
            'package.json'
        );

        if (fs.existsSync(packageFile)) {

            const data = JSON.parse(
                fs.readFileSync(packageFile, 'utf8')
            );

            return data.version;
        }

        const parent = path.dirname(current);

        if (parent === current) {
            return null;
        }

        current = parent;
    }
}

function detectDependency(directory, packageName) {

    const project = readProjectPackage(directory);

    return {
        name: packageName,

        declaredVersion:
            getDeclaredVersion(project, packageName),

        installedVersion:
            getInstalledVersion(directory, packageName)
    };
}

function detectProject({
    frontendDir,
    backendDir
}) {

    const frontend = readProjectPackage(frontendDir);
    const backend = readProjectPackage(backendDir);

    return {

        node: process.versions.node,

        frontend: {
            directory: path.resolve(frontendDir),

            name: frontend.name,

            react:
                detectDependency(frontendDir, 'react'),

            reactDom:
                detectDependency(frontendDir, 'react-dom'),

            vite:
                detectDependency(frontendDir, 'vite'),

            next:
                detectDependency(frontendDir, 'next'),

            reactRouterDom:
                detectDependency(
                    frontendDir,
                    'react-router-dom'
                ),

            typescript:
                detectDependency(
                    frontendDir,
                    'typescript'
                ),

            tailwind:
                detectDependency(
                    frontendDir,
                    'tailwindcss'
                )
        },

        backend: {
            directory: path.resolve(backendDir),

            name: backend.name,

            express:
                detectDependency(backendDir, 'express'),

            mysql:
                detectDependency(backendDir, 'mysql'),

            mysql2:
                detectDependency(backendDir, 'mysql2')
        }
    };
}

function checkDependency(
    dependency,
    requiredRange,
    { required = true } = {}
) {
    if (!semver.validRange(requiredRange)) {
        throw new Error(
            `Invalid version range: ${requiredRange}`
        );
    }

    const {
        name,
        declaredVersion,
        installedVersion
    } = dependency;

    const result = {
        name,
        requiredRange,
        declaredVersion,
        installedVersion
    };

    // Dependency exists only transitively
    if (!declaredVersion && installedVersion) {
        const compatible =
            semver.valid(installedVersion) &&
            semver.satisfies(
                installedVersion,
                requiredRange
            );

        return {
            ...result,
            status: compatible
                ? 'transitive'
                : required ? 'missing' : 'optional',
            suggestedVersion: compatible
                ? installedVersion
                : requiredRange,
            message: compatible
                ? `${name}@${installedVersion} can be reused as a direct dependency`
                : `${name} requires a compatible direct dependency`
        };
    }

    // Dependency is completely missing
    if (!declaredVersion) {
        return {
            ...result,
            status: required ? 'missing' : 'optional',
            suggestedVersion: requiredRange,
            message: `${name} is not directly installed`
        };
    }

    // Local, Git or workspace dependency specifications
    if (!semver.validRange(declaredVersion)) {
        return {
            ...result,
            status: 'unknown',
            message: `Manual verification required for ${name}`
        };
    }

    // Declared but not installed
    if (!installedVersion) {
        const overlaps = semver.intersects(
            declaredVersion,
            requiredRange
        );

        return {
            ...result,
            status: overlaps
                ? 'not-installed'
                : 'incompatible',
            message: overlaps
                ? `Run npm install for ${name}, then check again`
                : `${name} has no compatible declared version`
        };
    }

    // Validate the actually installed version
    const validInstalled =
        semver.valid(installedVersion) &&
        semver.satisfies(
            installedVersion,
            declaredVersion
        ) &&
        semver.satisfies(
            installedVersion,
            requiredRange
        );

    if (validInstalled) {
        const fullySupported = semver.subset(
            declaredVersion,
            requiredRange
        );

        return {
            ...result,
            status: fullySupported
                ? 'compatible'
                : 'compatible-warning',
            message: fullySupported
                ? `${name}@${installedVersion} is compatible`
                : `${name}@${installedVersion} works, but future versions in the declared range may require verification`
        };
    }

    return {
        ...result,
        status: 'incompatible',
        message: `${name}@${installedVersion} requires a compatible module variant or reviewed dependency change`
    };
}

function checkNode(requiredRange) {

    const version = process.versions.node;

    const compatible = semver.satisfies(
        version,
        requiredRange
    );

    return {
        name: 'node',
        requiredRange,
        installedVersion: version,

        status: compatible
            ? 'compatible'
            : 'incompatible',

        message: compatible
            ? `Node.js ${version} is compatible`
            : `Node.js ${version} is not supported`
    };
}

function checkModuleCompatibility(
    manifest,
    project
) {

    const requirements = manifest.compatibility || {};

    const checks = [];

    if (requirements.node) {

        checks.push(
            checkNode(requirements.node)
        );
    }

    const mappings = [
        [project.frontend.react, requirements.react],

        [
            project.frontend.reactDom,
            requirements.reactDom
        ],

        [
            project.frontend.reactRouterDom,
            requirements.reactRouterDom
        ],

        [
            project.backend.express,
            project.skipBackend ? null : requirements.express
        ]
    ];

    for (const [dependency, range] of mappings) {

        if (!range) {
            continue;
        }

        checks.push(
            checkDependency(dependency, range)
        );
    }

    if (Array.isArray(requirements.frameworks) &&
        requirements.frameworks.length > 0
    ) {

        const frameworkChecks = [];

        if (requirements.frameworks.includes('vite')) {

            frameworkChecks.push({
                name: 'vite',
                ok: Boolean(
                    project.frontend.vite.declaredVersion
                ),
                message: 'Vite React frontend'
            });
        }

        if (
            requirements.frameworks.includes('nextjs') ||
            requirements.frameworks.includes('next')
        ) {

            frameworkChecks.push({
                name: 'nextjs',
                ok: Boolean(
                    project.frontend.next.declaredVersion
                ),
                message: 'Next.js frontend'
            });
        }

        const matched = frameworkChecks.some(
            item => item.ok
        );

        checks.push({
            name: 'frontend-framework',
            status: matched
                ? 'compatible'
                : 'missing',
            message: matched
                ? `Compatible frontend framework detected (${
                    frameworkChecks
                        .filter(item => item.ok)
                        .map(item => item.name)
                        .join(', ')
                })`
                : `Requires one of: ${
                    frameworkChecks
                        .map(item => item.name)
                        .join(', ')
                }`
        });
    }

    if (
        Array.isArray(requirements.languages) &&
        requirements.languages.length > 0
    ) {

        const hasTypeScript = Boolean(
            project.frontend.typescript.declaredVersion
        );

        const language = hasTypeScript
            ? 'typescript'
            : 'javascript';

        const supported = requirements.languages
            .map(item => String(item).toLowerCase())
            .includes(language);

        checks.push({
            name: 'language',
            status: supported
                ? 'compatible'
                : 'incompatible',
            message: supported
                ? `${language} is supported`
                : `${language} is not listed in module language compatibility`
        });
    }

    if (
        requirements.databases?.includes('mysql') &&
        !project.skipBackend
    ) {

        const hasDriver = [
            project.backend.mysql,
            project.backend.mysql2
        ].some(
            driver =>
                driver.declaredVersion
        );

        const canInstallDriver = Boolean(
            manifest.backend?.dependencies?.mysql2 ||
            manifest.backend?.dependencies?.mysql
        );

        checks.push({
            name: 'mysql-driver',

            status: hasDriver
                ? 'compatible'
                : canInstallDriver
                    ? 'compatible-warning'
                    : 'missing',

            message: hasDriver
                ? 'MySQL driver is available'
                : canInstallDriver
                    ? 'MySQL driver will be installed from module backend dependencies'
                    : 'An installed MySQL driver is required'
        });
    }

    const frontendDependencies = [];

    for (
        const [name, range] of Object.entries(
            manifest.frontend?.dependencies || {}
        )
    ) {

        const dependency = detectDependency(
            project.frontend.directory,
            name
        );

        frontendDependencies.push(
            checkDependency(dependency, range)
        );
    }

    const blockedStatuses = [
        'incompatible',
        'unknown',
        'missing',
        'transitive',
        'not-installed'
    ];

    const blockers = [
        ...checks.filter(
            check =>
                blockedStatuses.includes(check.status)
        ),

        ...frontendDependencies.filter(
            check =>
                [
                    'incompatible',
                    'unknown',
                    'not-installed'
                ].includes(check.status)
        )
    ];

    const missingDependencies =
    frontendDependencies.filter(
        check =>
            ['missing', 'transitive'].includes(check.status)
    );

    return {

        module: manifest.name,

        version: manifest.version,

        compatible: blockers.length === 0,

        checks,

        frontendDependencies,

        missingDependencies,

        blockers
    };
}

module.exports = {
    readProjectPackage,
    detectDependency,
    detectProject,
    checkDependency,
    checkNode,
    checkModuleCompatibility
};