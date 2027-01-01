// Administrative Context & Configuration (Independently installable Target #2)
export { AuthAdminProvider, useAuthAdminContext } from './context/AdminAuthContext.jsx';
export { AdminThemeProvider, useAdminThemeContext } from './context/AdminThemeContext.jsx';
export {
  createAdminConfig,
  DEFAULT_ADMIN_CONFIG,
  DEFAULT_ADMIN_THEME,
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_ADMIN_STATUS_CONFIG,
} from './config/adminConfig.js';
export { createAdminHttpClient, AdminApiError } from './services/adminHttpClient.js';
export { createAdminServices } from './services/adminService.js';

// Administrative Hooks
export {
  useAuthAdmin,
  useAdminTheme,
  useAdminFeature,
  useAdminPermissions,
  useAdminUsers,
  useAdminRoles,
  useAdminPermissionsCatalog,
  useAdminInvitations,
  useAdminAuditLogs,
  useAdminAuthSettings,
} from './hooks/index.js';

// Reusable Configurable Admin Primitives
export {
  AdminGuard,
  AdminStatusBadge,
  AdminLoadingState,
  AdminErrorState,
  AdminModal,
  AdminConfirmDialog,
  AdminDataTable,
} from './components/ui/AdminPrimitives.jsx';

// Modular Configurable Administrative Components
export { AdminUserManagement } from './components/users/AdminUserManagement.jsx';
export { AdminRoleManagement } from './components/roles/AdminRoleManagement.jsx';
export { AdminPermissionManagement } from './components/permissions/AdminPermissionManagement.jsx';
export { AdminInvitationManagement } from './components/invitations/AdminInvitationManagement.jsx';
export { AdminAuditLogViewer } from './components/audit/AdminAuditLogViewer.jsx';
export { AdminAuthSettingsPanel } from './components/settings/AdminAuthSettingsPanel.jsx';
