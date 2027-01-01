#!/usr/bin/env node

const path = require('node:path');
const fs = require('node:fs');

const {
    syncProjectLock
} = require('../src/project-lock');

const {
    detectProjectPaths,
    resolveAmbiguousProject,
    saveProjectConfig
} = require('../src/project-config');

const {
    retrieveRegistry,
    withRegistry,
    REGISTRY_VERSION
} = require('../src/registry-provider');

const {
    listModules,
    loadModule
} = require('../src/source-registry');

const {
    discontinuedModuleMessage,
    formatInstalledDiscontinuedWarning
} = require('../src/legacy-modules');

const {
    planModuleUpdate,
    applyModuleUpdate,
    planRollback,
    applyRollback,
    readInstallationRecord,
    restoreMissingManagedFiles
} = require('../src/module-update');

const {
    listMigrationFiles,
    planMigrations,
    applyMigrations
} = require('../src/migrate');

const {
    planMultiModuleInstallation
} = require('../src/multi-module-planner');

const {
    installRequiredDependencies,
    applySingleModuleSetup,
    repairModuleIntegration,
    applyFeatureConfiguration
} = require('../src/setup-runner');

const {
    isInteractiveTerminal,
    runInteractiveSelection,
    promptOptionalFeatures
} = require('../src/interactive-workflow');

    const {
        resolveFeatures,
        parseFeaturesOption,
        mergeFeatureSelections,
        defaultFeatureSelections
    } = require('../src/feature-resolver');

    const {
        resolvePresetKey,
        mergePresetSelections
    } = require('../src/booking-presets');

    const {
        detectProject
    } = require('../src/compatibility');

const {
    collectEarlyIncompatibilityBlockers,
    findInstalledModules
} = require('../src/module-conflicts');

function printHelp() {

    console.log(`
AiBit Module Manager

Usage:

  aibit
  aibit list
  aibit doctor
  aibit installed
  aibit init
  aibit setup <module|solution> [module...] [--apply] [--preview]
      [--targets web,admin,server]
      [--web-directory <path>] [--admin-directory <path>]
      [--server-directory <path>] [--backend-url <url>]
      [--features <spec>] [--accept-feature-defaults]
      [--preset <key>]
      [--approve-deps] [--approve-deps=<plan-id>]
      [--replace-invalid-secrets] [--verbose]
      [--install-admin] [--admin-directory <path>]
      [--email-provider smtp|webhook|test]
      [--captcha-provider turnstile|recaptcha|test]
  aibit integrate <module> [--apply]
  aibit diff <module>
  aibit outdated
  aibit update <module> [--dry-run | --apply] [--preview] [--verbose]
  aibit update <module> --status
  aibit update <module> --resolve <file>
  aibit update <module> --continue
  aibit update <module> --abort
  aibit repair <module> [--apply] [--verbose]
  aibit rollback <module> [--apply]
  aibit migrate <module> [--apply] [--table-prefix <prefix>]
  aibit feature list <product-id>
  aibit feature enable <module> <feature> [--apply]
  aibit feature disable <module> <feature> [--apply]
  aibit setup salon [--apply] [--targets web,admin,server]
  aibit feature enable salon <feature> [--apply]
  aibit feature disable salon <feature> [--apply]
  aibit migrate salon [--apply]
  aibit update salon [--apply]
  aibit repair salon [--apply]

Feature selection:

  Interactive terminals prompt for optional features unless
  --features or --accept-feature-defaults is supplied.
  Required features stay enabled and cannot be deselected.

  --features signup=false
  --features auth:signup=false
  --features auth:signup=false,module-b:foo=true
  --accept-feature-defaults

  Non-interactive/CI runs never hang on feature prompts.
  Without --features they use registry defaults (and print a
  notice) unless --accept-feature-defaults is set.

Dependency safety:

  Missing compatible packages install automatically.
  Downgrades, range changes, and framework majors require
  approval. --apply alone does not authorize those changes.

  Interactive terminals can approve a proposed resolution.
  Non-interactive runs need --approve-deps or
  --approve-deps=<plan-id> for the printed resolution plan.

  Never uses --force, --legacy-peer-deps, or arbitrary overrides.

Interactive mode:

  Running aibit with no arguments in a terminal launches
  searchable module selection, feature selection, planning,
  confirmation, and installation.

  aibit setup <module> --apply in a TTY skips module selection
  but still prompts for optional features unless feature
  options were provided explicitly.

Registry options:

  --registry-file <file>
  --registry-dir <directory>
  --registry-version <version>
  --preview

Default registry version: ${REGISTRY_VERSION}
`);
}

function parseArguments(args) {

    const options = {
        apply: false,
        preview: false,
        dryRun: false,
        approveDeps: false,
        approvePlanId: null,
        verbose: false,
        acceptFeatureDefaults: false,
        featuresExplicit: false,
        featureSelections: {},
        featureSpecs: [],
        username: null,
        passwordEnv: null,
        role: 'customer',
        approvedDependencyPlanIds: [],
        replaceInvalidSecrets: false,
        status: false,
        continueUpdate: false,
        abortUpdate: false,
        resolvePath: null,
        tablePrefix: null,
        installAdmin: false,
        adminDirectory: null,
        emailProvider: null,
        captchaProvider: null,
        skipInstall: false,
        targets: null,
        webDirectory: null,
        serverDirectory: null,
        backendUrl: null,
        mysqlDatabase: null,
        preset: null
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
        } else if (value === '--verbose') {
            options.verbose = true;
        } else if (value === '--install-admin') {
            options.installAdmin = true;
        } else if (
            value === '--table-prefix' ||
            value.startsWith('--table-prefix=') ||
            value === '--admin-directory' ||
            value.startsWith('--admin-directory=')
        ) {

            const flag = value.startsWith('--table-prefix')
                ? '--table-prefix'
                : '--admin-directory';

            let raw = null;

            if (value.startsWith(`${flag}=`)) {
                raw = value.slice(flag.length + 1);
            } else {
                raw = args[++i];
            }

            // `--table-prefix=` (empty) explicitly means no prefix.
            if (
                raw == null ||
                String(raw).startsWith('--') ||
                (flag === '--admin-directory' && !raw)
            ) {
                throw new Error(`Missing value for ${flag}`);
            }

            if (flag === '--table-prefix') {
                options.tablePrefix = String(raw);
            } else {
                options.adminDirectory = path.resolve(raw);
            }

        } else if (value === '--status') {
            options.status = true;
        } else if (value === '--continue') {
            options.continueUpdate = true;
        } else if (value === '--abort') {
            options.abortUpdate = true;
        } else if (
            value === '--resolve' ||
            value.startsWith('--resolve=')
        ) {

            let resolvePath = null;

            if (value.startsWith('--resolve=')) {
                resolvePath = value.slice(
                    '--resolve='.length
                );
            } else {
                resolvePath = args[++i];
            }

            if (
                !resolvePath ||
                String(resolvePath).startsWith('--')
            ) {
                throw new Error(
                    'Missing value for --resolve'
                );
            }

            options.resolvePath = resolvePath;

        } else if (
            value === '--email-provider' ||
            value.startsWith('--email-provider=')
        ) {

            let provider = null;

            if (value.startsWith('--email-provider=')) {
                provider = value.slice('--email-provider='.length);
            } else {
                provider = args[++i];
            }

            if (!provider || String(provider).startsWith('--')) {
                throw new Error('Missing value for --email-provider');
            }

            options.emailProvider = String(provider);

        } else if (
            value === '--captcha-provider' ||
            value.startsWith('--captcha-provider=')
        ) {

            let provider = null;

            if (value.startsWith('--captcha-provider=')) {
                provider = value.slice('--captcha-provider='.length);
            } else {
                provider = args[++i];
            }

            if (!provider || String(provider).startsWith('--')) {
                throw new Error('Missing value for --captcha-provider');
            }

            options.captchaProvider = String(provider);

        } else if (
            value === '--targets' ||
            value.startsWith('--targets=') ||
            value === '--web-directory' ||
            value.startsWith('--web-directory=') ||
            value === '--server-directory' ||
            value.startsWith('--server-directory=') ||
            value === '--backend-url' ||
            value.startsWith('--backend-url=') ||
            value === '--mysql-database' ||
            value.startsWith('--mysql-database=') ||
            value === '--preset' ||
            value.startsWith('--preset=')
        ) {

            const flag = value.split('=')[0];
            let raw = null;

            if (value.startsWith(`${flag}=`)) {
                raw = value.slice(flag.length + 1);
            } else {
                raw = args[++i];
            }

            if (!raw || String(raw).startsWith('--')) {
                throw new Error(`Missing value for ${flag}`);
            }

            if (flag === '--targets') {
                options.targets = String(raw)
                    .split(',')
                    .map(item => item.trim())
                    .filter(Boolean);
            } else if (flag === '--web-directory') {
                options.webDirectory = raw;
            } else if (flag === '--server-directory') {
                options.serverDirectory = raw;
            } else if (flag === '--backend-url') {
                options.backendUrl = raw;
            } else if (flag === '--mysql-database') {
                options.mysqlDatabase = raw;
            } else if (flag === '--preset') {
                options.preset = raw;
            }

        } else if (value === '--skip-install') {
            options.skipInstall = true;
        } else if (value === '--accept-feature-defaults') {
            options.acceptFeatureDefaults = true;
            options.featuresExplicit = true;
        } else if (value === '--replace-invalid-secrets') {
            options.replaceInvalidSecrets = true;
        } else if (value === '--approve-deps') {
            options.approveDeps = true;
        } else if (value.startsWith('--approve-deps=')) {

            const planId = value.slice(
                '--approve-deps='.length
            );

            if (!planId) {
                throw new Error(
                    'Missing value for --approve-deps'
                );
            }

            options.approveDeps = planId;
            options.approvePlanId = planId;

        } else if (
            value === '--username' ||
            value.startsWith('--username=')
        ) {

            let username = null;

            if (value.startsWith('--username=')) {
                username = value.slice('--username='.length);
            } else {
                username = args[++i];
            }

            if (!username || String(username).startsWith('--')) {
                throw new Error(
                    'Missing value for --username'
                );
            }

            options.username = username;

        } else if (
            value === '--password-env' ||
            value.startsWith('--password-env=')
        ) {

            let envName = null;

            if (value.startsWith('--password-env=')) {
                envName = value.slice(
                    '--password-env='.length
                );
            } else {
                envName = args[++i];
            }

            if (!envName || String(envName).startsWith('--')) {
                throw new Error(
                    'Missing value for --password-env'
                );
            }

            options.passwordEnv = envName;

        } else if (
            value === '--role' ||
            value.startsWith('--role=')
        ) {

            let role = null;

            if (value.startsWith('--role=')) {
                role = value.slice('--role='.length);
            } else {
                role = args[++i];
            }

            if (!role || String(role).startsWith('--')) {
                throw new Error(
                    'Missing value for --role'
                );
            }

            options.role = role;

        } else if (
            value === '--features' ||
            value.startsWith('--features=')
        ) {

            let spec = null;

            if (value.startsWith('--features=')) {
                spec = value.slice('--features='.length);
            } else {
                spec = args[++i];
            }

            if (!spec || String(spec).startsWith('--')) {
                throw new Error(
                    'Missing value for --features'
                );
            }

            options.featureSpecs.push(spec);
            options.featuresExplicit = true;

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

    const moduleNames = positional.slice(1);

    if (options.featureSpecs.length) {
        options.featureSpec = options.featureSpecs.join(',');
        const dottedSolutionFeature = options.featureSpecs.some(spec =>
            String(spec).split(',').some(part => part.includes('.'))
        );
        if (!dottedSolutionFeature) {
            options.featureSelections = mergeFeatureSelections(
                ...options.featureSpecs.map(spec =>
                    parseFeaturesOption(spec, moduleNames)
                )
            );
        }
    }

    return {
        command: positional[0],
        moduleNames,
        options
    };
}

async function resolveSetupFeatureSelections(
    registry,
    moduleNames,
    project,
    options
) {

    const allowPreview = Boolean(options.preview);

    const manifests = moduleNames.map(name =>
        loadModule(registry, name, { allowPreview }).manifest
    );

    const earlyConflicts = collectEarlyIncompatibilityBlockers(
        manifests,
        project,
        {
            installed: findInstalledModules(project),
            registry
        }
    );

    if (earlyConflicts.blockers.length) {
        console.error('\nIncompatible modules:');
        console.table(earlyConflicts.blockers);
        throw new Error(
            'Resolve module conflicts before selecting features'
        );
    }

    if (options.featuresExplicit) {

        const selections = {};

        for (const name of moduleNames) {

            const moduleData = loadModule(
                registry,
                name,
                { allowPreview }
            );

            const provided =
                options.featureSelections?.[name] || {};

            const presetKey = moduleData.manifest.presets
                ? resolvePresetKey(
                    moduleData.manifest,
                    options.preset,
                    { required: true }
                )
                : null;

            selections[name] = resolveFeatures(
                moduleData.manifest.features,
                mergePresetSelections(
                    moduleData.manifest,
                    provided,
                    presetKey
                )
            ).features;
        }

        return selections;
    }

    if (isInteractiveTerminal()) {

        return promptOptionalFeatures(
            registry,
            moduleNames,
            { allowPreview }
        );
    }

    console.log(
        '\nNon-interactive session: using registry default ' +
        'optional features. Pass --features or ' +
        '--accept-feature-defaults to make this explicit.'
    );

    const selections = {};

    for (const name of moduleNames) {

        const moduleData = loadModule(
            registry,
            name,
            { allowPreview }
        );

        const presetKey = moduleData.manifest.presets
            ? resolvePresetKey(
                moduleData.manifest,
                options.preset,
                { required: true }
            )
            : null;

        selections[name] = resolveFeatures(
            moduleData.manifest.features,
            mergePresetSelections(
                moduleData.manifest,
                {},
                presetKey
            )
        ).features;
    }

    return selections;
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
            schemaVersion: record.schemaVersion,
            features: record.features || null
        }];
    });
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
}

function printIntegrationResult(integration) {

    if (!integration) {
        return;
    }

    if (integration.blockers?.length) {

        console.log(
            '\nApplication integration blocked:'
        );

        console.table(integration.blockers);
    }

    if (integration.instructions?.length) {

        console.log(
            '\nIntegration instructions:'
        );

        for (const item of integration.instructions) {
            console.log(`- ${item}`);
        }
    }

    if (integration.notes?.length) {

        console.log('\nIntegration notes:');

        for (const note of integration.notes) {
            console.log(`- ${note}`);
        }
    }

    console.log('\nApplication integration status:');
    console.table({
        status: integration.status ||
            (integration.complete
                ? 'integrated'
                : 'incomplete'),
        complete: Boolean(integration.complete),
        applied: Boolean(integration.applied),
        changes: (integration.changes || []).length
    });

    if (integration.changes?.length) {
        console.table(integration.changes);
    }

    if (integration.backendPort) {
        console.log(
            `\nBackend port detection: ` +
            `${integration.backendPort.port || 'unknown'}` +
            (
                integration.backendPort.source
                    ? ` (${integration.backendPort.source})`
                    : ''
            )
        );
    }
}

function summarizeSetupResults(results) {

    const summary = results.map(result => ({
        module: result.module,
        source: result.sourceStatus,
        dependencies: result.dependencyStatus,
        environment: result.environmentStatus,
        integration: result.integrationStatus,
        migrations: result.migrationStatus
    }));

    console.log('\nInstallation summary:');
    console.table(summary);

    return summary;
}

async function createDependencyApprover(options = {}) {

    const preApproved = new Set(
        options.approvedDependencyPlanIds || []
    );

    if (
        !isInteractiveTerminal() &&
        preApproved.size === 0
    ) {
        return null;
    }

    return async function approveDependencyPlan(plan) {

        if (preApproved.has(plan.id)) {
            return true;
        }

        if (!isInteractiveTerminal()) {
            return false;
        }

        console.log(
            '\nA dependency resolution requires your approval before continuing.'
        );

        if (options.verbose) {
            console.log(plan.summary);
        }

        const { confirm } =
            await import('@inquirer/prompts');

        return confirm({
            message:
                `Approve dependency resolution ${plan.id}?`,
            default: false
        });
    };
}

async function applyBatchedSetup(
    registry,
    moduleNames,
    project,
    options,
    featureSelections = {}
) {

    const installed = listInstalledModules(project);

    const plan = planMultiModuleInstallation(
        registry,
        moduleNames,
        project,
        {
            allowPreview: options.preview,
            featureSelections,
            installedModules: installed,
            installAdmin: options.installAdmin,
            adminDirectory: options.adminDirectory
        }
    );

    const {
        printCompactModulePlan,
        printCompactDependencyPlan,
        printEnvironmentOverview
    } = require('../src/cli-output');

    printCompactModulePlan(plan.modules, {
        verbose: options.verbose
    });

    printCompactDependencyPlan(plan, {
        verbose: options.verbose
    });

    if (plan.warnings.length) {
        console.log('\nWarnings:');
        for (const warning of plan.warnings) {
            console.log(`- ${warning}`);
        }
    }

    if (!plan.compatible) {
        console.error('\nInstallation blockers:');
        console.table(plan.blockers);
        throw new Error(
            'Installation cannot proceed safely'
        );
    }

    for (const module of plan.modules) {

        printEnvironmentOverview(
            module.environmentPlan,
            { moduleName: module.name }
        );

        if (options.verbose &&
            module.environmentPlan?.variables
        ) {

            console.log(
                `\nEnvironment details (${module.name}):`
            );

            console.table(
                module.environmentPlan.variables
            );
        }

        if (
            module.environmentPlan?.missingRequired?.length
        ) {

            console.log(
                `\nMissing required database configuration (${module.name}):`
            );

            for (const item of
                module.environmentPlan.missingRequired
            ) {
                console.log(`  - ${item.name}`);
            }

        }

        if (module.integrationPlan && options.verbose) {
            printIntegrationResult(
                module.integrationPlan
            );
        } else if (
            module.integrationPlan &&
            !module.integrationPlan.complete
        ) {
            console.log(
                `\nIntegration for ${module.name}: ` +
                `${module.integrationPlan.status || 'incomplete'}`
            );
        }

        if (module.migrationsPending) {
            const {
                formatNpxCommand
            } = require('../src/cli-output');
            const {
                version: cliVersion
            } = require('../package.json');

            console.log(
                `\nDatabase migrations pending for ${module.name}:`
            );
            console.log(
                '  ' +
                formatNpxCommand(
                    cliVersion,
                    ['migrate', module.name, '--apply']
                )
            );
        }
    }

    const detected = detectProject({
        frontendDir: project.frontendDir,
        backendDir: project.backendDir
    });

    const interactiveApprover =
        await createDependencyApprover(options);

    const reportedPlanIds =
        options.reportedPlanIds instanceof Set
            ? options.reportedPlanIds
            : new Set();

    const dependencyOptions = {
        dryRun: !options.apply,
        approveDeps: options.approveDeps,
        approvePlanId: options.approvePlanId,
        interactiveApprover: options.apply
            ? interactiveApprover
            : null,
        verbose: options.verbose,
        reportedPlanIds
    };

    let dependencyInstall = null;

    if (
        plan.frontendPackages.length ||
        plan.backendPackages.length
    ) {

        console.log(
            options.apply
                ? '\nInstalling shared npm dependencies...'
                : '\nAnalyzing shared npm dependencies...'
        );

        try {

            dependencyInstall =
                await installRequiredDependencies(
                    detected,
                    plan.frontendPackages,
                    plan.backendPackages,
                    dependencyOptions
                );

        } catch (error) {

            if (
                error.code ===
                    'DEPENDENCY_APPROVAL_REQUIRED' &&
                error.plan
            ) {

                console.error(`\n${error.plan.summary}`);
                console.error(
                    '\nDependency changes were not applied.'
                );

                const {
                    formatNpxCommand
                } = require('../src/cli-output');
                const {
                    version: cliVersion
                } = require('../package.json');

                console.error('Approve with:');
                console.error(
                    '  ' +
                    formatNpxCommand(
                        cliVersion,
                        [
                            'setup',
                            ...moduleNames,
                            '--apply',
                            `--approve-deps=${error.plan.id}`
                        ]
                    )
                );

                if (options.verbose && error.plan.conflict?.raw) {
                    console.error(
                        '\nVerbose npm output:'
                    );
                    console.error(error.plan.conflict.raw);
                }

                process.exitCode = 1;

                return {
                    applied: false,
                    plan,
                    results: [],
                    dependencyInstall: {
                        blocked: true,
                        plan: error.plan
                    }
                };
            }

            if (error.recovery?.incomplete?.length) {
                console.error(
                    '\nDependency recovery incomplete:'
                );
                console.table(error.recovery.incomplete);
            } else if (error.recovery?.note) {
                console.error(
                    `\n${error.recovery.note}`
                );
            }

            throw error;
        }

        if (options.apply) {
            console.log(
                '\nDependency installation successful.'
            );
        } else {
            console.log(
                '\nDependency analysis completed (dry run; no manifests changed).'
            );
        }

        if (options.verbose) {

            for (const resolution of
                dependencyInstall.resolutions || []
            ) {

                if (resolution.plan?.changes?.length) {

                    console.log(
                        `\nResolved dependency changes (${resolution.target}):`
                    );

                    console.table(
                        resolution.plan.changes.map(change => ({
                            package: change.name,
                            from: change.fromVersion,
                            to: change.toVersion,
                            action: change.action,
                            approval: change.needsApproval
                                ? 'required'
                                : 'automatic'
                        }))
                    );
                }
            }
        }

    } else if (options.apply) {
        console.log(
            '\nDependency installation successful (nothing new required).'
        );
    }

    if (!options.apply) {
        console.log(
            '\nDry run completed. Re-run with --apply to install.'
        );
        return {
            applied: false,
            plan,
            results: [],
            dependencyInstall
        };
    }

    const results = [];

    for (const module of plan.modules) {

        if (module.alreadyInstalled) {

            results.push({
                module: module.name,
                sourceStatus: 'preserved',
                dependencyStatus: 'reused',
                environmentStatus: 'skipped',
                integrationStatus: 'skipped',
                migrationStatus: 'pending-review'
            });

            continue;
        }

        console.log(
            `\nInstalling module source: ${module.name}`
        );

        const outcome = await applySingleModuleSetup(
            module.moduleData ||
            loadModule(registry, module.name, {
                allowPreview: options.preview
            }),
            project,
            {
                features: module.features,
                skipDependencies: true,
                replaceInvalidSecrets:
                    options.replaceInvalidSecrets,
                installAdmin: options.installAdmin,
                adminDirectory: options.adminDirectory,
                emailProvider: options.emailProvider,
                captchaProvider: options.captchaProvider,
                preset: options.preset,
                targets: options.targets,
                backendUrl: options.backendUrl
            }
        );

        if (outcome.status === 'blocked') {
            console.error(
                `\nModule ${module.name} blocked after shared dependency install.`
            );
            console.table(outcome.blockers || []);
            process.exitCode = 1;

            results.push({
                module: module.name,
                sourceStatus: 'failed',
                dependencyStatus: 'installed',
                environmentStatus: 'not-run',
                integrationStatus: 'not-run',
                migrationStatus: 'not-run',
                outcome
            });

            break;
        }

        console.log(
            `\nSource installation successful for ${module.name}.`
        );

        let environmentStatus = 'successful';

        if (outcome.environment?.missingRequired?.length) {
            environmentStatus = 'incomplete';
        }

        const integration = outcome.integration;

        if (options.verbose) {
            printIntegrationResult(integration);
        } else if (integration) {
            console.log(
                `\nIntegration for ${module.name}: ` +
                `${integration.status || (integration.complete ? 'complete' : 'incomplete')}` +
                (
                    integration.changes?.length
                        ? ` (${integration.changes.length} file(s))`
                        : ''
                )
            );
        }

        let integrationStatus = 'successful';

        if (integration?.blockers?.length) {
            integrationStatus = 'blocked';
            process.exitCode = 1;
        } else if (!integration?.complete) {
            integrationStatus = 'incomplete';
            process.exitCode = 1;
        } else if (
            integration?.status === 'already-integrated'
        ) {
            integrationStatus = 'already-integrated';
        }

        results.push({
            module: module.name,
            sourceStatus: 'successful',
            dependencyStatus: 'successful',
            environmentStatus,
            integrationStatus,
            migrationStatus: 'pending',
            outcome
        });
    }

    saveProjectConfig(project);
    syncProjectLock(project);

    console.log(
        '\nProject lockfile synchronized.'
    );

    summarizeSetupResults(results);

    if (dependencyInstall?.resolutions?.length) {

        const appliedChanges = dependencyInstall.resolutions
            .flatMap(item => item.appliedChanges || []);

        if (appliedChanges.length) {
            console.log('\nApproved dependency changes applied:');
            console.table(
                appliedChanges.map(change => ({
                    package: change.name,
                    section: change.section,
                    previous: change.previous,
                    next: change.next
                }))
            );
        }
    }

    const failed = results.some(result =>
        [
            'blocked',
            'incomplete',
            'failed'
        ].includes(result.integrationStatus) ||
        result.sourceStatus === 'failed'
    );

    if (failed) {
        process.exitCode = 1;
    }

    return {
        applied: true,
        plan,
        results,
        dependencyInstall
    };
}

async function resolveProjectForCli(options = {}) {

    try {
        return detectProjectPaths(process.cwd(), {
            allowMissingBackend: Boolean(options.backendUrl)
        });
    } catch (error) {

        if (
            error.code !== 'AIBIT_PROJECT_AMBIGUOUS' ||
            !isInteractiveTerminal()
        ) {
            throw error;
        }

        const detection = error.detection;

        console.log('\nMultiple project candidates detected:');
        console.table({
            frontends: detection.frontends.map(
                item => `${item.relative} (${item.framework})`
            ).join(', '),
            backends: detection.backends.map(
                item => `${item.relative} (${item.framework})`
            ).join(', ')
        });

        const { select } =
            await import('@inquirer/prompts');

        const frontendRelative = await select({
            message: 'Select frontend directory:',
            choices: detection.frontends.map(item => ({
                name:
                    `${item.relative} [${item.framework}` +
                    `${item.language === 'typescript' ? ', ts' : ''}]`,
                value: item.relative
            }))
        });

        const backendRelative = await select({
            message: 'Select backend directory:',
            choices: detection.backends.map(item => ({
                name: `${item.relative} [${item.framework}]`,
                value: item.relative
            }))
        });

        const frontendMeta = detection.frontends.find(
            item => item.relative === frontendRelative
        );

        let nextRouter = null;

        if (
            frontendMeta?.framework === 'nextjs' &&
            frontendMeta.nextRouter?.router === 'ambiguous'
        ) {

            nextRouter = await select({
                message: 'Select Next.js router:',
                choices: [
                    { name: 'App Router', value: 'app' },
                    { name: 'Pages Router', value: 'pages' }
                ]
            });
        }

        return resolveAmbiguousProject(detection, {
            frontendRelative,
            backendRelative,
            nextRouter
        });
    }
}

async function runInteractive(options) {

    if (!isInteractiveTerminal()) {
        printHelp();
        process.exitCode = 1;
        return;
    }

    let project = null;

    try {
        project = await resolveProjectForCli(options);
    } catch (error) {
        project = {
            root: fs.realpathSync(process.cwd()),
            frontendDir: null,
            backendDir: null
        };
        console.log(
            '\nNo reusable-module project was detected. ' +
            'Complete business solutions can still be installed into this directory.'
        );
    }

    await withRegistry(options, async (registry) => {

        const {
            listSolutions
        } = require('../src/source-registry');
        const solutions = listSolutions(registry);

        if (solutions.length) {
            const { select } = await import('@inquirer/prompts');
            const kind = await select({
                message: 'Install a reusable module or a complete business solution?',
                choices: [
                    { name: 'Reusable modules', value: 'module' },
                    { name: 'Complete business solutions', value: 'solution' }
                ]
            });

            if (kind === 'solution') {
                const solutionName = await select({
                    message: 'Select a complete business solution:',
                    choices: solutions.map(item => ({
                        name: `${item.title} (${item.name}@${item.version})`,
                        value: item.name
                    }))
                });

                const {
                    handleSolutionCommand
                } = require('../src/solution-cli');

                await handleSolutionCommand(
                    'setup',
                    [solutionName],
                    { ...options, apply: true },
                    registry
                );
                return;
            }
        }

        if (!project.frontendDir || !project.backendDir) {
            throw new Error(
                'Reusable modules require a detected frontend and backend project.'
            );
        }

        const installed = listInstalledModules(
            project
        );

        const selection = await runInteractiveSelection(
            registry,
            project,
            installed,
            { allowPreview: options.preview }
        );

        if (selection.cancelled) {
            console.log('\nInstallation cancelled.');
            return;
        }

        await applyBatchedSetup(
            registry,
            selection.selected,
            project,
            {
                ...options,
                apply: true,
                preview: selection.allowPreview,
                approvedDependencyPlanIds:
                    selection.approvedDependencyPlanIds ||
                    [],
                reportedPlanIds:
                    selection.dependencyProbe
                        ?.reportedPlanIds ||
                    new Set()
            },
            selection.featureSelections
        );
    });
}

async function main() {

    const args = process.argv.slice(2);

    if (args.includes('--help') || args.includes('-h')) {
        printHelp();
        return;
    }

    if (args.length === 0) {
        await runInteractive({});
        return;
    }

    const {
        command,
        moduleNames,
        options
    } = parseArguments(args);

    const commands = [
        'init',
        'doctor',
        'list',
        'installed',
        'setup',
        'integrate',
        'diff',
        'outdated',
        'update',
        'repair',
        'rollback',
        'migrate',
        'auth',
        'feature'
    ];

    if (!commands.includes(command)) {
        throw new Error(
            `Unknown command: ${command}`
        );
    }

    for (const name of moduleNames) {
        const discontinued = discontinuedModuleMessage(name);
        if (discontinued) {
            throw new Error(discontinued);
        }
    }

    if (command === 'feature' && moduleNames[0] === 'list') {
        if (!moduleNames[1] || moduleNames.length !== 2) {
            throw new Error(
                'Usage: aibit feature list <product-id>'
            );
        }
        await withRegistry(options, async registry => {
            const {
                handleFeatureList
            } = require('../src/feature-list');
            await handleFeatureList(
                registry,
                moduleNames[1],
                options
            );
        });
        return;
    }

    const solutionAwareCommand = [
        'setup',
        'update',
        'repair',
        'migrate',
        'feature',
        'list'
    ].includes(command);

    if (solutionAwareCommand) {

        const {
            handleSolutionCommand
        } = require('../src/solution-cli');

        let handled = false;

        await withRegistry(options, async registry => {
            handled = await handleSolutionCommand(
                command,
                moduleNames,
                options,
                registry
            );
        });

        if (handled) {
            return;
        }
    }

    if (command === 'feature') {

        const action = moduleNames[0];
        const targetModule = moduleNames[1];
        const featureId = moduleNames[2];

        const {
            formatNpxCommand
        } = require('../src/cli-output');

        const {
            version: cliVersion
        } = require('../package.json');

        if (
            (action !== 'enable' && action !== 'disable') ||
            !targetModule ||
            !featureId
        ) {
            throw new Error(
                'Usage: aibit feature list <product-id>\n' +
                '       aibit feature enable|disable <module> <feature> [--apply]\n' +
                formatNpxCommand(
                    cliVersion,
                    [
                        'feature',
                        'enable',
                        '<module>',
                        '<feature>',
                        '--apply'
                    ]
                ) +
                '\n' +
                formatNpxCommand(
                    cliVersion,
                    [
                        'feature',
                        'disable',
                        '<module>',
                        '<feature>',
                        '--apply'
                    ]
                )
            );
        }

        const discontinuedFeatureModule =
            discontinuedModuleMessage(targetModule);

        if (discontinuedFeatureModule) {
            throw new Error(discontinuedFeatureModule);
        }

        if (action === 'disable') {

            const project = await resolveProjectForCli(
                options
            );

            await withRegistry(options, async registry => {

                const moduleData = loadModule(
                    registry,
                    targetModule,
                    { allowPreview: options.preview }
                );

                const {
                    applyDisableFeature
                } = require('../src/feature-lifecycle');

                const result = await applyDisableFeature(
                    moduleData,
                    project,
                    featureId,
                    { apply: options.apply }
                );

                if (result.alreadyDisabled && result.complete) {
                    console.log(
                        `\nFeature ${featureId} is already disabled.`
                    );
                    return;
                }

                if (!options.apply) {
                    console.log(
                        `\nFeature ${featureId} can be disabled on ${targetModule}.`
                    );
                    console.log(
                        'Owned source files, client customizations, and database records will be preserved.'
                    );
                    console.log(
                        '\nDry run only. Re-run with:'
                    );
                    console.log(
                        '  ' +
                        formatNpxCommand(
                            cliVersion,
                            [
                                'feature',
                                'disable',
                                targetModule,
                                featureId,
                                '--apply'
                            ]
                        )
                    );
                    return;
                }

                const {
                    syncProjectLock
                } = require('../src/project-lock');

                syncProjectLock(project);

                if (!result.complete) {
                    console.error(
                        `\nFeature ${featureId} was not fully ` +
                        'disabled; required operations remain incomplete.'
                    );

                    if (result.integration?.instructions) {
                        for (const note of
                            result.integration.instructions
                        ) {
                            console.error(`- ${note}`);
                        }
                    }

                    process.exitCode = 1;
                    return;
                }

                console.log(
                    `\nDisabled feature ${featureId} on ${targetModule}.`
                );
                console.log(
                    'Existing database records were left unchanged.'
                );
            });

            return;
        }

        const project = await resolveProjectForCli(
            options
        );

        await withRegistry(options, async registry => {

            const moduleData = loadModule(
                registry,
                targetModule,
                { allowPreview: options.preview }
            );

            const {
                applyEnableFeature
            } = require('../src/feature-lifecycle');

            let database = null;

            try {
                database =
                    createMysqlConnectionFromEnv(
                        project.backendDir
                    );
            } catch (_error) {
                database = null;
            }

            const result = await applyEnableFeature(
                moduleData,
                project,
                featureId,
                {
                    apply: options.apply,
                    database,
                    emailProvider: options.emailProvider,
                    captchaProvider: options.captchaProvider
                }
            );

            if (database) {
                try {
                    database.end();
                } catch (_error) {
                    // ignore
                }
            }

            if (result.alreadyEnabled && result.complete) {
                console.log(
                    `\nFeature ${featureId} is already enabled.`
                );
                return;
            }

            if (
                result.needsReconciliation ||
                result.status === 'needs-reconciliation'
            ) {
                console.log(
                    `\nFeature ${featureId} is marked enabled ` +
                    'but its installation is incomplete:'
                );

                for (const issue of
                    result.inconsistencies || []
                ) {
                    console.log(
                        `  - ${issue.message || issue.type}`
                    );
                }
            }

            if (result.filesToAdd?.length) {
                console.log('\nFiles to add:');
                for (const file of result.filesToAdd) {
                    console.log(`  - ${file.path}`);
                }
            }

            if (
                result.dependencySync?.frontendPackages
                    ?.length ||
                result.dependencySync?.backendPackages
                    ?.length
            ) {
                console.log('\nDependencies to sync:');
                for (const spec of [
                    ...(result.dependencySync
                        .frontendPackages || []),
                    ...(result.dependencySync
                        .backendPackages || [])
                ]) {
                    console.log(`  - ${spec}`);
                }
            }

            if (!options.apply) {
                console.log(
                    '\nDry run only. Re-run with:'
                );
                console.log(
                    '  ' +
                    formatNpxCommand(
                        cliVersion,
                        [
                            'feature',
                            'enable',
                            targetModule,
                            featureId,
                            '--apply'
                        ]
                    )
                );
                return;
            }

            const {
                syncProjectLock
            } = require('../src/project-lock');

            syncProjectLock(project);

            if (!result.complete) {
                console.error(
                    `\nFeature ${featureId} was not fully ` +
                    'activated; required operations remain incomplete.'
                );

                for (const issue of
                    result.inconsistencies || []
                ) {
                    console.error(
                        `- ${issue.message || issue.type}`
                    );
                }

                if (result.integration?.instructions) {
                    for (const note of
                        result.integration.instructions
                    ) {
                        console.error(`- ${note}`);
                    }
                }

                process.exitCode = 1;
                return;
            }

            console.log(
                result.status === 'reconciled'
                    ? `\nReconciled feature ${featureId} on ${targetModule}.`
                    : `\nEnabled feature ${featureId} on ${targetModule}.`
            );

            const pending =
                result.migrationPlan?.pending || [];

            if (!pending.length) {
                console.log(
                    'Database migrations are up to date. ' +
                    'No additional migrations required.'
                );
            } else {
                console.log(
                    `\n${pending.length} migration(s) pending for the enabled feature.`
                );
                console.log(
                    'Apply with explicit approval:'
                );
                console.log(
                    '  ' +
                    formatNpxCommand(
                        cliVersion,
                        [
                            'migrate',
                            targetModule,
                            '--apply'
                        ]
                    )
                );
            }
        });

        return;
    }

    if (command === 'auth') {
        throw new Error(
            discontinuedModuleMessage('auth')
        );
    }

    const requiresModules = [
        'setup',
        'integrate',
        'diff',
        'update',
        'repair',
        'rollback',
        'migrate'
    ];

    if (requiresModules.includes(command)) {

        if (!moduleNames.length) {
            throw new Error(
                'At least one module name is required'
            );
        }

        for (const name of moduleNames) {

            if (!/^[a-z][a-z0-9-]*$/.test(name)) {
                throw new Error(
                    `Invalid module name: ${name}`
                );
            }

            const discontinued = discontinuedModuleMessage(name);

            if (discontinued) {
                throw new Error(discontinued);
            }
        }

        if (
            command !== 'setup' &&
            moduleNames.length !== 1
        ) {
            throw new Error(
                `${command} accepts exactly one module name`
            );
        }
    } else if (moduleNames.length) {
        throw new Error('Unexpected module name');
    }

    const moduleName = moduleNames[0];

    if (command === 'list') {

        await withRegistry(options, registry => {
            const {
                printCatalog
            } = require('../src/solution-cli');
            printCatalog(registry);
        });

        return;
    }

    const project = await resolveProjectForCli(options);

    const {
        printBanner,
        printProjectDetected
    } = require('../src/cli-output');

    const {
        version: cliVersion
    } = require('../package.json');

    printBanner(cliVersion);
    printProjectDetected(project);

    if (options.verbose) {
        console.log('\nDetected project paths:');
        console.table({
            frontend: project.frontendDir,
            backend: project.backendDir,
            root: project.root || null
        });
    }

    if (command === 'doctor') {

        const installed = listInstalledModules(project);

        console.log('\nInstalled modules:');
        console.table(installed);

        const warning = formatInstalledDiscontinuedWarning(
            installed
        );

        if (warning) {
            console.warn(`\n${warning}`);
        }

        return;
    }

    if (command === 'installed') {

        const installed = listInstalledModules(project);

        console.table(installed);

        const warning = formatInstalledDiscontinuedWarning(
            installed
        );

        if (warning) {
            console.warn(`\n${warning}`);
        }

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

        await withRegistry(options, async registry => {

            const featureSelections =
                await resolveSetupFeatureSelections(
                    registry,
                    moduleNames,
                    project,
                    options
                );

            await applyBatchedSetup(
                registry,
                moduleNames,
                project,
                options,
                featureSelections
            );
        });

        return;
    }

    if (command === 'integrate') {

        const installed = listInstalledModules(
            project
        ).find(item => item.module === moduleName);

        if (!installed) {
            throw new Error(
                `Module is not installed: ${moduleName}`
            );
        }

        await withRegistry(options, async registry => {

            const moduleData = loadModule(
                registry,
                moduleName,
                { allowPreview: true }
            );

            const features =
                installed.features ||
                resolveFeatures(
                    moduleData.manifest.features,
                    {}
                ).features;

            const {
                applyEnableFeature,
                planEnableFeature
            } = require('../src/feature-lifecycle');

            const {
                normalizeFeatureDefinitions
            } = require('../src/feature-resolver');

            const definitions =
                normalizeFeatureDefinitions(
                    moduleData.manifest.features
                );

            const featureRepairResults = [];

            for (const [featureId, enabled] of
                Object.entries(features)
            ) {

                if (
                    !enabled ||
                    definitions[featureId]?.required ||
                    definitions[featureId]?.configurable ===
                        false
                ) {
                    continue;
                }

                const planned = planEnableFeature(
                    moduleData,
                    project,
                    featureId
                );

                if (!planned.needsReconciliation) {
                    continue;
                }

                const featureResult =
                    await applyEnableFeature(
                        moduleData,
                        project,
                        featureId,
                        {
                            apply: options.apply,
                            database: null
                        }
                    );

                featureRepairResults.push(featureResult);
            }

            const result = repairModuleIntegration(
                moduleName,
                project,
                {
                    apply: options.apply,
                    features,
                    featureDefinitions:
                        moduleData.manifest.features,
                    manifest: moduleData.manifest,
                    moduleData
                }
            );

            if (featureRepairResults.length) {
                console.log(
                    '\nFeature installation inconsistencies detected:'
                );

                for (const featureResult of
                    featureRepairResults
                ) {
                    console.log(
                        `\n  ${featureResult.featureId}:`
                    );

                    for (const issue of
                        featureResult.inconsistencies || []
                    ) {
                        console.log(
                            `    - ${issue.message || issue.type}`
                        );
                    }
                }
            }

            printIntegrationResult(result);

            if (
                result.status === 'already-integrated' &&
                !featureRepairResults.length
            ) {
                console.log(
                    '\nIntegration already complete. No changes applied.'
                );
                return;
            }

            if (!options.apply) {
                console.log(
                    '\nDry run only. Re-run with --apply to repair integration.'
                );
                return;
            }

            const incompleteFeatures =
                featureRepairResults.filter(
                    item => !item.complete
                );

            if (
                result.blockers?.length ||
                !result.complete ||
                incompleteFeatures.length
            ) {
                process.exitCode = 1;
                return;
            }

            console.log(
                '\nIntegration repair applied successfully.'
            );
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

        await withRegistry(options, registry => {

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

        const {
            formatNpxCommand
        } = require('../src/cli-output');

        const {
            version: cliVersion
        } = require('../package.json');

        const {
            createPendingUpdate,
            resolvePendingConflict,
            continuePendingUpdate,
            abortPendingUpdate,
            getUpdateStatus
        } = require('../src/update-lifecycle');

        const updateModes = [
            options.status,
            options.continueUpdate,
            options.abortUpdate,
            Boolean(options.resolvePath)
        ].filter(Boolean).length;

        if (updateModes > 1) {
            throw new Error(
                'Choose only one of --status, --resolve, --continue, or --abort'
            );
        }

        if (
            updateModes > 0 &&
            (options.apply || options.dryRun)
        ) {
            throw new Error(
                'Do not combine conflict-resolution flags with --apply or --dry-run'
            );
        }

        function printUpdateGuidance(module, pending) {

            console.log('\nNext steps:');
            console.log(
                '  1. Review conflict copies under ' +
                `aibit-integration/${module}/pending-update/review/`
            );
            console.log(
                '  2. Edit the live project file until both ' +
                'client customizations and incoming changes are preserved.'
            );
            console.log(
                '  3. Approve the resolution:'
            );
            console.log(
                '     ' +
                formatNpxCommand(
                    cliVersion,
                    [
                        'update',
                        module,
                        '--resolve',
                        '<source-or-destination-path>'
                    ]
                )
            );
            console.log(
                '  4. Continue the update:'
            );
            console.log(
                '     ' +
                formatNpxCommand(
                    cliVersion,
                    ['update', module, '--continue']
                )
            );
            console.log(
                '  Or abort without changing installation metadata:'
            );
            console.log(
                '     ' +
                formatNpxCommand(
                    cliVersion,
                    ['update', module, '--abort']
                )
            );

            if (pending?.conflicts?.length && options.verbose) {
                console.log('\nReview paths:');
                for (const conflict of pending.conflicts) {
                    if (!conflict.review) {
                        continue;
                    }
                    console.log(`  - ${conflict.source}`);
                    console.log(
                        `      base: ${conflict.review.base}`
                    );
                    console.log(
                        `      ours: ${conflict.review.ours}`
                    );
                    console.log(
                        `      theirs: ${conflict.review.theirs}`
                    );
                    console.log(
                        `      proposed: ${conflict.review.proposed}`
                    );
                }
            }
        }

        if (options.status) {
            const status = getUpdateStatus(
                project,
                moduleName
            );

            if (!status.pending) {
                console.log(
                    `\nNo pending update for ${moduleName}.`
                );
                console.log(
                    `Installed version: ${status.installedVersion}`
                );
                return;
            }

            console.log(`\nPending update for ${moduleName}:`);
            console.log(
                `  ${status.fromVersion} -> ${status.toVersion}`
            );
            console.log(
                `  Compatible updates: ${status.compatibleUpdates}`
            );
            console.log(
                `  Conflicting files: ${status.conflictingFiles}`
            );

            const unresolved = status.unresolved || [];
            const resolved = Object.keys(
                status.resolutions || {}
            );

            if (resolved.length) {
                console.log('\nApproved resolutions:');
                for (const source of resolved) {
                    console.log(`  - ${source}`);
                }
            }

            if (unresolved.length) {
                console.log('\nUnresolved conflicts:');
                for (const item of unresolved) {
                    console.log(`  - ${item.source}`);
                }
            }

            if (status.validation?.stale?.length) {
                console.log(
                    '\nStale approvals (file changed after resolve):'
                );
                for (const item of status.validation.stale) {
                    console.log(
                        `  - ${item.source} (${item.reason})`
                    );
                }
            }

            printUpdateGuidance(moduleName, status);
            return;
        }

        if (options.abortUpdate) {
            const result = abortPendingUpdate(
                project,
                moduleName
            );

            if (!result.aborted) {
                console.log(
                    `\nNo pending update to abort for ${moduleName}.`
                );
                return;
            }

            console.log(
                `\nPending update for ${moduleName} aborted.`
            );
            console.log(
                'Client source and installation metadata were left unchanged.'
            );
            return;
        }

        if (options.resolvePath) {

            await withRegistry(options, registry => {

                const result = resolvePendingConflict(
                    project,
                    moduleName,
                    options.resolvePath,
                    {
                        registry,
                        preview: options.preview
                    }
                );

                console.log(
                    `\nApproved resolution for ${result.conflict.source}`
                );
                console.log(
                    `  destination: ${result.destination}`
                );
                console.log(
                    `  contentHash: ${result.contentHash}`
                );

                const unresolved =
                    (result.pending.conflicts || [])
                        .filter(item =>
                            !result.pending.resolutions?.[
                                item.source
                            ]
                        );

                if (unresolved.length) {
                    console.log(
                        `\n${unresolved.length} conflict(s) still unresolved.`
                    );
                    for (const item of unresolved) {
                        console.log(`  - ${item.source}`);
                    }
                } else {
                    console.log(
                        '\nAll conflicts are approved. Continue with:'
                    );
                    console.log(
                        '  ' +
                        formatNpxCommand(
                            cliVersion,
                            [
                                'update',
                                moduleName,
                                '--continue'
                            ]
                        )
                    );
                }
            });

            return;
        }

        if (options.continueUpdate) {

            await withRegistry(options, async registry => {

                const result = await continuePendingUpdate(
                    registry,
                    project,
                    moduleName,
                    {
                        preview: options.preview,
                        apply: true,
                        approveDeps: true,
                        verbose: options.verbose
                    }
                );

                if (!result.applied) {

                    if (result.status === 'dependency-failed') {
                        console.error(
                            '\nDependency installation failed during continue.'
                        );
                        if (result.dependencyRestore) {
                            console.error(
                                result.dependencyRestore.note
                            );
                            console.error(
                                result.dependencyRestore.recovery
                            );
                        }
                        process.exitCode = 1;
                        return;
                    }

                    console.error(
                        '\nCannot continue pending update yet.'
                    );

                    if (result.validation?.missing?.length) {
                        console.error(
                            'Unresolved conflicts:'
                        );
                        for (const source of
                            result.validation.missing
                        ) {
                            console.error(`  - ${source}`);
                        }
                    }

                    if (result.validation?.stale?.length) {
                        console.error(
                            'Stale approvals:'
                        );
                        for (const item of
                            result.validation.stale
                        ) {
                            console.error(
                                `  - ${item.source} (${item.reason})`
                            );
                        }
                    }

                    if (result.validation?.marked?.length) {
                        console.error(
                            'Files still contain conflict markers:'
                        );
                        for (const source of
                            result.validation.marked
                        ) {
                            console.error(`  - ${source}`);
                        }
                    }

                    printUpdateGuidance(
                        moduleName,
                        result.pendingState
                    );
                    process.exitCode = 1;
                    return;
                }

                syncProjectLock(project);

                console.log(
                    `\nUpdate continued and applied for ${moduleName}.`
                );
                console.log(
                    `Backup: ${result.backupDir}`
                );

                if (result.resolutionsApplied?.length) {
                    console.log(
                        'Preserved approved resolutions:'
                    );
                    for (const source of
                        result.resolutionsApplied
                    ) {
                        console.log(`  - ${source}`);
                    }
                }

                console.log(
                    '\nDatabase migrations are not applied automatically.'
                );
                console.log(
                    'Check with:'
                );
                console.log(
                    '  ' +
                    formatNpxCommand(
                        cliVersion,
                        ['migrate', moduleName]
                    )
                );
            });

            return;
        }

        await withRegistry(options, async registry => {

            const existing = getUpdateStatus(
                project,
                moduleName
            );

            if (existing.pending && options.apply) {
                throw new Error(
                    `A pending update already exists for ${moduleName}. ` +
                    'Use --status, --continue, or --abort.'
                );
            }

            const plan = planModuleUpdate(
                registry,
                moduleName,
                project,
                { preview: options.preview }
            );

            if (plan.current) {
                console.log(
                    `\n${moduleName} is already up to date ` +
                    `(${plan.context.record.version}).`
                );

                if (
                    plan.dependencyPlan?.needsInstall ||
                    plan.dependencyPlan?.needsMetadataRefresh
                ) {
                    console.log(
                        'Dependency tracking needs repair. Run:'
                    );
                    console.log(
                        '  ' +
                        formatNpxCommand(
                            cliVersion,
                            [
                                'repair',
                                moduleName,
                                '--apply'
                            ]
                        )
                    );
                }

                return;
            }

            const compatible = plan.actions.length;
            const conflicting = plan.conflicts.length;

            console.log(`\nUpdate plan for ${moduleName}:`);
            console.log(
                `  ${plan.context.record.version} -> ` +
                `${plan.moduleData.manifest.version}`
            );
            console.log(
                `  Compatible updates: ${compatible}`
            );
            console.log(
                `  Conflicting files: ${conflicting}`
            );

            const deps = plan.dependencyPlan;

            if (deps) {
                const changes = deps.changes || [];
                const newDeps = changes.filter(
                    item => item.kind === 'new'
                );
                const upgrades = changes.filter(
                    item =>
                        item.kind === 'upgrade' ||
                        item.kind === 'upgrade-satisfied'
                );
                const reusedChanges = changes.filter(
                    item => item.kind === 'reuse'
                );
                const incompatible = (
                    deps.blockers || []
                ).filter(
                    item =>
                        item.status === 'incompatible'
                );

                console.log(
                    `  New dependencies: ${newDeps.length}`
                );
                console.log(
                    `  Dependency upgrades: ${upgrades.length}`
                );
                console.log(
                    `  Reused dependencies: ` +
                    `${Math.max(
                        deps.reused.length,
                        reusedChanges.length
                    )}`
                );
                console.log(
                    `  Dependencies to install: ` +
                    `${deps.frontendPackages.length + deps.backendPackages.length}`
                );
                if (deps.unavailable?.length) {
                    console.log(
                        `  Unavailable required versions: ` +
                        `${deps.unavailable.length}`
                    );
                }
                if (incompatible.length) {
                    console.log(
                        `  Incompatible dependency requirements: ` +
                        `${incompatible.length}`
                    );
                }
                if (options.verbose) {
                    if (newDeps.length) {
                        console.log('\nNew dependencies:');
                        for (const item of newDeps) {
                            console.log(
                                `  - ${item.target} ${item.name}@${item.requiredRange}`
                            );
                        }
                    }
                    if (upgrades.length) {
                        console.log('\nDependency upgrades:');
                        for (const item of upgrades) {
                            console.log(
                                `  - ${item.target} ${item.name}: ` +
                                `${item.previousRange || '(none)'} -> ` +
                                `${item.requiredRange}` +
                                (item.installedVersion
                                    ? ` (installed ${item.installedVersion})`
                                    : '')
                            );
                        }
                    }
                    if (deps.frontendPackages.length ||
                        deps.backendPackages.length) {
                        console.log('\nInstall specs:');
                        for (const spec of [
                            ...deps.frontendPackages.map(
                                item => `frontend ${item}`
                            ),
                            ...deps.backendPackages.map(
                                item => `backend ${item}`
                            )
                        ]) {
                            console.log(`  - ${spec}`);
                        }
                    }
                    if (deps.reused.length) {
                        console.log('\nReused dependencies:');
                        for (const name of deps.reused) {
                            console.log(`  - ${name}`);
                        }
                    }
                    if (deps.trackingDrift?.length) {
                        console.log('\nTracking drift:');
                        for (const item of deps.trackingDrift) {
                            console.log(
                                `  - ${item.name}: tracked ${item.tracked}, installed ${item.installed}`
                            );
                        }
                    }
                    if (deps.blockers?.length) {
                        console.log('\nDependency blockers:');
                        for (const item of deps.blockers) {
                            console.log(
                                `  - ${item.name}: ${item.message || item.status}`
                            );
                        }
                    }
                }
            }

            if (plan.migrations?.length) {
                console.log(
                    `  Applicable migrations: ` +
                    `${plan.migrations.length}` +
                    ` (never auto-applied)`
                );
            }

            if (
                plan.configChanges?.length ||
                plan.integrationChanges?.length
            ) {
                console.log(
                    `  Configuration/integration changes: ` +
                    `${(plan.configChanges || []).length +
                        (plan.integrationChanges || []).length}`
                );
            }

            if (compatible && options.verbose) {
                console.log('\nCompatible changes:');
                console.table(
                    plan.actions.map(action => ({
                        type: action.type,
                        source:
                            action.file?.source ||
                            action.incoming?.path,
                        strategy: action.strategy || null
                    }))
                );
            }

            if (conflicting > 0) {

                console.log('\nConflicting files:');
                for (const conflict of plan.conflicts) {
                    console.log(`  - ${conflict.source}`);
                    if (
                        options.verbose &&
                        conflict.detail?.message
                    ) {
                        console.log(
                            `      ${conflict.detail.message}`
                        );
                    }
                }

                if (!options.apply) {
                    console.log(
                        '\nDry run only. No files or metadata changed.'
                    );
                    console.log(
                        'To open conflict resolution (without overwriting live files):'
                    );
                    console.log(
                        '  ' +
                        formatNpxCommand(
                            cliVersion,
                            [
                                'update',
                                moduleName,
                                '--apply'
                            ]
                        )
                    );
                    process.exitCode = 1;
                    return;
                }

                const pendingState = createPendingUpdate(
                    plan
                );

                console.log(
                    '\nConflict resolution opened.'
                );
                console.log(
                    'Live project files were not overwritten.'
                );
                console.log(
                    `Review material: ${pendingState.pendingDir}`
                );

                printUpdateGuidance(
                    moduleName,
                    pendingState.pending
                );
                process.exitCode = 1;
                return;
            }

            if (!options.apply) {
                console.log(
                    '\nDry run completed. No files changed.'
                );
                console.log(
                    'Apply with:'
                );
                console.log(
                    '  ' +
                    formatNpxCommand(
                        cliVersion,
                        [
                            'update',
                            moduleName,
                            '--apply'
                        ]
                    )
                );
                return;
            }

            const result = await applyModuleUpdate(plan, {
                apply: true,
                approveDeps: true,
                verbose: options.verbose
            });

            if (!result.applied) {
                console.error(
                    '\nUpdate was not applied.'
                );
                if (result.status === 'dependency-failed') {
                    console.error(
                        'Dependency installation failed before source changes.'
                    );
                    if (result.dependencyRestore) {
                        console.error(
                            result.dependencyRestore.note
                        );
                        console.error(
                            result.dependencyRestore.recovery
                        );
                    }
                }
                if (result.blockers?.length) {
                    for (const blocker of result.blockers) {
                        console.error(
                            `- ${blocker.name || ''}: ` +
                            `${blocker.message || blocker.reason || ''}`
                        );
                    }
                }
                process.exitCode = 1;
                return;
            }

            syncProjectLock(project);

            console.log(
                `\nUpdate applied. Backup: ${result.backupDir}`
            );
        });

        return;
    }

    if (command === 'repair') {

        const {
            formatNpxCommand
        } = require('../src/cli-output');

        const {
            version: cliVersion
        } = require('../package.json');

        const {
            repairModuleDependencies
        } = require('../src/dependency-sync');

        await withRegistry(options, async registry => {

            const moduleData = loadModule(
                registry,
                moduleName,
                { allowPreview: options.preview }
            );

            const result = await repairModuleDependencies(
                moduleData,
                project,
                {
                    apply: options.apply,
                    approveDeps: true,
                    verbose: options.verbose
                }
            );

            const deps = result.dependencyPlan;

            console.log(
                `\nDependency repair plan for ${moduleName}:`
            );
            console.log(
                `  Installed module version: ` +
                `${result.context.record.version}`
            );
            console.log(
                `  Registry module version: ` +
                `${moduleData.manifest.version}`
            );
            console.log(
                `  Packages to install: ` +
                `${deps.frontendPackages.length + deps.backendPackages.length}`
            );
            console.log(
                `  Tracking drift entries: ` +
                `${deps.trackingDrift.length}`
            );

            if (options.verbose) {
                for (const item of deps.trackingDrift) {
                    console.log(
                        `  - ${item.name}: tracked ${item.tracked} -> installed ${item.installed} (required ${item.required})`
                    );
                }
                for (const spec of [
                    ...deps.frontendPackages,
                    ...deps.backendPackages
                ]) {
                    console.log(`  - install ${spec}`);
                }
            }

            if (!options.apply) {
                console.log(
                    '\nDry run only. Re-run with:'
                );
                console.log(
                    '  ' +
                    formatNpxCommand(
                        cliVersion,
                        ['repair', moduleName, '--apply']
                    )
                );
                return;
            }

            if (!result.complete && !result.applied) {
                console.error(
                    '\nDependency repair could not complete.'
                );
                process.exitCode = 1;
                return;
            }

            const sourceRepair = restoreMissingManagedFiles(
                moduleData,
                project,
                { apply: true }
            );

            const installed = readInstallationRecord(
                project,
                moduleName
            );

            repairModuleIntegration(
                moduleName,
                project,
                {
                    apply: true,
                    features: installed.record.features,
                    featureDefinitions:
                        moduleData.manifest.features,
                    manifest: moduleData.manifest,
                    moduleData
                }
            );

            syncProjectLock(project);

            if (sourceRepair.restored) {
                console.log(
                    `\nRestored ${sourceRepair.restored} missing managed file(s).`
                );
            }

            console.log(
                result.status === 'already-synchronized'
                    ? '\nDependency metadata refreshed; packages already satisfied.'
                    : '\nDependency repair applied successfully.'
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

        const selectedFeatures =
            context.record.features || null;

        let featureDefinitions = null;
        let migrationManifest = null;

        await withRegistry(options, registry => {

            try {

                const moduleData = loadModule(
                    registry,
                    moduleName,
                    { allowPreview: true }
                );

                featureDefinitions =
                    moduleData.manifest.features || null;

                migrationManifest = moduleData.manifest;

            } catch (_error) {
                featureDefinitions = null;
            }
        });

        // auth-advanced tables are prefixed: --table-prefix, then the
        // prefix stored in installation.json, then AUTH_TABLE_PREFIX
        // (process or backend .env), then the module's manifest default.
        let tablePrefix = options.tablePrefix;
        let tablePrefixSource = 'cli';

        const {
            readRecordedTablePrefix,
            resolveEffectiveTablePrefix
        } = require('../src/table-prefix');

        if (
            tablePrefix == null &&
            (
                migrationManifest?.migrations?.tablePrefix ||
                readRecordedTablePrefix(context.record) != null
            )
        ) {

            const resolvedPrefix = resolveEffectiveTablePrefix({
                record: context.record,
                manifest: migrationManifest,
                backendDir: project.backendDir
            });

            tablePrefix = resolvedPrefix.value;
            tablePrefixSource = resolvedPrefix.source;
        }

        if (tablePrefix != null) {
            console.log(
                `\nTable prefix: ${tablePrefix || '(none)'}` +
                ` [${tablePrefixSource}]`
            );
        }

        if (selectedFeatures) {
            console.log('\nSelected features:');
            console.table(
                Object.entries(selectedFeatures).map(
                    ([id, enabled]) => ({
                        feature: id,
                        enabled
                    })
                )
            );
        }

        console.log('\nAvailable migrations on disk:');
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

        try {

            const result = await run({
                migrationsDir,
                database: connection,
                apply: options.apply,
                features: selectedFeatures,
                featureDefinitions,
                moduleName,
                tablePrefix
            });

            connection.end();

            if (result.blockers?.length) {
                console.error('\nMigration blockers:');
                console.table(result.blockers);
                process.exitCode = 1;
                return;
            }

            if (result.excludedByFeature?.length) {
                console.log(
                    '\nExcluded by feature selection:'
                );
                console.table(
                    result.excludedByFeature.map(
                        name => ({ migration: name })
                    )
                );
            }

            const {
                formatNpxCommand
            } = require('../src/cli-output');

            const {
                version: cliVersion
            } = require('../package.json');

            const pending = result.pending || [];

            if (!pending.length) {
                console.log(
                    '\nDatabase migrations are up to date. ' +
                    'No additional migrations required.'
                );
            } else {
                console.log('\nPending migrations:');
                for (const item of pending) {
                    console.log(`  - ${item.id}`);
                }
            }

            if (result.failed) {
                console.error('\nMigration failed:');
                console.table(result.failed);
                process.exitCode = 1;
                return;
            }

            if (options.apply) {
                if ((result.appliedNow || []).length) {
                    console.log('\nApplied migrations:');
                    for (const id of result.appliedNow) {
                        console.log(`  - ${id}`);
                    }
                }
            } else if (pending.length) {
                console.log(
                    '\nDry run only. Apply with explicit approval:'
                );
                console.log(
                    '  ' +
                    formatNpxCommand(
                        cliVersion,
                        ['migrate', moduleName, '--apply']
                    )
                );
            }

        } catch (error) {

            try {
                connection.end();
            } catch {
                // ignore close failures
            }

            throw error;
        }
    }
}

main().catch(error => {
    console.error(
        '\nAiBit error:',
        error.message
    );

    if (
        error.code === 'DEPENDENCY_APPROVAL_REQUIRED' &&
        error.plan?.id
    ) {
        console.error(
            `Resolution plan id: ${error.plan.id}`
        );
    }

    if (error.recovery?.note) {
        console.error(error.recovery.note);
    }

    process.exitCode = 1;
});
