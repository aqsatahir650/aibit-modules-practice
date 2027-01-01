const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const EMAIL_FEATURE_HINTS = new Set([
    'email-verification',
    'email-otp',
    'forgot-password',
    'reset-password',
    'magic-link-login',
    'passwordless-login',
    'login-notifications',
    'change-email'
]);

function parseEnvFile(file) {
    const {
        parseEnv
    } = require('./environment');

    try {
        return parseEnv(fs.readFileSync(file, 'utf8'));
    } catch {
        return {};
    }
}

function selectedEmailFeatures(features = {}) {
    return Object.entries(features)
        .filter(([id, enabled]) => enabled && EMAIL_FEATURE_HINTS.has(id))
        .map(([id]) => id);
}

function featuresRequireEmail(features = {}, manifest = null) {
    const selected = selectedEmailFeatures(features);

    if (selected.length > 0) {
        return {
            required: true,
            features: selected
        };
    }

    if (!manifest?.features) {
        return {
            required: false,
            features: []
        };
    }

    // Fall back to manifest feature environment SMTP hints.
    const hinted = [];

    for (const [featureId, definition] of Object.entries(manifest.features)) {
        if (!features?.[featureId]) {
            continue;
        }

        const env = definition.environment || {};
        const needsSmtp = Object.keys(env).some(
            name => name.startsWith('SMTP_')
        );

        if (needsSmtp) {
            hinted.push(featureId);
        }
    }

    return {
        required: hinted.length > 0,
        features: hinted
    };
}

function smtpFromAddress(values = {}) {
    return String(
        values.SMTP_FROM_ADDRESS || values.SMTP_FROM_EMAIL || ''
    ).trim();
}

function hasValidSmtpConfig(values = {}) {
    return Boolean(
        String(values.SMTP_HOST || '').trim() &&
        smtpFromAddress(values)
    );
}

function hasValidWebhookConfig(values = {}) {
    return Boolean(
        String(values.EMAIL_WEBHOOK_URL || '').trim() &&
        String(values.EMAIL_WEBHOOK_API_KEY || '').trim() &&
        smtpFromAddress(values)
    );
}

function isProductionEnv(values = {}) {
    return String(values.NODE_ENV || process.env.NODE_ENV || '')
        .toLowerCase() === 'production';
}

/**
 * Resolve how email delivery should be configured for the selected features.
 * Reuses valid SMTP/webhook config; otherwise can select the explicit
 * development-only test provider when the operator opts in.
 */
function resolveEmailSetup({
    features = {},
    manifest = null,
    backendDir = null,
    emailProvider = null,
    allowTestProvider = null
} = {}) {
    const need = featuresRequireEmail(features, manifest);
    const envFile = backendDir
        ? path.join(backendDir, '.env')
        : null;
    const values = envFile ? parseEnvFile(envFile) : {};
    const production = isProductionEnv(values);

    if (!need.required) {
        return {
            status: 'not-required',
            action: 'none',
            features: [],
            provider: values.EMAIL_PROVIDER || null,
            production,
            values: {},
            message: 'Selected features do not require email delivery.'
        };
    }

    if (hasValidSmtpConfig(values) && (values.EMAIL_PROVIDER || 'smtp') !== 'test') {
        return {
            status: 'configured',
            action: 'preserve',
            features: need.features,
            provider: values.EMAIL_PROVIDER || 'smtp',
            production,
            values: {},
            message:
                `Reusing existing SMTP configuration for: ${need.features.join(', ')}.`
        };
    }

    if (
        hasValidWebhookConfig(values) &&
        values.EMAIL_PROVIDER === 'webhook'
    ) {
        return {
            status: 'configured',
            action: 'preserve',
            features: need.features,
            provider: 'webhook',
            production,
            values: {},
            message:
                `Reusing existing webhook email configuration for: ${need.features.join(', ')}.`
        };
    }

    if (values.EMAIL_PROVIDER === 'test') {
        if (production) {
            return {
                status: 'blocked',
                action: 'none',
                features: need.features,
                provider: 'test',
                production,
                values: {},
                message:
                    'EMAIL_PROVIDER=test is present but NODE_ENV=production. ' +
                    'Configure real SMTP or webhook credentials before deploying.'
            };
        }

        return {
            status: 'configured',
            action: 'preserve',
            features: need.features,
            provider: 'test',
            production,
            values: {},
            message:
                `Reusing development test email provider for: ${need.features.join(', ')}.`
        };
    }

    const explicitTest =
        emailProvider === 'test' ||
        allowTestProvider === true;

    const explicitSmtp =
        emailProvider === 'smtp' ||
        emailProvider === 'webhook';

    if (explicitTest) {
        if (production) {
            return {
                status: 'blocked',
                action: 'none',
                features: need.features,
                provider: null,
                production,
                values: {},
                message:
                    'Refusing to enable EMAIL_PROVIDER=test while NODE_ENV=production.'
            };
        }

        return {
            status: 'configured',
            action: 'write',
            features: need.features,
            provider: 'test',
            production,
            values: {
                EMAIL_PROVIDER: 'test',
                SMTP_FROM_ADDRESS:
                    smtpFromAddress(values) || 'auth@localhost.test'
            },
            message:
                'Configured development-only test email provider. ' +
                'OTPs are captured in-memory and available at /dev/email-outbox ' +
                'only with AUTH_DEV_EMAIL_ACCESS=true and the local AUTH_DEV_EMAIL_TOKEN.'
        };
    }

    if (explicitSmtp && !hasValidSmtpConfig(values) && emailProvider === 'smtp') {
        return {
            status: 'needs-credentials',
            action: 'none',
            features: need.features,
            provider: 'smtp',
            production,
            values: {},
            message:
                'SMTP was selected but SMTP_HOST and SMTP_FROM_ADDRESS or SMTP_FROM_EMAIL are missing.'
        };
    }

    return {
        status: 'unconfigured',
        action: production ? 'none' : 'prompt',
        features: need.features,
        provider: null,
        production,
        values: {},
        message:
            `Email delivery is required for: ${need.features.join(', ')}. ` +
            'Provide SMTP_HOST and SMTP_FROM_ADDRESS or SMTP_FROM_EMAIL, or explicitly choose the ' +
            'development-only test email provider.'
    };
}

function ensureDevEmailAuthorization(backendDir, apply) {
    const envFile = path.join(backendDir, '.env');
    const values = parseEnvFile(envFile);
    const written = [];

    if (!apply) {
        return written;
    }

    const {
        replaceEnvValue
    } = require('./environment');

    if (String(values.AUTH_DEV_EMAIL_ACCESS || '').toLowerCase() !== 'true') {
        replaceEnvValue(envFile, 'AUTH_DEV_EMAIL_ACCESS', 'true');
        written.push('AUTH_DEV_EMAIL_ACCESS');
    }

    if (!String(values.AUTH_DEV_EMAIL_TOKEN || '').trim()) {
        replaceEnvValue(
            envFile,
            'AUTH_DEV_EMAIL_TOKEN',
            crypto.randomBytes(32).toString('hex')
        );
        written.push('AUTH_DEV_EMAIL_TOKEN');
    }

    const exampleFile = path.join(backendDir, '.env.example');
    let example = '';
    try {
        example = fs.readFileSync(exampleFile, 'utf8');
    } catch {
        example = '';
    }

    const exampleLines = [];
    for (const name of ['AUTH_DEV_EMAIL_ACCESS', 'AUTH_DEV_EMAIL_TOKEN']) {
        if (!new RegExp(`^[\\t ]*(?:export\\s+)?${name}\\s*=`, 'm').test(example)) {
            exampleLines.push(`${name}=`);
        }
    }

    if (exampleLines.length) {
        const block =
            (example.endsWith('\n') || !example ? '' : '\n') +
            '\n# AiBit development email inspection\n' +
            exampleLines.join('\n') +
            '\n';

        if (!example) {
            fs.writeFileSync(exampleFile, block.trimStart(), 'utf8');
        } else {
            fs.appendFileSync(exampleFile, block, 'utf8');
        }
    }

    return written;
}

function ensureEmailEnvironment(options = {}) {
    const resolved = resolveEmailSetup(options);
    const apply = options.apply !== false;

    if (
        resolved.provider === 'test' &&
        !resolved.production &&
        options.backendDir &&
        apply
    ) {
        const authWritten = ensureDevEmailAuthorization(
            options.backendDir,
            true
        );

        if (resolved.action !== 'write') {
            return {
                ...resolved,
                changed: authWritten.length > 0,
                written: authWritten
            };
        }

        resolved.authWritten = authWritten;
    }

    if (
        resolved.action !== 'write' ||
        !options.backendDir ||
        !apply
    ) {
        return {
            ...resolved,
            changed: false,
            written: []
        };
    }

    const {
        replaceEnvValue
    } = require('./environment');

    const envFile = path.join(options.backendDir, '.env');
    const exampleFile = path.join(options.backendDir, '.env.example');
    const written = [];

    for (const [name, value] of Object.entries(resolved.values)) {
        replaceEnvValue(envFile, name, value);
        written.push(name);
    }

    let example = '';
    try {
        example = fs.readFileSync(exampleFile, 'utf8');
    } catch {
        example = '';
    }

    const exampleLines = [];

    for (const name of ['EMAIL_PROVIDER', 'SMTP_HOST', 'SMTP_FROM_ADDRESS']) {
        if (!new RegExp(`^[\\t ]*(?:export\\s+)?${name}\\s*=`, 'm').test(example)) {
            exampleLines.push(`${name}=`);
        }
    }

    if (exampleLines.length) {
        const block =
            (example.endsWith('\n') || !example ? '' : '\n') +
            '\n# AiBit email delivery\n' +
            exampleLines.join('\n') +
            '\n';

        if (!example) {
            fs.writeFileSync(exampleFile, block.trimStart(), 'utf8');
        } else {
            fs.appendFileSync(exampleFile, block, 'utf8');
        }
    }

    const authWritten = resolved.authWritten || [];

    return {
        ...resolved,
        changed: written.length > 0 || authWritten.length > 0,
        written: [...written, ...authWritten]
    };
}

async function promptEmailSetup(resolved) {
    if (
        !resolved ||
        resolved.status !== 'unconfigured' ||
        resolved.action !== 'prompt'
    ) {
        return {
            emailProvider: null,
            deferred: false
        };
    }

    const {
        isInteractiveTerminal
    } = require('./terminal');

    if (!isInteractiveTerminal()) {
        return {
            emailProvider: null,
            deferred: true
        };
    }

    const { select } = await import('@inquirer/prompts');

    const choice = await select({
        message:
            'Email delivery is required for selected authentication features. Choose a provider:',
        choices: [
            {
                name: 'Development test provider (captures emails in-memory; not for production)',
                value: 'test'
            },
            {
                name: 'I will configure real SMTP credentials myself',
                value: 'smtp-manual'
            },
            {
                name: 'Defer email configuration for now',
                value: 'defer'
            }
        ]
    });

    if (choice === 'test') {
        return {
            emailProvider: 'test',
            deferred: false
        };
    }

    return {
        emailProvider: null,
        deferred: choice === 'defer'
    };
}

module.exports = {
    EMAIL_FEATURE_HINTS,
    selectedEmailFeatures,
    featuresRequireEmail,
    smtpFromAddress,
    hasValidSmtpConfig,
    hasValidWebhookConfig,
    isProductionEnv,
    resolveEmailSetup,
    ensureEmailEnvironment,
    ensureDevEmailAuthorization,
    promptEmailSetup
};
