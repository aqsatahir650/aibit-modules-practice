/**
 * Pure, CLI-ready feature dependency and hybrid installation resolver.
 * Works directly on `module.manifest.json` and `feature-ownership.json`
 * without mutating files or assuming any central CLI internals.
 */

function uniqueSorted(values = []) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
}

function addFiles(set, list) {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (item && typeof item === 'string') set.add(item);
  }
}

export function buildFeatureMap(ownership) {
  const map = new Map();
  for (const entry of ownership?.features || []) {
    map.set(entry.id, entry);
  }
  return map;
}

/**
 * Resolves the effective feature selection, validates prerequisites and conflicts,
 * and calculates the exact union of files, migrations, dependencies, env vars, and routes.
 */
export function resolveInstallationPlan({
  manifest,
  ownership,
  presetKey = null,
  selectedFeatures = null,
  disabledFeatures = [],
  featureOverrides = {},
  autoIncludePrerequisites = false,
} = {}) {
  if (!ownership || !Array.isArray(ownership.features)) {
    throw new Error('resolveInstallationPlan requires feature ownership metadata.');
  }

  const featureMap = buildFeatureMap(ownership);
  const allIds = ownership.features.map((f) => f.id);
  const requiredIds = ownership.features.filter((f) => f.required).map((f) => f.id);
  const presetDefaults =
    presetKey && ownership.presetDefaultFeatures?.[presetKey]
      ? ownership.presetDefaultFeatures[presetKey]
      : {};

  // Build requested selection map
  const effective = {};
  if (Array.isArray(selectedFeatures)) {
    const selectedSet = new Set(selectedFeatures);
    for (const id of allIds) {
      effective[id] = selectedSet.has(id);
    }
  } else {
    for (const f of ownership.features) {
      const base = f.defaultEnabled !== false;
      const presetVal = presetDefaults[f.id];
      effective[f.id] = presetVal !== undefined ? Boolean(presetVal) : base;
    }
  }

  for (const id of disabledFeatures || []) {
    if (featureMap.has(id)) effective[id] = false;
  }
  for (const [id, enabled] of Object.entries(featureOverrides || {})) {
    if (featureMap.has(id)) effective[id] = Boolean(enabled);
  }

  const errors = [];
  const warnings = [];
  const autoEnabled = [];

  // Enforce required features
  for (const reqId of requiredIds) {
    if (!effective[reqId]) {
      if (Array.isArray(selectedFeatures) || disabledFeatures?.includes(reqId) || featureOverrides?.[reqId] === false) {
        if (autoIncludePrerequisites) {
          effective[reqId] = true;
          autoEnabled.push(reqId);
        } else {
          errors.push(`Required feature "${reqId}" cannot be disabled.`);
        }
      } else {
        effective[reqId] = true;
      }
    }
  }

  // Validate or transitively include prerequisites
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of ownership.features) {
      if (!effective[f.id]) continue;
      for (const preId of f.prerequisites || []) {
        if (!featureMap.has(preId)) {
          errors.push(`Feature "${f.id}" declares unknown prerequisite "${preId}".`);
          continue;
        }
        if (!effective[preId]) {
          if (autoIncludePrerequisites) {
            effective[preId] = true;
            autoEnabled.push(preId);
            changed = true;
          } else {
            errors.push(`Feature "${f.id}" requires prerequisite "${preId}".`);
          }
        }
      }
    }
  }

  // Validate declared conflicts
  for (const f of ownership.features) {
    if (!effective[f.id]) continue;
    for (const conflictId of f.conflicts || []) {
      if (effective[conflictId]) {
        errors.push(`Feature "${f.id}" conflicts with "${conflictId}".`);
      }
    }
  }

  const enabledFeatures = allIds.filter((id) => effective[id]);
  const disabledIds = allIds.filter((id) => !effective[id]);

  // Union shared core assets (always retained)
  const sharedBackend = new Set(manifest?.sharedCore?.backendFiles || ownership.sharedCore?.backendFiles || []);
  const sharedFrontend = new Set(manifest?.sharedCore?.frontendFiles || ownership.sharedCore?.frontendFiles || []);
  const sharedMigrations = new Set(manifest?.sharedCore?.migrations || ownership.sharedCore?.migrations || []);
  const sharedScripts = new Set(ownership.sharedCore?.scripts || []);

  const backendFiles = new Set(sharedBackend);
  const customerFrontendFiles = new Set(sharedFrontend);
  const adminFrontendFiles = new Set();
  const staffPortalFiles = new Set();
  const migrations = new Set(sharedMigrations);
  const scripts = new Set(sharedScripts);
  const routes = new Set();
  const permissions = new Set();
  const requiredEnvVars = new Set(manifest?.environmentVariables?.required || []);
  const optionalEnvVars = new Set(ownership.sharedCore?.environmentVariables?.optional || []);
  const npmBackend = new Set(Object.keys(manifest?.dependencies?.backend || {}));
  const npmFrontend = new Set(Object.keys(manifest?.dependencies?.frontend || {}));
  const npmOptional = new Set();
  const externalProviders = new Set();

  const physicallyExcludableFeatures = [];
  const runtimeOnlyFeatures = [];

  for (const id of enabledFeatures) {
    const f = featureMap.get(id);
    addFiles(backendFiles, f.backendFiles);
    addFiles(customerFrontendFiles, f.customerFrontendFiles);
    addFiles(adminFrontendFiles, f.adminFrontendFiles);
    addFiles(staffPortalFiles, f.staffPortalFiles);
    addFiles(migrations, f.migrations);
    addFiles(routes, f.routes);
    addFiles(permissions, f.permissions);
    addFiles(requiredEnvVars, f.environmentVariables?.required);
    addFiles(optionalEnvVars, f.environmentVariables?.optional);
    addFiles(npmBackend, f.npmDependencies?.backend);
    addFiles(npmFrontend, f.npmDependencies?.frontend);
    addFiles(npmOptional, f.npmDependencies?.optional);
    addFiles(externalProviders, f.externalProviders);
    if (f.sharedDependencies) {
      addFiles(backendFiles, f.sharedDependencies.backendFiles);
      addFiles(customerFrontendFiles, f.sharedDependencies.frontendFiles);
    }
    if (f.installationMode === 'physical-exclusion') {
      physicallyExcludableFeatures.push(id);
    } else {
      runtimeOnlyFeatures.push(id);
    }
  }

  // Only exclude files that belong exclusively to disabled physical-exclusion features
  // AND are not referenced by any enabled feature or shared core.
  const activeFileUnion = new Set([
    ...backendFiles,
    ...customerFrontendFiles,
    ...adminFrontendFiles,
    ...staffPortalFiles,
    ...migrations,
    ...scripts,
  ]);

  const physicallyExcludedFiles = new Set();
  const retainedSharedFromDisabled = new Set();

  for (const id of disabledIds) {
    const f = featureMap.get(id);
    const ownedFiles = [
      ...(f.backendFiles || []),
      ...(f.customerFrontendFiles || []),
      ...(f.adminFrontendFiles || []),
      ...(f.staffPortalFiles || []),
    ];
    for (const filePath of ownedFiles) {
      if (activeFileUnion.has(filePath)) {
        retainedSharedFromDisabled.add(filePath);
      } else if (f.installationMode === 'physical-exclusion') {
        physicallyExcludedFiles.add(filePath);
      } else {
        retainedSharedFromDisabled.add(filePath);
      }
    }
  }

  const totalExcludedDisabled = disabledIds.filter(
    (id) => featureMap.get(id)?.installationMode === 'physical-exclusion'
  );
  const totalRuntimeDisabled = disabledIds.filter(
    (id) => featureMap.get(id)?.installationMode !== 'physical-exclusion'
  );

  if (totalRuntimeDisabled.length > 0) {
    warnings.push(
      `${totalRuntimeDisabled.length} disabled feature(s) use runtime-only enforcement (shared code retained, API routes return HTTP 403).`
    );
  }

  return {
    valid: errors.length === 0,
    presetKey: presetKey || null,
    errors,
    warnings,
    autoEnabledPrerequisites: uniqueSorted(autoEnabled),
    features: effective,
    enabledFeatures: uniqueSorted(enabledFeatures),
    disabledFeatures: uniqueSorted(disabledIds),
    disabledPhysicallyExcludable: uniqueSorted(totalExcludedDisabled),
    disabledRuntimeOnly: uniqueSorted(totalRuntimeDisabled),
    physicallyExcludableEnabled: uniqueSorted(physicallyExcludableFeatures),
    runtimeOnlyEnabled: uniqueSorted(runtimeOnlyFeatures),
    files: {
      backendFiles: uniqueSorted([...backendFiles]),
      customerFrontendFiles: uniqueSorted([...customerFrontendFiles]),
      adminFrontendFiles: uniqueSorted([...adminFrontendFiles]),
      staffPortalFiles: uniqueSorted([...staffPortalFiles]),
      scripts: uniqueSorted([...scripts]),
      allIncludedFiles: uniqueSorted([...activeFileUnion]),
      physicallyExcludedFiles: uniqueSorted([...physicallyExcludedFiles]),
      retainedSharedFromDisabled: uniqueSorted([...retainedSharedFromDisabled]),
    },
    migrations: uniqueSorted([...migrations]),
    npmDependencies: {
      backend: uniqueSorted([...npmBackend]),
      frontend: uniqueSorted([...npmFrontend]),
      optional: uniqueSorted([...npmOptional]),
    },
    environmentVariables: {
      required: uniqueSorted([...requiredEnvVars]),
      optional: uniqueSorted([...optionalEnvVars]),
    },
    routes: uniqueSorted([...routes]),
    permissions: uniqueSorted([...permissions]),
    externalProviders: uniqueSorted([...externalProviders]),
  };
}

/**
 * Computes a non-destructive upgrade/change plan between two installation plans.
 * Never recommends deleting shared files, customized files, or applied migrations.
 */
export function diffInstallationPlans(currentPlan, targetPlan, { customizedFiles = [] } = {}) {
  const curFiles = new Set(currentPlan.files.allIncludedFiles);
  const nextFiles = new Set(targetPlan.files.allIncludedFiles);
  const curMigs = new Set(currentPlan.migrations);
  const curDeps = new Set([
    ...currentPlan.npmDependencies.backend,
    ...currentPlan.npmDependencies.frontend,
    ...currentPlan.npmDependencies.optional,
  ]);
  const curEnv = new Set([
    ...currentPlan.environmentVariables.required,
    ...currentPlan.environmentVariables.optional,
  ]);
  const customSet = new Set(customizedFiles);

  const filesToAdd = [...nextFiles].filter((f) => !curFiles.has(f)).sort();
  const newlyDisabledCandidates = [...curFiles].filter((f) => !nextFiles.has(f));
  const filesPreservedOnDisable = newlyDisabledCandidates.filter((f) => customSet.has(f)).sort();
  const filesSafeToExcludeOnFreshInstall = newlyDisabledCandidates.filter((f) => !customSet.has(f)).sort();
  const migrationsToApply = targetPlan.migrations.filter((m) => !curMigs.has(m));
  const nextDeps = [
    ...targetPlan.npmDependencies.backend,
    ...targetPlan.npmDependencies.frontend,
    ...targetPlan.npmDependencies.optional,
  ];
  const npmDependenciesToAdd = uniqueSorted(nextDeps.filter((d) => !curDeps.has(d)));
  const nextEnv = [
    ...targetPlan.environmentVariables.required,
    ...targetPlan.environmentVariables.optional,
  ];
  const envVarsToAdd = uniqueSorted(nextEnv.filter((e) => !curEnv.has(e)));

  return {
    featuresToEnable: targetPlan.enabledFeatures.filter((id) => !currentPlan.enabledFeatures.includes(id)),
    featuresToDisable: currentPlan.enabledFeatures.filter((id) => !targetPlan.enabledFeatures.includes(id)),
    filesToAdd,
    filesPreservedOnDisable,
    filesSafeToExcludeOnFreshInstall,
    migrationsToApply,
    migrationsToDrop: [], // Intentionally always empty: preserve historical records & applied migrations
    npmDependenciesToAdd,
    envVarsToAdd,
    preserveDataNotice:
      'Disabling features preserves all existing database tables, historical records, customer obligations, and customized source files.',
  };
}
