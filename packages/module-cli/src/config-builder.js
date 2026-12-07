
function isObject(value) {

    return value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value);
}

function deepMerge(base, override) {

    const output = { ...base };

    if (!isObject(override)) {
        return output;
    }

    for (const [key, value] of Object.entries(override)) {

        if (
            key === '__proto__' ||
            key === 'constructor' ||
            key === 'prototype'
        ) {
            continue;
        }

        if (
            isObject(value) &&
            isObject(output[key])
        ) {

            output[key] = deepMerge(
                output[key],
                value
            );

        } else if (value !== undefined) {

            output[key] = value;
        }
    }

    return output;
}

function buildConfig(
    moduleId,
    defaultConfig,
    features,
    existingConfig = {}
) {

    const merged = deepMerge(
        defaultConfig || {},
        existingConfig
    );

    return {

        ...merged,

        module: moduleId,

        features: {

            ...(merged.features || {}),

            ...features
        }
    };
}

module.exports = {
    buildConfig,
    deepMerge
};
