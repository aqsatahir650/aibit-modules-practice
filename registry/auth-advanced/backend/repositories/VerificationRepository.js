import { generateUuid } from '../utils/crypto.js';

export class VerificationRepository {
  constructor(pool, tablePrefix = '') {
    this.pool = pool;
    this.p = tablePrefix;
  }

  async invalidateObsoleteChallenges(conn, { destinationHash, userId, purpose }) {
    if (userId) {
      await conn.query(
        `UPDATE \`${this.p}verification_challenges\`
         SET invalidated_at = UTC_TIMESTAMP(6)
         WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [userId, purpose],
      );
    } else {
      await conn.query(
        `UPDATE \`${this.p}verification_challenges\`
         SET invalidated_at = UTC_TIMESTAMP(6)
         WHERE destination_hash = ? AND purpose = ? AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [destinationHash, purpose],
      );
    }
  }

  async findLatestActiveChallenge({ destinationHash, purpose }, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT * FROM \`${this.p}verification_challenges\`
       WHERE destination_hash = ? AND purpose = ? AND consumed_at IS NULL AND invalidated_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [destinationHash, purpose],
    );
    return rows[0] || null;
  }

  async findById(id, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT * FROM \`${this.p}verification_challenges\` WHERE id = ? LIMIT 1`,
      [id],
    );
    return rows[0] || null;
  }

  async createChallenge(conn, data) {
    const id = data.id || generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}verification_challenges\` (
        id, user_id, channel, purpose, destination, destination_hash, secret_hmac,
        max_attempts, resend_available_at, expires_at, metadata, created_ip
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.userId || null,
        data.channel,
        data.purpose,
        data.destination,
        data.destinationHash,
        data.secretHmac,
        data.maxAttempts,
        data.resendAvailableAt,
        data.expiresAt,
        data.metadata ? JSON.stringify(data.metadata) : null,
        data.createdIp || null,
      ],
    );
    return id;
  }

  async incrementAttempts(challengeId, conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}verification_challenges\`
       SET attempts = attempts + 1
       WHERE id = ?`,
      [challengeId],
    );
  }

  async consumeChallengeAtomic(conn, challengeId) {
    const [result] = await conn.query(
      `UPDATE \`${this.p}verification_challenges\`
       SET consumed_at = UTC_TIMESTAMP(6)
       WHERE id = ? AND consumed_at IS NULL AND invalidated_at IS NULL AND expires_at > UTC_TIMESTAMP(6)`,
      [challengeId],
    );
    return result.affectedRows === 1;
  }

  async cleanupExpired(conn = this.pool) {
    const [result] = await conn.query(
      `DELETE FROM \`${this.p}verification_challenges\`
       WHERE expires_at < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 1 DAY)`,
    );
    return result.affectedRows;
  }

  // Password Reset Tokens
  async invalidateUserResetTokens(conn, userId) {
    await conn.query(
      `UPDATE \`${this.p}password_reset_tokens\`
       SET invalidated_at = UTC_TIMESTAMP(6)
       WHERE user_id = ? AND used_at IS NULL AND invalidated_at IS NULL`,
      [userId],
    );
  }

  async createPasswordResetToken(conn, { userId, challengeId, purpose = 'password_reset', tokenHash, expiresAt, requestedIp }) {
    const id = generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}password_reset_tokens\`
        (id, user_id, challenge_id, purpose, token_hash, expires_at, requested_ip)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, challengeId || null, purpose, tokenHash, expiresAt, requestedIp || null],
    );
    return id;
  }

  async findPasswordResetTokenByHash(tokenHash, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT * FROM \`${this.p}password_reset_tokens\`
       WHERE token_hash = ?
       LIMIT 1`,
      [tokenHash],
    );
    return rows[0] || null;
  }

  async consumePasswordResetTokenAtomic(conn, tokenHash) {
    const [rows] = await conn.query(
      `SELECT * FROM \`${this.p}password_reset_tokens\`
       WHERE token_hash = ? AND used_at IS NULL AND invalidated_at IS NULL AND expires_at > UTC_TIMESTAMP(6)
       LIMIT 1 FOR UPDATE`,
      [tokenHash],
    );
    const record = rows[0];
    if (!record) return null;

    const [res] = await conn.query(
      `UPDATE \`${this.p}password_reset_tokens\`
       SET used_at = UTC_TIMESTAMP(6)
       WHERE id = ? AND used_at IS NULL AND invalidated_at IS NULL`,
      [record.id],
    );
    return res.affectedRows === 1 ? record : null;
  }
}
