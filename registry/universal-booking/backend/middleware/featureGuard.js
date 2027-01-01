import { BookingError, ERROR_CODES } from '../config/errorCodes.js';

export function createFeatureGuard(featuresOrResolver) {
  return function requireFeature(featureId) {
    return async (req, _res, next) => {
      try {
        const tenantId = req.bookingAuth?.tenantId || 'default';
        const effective =
          typeof featuresOrResolver === 'function'
            ? await featuresOrResolver(tenantId)
            : featuresOrResolver;
        if (!effective || effective[featureId] !== true) {
          return next(
            new BookingError(
              403,
              ERROR_CODES.FEATURE_DISABLED,
              `Feature "${featureId}" is disabled in this installation.`,
              { featureId }
            )
          );
        }
        return next();
      } catch (err) {
        return next(err);
      }
    };
  };
}
