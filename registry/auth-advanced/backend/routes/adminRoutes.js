import express from 'express';
import { requireFeature } from '../middleware/featureGuard.js';
import { requirePermission } from '../middleware/rbacMiddleware.js';

/**
 * Administrative authentication & identity management Express router.
 * - If config.admin.enabled === false, mounts zero administrative endpoints.
 * - Only mounts handlers for enabled administrative features so disabled features expose zero unauthorized APIs.
 * - Guards every endpoint with CSRF (on mutations), JWT authentication, adminAccessGuard (role + tenant boundary), and granular RBAC permissions.
 */
export function buildAdminRouter({
  config,
  controllers,
  middleware,
}) {
  const router = express.Router();

  if (config.admin?.enabled === false) {
    return router;
  }

  const { authRequired, csrfRequired, adminAccessGuard } = middleware;
  const { adminCtrl, authCtrl, configCtrl } = controllers;
  const features = config.features || {};
  const feat = (id) => requireFeature(config, id);

  // Standalone admin bootstrap endpoints (enables separate admin frontend / separate admin backend arrangements)
  if (configCtrl && authCtrl) {
    router.get('/admin/config', configCtrl.getPublicConfig);
    router.get('/admin/csrf', authCtrl.initCsrf);
    router.get('/admin/me', authRequired, adminAccessGuard, authCtrl.me);
  }
  router.get('/admin/health', authRequired, adminAccessGuard, adminCtrl.adminHealth);

  // Invitations management (admin-only; /invitations/validate lives on customerRouter)
  if (features['invitation-registration']) {
    router.get(
      ['/invitations', '/admin/invitations'],
      feat('invitation-registration'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:users:invite'),
      adminCtrl.listInvitations,
    );
    router.post(
      ['/invitations', '/admin/invitations'],
      csrfRequired,
      feat('invitation-registration'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:users:invite'),
      adminCtrl.createInvitation,
    );
    router.delete(
      ['/invitations/:invitationId', '/admin/invitations/:invitationId'],
      csrfRequired,
      feat('invitation-registration'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:users:invite'),
      adminCtrl.revokeInvitation,
    );
  }

  // User management & verification management
  if (features['admin-user-management']) {
    router.get(
      '/admin/users',
      feat('admin-user-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:users:read'),
      adminCtrl.listUsers,
    );
    router.get(
      '/admin/users/:userId',
      feat('admin-user-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:users:read'),
      adminCtrl.getUser,
    );
    router.post(
      '/admin/users/:userId/deactivate',
      csrfRequired,
      feat('admin-user-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:users:write'),
      adminCtrl.deactivateUser,
    );
    router.patch(
      '/admin/users/:userId/verification',
      csrfRequired,
      feat('admin-user-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:users:write'),
      adminCtrl.updateVerificationStatus,
    );
    router.post(
      '/admin/users/:userId/revoke-sessions',
      csrfRequired,
      feat('admin-user-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:sessions:revoke'),
      adminCtrl.revokeUserSessions,
    );
  }

  // Account approval
  if (features['account-approval']) {
    router.post(
      '/admin/users/:userId/approve',
      csrfRequired,
      feat('account-approval'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:users:write'),
      adminCtrl.approveUser,
    );
  }

  // Account suspension & reactivation
  if (features['account-suspension']) {
    router.post(
      '/admin/users/:userId/activate',
      csrfRequired,
      feat('account-suspension'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:users:write'),
      adminCtrl.activateUser,
    );
    router.post(
      '/admin/users/:userId/suspend',
      csrfRequired,
      feat('account-suspension'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:users:write'),
      adminCtrl.suspendUser,
    );
  }

  // Role management
  if (features['role-management']) {
    router.put(
      '/admin/users/:userId/roles',
      csrfRequired,
      feat('role-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:roles:write'),
      adminCtrl.assignRoles,
    );
    router.get(
      '/admin/roles',
      feat('role-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:roles:read'),
      adminCtrl.listRoles,
    );
    router.post(
      '/admin/roles',
      csrfRequired,
      feat('role-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:roles:write'),
      adminCtrl.createRole,
    );
    router.patch(
      '/admin/roles/:roleId',
      csrfRequired,
      feat('role-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:roles:write'),
      adminCtrl.updateRole,
    );
  }

  // Permission management
  if (features['permission-management']) {
    router.put(
      '/admin/roles/:roleId/permissions',
      csrfRequired,
      feat('permission-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:permissions:write'),
      adminCtrl.setRolePermissions,
    );
    router.get(
      '/admin/permissions',
      feat('permission-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:permissions:read'),
      adminCtrl.listPermissions,
    );
    router.post(
      '/admin/permissions',
      csrfRequired,
      feat('permission-management'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:permissions:write'),
      adminCtrl.createPermission,
    );
  }

  // Security audit logs
  if (features['security-audit-logs']) {
    router.get(
      '/admin/audit-logs',
      feat('security-audit-logs'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:audit:read'),
      adminCtrl.listAuditLogs,
    );
  }

  // Authorized authentication settings
  if (features['admin-auth-settings']) {
    router.get(
      '/admin/settings',
      feat('admin-auth-settings'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:settings:read'),
      adminCtrl.getSettings,
    );
    router.patch(
      '/admin/settings',
      csrfRequired,
      feat('admin-auth-settings'),
      authRequired,
      adminAccessGuard,
      requirePermission('auth:settings:write'),
      adminCtrl.updateSettings,
    );
  }

  return router;
}
