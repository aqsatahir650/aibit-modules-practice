const fs = require('node:fs');
const path = require('node:path');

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

    const example = readExistingFile(
        exampleFile
    );

    const environment = readExistingFile(
        environmentFile
    );

    const variables = [];

    for (const [name, config] of Object.entries(
        requirements
    )) {

        if (!/^[A-Z_][A-Z0-9_]*$/.test(name)) {

            throw new Error(
                `Invalid environment variable: ${name}`
            );
        }

        const pattern = new RegExp(
            `^\\s*(?:export\\s+)?${name}\\s*=`,
            'm'
        );

        variables.push({

            name,

            required: Boolean(config.required),

            secret: Boolean(config.secret),

            configured:
                Boolean(
                    environment &&
                    pattern.test(environment)
                ),

            documented:
                Boolean(
                    example &&
                    pattern.test(example)
                )
        });
    }

    return {

        exampleFile,

        environmentFile,

        variables
    };
}

function prepareEnvironment(manifest, project) {

    const plan = planEnvironment(
        manifest,
        project
    );

    const missing = plan.variables.filter(
        variable => !variable.documented
    );

    if (missing.length > 0) {

        const existing = readExistingFile(
            plan.exampleFile
        );

        const lines = missing.map(
            variable => `${variable.name}=`
        );

        const content =
            '\n# AiBit module requirements\n' +
            lines.join('\n') +
            '\n';

        if (existing === null) {

            fs.writeFileSync(

                plan.exampleFile,

                content,

                {
                    encoding: 'utf8',
                    flag: 'wx'
                }
            );

        } else {

            fs.appendFileSync(
                plan.exampleFile,
                content,
                'utf8'
            );
        }
    }

    return planEnvironment(
        manifest,
        project
    );
}

module.exports = {

    planEnvironment,

    prepareEnvironment
};