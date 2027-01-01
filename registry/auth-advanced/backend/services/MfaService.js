import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { SignJWT, jwtVerify } from 'jose';
import { withTransaction } from '../utils/db.js';
import {
  encryptAesGcm,
  decryptAesGcm,
  generateRandomToken,
  hmacSha256Hex,
} from '../utils/crypto.js';
import { verifyPassword } from '../utils/password.js';
import { renderEmailTemplate } from '../templates/emailTemplates.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export class MfaService {
  constructor({ pool, userRepo, mfaRepo, sessionRepo, auditRepo, emailProvider, config }) {
    this.pool = pool;
    this.userRepo = userRepo;
    this.mfaRepo = mfaRepo;
    this.sessionRepo = sessionRepo;
    this.auditRepo = auditRepo;
    this.emailProvider = emailProvider;
    this.config = config;
  }

  _secretKey() {
    return new TextEncoder().encode(this.config.tokens.accessSecret);
  }

  async issueMfaPendingToken({ userId, rememberMe = false, method = 'password' }) {
    return new SignJWT({ purpose: 'mfa_pending', rememberMe: Boolean(rememberMe), method })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(String(userId))
      .setIssuer(this.config.tokens.issuer)
      .setAudience(this.config.tokens.audience)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(this._secretKey());
  }

  async verifyMfaPendingToken(token) {
    try {
      const { payload } = await jwtVerify(token, this._secretKey(), {
        algorithms: ['HS256'],
        issuer: this.config.tokens.issuer,
        audience: this.config.tokens.audience,
      });
      if (payload.purpose !== 'mfa_pending' || !payload.sub) {
        throw new Error('Invalid MFA token purpose');
      }
      return {
        userId: payload.sub,
        rememberMe: Boolean(payload.rememberMe),
        method: payload.method || 'password',
      };
    } catch {
      throw new AuthError(ERROR_CODES.MFA_INVALID, 'MFA challenge session expired or invalid.', 401);
    }
  }

  async beginTotpSetup(userId) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);

    const secret = new OTPAuth.Secret({ size: 20 });
    const totp = new OTPAuth.TOTP({
      issuer: this.config.branding.name || 'Universal Auth',
      label: user.email || user.username || user.id,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret,
    });

    const encrypted = encryptAesGcm(secret.base32, this.config.encryption.key);
    await withTransaction(this.pool, async (conn) => {
      await this.mfaRepo.upsertTotpEnrollment(conn, { userId, secretEncrypted: encrypted });
    });

    const otpauthUrl = totp.toString();
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl, { width: 220, margin: 1 });

    return {
      manualSecret: secret.base32,
      otpauthUrl,
      qrCodeDataUrl,
    };
  }

  async confirmTotpSetup(userId, code) {
    const method = await this.mfaRepo.getTotpMethod(userId);
    if (!method || !method.secret_encrypted) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'TOTP enrollment has not been initiated.', 400);
    }

    const base32Secret = decryptAesGcm(method.secret_encrypted, this.config.encryption.key);
    const totp = new OTPAuth.TOTP({
      issuer: this.config.branding.name || 'Universal Auth',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(base32Secret),
    });

    const delta = totp.validate({ token: String(code).trim(), window: 1 });
    if (delta === null) {
      throw new AuthError(ERROR_CODES.MFA_INVALID, 'Invalid authenticator verification code.', 400);
    }

    const plainCodes = this._generateRecoveryCodeSet(this.config.mfa?.recoveryCodeCount || 10);
    const hashedCodes = plainCodes.map((c) => this._hashRecoveryCode(userId, c));

    await withTransaction(this.pool, async (conn) => {
      await this.mfaRepo.activateTotp(conn, userId);
      if (this.config.features['recovery-codes']) {
        await this.mfaRepo.replaceRecoveryCodes(conn, userId, hashedCodes);
      }
    });

    await this.auditRepo.logEvent({ userId, eventType: 'auth.mfa_enabled' });
    const user = await this.userRepo.findById(userId);
    if (user?.email && this.emailProvider?.isConfigured()) {
      const tpl = renderEmailTemplate('mfa-enabled', { recipientName: user.first_name || user.email }, this.config.branding);
      await this.emailProvider.send({ to: user.email, ...tpl }).catch(() => {});
    }

    return {
      enabled: true,
      recoveryCodes: this.config.features['recovery-codes'] ? plainCodes : [],
    };
  }

  async verifyTotpOrRecovery(userId, { code = null, recoveryCode = null }) {
    if (recoveryCode) {
      if (!this.config.features['recovery-codes']) {
        throw new AuthError(ERROR_CODES.FEATURE_DISABLED, 'Recovery codes are disabled.', 404);
      }
      const normalized = String(recoveryCode).trim().toUpperCase().replace(/\s+/g, '');
      const hash = this._hashRecoveryCode(userId, normalized);
      const consumed = await withTransaction(this.pool, async (conn) => {
        return this.mfaRepo.consumeRecoveryCodeAtomic(conn, userId, hash);
      });
      if (!consumed) {
        throw new AuthError(ERROR_CODES.MFA_INVALID, 'Invalid or already used recovery code.', 400);
      }
      await this.auditRepo.logEvent({ userId, eventType: 'auth.mfa_recovery_code_used', severity: 'warning' });
      return { verified: true, via: 'recovery_code' };
    }

    const method = await this.mfaRepo.getTotpMethod(userId);
    if (!method || !method.is_verified || !method.secret_encrypted) {
      throw new AuthError(ERROR_CODES.MFA_INVALID, 'TOTP MFA is not active for this account.', 400);
    }

    const base32Secret = decryptAesGcm(method.secret_encrypted, this.config.encryption.key);
    const totp = new OTPAuth.TOTP({
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(base32Secret),
    });
    const delta = totp.validate({ token: String(code || '').trim(), window: 1 });
    if (delta === null) {
      await this.auditRepo.logEvent({ userId, eventType: 'auth.mfa_challenge_failed', severity: 'warning' });
      throw new AuthError(ERROR_CODES.MFA_INVALID, 'Invalid authenticator code.', 401);
    }
    return { verified: true, via: 'totp' };
  }

  async regenerateRecoveryCodes(userId, currentPassword) {
    const user = await this.userRepo.findById(userId);
    if (!user || !user.mfa_enabled) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'MFA must be enabled to regenerate recovery codes.', 400);
    }
    if (user.password_hash) {
      const ok = await verifyPassword(user.password_hash, currentPassword || '');
      if (!ok) throw new AuthError(ERROR_CODES.REAUTH_REQUIRED, 'Password verification required.', 401);
    }

    const plainCodes = this._generateRecoveryCodeSet(this.config.mfa?.recoveryCodeCount || 10);
    const hashes = plainCodes.map((c) => this._hashRecoveryCode(userId, c));
    await withTransaction(this.pool, async (conn) => {
      await this.mfaRepo.replaceRecoveryCodes(conn, userId, hashes);
    });
    await this.auditRepo.logEvent({ userId, eventType: 'auth.mfa_recovery_codes_regenerated' });
    return { recoveryCodes: plainCodes };
  }

  async disableMfa(userId, { currentPassword, code }) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);
    if (user.require_mfa) {
      throw new AuthError(ERROR_CODES.FORBIDDEN, 'MFA is enforced by organization policy and cannot be disabled.', 403);
    }

    if (user.password_hash) {
      const ok = await verifyPassword(user.password_hash, currentPassword || '');
      if (!ok) throw new AuthError(ERROR_CODES.REAUTH_REQUIRED, 'Current password verification failed.', 401);
    } else if (code) {
      await this.verifyTotpOrRecovery(userId, { code });
    } else {
      throw new AuthError(ERROR_CODES.REAUTH_REQUIRED, 'Reauthentication is required to disable MFA.', 401);
    }

    await withTransaction(this.pool, async (conn) => {
      await this.mfaRepo.disableMfa(conn, userId);
    });
    await this.auditRepo.logEvent({ userId, eventType: 'auth.mfa_disabled', severity: 'warning' });
    if (user.email && this.emailProvider?.isConfigured()) {
      const tpl = renderEmailTemplate('mfa-disabled', { recipientName: user.first_name || user.email }, this.config.branding);
      await this.emailProvider.send({ to: user.email, ...tpl }).catch(() => {});
    }
    return { disabled: true };
  }

  async getStatus(userId) {
    const method = await this.mfaRepo.getTotpMethod(userId);
    const remainingRecoveryCodes = await this.mfaRepo.countRemainingRecoveryCodes(userId);
    return {
      totpEnabled: Boolean(method?.is_verified),
      remainingRecoveryCodes,
    };
  }

  _generateRecoveryCodeSet(count = 10) {
    const codes = [];
    for (let i = 0; i < count; i += 1) {
      const raw = generateRandomToken(6).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10).padEnd(10, 'A');
      codes.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
    }
    return codes;
  }

  _hashRecoveryCode(userId, code) {
    const clean = String(code).trim().toUpperCase().replace(/-/g, '');
    return hmacSha256Hex(this.config.otp.hmacSecret, `recovery:${userId}:${clean}`);
  }
}
