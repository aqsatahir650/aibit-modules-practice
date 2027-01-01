/**
 * ISOLATED DEVELOPMENT AUTHENTICATION FIXTURE
 * -------------------------------------------
 * Strictly for standalone development and automated testing only.
 * Never mount this fixture in production. Portable booking modules do not require it;
 * host applications inject their existing AiBit Auth middleware and adapters instead.
 */

export const DEV_AUTH_ACCOUNTS = {
  customer: {
    id: 'cust_demo_01',
    customerId: 'cust_demo_01',
    tenantId: 'default',
    roles: ['customer'],
    permissions: ['booking:read_own', 'booking:write_own'],
    email: 'elena.vance@example.invalid',
    name: 'Elena Vance',
  },
  staff: {
    id: 'staff_user_01',
    staffId: 'staff_user_01',
    tenantId: 'default',
    roles: ['staff'],
    permissions: ['booking:staff', 'booking:read_all'],
    branchIds: [1, 2],
    email: 'dr.marcus@example.invalid',
    name: 'Dr. Marcus Chen',
  },
  admin: {
    id: 'admin_demo_01',
    tenantId: 'default',
    roles: ['admin'],
    permissions: ['*'],
    email: 'ops.admin@example.invalid',
    name: 'Operations Admin',
  },
  super_admin: {
    id: 'super_admin_01',
    tenantId: 'default',
    roles: ['super_admin'],
    permissions: ['*'],
    email: 'super.admin@example.invalid',
    name: 'Super Admin',
  },
  branch_admin_1: {
    id: 'branch_admin_01',
    tenantId: 'default',
    roles: ['branch_admin'],
    branchIds: [1],
    email: 'branch1.admin@example.invalid',
    name: 'Branch 1 Admin',
  },
  branch_admin_2: {
    id: 'branch_admin_02',
    tenantId: 'default',
    roles: ['branch_admin'],
    branchIds: [2],
    email: 'branch2.admin@example.invalid',
    name: 'Branch 2 Admin',
  },
  staff_branch_1: {
    id: 'staff_br1_01',
    staffId: 'staff_br1_01',
    tenantId: 'default',
    roles: ['staff'],
    branchIds: [1],
    email: 'branch1.staff@example.invalid',
    name: 'Branch 1 Staff',
  },
};

export function createDevAuthMiddleware({
  enabled = process.env.NODE_ENV !== 'production',
  roleBranchOverrides = null,
} = {}) {
  return function devAuthMiddleware(req, _res, next) {
    if (!enabled) {
      return next();
    }
    const roleHeader = req.headers['x-dev-auth-role'];
    const authHeader = req.headers.authorization;

    let roleKey = null;
    if (roleHeader && DEV_AUTH_ACCOUNTS[roleHeader]) {
      roleKey = roleHeader;
    } else if (authHeader && authHeader.startsWith('Bearer dev-')) {
      const key = authHeader.replace('Bearer dev-', '').trim();
      if (DEV_AUTH_ACCOUNTS[key]) {
        roleKey = key;
      }
    }

    if (roleKey) {
      const base = { ...DEV_AUTH_ACCOUNTS[roleKey] };
      if (roleBranchOverrides && Object.prototype.hasOwnProperty.call(roleBranchOverrides, roleKey)) {
        base.branchIds = [...roleBranchOverrides[roleKey]];
      }
      req.user = base;
    }
    return next();
  };
}

/**
 * Helper for dev preview servers using in-memory repositories where sequence IDs
 * are shared across tables (so branches may not start at ID 1).
 * Maps demo fixture accounts onto the tenant's real first/second seeded branches.
 */
export function buildDevRoleBranchOverrides(branches = []) {
  const ordered = [...(branches || [])].sort((a, b) => Number(a.id) - Number(b.id));
  const firstId = ordered[0]?.id ? Number(ordered[0].id) : null;
  const secondId = ordered[1]?.id ? Number(ordered[1].id) : firstId;
  if (!firstId) return null;
  return {
    branch_admin_1: [firstId],
    branch_admin_2: secondId ? [secondId] : [firstId],
    staff_branch_1: [firstId],
    staff: secondId && secondId !== firstId ? [firstId, secondId] : [firstId],
  };
}

