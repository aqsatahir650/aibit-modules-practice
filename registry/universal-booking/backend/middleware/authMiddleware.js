import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import { DEFAULT_ROLE_PERMISSIONS } from '../config/statusMachine.js';

const UNRESTRICTED_OWNER_ROLES = new Set(['super_admin']);
const BRANCH_SCOPED_ROLES = new Set(['branch_admin', 'branch_manager', 'receptionist', 'moderator', 'staff']);

function getUserRoles(user) {
  if (!user) return [];
  if (Array.isArray(user.roles)) return user.roles.map((r) => String(r).trim()).filter(Boolean);
  if (user.role) return [String(user.role).trim()].filter(Boolean);
  return [];
}

function normalizeBranchIdList(raw) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}

/**
 * Computes the effective allowed branch IDs for a user:
 * - Returns `null` when the user has unrestricted tenant-wide access across all branches.
 * - Returns a numeric array (possibly empty `[]` — fail-closed!) when restricted to specific branches.
 */
export function resolveAllowedBranchIds(user) {
  if (!user) return null;
  const roles = getUserRoles(user);
  if (roles.some((r) => UNRESTRICTED_OWNER_ROLES.has(r))) {
    return null;
  }
  const explicitBranches = normalizeBranchIdList(user.branchIds);
  if (explicitBranches.length > 0) {
    return explicitBranches;
  }
  // If an explicit branchIds array was supplied on a branch-scoped role (even empty),
  // fail closed so missing assignments never accidentally grant access to all branches.
  if (roles.some((r) => BRANCH_SCOPED_ROLES.has(r)) && !roles.includes('admin')) {
    return [];
  }
  return null;
}

/**
 * Default authentication & authorization adapter.
 * Expects the host application (e.g. AiBit Auth Module) to populate req.user or provide custom adapter callbacks.
 * Enforces the persisted database `role_permissions` matrix and optional tenant `adminAccessDirectory`
 * at runtime when `repos` is passed — without duplicating authentication or storing passwords.
 */
export function createAuthAdapter(customAdapter = {}, { repos = null, cacheTtlMs = 5000 } = {}) {
  const rbacCache = new Map(); // tenantId -> { matrix, directory, expiresAt }

  function invalidateRbacCache(tenantId = null) {
    if (tenantId) {
      rbacCache.delete(String(tenantId));
    } else {
      rbacCache.clear();
    }
  }

  async function loadTenantSecurityState(tenantId = 'default') {
    const key = String(tenantId || 'default');
    const cached = rbacCache.get(key);
    if (cached && Date.now() < cached.expiresAt) {
      return cached;
    }
    let matrix = { ...DEFAULT_ROLE_PERMISSIONS };
    let directory = [];
    if (repos?.rbac?.getRolePermissions) {
      try {
        const dbMatrix = await repos.rbac.getRolePermissions(key);
        if (dbMatrix && typeof dbMatrix === 'object') {
          matrix = { ...DEFAULT_ROLE_PERMISSIONS, ...dbMatrix };
        }
      } catch {
        // Fallback to built-in role defaults only if storage read fails transiently
      }
    }
    if (repos?.core?.getSettings) {
      try {
        const settings = await repos.core.getSettings(key);
        const dirVal = settings?.adminAccessDirectory?.value ?? settings?.adminAccessDirectory;
        if (Array.isArray(dirVal)) {
          directory = dirVal;
        }
      } catch {
        // ignore transient read error
      }
    }
    const entry = { matrix, directory, expiresAt: Date.now() + cacheTtlMs };
    rbacCache.set(key, entry);
    return entry;
  }

  async function loadRoleMatrix(tenantId = 'default') {
    const state = await loadTenantSecurityState(tenantId);
    return state.matrix;
  }

  /**
   * Merges tenant-level role & branch assignments configured by Super Admin onto
   * the authenticated user identity (by matching email), without touching host auth.
   */
  async function enrichUserFromDirectory(user, tenantId = 'default') {
    if (!user || !user.email) return { user, deactivated: false };
    const state = await loadTenantSecurityState(tenantId);
    const emailLower = String(user.email).trim().toLowerCase();
    const record = (state.directory || []).find(
      (entry) => entry && String(entry.email || '').trim().toLowerCase() === emailLower
    );
    if (!record) return { user, deactivated: false };
    if (record.isActive === false) {
      return { user, deactivated: true };
    }
    const baseRoles = getUserRoles(user);
    // Do not downgrade a host-authenticated super_admin via directory override
    if (baseRoles.includes('super_admin')) {
      return { user, deactivated: false };
    }
    const mergedRoles = record.roleKey
      ? [String(record.roleKey).trim()]
      : baseRoles;
    const mergedBranches = Array.isArray(record.branchIds)
      ? normalizeBranchIdList(record.branchIds)
      : normalizeBranchIdList(user.branchIds);
    const mergedPerms = Array.isArray(record.permissions) && record.permissions.length > 0
      ? [...new Set(record.permissions.map(String))]
      : Array.isArray(user.permissions)
      ? user.permissions
      : [];
    return {
      deactivated: false,
      user: {
        ...user,
        name: user.name || record.name || user.email,
        roles: mergedRoles,
        branchIds: mergedBranches,
        permissions: mergedPerms,
        accessManagedByDirectory: true,
      },
    };
  }

  const adapter = {
    invalidateRbacCache,
    enrichUserFromDirectory,
    async getAuthenticatedUser(req) {
      if (customAdapter.getAuthenticatedUser) {
        return customAdapter.getAuthenticatedUser(req);
      }
      return req.user || null;
    },
    async resolveCustomerId(req, user) {
      if (customAdapter.resolveCustomerId) {
        return customAdapter.resolveCustomerId(req, user);
      }
      return user?.customerId || user?.id || user?.sub || null;
    },
    async resolveStaffId(req, user) {
      if (customAdapter.resolveStaffId) {
        return customAdapter.resolveStaffId(req, user);
      }
      return user?.staffId || user?.id || user?.sub || null;
    },
    async resolveTenantId(req, user) {
      if (customAdapter.resolveTenantId) {
        return customAdapter.resolveTenantId(req, user);
      }
      // Never allow an authenticated user to override their tenant via a client header
      if (user?.tenantId) return String(user.tenantId);
      return 'default';
    },
    async hasRole(user, roles = []) {
      if (customAdapter.hasRole) {
        return customAdapter.hasRole(user, roles);
      }
      if (!user) return false;
      const userRoles = getUserRoles(user);
      return roles.some((r) => userRoles.includes(r));
    },
    async hasPermission(user, permission, tenantId = null) {
      if (customAdapter.hasPermission) {
        return customAdapter.hasPermission(user, permission, tenantId);
      }
      if (!user) return false;
      if (Array.isArray(user.permissions) && (user.permissions.includes('*') || user.permissions.includes(permission))) {
        return true;
      }
      const userRoles = getUserRoles(user);
      if (userRoles.includes('super_admin')) return true;

      const effectiveTenant = tenantId || user.tenantId || 'default';
      const matrix = await loadRoleMatrix(effectiveTenant);
      for (const roleKey of userRoles) {
        const perms = matrix[roleKey];
        if (Array.isArray(perms) && (perms.includes('*') || perms.includes(permission))) {
          return true;
        }
      }
      return false;
    },
    async getPermissions(user, tenantId = null) {
      if (customAdapter.getPermissions) {
        return customAdapter.getPermissions(user, tenantId);
      }
      if (!user) return [];
      const userRoles = getUserRoles(user);
      if (userRoles.includes('super_admin')) return ['*'];
      const permSet = new Set(Array.isArray(user.permissions) ? user.permissions : []);
      const effectiveTenant = tenantId || user.tenantId || 'default';
      const matrix = await loadRoleMatrix(effectiveTenant);
      for (const roleKey of userRoles) {
        const perms = matrix[roleKey];
        if (Array.isArray(perms)) {
          for (const p of perms) permSet.add(p);
        }
      }
      return Array.from(permSet);
    },
    async canAccessTenant(user, tenantId) {
      if (customAdapter.canAccessTenant) {
        return customAdapter.canAccessTenant(user, tenantId);
      }
      if (!user) return tenantId === 'default';
      if (!user.tenantId) return tenantId === 'default';
      return String(user.tenantId) === String(tenantId);
    },
    async canAccessBranch(user, branchId) {
      if (customAdapter.canAccessBranch) {
        return customAdapter.canAccessBranch(user, branchId);
      }
      if (!user) return true;
      const allowed = resolveAllowedBranchIds(user);
      if (allowed === null) return true;
      if (allowed.length === 0) return false;
      return allowed.includes(Number(branchId));
    },
    getAllowedBranchIds(user) {
      return resolveAllowedBranchIds(user);
    },
  };

  return adapter;
}

export function createAuthMiddleware(authAdapter) {
  async function attachBookingContext(req, res, next) {
    try {
      const rawUser = await authAdapter.getAuthenticatedUser(req);
      const tenantId = await authAdapter.resolveTenantId(req, rawUser);
      const allowedTenant = await authAdapter.canAccessTenant(rawUser, tenantId);
      if (!allowedTenant) {
        return next(new BookingError(403, ERROR_CODES.FORBIDDEN, 'Cross-tenant access denied.'));
      }
      const effectiveTenantId = String(tenantId || 'default');
      let user = rawUser;
      if (rawUser && authAdapter.enrichUserFromDirectory) {
        const enriched = await authAdapter.enrichUserFromDirectory(rawUser, effectiveTenantId);
        if (enriched.deactivated) {
          return next(new BookingError(403, ERROR_CODES.FORBIDDEN, 'This account has been deactivated for this business.'));
        }
        user = enriched.user;
      }
      const allowedBranchIds = user
        ? typeof authAdapter.getAllowedBranchIds === 'function'
          ? authAdapter.getAllowedBranchIds(user)
          : resolveAllowedBranchIds(user)
        : null;
      const roles = getUserRoles(user);
      const isSuperAdmin = roles.includes('super_admin') || (roles.includes('admin') && allowedBranchIds === null);
      req.bookingAuth = {
        user,
        tenantId: effectiveTenantId,
        customerId: user ? await authAdapter.resolveCustomerId(req, user) : null,
        staffExternalId: user ? await authAdapter.resolveStaffId(req, user) : null,
        hasRole: (checkRoles) => authAdapter.hasRole(user, checkRoles),
        hasPermission: (perm) => authAdapter.hasPermission(user, perm, effectiveTenantId),
        getPermissions: () => authAdapter.getPermissions(user, effectiveTenantId),
        canAccessBranch: (branchId) => authAdapter.canAccessBranch(user, branchId),
        getAllowedBranchIds: () => allowedBranchIds,
        isSuperAdmin: () => Boolean(isSuperAdmin),
        isBranchRestricted: () => allowedBranchIds !== null,
        invalidateRbacCache: () => authAdapter.invalidateRbacCache?.(effectiveTenantId),
      };
      return next();
    } catch (err) {
      return next(err);
    }
  }

  function requireAuth(req, res, next) {
    if (!req.bookingAuth?.user) {
      return next(new BookingError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required.'));
    }
    return next();
  }

  function requirePermission(permission, fallbackRoles = ['admin']) {
    return async (req, res, next) => {
      try {
        const ctx = req.bookingAuth;
        if (!ctx?.user) {
          return next(new BookingError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required.'));
        }
        const allowedPerm = await ctx.hasPermission(permission);
        if (allowedPerm) return next();
        const isSuperAdmin = await ctx.hasRole(['super_admin']);
        if (isSuperAdmin) return next();
        const hasFallbackRole = fallbackRoles.length > 0 && (await ctx.hasRole(fallbackRoles));
        if (hasFallbackRole && !ctx.invalidateRbacCache) return next();
        return next(new BookingError(403, ERROR_CODES.FORBIDDEN, `Missing required permission: ${permission}`));
      } catch (err) {
        return next(err);
      }
    };
  }

  function requireBranchAccess(branchIdExtractor) {
    return async (req, _res, next) => {
      try {
        const ctx = req.bookingAuth;
        if (!ctx?.user) return next();
        const branchId = typeof branchIdExtractor === 'function' ? branchIdExtractor(req) : null;
        if (!branchId) return next();
        const ok = await ctx.canAccessBranch(branchId);
        if (!ok) {
          return next(new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for the requested branch.'));
        }
        return next();
      } catch (err) {
        return next(err);
      }
    };
  }

  return {
    attachBookingContext,
    requireAuth,
    requirePermission,
    requireBranchAccess,
  };
}
