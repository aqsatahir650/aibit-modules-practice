'use strict';

function listPresetKeys(manifest) {
    return Object.keys(manifest?.presets?.catalog || {});
}

function normalizePresetKey(value) {
    return String(value || '').trim().toLowerCase();
}

function resolvePresetKey(manifest, requested, { required = false } = {}) {
    if (!manifest?.presets) {
        return null;
    }

    const keys = listPresetKeys(manifest);
    const key = normalizePresetKey(requested);

    if (!key) {
        if (required || manifest.presets.required) {
            throw new Error(
                `Select an industry preset with --preset <key>. ` +
                `Supported: ${keys.join(', ')}`
            );
        }
        return manifest.presets.default || null;
    }

    if (!keys.includes(key)) {
        throw new Error(
            `Unknown preset "${requested}". Supported: ${keys.join(', ')}`
        );
    }

    return key;
}

function presetFeatureDefaults(manifest, presetKey) {
    const catalog = manifest?.presets?.catalog || {};
    const preset = catalog[presetKey];
    if (!preset) {
        return {};
    }
    return { ...(preset.defaultFeatures || {}) };
}

function mergePresetSelections(manifest, selections = {}, presetKey = null) {
    if (!manifest?.presets || !presetKey) {
        return { ...(selections || {}) };
    }

    return {
        ...presetFeatureDefaults(manifest, presetKey),
        ...(selections || {})
    };
}

function presetConfiguration(manifest, presetKey) {
    return manifest?.presets?.catalog?.[presetKey] || null;
}

module.exports = {
    listPresetKeys,
    resolvePresetKey,
    presetFeatureDefaults,
    mergePresetSelections,
    presetConfiguration
};
