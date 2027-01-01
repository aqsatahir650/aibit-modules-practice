#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const catalog = require('../src/catalog');

const {
    discontinuedModuleMessage
} = require('../src/legacy-modules');

const {
    validateProject,
    installPackages
} = require('../src/installer');

const {
    generateIntegration
} = require('../src/integration');

const {
    selectModules,
    selectFeatures
} = require('../src/module-selector');

const {
    detectModule
} = require('../src/project-detector');

const {
    createInstallationPlan
} = require('../src/installation-planner');

const {
    buildConfig
} = require('../src/config-builder');

function readExistingConfig(configPath) {

    if (!fs.existsSync(configPath)) {
        return {};
    }

    const config = JSON.parse(
        fs.readFileSync(configPath, 'utf8')
    );

    if (
        !config ||
        typeof config !== 'object' ||
        Array.isArray(config)
    ) {
        throw new Error(
            `Invalid configuration: ${configPath}`
        );
    }

    return config;
}

async function main() {

    const [
        command,
        ...requestedModules
    ] = process.argv.slice(2);

    if (command === 'list') {

        console.log('\nAvailable AiBit Modules:\n');

        for (const [id, item] of Object.entries(catalog)) {

            console.log(`${id} - ${item.name}`);
        }

        return;
    }

    if (command !== 'setup') {

        console.log('\nUsage:');

        console.log('aibit-practice list');

        console.log('aibit-practice setup');

        console.log('aibit-practice setup booking');

        process.exitCode = 1;

        return;
    }

    for (const id of requestedModules) {

        const discontinued = discontinuedModuleMessage(id);

        if (discontinued) {
            throw new Error(discontinued);
        }

        if (!Object.hasOwn(catalog, id)) {

            throw new Error(`Unknown module: ${id}`);
        }
    }

    const { input, confirm } =
        await import('@inquirer/prompts');

    const projectRoot = process.cwd();

    console.log('\n================================');

    console.log('     AiBit Module Installer');

    console.log('================================\n');

    // Step 1: Detect client directories

    const frontendInput = await input({

        message: 'Frontend project folder:',

        default: 'frontend'
    });

    const backendInput = await input({

        message: 'Backend project folder:',

        default: 'backend'
    });

    const frontendDir = path.resolve(
        projectRoot,
        frontendInput.trim() || 'frontend'
    );

    const backendDir = path.resolve(
        projectRoot,
        backendInput.trim() || 'backend'
    );

    validateProject(frontendDir);

    validateProject(backendDir);

    console.log('\nFrontend project detected.');

    console.log('Backend project detected.\n');

    // Step 2: Detect installed modules

    const statuses = {};

    for (const [id, definition] of Object.entries(catalog)) {

        statuses[id] = detectModule(

            definition,

            frontendDir,

            backendDir
        );
    }

    // Step 3: Select modules

    const selectedModuleIds =
        requestedModules.length > 0

            ? [...new Set(requestedModules)]

            : await selectModules(
                catalog,
                statuses
            );

    if (selectedModuleIds.length === 0) {

        console.log('No modules selected.');

        return;
    }

    // Step 4: Configure each selected module

    const configurations = [];

    for (const moduleId of selectedModuleIds) {

        const definition = catalog[moduleId];

        const moduleData =
            typeof definition.loadManifest === 'function'

                ? definition.loadManifest()

                : definition;

        console.log(
            `\nConfigure ${definition.name}\n`
        );

        const configPath = path.join(

            projectRoot,

            `${moduleId}.config.json`
        );

        const themePath = path.join(

            projectRoot,

            `${moduleId}.theme.json`
        );

        const templateDir = path.join(

            __dirname,

            '..',

            'templates',

            moduleId
        );

        if (!fs.existsSync(templateDir)) {

            throw new Error(
                `No integration instructions found for ${moduleId}`
            );
        }

        const existingConfig =
            readExistingConfig(configPath);

        const features = await selectFeatures(

            definition.name,

            moduleData.features,

            existingConfig.features || {}
        );

        const config = buildConfig(

            moduleId,

            moduleData.defaultConfig,

            features,

            existingConfig
        );

        configurations.push({

            moduleId,

            config,

            configPath,

            themePath,

            defaultTheme: moduleData.defaultTheme
        });
    }

    // Step 5: Create installation plan

    const plan = createInstallationPlan(

        catalog,

        selectedModuleIds,

        statuses
    );

    console.log('\n================================');

    console.log('       Installation Summary');

    console.log('================================\n');

    for (const module of plan.modules) {

        console.log(`\n${module.name}`);

        console.log(
            `Frontend: ${
                module.installFrontend
                    ? 'Install/update'
                    : 'Already current'
            }`
        );

        console.log(
            `Backend: ${
                module.installBackend
                    ? 'Install/update'
                    : 'Already current'
            }`
        );

        const item = configurations.find(
            entry => entry.moduleId === module.id
        );

        console.log('Enabled features:');

        for (const [id, enabled] of Object.entries(
            item.config.features
        )) {

            if (enabled) {
                console.log(`  - ${id}`);
            }
        }
    }

    console.log('\nFrontend packages:');

    console.log(
        plan.frontendPackages.length
            ? plan.frontendPackages.join('\n')
            : 'None required'
    );

    console.log('\nBackend packages:');

    console.log(
        plan.backendPackages.length
            ? plan.backendPackages.join('\n')
            : 'None required'
    );

    console.log(
        '\nExisting settings and themes will be preserved.'
    );

    console.log(
        'Selected feature flags will be updated.'
    );

    // Step 6: One final confirmation

    const proceed = await confirm({

        message: 'Proceed with installation and configuration?',

        default: false
    });

    if (!proceed) {

        console.log('\nInstallation cancelled.');

        return;
    }

    // Step 7: Check npm dependency resolution

    if (frontendDir === backendDir) {

        const packages = [...new Set([

            ...plan.frontendPackages,

            ...plan.backendPackages
        ])];

        installPackages(
            frontendDir,
            packages,
            { dryRun: true }
        );

        installPackages(
            frontendDir,
            packages
        );

    } else {

        installPackages(

            frontendDir,

            plan.frontendPackages,

            { dryRun: true }
        );

        installPackages(

            backendDir,

            plan.backendPackages,

            { dryRun: true }
        );

        // Step 8: Install grouped packages

        installPackages(

            frontendDir,

            plan.frontendPackages
        );

        installPackages(

            backendDir,

            plan.backendPackages
        );
    }

    // Step 9: Generate module configurations

    for (const item of configurations) {

        fs.writeFileSync(

            item.configPath,

            JSON.stringify(item.config, null, 2) + '\n'
        );

        console.log(

            '\nConfiguration saved:',

            item.configPath
        );

        if (
            item.defaultTheme &&
            !fs.existsSync(item.themePath)
        ) {

            fs.writeFileSync(

                item.themePath,

                JSON.stringify(
                    item.defaultTheme,
                    null,
                    2
                ) + '\n',

                { flag: 'wx' }
            );

            console.log(

                'Theme saved:',

                item.themePath
            );
        }

        generateIntegration(

            projectRoot,

            item.moduleId
        );
    }

    console.log('\n================================');

    console.log(' Selected modules installed successfully');

    console.log('================================\n');

    console.log(
        'Follow the integration instructions for each module.'
    );
}

main().catch(error => {

    if (error.name === 'ExitPromptError') {

        console.log('\nSetup cancelled.');

        process.exitCode = 130;

        return;
    }

    console.error(

        '\nSetup failed:',

        error.message
    );

    process.exitCode = 1;
});
