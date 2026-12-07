
const fs = require('node:fs');
const path = require('node:path');

function loadModuleManifest(moduleId) {

    const manifestDir = path.join(
        __dirname,
        '..',
        'manifests',
        moduleId
    );

    function readJson(filename) {

        return JSON.parse(
            fs.readFileSync(
                path.join(manifestDir, filename),
                'utf8'
            )
        );
    }

    const manifest = readJson('feature-manifest.json');

    if (
        manifest.module !== moduleId ||
        !Array.isArray(manifest.features)
    ) {
        throw new Error(
            `Invalid feature manifest for ${moduleId}`
        );
    }

    const ids = new Set();

    for (const feature of manifest.features) {

        if (!feature.id || ids.has(feature.id)) {
            throw new Error(
                `Invalid or duplicate feature ID: ${feature.id}`
            );
        }

        ids.add(feature.id);
    }

    const features = Object.fromEntries(
        manifest.features.map(feature => [
            feature.id,
            {
                label: feature.label || feature.id,
                required: Boolean(feature.required),
                defaultEnabled: Boolean(feature.defaultEnabled),
                dependencies: feature.dependencies || []
            }
        ])
    );

    const defaultConfig = readJson('default.config.json');

    const themePath = path.join(
        manifestDir,
        'default.theme.json'
    );

    const defaultTheme = fs.existsSync(themePath)
        ? readJson('default.theme.json')
        : null;

    return {
        features,
        defaultConfig,
        defaultTheme
    };
}

module.exports = {
    loadModuleManifest
};
