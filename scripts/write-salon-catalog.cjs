#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const source = path.join(
    ROOT,
    'packages',
    'salon-server',
    'src',
    'config',
    'feature-catalog.ts'
);

const text = fs.readFileSync(source, 'utf8');
const start = text.indexOf('export const FEATURE_CATALOG');
const end = text.indexOf('export const FEATURE_BY_ID');

if (start < 0 || end < 0) {
    throw new Error('Unable to locate FEATURE_CATALOG in salon-server source');
}

const snippet = text.slice(start, end)
    .replace('export const FEATURE_CATALOG: FeatureDefinition[] = ', 'const FEATURE_CATALOG = ')
    .replace('export const UNAVAILABLE_FEATURES = ', 'const UNAVAILABLE_FEATURES = ');

const catalog = Function(`${snippet}\nreturn { FEATURE_CATALOG, UNAVAILABLE_FEATURES };`)();

const output = {
    solutionId: 'salon',
    selectiveInstallation: 'runtime-only',
    features: catalog.FEATURE_CATALOG,
    unavailable: catalog.UNAVAILABLE_FEATURES
};

fs.mkdirSync(path.join(ROOT, 'registry', 'salon'), { recursive: true });
fs.writeFileSync(
    path.join(ROOT, 'registry', 'salon', 'feature-catalog.json'),
    `${JSON.stringify(output, null, 2)}\n`
);

console.log(`Wrote ${output.features.length} salon features`);
