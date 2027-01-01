const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const {
    normalizeFeatureDefinitions,
    resolveFeatures
} = require('./feature-resolver');

const {
    getTablePrefixConfig,
    isValidTablePrefix
} = require('./table-prefix');

function readExistingFile(file) {

    try {

        const stat = fs.lstatSync(file);

        if (!stat.isFile() || stat.isSymbolicLink()) {

            throw new Error(
                `Unsafe configuration file: ${file}`
            );
        }

        return fs.readFileSync(file, 'utf8');

    } catch (error) {

        if (error.code === 'ENOENT') {
            return null;
        }

        throw error;
    }
}

function parseEnv(content) {

    const values = {};

    if (!content) {
        return values;
    }

    for (const line of content.split(/\r?\n/)) {

        const trimmed = line.trim();

        if (
            !trimmed ||
            trimmed.startsWith('#')
        ) {
            continue;
        }

        const match = trimmed.match(
            /^(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/
        );

        if (!match) {
            continue;
        }

        let value = match[2].trim();

        if (
            (
                value.startsWith('"') &&
                value.endsWith('"')
            ) ||
            (
                value.startsWith("'") &&
                value.endsWith("'")
            )
        ) {
            value = value.slice(1, -1);
        }

        values[match[1]] = value;
    }

    return values;
}

function hasVariable(content, name) {

    if (!content) {
        return false;
    }

    const pattern = new RegExp(
        `^\\s*(?:export\\s+)?${name}\\s*=`,
        'm'
    );

    return pattern.test(content);
}

function generateSecret(config = {}) {

    const bytes = Number.isSafeInteger(config.bytes)
        ? config.bytes
        : 32;

    if (bytes < 16 || bytes > 128) {
        throw new Error(
            'Invalid secret length'
        );
    }

    const buffer = crypto.randomBytes(bytes);

    if (config.generate === 'random-base64') {
        return buffer.toString('base64url');
    }

    return buffer.toString('hex');
}

/**
 * Matches @aqsatahir650/practice-core-node createSessionMiddleware:
 * secret must be a string with at least 32 UTF-8 bytes.
 */
function isStrongSessionSecret(value, minBytes = 32) {

    return (
        typeof value === 'string' &&
        Buffer.byteLength(value, 'utf8') >= minBytes
    );
}

function replaceEnvValue(file, name, value) {

    const existing = readExistingFile(file);

    if (existing === null) {

        fs.writeFileSync(
            file,
            `${name}=${value}\n`,
            {
                encoding: 'utf8',
                flag: 'wx'
            }
        );

        return;
    }

    const pattern = new RegExp(
        `^(\\s*(?:export\\s+)?${name}\\s*=).*$`,
        'm'
    );

    let next;

    if (pattern.test(existing)) {
        next = existing.replace(pattern, `$1${value}`);
    } else {
        const suffix =
            (existing.endsWith('\n') ? '' : '\n') +
            `${name}=${value}\n`;
        next = existing + suffix;
    }

    fs.writeFileSync(file, next, 'utf8');
}

function ensureGitignore(directory) {

    const gitignore = path.join(
        directory,
        '.gitignore'
    );

    const required = [
        '.env',
        '.env.*',
        '!.env.example'
    ];

    const existing = readExistingFile(gitignore);

    if (existing === null) {

        fs.writeFileSync(
            gitignore,
            required.join('\n') + '\n',
            {
                encoding: 'utf8',
                flag: 'wx'
            }
        );

        return {
            created: true,
            updated: false
        };
    }

    const lines = existing.split(/\r?\n/);
    const missing = required.filter(
        entry => !lines.includes(entry)
    );

    if (missing.length === 0) {
        return {
            created: false,
            updated: false
        };
    }

    const suffix =
        (existing.endsWith('\n') ? '' : '\n') +
        '\n# AiBit secrets\n' +
        missing.join('\n') +
        '\n';

    fs.appendFileSync(gitignore, suffix, 'utf8');

    return {
        created: false,
        updated: true
    };
}

const OPTIONAL_PROVIDER_PATTERN = /^(?:GOOGLE_|GITHUB_|SMTP_)/;
const GENERATED_SECRET_PATTERN =
    /^(?:JWT_|OTP_HMAC_|ENCRYPTION_)/;

/**
 * Backend requirements for a module, merged with the environment
 * declared by every selected feature.
 *
 * Optional provider settings (GOOGLE_*, GITHUB_*, SMTP_*) are never
 * required and never generated. JWT/OTP/ENCRYPTION secrets default to
 * generated random-hex values when missing.
 */
function collectEnvironmentRequirements(
    manifest,
    { features = null } = {}
) {

    const requirements = {};

    for (const [name, config] of Object.entries(
        manifest.environment?.backend || {}
    )) {
        requirements[name] = { ...config };
    }

    // Modules with prefixed tables (auth-advanced) keep the prefix in
    // the backend .env so the runtime mount and `migrate` agree.
    const prefixConfig = getTablePrefixConfig(manifest);

    if (prefixConfig && !requirements[prefixConfig.envVar]) {

        const fromProcess = process.env[prefixConfig.envVar];

        requirements[prefixConfig.envVar] = {
            required: false,
            secret: false,
            generate: false,
            default: isValidTablePrefix(fromProcess, prefixConfig.pattern)
                ? fromProcess
                : prefixConfig.default
        };
    }

    if (features && manifest.features) {

        const definitions = normalizeFeatureDefinitions(
            manifest.features
        );

        const resolved = resolveFeatures(
            definitions,
            features,
            { throwOnConstraintViolation: false }
        ).features;

        for (const [featureId, definition] of Object.entries(
            definitions
        )) {

            if (!resolved[featureId]) {
                continue;
            }

            for (const [name, config] of Object.entries(
                definition.environment || {}
            )) {

                const existing = requirements[name];

                requirements[name] = existing
                    ? {
                        ...config,
                        ...existing,
                        required: Boolean(
                            existing.required || config.required
                        )
                    }
                    : { ...config };
            }
        }
    }

    for (const [name, config] of Object.entries(requirements)) {

        if (OPTIONAL_PROVIDER_PATTERN.test(name)) {
            config.required = false;
            config.generate = false;
            continue;
        }

        if (
            GENERATED_SECRET_PATTERN.test(name) &&
            config.secret &&
            !config.generate
        ) {
            config.generate = 'random-hex';
            config.bytes = Number.isSafeInteger(config.bytes)
                ? config.bytes
                : 32;
        }
    }

    return requirements;
}

function planEnvironment(manifest, project, options = {}) {

    const requirements = collectEnvironmentRequirements(
        manifest,
        { features: options?.features || null }
    );

    const directory = fs.realpathSync(
        project.backend.directory
    );

    const exampleFile = path.join(
        directory,
        '.env.example'
    );

    const environmentFile = path.join(
        directory,
        '.env'
    );

    const example = readExistingFile(exampleFile);
    const environment =
        readExistingFile(environmentFile);

    const exampleValues = parseEnv(example);
    const environmentValues =
        parseEnv(environment);

        // Only project .env values count as configured.
        // Shell/process environment must not mask missing
        // project database configuration during planning.
        const combined = {
            ...environmentValues
        };

    const variables = [];

    for (const [name, config] of Object.entries(
        requirements
    )) {

        if (!/^[A-Z_][A-Z0-9_]*$/.test(name)) {

            throw new Error(
                `Invalid environment variable: ${name}`
            );
        }

        const aliases = Array.isArray(config.detect)
            ? config.detect
            : [name];

        const detectedAlias = aliases.find(
            alias =>
                Object.prototype.hasOwnProperty.call(
                    combined,
                    alias
                ) &&
                String(combined[alias]).length > 0
        );

        const present =
        Boolean(detectedAlias) ||
        (
            name === 'DB_PASSWORD' &&
            aliases.some(alias =>
                Object.prototype.hasOwnProperty.call(
                    combined,
                    alias
                )
            )
        );

        const rawValue = present
            ? String(
                combined[detectedAlias || name] ?? ''
            )
            : null;

        const requiresStrength =
            Boolean(config.generate) &&
            Boolean(config.secret);

        const strong = !requiresStrength ||
            !present ||
            isStrongSessionSecret(
                rawValue,
                Number(config.bytes) || 32
            );

        const emptySecret =
            requiresStrength &&
            present &&
            rawValue === '';

        const weakSecret =
            requiresStrength &&
            present &&
            !emptySecret &&
            !strong;

        const configured =
            present &&
            !weakSecret &&
            !emptySecret;

        const processConflict =
            requiresStrength &&
            Object.prototype.hasOwnProperty.call(
                process.env,
                name
            ) &&
            present &&
            String(process.env[name] || '') !==
                String(rawValue || '');

        variables.push({
            name,
            required: Boolean(config.required),
            secret: Boolean(config.secret),
            generate: config.generate || false,
            bytes: config.bytes,
            default: typeof config.default === 'string'
                ? config.default
                : null,
            declared: Object.prototype.hasOwnProperty.call(
                combined,
                name
            ),
            detect: aliases,
            configured,
            present,
            invalid:
                Boolean(weakSecret || emptySecret),
            strength: !present
                ? 'missing'
                : (
                    emptySecret
                        ? 'empty'
                        : (
                            weakSecret
                                ? 'weak'
                                : 'valid'
                        )
                ),
            processConflict: Boolean(processConflict),
            documented: hasVariable(example, name),
            detectedFrom: detectedAlias || null,
            needsInput:
                Boolean(config.required) &&
                !configured &&
                !config.generate &&
                !weakSecret &&
                !emptySecret,
            needsReplacement:
                Boolean(weakSecret || emptySecret)
        });
    }

    return {
        directory,
        exampleFile,
        environmentFile,
        variables,
        missingSecrets: variables.filter(
            variable =>
                variable.secret &&
                variable.generate &&
                !variable.present
        ),
        invalidSecrets: variables.filter(
            variable => variable.needsReplacement
        ),
        processConflicts: variables.filter(
            variable => variable.processConflict
        ),
        missingRequired: variables.filter(
            variable => variable.needsInput
        )
    };
}

function appendEnvLines(file, lines) {

    if (!lines.length) {
        return;
    }

    const existing = readExistingFile(file);
    const block =
        '\n# AiBit module requirements\n' +
        lines.join('\n') +
        '\n';

    if (existing === null) {

        fs.writeFileSync(
            file,
            block.trimStart(),
            {
                encoding: 'utf8',
                flag: 'wx'
            }
        );

        return;
    }

    fs.appendFileSync(file, block, 'utf8');
}

function prepareEnvironment(
    manifest,
    project,
    {
        applySecrets = true,
        values = {},
        replaceInvalidSecrets = false,
        features = null,
        resolvedDefaults = {}
    } = {}
) {

    const plan = planEnvironment(
        manifest,
        project,
        { features }
    );

    ensureGitignore(plan.directory);

    const exampleLines = [];
    const environmentLines = [];
    const generated = [];
    const replaced = [];
    const deferredInvalid = [];

    for (const variable of plan.variables) {

        if (!variable.documented) {
            exampleLines.push(`${variable.name}=`);
        }

        if (variable.configured) {
            continue;
        }

        if (
            variable.needsReplacement &&
            variable.generate
        ) {

            if (!replaceInvalidSecrets) {
                deferredInvalid.push(variable.name);
                continue;
            }

            if (!applySecrets) {
                deferredInvalid.push(variable.name);
                continue;
            }

            const secret = generateSecret(variable);

            replaceEnvValue(
                plan.environmentFile,
                variable.name,
                secret
            );

            replaced.push(variable.name);
            continue;
        }

        if (
            applySecrets &&
            variable.generate &&
            !variable.present
        ) {

            const secret = generateSecret(variable);

            environmentLines.push(
                `${variable.name}=${secret}`
            );

            generated.push(variable.name);
            continue;
        }

        if (
            !Object.prototype.hasOwnProperty.call(
                values,
                variable.name
            ) &&
            Object.prototype.hasOwnProperty.call(
                resolvedDefaults,
                variable.name
            ) &&
            !variable.present
        ) {
            const detected = resolvedDefaults[variable.name];

            if (typeof detected === 'string' && detected.length > 0) {
                environmentLines.push(
                    `${variable.name}=${detected}`
                );
                continue;
            }
        }

        if (
            Object.prototype.hasOwnProperty.call(
                values,
                variable.name
            )
        ) {

            const provided = values[variable.name];

            if (typeof provided !== 'string') {
                throw new Error(
                    `Missing value for ${variable.name}`
                );
            }

            // Empty string is valid for local DB_PASSWORD.
            if (
                !provided &&
                variable.name !== 'DB_PASSWORD'
            ) {
                throw new Error(
                    `Missing value for ${variable.name}`
                );
            }

            if (
                variable.generate &&
                variable.secret &&
                !isStrongSessionSecret(
                    provided,
                    Number(variable.bytes) || 32
                )
            ) {
                throw new Error(
                    `${variable.name} must be at least ` +
                    `${Number(variable.bytes) || 32} UTF-8 bytes`
                );
            }

            environmentLines.push(
                `${variable.name}=${provided}`
            );
            continue;
        }

        // Non-secret defaults (for example AUTH_TABLE_PREFIX) are
        // written once when the variable is not declared at all.
        if (
            variable.default !== null &&
            !variable.secret &&
            !variable.declared
        ) {
            environmentLines.push(
                `${variable.name}=${variable.default}`
            );
        }
    }

    appendEnvLines(plan.exampleFile, exampleLines);

    if (environmentLines.length > 0) {
        appendEnvLines(
            plan.environmentFile,
            environmentLines
        );
    }

    const refreshed = planEnvironment(
        manifest,
        project,
        { features }
    );

    return {
        ...refreshed,
        generatedSecrets: generated,
        replacedSecrets: replaced,
        deferredInvalidSecrets: deferredInvalid,
        // Never expose secret values in CLI output.
        variables: refreshed.variables.map(
            variable => ({
                name: variable.name,
                required: variable.required,
                secret: variable.secret,
                configured: variable.configured,
                strength: variable.strength,
                invalid: variable.invalid,
                needsReplacement:
                    variable.needsReplacement,
                processConflict:
                    variable.processConflict,
                documented: variable.documented,
                detectedFrom: variable.detectedFrom,
                needsInput: variable.needsInput
            })
        )
    };
}

async function promptMissingEnvironment(
    environmentPlan,
    {
        allowDefer = true
    } = {}
) {

    const missing =
        environmentPlan?.missingRequired || [];

    if (!missing.length) {
        return {
            values: {},
            deferred: false
        };
    }

    const {
        isInteractiveTerminal
    } = require('./terminal');

    if (!isInteractiveTerminal()) {
        return {
            values: {},
            deferred: true
        };
    }

    const { input, password, confirm } =
        await import('@inquirer/prompts');

    if (allowDefer) {

        const configure = await confirm({
            message:
                'Configure missing environment values now?',
            default: true
        });

        if (!configure) {
            return {
                values: {},
                deferred: true
            };
        }
    }

    const values = {};

    for (const variable of missing) {

        const message = `${variable.name}:`;

        if (variable.secret) {

            const value = await password({
                message,
                mask: '*'
            });

            // Intentionally empty local DB password is allowed.
            if (
                variable.name === 'DB_PASSWORD' ||
                (variable.detect || []).includes(
                    'DB_PASSWORD'
                )
            ) {
                values[variable.name] =
                    value == null ? '' : String(value);
            } else if (!value) {
                throw new Error(
                    `Missing value for ${variable.name}`
                );
            } else {
                values[variable.name] = String(value);
            }

        } else {

            const value = await input({
                message,
                validate: text =>
                    String(text || '').length > 0 ||
                    `${variable.name} is required`
            });

            values[variable.name] = String(value);
        }
    }

    return {
        values,
        deferred: false
    };
}

module.exports = {
    collectEnvironmentRequirements,
    planEnvironment,
    prepareEnvironment,
    promptMissingEnvironment,
    generateSecret,
    isStrongSessionSecret,
    replaceEnvValue,
    ensureGitignore,
    parseEnv
};
