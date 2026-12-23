#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readCliRegistryPin() {
    const source = fs.readFileSync(
        path.join(ROOT, 'packages/module-cli/src/registry-provider.js'),
        'utf8'
    );
    const match = source.match(
        /const REGISTRY_VERSION = '(\d+\.\d+\.\d+)'/
    );

    if (!match) {
        throw new Error(
            'CLI registry pin REGISTRY_VERSION was not found'
        );
    }

    return match[1];
}

function collectVersions() {
    const pin = readCliRegistryPin();
    const registryPackage = readJson(
        path.join(ROOT, 'packages/module-registry/package.json')
    ).version;
    const sourceRegistry = readJson(
        path.join(ROOT, 'registry/registry.json')
    ).version;
    const builtRegistryFile = path.join(
        ROOT,
        'packages/module-registry/registry/registry.json'
    );
    const builtRegistry = fs.existsSync(builtRegistryFile)
        ? readJson(builtRegistryFile).version
        : null;
    const readme = fs.readFileSync(
        path.join(ROOT, 'packages/module-cli/README.md'),
        'utf8'
    );
    const readmeMatch = readme.match(
        /Default registry package version: `(\d+\.\d+\.\d+)`/
    );

    return {
        pin,
        registryPackage,
        sourceRegistry,
        builtRegistry,
        readme: readmeMatch ? readmeMatch[1] : null
    };
}

function validateCliRegistryPin() {
    const versions = collectVersions();
    const mismatches = [];

    if (versions.pin !== versions.registryPackage) {
        mismatches.push(
            `CLI pin ${versions.pin} != registry package ${versions.registryPackage}`
        );
    }

    if (versions.pin !== versions.sourceRegistry) {
        mismatches.push(
            `CLI pin ${versions.pin} != source registry ${versions.sourceRegistry}`
        );
    }

    if (
        versions.builtRegistry &&
        versions.pin !== versions.builtRegistry
    ) {
        mismatches.push(
            `CLI pin ${versions.pin} != built registry ${versions.builtRegistry}`
        );
    }

    if (versions.readme && versions.pin !== versions.readme) {
        mismatches.push(
            `CLI pin ${versions.pin} != README default ${versions.readme}`
        );
    }

    if (mismatches.length) {
        const error = new Error(
            'Registry version mismatch before packaging:\n- ' +
            mismatches.join('\n- ')
        );
        error.versions = versions;
        throw error;
    }

    return versions;
}

function main() {
    const versions = validateCliRegistryPin();
    console.log(
        `CLI registry pin ${versions.pin} matches registry package ${versions.registryPackage}`
    );
}

module.exports = {
    readCliRegistryPin,
    collectVersions,
    validateCliRegistryPin
};

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
