import featureManifest from '../config/feature-manifest.json';

export function getFrontendFeatureManifest() {
  return featureManifest;
}

export function validateFrontendFeatures(featureFlags = {}) {
  const defs = new Map(featureManifest.features.map((f) => [f.id, f]));
  const resolved = {};

  for (const f of featureManifest.features) {
    if (f.required) {
      resolved[f.id] = true;
    } else {
      resolved[f.id] = featureFlags[f.id] !== undefined ? Boolean(featureFlags[f.id]) : Boolean(f.defaultEnabled);
    }
  }

  for (const f of featureManifest.features) {
    if (!resolved[f.id]) continue;
    for (const dep of f.dependencies || []) {
      const def = defs.get(dep);
      if (def && !resolved[dep]) {
        console.warn(`[BookingFeatureRegistry] Feature "${f.id}" depends on "${dep}", which is disabled.`);
        resolved[f.id] = false;
      }
    }
  }

  return resolved;
}

export function buildDynamicNavigation({ features = {}, permissions = [], labels = {}, scope = 'admin', hiddenIds = [] }) {
  const hidden = new Set(hiddenIds);
  const items = [];

  for (const f of featureManifest.features) {
    if (!features[f.id]) continue;
    if (hidden.has(f.id)) continue;
    const navMeta = f.navigation?.[scope];
    if (!navMeta) continue;

    if (permissions.length > 0 && Array.isArray(f.permissions) && f.permissions.length > 0) {
      const hasPerm = f.permissions.some((p) => permissions.includes(p));
      if (!hasPerm) continue;
    }

    let resolvedLabel = navMeta.label;
    if (f.id === 'createBooking' && labels.createBooking) resolvedLabel = labels.createBooking;
    if (f.id === 'viewBookings' && labels.bookings) {
      resolvedLabel = scope === 'customer' ? `My ${labels.bookings}` : labels.bookings;
    }
    if (f.id === 'serviceManagement' && labels.services) resolvedLabel = labels.services;
    if (f.id === 'resourceManagement' && labels.resources) resolvedLabel = labels.resources;
    if (f.id === 'customerManagement' && labels.customers) resolvedLabel = labels.customers;

    items.push({
      id: f.id,
      label: resolvedLabel,
      path: navMeta.path,
      icon: navMeta.icon,
      order: navMeta.order || 99,
    });
  }

  return items.sort((a, b) => a.order - b.order);
}
