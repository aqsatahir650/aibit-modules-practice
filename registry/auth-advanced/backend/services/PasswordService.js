import { withTransaction } from '../utils/db.js';
import { hashPassword, verifyPassword, validatePasswordPolicy } from '../utils/password.js';
import { normalizeEmail, isValidEmail } from '../utils/identifiers.js';
import { renderEmailTemplate } from '../templates/emailTemplates.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';
import { extractClientIp } from '../utils/ip.js';
import { enforceCaptchaIfEnabled } from '../utils/captcha.js';
import { generateRandomToken, sha256Hex } from '../utils/crypto.js';

const RESET_PURPOSE = 'password_reset';
const GENERIC_RESET_MESSAGE =
  'If an account matches the provided email address, a verification code has been sent.';

function maskEmail(email) {
  const normalized = normalizeEmail(email);
  const at = normalized.indexOf('@');
  if (at < 1) return '***';
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  const visible = local.slice(0, 1);
  return `${visible}***@${domain}`;
}

function authorizationTtlSeconds(config) {
  return Number(config.passwordReset?.authorizationTtlSeconds || config.passwordReset?.ttlSeconds || 600);
}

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

  _genericResetResponse({ challengeId, destination, resendCooldownSeconds }) {
    return {
      accepted: true,
      message: GENERIC_RESET_MESSAGE,
      challengeId,
      destinationMasked: maskEmail(destination),
      resendCooldownSeconds: resendCooldownSeconds ?? this.config.otp.resendCooldownSeconds,
    };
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

    const normEmail = normalizeEmail(identifier);
    if (!isValidEmail(normEmail)) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Enter a valid email address.', 400);
    }

    const user = await this.userRepo.findByIdentifier('email', normEmail);
    const eligible = Boolean(
      user && user.account_status !== 'deleted' && user.account_status !== 'suspended',
    );

    const challenge = await this.otpService.createChallenge({
      userId: eligible ? user.id : null,
      channel: 'email',
      purpose: RESET_PURPOSE,
      destination: normEmail,
      mode: 'otp',
      req,
    });

    if (eligible) {
      await this.verificationRepo.invalidateUserResetTokens(this.pool, user.id);
      const recipientName = user.first_name || user.full_name || user.email;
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
        purpose: RESET_PURPOSE,
        otp: challenge.secret,
      }).catch(() => {});

      await this.auditRepo.logEvent({
        userId: user.id,
        eventType: 'auth.password_reset_requested',
        ipAddress: req ? extractClientIp(req) : null,
        metadata: { channel: 'email', method: 'otp' },
      });
    }

    return this._genericResetResponse({
      challengeId: challenge.challengeId,
      destination: normEmail,
      resendCooldownSeconds: challenge.resendCooldownSeconds,
    });
  }

  async verifyPasswordResetOtp({ challengeId, otp, destination }, req = null) {
    if (!otp) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Email verification code (OTP) is required.', 400);
    }
    if (String(otp).trim().length !== Number(this.config.otp.length || 6)) {
      throw new AuthError(ERROR_CODES.OTP_INVALID, 'Invalid verification code.', 400);
    }

    const verified = await this.otpService.verifyChallenge({
      challengeId,
      channel: 'email',
      purpose: RESET_PURPOSE,
      destination: destination ? normalizeEmail(destination) : undefined,
      secretCode: otp,
      req,
    });

    if (!verified.user_id) {
      throw new AuthError(ERROR_CODES.OTP_INVALID, 'Invalid verification code.', 400);
    }

    const user = await this.userRepo.findById(verified.user_id);
    if (!user || user.account_status === 'deleted' || user.account_status === 'suspended') {
      throw new AuthError(ERROR_CODES.OTP_INVALID, 'Invalid verification code.', 400);
    }

    const rawToken = generateRandomToken(32);
    const tokenHash = sha256Hex(rawToken);
    const ttlSeconds = authorizationTtlSeconds(this.config);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    await withTransaction(this.pool, async (conn) => {
      await this.verificationRepo.invalidateUserResetTokens(conn, user.id);
      await this.verificationRepo.createPasswordResetToken(conn, {
        userId: user.id,
        challengeId: verified.id,
        purpose: RESET_PURPOSE,
        tokenHash,
        expiresAt,
        requestedIp: req ? extractClientIp(req) : null,
      });
    });

    await this.auditRepo.logEvent({
      userId: user.id,
      eventType: 'auth.password_reset_otp_verified',
      ipAddress: req ? extractClientIp(req) : null,
      metadata: { purpose: RESET_PURPOSE },
    });

    return {
      verified: true,
      resetAuthorization: rawToken,
      expiresInSeconds: ttlSeconds,
    };
  }

  async _loadResetAuthorization(resetAuthorization) {
    if (!resetAuthorization || typeof resetAuthorization !== 'string') {
      throw new AuthError(
        ERROR_CODES.TOKEN_INVALID,
        'Password reset authorization is required.',
        400,
      );
    }

    const record = await this.verificationRepo.findPasswordResetTokenByHash(sha256Hex(resetAuthorization));
    if (!record || record.purpose !== RESET_PURPOSE) {
      throw new AuthError(ERROR_CODES.TOKEN_INVALID, 'Password reset authorization is invalid.', 400);
    }
    if (record.used_at || record.invalidated_at) {
      throw new AuthError(ERROR_CODES.TOKEN_INVALID, 'Password reset authorization is no longer valid.', 400);
    }
    if (new Date(record.expires_at).getTime() <= Date.now()) {
      throw new AuthError(ERROR_CODES.TOKEN_EXPIRED, 'Password reset authorization has expired.', 400);
    }
    return record;
  }

  async resetPassword({ resetAuthorization, newPassword }, req = null) {
    const record = await this._loadResetAuthorization(resetAuthorization);

    const user = await this.userRepo.findById(record.user_id);
    if (!user) {
      throw new AuthError(ERROR_CODES.TOKEN_INVALID, 'Password reset authorization is invalid.', 400);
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
      const consumed = await this.verificationRepo.consumePasswordResetTokenAtomic(
        conn,
        sha256Hex(resetAuthorization),
      );
      if (!consumed || consumed.user_id !== user.id || consumed.purpose !== RESET_PURPOSE) {
        throw new AuthError(ERROR_CODES.TOKEN_INVALID, 'Password reset authorization is no longer valid.', 400);
      }
      if (consumed.challenge_id && record.challenge_id && consumed.challenge_id !== record.challenge_id) {
        throw new AuthError(ERROR_CODES.TOKEN_INVALID, 'Password reset authorization is invalid.', 400);
      }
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
