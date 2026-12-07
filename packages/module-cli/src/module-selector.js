
const {
    resolveFeatures
} = require('./feature-resolver');

async function selectModules(catalog, statuses) {

    const { checkbox } =
        await import('@inquirer/prompts');

    return checkbox({

        message: 'Select modules to install or configure:',

        choices: Object.entries(catalog).map(
            ([id, module]) => ({

                name: `${module.name} [${statuses[id].status}]`,

                value: id,

                checked: false
            })
        ),

        pageSize: 15,

        validate: selected =>
            selected.length > 0 ||
            'Select at least one module.'
    });
}

async function selectFeatures(
    moduleName,
    definitions,
    existingFeatures = {}
) {

    const { checkbox } =
        await import('@inquirer/prompts');

    const choices = Object.entries(definitions).map(
        ([id, definition]) => ({

            name: definition.required
                ? `${definition.label} (Required)`
                : definition.label,

            value: id,

            checked:
                Boolean(definition.required) ||
                Boolean(
                    existingFeatures[id] ??
                    definition.defaultEnabled
                ),

            disabled: definition.required
                ? 'Required'
                : false
        })
    );

    const selected = await checkbox({

        message: `Select ${moduleName} features:`,

        choices,

        pageSize: 20
    });

    const featureFlags = {};

    for (const [id, definition] of Object.entries(definitions)) {

        featureFlags[id] =
            Boolean(definition.required) ||
            selected.includes(id);
    }

    const result = resolveFeatures(
        definitions,
        featureFlags
    );

    if (result.automaticallyEnabled.length > 0) {

        console.log('\nRequired dependencies enabled:');

        for (const id of result.automaticallyEnabled) {

            console.log(`- ${definitions[id].label}`);
        }
    }

    return result.features;
}

module.exports = {
    selectModules,
    selectFeatures
};
