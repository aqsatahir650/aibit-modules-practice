#!/usr/bin/env node

const path = require('node:path');

const {

    syncProjectLock

} = require('../src/project-lock');

const {

    planEnvironment,

    prepareEnvironment

} = require('../src/environment');

const {

    loadModule

} = require('../src/source-registry');

const {
    execFileSync
} = require('node:child_process');

const {
    detectProjectPaths,
    saveProjectConfig
} = require('../src/project-config');

const {
    retrieveRegistry
} = require('../src/registry-provider');

const {
    loadRegistry,
    listModules
} = require('../src/source-registry');

function printHelp() {

    console.log(`
AiBit Module Manager

Commands:

  init
      Detect project and save aibit.json

  doctor
      Display detected project directories

  list
      Display available modules

  setup <module>
      Preview module installation

Options:

  --apply
      Approve and perform installation

  --preview
      Allow preview modules

  --registry-file <file>
      Use a local registry package archive

  --registry-dir <directory>
      Use a local development registry

  --registry-version <version>
      Select an exact registry version
`);
}

function parseArguments(args) {

    const options = {
        apply: false,
        preview: false
    };

    const positional = [];

    for (let i = 0; i < args.length; i++) {

        const value = args[i];

        if (value === '--apply') {

            options.apply = true;

        } else if (value === '--preview') {

            options.preview = true;

        } else if ([
            '--registry-file',
            '--registry-dir',
            '--registry-version'
        ].includes(value)) {

            const next = args[++i];

            if (!next || next.startsWith('--')) {

                throw new Error(
                    `Missing value for ${value}`
                );
            }

            if (value === '--registry-file') {
                options.archive = path.resolve(next);
            }

            if (value === '--registry-dir') {
                options.localDirectory =
                    path.resolve(next);
            }

            if (value === '--registry-version') {
                options.version = next;
            }

        } else if (value.startsWith('--')) {

            throw new Error(
                `Unknown option: ${value}`
            );

        } else {

            positional.push(value);
        }
    }

    if (
        options.archive &&
        options.localDirectory
    ) {
        throw new Error(
            'Choose one registry source'
        );
    }

    return {
        command: positional[0],
        moduleName: positional[1],
        extra: positional.slice(2),
        options
    };
}

function main() {

    const args = process.argv.slice(2);

    if (
        args.length === 0 ||
        args.includes('--help') ||
        args.includes('-h')
    ) {
        printHelp();
        return;
    }

    const {
        command,
        moduleName,
        extra,
        options
    } = parseArguments(args);

    if (extra.length) {
        throw new Error('Unexpected arguments');
    }

    if (![
        'init',
        'doctor',
        'list',
        'setup'
    ].includes(command)) {

        throw new Error(
            `Unknown command: ${command}`
        );
    }

    if (command !== 'setup' && moduleName) {
        throw new Error('Unexpected module name');
    }

    if (command === 'list') {

        const provider = retrieveRegistry(options);

        try {
            const registry = loadRegistry(
                provider.directory
            );
            
            const moduleData = loadModule(
            
                registry,
            
                moduleName,
            
                {
                    allowPreview: options.preview
                }
            );
            
            const environmentProject = {
            
                backend: {
            
                    directory: project.backendDir
                }
            };
            
            const environmentPlan = planEnvironment(
            
                moduleData.manifest,
            
                environmentProject
            );
            
            console.log(
                '\nEnvironment requirements:'
            );
            
            console.table(
                environmentPlan.variables
            );

            console.table(
                listModules(
                    loadRegistry(provider.directory)
                )
            );

        } finally {

            provider.cleanup();
        }

        return;
    }

    const project = detectProjectPaths();

    console.log('\nDetected project:');

    console.table({
        frontend: project.frontendDir,
        backend: project.backendDir
    });

    if (command === 'doctor') {
        return;
    }

    if (command === 'init') {

        const config = saveProjectConfig(project);

        console.log(
            `\nProject configuration: ${config}`
        );

        return;
    }

    if (
        !moduleName ||
        !/^[a-z][a-z0-9-]*$/.test(moduleName)
    ) {

        throw new Error(
            'A valid module name is required'
        );
    }

    const provider = retrieveRegistry(options);

    try {

        const installArgs = [
            path.join(__dirname, 'hybrid.js'),
            'setup',
            moduleName,
            provider.directory,
            project.frontendDir,
            project.backendDir
        ];

        if (options.preview) {
            installArgs.push('--preview');
        }

        if (options.apply) {
            installArgs.push('--apply');
        }

        execFileSync(
            process.execPath,
            installArgs,

            {
                cwd: project.root,
                stdio: 'inherit',
                windowsHide: true
            }
        );

        if (options.apply) {

            saveProjectConfig(project);
        
            const environment = prepareEnvironment(
        
                moduleData.manifest,
        
                environmentProject
            );
        
            syncProjectLock(project);
        
            console.log(
                '\nProject lockfile synchronized.'
            );
        
            console.log(
                '\nEnvironment configuration:'
            );
        
            console.table(environment.variables);
        }

    } finally {

        provider.cleanup();
    }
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