import { AuthError, ERROR_CODES } from '../utils/errors.js';

/**
 * Guards all administrative routes:
 * 1. Verifies authenticated admin-capable user (when config.admin.requireAdminRole is true)
 * 2. Enforces tenant scope boundaries when multi-tenancy is active and caller is not global super_admin
 */
export function createAdminAccessGuard({ config, tenantRepo }) {
  const adminRoleSlugs = new Set(config.rbac?.adminRoleSlugs || ['super_admin', 'admin']);

  return async (req, _res, next) => {
    try {
      if (!req.auth?.userId) {
        return next(new AuthError(ERROR_CODES.UNAUTHORIZED, 'Authentication required.', 401));
      }

      const roles = req.auth.roles || [];
      const isSuperAdmin = roles.includes('super_admin');
      const hasAdminRole = roles.some((r) => adminRoleSlugs.has(r));

      if (config.admin?.requireAdminRole !== false && !hasAdminRole) {
        return next(new AuthError(ERROR_CODES.FORBIDDEN, 'Administrative privileges required.', 403));
      }

      // Enforce organization/tenant isolation for admin operations when multi-tenancy is enabled
      if (config.features?.['multi-tenancy']) {
        const requestedTenantId = req.headers['x-tenant-id'] || req.auth.tenantId || null;

        if (requestedTenantId) {
          if (!isSuperAdmin) {
            const membership = await tenantRepo.verifyMembership(req.auth.userId, String(requestedTenantId));
            if (!membership) {
              return next(new AuthError(ERROR_CODES.TENANT_ACCESS_DENIED, 'Admin access outside tenant denied.', 403));
            }
            req.tenant = membership;
          }
          req.adminTenantScope = String(requestedTenantId);
        } else if (!isSuperAdmin && config.admin?.enforceTenantBoundary !== false) {
          return next(
            new AuthError(
              ERROR_CODES.TENANT_ACCESS_DENIED,
              'Tenant context is required for non-global administrative operations.',
              403,
            ),
          );
        } else {
          req.adminTenantScope = null;
        }
      } else {
        req.adminTenantScope = null;
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}
