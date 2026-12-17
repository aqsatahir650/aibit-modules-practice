import { AuthError, ERROR_CODES } from '../utils/errors.js';

export function isFeatureEnabled(config, featureId) {
  return Boolean(config?.features?.[featureId]);
}

function featureDisabledError(message) {
  return new AuthError(ERROR_CODES.FEATURE_DISABLED, message, 404);
}

export function requireFeature(config, featureId) {
  return (_req, _res, next) => {
    if (!isFeatureEnabled(config, featureId)) {
      return next(featureDisabledError(`Feature "${featureId}" is disabled by configuration.`));
    }
    return next();
  };
}

/**
 * Passes when at least one of the listed features is enabled; otherwise responds
 * with FEATURE_DISABLED (404), exactly like `requireFeature`.
 */
export function requireAnyFeature(config, ...featureIds) {
  const ids = featureIds.flat().filter(Boolean);
  return (_req, _res, next) => {
    if (ids.length === 0 || !ids.some((id) => isFeatureEnabled(config, id))) {
      return next(
        featureDisabledError(
          `None of the required features (${ids.map((id) => `"${id}"`).join(', ')}) are enabled by configuration.`,
        ),
      );
    }
    return next();
  };
}
