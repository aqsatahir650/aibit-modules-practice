#!/usr/bin/env node

const path = require('node:path');

const {
    loadRegistry,
    loadModule,
    listModules
} = require('../src/source-registry');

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

            destination: path.relative(
                project.frontend.directory,
                file.destination
            )
        }))
    );

    console.log('\nDependencies to install:');

    console.log({
        frontend: dependencies.frontendPackages,
        backend: dependencies.backendPackages
    });

    if (
        dependencies.blockers.length > 0 ||
        sourcePlan.conflicts.length > 0
    ) {
        console.error('\nInstallation blockers:');

        console.table(dependencies.blockers);

        console.log(sourcePlan.conflicts);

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

    if (
        dependencies.frontendPackages.length > 0 ||
        dependencies.backendPackages.length > 0
    ) {
        throw new Error(
            'Install the reviewed dependencies first, then rerun setup with --apply'
        );
    }

    const result = installSource(
        moduleData,
        project
    );

    console.log('\nSource installation successful.');

    console.log(
        `Installed files: ${result.plan.files.length}`
    );

    console.log(
        `Frontend: ${result.plan.frontendDir}`
    );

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