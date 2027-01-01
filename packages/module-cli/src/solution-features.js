'use strict';

const fs = require('node:fs');
const path = require('node:path');

function solutionIdOf(solutionData) {
    return solutionData.manifest.name;
}

function catalogFeatures(solutionData) {
    return solutionData.catalog.features || [];
}

function featureById(solutionData, featureId) {
    return catalogFeatures(solutionData).find(item => item.id === featureId) || null;
}

function resolveFeatureId(solutionData, rawId) {
    const value = String(rawId || '').trim();
    const solutionId = solutionIdOf(solutionData);
    if (!value) {
        throw new Error('A feature identifier is required');
    }
    if (featureById(solutionData, value)) {
        return value;
    }
    const prefixed = value.startsWith(`${solutionId}.`)
        ? value
        : `${solutionId}.${value}`;
    if (featureById(solutionData, prefixed)) {
        return prefixed;
    }
    const unavailable = (solutionData.catalog.unavailable || [])
        .find(item => item.id === value || item.id === prefixed);
    if (unavailable) {
        throw new Error(
            `Feature ${unavailable.id} is unavailable: ${unavailable.reason}`
        );
    }
    throw new Error(`Unknown ${solutionId} feature: ${value}`);
}

function defaultFeatureSelection(solutionData) {
    const selection = {};
    for (const feature of catalogFeatures(solutionData)) {
        selection[feature.id] = feature.required ? true : Boolean(feature.defaultEnabled);
    }
    return selection;
}

function parseSolutionFeatureSpec(solutionData, spec, previous = null) {
    const solutionId = solutionIdOf(solutionData);
    const selection = {
        ...(previous || defaultFeatureSelection(solutionData))
    };

    if (!spec) {
        return enforceRequired(solutionData, selection);
    }

    for (const part of String(spec).split(',')) {
        const trimmed = part.trim();
        if (!trimmed) {
            continue;
        }
        const [rawId, rawValue] = trimmed.split('=');
        const featureId = resolveFeatureId(
            solutionData,
            String(rawId || '').replace(new RegExp(`^${solutionId}:`), `${solutionId}.`)
        );
        const feature = featureById(solutionData, featureId);
        const enabled = rawValue == null
            ? true
            : !['false', '0', 'no', 'off'].includes(String(rawValue).trim().toLowerCase());

        if (feature.required && !enabled) {
            throw new Error(`Required feature cannot be disabled: ${featureId}`);
        }
        selection[featureId] = enabled;
    }

    return enforceRequired(solutionData, selection);
}

function enforceRequired(solutionData, selection) {
    const next = { ...selection };
    for (const feature of catalogFeatures(solutionData)) {
        if (feature.required) {
            next[feature.id] = true;
        } else if (typeof next[feature.id] !== 'boolean') {
            next[feature.id] = Boolean(feature.defaultEnabled);
        }
    }
    return next;
}

function applyFeatureToggle(solutionData, selection, featureId, enabled) {
    const resolved = resolveFeatureId(solutionData, featureId);
    const feature = featureById(solutionData, resolved);
    if (feature.required && !enabled) {
        throw new Error(`Required feature cannot be disabled: ${resolved}`);
    }

    const next = enforceRequired(solutionData, selection);
    if (enabled) {
        for (const prerequisite of feature.prerequisites || []) {
            next[prerequisite] = true;
        }
        next[resolved] = true;
    } else {
        next[resolved] = false;
        for (const other of catalogFeatures(solutionData)) {
            if (!other.required && (other.prerequisites || []).includes(resolved)) {
                next[other.id] = false;
            }
        }
    }
    return next;
}

function featuresFile(projectRoot, solutionId) {
    return path.join(projectRoot, '.aibit', 'solutions', `${solutionId}.json`);
}

function readInstalledSolution(projectRoot, solutionId) {
    const file = featuresFile(projectRoot, solutionId);
    if (!fs.existsSync(file)) {
        return null;
    }
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeInstalledSolution(projectRoot, record) {
    const file = featuresFile(projectRoot, record.solution);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
    return file;
}

module.exports = {
    catalogFeatures,
    featureById,
    resolveFeatureId,
    defaultFeatureSelection,
    parseSolutionFeatureSpec,
    enforceRequired,
    applyFeatureToggle,
    featuresFile,
    readInstalledSolution,
    writeInstalledSolution
};
