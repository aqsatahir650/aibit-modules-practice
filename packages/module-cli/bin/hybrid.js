#!/usr/bin/env node

const path = require('node:path');

const fs = require('node:fs');

const {
    installPackages
} = require('../src/installer');

const {
    loadRegistry,
    loadModule,
    listModules
} = require('../src/source-registry');

const {
    discontinuedModuleMessage
} = require('../src/legacy-modules');

const {
    detectProject,
    checkModuleCompatibility
} = require('../src/compatibility');

const {
    resolveDependencies
} = require('../src/dependency-resolver');

const {
    createSourcePlan,
    installSource
} = require('../src/source-installer');

function printUsage() {

    console.log(`
AiBit Hybrid Module Manager - Development Preview

Commands:

  list <registryDirectory>

  setup <module> <registryDirectory> <frontendDir> <backendDir>

Options:

  --preview   Allow preview modules
  --apply     Apply the source installation

Without --apply, setup only displays the installation plan.
`);
}

function installRequiredDependencies(
    project,
    dependencies
) {

    const targets = [
        {
            name: 'frontend',
            directory: project.frontend.directory,
            packages: dependencies.frontendPackages
        },
        {
            name: 'backend',
            directory: project.backend.directory,
            packages: dependencies.backendPackages
        }
    ].filter(target => target.packages.length > 0);

    if (targets.length === 0) {

        console.log(
            '\nAll required dependencies are already installed.'
        );

        return;
    }

    // Validate all dependency installation plans first.

    for (const target of targets) {

        console.log(
            `\nChecking ${target.name} dependencies...`
        );

        installPackages(
            target.directory,
            target.packages,
            { dryRun: true }
        );
    }

    // Preserve package configuration before installation.

    const backups = [];

    for (const directory of new Set(
        targets.map(target => target.directory)
    )) {

        for (const filename of [
            'package.json',
            'package-lock.json'
        ]) {

            const file = path.join(
                directory,
                filename
            );

            backups.push({
                file,

                existed: fs.existsSync(file),

                content: fs.existsSync(file)
                    ? fs.readFileSync(file)
                    : null
            });
        }
    }

    try {

        for (const target of targets) {

            console.log(
                `\nInstalling ${target.name} dependencies...`
            );

            installPackages(
                target.directory,
                target.packages
            );
        }

        console.log(
            '\nRequired dependencies installed successfully.'
        );

    } catch (error) {

        for (const backup of backups) {

            if (backup.existed) {

                fs.writeFileSync(
                    backup.file,
                    backup.content
                );

            } else {

                fs.rmSync(backup.file, {
                    force: true
                });
            }
        }

        console.error(
            '\nPackage configuration files restored.'
        );

        console.error(
            'Run npm ci in the affected projects to restore node_modules from their original lockfiles.'
        );

        throw error;
    }
}

function main() {

    const args = process.argv.slice(2);

    const command = args[0];

    if (!command || command === '--help') {
        printUsage();
        return;
    }

    if (command === 'list') {

        if (!args[1]) {
            throw new Error(
                'Registry directory is required'
            );
        }

        const registry = loadRegistry(
            args[1]
        );

        console.table(
            listModules(registry)
        );

        return;
    }

    if (command !== 'setup') {
        throw new Error(
            `Unknown command: ${command}`
        );
    }

    const [
        ,
        moduleName,
        registryDirectory,
        frontendDir,
        backendDir,
        ...flags
    ] = args;

    if (
        !moduleName ||
        !registryDirectory ||
        !frontendDir ||
        !backendDir
    ) {
        printUsage();

        throw new Error(
            'Missing setup arguments'
        );
    }

    if (
        flags.some(flag =>
            !['--preview', '--apply'].includes(flag)
        )
    ) {
        throw new Error(
            'Unknown setup option'
        );
    }

    const discontinued = discontinuedModuleMessage(moduleName);

    if (discontinued) {
        throw new Error(discontinued);
    }

    const registry = loadRegistry(
        registryDirectory
    );

    const moduleData = loadModule(
        registry,
        moduleName,
        {
            allowPreview:
                flags.includes('--preview')
        }
    );

    const project = detectProject({
        frontendDir,
        backendDir
    });

    const compatibility =
        checkModuleCompatibility(
            moduleData.manifest,
            project
        );

    const dependencies = resolveDependencies(
        moduleData.manifest,
        project,
        compatibility
    );

    const sourcePlan = createSourcePlan(
        moduleData,
        project
    );

    console.log('\nAiBit Hybrid Installation');

    console.log(
        `Module: ${moduleName}@${moduleData.manifest.version}`
    );

    console.log('\nTechnology checks:');

    console.table(compatibility.checks);

    console.log('\nFrontend dependencies:');

    console.table(
        compatibility.frontendDependencies
    );

    console.log('\nDependencies to reuse:');

    console.log(dependencies.reused);

    console.log('\nWarnings:');

    console.log(dependencies.warnings);

    console.log('\nFiles to install:');

    console.table(
        sourcePlan.files.map(file => ({
            source: file.source,
            owner: file.owner,

            destination: file.relativeDestination
        }))
    );

    console.log('\nDependencies to install:');

    console.log({
        frontend: dependencies.frontendPackages,
        backend: dependencies.backendPackages
    });

    const moduleConflicts = require('../src/module-conflicts')
        .collectModuleConflictBlockers(
            moduleData.manifest,
            null,
            { frontendDir, backendDir }
        );

    if (
        dependencies.blockers.length > 0 ||
        sourcePlan.conflicts.length > 0 ||
        moduleConflicts.blockers.length > 0
    ) {
        console.error('\nInstallation blockers:');

        console.table(dependencies.blockers);

        console.log(sourcePlan.conflicts);

        console.table(moduleConflicts.blockers);

        throw new Error(
            'Installation cannot proceed safely'
        );
    }

    if (!flags.includes('--apply')) {

        console.log(
            '\nDry run completed. No client files changed.'
        );

        return;
    }

    installRequiredDependencies(
        project,
        dependencies
    );
    
    // Detect the project again after npm installation.
    
    const updatedProject = detectProject({
        frontendDir,
        backendDir
    });
    
    const updatedCompatibility =
        checkModuleCompatibility(
            moduleData.manifest,
            updatedProject
        );
    
    const updatedDependencies =
        resolveDependencies(
            moduleData.manifest,
            updatedProject,
            updatedCompatibility
        );
    
    if (
        !updatedDependencies.compatible ||
        updatedDependencies.frontendPackages.length > 0 ||
        updatedDependencies.backendPackages.length > 0
    ) {
        console.table(
            updatedDependencies.blockers
        );
    
        throw new Error(
            'Dependency verification failed after installation'
        );
    }

    const result = installSource(
        moduleData,
        updatedProject
    );

    console.log('\nSource installation successful.');

    console.log(
        `Installed files: ${result.plan.files.length}`
    );

    console.log(
        `Frontend: ${result.plan.frontendDir}`
    );
    if (result.plan.backendDir) {

        console.log(
            `Backend: ${result.plan.backendDir}`
        );
    }

    console.log(
        `Integration files: ${result.plan.integrationDir}`
    );

    console.log(
        '\nFollow the generated integration templates.'
    );

    console.log(
        'Review database migrations before applying them.'
    );
}

try {
    main();
} catch (error) {
    console.error(
        '\nAiBit error:',
        error.message
    );

    process.exitCode = 1;
}