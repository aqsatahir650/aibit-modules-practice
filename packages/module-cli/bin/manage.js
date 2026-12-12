#!/usr/bin/env node

const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const {
    syncProjectLock
} = require('../src/project-lock');

const {
    planEnvironment,
    prepareEnvironment
} = require('../src/environment');

const {
    detectProjectPaths,
    saveProjectConfig
} = require('../src/project-config');

const {
    retrieveRegistry,
    REGISTRY_VERSION
} = require('../src/registry-provider');

const {
    loadRegistry,
    listModules,
    loadModule
} = require('../src/source-registry');

const {
    applyApplicationIntegration,
    planApplicationIntegration
} = require('../src/integration-engine');

const {
    planModuleUpdate,
    applyModuleUpdate,
    planRollback,
    applyRollback,
    readInstallationRecord
} = require('../src/module-update');

const {
    listMigrationFiles,
    planMigrations,
    applyMigrations
} = require('../src/migrate');

function printHelp() {

    console.log(`
AiBit Module Manager

Commands:

  list
  doctor
  installed
  init
  setup <module> [--apply] [--preview]
  diff <module>
  outdated
  update <module> [--dry-run | --apply] [--preview]
  rollback <module> [--apply]
  migrate <module> [--apply]

Registry options:

  --registry-file <file>
  --registry-dir <directory>
  --registry-version <version>

Default registry version: ${REGISTRY_VERSION}
`);
}

function parseArguments(args) {

    const options = {
        apply: false,
        preview: false,
        dryRun: false
    };

    const positional = [];

    for (let i = 0; i < args.length; i++) {

        const value = args[i];

        if (value === '--apply') {
            options.apply = true;
        } else if (value === '--preview') {
            options.preview = true;
        } else if (value === '--dry-run') {
            options.dryRun = true;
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

    if (options.archive && options.localDirectory) {
        throw new Error(
            'Choose one registry source'
        );
    }

    if (options.apply && options.dryRun) {
        throw new Error(
            'Choose either --apply or --dry-run'
        );
    }

    return {
        command: positional[0],
        moduleName: positional[1],
        extra: positional.slice(2),
        options
    };
}

function withRegistry(options, handler) {

    const provider = retrieveRegistry(options);

    try {
        return handler(
            loadRegistry(provider.directory),
            provider
        );
    } finally {
        provider.cleanup();
    }
}

function listInstalledModules(project) {

    const frontendRoot = project.frontendDir;
    const integrationDir = path.join(
        frontendRoot,
        'aibit-integration'
    );

    if (!fs.existsSync(integrationDir)) {
        return [];
    }

    return fs.readdirSync(integrationDir, {
        withFileTypes: true
    }).flatMap(entry => {

        if (
            !entry.isDirectory() ||
            entry.isSymbolicLink() ||
            !/^[a-z][a-z0-9-]*$/.test(entry.name)
        ) {
            return [];
        }

        const recordFile = path.join(
            integrationDir,
            entry.name,
            'installation.json'
        );

        if (!fs.existsSync(recordFile)) {
            return [];
        }

        const record = JSON.parse(
            fs.readFileSync(recordFile, 'utf8')
        );

        return [{
            module: record.module,
            version: record.version,
            registryVersion: record.registryVersion,
            schemaVersion: record.schemaVersion
        }];
    });
}

function runHybridSetup(
    moduleName,
    providerDirectory,
    project,
    options
) {

    const installArgs = [
        path.join(__dirname, 'hybrid.js'),
        'setup',
        moduleName,
        providerDirectory,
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
}

function createMysqlConnectionFromEnv(backendDir) {

    const envFile = path.join(backendDir, '.env');

    if (!fs.existsSync(envFile)) {
        return null;
    }

    const {
        parseEnv
    } = require('../src/environment');

    const values = parseEnv(
        fs.readFileSync(envFile, 'utf8')
    );

    const host =
        values.DB_HOST || values.MYSQL_HOST;
    const user =
        values.DB_USER || values.MYSQL_USER;
    const password =
        values.DB_PASSWORD ||
        values.MYSQL_PASSWORD ||
        '';
    const database =
        values.DB_NAME ||
        values.MYSQL_DATABASE ||
        values.MYSQL_DB;

    if (!host || !user || !database) {
        return null;
    }

    const { createRequire } = require('node:module');

    const backendRequire = createRequire(
        path.join(backendDir, 'package.json')
    );
    
    let mysql;
    
    try {
        mysql = backendRequire('mysql2');
    } catch {
        try {
            mysql = backendRequire('mysql');
        } catch {
            return null;
        }
    }

    return mysql.createConnection({
        host,
        user,
        password,
        database,
        port: Number(
            values.DB_PORT ||
            values.MYSQL_PORT ||
            3306
        ),
        multipleStatements: false
    });

    return mysql.createConnection({
        host,
        user,
        password,
        database,
        multipleStatements: false
    });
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

    const commands = [
        'init',
        'doctor',
        'list',
        'installed',
        'setup',
        'diff',
        'outdated',
        'update',
        'rollback',
        'migrate'
    ];

    if (!commands.includes(command)) {
        throw new Error(
            `Unknown command: ${command}`
        );
    }

    if (
        [
            'setup',
            'diff',
            'update',
            'rollback',
            'migrate'
        ].includes(command)
    ) {

        if (
            !moduleName ||
            !/^[a-z][a-z0-9-]*$/.test(moduleName)
        ) {
            throw new Error(
                'A valid module name is required'
            );
        }
    } else if (moduleName) {
        throw new Error('Unexpected module name');
    }

    if (command === 'list') {

        withRegistry(options, registry => {
            console.table(listModules(registry));
        });

        return;
    }

    const project = detectProjectPaths();

    console.log('\nDetected project:');
    console.table({
        frontend: project.frontendDir,
        backend: project.backendDir
    });

    if (command === 'doctor') {

        const installed = listInstalledModules(
            project
        );

        console.log('\nInstalled modules:');
        console.table(installed);

        return;
    }

    if (command === 'installed') {

        console.table(
            listInstalledModules(project)
        );

        return;
    }

    if (command === 'init') {

        const config = saveProjectConfig(project);

        console.log(
            `\nProject configuration: ${config}`
        );

        return;
    }

    if (command === 'setup') {

        withRegistry(options, (registry, provider) => {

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

            console.table(environmentPlan.variables);

            if (
                environmentPlan.missingRequired.length
            ) {

                console.log(
                    '\nMissing required database configuration:'
                );

                console.table(
                    environmentPlan.missingRequired
                );

                console.log(
                    'Configure these values in the backend .env before applying installation.'
                );
            }

            runHybridSetup(
                moduleName,
                provider.directory,
                project,
                options
            );

            if (!options.apply) {
                return;
            }

            saveProjectConfig(project);

            const environment = prepareEnvironment(
                moduleData.manifest,
                environmentProject
            );

            const integration =
                applyApplicationIntegration(
                    moduleName,
                    project,
                    { apply: true }
                );

            if (integration.blockers?.length) {

                console.log(
                    '\nAutomatic integration stopped safely:'
                );

                console.table(integration.blockers);

                console.log(
                    '\nManual integration instructions:'
                );

                for (const item of
                    integration.instructions || []
                ) {
                    console.log(`- ${item}`);
                }
            } else {

                console.log(
                    '\nApplication integration updates:'
                );

                console.table(
                    integration.changes || []
                );
            }

            syncProjectLock(project);

            console.log(
                '\nProject lockfile synchronized.'
            );

            console.log(
                '\nEnvironment configuration:'
            );

            console.table(environment.variables);

            if (
                environment.generatedSecrets?.length
            ) {
                console.log(
                    '\nGenerated secret variable names:'
                );

                console.log(
                    environment.generatedSecrets
                        .join(', ')
                );
            }
        });

        return;
    }

    if (command === 'diff') {

        const context = readInstallationRecord(
            project,
            moduleName
        );

        const changes = [];

        for (const file of context.record.files) {

            const owner = file.owner || 'frontend';
            const root = owner === 'backend'
                ? context.backendRoot
                : context.frontendRoot;

            const current = path.join(
                root,
                ...file.destination.split('/')
            );

            const baseline = path.join(
                context.integrationDir,
                ...file.baseline.split('/')
            );

            const status = !fs.existsSync(current)
                ? 'missing'
                : require('../src/source-registry')
                    .hashFile(current) ===
                    file.originalHash
                    ? 'unchanged'
                    : 'modified';

            changes.push({
                source: file.source,
                status,
                baselineExists: fs.existsSync(baseline)
            });
        }

        console.table(changes);
        return;
    }

    if (command === 'outdated') {

        withRegistry(options, registry => {

            const installed = listInstalledModules(
                project
            );

            const rows = installed.map(item => {

                let latest = null;

                try {
                    const moduleData = loadModule(
                        registry,
                        item.module,
                        { allowPreview: true }
                    );

                    latest = moduleData.manifest.version;
                } catch {
                    latest = null;
                }

                return {
                    module: item.module,
                    installed: item.version,
                    latest,
                    outdated:
                        latest &&
                        latest !== item.version
                };
            });

            console.table(rows);
        });

        return;
    }

    if (command === 'update') {

        withRegistry(options, registry => {

            const plan = planModuleUpdate(
                registry,
                moduleName,
                project,
                { preview: options.preview }
            );

            console.log('\nUpdate plan:');
            console.table(
                plan.actions.map(action => ({
                    type: action.type,
                    source:
                        action.file?.source ||
                        action.incoming?.path,
                    strategy: action.strategy || null
                }))
            );

            if (plan.conflicts.length > 0) {

                console.error('\nUpdate conflicts:');
                console.table(plan.conflicts);

                throw new Error(
                    'Update requires manual review'
                );
            }

            if (!options.apply) {
                console.log(
                    '\nDry run completed. No files changed.'
                );
                return;
            }

            const result = applyModuleUpdate(plan, {
                apply: true
            });

            syncProjectLock(project);

            console.log(
                `\nUpdate applied. Backup: ${result.backupDir}`
            );
        });

        return;
    }

    if (command === 'rollback') {

        const plan = planRollback(
            project,
            moduleName
        );

        if (plan.blockers.length > 0) {

            console.error(
                '\nRollback blocked to preserve later modifications:'
            );

            console.table(plan.blockers);

            throw new Error(
                'Rollback requires manual review'
            );
        }

        if (!options.apply) {
            console.log(
                `\nRollback ready from ${plan.backupDir}`
            );
            console.log(
                'Database migrations are not rolled back.'
            );
            return;
        }

        const result = applyRollback(plan, {
            apply: true
        });

        syncProjectLock(project);

        console.log('\nRollback restored source files.');
        console.log(result.note);
        return;
    }

    if (command === 'migrate') {

        const context = readInstallationRecord(
            project,
            moduleName
        );

        const migrationsDir = path.join(
            context.integrationDir,
            'migrations'
        );

        const files = listMigrationFiles(
            migrationsDir
        );

        console.log('\nAvailable migrations:');
        console.table(
            files.map(file => ({
                id: file.id,
                checksum: file.checksum.slice(0, 12)
            }))
        );

        const connection =
            createMysqlConnectionFromEnv(
                project.backendDir
            );

        if (!connection) {

            console.log(
                '\nNo usable MySQL configuration detected.'
            );

            console.log(
                'Configure backend database settings, then rerun with --apply.'
            );

            return;
        }

        const run = options.apply
            ? applyMigrations
            : planMigrations;

        run({
            migrationsDir,
            database: connection,
            apply: options.apply
        }).then(result => {

            connection.end();

            if (result.blockers?.length) {
                console.error('\nMigration blockers:');
                console.table(result.blockers);
                process.exitCode = 1;
                return;
            }

            console.log('\nPending migrations:');
            console.table(
                (result.pending || []).map(item => ({
                    id: item.id
                }))
            );

            if (result.failed) {
                console.error('\nMigration failed:');
                console.table(result.failed);
                process.exitCode = 1;
                return;
            }

            if (options.apply) {
                console.log('\nApplied migrations:');
                console.table(result.appliedNow || []);
            } else {
                console.log(
                    '\nDry run only. Re-run with --apply to execute pending migrations after review.'
                );
            }

        }).catch(error => {

            try {
                connection.end();
            } catch {
                // ignore close failures
            }

            console.error(
                '\nAiBit error:',
                error.message
            );

            process.exitCode = 1;
        });

        return;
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
