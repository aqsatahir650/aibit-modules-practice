export const DEFAULT_ADMIN_THEME = Object.freeze({
  mode: 'light', // 'light' | 'dark' | 'system'
  dir: 'ltr', // 'ltr' | 'rtl'
  tokens: {},
});

export const DEFAULT_ADMIN_STATUS_CONFIG = Object.freeze({
  active: { label: 'Active', tone: 'success' },
  pending_approval: { label: 'Pending Approval', tone: 'warning' },
  pending_verification: { label: 'Pending Verification', tone: 'info' },
  locked: { label: 'Locked', tone: 'warning' },
  suspended: { label: 'Suspended', tone: 'danger' },
  deactivated: { label: 'Deactivated', tone: 'neutral' },
  deleted: { label: 'Deleted', tone: 'danger' },
  pending: { label: 'Pending', tone: 'warning' },
  accepted: { label: 'Accepted', tone: 'success' },
  revoked: { label: 'Revoked', tone: 'danger' },
  expired: { label: 'Expired', tone: 'neutral' },
  info: { label: 'Info', tone: 'info' },
  warning: { label: 'Warning', tone: 'warning' },
  critical: { label: 'Critical', tone: 'danger' },
  verified: { label: 'Verified', tone: 'success' },
  unverified: { label: 'Unverified', tone: 'neutral' },
});

export const DEFAULT_ADMIN_PERMISSIONS = Object.freeze({
  readUsers: 'auth:users:read',
  writeUsers: 'auth:users:write',
  inviteUsers: 'auth:users:invite',
  revokeSessions: 'auth:sessions:revoke',
  readRoles: 'auth:roles:read',
  writeRoles: 'auth:roles:write',
  readPermissions: 'auth:permissions:read',
  writePermissions: 'auth:permissions:write',
  readAuditLogs: 'auth:audit:read',
  readSettings: 'auth:settings:read',
  writeSettings: 'auth:settings:write',
});

export const DEFAULT_ADMIN_CONFIG = Object.freeze({
  apiBaseUrl: '/api/v1/auth',
  adminApiBaseUrl: null,
  brandName: 'Identity Admin',
  tenantId: null,
  theme: DEFAULT_ADMIN_THEME,
  pagination: {
    pageSize: 15,
    pageSizeOptions: [10, 15, 25, 50],
  },
  permissions: DEFAULT_ADMIN_PERMISSIONS,
  statusConfig: DEFAULT_ADMIN_STATUS_CONFIG,
  confirmations: {
    approve: true,
    suspend: true,
    activate: false,
    deactivate: true,
    revokeSessions: true,
    revokeInvitation: true,
    updateSettings: true,
  },
  getAccessToken: null,
  features: null,
});

export function createAdminConfig(userConfig = {}) {
  return {
    ...DEFAULT_ADMIN_CONFIG,
    ...userConfig,
    adminApiBaseUrl: userConfig.adminApiBaseUrl || userConfig.apiBaseUrl || DEFAULT_ADMIN_CONFIG.apiBaseUrl,
    theme: {
      ...DEFAULT_ADMIN_THEME,
      ...(userConfig.theme || {}),
      tokens: {
        ...DEFAULT_ADMIN_THEME.tokens,
        ...(userConfig.theme?.tokens || {}),
      },
    },
    pagination: {
      ...DEFAULT_ADMIN_CONFIG.pagination,
      ...(userConfig.pagination || {}),
    },
    permissions: {
      ...DEFAULT_ADMIN_PERMISSIONS,
      ...(userConfig.permissions || {}),
    },
    statusConfig: {
      ...DEFAULT_ADMIN_STATUS_CONFIG,
      ...(userConfig.statusConfig || {}),
    },
    confirmations: {
      ...DEFAULT_ADMIN_CONFIG.confirmations,
      ...(userConfig.confirmations || {}),
    },
  };
}
