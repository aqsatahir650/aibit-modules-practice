import { withTransaction } from '../utils/db.js';
import {
  generateNumericOtp,
  generateRandomToken,
  hmacSha256Hex,
  sha256Hex,
  timingSafeEqualHex,
} from '../utils/crypto.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';
import { extractClientIp } from '../utils/ip.js';

export class OtpService {
  constructor({ pool, verificationRepo, auditRepo, config }) {
    this.pool = pool;
    this.verificationRepo = verificationRepo;
    this.auditRepo = auditRepo;
    this.config = config;
  }

  _hashDestination(channel, purpose, destination) {
    return sha256Hex(`${channel}:${purpose}:${destination}`);
  }

  _signSecret(challengeId, purpose, destination, secretCode) {
    return hmacSha256Hex(
      this.config.otp.hmacSecret,
      `${challengeId}:${purpose}:${destination}:${secretCode}`,
    );
  }

  async createChallenge({
    userId = null,
    channel,
    purpose,
    destination,
    mode = 'otp', // 'otp' | 'link'
    metadata = null,
    req = null,
  }) {
    const destinationHash = this._hashDestination(channel, purpose, destination);
    const existing = await this.verificationRepo.findLatestActiveChallenge({ destinationHash, purpose });

    if (existing && new Date(existing.resend_available_at).getTime() > Date.now()) {
      const waitSeconds = Math.ceil((new Date(existing.resend_available_at).getTime() - Date.now()) / 1000);
      throw new AuthError(
        ERROR_CODES.OTP_COOLDOWN,
        `Please wait ${waitSeconds} seconds before requesting another code.`,
        429,
        { retryAfterSeconds: waitSeconds },
      );
    }

    const rawSecret = mode === 'link'
      ? generateRandomToken(32)
      : generateNumericOtp(this.config.otp.length);

    const now = Date.now();
    const expiresAt = new Date(now + this.config.otp.ttlSeconds * 1000);
    const resendAvailableAt = new Date(now + this.config.otp.resendCooldownSeconds * 1000);

    const challengeId = await withTransaction(this.pool, async (conn) => {
      await this.verificationRepo.invalidateObsoleteChallenges(conn, { destinationHash, userId, purpose });
      const { generateUuid } = await import('../utils/crypto.js');
      const id = generateUuid();
      const secretHmac = this._signSecret(id, purpose, destination, rawSecret);
      await this.verificationRepo.createChallenge(conn, {
        id,
        userId,
        channel,
        purpose,
        destination,
        destinationHash,
        secretHmac,
        maxAttempts: this.config.otp.maxAttempts,
        resendAvailableAt,
        expiresAt,
        metadata,
        createdIp: req ? extractClientIp(req) : null,
      });
      return id;
    });

    return {
      challengeId,
      secret: rawSecret,
      expiresAt,
      expiresInSeconds: this.config.otp.ttlSeconds,
      resendCooldownSeconds: this.config.otp.resendCooldownSeconds,
    };
  }

  async verifyChallenge({ challengeId = null, channel = null, purpose, destination = null, secretCode, req = null }) {
    let challenge = null;
    if (challengeId) {
      challenge = await this.verificationRepo.findById(challengeId);
    } else if (channel && destination) {
      const destinationHash = this._hashDestination(channel, purpose, destination);
      challenge = await this.verificationRepo.findLatestActiveChallenge({ destinationHash, purpose });
    }

    if (!challenge || challenge.purpose !== purpose || challenge.invalidated_at || challenge.consumed_at) {
      throw new AuthError(ERROR_CODES.OTP_INVALID, 'Invalid or obsolete verification challenge.', 400);
    }

    if (destination) {
      const expected = String(destination).trim().toLowerCase();
      const actual = String(challenge.destination || '').trim().toLowerCase();
      if (expected && actual && expected !== actual) {
        throw new AuthError(ERROR_CODES.OTP_INVALID, 'Invalid or obsolete verification challenge.', 400);
      }
    }

    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
      throw new AuthError(ERROR_CODES.OTP_EXPIRED, 'Verification code has expired.', 400);
    }

    if (challenge.attempts >= challenge.max_attempts) {
      throw new AuthError(
        ERROR_CODES.OTP_MAX_ATTEMPTS,
        'Maximum verification attempts exceeded. Request a new code.',
        429,
      );
    }

    const expectedHmac = this._signSecret(challenge.id, challenge.purpose, challenge.destination, String(secretCode).trim());
    const matches = timingSafeEqualHex(expectedHmac, challenge.secret_hmac);

    if (!matches) {
      await this.verificationRepo.incrementAttempts(challenge.id);
      const remaining = Math.max(challenge.max_attempts - (challenge.attempts + 1), 0);
      await this.auditRepo.logEvent({
        userId: challenge.user_id,
        eventType: 'auth.otp_verification_failed',
        severity: 'warning',
        ipAddress: req ? extractClientIp(req) : null,
        metadata: { purpose, remainingAttempts: remaining },
      });
      throw new AuthError(ERROR_CODES.OTP_INVALID, 'Invalid verification code.', 400, {
        remainingAttempts: remaining,
      });
    }

    const consumed = await withTransaction(this.pool, async (conn) => {
      return this.verificationRepo.consumeChallengeAtomic(conn, challenge.id);
    });

    if (!consumed) {
      throw new AuthError(ERROR_CODES.OTP_INVALID, 'Verification code has already been used or expired.', 400);
    }

    return {
      ...challenge,
      metadata: typeof challenge.metadata === 'string' ? JSON.parse(challenge.metadata) : challenge.metadata,
    };
  }
}
