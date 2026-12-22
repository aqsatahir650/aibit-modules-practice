import { withTransaction } from '../utils/db.js';
import { hashPassword, verifyPassword, validatePasswordPolicy } from '../utils/password.js';
import { normalizeEmail, isValidEmail } from '../utils/identifiers.js';
import { renderEmailTemplate } from '../templates/emailTemplates.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';
import { extractClientIp } from '../utils/ip.js';
import { enforceCaptchaIfEnabled } from '../utils/captcha.js';

export class PasswordService {
  constructor({ pool, userRepo, verificationRepo, sessionRepo, otpService, emailProvider, captchaProvider, auditRepo, config }) {
    this.pool = pool;
    this.userRepo = userRepo;
    this.verificationRepo = verificationRepo;
    this.sessionRepo = sessionRepo;
    this.otpService = otpService;
    this.emailProvider = emailProvider;
    this.captchaProvider = captchaProvider;
    this.auditRepo = auditRepo;
    this.config = config;
  }

  async requestPasswordReset({ identifier, channel = 'email', method = 'otp', captchaToken }, req = null) {
    await enforceCaptchaIfEnabled({
      config: this.config,
      captchaProvider: this.captchaProvider,
      captchaToken,
      req,
    });
    if (channel !== 'email' || method !== 'otp') {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Password reset uses email OTP only.', 400);
    }
    if (!this.config.features['email-otp']) {
      throw new AuthError(ERROR_CODES.FEATURE_DISABLED, 'Email OTP reset is disabled.', 404);
    }
    if (!this.emailProvider?.isConfigured()) {
      throw new AuthError(ERROR_CODES.PROVIDER_NOT_CONFIGURED, 'Email provider is not configured.', 503);
    }

    // Always return a generic success response to prevent account enumeration
    const genericResp = {
      accepted: true,
      message: 'If an account matches the provided email address, a verification code has been sent.',
    };

    const normEmail = normalizeEmail(identifier);
    if (!isValidEmail(normEmail)) return genericResp;
    const user = await this.userRepo.findByIdentifier('email', normEmail);
    if (!user || user.account_status === 'deleted' || user.account_status === 'suspended') return genericResp;

    const recipientName = user.first_name || user.full_name || user.email;
    const challenge = await this.otpService.createChallenge({
      userId: user.id,
      channel: 'email',
      purpose: 'password_reset',
      destination: normEmail,
      mode: 'otp',
      req,
    });
    const tpl = renderEmailTemplate(
      'email-verification-otp',
      { recipientName, otp: challenge.secret, expiresMinutes: Math.round(challenge.expiresInSeconds / 60) },
      this.config.branding,
    );
    await this.emailProvider.send({
      to: user.email,
      subject: `${this.config.branding.name}: Password reset code`,
      text: tpl.text,
      html: tpl.html,
      purpose: 'password_reset',
      otp: challenge.secret,
    });

    await this.auditRepo.logEvent({
      userId: user.id,
      eventType: 'auth.password_reset_requested',
      ipAddress: req ? extractClientIp(req) : null,
      metadata: { channel: 'email', method: 'otp' },
    });

    return { ...genericResp, challengeId: challenge.challengeId };
  }

  async resetPassword({ challengeId, otp, destination, newPassword }, req = null) {
    if (!otp) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Email verification code (OTP) is required.', 400);
    }

    const verified = await this.otpService.verifyChallenge({
      challengeId,
      channel: 'email',
      purpose: 'password_reset',
      destination: destination ? normalizeEmail(destination) : undefined,
      secretCode: otp,
      req,
    });

    const user = await this.userRepo.findById(verified.user_id);
    if (!user) {
      throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);
    }

    const policyCheck = validatePasswordPolicy(
      newPassword,
      this.config.passwordPolicy,
      [user.email, user.username],
    );
    if (!policyCheck.valid) {
      throw new AuthError(ERROR_CODES.PASSWORD_POLICY_FAILED, policyCheck.errors[0], 400, {
        errors: policyCheck.errors,
      });
    }

    const newHash = await hashPassword(newPassword);
    await withTransaction(this.pool, async (conn) => {
      await this.userRepo.updatePassword(conn, user.id, newHash);
      await this.verificationRepo.invalidateUserResetTokens(conn, user.id);
      await this.sessionRepo.revokeAllUserSessions(user.id, 'password_reset', null, conn);
    });

    await this.auditRepo.logEvent({
      userId: user.id,
      eventType: 'auth.password_reset_completed',
      ipAddress: req ? extractClientIp(req) : null,
    });

    if (user.email && this.emailProvider?.isConfigured()) {
      const tpl = renderEmailTemplate(
        'password-changed',
        { recipientName: user.first_name || user.full_name || user.email },
        this.config.branding,
      );
      await this.emailProvider.send({ to: user.email, ...tpl }).catch(() => {});
    }

    return { reset: true };
  }

  async changePassword({ userId, currentSessionId, currentPassword, newPassword }, req = null) {
    const user = await this.userRepo.findById(userId);
    if (!user || !user.password_hash) {
      throw new AuthError(ERROR_CODES.INVALID_CREDENTIALS, 'Password login is not set on this account.', 400);
    }

    const validCurrent = await verifyPassword(user.password_hash, currentPassword);
    if (!validCurrent) {
      throw new AuthError(ERROR_CODES.INVALID_CREDENTIALS, 'Current password is incorrect.', 401);
    }

    const policyCheck = validatePasswordPolicy(
      newPassword,
      this.config.passwordPolicy,
      [user.email, user.username],
    );
    if (!policyCheck.valid) {
      throw new AuthError(ERROR_CODES.PASSWORD_POLICY_FAILED, policyCheck.errors[0], 400, {
        errors: policyCheck.errors,
      });
    }

    const newHash = await hashPassword(newPassword);
    await withTransaction(this.pool, async (conn) => {
      await this.userRepo.updatePassword(conn, userId, newHash);
      await this.sessionRepo.revokeAllUserSessions(userId, 'password_changed', currentSessionId, conn);
    });

    await this.auditRepo.logEvent({
      userId,
      eventType: 'auth.password_changed',
      ipAddress: req ? extractClientIp(req) : null,
    });

    if (user.email && this.emailProvider?.isConfigured()) {
      const tpl = renderEmailTemplate(
        'password-changed',
        { recipientName: user.first_name || user.full_name || user.email },
        this.config.branding,
      );
      await this.emailProvider.send({ to: user.email, ...tpl }).catch(() => {});
    }

    return { changed: true };
  }
}
