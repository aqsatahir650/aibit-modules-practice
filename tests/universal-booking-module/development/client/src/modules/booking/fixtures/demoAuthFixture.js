/**
 * Isolated development auth fixture for standalone preview hosts.
 * Never enable this in production. Host apps inject AiBit Auth instead.
 */

export const DEMO_USERS = {
  customer: {
    id: 'cust_demo_01',
    customerId: 'cust_demo_01',
    tenantId: 'default',
    roles: ['customer'],
    name: 'Elena Vance',
    email: 'elena.vance@example.invalid',
  },
  staff: {
    id: 'staff_user_01',
    staffId: 'staff_user_01',
    tenantId: 'default',
    roles: ['staff'],
    name: 'Dr. Marcus Chen',
    email: 'dr.marcus@example.invalid',
  },
  branch_admin_1: {
    id: 'branch_admin_01',
    tenantId: 'default',
    roles: ['branch_admin'],
    name: 'Branch 1 Admin',
    email: 'branch1.admin@example.invalid',
  },
  branch_admin_2: {
    id: 'branch_admin_02',
    tenantId: 'default',
    roles: ['branch_admin'],
    name: 'Branch 2 Admin',
    email: 'branch2.admin@example.invalid',
  },
  super_admin: {
    id: 'super_admin_01',
    tenantId: 'default',
    roles: ['super_admin'],
    name: 'Super Admin',
    email: 'super.admin@example.invalid',
  },
  admin: {
    id: 'admin_demo_01',
    tenantId: 'default',
    roles: ['admin'],
    name: 'Operations Admin',
    email: 'ops.admin@example.invalid',
  },
  guest: null,
};

export const DEMO_ROLE_OPTIONS = [
  { key: 'customer', label: 'Customer' },
  { key: 'staff', label: 'Staff' },
  { key: 'branch_admin_1', label: 'Branch Admin (Branch 1)' },
  { key: 'branch_admin_2', label: 'Branch Admin (Branch 2)' },
  { key: 'super_admin', label: 'Super Admin' },
  { key: 'guest', label: 'Guest' },
];

export const DEMO_NAV_ITEMS = [
  { href: '/', label: 'Book' },
  { href: '/bookings', label: 'My Bookings' },
  { href: '/staff', label: 'Staff Portal' },
  { href: '/admin', label: 'Admin' },
];

export function isDemoAuthUiEnabled() {
  try {
    const metaEnv = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
    if (metaEnv && typeof metaEnv.DEV === 'boolean') {
      return metaEnv.DEV;
    }
  } catch {
    // Ignore runtimes without import.meta.env
  }
  try {
    if (typeof process !== 'undefined' && process.env) {
      return process.env.NODE_ENV !== 'production';
    }
  } catch {
    // Ignore runtimes without process
  }
  return false;
}

export function createDemoAuthAdapter(roleKey, createBookingAuthAdapter) {
  return createBookingAuthAdapter({
    getCurrentUser: () => DEMO_USERS[roleKey] || null,
    getHeaders: () => (!roleKey || roleKey === 'guest' ? {} : { 'x-dev-auth-role': roleKey }),
  });
}
