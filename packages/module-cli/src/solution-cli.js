'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const {
    loadSolution,
    listSolutions,
    listModules
} = require('./source-registry');
const {
    applySolutionInstall,
    applyFeatureConfigToDatabase,
    runServerScript,
    ensureSolutionDatabase,
    backendTarget,
    scriptNameFromCommand,
    writeAuthoritativeFeatureFile
} = require('./solution-installer');
const {
    readInstalledSolution,
    writeInstalledSolution,
    applyFeatureToggle,
    defaultFeatureSelection
} = require('./solution-features');
const { isInteractiveTerminal } = require('./terminal');

function registeredSolutionNames(registry) {
    return (registry.solutions || []).map(item => item.name);
}

function isSolutionCommand(command, names, registry) {
    const solutions = registeredSolutionNames(registry);
    if (command === 'list') {
        return true;
    }
    if (command === 'feature') {
        if (names[0] === 'list') {
            return solutions.includes(names[1]);
        }
        return solutions.includes(names[1]);
    }
    return names.some(name => solutions.includes(name));
}

function printCatalog(registry) {
    console.log('\nReusable modules:');
    console.table(listModules(registry));
    const solutions = listSolutions(registry);
    if (solutions.length) {
        console.log('\nComplete business solutions:');
        console.table(solutions);
    }
}

function projectRootFromCwd() {
    return fs.realpathSync(process.cwd());
}

function resolveRequestedSolution(command, moduleNames, registry) {
    const solutions = registeredSolutionNames(registry);
    if (command === 'feature' && moduleNames[0] === 'list' && solutions.includes(moduleNames[1])) {
        return moduleNames[1];
    }
    if (command === 'feature' && solutions.includes(moduleNames[1])) {
        return moduleNames[1];
    }
    const requested = moduleNames.filter(name => solutions.includes(name));
    if (requested.length === 1 && moduleNames.length === 1) {
        return requested[0];
    }
    if (requested.length) {
        return requested[0];
    }
    return null;
}

async function promptSolutionOptions(solutionData, options) {
    if (!isInteractiveTerminal()) {
        return options;
    }

    const solutionName = solutionData.manifest.name;
    const { checkbox, confirm } = await import('@inquirer/prompts');
    if (!options.targets) {
        options.targets = await checkbox({
            message: `Select ${solutionName} application targets:`,
            choices: solutionData.manifest.applicationTargets.map(target => ({
                name: `${target.name} (${target.id})`,
                value: target.id,
                checked: true
            })),
            validate: selected => selected.length > 0 || 'Select at least one target.'
        });
    }

    if (!options.featuresExplicit) {
        const optional = solutionData.catalog.features.filter(item => !item.required);
        const enabled = await checkbox({
            message: `Select optional ${solutionName} features. Shared source stays installed.`,
            choices: optional.map(feature => ({
                name: `${feature.name} (${feature.id})`,
                value: feature.id,
                checked: feature.defaultEnabled
            }))
        });
        const selection = defaultFeatureSelection(solutionData);
        for (const feature of optional) {
            selection[feature.id] = enabled.includes(feature.id);
        }
        options.featureSelection = selection;
        options.featuresExplicit = true;
        options.featureSpec = Object.entries(selection)
            .filter(([id]) =>
                id.startsWith(`${solutionName}.`) &&
                !(solutionData.manifest.requiredFeatures || []).includes(id)
            )
            .map(([id, value]) => `${id}=${value}`)
            .join(',');
    }

    if (options.apply) {
        const proceed = await confirm({
            message: `Apply ${solutionName} installation?`,
            default: false
        });
        if (!proceed) {
            throw new Error(`${solutionName} installation cancelled`);
        }
    }

    return options;
}

function printPlan(plan) {
    console.log(`\n${plan.solution} solution ${plan.solution}@${plan.version}`);
    console.log(`Targets: ${plan.targets.join(', ')}`);
    console.log('Destinations:');
    for (const [target, destination] of Object.entries(plan.destinations)) {
        console.log(`  ${target}: ${destination}`);
    }
    if (!plan.combination.valid) {
        console.log(`Blocked: ${plan.combination.reason}`);
    }
    if (plan.conflicts.length) {
        console.log('Compatibility blockers:');
        for (const blocker of plan.conflicts) {
            console.log(`  - ${blocker}`);
        }
    }
    const disabled = Object.entries(plan.features)
        .filter(([, enabled]) => !enabled)
        .map(([id]) => id);
    console.log(
        disabled.length
            ? `Disabled optional features: ${disabled.join(', ')}`
            : 'Optional features: registry defaults'
    );
    console.log('Required features remain enabled. Shared source files are not removed.');
}

async function handleSolutionSetup(registry, solutionName, options) {
    const solutionData = loadSolution(registry, solutionName, { allowPreview: options.preview });
    const projectRoot = projectRootFromCwd();
    if (isInteractiveTerminal()) {
        await promptSolutionOptions(solutionData, options);
    } else if (!options.featuresExplicit) {
        options.featureSpec = options.featureSpec || null;
        console.log(`Using ${solutionName} feature defaults because no explicit selection was provided.`);
    }

    const result = applySolutionInstall(solutionData, projectRoot, options);
    printPlan(result.plan);

    if (result.dryRun) {
        console.log(`\nDry run only. Re-run with --apply to install the ${solutionName} solution.`);
        return result;
    }

    console.log(`\n${solutionName} source installed.`);
    const backend = backendTarget(solutionData);
    if (backend && result.environments[backend.id]) {
        console.log('Generated secrets and wrote application environment files.');
        const providers = result.environments[backend.id].providers || {};
        const providerText = Object.entries(providers)
            .map(([name, state]) => `${name}=${state}`)
            .join(', ');
        if (providerText) {
            console.log(`Provider states: ${providerText}`);
        }
    }
    if (solutionData.manifest.database) {
        console.log(`Next: aibit migrate ${solutionName}`);
        console.log(`Then: aibit migrate ${solutionName} --apply`);
    }
    return result;
}

async function handleSolutionUpdate(registry, solutionName, options, mode) {
    const solutionData = loadSolution(registry, solutionName, { allowPreview: options.preview });
    const projectRoot = projectRootFromCwd();
    const previous = readInstalledSolution(projectRoot, solutionName);
    if (!previous) {
        throw new Error(`${solutionName} is not installed in this project`);
    }
    options.targets = previous.targets;
    options.preserveFeatures = true;
    options.mode = mode;
    const result = applySolutionInstall(solutionData, projectRoot, options);
    printPlan(result.plan);
    if (result.dryRun) {
        console.log(`\nDry run only. Re-run with --apply to ${mode} ${solutionName}.`);
        return result;
    }
    for (const [target, item] of Object.entries(result.results)) {
        if (item.preserved.length) {
            console.log(
                `${target}: preserved ${item.preserved.length} customized file(s)`
            );
        }
    }
    console.log(`${solutionName} ${mode} completed without re-enabling disabled features.`);
    return result;
}

async function handleSolutionFeature(registry, solutionName, action, featureId, options) {
    const solutionData = loadSolution(registry, solutionName, { allowPreview: options.preview });
    const projectRoot = projectRootFromCwd();
    const previous = readInstalledSolution(projectRoot, solutionName);
    if (!previous) {
        throw new Error(`${solutionName} is not installed in this project`);
    }
    const next = applyFeatureToggle(
        solutionData,
        previous.features,
        featureId,
        action === 'enable'
    );
    if (!options.apply) {
        console.log(
            `\nFeature ${featureId} can be ${action}d on ${solutionName} at runtime.`
        );
        console.log('Shared source files and historical records will be preserved.');
        console.log('Dry run only. Re-run with --apply.');
        return;
    }
    const backend = backendTarget(solutionData);
    const serverDir = backend
        ? previous.destinations?.[backend.id]
        : previous.destinations?.server;
    if (serverDir) {
        const db = await applyFeatureConfigToDatabase(
            serverDir,
            next,
            `${solutionName}_platform`,
            solutionData.catalog
        );
        if (db.blocked) {
            throw new Error(db.reason);
        }
        if (!db.applied) {
            console.log(`Backend feature configuration pending: ${db.reason}`);
        }
    }
    previous.features = next;
    previous.updatedAt = new Date().toISOString();
    writeInstalledSolution(projectRoot, previous);
    writeAuthoritativeFeatureFile(previous);
    console.log(`\n${action === 'enable' ? 'Enabled' : 'Disabled'} ${featureId} on ${solutionName}.`);
}

async function handleSolutionMigrate(registry, solutionName, options) {
    const solutionData = loadSolution(registry, solutionName, { allowPreview: options.preview });
    const projectRoot = projectRootFromCwd();
    const previous = readInstalledSolution(projectRoot, solutionName);
    const backend = backendTarget(solutionData);
    const serverDir = backend
        ? previous?.destinations?.[backend.id]
        : previous?.destinations?.server;
    if (!serverDir) {
        throw new Error(`${solutionName} server is not installed in this project`);
    }
    const migrationsDirectory = solutionData.manifest.database?.migrationsDirectory
        || path.join('database', 'migrations');
    console.log(`${solutionName} migrations directory: ${path.join(serverDir, migrationsDirectory)}`);
    if (!options.apply) {
        console.log('Migration preview only. Re-run with --apply to migrate and bootstrap.');
        return;
    }

    await ensureSolutionDatabase(serverDir, `${solutionName}_platform`);
    runServerScript(
        serverDir,
        scriptNameFromCommand(solutionData.manifest.database?.migrateCommand, 'db:migrate')
    );

    const envFile = path.join(serverDir, '.env');
    let envText = fs.readFileSync(envFile, 'utf8');
    const { parseEnv } = require('./environment');
    const current = parseEnv(envText);
    if (!current.BOOTSTRAP_ADMIN_EMAIL) {
        envText += `${envText.endsWith('\n') ? '' : '\n'}BOOTSTRAP_ADMIN_EMAIL=admin@localhost.${solutionName}\n`;
    }
    if (!current.BOOTSTRAP_ADMIN_PASSWORD) {
        const passwordPrefix = solutionName === 'salon' ? 'Salon' : solutionName;
        const password = `${passwordPrefix}-${crypto.randomBytes(8).toString('hex')}`;
        envText += `${envText.endsWith('\n') ? '' : '\n'}BOOTSTRAP_ADMIN_PASSWORD=${password}\n`;
        console.log(`Generated bootstrap administrator password: ${password}`);
    }
    fs.writeFileSync(envFile, envText);

    if (solutionData.manifest.database?.bootstrapCommand) {
        runServerScript(
            serverDir,
            scriptNameFromCommand(solutionData.manifest.database.bootstrapCommand, 'db:bootstrap')
        );
    }
    const db = await applyFeatureConfigToDatabase(
        serverDir,
        previous.features,
        `${solutionName}_platform`,
        solutionData.catalog
    );
    if (!db.applied) {
        throw new Error(db.reason);
    }
    console.log(`${solutionName} migrations and bootstrap completed.`);
}

async function handleSolutionCommand(command, moduleNames, options, registry) {
    if (command === 'list') {
        printCatalog(registry);
        return true;
    }

    const solutions = registeredSolutionNames(registry);
    const mixed = moduleNames.some(name => solutions.includes(name)) &&
        moduleNames.some(name => !solutions.includes(name) && !['enable', 'disable'].includes(name));

    if (mixed && command !== 'feature') {
        throw new Error(
            'Install a complete business solution separately from reusable modules.'
        );
    }

    const solutionName = resolveRequestedSolution(command, moduleNames, registry);
    if (!solutionName) {
        return false;
    }

    if (command === 'setup' && moduleNames.length === 1 && moduleNames[0] === solutionName) {
        await handleSolutionSetup(registry, solutionName, options);
        return true;
    }
    if (moduleNames[0] === solutionName && ['update', 'repair'].includes(command)) {
        await handleSolutionUpdate(
            registry,
            solutionName,
            options,
            command === 'repair' ? 'repair' : 'update'
        );
        return true;
    }
    if (command === 'migrate' && moduleNames[0] === solutionName) {
        await handleSolutionMigrate(registry, solutionName, options);
        return true;
    }
    if (command === 'feature' && moduleNames[0] === 'list') {
        return false;
    }
    if (command === 'feature' && moduleNames[1] === solutionName) {
        if (moduleNames[0] !== 'enable' && moduleNames[0] !== 'disable') {
            throw new Error(
                'Usage: aibit feature list <product-id> | enable|disable <product-id> <feature> [--apply]'
            );
        }
        await handleSolutionFeature(
            registry,
            solutionName,
            moduleNames[0],
            moduleNames[2],
            options
        );
        return true;
    }
    if (moduleNames.includes(solutionName)) {
        throw new Error(
            `Install the ${solutionName} solution separately from reusable modules.`
        );
    }
    return false;
}

function parseSolutionTargets(raw) {
    return String(raw || '')
        .split(',')
        .map(item => item.trim())
        .filter(Boolean);
}

module.exports = {
    isSolutionCommand,
    isSalonCommand: isSolutionCommand,
    handleSolutionCommand,
    handleSalonCommand: handleSolutionCommand,
    parseSolutionTargets,
    parseSalonTargets: parseSolutionTargets,
    printCatalog
};
