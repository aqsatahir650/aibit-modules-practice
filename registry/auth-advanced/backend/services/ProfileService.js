import { withTransaction } from '../utils/db.js';
import { resolveFieldConfiguration, FORBIDDEN_PUBLIC_FIELDS } from '../config/fields.js';
import { normalizeEmail, isValidEmail, normalizePhoneE164, isValidPhoneE164 } from '../utils/identifiers.js';
import { verifyPassword } from '../utils/password.js';
import { renderEmailTemplate } from '../templates/emailTemplates.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export class ProfileService {
  constructor({ pool, userRepo, sessionRepo, auditRepo, otpService, emailProvider, storageProvider, authService, config }) {
    this.pool = pool;
    this.userRepo = userRepo;
    this.sessionRepo = sessionRepo;
    this.auditRepo = auditRepo;
    this.otpService = otpService;
    this.emailProvider = emailProvider;
    this.storageProvider = storageProvider;
    this.authService = authService;
    this.config = config;
  }

  async updateProfile(userId, rawPatch) {
    for (const key of Object.keys(rawPatch || {})) {
      if (FORBIDDEN_PUBLIC_FIELDS.has(key)) {
        throw new AuthError(ERROR_CODES.FORBIDDEN, `Field "${key}" cannot be updated directly.`, 403);
      }
    }

    const fields = resolveFieldConfiguration(
      this.config.registration?.fieldOverrides,
      this.config.registration?.customFields,
      this.config.features,
    );
    const fieldMap = new Map(fields.filter((f) => f.editableInProfile).map((f) => [f.name, f]));

    const allowlistedColumns = {};
    const customPatch = {};

    for (const [key, value] of Object.entries(rawPatch || {})) {
      const def = fieldMap.get(key);
      if (!def) continue;
      if (def.storageTarget?.startsWith('profile.')) {
        const col = def.storageTarget.slice('profile.'.length);
        if (col === 'alternative_phone_e164' && value) {
          const e164 = normalizePhoneE164(value);
          if (!isValidPhoneE164(e164)) {
            throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Invalid alternative phone number.', 400);
          }
          allowlistedColumns[col] = e164;
        } else {
          allowlistedColumns[col] = value;
        }
      } else if (def.storageTarget?.startsWith('custom.')) {
        customPatch[def.storageTarget.slice('custom.'.length)] = value;
      }
    }

    await this.userRepo.updateProfile(userId, allowlistedColumns, customPatch);
    await this.auditRepo.logEvent({ userId, eventType: 'account.profile_updated' });
    const updated = await this.userRepo.findById(userId);
    return this.authService.formatPublicUser(updated);
  }

  async uploadAvatar(userId, fileBuffer) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);

    const saved = await this.storageProvider.saveAvatar({
      buffer: fileBuffer,
      maxBytes: this.config.storage.maxAvatarBytes,
    });

    if (user.avatar_storage_key) {
      await this.storageProvider.deleteAvatar(user.avatar_storage_key);
    }
    await this.userRepo.updateAvatar(userId, {
      avatarUrl: saved.url,
      avatarStorageKey: saved.storageKey,
    });
    await this.auditRepo.logEvent({ userId, eventType: 'account.avatar_updated' });
    return { avatarUrl: saved.url };
  }

  async removeAvatar(userId) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);
    if (user.avatar_storage_key) {
      await this.storageProvider.deleteAvatar(user.avatar_storage_key);
    }
    await this.userRepo.updateAvatar(userId, { avatarUrl: null, avatarStorageKey: null });
    await this.auditRepo.logEvent({ userId, eventType: 'account.avatar_removed' });
    return { removed: true };
  }

  async requestEmailChange(userId, { newEmail, currentPassword }, req) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);
    if (user.password_hash) {
      const ok = await verifyPassword(user.password_hash, currentPassword || '');
      if (!ok) throw new AuthError(ERROR_CODES.REAUTH_REQUIRED, 'Current password verification failed.', 401);
    }
    if (!isValidEmail(newEmail)) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Valid new email address required.', 400);
    }
    const norm = normalizeEmail(newEmail);
    const existing = await this.userRepo.findByIdentifier('email', norm);
    if (existing && existing.id !== userId) {
      throw new AuthError(ERROR_CODES.DUPLICATE_ACCOUNT, 'This email address is already in use.', 409);
    }
    if (!this.emailProvider?.isConfigured()) {
      throw new AuthError(ERROR_CODES.PROVIDER_NOT_CONFIGURED, 'Email provider is not configured.', 503);
    }

    const ch = await this.otpService.createChallenge({
      userId,
      channel: 'email',
      purpose: 'change_email',
      destination: norm,
      mode: 'otp',
      metadata: { rawEmail: newEmail.trim() },
      req,
    });

    const tpl = renderEmailTemplate(
      'email-change-verification',
      { recipientName: user.first_name || user.email, otp: ch.secret },
      this.config.branding,
    );
    await this.emailProvider.send({ to: newEmail.trim(), ...tpl });
    return { challengeId: ch.challengeId, expiresInSeconds: ch.expiresInSeconds };
  }

  async confirmEmailChange(userId, { challengeId, code }, req) {
    const verified = await this.otpService.verifyChallenge({
      challengeId,
      purpose: 'change_email',
      secretCode: code,
      req,
    });
    if (verified.user_id !== userId) {
      throw new AuthError(ERROR_CODES.FORBIDDEN, 'Challenge does not belong to current user.', 403);
    }
    const rawEmail = verified.metadata?.rawEmail || verified.destination;
    await withTransaction(this.pool, async (conn) => {
      await this.userRepo.updateEmail(conn, userId, rawEmail, normalizeEmail(rawEmail));
    });
    await this.auditRepo.logEvent({ userId, eventType: 'account.email_changed' });
    return { updated: true, email: rawEmail };
  }

  async deactivateAccount(userId, currentPassword) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);
    if (user.password_hash) {
      const ok = await verifyPassword(user.password_hash, currentPassword || '');
      if (!ok) throw new AuthError(ERROR_CODES.REAUTH_REQUIRED, 'Password confirmation required.', 401);
    }
    await withTransaction(this.pool, async (conn) => {
      await this.userRepo.updateAccountStatus(userId, 'deactivated', {}, conn);
      await this.sessionRepo.revokeAllUserSessions(userId, 'account_deactivated', null, conn);
    });
    await this.auditRepo.logEvent({ userId, eventType: 'account.deactivated', severity: 'warning' });
    return { deactivated: true };
  }

  async deleteAccount(userId, currentPassword) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);
    if (user.password_hash) {
      const ok = await verifyPassword(user.password_hash, currentPassword || '');
      if (!ok) throw new AuthError(ERROR_CODES.REAUTH_REQUIRED, 'Password confirmation required.', 401);
    }
    await withTransaction(this.pool, async (conn) => {
      await this.userRepo.updateAccountStatus(userId, 'deleted', {}, conn);
      await this.sessionRepo.revokeAllUserSessions(userId, 'account_deleted', null, conn);
    });
    await this.auditRepo.logEvent({ userId, eventType: 'account.deleted', severity: 'warning' });
    if (user.email && this.emailProvider?.isConfigured()) {
      const tpl = renderEmailTemplate('account-deletion-confirmation', { recipientName: user.first_name || user.email }, this.config.branding);
      await this.emailProvider.send({ to: user.email, ...tpl }).catch(() => {});
    }
    return { deleted: true };
  }

  async exportPersonalData(userId) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);
    const formatted = await this.authService.formatPublicUser(user);
    const sessions = await this.sessionRepo.listActiveSessions(userId);
    const auditLogs = await this.auditRepo.listLogs({ userId, page: 1, pageSize: 50 });
    return {
      exportedAt: new Date().toISOString(),
      account: formatted,
      activeSessions: sessions,
      recentSecurityEvents: auditLogs,
    };
  }
}
