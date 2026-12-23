import { z } from 'zod';
import { withTransaction } from '../utils/db.js';
import { generateRandomToken, sha256Hex } from '../utils/crypto.js';
import { normalizeEmail, isValidEmail } from '../utils/identifiers.js';
import { renderEmailTemplate } from '../templates/emailTemplates.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

const VALID_TRANSITIONS = Object.freeze({
  pending_verification: new Set(['active', 'suspended', 'deactivated', 'deleted']),
  pending_approval: new Set(['active', 'suspended', 'deleted']),
  active: new Set(['locked', 'suspended', 'deactivated', 'deleted']),
  locked: new Set(['active', 'suspended', 'deleted']),
  suspended: new Set(['active', 'deleted']),
  deactivated: new Set(['active', 'deleted']),
  deleted: new Set([]),
});

/** Drop retired SMS phone-verification policy keys from persisted/runtime settings. */
function sanitizeVerificationSettings(verification = {}) {
  const { requirePhoneVerification: _retired, ...safe } = verification || {};
  return safe;
}

const AdminSettingsPatchSchema = z
  .object({
    appName: z.string().trim().min(1).max(120).optional(),
    branding: z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        primaryColor: z.string().regex(/^#[0-9a-fA-F]{3,8}$/, 'Invalid hex color').optional(),
        accentColor: z.string().regex(/^#[0-9a-fA-F]{3,8}$/, 'Invalid hex color').optional(),
        supportEmail: z.string().email().max(180).optional(),
        logoUrl: z.union([z.literal(''), z.string().url().max(500)]).optional(),
      })
      .strict()
      .optional(),
    registration: z
      .object({
        mode: z.enum(['public', 'invite_only', 'admin_only', 'approval_required', 'disabled']).optional(),
      })
      .strict()
      .optional(),
    passwordPolicy: z
      .object({
        minLength: z.number().int().min(8).max(64).optional(),
        maxLength: z.number().int().min(16).max(256).optional(),
        requireUppercase: z.boolean().optional(),
        requireLowercase: z.boolean().optional(),
        requireNumber: z.boolean().optional(),
        requireSpecial: z.boolean().optional(),
        screenCommonPasswords: z.boolean().optional(),
      })
      .strict()
      .optional(),
    lockout: z
      .object({
        maxFailedAttempts: z.number().int().min(3).max(20).optional(),
        lockoutDurationSeconds: z.number().int().min(60).max(86400).optional(),
      })
      .strict()
      .optional(),
    verification: z
      .object({
        requireEmailVerification: z.boolean().optional(),
        emailMethod: z.enum(['otp', 'link', 'otp_and_link']).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export class AdminService {
  constructor({ pool, userRepo, rbacRepo, sessionRepo, auditRepo, settingsRepo = null, emailProvider, authService, config }) {
    this.pool = pool;
    this.userRepo = userRepo;
    this.rbacRepo = rbacRepo;
    this.sessionRepo = sessionRepo;
    this.auditRepo = auditRepo;
    this.settingsRepo = settingsRepo;
    this.emailProvider = emailProvider;
    this.authService = authService;
    this.config = config;
  }

  async _assertUserInTenantScope(targetUserId, scopeTenantId) {
    if (!scopeTenantId) return;
    const isMember = await this.userRepo.isMemberOfTenant(targetUserId, scopeTenantId);
    if (!isMember) {
      throw new AuthError(ERROR_CODES.TENANT_ACCESS_DENIED, 'Target user is outside your organization scope.', 403);
    }
  }

  async listUsers(query = {}) {
    const scopedQuery = {
      ...query,
      tenantId: query.scopeTenantId || query.tenantId || null,
    };
    const result = await this.userRepo.listUsers(scopedQuery);
    const enriched = await Promise.all(
      result.items.map(async (row) => {
        const rbac = await this.rbacRepo.getUserRolesAndPermissions(row.id);
        return {
          id: row.id,
          email: row.email,
          username: row.username,
          phoneNumber: row.phone_e164,
          emailVerified: Boolean(row.email_verified_at),
          phoneVerified: Boolean(row.phone_verified_at),
          accountStatus: row.account_status,
          mfaEnabled: Boolean(row.mfa_enabled),
          fullName: row.full_name || [row.first_name, row.last_name].filter(Boolean).join(' ') || null,
          roles: rbac.roles,
          lastLoginAt: row.last_login_at,
          createdAt: row.created_at,
        };
      }),
    );
    return { ...result, items: enriched };
  }

  async getUserDetails(userId, scopeTenantId = null) {
    await this._assertUserInTenantScope(userId, scopeTenantId);
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);
    const sessions = await this.sessionRepo.listActiveSessions(userId);
    return {
      user: await this.authService.formatPublicUser(user),
      activeSessionCount: sessions.length,
    };
  }

  async transitionUserStatus({ actorId, targetUserId, nextStatus, reason = null, scopeTenantId = null }) {
    await this._assertUserInTenantScope(targetUserId, scopeTenantId);
    const user = await this.userRepo.findById(targetUserId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);

    if (actorId === targetUserId && (nextStatus === 'suspended' || nextStatus === 'deleted' || nextStatus === 'deactivated')) {
      throw new AuthError(ERROR_CODES.FORBIDDEN, 'Administrators cannot suspend, deactivate, or delete their own account here.', 403);
    }

    const allowed = VALID_TRANSITIONS[user.account_status] || new Set();
    if (!allowed.has(nextStatus)) {
      throw new AuthError(
        ERROR_CODES.VALIDATION_ERROR,
        `Invalid status transition from "${user.account_status}" to "${nextStatus}".`,
        400,
      );
    }

    await withTransaction(this.pool, async (conn) => {
      await this.userRepo.updateAccountStatus(
        targetUserId,
        nextStatus,
        {
          suspendedReason: reason,
          approvedAt: nextStatus === 'active' && user.account_status === 'pending_approval' ? new Date() : user.approved_at,
          approvedBy: nextStatus === 'active' && user.account_status === 'pending_approval' ? actorId : user.approved_by,
        },
        conn,
      );
      if (nextStatus === 'suspended' || nextStatus === 'deactivated' || nextStatus === 'deleted') {
        await this.sessionRepo.revokeAllUserSessions(targetUserId, `admin_${nextStatus}`, null, conn);
      }
      await this.auditRepo.logEvent({
        userId: targetUserId,
        actorId,
        tenantId: scopeTenantId,
        eventType: `admin.user_${nextStatus}`,
        severity: nextStatus === 'suspended' ? 'warning' : 'info',
        metadata: { previousStatus: user.account_status, reason },
      }, conn);
    });

    if (user.email && this.emailProvider?.isConfigured()) {
      if (nextStatus === 'active' && user.account_status === 'pending_approval') {
        const tpl = renderEmailTemplate(
          'account-approval',
          { recipientName: user.first_name || user.email, actionUrl: `${this.config.appUrl}/login` },
          this.config.branding,
        );
        await this.emailProvider.send({ to: user.email, ...tpl }).catch(() => {});
      } else if (nextStatus === 'suspended') {
        const tpl = renderEmailTemplate(
          'account-suspension',
          { recipientName: user.first_name || user.email, reason },
          this.config.branding,
        );
        await this.emailProvider.send({ to: user.email, ...tpl }).catch(() => {});
      }
    }

    return { userId: targetUserId, accountStatus: nextStatus };
  }

  async updateVerificationStatus({ actorId, targetUserId, emailVerified, phoneVerified, scopeTenantId = null }) {
    if (typeof emailVerified !== 'boolean' && typeof phoneVerified !== 'boolean') {
      throw new AuthError(
        ERROR_CODES.VALIDATION_ERROR,
        'Provide emailVerified or phoneVerified as a boolean value.',
        400,
      );
    }

    await this._assertUserInTenantScope(targetUserId, scopeTenantId);
    const user = await this.userRepo.findById(targetUserId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);

    if (emailVerified === true && !user.email) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Cannot verify email for an account without an email address.', 400);
    }
    if (phoneVerified === true && !user.phone_e164) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Cannot verify phone for an account without a phone number.', 400);
    }

    await withTransaction(this.pool, async (conn) => {
      await this.userRepo.updateVerificationFlags(conn, targetUserId, { emailVerified, phoneVerified });
      await this.auditRepo.logEvent(
        {
          userId: targetUserId,
          actorId,
          tenantId: scopeTenantId,
          eventType: 'admin.verification_updated',
          metadata: { emailVerified, phoneVerified },
        },
        conn,
      );
    });

    const refreshed = await this.userRepo.findById(targetUserId);
    return {
      userId: targetUserId,
      emailVerified: Boolean(refreshed?.email_verified_at),
      phoneVerified: Boolean(refreshed?.phone_verified_at),
      accountStatus: refreshed?.account_status || user.account_status,
    };
  }

  async assignUserRoles({ actorId, actorRoles, targetUserId, roleSlugs, scopeTenantId = null }) {
    await this._assertUserInTenantScope(targetUserId, scopeTenantId);
    const user = await this.userRepo.findById(targetUserId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);

    if (roleSlugs.includes('super_admin') && !actorRoles.includes('super_admin')) {
      throw new AuthError(ERROR_CODES.FORBIDDEN, 'Only super_admin may assign the super_admin role.', 403);
    }

    await withTransaction(this.pool, async (conn) => {
      await this.rbacRepo.setUserRoles(conn, targetUserId, roleSlugs, actorId);
      await this.auditRepo.logEvent({
        userId: targetUserId,
        actorId,
        tenantId: scopeTenantId,
        eventType: 'admin.roles_updated',
        metadata: { roleSlugs },
      }, conn);
    });

    return this.rbacRepo.getUserRolesAndPermissions(targetUserId);
  }

  async revokeUserSessions({ actorId, targetUserId, scopeTenantId = null }) {
    await this._assertUserInTenantScope(targetUserId, scopeTenantId);
    const user = await this.userRepo.findById(targetUserId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);

    await this.sessionRepo.revokeAllUserSessions(targetUserId, 'admin_revoked');
    await this.auditRepo.logEvent({
      userId: targetUserId,
      actorId,
      tenantId: scopeTenantId,
      eventType: 'admin.sessions_revoked',
      severity: 'warning',
    });
    return { revoked: true };
  }

  async createInvitation({ actorId, email = null, roleSlugs = ['user'], tenantId = null, expiresInHours = 72, scopeTenantId = null }) {
    if (scopeTenantId && tenantId && String(tenantId) !== String(scopeTenantId)) {
      throw new AuthError(ERROR_CODES.TENANT_ACCESS_DENIED, 'Cannot issue invitation outside active organization scope.', 403);
    }
    const effectiveTenantId = scopeTenantId || tenantId || null;

    let emailNorm = null;
    if (email) {
      if (!isValidEmail(email)) throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Invalid invitation email.', 400);
      emailNorm = normalizeEmail(email);
    }
    const rawToken = generateRandomToken(32);
    const tokenHash = sha256Hex(rawToken);
    const boundedHours = Math.min(Math.max(Number(expiresInHours) || 72, 1), 720);
    const expiresAt = new Date(Date.now() + boundedHours * 3600 * 1000);

    const id = await withTransaction(this.pool, async (conn) => {
      const invId = await this.auditRepo.createInvitation(conn, {
        email: email?.trim() || null,
        emailNormalized: emailNorm,
        tokenHash,
        roleSlugs,
        tenantId: effectiveTenantId,
        invitedBy: actorId,
        expiresAt,
      });
      await this.auditRepo.logEvent({
        actorId,
        tenantId: effectiveTenantId,
        eventType: 'admin.invitation_created',
        metadata: { invitationId: invId, email: emailNorm, roleSlugs },
      }, conn);
      return invId;
    });

    const inviteUrl = `${this.config.appUrl}/register?invite=${encodeURIComponent(rawToken)}`;
    if (emailNorm && this.emailProvider?.isConfigured()) {
      const tpl = renderEmailTemplate('account-invitation', { actionUrl: inviteUrl }, this.config.branding);
      await this.emailProvider.send({ to: emailNorm, ...tpl }).catch(() => {});
    }

    return { id, inviteUrl, expiresAt };
  }

  async listInvitations({ status = null, search = null, scopeTenantId = null } = {}) {
    return this.auditRepo.listInvitations({
      tenantId: scopeTenantId,
      status,
      search,
    });
  }

  async revokeInvitation({ actorId, invitationId, scopeTenantId = null }) {
    const ok = await this.auditRepo.revokeInvitation(invitationId, scopeTenantId);
    if (!ok) {
      throw new AuthError(ERROR_CODES.NOT_FOUND, 'Invitation not found or already accepted.', 404);
    }
    await this.auditRepo.logEvent({
      actorId,
      tenantId: scopeTenantId,
      eventType: 'admin.invitation_revoked',
      metadata: { invitationId },
    });
    return { revoked: true };
  }

  async listAuditLogs(query = {}) {
    return this.auditRepo.listLogs({
      ...query,
      tenantId: query.scopeTenantId || query.tenantId || null,
    });
  }

  async getAuthSettings() {
    let persisted = null;
    if (this.settingsRepo) {
      persisted = await this.settingsRepo.getSetting('runtime_auth_settings');
    }

    const pVal = persisted?.value || {};
    return {
      appName: pVal.appName ?? this.config.appName,
      branding: {
        ...this.config.branding,
        ...(pVal.branding || {}),
      },
      registration: {
        mode: pVal.registration?.mode ?? this.config.registration.mode,
      },
      passwordPolicy: {
        ...this.config.passwordPolicy,
        ...(pVal.passwordPolicy || {}),
      },
      lockout: {
        ...this.config.lockout,
        ...(pVal.lockout || {}),
      },
      verification: sanitizeVerificationSettings({
        ...this.config.verification,
        ...(pVal.verification || {}),
      }),
      updatedAt: persisted?.updatedAt || null,
      updatedBy: persisted?.updatedBy || null,
    };
  }

  async updateAuthSettings({ actorId, patch, scopeTenantId = null }) {
    const parsed = AdminSettingsPatchSchema.safeParse(patch || {});
    if (!parsed.success) {
      throw new AuthError(
        ERROR_CODES.VALIDATION_ERROR,
        parsed.error.issues[0]?.message || 'Invalid authentication settings payload.',
        400,
        parsed.error.issues,
      );
    }

    const current = await this.getAuthSettings();
    const incoming = parsed.data;

    const merged = {
      appName: incoming.appName ?? current.appName,
      branding: { ...current.branding, ...(incoming.branding || {}) },
      registration: { ...current.registration, ...(incoming.registration || {}) },
      passwordPolicy: { ...current.passwordPolicy, ...(incoming.passwordPolicy || {}) },
      lockout: { ...current.lockout, ...(incoming.lockout || {}) },
      verification: sanitizeVerificationSettings({
        ...current.verification,
        ...(incoming.verification || {}),
      }),
    };

    if (merged.passwordPolicy.maxLength < merged.passwordPolicy.minLength) {
      throw new AuthError(
        ERROR_CODES.VALIDATION_ERROR,
        'passwordPolicy.maxLength must be greater than or equal to minLength.',
        400,
      );
    }

    if (this.settingsRepo) {
      await withTransaction(this.pool, async (conn) => {
        await this.settingsRepo.upsertSetting('runtime_auth_settings', merged, actorId, conn);
        await this.auditRepo.logEvent(
          {
            actorId,
            tenantId: scopeTenantId,
            eventType: 'admin.settings_updated',
            severity: 'warning',
            metadata: { updatedKeys: Object.keys(incoming) },
          },
          conn,
        );
      });
    }

    // Synchronize safe runtime config fields (never touches secrets, CORS, or required features)
    this.config.appName = merged.appName;
    this.config.branding = merged.branding;
    this.config.registration.mode = merged.registration.mode;
    this.config.passwordPolicy = merged.passwordPolicy;
    this.config.lockout = merged.lockout;
    this.config.verification = merged.verification;

    return this.getAuthSettings();
  }
}
