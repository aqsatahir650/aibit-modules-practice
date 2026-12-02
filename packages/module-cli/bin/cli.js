#!/usr/bin/env node

const readline = require('node:readline/promises');

const fs = require('node:fs');
const path = require('node:path');

const catalog = require('../src/catalog');

const {
    validateProject,
    installPackage
} = require('../src/installer');

const {
    generateIntegration
} = require('../src/integration');

async function main() {

    const [command, moduleId] = process.argv.slice(2);

    if (command === 'list') {

        console.log('\nAvailable AiBit Modules:\n');

        for (const [id, item] of Object.entries(catalog)) {

            console.log(`${id} - ${item.name}`);

        }

        return;

    }

    if (
        command !== 'setup' ||
        !Object.hasOwn(catalog, moduleId)
    ) {

        console.log('Usage:');
        console.log('aibit-practice list');
        console.log('aibit-practice setup auth');

        process.exitCode = 1;

        return;
    }

    const selectedModule = catalog[moduleId];

    const projectRoot = process.cwd();

    const rl = readline.createInterface({

        input: process.stdin,
        output: process.stdout

    });

    async function askYesNo(question) {

        while (true) {

            const answer = (

                await rl.question(question)

            ).trim().toLowerCase();

            if (answer === 'y') return true;

            if (answer === 'n') return false;

            console.log('Please enter y or n.');

        }
    }

    try {

        console.log('\n================================');
        console.log('     AiBit Module Installer');
        console.log('================================\n');

        console.log(
            `Selected module: ${selectedModule.name}`
        );

        const frontendInput = await rl.question(

            'Frontend folder (default: frontend): '

        );

        const backendInput = await rl.question(

            'Backend folder (default: backend): '

        );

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

        const features = {};

        for (
            const [name, definition]
            of Object.entries(selectedModule.features)
        ) {

            if (definition.required) {

                features[name] = true;

                console.log(
                    `${definition.label}: Enabled (Required)`
                );

            } else {

                features[name] = await askYesNo(

                    `Enable ${definition.label}? (y/n): `

                );

            }
        }

        const config = {

            module: moduleId,
            features

        };

        const configPath = path.join(

            projectRoot,
            `${moduleId}.config.json`

        );

        console.log('\nInstallation Preview:');

        console.log(selectedModule.packages.frontend);

        console.log(selectedModule.packages.backend);

        console.log('\nConfiguration:');

        console.log(
            JSON.stringify(config, null, 2)
        );

        const configExists = fs.existsSync(configPath);

        if (configExists) {

            const overwrite = await askYesNo(

                'Replace existing configuration? (y/n): '

            );

            if (!overwrite) return;

        }

        const proceed = await askYesNo(

            '\nProceed with installation? (y/n): '

        );

        if (!proceed) {

            console.log('Installation cancelled.');

            return;

        }

        installPackage(

            frontendDir,
            selectedModule.packages.frontend

        );

        installPackage(

            backendDir,
            selectedModule.packages.backend

        );

        fs.writeFileSync(

            configPath,

            JSON.stringify(config, null, 2) + '\n',

            {
                flag: configExists ? 'w' : 'wx'
            }

        );

        console.log(
            '\nConfiguration saved:',
            configPath
        );

        generateIntegration(

            projectRoot,
            moduleId

        );

        console.log(
            '\nInstallation completed successfully!'
        );

    } finally {

        rl.close();

    }

}

main().catch(error => {

    console.error(
        'Setup failed:',
        error.message
    );

    process.exitCode = 1;

});
