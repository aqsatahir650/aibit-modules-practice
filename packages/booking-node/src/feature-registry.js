import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ForbiddenError } from './core/errors/AppError.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.resolve(__dirname, '../config/feature-manifest.json');
const defaultManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

export function getFeatureManifest(customManifest) {
  return customManifest || defaultManifest;
}

export function validateFeatureConfiguration(featureFlags = {}, manifest = defaultManifest) {
  const definitions = new Map(manifest.features.map((f) => [f.id, f]));
  const errors = [];

  // 1. Detect circular dependencies via DFS
  const visiting = new Set();
  const visited = new Set();

  function dfs(featureId, trail = []) {
    if (visiting.has(featureId)) {
      errors.push(`Circular feature dependency detected: ${[...trail, featureId].join(' -> ')}`);
      return;
    }
    if (visited.has(featureId)) return;
    visiting.add(featureId);
    const def = definitions.get(featureId);
    if (def && Array.isArray(def.dependencies)) {
      for (const dep of def.dependencies) {
        if (!definitions.has(dep)) {
          errors.push(`Feature "${featureId}" declares unknown dependency "${dep}".`);
        } else {
          dfs(dep, [...trail, featureId]);
        }
      }
    }
    visiting.delete(featureId);
    visited.add(featureId);
  }

  for (const f of manifest.features) {
    dfs(f.id);
  }

  // 2. Resolve effective flags
  const resolved = {};
  for (const f of manifest.features) {
    const requested = featureFlags[f.id];
    if (f.required) {
      if (requested === false) {
        errors.push(`Required core feature "${f.id}" cannot be disabled.`);
      }
      resolved[f.id] = true;
    } else {
      resolved[f.id] = requested !== undefined ? Boolean(requested) : Boolean(f.defaultEnabled);
    }
  }

  // 3. Validate enabled features have all dependencies enabled
  for (const f of manifest.features) {
    if (!resolved[f.id]) continue;
    for (const dep of f.dependencies || []) {
      if (!resolved[dep]) {
        errors.push(
          `Feature "${f.id}" (${f.label}) requires "${dep}" to be enabled.`
        );
      }
    }
  }

  if (errors.length > 0) {
    const err = new Error(`Invalid feature configuration:\n- ${errors.join('\n- ')}`);
    err.code = 'INVALID_FEATURE_CONFIG';
    err.details = errors;
    throw err;
  }

  return resolved;
}

export function createFeatureRegistry(featureFlags = {}, manifest = defaultManifest) {
  const resolvedFeatures = validateFeatureConfiguration(featureFlags, manifest);

  return {
    manifest,
    features: resolvedFeatures,
    isEnabled(featureId) {
      return Boolean(resolvedFeatures[featureId]);
    },
    assertEnabled(featureId) {
      if (!resolvedFeatures[featureId]) {
        throw new ForbiddenError(
          `The "${featureId}" feature is disabled in the current booking configuration.`,
          'FEATURE_DISABLED'
        );
      }
    },
    requireFeature(featureId) {
      return (req, res, next) => {
        if (!resolvedFeatures[featureId]) {
          return next(
            new ForbiddenError(
              `The "${featureId}" feature is disabled in the current booking configuration.`,
              'FEATURE_DISABLED'
            )
          );
        }
        return next();
      };
    },
  };
}
