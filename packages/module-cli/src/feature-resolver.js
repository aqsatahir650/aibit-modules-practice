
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
                            feature.prerequisites ||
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
                        npmDependenciesTarget:
                            feature.npmDependenciesTarget ||
                            'frontend',
                        environment:
                            feature.environment || {},
                        migrations:
                            feature.migrations || [],
                        integration:
                            feature.integration || null,
                        configurable: feature.configurable !== false,
                        ...(feature.admin ? { admin: true } : {})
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
                        definition.prerequisites ||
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
                    npmDependenciesTarget:
                        definition.npmDependenciesTarget ||
                        'frontend',
                    environment:
                        definition.environment || {},
                    migrations:
                        definition.migrations || [],
                    integration:
                        definition.integration || null,
                    configurable:
                        definition.configurable !== false,
                    ...(definition.admin ? { admin: true } : {})
                }
            ]
        )
    );
}

/**
 * Validates manifest-level feature constraints against a resolved
 * feature map.
 *
 * featureConstraints.requireAnyOf is a list of groups; at least one
 * feature from every group must be enabled.
 */
function validateFeatureConstraints(
    manifestOrConstraints,
    resolvedFeatures
) {

    const constraints =
        manifestOrConstraints?.featureConstraints ||
        manifestOrConstraints ||
        {};

    const errors = [];

    const groups = Array.isArray(constraints.requireAnyOf)
        ? constraints.requireAnyOf
        : [];

    for (const group of groups) {

        if (!Array.isArray(group) || group.length === 0) {
            continue;
        }

        const satisfied = group.some(
            id => Boolean(resolvedFeatures?.[id])
        );

        if (!satisfied) {
            errors.push(
                'At least one of the following features must ' +
                `be enabled: ${group.join(', ')}`
            );
        }
    }

    return {
        ok: errors.length === 0,
        errors
    };
}

function resolveFeatures(
    definitionsInput,
    selected = {},
    options = {}
) {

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

    const constraintSource =
        options?.manifest?.featureConstraints ||
        options?.featureConstraints ||
        null;

    let constraintErrors = [];

    if (constraintSource) {

        constraintErrors = validateFeatureConstraints(
            constraintSource,
            resolved
        ).errors;

        if (
            constraintErrors.length > 0 &&
            options.throwOnConstraintViolation !== false
        ) {
            throw new Error(constraintErrors.join('\n'));
        }
    }

    return {
        features: resolved,
        automaticallyEnabled,
        definitions,
        constraintErrors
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

function parseBooleanFeatureValue(raw) {

    const value = String(raw).trim().toLowerCase();

    if (['1', 'true', 'yes', 'on', 'enable', 'enabled'].includes(value)) {
        return true;
    }

    if (['0', 'false', 'no', 'off', 'disable', 'disabled'].includes(value)) {
        return false;
    }

    throw new Error(
        `Invalid feature value: ${raw}`
    );
}

function parseFeaturesOption(raw, moduleNames = []) {

    const selections = {};

    if (raw == null || raw === '') {
        return selections;
    }

    const parts = String(raw)
        .split(',')
        .map(part => part.trim())
        .filter(Boolean);

    for (const part of parts) {

        const match = part.match(
            /^(?:([a-z][a-z0-9-]*):)?([a-z][a-z0-9-]*)=(.+)$/i
        );

        if (!match) {
            throw new Error(
                `Invalid --features entry: ${part}. ` +
                'Use feature=true|false or module:feature=true|false'
            );
        }

        const moduleName = match[1] || null;
        const featureId = match[2];
        const enabled = parseBooleanFeatureValue(match[3]);

        if (moduleName) {

            if (!selections[moduleName]) {
                selections[moduleName] = {};
            }

            selections[moduleName][featureId] = enabled;
            continue;
        }

        if (moduleNames.length === 1) {

            const only = moduleNames[0];

            if (!selections[only]) {
                selections[only] = {};
            }

            selections[only][featureId] = enabled;
            continue;
        }

        if (!moduleNames.length) {

            if (!selections['*']) {
                selections['*'] = {};
            }

            selections['*'][featureId] = enabled;
            continue;
        }

        throw new Error(
            `Feature "${featureId}" needs a module prefix ` +
            'when multiple modules are selected ' +
            `(example: auth:${featureId}=false)`
        );
    }

    return selections;
}

function mergeFeatureSelections(...parts) {

    const merged = {};

    for (const part of parts) {

        for (const [moduleName, features] of Object.entries(
            part || {}
        )) {

            if (moduleName === '*') {
                continue;
            }

            merged[moduleName] = {
                ...(merged[moduleName] || {}),
                ...features
            };
        }
    }

    const wildcard = parts
        .map(part => part?.['*'])
        .filter(Boolean);

    if (wildcard.length) {

        for (const moduleName of Object.keys(merged)) {
            for (const features of wildcard) {
                merged[moduleName] = {
                    ...features,
                    ...merged[moduleName]
                };
            }
        }
    }

    return merged;
}

function defaultFeatureSelections(definitionsInput) {

    return resolveFeatures(
        definitionsInput,
        {}
    ).features;
}

module.exports = {
    resolveFeatures,
    validateFeatureConstraints,
    normalizeFeatureDefinitions,
    selectableFeatures,
    parseFeaturesOption,
    mergeFeatureSelections,
    defaultFeatureSelections
};
