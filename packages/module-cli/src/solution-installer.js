'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { hashFile, resolveSafePath } = require('./source-registry');
const { classifyFastifyBackend } = require('./framework-detect');
const {
    defaultFeatureSelection,
    parseSolutionFeatureSpec,
    enforceRequired,
    readInstalledSolution,
    writeInstalledSolution
} = require('./solution-features');
const {
    defaultUrls,
    writeAppEnvironment
} = require('./solution-environment');

const PROTECTED_NAMES = new Set(['.env', '.env.local']);
const PACKED_NAME_RESTORE = {
    _gitignore: '.gitignore',
    _npmignore: '.npmignore'
};

function restorePackedRelative(relative) {
    const parts = String(relative).split('/');
    const base = parts[parts.length - 1];
    if (PACKED_NAME_RESTORE[base]) {
        parts[parts.length - 1] = PACKED_NAME_RESTORE[base];
    }
    return parts.join('/');
}

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

function solutionIdOf(solutionData) {
    return solutionData.manifest.name;
}

function applicationTargets(solutionData) {
    return solutionData.manifest.applicationTargets || [];
}

function targetById(solutionData, targetId) {
    return applicationTargets(solutionData).find(item => item.id === targetId) || null;
}

function backendTarget(solutionData) {
    return applicationTargets(solutionData).find(item => item.framework === 'fastify')
        || applicationTargets(solutionData).find(item => item.id === 'server')
        || null;
}

function detectConflicts(projectRoot, solutionData) {
    const blockers = [];
    const solutionName = solutionIdOf(solutionData);
    const compatibility = solutionData.manifest.compatibility || {};
    const lockFile = path.join(projectRoot, 'aibit-lock.json');
    if (fs.existsSync(lockFile)) {
        try {
            const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
            const modules = Object.keys(lock.modules || lock || {});
            if (
                modules.includes('auth-advanced') &&
                compatibility.authAdvanced === 'incompatible-without-explicit-validation'
            ) {
                blockers.push(
                    `auth-advanced is installed. ${solutionName} authentication is independent and must not be combined without explicit validation.`
                );
            }
            if (
                modules.includes('booking') &&
                compatibility.universalBooking === 'independent-do-not-replace'
            ) {
                blockers.push(
                    `Universal Booking is installed. ${solutionName} booking remains independent and must not replace or duplicate it automatically.`
                );
            }
        } catch {
            // Ignore unreadable lock files; module tracking is advisory here.
        }
    }

    const trackingRoot = path.join(projectRoot, '.aibit');
    if (
        fs.existsSync(path.join(trackingRoot, 'auth-advanced')) &&
        compatibility.authAdvanced === 'incompatible-without-explicit-validation'
    ) {
        blockers.push(
            `auth-advanced tracking is present. Do not install ${solutionName} authentication beside it automatically.`
        );
    }
    return [...new Set(blockers)];
}

function resolveTargets(solutionData, options = {}) {
    const known = applicationTargets(solutionData).map(item => item.id);
    const requested = options.targets && options.targets.length
        ? options.targets
        : known;
    const unique = [...new Set(requested)];
    for (const target of unique) {
        assert(
            known.includes(target),
            `Unknown ${solutionIdOf(solutionData)} target: ${target}`
        );
    }
    unique.sort();
    return unique;
}

function destinationFor(projectRoot, solutionData, targetId, options = {}) {
    const override = options[`${targetId}Directory`];
    if (override) {
        return path.resolve(projectRoot, override);
    }
    const target = targetById(solutionData, targetId);
    if (target?.destination) {
        return path.join(projectRoot, ...String(target.destination).split('/'));
    }
    return path.join(projectRoot, 'apps', `${solutionIdOf(solutionData)}-${targetId}`);
}

function combinationValid(solutionData, targets, projectRoot, options = {}) {
    const key = [...targets].sort().join(',');
    const combinations = solutionData.manifest.supportedInstallationCombinations || [];
    const match = combinations.find(item => [...item.targets].sort().join(',') === key);
    if (match?.valid) {
        return { valid: true };
    }

    const backend = backendTarget(solutionData);
    const needsBackend = backend && !targets.includes(backend.id);
    if (needsBackend) {
        const existingServer = options[`${backend.id}Directory`]
            || destinationFor(projectRoot, solutionData, backend.id, options);
        const classified = backend.framework === 'fastify'
            ? classifyFastifyBackend(existingServer)
            : fs.existsSync(path.join(existingServer, 'package.json'));
        if (classified || options.backendUrl) {
            return { valid: true, independent: true };
        }
        return {
            valid: false,
            reason: match?.reason ||
                `Frontend installation requires a compatible ${solutionIdOf(solutionData)} backend or --backend-url.`
        };
    }

    if (!combinations.length) {
        return uniqueComplete(solutionData, targets)
            ? { valid: true }
            : {
                valid: false,
                reason: `Unsupported ${solutionIdOf(solutionData)} target combination: ${key}`
            };
    }

    return {
        valid: false,
        reason: match?.reason ||
            `Unsupported ${solutionIdOf(solutionData)} target combination: ${key}`
    };
}

function uniqueComplete(solutionData, targets) {
    const known = applicationTargets(solutionData).map(item => item.id).sort();
    return [...targets].sort().join(',') === known.join(',');
}

function listSourceFiles(directory, relative = '') {
    const files = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const next = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
            files.push(...listSourceFiles(path.join(directory, entry.name), next));
        } else if (entry.isFile()) {
            files.push(next);
        }
    }
    return files.sort();
}

function sourceForTarget(solutionData, targetId) {
    const target = targetById(solutionData, targetId);
    return target?.source || `apps/${targetId}`;
}

function copyTarget(solutionData, target, destination, mode, previousChecksums = {}) {
    const sourceRoot = resolveSafePath(
        solutionData.directory,
        sourceForTarget(solutionData, target)
    );
    const files = listSourceFiles(sourceRoot);
    const checksums = {};
    const copied = [];
    const skipped = [];
    const preserved = [];

    fs.mkdirSync(destination, { recursive: true });

    for (const relative of files) {
        const installedRelative = restorePackedRelative(relative);
        if (PROTECTED_NAMES.has(path.basename(installedRelative))) {
            skipped.push(installedRelative);
            continue;
        }
        const source = path.join(sourceRoot, ...relative.split('/'));
        const dest = path.join(destination, ...installedRelative.split('/'));
        const sourceHash = hashFile(source);
        checksums[installedRelative] = sourceHash;

        if (fs.existsSync(dest)) {
            const destHash = hashFile(dest);
            if (destHash === sourceHash) {
                skipped.push(installedRelative);
                continue;
            }
            const original = previousChecksums[installedRelative];
            if (mode === 'install') {
                preserved.push(installedRelative);
                continue;
            }
            if (original && destHash !== original) {
                preserved.push(installedRelative);
                continue;
            }
            if (mode === 'repair' && destHash !== sourceHash) {
                preserved.push(installedRelative);
                continue;
            }
        }

        fs.mkdirSync(path.dirname(dest), { recursive: true });
        if (fs.existsSync(dest) && mode !== 'install') {
            fs.copyFileSync(dest, `${dest}.aibit-backup`);
        }
        fs.copyFileSync(source, dest);
        copied.push(installedRelative);
    }

    return { copied, skipped, preserved, checksums };
}

function npmInvocation(args) {
    const npmCli = [
        process.env.npm_execpath,
        path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
    ].find(file => file && fs.existsSync(file) && /npm-cli\.js$/i.test(file));

    if (npmCli) {
        return { command: process.execPath, args: [npmCli, ...args], shell: false };
    }

    return {
        command: process.platform === 'win32' ? 'npm.cmd' : 'npm',
        args,
        shell: process.platform === 'win32'
    };
}

function runNpm(args, directory) {
    const invocation = npmInvocation(args);
    const result = spawnSync(invocation.command, invocation.args, {
        cwd: directory,
        stdio: 'inherit',
        windowsHide: true,
        shell: invocation.shell
    });
    if (result.status !== 0) {
        throw new Error(`npm ${args.join(' ')} failed in ${directory}`);
    }
}

function planSolutionInstall(solutionData, projectRoot, options = {}) {
    const solutionId = solutionIdOf(solutionData);
    const targets = resolveTargets(solutionData, options);
    const combination = combinationValid(
        solutionData,
        targets,
        projectRoot,
        options
    );
    const conflicts = detectConflicts(projectRoot, solutionData);
    const previous = readInstalledSolution(projectRoot, solutionId);
    const features = options.preserveFeatures && previous?.features
        ? previous.features
        : options.featureSelection
            ? enforceRequired(solutionData, options.featureSelection)
            : parseSolutionFeatureSpec(
                solutionData,
                options.featureSpec,
                previous?.features || defaultFeatureSelection(solutionData)
            );

    return {
        solution: solutionId,
        version: solutionData.manifest.version,
        targets,
        combination,
        conflicts,
        features,
        urls: defaultUrls(options),
        destinations: Object.fromEntries(
            targets.map(target => [
                target,
                destinationFor(projectRoot, solutionData, target, options)
            ])
        ),
        previous
    };
}

function applySolutionInstall(solutionData, projectRoot, options = {}) {
    const plan = planSolutionInstall(solutionData, projectRoot, options);
    assert(plan.combination.valid, plan.combination.reason);
    assert(plan.conflicts.length === 0, plan.conflicts.join(' '));

    if (!options.apply) {
        return { dryRun: true, plan };
    }

    const mode = options.mode || 'install';
    const results = {};
    const environments = {};

    for (const target of plan.targets) {
        const destination = plan.destinations[target];
        results[target] = copyTarget(
            solutionData,
            target,
            destination,
            mode,
            plan.previous?.checksums?.[target] || {}
        );
        environments[target] = writeAppEnvironment(
            target,
            destination,
            plan.urls,
            options,
            solutionData.manifest
        );
        if (!options.skipInstall) {
            const lock = path.join(destination, 'package-lock.json');
            runNpm(
                fs.existsSync(lock) ? ['ci', '--workspaces=false'] : ['install', '--workspaces=false'],
                destination
            );
        }
    }

    const backend = backendTarget(solutionData);
    const record = {
        schemaVersion: 1,
        solution: plan.solution,
        version: plan.version,
        kind: 'complete-business-solution',
        targets: plan.previous?.targets
            ? [...new Set([...(plan.previous.targets || []), ...plan.targets])]
            : plan.targets,
        destinations: {
            ...(plan.previous?.destinations || {}),
            ...plan.destinations
        },
        features: plan.features,
        checksums: {
            ...(plan.previous?.checksums || {}),
            ...Object.fromEntries(
                plan.targets.map(target => [target, results[target].checksums])
            )
        },
        urls: plan.urls,
        providers: (backend && environments[backend.id]?.providers)
            || plan.previous?.providers
            || {},
        selectiveInstallation: solutionData.manifest.selectiveInstallation || 'runtime-only',
        updatedAt: new Date().toISOString()
    };

    writeInstalledSolution(projectRoot, record);
    writeAuthoritativeFeatureFile(record);
    return { dryRun: false, plan, results, record, environments };
}

function writeAuthoritativeFeatureFile(record) {
    const backendId = record.destinations?.server
        ? 'server'
        : Object.keys(record.destinations || {}).find(id => record.destinations[id]);
    const serverDir = record.destinations?.server
        || (backendId ? record.destinations[backendId] : null);
    if (!serverDir || !fs.existsSync(serverDir)) {
        return;
    }
    const fileName = record.featureStateFile || `${record.solution}-features.json`;
    fs.writeFileSync(
        path.join(serverDir, fileName),
        `${JSON.stringify(record.features, null, 2)}\n`
    );
}

function branchModeFeature(catalog) {
    const features = catalog?.features || [];
    return features.find(feature => /\.multibranch$/.test(feature.id))
        || features.find(feature =>
            (feature.configuration || []).includes('branchMode') &&
            !feature.required
        )
        || null;
}

async function applyFeatureConfigToDatabase(
    serverDir,
    features,
    databaseName = null,
    catalog = null
) {
    const env = require('./environment').parseEnv(
        fs.existsSync(path.join(serverDir, '.env'))
            ? fs.readFileSync(path.join(serverDir, '.env'), 'utf8')
            : ''
    );
    let mysql;
    try {
        mysql = require(require.resolve('mysql2/promise', { paths: [serverDir] }));
    } catch {
        return { applied: false, reason: 'mysql2 is not installed in the solution server' };
    }

    const connection = await mysql.createConnection({
        host: env.MYSQL_HOST || '127.0.0.1',
        port: Number(env.MYSQL_PORT || 3306),
        user: env.MYSQL_USER || 'root',
        password: env.MYSQL_PASSWORD || '',
        database: env.MYSQL_DATABASE || databaseName || 'solution_platform'
    });

    try {
        const [tables] = await connection.query(
            "SHOW TABLES LIKE 'solution_settings'"
        );
        if (!tables.length) {
            return { applied: false, reason: 'solution_settings is not migrated yet' };
        }

        const branchFeature = branchModeFeature(catalog);
        if (branchFeature && features[branchFeature.id] === false) {
            const [salonTables] = await connection.query(
                "SHOW TABLES LIKE 'salons'"
            );
            if (salonTables.length) {
                const [countRows] = await connection.query(
                    'SELECT COUNT(*) AS c FROM salons WHERE deleted_at IS NULL AND is_active = 1'
                );
                if (Number(countRows[0]?.c || 0) > 1) {
                    return {
                        applied: false,
                        blocked: true,
                        reason: 'Single-branch mode cannot be enabled while more than one active salon exists.'
                    };
                }
            }
        }

        const [rows] = await connection.query(
            'SELECT setting_key FROM solution_settings WHERE setting_key = ?',
            ['features']
        );
        if (rows.length) {
            await connection.query(
                'UPDATE solution_settings SET setting_value = ? WHERE setting_key = ?',
                [JSON.stringify(features), 'features']
            );
        } else {
            await connection.query(
                'INSERT INTO solution_settings (setting_key, setting_value) VALUES (?, ?)',
                ['features', JSON.stringify(features)]
            );
        }

        if (branchFeature && typeof features[branchFeature.id] === 'boolean') {
            const [businessRows] = await connection.query(
                'SELECT setting_value FROM solution_settings WHERE setting_key = ?',
                ['business']
            );
            const business = businessRows.length
                ? JSON.parse(businessRows[0].setting_value || '{}')
                : {};
            business.branchMode = features[branchFeature.id] ? 'multi' : 'single';
            if (businessRows.length) {
                await connection.query(
                    'UPDATE solution_settings SET setting_value = ? WHERE setting_key = ?',
                    [JSON.stringify(business), 'business']
                );
            } else {
                await connection.query(
                    'INSERT INTO solution_settings (setting_key, setting_value) VALUES (?, ?)',
                    ['business', JSON.stringify(business)]
                );
            }
        }
        return { applied: true };
    } finally {
        await connection.end();
    }
}

function runServerScript(serverDir, script, extraEnv = {}) {
    const invocation = npmInvocation(['run', script]);
    const result = spawnSync(
        invocation.command,
        invocation.args,
        {
            cwd: serverDir,
            encoding: 'utf8',
            windowsHide: true,
            shell: invocation.shell,
            env: { ...process.env, ...extraEnv }
        }
    );
    if (result.stdout) {
        process.stdout.write(result.stdout);
    }
    if (result.stderr) {
        process.stderr.write(result.stderr);
    }
    if (result.status !== 0) {
        throw new Error(`npm run ${script} failed`);
    }
}

async function ensureSolutionDatabase(serverDir, databaseName = null) {
    const env = require('./environment').parseEnv(
        fs.existsSync(path.join(serverDir, '.env'))
            ? fs.readFileSync(path.join(serverDir, '.env'), 'utf8')
            : ''
    );
    const mysql = require(require.resolve('mysql2/promise', { paths: [serverDir] }));
    const connection = await mysql.createConnection({
        host: env.MYSQL_HOST || '127.0.0.1',
        port: Number(env.MYSQL_PORT || 3306),
        user: env.MYSQL_USER || 'root',
        password: env.MYSQL_PASSWORD || ''
    });
    const database = env.MYSQL_DATABASE || databaseName || 'solution_platform';
    try {
        await connection.query(
            `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
        );
        await connection.query(
            `ALTER DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
        );
    } finally {
        await connection.end();
    }
}

function scriptNameFromCommand(command, fallback) {
    const match = String(command || '').match(/npm run ([^\s]+)/);
    return match ? match[1] : fallback;
}

module.exports = {
    classifyFastifyBackend,
    detectConflicts,
    resolveTargets,
    combinationValid,
    destinationFor,
    backendTarget,
    planSolutionInstall,
    applySolutionInstall,
    writeAuthoritativeFeatureFile,
    applyFeatureConfigToDatabase,
    branchModeFeature,
    runServerScript,
    ensureSolutionDatabase,
    ensureSalonDatabase: ensureSolutionDatabase,
    scriptNameFromCommand
};
