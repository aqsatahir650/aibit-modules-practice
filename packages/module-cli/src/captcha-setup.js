const fs = require('node:fs');
const path = require('node:path');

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

function isProductionEnv(values = {}) {
    return String(values.NODE_ENV || process.env.NODE_ENV || '')
        .toLowerCase() === 'production';
}

function isLocalCaptchaTestAllowed(values = {}) {
    const env = String(values.NODE_ENV || process.env.NODE_ENV || 'development')
        .toLowerCase();
    return env === 'development' || env === 'test';
}

function featuresRequireCaptcha(features = {}) {
    return Boolean(features?.captcha);
}

function hasTurnstileOrRecaptchaCredentials(values = {}, provider) {
    const siteKey = String(
        values.CAPTCHA_SITE_KEY ||
        values.NEXT_PUBLIC_CAPTCHA_SITE_KEY ||
        values.VITE_CAPTCHA_SITE_KEY ||
        ''
    ).trim();
    const secret = String(values.CAPTCHA_SECRET_KEY || '').trim();
    return Boolean(
        (provider === 'turnstile' || provider === 'recaptcha') &&
        siteKey &&
        secret
    );
}

function resolveCaptchaSetup({
    features = {},
    backendDir = null,
    captchaProvider = null
} = {}) {
    const required = featuresRequireCaptcha(features);
    const envFile = backendDir
        ? path.join(backendDir, '.env')
        : null;
    const values = envFile ? parseEnvFile(envFile) : {};
    const production = isProductionEnv(values);
    const currentProvider = String(values.CAPTCHA_PROVIDER || '').trim();

    if (!required) {
        return {
            status: 'not-required',
            action: 'none',
            provider: currentProvider || null,
            production,
            values: {},
            message: 'Selected features do not require CAPTCHA.'
        };
    }

    if (
        (currentProvider === 'turnstile' || currentProvider === 'recaptcha') &&
        hasTurnstileOrRecaptchaCredentials(values, currentProvider)
    ) {
        return {
            status: 'configured',
            action: 'preserve',
            provider: currentProvider,
            production,
            values: {},
            message: `Reusing existing ${currentProvider} CAPTCHA configuration.`
        };
    }

    if (currentProvider === 'test') {
        if (production || !isLocalCaptchaTestAllowed(values)) {
            return {
                status: 'blocked',
                action: 'none',
                provider: 'test',
                production,
                values: {},
                message:
                    'CAPTCHA_PROVIDER=test is present but this environment is not local development or testing. ' +
                    'Configure Turnstile or reCAPTCHA before deploying.'
            };
        }

        return {
            status: 'configured',
            action: 'preserve',
            provider: 'test',
            production,
            values: {},
            message: 'Reusing development test CAPTCHA provider.'
        };
    }

    if (captchaProvider === 'test') {
        if (production || !isLocalCaptchaTestAllowed(values)) {
            return {
                status: 'blocked',
                action: 'none',
                provider: null,
                production,
                values: {},
                message:
                    'Refusing to enable CAPTCHA_PROVIDER=test outside local development and testing.'
            };
        }

        return {
            status: 'configured',
            action: 'write',
            provider: 'test',
            production,
            values: {
                CAPTCHA_PROVIDER: 'test'
            },
            message:
                'Configured development-only test CAPTCHA provider. ' +
                'Production CAPTCHA verification is never bypassed.'
        };
    }

    if (captchaProvider === 'turnstile' || captchaProvider === 'recaptcha') {
        if (!hasTurnstileOrRecaptchaCredentials(values, captchaProvider)) {
            return {
                status: 'needs-credentials',
                action: 'write',
                provider: captchaProvider,
                production,
                values: {
                    CAPTCHA_PROVIDER: captchaProvider
                },
                message:
                    `${captchaProvider} was selected. Set CAPTCHA_SITE_KEY and CAPTCHA_SECRET_KEY before enabling public traffic.`
            };
        }

        return {
            status: 'configured',
            action: 'write',
            provider: captchaProvider,
            production,
            values: {
                CAPTCHA_PROVIDER: captchaProvider
            },
            message: `Configured ${captchaProvider} CAPTCHA provider.`
        };
    }

    return {
        status: 'unconfigured',
        action: production ? 'none' : 'prompt',
        provider: null,
        production,
        values: {},
        message:
            'CAPTCHA is enabled. Choose Cloudflare Turnstile, Google reCAPTCHA, ' +
            'or the development-only test provider.'
    };
}

function ensureCaptchaEnvironment(options = {}) {
    const resolved = resolveCaptchaSetup(options);
    const apply = options.apply !== false;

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
    for (const name of [
        'CAPTCHA_PROVIDER',
        'CAPTCHA_SITE_KEY',
        'CAPTCHA_SECRET_KEY'
    ]) {
        if (!new RegExp(`^[\\t ]*(?:export\\s+)?${name}\\s*=`, 'm').test(example)) {
            exampleLines.push(`${name}=`);
        }
    }

    if (exampleLines.length) {
        const block =
            (example.endsWith('\n') || !example ? '' : '\n') +
            '\n# AiBit CAPTCHA\n' +
            exampleLines.join('\n') +
            '\n';

        if (!example) {
            fs.writeFileSync(exampleFile, block.trimStart(), 'utf8');
        } else {
            fs.appendFileSync(exampleFile, block, 'utf8');
        }
    }

    return {
        ...resolved,
        changed: written.length > 0,
        written
    };
}

async function promptCaptchaSetup(resolved) {
    if (
        !resolved ||
        resolved.status !== 'unconfigured' ||
        resolved.action !== 'prompt'
    ) {
        return {
            captchaProvider: null,
            deferred: false
        };
    }

    const {
        isInteractiveTerminal
    } = require('./terminal');

    if (!isInteractiveTerminal()) {
        return {
            captchaProvider: null,
            deferred: true
        };
    }

    const { select } = await import('@inquirer/prompts');

    const choice = await select({
        message: 'CAPTCHA is enabled for selected authentication features. Choose a provider:',
        choices: [
            {
                name: 'Cloudflare Turnstile',
                value: 'turnstile'
            },
            {
                name: 'Google reCAPTCHA',
                value: 'recaptcha'
            },
            {
                name: 'Development test provider (not for production)',
                value: 'test'
            },
            {
                name: 'Defer CAPTCHA configuration for now',
                value: 'defer'
            }
        ]
    });

    if (choice === 'defer') {
        return {
            captchaProvider: null,
            deferred: true
        };
    }

    return {
        captchaProvider: choice,
        deferred: false
    };
}

module.exports = {
    featuresRequireCaptcha,
    isLocalCaptchaTestAllowed,
    resolveCaptchaSetup,
    ensureCaptchaEnvironment,
    promptCaptchaSetup
};
