import { generateUuid } from '../utils/crypto.js';

export class SessionRepository {
  constructor(pool, tablePrefix = '') {
    this.pool = pool;
    this.p = tablePrefix;
  }

  async createSessionAndToken(conn, {
    userId,
    rememberMe,
    deviceLabel,
    userAgentSummary,
    ipPrefix,
    activeTenantId = null,
    idleExpiresAt,
    absoluteExpiresAt,
    refreshTokenHash,
    refreshExpiresAt,
  }) {
    const sessionId = generateUuid();
    const familyId = generateUuid();
    const tokenId = generateUuid();

    await conn.query(
      `INSERT INTO \`${this.p}auth_sessions\` (
        id, user_id, token_family_id, remember_me, device_label,
        user_agent_summary, ip_prefix, active_tenant_id, idle_expires_at, absolute_expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sessionId,
        userId,
        familyId,
        rememberMe ? 1 : 0,
        deviceLabel || null,
        userAgentSummary || null,
        ipPrefix || null,
        activeTenantId,
        idleExpiresAt,
        absoluteExpiresAt,
      ],
    );

    await conn.query(
      `INSERT INTO \`${this.p}refresh_tokens\` (
        id, session_id, user_id, token_family_id, token_hash, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      [tokenId, sessionId, userId, familyId, refreshTokenHash, refreshExpiresAt],
    );

    return { sessionId, familyId, tokenId };
  }

  async findSessionById(sessionId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT * FROM \`${this.p}auth_sessions\` WHERE id = ? LIMIT 1`,
      [sessionId],
    );
    return rows[0] || null;
  }

  async findRefreshTokenByHash(tokenHash, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT rt.*, s.revoked_at AS session_revoked_at, s.idle_expires_at, s.absolute_expires_at, s.remember_me, s.active_tenant_id
       FROM \`${this.p}refresh_tokens\` rt
       JOIN \`${this.p}auth_sessions\` s ON s.id = rt.session_id
       WHERE rt.token_hash = ? LIMIT 1`,
      [tokenHash],
    );
    return rows[0] || null;
  }

  /**
   * Atomically marks a refresh token as used; returns true only for the single winning request.
   */
  async markRefreshTokenUsedAtomic(conn, tokenId, replacedByTokenId) {
    const [result] = await conn.query(
      `UPDATE \`${this.p}refresh_tokens\`
       SET used_at = UTC_TIMESTAMP(6), replaced_by_token_id = ?
       WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL`,
      [replacedByTokenId, tokenId],
    );
    return result.affectedRows === 1;
  }

  async insertRotatedRefreshToken(conn, { sessionId, userId, familyId, tokenHash, expiresAt, newIdleExpiresAt }) {
    const tokenId = generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}refresh_tokens\` (
        id, session_id, user_id, token_family_id, token_hash, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      [tokenId, sessionId, userId, familyId, tokenHash, expiresAt],
    );
    await conn.query(
      `UPDATE \`${this.p}auth_sessions\`
       SET last_active_at = UTC_TIMESTAMP(6), idle_expires_at = ?
       WHERE id = ?`,
      [newIdleExpiresAt, sessionId],
    );
    return tokenId;
  }

  async revokeTokenFamily(familyId, reason = 'token_reuse_detected', conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}refresh_tokens\` SET revoked_at = UTC_TIMESTAMP(6) WHERE token_family_id = ? AND revoked_at IS NULL`,
      [familyId],
    );
    await conn.query(
      `UPDATE \`${this.p}auth_sessions\` SET revoked_at = UTC_TIMESTAMP(6), revoked_reason = ? WHERE token_family_id = ? AND revoked_at IS NULL`,
      [reason, familyId],
    );
  }

  async revokeSession(sessionId, userId, reason = 'user_logout', conn = this.pool) {
    const [result] = await conn.query(
      `UPDATE \`${this.p}auth_sessions\`
       SET revoked_at = UTC_TIMESTAMP(6), revoked_reason = ?
       WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
      [reason, sessionId, userId],
    );
    await conn.query(
      `UPDATE \`${this.p}refresh_tokens\`
       SET revoked_at = UTC_TIMESTAMP(6)
       WHERE session_id = ? AND user_id = ? AND revoked_at IS NULL`,
      [sessionId, userId],
    );
    return result.affectedRows > 0;
  }

  async revokeAllUserSessions(userId, reason = 'logout_all', exceptSessionId = null, conn = this.pool) {
    if (exceptSessionId) {
      await conn.query(
        `UPDATE \`${this.p}auth_sessions\`
         SET revoked_at = UTC_TIMESTAMP(6), revoked_reason = ?
         WHERE user_id = ? AND id != ? AND revoked_at IS NULL`,
        [reason, userId, exceptSessionId],
      );
      await conn.query(
        `UPDATE \`${this.p}refresh_tokens\`
         SET revoked_at = UTC_TIMESTAMP(6)
         WHERE user_id = ? AND session_id != ? AND revoked_at IS NULL`,
        [userId, exceptSessionId],
      );
    } else {
      await conn.query(
        `UPDATE \`${this.p}auth_sessions\`
         SET revoked_at = UTC_TIMESTAMP(6), revoked_reason = ?
         WHERE user_id = ? AND revoked_at IS NULL`,
        [reason, userId],
      );
      await conn.query(
        `UPDATE \`${this.p}refresh_tokens\`
         SET revoked_at = UTC_TIMESTAMP(6)
         WHERE user_id = ? AND revoked_at IS NULL`,
        [userId],
      );
    }
  }

  async listActiveSessions(userId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT id, remember_me, device_label, user_agent_summary, ip_prefix, active_tenant_id,
              last_active_at, idle_expires_at, absolute_expires_at, created_at
       FROM \`${this.p}auth_sessions\`
       WHERE user_id = ? AND revoked_at IS NULL AND absolute_expires_at > UTC_TIMESTAMP(6)
       ORDER BY last_active_at DESC`,
      [userId],
    );
    return rows;
  }

  async updateActiveTenant(sessionId, userId, tenantId, conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}auth_sessions\` SET active_tenant_id = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
      [tenantId, sessionId, userId],
    );
  }
}
