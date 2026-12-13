const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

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

function planEnvironment(manifest, project) {

    const requirements =
        manifest.environment?.backend || {};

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

        const configured =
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

        variables.push({
            name,
            required: Boolean(config.required),
            secret: Boolean(config.secret),
            generate: config.generate || false,
            bytes: config.bytes,
            detect: aliases,
            configured,
            documented: hasVariable(example, name),
            detectedFrom: detectedAlias || null,
            needsInput:
                Boolean(config.required) &&
                !configured &&
                !config.generate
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
                !variable.configured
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
        values = {}
    } = {}
) {

    const plan = planEnvironment(
        manifest,
        project
    );

    ensureGitignore(plan.directory);

    const exampleLines = [];
    const environmentLines = [];
    const generated = [];

    for (const variable of plan.variables) {

        if (!variable.documented) {
            exampleLines.push(`${variable.name}=`);
        }

        if (variable.configured) {
            continue;
        }

        if (
            applySecrets &&
            variable.generate
        ) {

            const secret = generateSecret(variable);

            environmentLines.push(
                `${variable.name}=${secret}`
            );

            generated.push(variable.name);
            continue;
        }

        if (
            Object.prototype.hasOwnProperty.call(
                values,
                variable.name
            )
        ) {

            const provided = values[variable.name];

            if (
                typeof provided !== 'string' ||
                !provided
            ) {
                throw new Error(
                    `Missing value for ${variable.name}`
                );
            }

            environmentLines.push(
                `${variable.name}=${provided}`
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
        project
    );

    return {
        ...refreshed,
        generatedSecrets: generated,
        // Never expose secret values in CLI output.
        variables: refreshed.variables.map(
            variable => ({
                name: variable.name,
                required: variable.required,
                secret: variable.secret,
                configured: variable.configured,
                documented: variable.documented,
                detectedFrom: variable.detectedFrom,
                needsInput: variable.needsInput
            })
        )
    };
}

module.exports = {
    planEnvironment,
    prepareEnvironment,
    generateSecret,
    ensureGitignore,
    parseEnv
};
