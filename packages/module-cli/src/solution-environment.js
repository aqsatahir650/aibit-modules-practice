'use strict';

const fs = require('node:fs');
const path = require('node:path');

const {
    generateSecret,
    parseEnv,
    ensureGitignore
} = require('./environment');

function readTemplate(file) {
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

function upsertEnv(content, values) {
    let next = content.endsWith('\n') || content.length === 0
        ? content
        : `${content}\n`;
    const existing = parseEnv(content);

    for (const [name, value] of Object.entries(values)) {
        const line = `${name}=${value}`;
        if (Object.prototype.hasOwnProperty.call(existing, name)) {
            next = next.replace(
                new RegExp(`^${name}=.*$`, 'm'),
                line
            );
        } else {
            next += `${line}\n`;
        }
    }
    return next;
}

function providerState(envValues, providers = []) {
    const state = {};
    for (const provider of providers) {
        if (provider === 'stripe') {
            state.stripe = envValues.STRIPE_SECRET_KEY ? 'configured' : 'unconfigured';
        } else if (provider === 'smtp') {
            state.smtp = envValues.SMTP_HOST ? 'configured' : 'unconfigured';
        } else if (provider === 'google') {
            state.google = envValues.GOOGLE_CLIENT_IDS ? 'configured' : 'unconfigured';
        } else {
            state[provider] = 'unconfigured';
        }
    }
    return state;
}

function defaultUrls(options = {}) {
    const serverPort = Number(options.serverPort || 4000);
    const webPort = Number(options.webPort || 5173);
    const adminPort = Number(options.adminPort || 3001);
    const backendUrl = String(
        options.backendUrl || `http://localhost:${serverPort}`
    ).replace(/\/$/, '');
    const customerWebUrl = String(
        options.customerWebUrl || `http://localhost:${webPort}`
    ).replace(/\/$/, '');
    const adminWebUrl = String(
        options.adminWebUrl || `http://localhost:${adminPort}`
    ).replace(/\/$/, '');

    return {
        serverPort,
        webPort,
        adminPort,
        backendUrl,
        customerWebUrl,
        adminWebUrl,
        corsOrigins: [
            customerWebUrl,
            adminWebUrl,
            customerWebUrl.replace('localhost', '127.0.0.1'),
            adminWebUrl.replace('localhost', '127.0.0.1')
        ].filter((value, index, list) => list.indexOf(value) === index).join(',')
    };
}

function writeAppEnvironment(target, destination, urls, options = {}, manifest = {}) {
    const targetId = typeof target === 'string' ? target : target.id;
    const template = readTemplate(path.join(destination, '.env.example'));
    const envFile = path.join(destination, '.env');
    const hadEnv = fs.existsSync(envFile);
    const existing = hadEnv
        ? fs.readFileSync(envFile, 'utf8')
        : template;
    const current = parseEnv(existing);
    const values = {};
    const declared = [
        ...(manifest.installationUrlConfiguration?.[targetId] || []),
        ...(manifest.generatedSecrets || [])
    ];

    const assignIfPresent = (name, value) => {
        if (
            Object.prototype.hasOwnProperty.call(current, name) ||
            declared.includes(name) ||
            template.includes(`${name}=`)
        ) {
            values[name] = current[name] || value;
        }
    };

    assignIfPresent('VITE_API_URL', urls.backendUrl);
    assignIfPresent('NEXT_PUBLIC_API_URL', urls.backendUrl);
    assignIfPresent('VITE_SITE_URL', urls.customerWebUrl);
    assignIfPresent('PUBLIC_BASE_URL', urls.backendUrl);
    assignIfPresent('CUSTOMER_WEB_URL', urls.customerWebUrl);
    assignIfPresent('ADMIN_WEB_URL', urls.adminWebUrl);
    assignIfPresent('CORS_ORIGINS', urls.corsOrigins);
    assignIfPresent('PORT', String(urls.serverPort));

    if (template.includes('MYSQL_') || current.MYSQL_HOST != null) {
        values.MYSQL_HOST = current.MYSQL_HOST || options.mysqlHost || process.env.MYSQL_HOST || process.env.DB_HOST || '127.0.0.1';
        values.MYSQL_PORT = current.MYSQL_PORT || options.mysqlPort || process.env.MYSQL_PORT || process.env.DB_PORT || '3306';
        values.MYSQL_USER = current.MYSQL_USER || options.mysqlUser || process.env.MYSQL_USER || process.env.DB_USER || 'root';
        values.MYSQL_PASSWORD = current.MYSQL_PASSWORD != null && current.MYSQL_PASSWORD !== ''
            ? current.MYSQL_PASSWORD
            : (options.mysqlPassword || process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD || '');
        values.MYSQL_DATABASE = (!hadEnv && options.mysqlDatabase)
            ? options.mysqlDatabase
            : (current.MYSQL_DATABASE || options.mysqlDatabase || process.env.MYSQL_DATABASE || `${manifest.name || 'solution'}_platform`);
    }

    for (const secret of manifest.generatedSecrets || []) {
        values[secret] = current[secret] && String(current[secret]).length >= 32
            ? current[secret]
            : generateSecret({ bytes: 32 });
    }

    if (Object.keys(values).length === 0 && !hadEnv && template) {
        fs.writeFileSync(envFile, template.endsWith('\n') ? template : `${template}\n`);
    } else {
        fs.writeFileSync(envFile, upsertEnv(existing || template, values));
    }
    ensureGitignore(destination);
    const written = parseEnv(fs.readFileSync(envFile, 'utf8'));
    return {
        envFile,
        values: written,
        providers: providerState(written, manifest.externalProviders || [])
    };
}

module.exports = {
    defaultUrls,
    writeAppEnvironment,
    providerState
};
