
function normalizeFeatureDefinitions(rawFeatures) {

    if (!rawFeatures) {
        return {};
    }

    if (Array.isArray(rawFeatures)) {

        return Object.fromEntries(
            rawFeatures.map(feature => {

                const id = feature.id || feature.name;

                return [
                    id,
                    {
                        id,
                        label:
                            feature.label ||
                            feature.name ||
                            id,
                        description:
                            feature.description || '',
                        required: Boolean(
                            feature.required
                        ),
                        defaultEnabled: Boolean(
                            feature.default ??
                            feature.defaultEnabled
                        ),
                        dependencies:
                            feature.dependencies ||
                            feature.requires ||
                            [],
                        conflicts:
                            feature.conflicts || [],
                        moduleDependencies:
                            feature.moduleDependencies ||
                            feature.modules ||
                            [],
                        files: feature.files || [],
                        npmDependencies:
                            feature.npmDependencies ||
                            feature.dependenciesNpm ||
                            {},
                        environment:
                            feature.environment || {},
                        migrations:
                            feature.migrations || [],
                        integration:
                            feature.integration || null,
                        configurable: feature.configurable !== false
                    }
                ];
            })
        );
    }

    return Object.fromEntries(
        Object.entries(rawFeatures).map(
            ([id, definition]) => [
                id,
                {
                    id,
                    label:
                        definition.label ||
                        definition.name ||
                        id,
                    description:
                        definition.description || '',
                    required: Boolean(
                        definition.required
                    ),
                    defaultEnabled: Boolean(
                        definition.default ??
                        definition.defaultEnabled
                    ),
                    dependencies:
                        definition.dependencies ||
                        definition.requires ||
                        [],
                    conflicts:
                        definition.conflicts || [],
                    moduleDependencies:
                        definition.moduleDependencies ||
                        definition.modules ||
                        [],
                    files: definition.files || [],
                    npmDependencies:
                        definition.npmDependencies ||
                        {},
                    environment:
                        definition.environment || {},
                    migrations:
                        definition.migrations || [],
                    integration:
                        definition.integration || null,
                    configurable:
                        definition.configurable !== false
                }
            ]
        )
    );
}

function resolveFeatures(definitionsInput, selected = {}) {

    const definitions = normalizeFeatureDefinitions(
        definitionsInput
    );

    const resolved = {};
    const visiting = new Set();
    const visited = new Set();
    const automaticallyEnabled = [];

    for (const [id, definition] of Object.entries(
        definitions
    )) {

        if (Object.prototype.hasOwnProperty.call(
            selected,
            id
        )) {
            resolved[id] = Boolean(selected[id]);
        } else {
            resolved[id] =
                Boolean(definition.required) ||
                Boolean(definition.defaultEnabled);
        }

        if (definition.required) {
            resolved[id] = true;
        }
    }

    function enable(id) {

        if (!Object.hasOwn(definitions, id)) {
            throw new Error(
                `Unknown feature dependency: ${id}`
            );
        }

        if (visiting.has(id)) {
            throw new Error(
                `Circular feature dependency detected: ${id}`
            );
        }

        if (visited.has(id)) {
            return;
        }

        visiting.add(id);

        if (!resolved[id]) {
            automaticallyEnabled.push(id);
        }

        resolved[id] = true;

        const dependencies =
            definitions[id].dependencies || [];

        for (const dependency of dependencies) {
            enable(dependency);
        }

        visiting.delete(id);
        visited.add(id);
    }

    for (const id of Object.keys(resolved)) {

        if (resolved[id]) {
            enable(id);
        }
    }

    for (const [id, enabled] of Object.entries(
        resolved
    )) {

        if (!enabled) {
            continue;
        }

        for (const conflict of
            definitions[id].conflicts || []
        ) {

            if (resolved[conflict]) {
                throw new Error(
                    `Conflicting features selected: ${id} and ${conflict}`
                );
            }
        }
    }

    return {
        features: resolved,
        automaticallyEnabled,
        definitions
    };
}

function selectableFeatures(definitionsInput) {

    const definitions = normalizeFeatureDefinitions(
        definitionsInput
    );

    return Object.entries(definitions)
        .filter(([, definition]) =>
            !definition.required &&
            definition.configurable !== false
        )
        .map(([id, definition]) => ({
            id,
            ...definition
        }));
}

module.exports = {
    resolveFeatures,
    normalizeFeatureDefinitions,
    selectableFeatures
};
