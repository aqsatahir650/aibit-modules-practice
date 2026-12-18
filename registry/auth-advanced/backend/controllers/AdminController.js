import { sha256Hex } from '../utils/crypto.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export class AdminController {
  constructor({ adminService, rbacRepo, sessionRepo, auditRepo, config = null }) {
    this.adminService = adminService;
    this.rbacRepo = rbacRepo;
    this.sessionRepo = sessionRepo;
    this.auditRepo = auditRepo;
    this.config = config;
  }

  adminHealth = async (req, res) => {
    res.json({
      success: true,
      data: {
        ok: true,
        adminEnabled: this.config?.admin?.enabled !== false,
        tenantScope: req.adminTenantScope || null,
        actorId: req.auth?.userId || null,
      },
    });
  };

  listUsers = async (req, res, next) => {
    try {
      const data = await this.adminService.listUsers({
        ...req.query,
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  getUser = async (req, res, next) => {
    try {
      const data = await this.adminService.getUserDetails(
        req.params.userId,
        req.adminTenantScope || null,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  approveUser = async (req, res, next) => {
    try {
      const data = await this.adminService.transitionUserStatus({
        actorId: req.auth.userId,
        targetUserId: req.params.userId,
        nextStatus: 'active',
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  activateUser = async (req, res, next) => {
    try {
      const data = await this.adminService.transitionUserStatus({
        actorId: req.auth.userId,
        targetUserId: req.params.userId,
        nextStatus: 'active',
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  suspendUser = async (req, res, next) => {
    try {
      const data = await this.adminService.transitionUserStatus({
        actorId: req.auth.userId,
        targetUserId: req.params.userId,
        nextStatus: 'suspended',
        reason: req.body?.reason || null,
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  deactivateUser = async (req, res, next) => {
    try {
      const data = await this.adminService.transitionUserStatus({
        actorId: req.auth.userId,
        targetUserId: req.params.userId,
        nextStatus: 'deactivated',
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  updateVerificationStatus = async (req, res, next) => {
    try {
      const { emailVerified, phoneVerified } = req.body || {};
      const data = await this.adminService.updateVerificationStatus({
        actorId: req.auth.userId,
        targetUserId: req.params.userId,
        emailVerified,
        phoneVerified,
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  assignRoles = async (req, res, next) => {
    try {
      const roleSlugs = Array.isArray(req.body?.roles) ? req.body.roles : [];
      const data = await this.adminService.assignUserRoles({
        actorId: req.auth.userId,
        actorRoles: req.auth.roles,
        targetUserId: req.params.userId,
        roleSlugs,
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  revokeUserSessions = async (req, res, next) => {
    try {
      const data = await this.adminService.revokeUserSessions({
        actorId: req.auth.userId,
        targetUserId: req.params.userId,
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  listRoles = async (_req, res, next) => {
    try {
      const roles = await this.rbacRepo.listRoles();
      res.json({ success: true, data: { roles } });
    } catch (err) {
      next(err);
    }
  };

  createRole = async (req, res, next) => {
    try {
      const { slug, name, description, isAdmin, permissions } = req.body || {};
      if (!slug || !name) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Role slug and name are required.', 400);
      }
      const id = await this.rbacRepo.createRole({
        slug: String(slug).trim().toLowerCase(),
        name: String(name).trim(),
        description,
        isAdmin: Boolean(isAdmin),
        permissionKeys: Array.isArray(permissions) ? permissions : [],
      });
      await this.auditRepo?.logEvent?.({
        actorId: req.auth?.userId || null,
        tenantId: req.adminTenantScope || null,
        eventType: 'admin.role_created',
        metadata: { roleId: id, slug },
      }).catch(() => {});
      res.status(201).json({ success: true, data: { id } });
    } catch (err) {
      next(err);
    }
  };

  updateRole = async (req, res, next) => {
    try {
      const { name, description, isAdmin, permissions } = req.body || {};
      await this.rbacRepo.updateRole(req.params.roleId, {
        name,
        description,
        isAdmin,
        permissionKeys: Array.isArray(permissions) ? permissions : undefined,
      });
      await this.auditRepo?.logEvent?.({
        actorId: req.auth?.userId || null,
        tenantId: req.adminTenantScope || null,
        eventType: 'admin.role_updated',
        metadata: { roleId: req.params.roleId },
      }).catch(() => {});
      res.json({ success: true, data: { updated: true } });
    } catch (err) {
      next(err);
    }
  };

  setRolePermissions = async (req, res, next) => {
    try {
      const permissionKeys = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
      await this.rbacRepo.setRolePermissions(req.params.roleId, permissionKeys);
      await this.auditRepo?.logEvent?.({
        actorId: req.auth?.userId || null,
        tenantId: req.adminTenantScope || null,
        eventType: 'admin.role_permissions_updated',
        metadata: { roleId: req.params.roleId, permissionCount: permissionKeys.length },
      }).catch(() => {});
      res.json({ success: true, data: { updated: true } });
    } catch (err) {
      next(err);
    }
  };

  listPermissions = async (_req, res, next) => {
    try {
      const permissions = await this.rbacRepo.listPermissions();
      res.json({ success: true, data: { permissions } });
    } catch (err) {
      next(err);
    }
  };

  createPermission = async (req, res, next) => {
    try {
      const { keyName, name, description, category } = req.body || {};
      if (!keyName || !name) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Permission keyName and name are required.', 400);
      }
      const id = await this.rbacRepo.createPermission({ keyName, name, description, category });
      await this.auditRepo?.logEvent?.({
        actorId: req.auth?.userId || null,
        tenantId: req.adminTenantScope || null,
        eventType: 'admin.permission_created',
        metadata: { permissionId: id, keyName },
      }).catch(() => {});
      res.status(201).json({ success: true, data: { id } });
    } catch (err) {
      next(err);
    }
  };

  listAuditLogs = async (req, res, next) => {
    try {
      const result = await this.adminService.listAuditLogs({
        ...req.query,
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({
        success: true,
        data: {
          logs: result.items,
          total: result.total,
          page: result.page,
          pageSize: result.pageSize,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  createInvitation = async (req, res, next) => {
    try {
      const { email, roles, tenantId, expiresInHours } = req.body || {};
      const data = await this.adminService.createInvitation({
        actorId: req.auth.userId,
        email,
        roleSlugs: Array.isArray(roles) ? roles : ['user'],
        tenantId,
        expiresInHours,
        scopeTenantId: req.adminTenantScope || null,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  listInvitations = async (req, res, next) => {
    try {
      const invitations = await this.adminService.listInvitations({
        status: req.query.status || null,
        search: req.query.search || null,
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data: { invitations } });
    } catch (err) {
      next(err);
    }
  };

  revokeInvitation = async (req, res, next) => {
    try {
      const data = await this.adminService.revokeInvitation({
        actorId: req.auth.userId,
        invitationId: req.params.invitationId,
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  validateInvitation = async (req, res, next) => {
    try {
      const token = String(req.query.token || '');
      if (!token) throw new AuthError(ERROR_CODES.INVITATION_INVALID, 'Missing invitation token.', 400);
      const inv = await this.auditRepo.findValidInvitation(sha256Hex(token));
      if (!inv) throw new AuthError(ERROR_CODES.INVITATION_INVALID, 'Invitation invalid or expired.', 400);
      res.json({
        success: true,
        data: { valid: true, email: inv.email || null, expiresAt: inv.expires_at },
      });
    } catch (err) {
      next(err);
    }
  };

  getSettings = async (_req, res, next) => {
    try {
      const settings = await this.adminService.getAuthSettings();
      res.json({ success: true, data: { settings } });
    } catch (err) {
      next(err);
    }
  };

  updateSettings = async (req, res, next) => {
    try {
      const settings = await this.adminService.updateAuthSettings({
        actorId: req.auth.userId,
        patch: req.body,
        scopeTenantId: req.adminTenantScope || null,
      });
      res.json({ success: true, data: { settings } });
    } catch (err) {
      next(err);
    }
  };
}
