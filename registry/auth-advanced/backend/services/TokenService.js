import { withTransaction } from '../utils/db.js';
import { generateRandomToken, sha256Hex, generateUuid } from '../utils/crypto.js';
import { signAccessToken } from '../utils/jwt.js';
import { anonymizeIpPrefix, extractClientIp, summarizeUserAgent } from '../utils/ip.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export class TokenService {
  constructor({ pool, sessionRepo, userRepo, auditRepo, emailProvider, config }) {
    this.pool = pool;
    this.sessionRepo = sessionRepo;
    this.userRepo = userRepo;
    this.auditRepo = auditRepo;
    this.emailProvider = emailProvider;
    this.config = config;
  }

  _computeSessionDurations(rememberMe) {
    const allowRemember = Boolean(this.config.features['remember-me'] && rememberMe);
    const refreshTtlSec = allowRemember
      ? this.config.tokens.rememberMeTtlSeconds
      : this.config.tokens.refreshTtlSeconds;
    const boundedTtlSec = Math.min(refreshTtlSec, this.config.tokens.maxAbsoluteSessionSeconds);
    const idleSec = Math.min(
      allowRemember ? boundedTtlSec : this.config.tokens.idleTimeoutSeconds,
      boundedTtlSec,
    );
    const now = Date.now();
    return {
      allowRemember,
      refreshMaxAgeMs: boundedTtlSec * 1000,
      refreshExpiresAt: new Date(now + boundedTtlSec * 1000),
      idleExpiresAt: new Date(now + idleSec * 1000),
      absoluteExpiresAt: new Date(now + boundedTtlSec * 1000),
    };
  }

  async issueNewSession({ userId, rememberMe = false, activeTenantId = null, req }) {
    const rawRefreshToken = generateRandomToken(48);
    const refreshTokenHash = sha256Hex(rawRefreshToken);
    const durations = this._computeSessionDurations(rememberMe);
    const ip = req ? extractClientIp(req) : null;
    const ipPrefix = ip ? anonymizeIpPrefix(ip) : null;
    const { deviceLabel, userAgentSummary } = summarizeUserAgent(req?.headers?.['user-agent']);

    const created = await withTransaction(this.pool, async (conn) => {
      return this.sessionRepo.createSessionAndToken(conn, {
        userId,
        rememberMe: durations.allowRemember,
        deviceLabel,
        userAgentSummary,
        ipPrefix,
        activeTenantId,
        idleExpiresAt: durations.idleExpiresAt,
        absoluteExpiresAt: durations.absoluteExpiresAt,
        refreshTokenHash,
        refreshExpiresAt: durations.refreshExpiresAt,
      });
    });

    const { token: accessToken } = await signAccessToken(
      { userId, sessionId: created.sessionId, tenantId: activeTenantId },
      this.config.tokens,
    );

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      refreshMaxAgeMs: durations.refreshMaxAgeMs,
      sessionId: created.sessionId,
      csrfToken: generateRandomToken(32),
    };
  }

  /**
   * Single-use refresh token rotation with atomic replay/reuse detection.
   * If an already-used refresh token is presented, revokes the entire token family!
   */
  async rotateRefreshToken(rawRefreshToken, req) {
    if (!rawRefreshToken) {
      throw new AuthError(ERROR_CODES.TOKEN_INVALID, 'Refresh token missing.', 401);
    }
    const tokenHash = sha256Hex(rawRefreshToken);
    const existing = await this.sessionRepo.findRefreshTokenByHash(tokenHash);
    if (!existing) {
      throw new AuthError(ERROR_CODES.TOKEN_INVALID, 'Invalid refresh token.', 401);
    }

    // Reuse detection: token was already used or explicitly revoked
    if (existing.used_at || existing.revoked_at || existing.session_revoked_at) {
      await this.sessionRepo.revokeTokenFamily(existing.token_family_id, 'refresh_token_reuse_detected');
      await this.auditRepo.logEvent({
        userId: existing.user_id,
        eventType: 'auth.refresh_token_reuse_detected',
        severity: 'critical',
        ipAddress: req ? extractClientIp(req) : null,
        userAgent: req?.headers?.['user-agent'],
        metadata: { sessionId: existing.session_id, familyId: existing.token_family_id },
      });
      throw new AuthError(
        ERROR_CODES.TOKEN_REUSE_DETECTED,
        'Refresh token reuse detected. Session family has been revoked.',
        401,
      );
    }

    const now = Date.now();
    if (
      new Date(existing.expires_at).getTime() <= now ||
      new Date(existing.idle_expires_at).getTime() <= now ||
      new Date(existing.absolute_expires_at).getTime() <= now
    ) {
      await this.sessionRepo.revokeSession(existing.session_id, existing.user_id, 'session_expired');
      throw new AuthError(ERROR_CODES.TOKEN_EXPIRED, 'Session has expired.', 401);
    }

    const user = await this.userRepo.findById(existing.user_id);
    if (!user || user.account_status !== 'active') {
      await this.sessionRepo.revokeSession(existing.session_id, existing.user_id, 'account_inactive');
      throw new AuthError(ERROR_CODES.UNAUTHORIZED, 'Account is not active.', 401);
    }

    const nextRawRefresh = generateRandomToken(48);
    const nextHash = sha256Hex(nextRawRefresh);
    const nextTokenIdHint = generateUuid();
    const idleWindowSec = Math.min(
      existing.remember_me ? this.config.tokens.rememberMeTtlSeconds : this.config.tokens.idleTimeoutSeconds,
      this.config.tokens.maxAbsoluteSessionSeconds,
    );
    const candidateIdle = new Date(now + idleWindowSec * 1000);
    const absExp = new Date(existing.absolute_expires_at);
    const newIdleExpiresAt = candidateIdle < absExp ? candidateIdle : absExp;

    await withTransaction(this.pool, async (conn) => {
      const won = await this.sessionRepo.markRefreshTokenUsedAtomic(conn, existing.id, nextTokenIdHint);
      if (!won) {
        // Lost concurrent race or reuse detected inside transaction
        await this.sessionRepo.revokeTokenFamily(existing.token_family_id, 'concurrent_or_reuse_conflict', conn);
        throw new AuthError(
          ERROR_CODES.TOKEN_REUSE_DETECTED,
          'Refresh token already consumed.',
          401,
        );
      }

      await this.sessionRepo.insertRotatedRefreshToken(conn, {
        sessionId: existing.session_id,
        userId: existing.user_id,
        familyId: existing.token_family_id,
        tokenHash: nextHash,
        expiresAt: absExp,
        newIdleExpiresAt,
      });
    });

    const { token: accessToken } = await signAccessToken(
      { userId: existing.user_id, sessionId: existing.session_id, tenantId: existing.active_tenant_id || null },
      this.config.tokens,
    );

    const remainingMs = Math.max(absExp.getTime() - now, 1000);
    return {
      accessToken,
      refreshToken: nextRawRefresh,
      refreshMaxAgeMs: remainingMs,
      sessionId: existing.session_id,
      userId: existing.user_id,
    };
  }
}
