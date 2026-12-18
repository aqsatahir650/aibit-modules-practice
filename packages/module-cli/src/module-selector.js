
const {
    resolveFeatures,
    selectableFeatures,
    normalizeFeatureDefinitions
} = require('./feature-resolver');

async function selectModules(catalog, statuses) {

    const { checkbox } =
        await import('@inquirer/prompts');

    const entries = Array.isArray(catalog)
        ? catalog.map(item => [
            item.name || item.id,
            item
        ])
        : Object.entries(catalog);

    return checkbox({

        message: 'Select modules to install or configure:',

        choices: entries.map(
            ([id, module]) => ({

                name:
                    `${module.title || module.name || id}` +
                    (
                        statuses?.[id]?.status
                            ? ` [${statuses[id].status}]`
                            : ''
                    ),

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

    const normalized = normalizeFeatureDefinitions(
        definitions
    );

    const optional = selectableFeatures(normalized);

    if (optional.length === 0) {
        return resolveFeatures(
            normalized,
            existingFeatures
        ).features;
    }

    const { checkbox } =
        await import('@inquirer/prompts');

    const choices = optional.map(definition => ({

        name: definition.description
            ? `${definition.label} — ${definition.description}`
            : definition.label,

        value: definition.id,

        checked: Boolean(
            existingFeatures[definition.id] ??
            definition.defaultEnabled
        )
    }));

    const selected = await checkbox({

        message: `Select optional ${moduleName} features:`,

        choices,

        pageSize: 20
    });

    const featureFlags = {};

    for (const [id, definition] of Object.entries(
        normalized
    )) {

        if (definition.required) {
            featureFlags[id] = true;
            continue;
        }

        if (!definition.configurable) {
            featureFlags[id] = Boolean(
                existingFeatures[id] ??
                definition.defaultEnabled
            );
            continue;
        }

        featureFlags[id] = selected.includes(id);
    }

    const result = resolveFeatures(
        normalized,
        featureFlags
    );

    if (result.automaticallyEnabled.length > 0) {

        console.log('\nRequired dependencies enabled:');

        for (const id of result.automaticallyEnabled) {

            console.log(`- ${normalized[id].label}`);
        }
    }

    return result.features;
}

module.exports = {
    selectModules,
    selectFeatures
};
