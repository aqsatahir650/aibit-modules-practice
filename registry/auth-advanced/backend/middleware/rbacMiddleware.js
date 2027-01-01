import { AuthError, ERROR_CODES } from '../utils/errors.js';

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    const userRoles = req.auth?.roles || [];
    const hasMatch = allowedRoles.some((r) => userRoles.includes(r));
    if (!hasMatch) {
      return next(new AuthError(ERROR_CODES.FORBIDDEN, 'Insufficient role privileges.', 403));
    }
    return next();
  };
}

export function requirePermission(...requiredPermissions) {
  return (req, _res, next) => {
    const userRoles = req.auth?.roles || [];
    if (userRoles.includes('super_admin')) {
      return next();
    }
    const userPerms = new Set(req.auth?.permissions || []);
    const hasAll = requiredPermissions.every((p) => userPerms.has(p));
    if (!hasAll) {
      return next(new AuthError(ERROR_CODES.FORBIDDEN, 'Missing required permission.', 403));
    }
    return next();
  };
}
