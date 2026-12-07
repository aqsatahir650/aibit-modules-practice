
function resolveFeatures(definitions, selected = {}) {

    const resolved = {};
    const visiting = new Set();
    const visited = new Set();
    const automaticallyEnabled = [];

    for (const [id, definition] of Object.entries(definitions)) {

        resolved[id] =
            Boolean(definition.required) ||
            Boolean(selected[id] ?? definition.defaultEnabled);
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

    return {
        features: resolved,
        automaticallyEnabled
    };
}

module.exports = {
    resolveFeatures
};
