'use strict';

const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

const {
    loadModule,
    loadSolution
} = require('./source-registry');
const {
    normalizeFeatureDefinitions,
    resolveFeatures
} = require('./feature-resolver');
const {
    readInstalledSolution
} = require('./solution-features');
const {
    parseEnv
} = require('./environment');
const {
    discontinuedModuleMessage
} = require('./legacy-modules');
const {
    detectProjectPaths
} = require('./project-config');
const {
    backendTarget
} = require('./solution-installer');

function readJsonIfExists(file) {
    if (!file || !fs.existsSync(file)) {
        return null;
    }
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readEnvFile(file) {
    if (!file || !fs.existsSync(file)) {
        return {};
    }
    return parseEnv(fs.readFileSync(file, 'utf8'));
}

function fetchJson(url, timeoutMs = 1500) {
    return new Promise(resolve => {
        let settled = false;
        const finish = value => {
            if (!settled) {
                settled = true;
                resolve(value);
            }
        };
        try {
            const parsed = new URL(url);
            const client = parsed.protocol === 'https:' ? https : http;
            const req = client.get(parsed, { timeout: timeoutMs }, res => {
                let body = '';
                res.on('data', chunk => {
                    body += chunk;
                });
                res.on('end', () => {
                    if (res.statusCode < 200 || res.statusCode >= 300) {
                        finish(null);
                        return;
                    }
                    try {
                        finish(JSON.parse(body));
                    } catch {
                        finish(null);
                    }
                });
            });
            req.on('timeout', () => {
                req.destroy();
                finish(null);
            });
            req.on('error', () => finish(null));
        } catch {
            finish(null);
        }
    });
}

function unwrapConfig(payload) {
    if (!payload || typeof payload !== 'object') {
        return null;
    }
    if (payload.data && typeof payload.data === 'object') {
        return payload.data;
    }
    return payload;
}

function findModuleInstallation(moduleName) {
    const candidates = [];
    try {
        const project = detectProjectPaths();
        if (project.frontendDir) {
            candidates.push(path.join(
                project.frontendDir,
                'aibit-integration',
                moduleName,
                'installation.json'
            ));
        }
    } catch {
        // Listing can still show registry definitions without a hybrid project.
    }

    const cwd = process.cwd();
    candidates.push(path.join(cwd, 'aibit-integration', moduleName, 'installation.json'));
    candidates.push(path.join(cwd, 'frontend', 'aibit-integration', moduleName, 'installation.json'));

    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return {
                record: readJsonIfExists(candidate),
                recordFile: candidate,
                frontendRoot: path.resolve(candidate, '..', '..', '..'),
                backendRoot: null
            };
        }
    }

    try {
        const project = detectProjectPaths();
        return {
            record: null,
            recordFile: null,
            frontendRoot: project.frontendDir || null,
            backendRoot: project.backendDir || null,
            project
        };
    } catch {
        return {
            record: null,
            recordFile: null,
            frontendRoot: null,
            backendRoot: null
        };
    }
}

function moduleFeatureInstalled(definition, installation) {
    if (!installation?.record) {
        return false;
    }
    const files = definition.files || [];
    if (!files.length || !installation.frontendRoot) {
        return true;
    }
    return files.every(sourcePath => {
        let relative = sourcePath;
        let root = installation.frontendRoot;
        if (sourcePath.startsWith('frontend/')) {
            relative = `src/modules/${installation.record.module}/` + sourcePath.slice('frontend/'.length);
        } else if (sourcePath.startsWith('admin/')) {
            relative = `src/modules/auth-admin/` + sourcePath.slice('admin/'.length);
        } else if (sourcePath.startsWith('backend/')) {
            if (!installation.backendRoot) {
                return true;
            }
            root = installation.backendRoot;
            relative = `modules/${installation.record.module}/` + sourcePath.slice('backend/'.length);
        } else {
            return true;
        }
        return fs.existsSync(path.join(root, ...relative.split('/')));
    });
}

function envConfigured(requiredNames, envValues) {
    if (!requiredNames.length) {
        return Object.keys(envValues).length ? 'n/a' : 'unverified';
    }
    if (!Object.keys(envValues).length) {
        return 'unverified';
    }
    const missing = requiredNames.filter(name => !String(envValues[name] || '').trim());
    return missing.length ? 'unconfigured' : 'configured';
}

function moduleRequiredEnv(definition) {
    const environment = definition.environment || {};
    if (Array.isArray(environment)) {
        return environment;
    }
    return Object.entries(environment)
        .filter(([, config]) => config && config.required)
        .map(([name]) => name);
}

async function readSolutionRuntime(solutionData, installed) {
    const backend = backendTarget(solutionData);
    const serverDir = backend
        ? installed?.destinations?.[backend.id]
        : installed?.destinations?.server;
    const envValues = serverDir
        ? readEnvFile(path.join(serverDir, '.env'))
        : {};

    if (!serverDir) {
        return { verified: false, envValues };
    }

    let mysql;
    try {
        mysql = require(require.resolve('mysql2/promise', { paths: [serverDir] }));
    } catch {
        return { verified: false, envValues };
    }

    try {
        const connection = await mysql.createConnection({
            host: envValues.MYSQL_HOST || '127.0.0.1',
            port: Number(envValues.MYSQL_PORT || 3306),
            user: envValues.MYSQL_USER || 'root',
            password: envValues.MYSQL_PASSWORD || '',
            database: envValues.MYSQL_DATABASE || `${solutionData.manifest.name}_platform`
        });
        try {
            const [tables] = await connection.query("SHOW TABLES LIKE 'solution_settings'");
            if (!tables.length) {
                return { verified: false, envValues };
            }
            const [featureRows] = await connection.query(
                'SELECT setting_value FROM solution_settings WHERE setting_key = ?',
                ['features']
            );
            const [businessRows] = await connection.query(
                'SELECT setting_value FROM solution_settings WHERE setting_key = ?',
                ['business']
            );
            const stored = featureRows[0]
                ? JSON.parse(featureRows[0].setting_value)
                : {};
            const business = businessRows[0]
                ? JSON.parse(businessRows[0].setting_value)
                : {};
            const features = {};
            for (const feature of solutionData.catalog.features || []) {
                const enabled = feature.required
                    ? true
                    : stored[feature.id] == null
                        ? Boolean(feature.defaultEnabled)
                        : Boolean(stored[feature.id]);
                features[feature.id] = {
                    id: feature.id,
                    installed: true,
                    enabled,
                    configured: true,
                    available: enabled
                };
            }
            return {
                verified: true,
                source: 'database',
                features,
                business,
                envValues
            };
        } finally {
            await connection.end();
        }
    } catch {
        return { verified: false, envValues };
    }
}

function solutionConfigured(feature, runtime) {
    const providers = feature.providers || [];
    const envValues = runtime.envValues || {};
    if (providers.includes('stripe')) {
        if (!('STRIPE_SECRET_KEY' in envValues) && !runtime.verified) {
            return 'unverified';
        }
        return envValues.STRIPE_SECRET_KEY ? 'configured' : 'unconfigured';
    }
    if (providers.includes('google')) {
        if (!('GOOGLE_CLIENT_IDS' in envValues) && !runtime.verified) {
            return 'unverified';
        }
        return envValues.GOOGLE_CLIENT_IDS ? 'configured' : 'unconfigured';
    }
    if (
        /\.multibranch$/.test(feature.id) ||
        ((feature.configuration || []).includes('branchMode') && !feature.required)
    ) {
        if (!runtime.verified) {
            return 'unverified';
        }
        const enabled = runtime.features?.[feature.id]?.enabled;
        const mode = runtime.business?.branchMode;
        if (enabled === true) {
            return mode === 'multi' ? 'configured' : 'unconfigured';
        }
        if (enabled === false) {
            return mode === 'single' || !mode ? 'configured' : 'unconfigured';
        }
        return 'unverified';
    }
    if (runtime.verified && runtime.features?.[feature.id] && typeof runtime.features[feature.id].configured === 'boolean') {
        return runtime.features[feature.id].configured ? 'configured' : 'unconfigured';
    }
    if ((feature.environment || []).length) {
        return envConfigured(feature.environment, runtime.envValues || {});
    }
    return 'n/a';
}

function runtimeAvailability(recordedEnabled, runtimeState) {
    if (!runtimeState || runtimeState.verified !== true) {
        return 'unverified';
    }
    if (typeof runtimeState.available === 'boolean') {
        return runtimeState.available ? 'available' : 'unavailable';
    }
    if (typeof runtimeState.enabled === 'boolean') {
        return runtimeState.enabled ? 'available' : 'unavailable';
    }
    if (typeof recordedEnabled === 'boolean') {
        return 'unverified';
    }
    return 'unverified';
}

function printFeatureTable(productId, rows) {
    console.log(`\nFeatures for ${productId}`);
    console.log('Enabled/disabled is the recorded installation selection.');
    console.log('Runtime availability is shown only when runtime state can be verified.');
    console.table(rows);
}

async function listSolutionFeatures(registry, solutionName, options) {
    const solutionData = loadSolution(registry, solutionName, { allowPreview: options.preview });
    const installed = readInstalledSolution(fs.realpathSync(process.cwd()), solutionName);
    const runtime = installed
        ? await readSolutionRuntime(solutionData, installed)
        : { verified: false, envValues: {} };
    const recorded = installed?.features || {};

    const rows = (solutionData.catalog.features || []).map(feature => {
        const recordedEnabled = installed
            ? (feature.required ? true : recorded[feature.id] === true)
            : null;
        const runtimeState = runtime.verified ? runtime.features?.[feature.id] : null;
        return {
            'Feature ID': feature.id,
            'Feature name': feature.name || feature.id,
            'Required or optional': feature.required ? 'required' : 'optional',
            Installed: installed ? 'yes' : 'no',
            'Enabled or disabled': installed
                ? (recordedEnabled ? 'enabled' : 'disabled')
                : 'not installed',
            'Configured status': installed
                ? solutionConfigured(feature, runtime)
                : 'n/a',
            'Runtime availability': installed
                ? runtimeAvailability(recordedEnabled, runtimeState ? { ...runtimeState, verified: true } : { verified: false })
                : 'unverified'
        };
    });

    printFeatureTable(solutionName, rows);
    return rows;
}

async function readModuleRuntime(moduleName, installation) {
    const backendRoot = installation.backendRoot;
    if (!backendRoot) {
        return { verified: false, envValues: {} };
    }
    const envValues = {
        ...readEnvFile(path.join(backendRoot, '.env')),
        ...readEnvFile(path.join(installation.frontendRoot || '', '.env'))
    };
    const port = envValues.PORT || envValues.SERVER_PORT;
    const baseUrl = String(
        envValues.APP_URL ||
        envValues.API_URL ||
        (port ? `http://127.0.0.1:${port}` : '')
    ).replace(/\/$/, '');
    if (!baseUrl) {
        return { verified: false, envValues };
    }
    const payload = unwrapConfig(await fetchJson(`${baseUrl}/config`))
        || unwrapConfig(await fetchJson(`${baseUrl}/api/config`));
    if (!payload) {
        return { verified: false, envValues };
    }
    const features = {};
    if (payload.featureCatalog && Array.isArray(payload.featureCatalog)) {
        for (const item of payload.featureCatalog) {
            features[item.id] = {
                enabled: Boolean(item.enabled),
                available: Boolean(item.enabled),
                configured: true
            };
        }
    } else if (payload.features && typeof payload.features === 'object') {
        for (const [id, enabled] of Object.entries(payload.features)) {
            features[id] = {
                enabled: Boolean(enabled),
                available: Boolean(enabled),
                configured: true
            };
        }
    } else {
        return { verified: false, envValues };
    }
    return {
        verified: true,
        features,
        envValues
    };
}

async function listModuleFeatures(registry, moduleName, options) {
    const discontinued = discontinuedModuleMessage(moduleName);
    if (discontinued) {
        throw new Error(discontinued);
    }
    const moduleData = loadModule(registry, moduleName, { allowPreview: options.preview });
    const definitions = normalizeFeatureDefinitions(moduleData.manifest.features);
    const installation = findModuleInstallation(moduleName);
    if (installation.record && !installation.backendRoot) {
        try {
            const project = detectProjectPaths();
            installation.backendRoot = project.backendDir || null;
            installation.frontendRoot = project.frontendDir || installation.frontendRoot;
        } catch {
            // Backend detection is optional for listing.
        }
    }
    const recorded = installation.record
        ? resolveFeatures(definitions, installation.record.features || {}, {
            manifest: moduleData.manifest
        }).features
        : {};
    const runtime = installation.record
        ? await readModuleRuntime(moduleName, installation)
        : { verified: false, envValues: {} };
    const envValues = runtime.envValues || {};

    const rows = Object.values(definitions).map(definition => {
        const recordedEnabled = installation.record
            ? (definition.required ? true : recorded[definition.id] === true)
            : null;
        const runtimeState = runtime.verified ? runtime.features?.[definition.id] : null;
        return {
            'Feature ID': definition.id,
            'Feature name': definition.label || definition.id,
            'Required or optional': definition.required ? 'required' : 'optional',
            Installed: moduleFeatureInstalled(definition, installation) ? 'yes' : 'no',
            'Enabled or disabled': installation.record
                ? (recordedEnabled ? 'enabled' : 'disabled')
                : 'not installed',
            'Configured status': installation.record
                ? envConfigured(moduleRequiredEnv(definition), envValues)
                : 'n/a',
            'Runtime availability': installation.record
                ? runtimeAvailability(recordedEnabled, runtimeState ? { ...runtimeState, verified: true } : { verified: false })
                : 'unverified'
        };
    });

    printFeatureTable(moduleName, rows);
    return rows;
}

async function handleFeatureList(registry, productId, options = {}) {
    if (!productId) {
        throw new Error('Usage: aibit feature list <product-id>');
    }
    const solutions = (registry.solutions || []).map(item => item.name);
    if (solutions.includes(productId)) {
        return listSolutionFeatures(registry, productId, options);
    }
    const modules = (registry.modules || []).map(item => item.name);
    if (modules.includes(productId) || discontinuedModuleMessage(productId)) {
        return listModuleFeatures(registry, productId, options);
    }
    throw new Error(`Unknown product: ${productId}`);
}

module.exports = {
    handleFeatureList,
    listSolutionFeatures,
    listModuleFeatures
};
