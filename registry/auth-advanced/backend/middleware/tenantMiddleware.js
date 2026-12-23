import { AuthError, ERROR_CODES } from '../utils/errors.js';

/**
 * Variant for routes shaped `/tenants/:tenantId/...`: the tenant context is taken from
 * `req.params.tenantId` (never from headers) and membership is always verified.
 * Must run after `authRequired`.
 */
export function createTenantParamMiddleware({ config, tenantRepo }) {
  return async (req, _res, next) => {
    try {
      if (!config.features['multi-tenancy']) {
        return next(
          new AuthError(ERROR_CODES.FEATURE_DISABLED, 'Feature "multi-tenancy" is disabled by configuration.', 404),
        );
      }
      const tenantId = req.params?.tenantId;
      if (!tenantId || !req.auth?.userId) {
        return next(new AuthError(ERROR_CODES.TENANT_ACCESS_DENIED, 'Tenant context is required.', 403));
      }
      const membership = await tenantRepo.verifyMembership(req.auth.userId, String(tenantId));
      if (!membership) {
        return next(new AuthError(ERROR_CODES.TENANT_ACCESS_DENIED, 'Tenant membership could not be verified.', 403));
      }
      req.tenant = membership;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function createTenantMiddleware({ config, tenantRepo }) {
  return async (req, _res, next) => {
    if (!config.features['multi-tenancy']) {
      return next();
    }
    const requestedTenantId = req.headers['x-tenant-id'] || req.auth?.tenantId;
    if (!requestedTenantId) {
      if (config.multiTenancy?.requireTenantSelection) {
        return next(new AuthError(ERROR_CODES.TENANT_ACCESS_DENIED, 'Active tenant context is required.', 403));
      }
      return next();
    }

    const membership = await tenantRepo.verifyMembership(req.auth.userId, String(requestedTenantId));
    if (!membership) {
      return next(new AuthError(ERROR_CODES.TENANT_ACCESS_DENIED, 'Tenant membership could not be verified.', 403));
    }

    req.tenant = membership;
    return next();
  };
}
