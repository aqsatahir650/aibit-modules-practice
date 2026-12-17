import { generateUuid } from '../utils/crypto.js';

export class MfaRepository {
  constructor(pool, tablePrefix = '') {
    this.pool = pool;
    this.p = tablePrefix;
  }

  async getTotpMethod(userId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT * FROM \`${this.p}mfa_methods\` WHERE user_id = ? AND type = 'totp' LIMIT 1`,
      [userId],
    );
    return rows[0] || null;
  }

  async upsertTotpEnrollment(conn, { userId, secretEncrypted, label = 'Authenticator App' }) {
    const existing = await this.getTotpMethod(userId, conn);
    if (existing) {
      await conn.query(
        `UPDATE \`${this.p}mfa_methods\`
         SET secret_encrypted = ?, label = ?, is_verified = 0
         WHERE id = ?`,
        [secretEncrypted, label, existing.id],
      );
      return existing.id;
    }
    const id = generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}mfa_methods\` (id, user_id, type, label, secret_encrypted, is_verified, is_primary)
       VALUES (?, ?, 'totp', ?, ?, 0, 1)`,
      [id, userId, label, secretEncrypted],
    );
    return id;
  }

  async activateTotp(conn, userId) {
    await conn.query(
      `UPDATE \`${this.p}mfa_methods\` SET is_verified = 1, last_used_at = UTC_TIMESTAMP(6) WHERE user_id = ? AND type = 'totp'`,
      [userId],
    );
    await conn.query(
      `UPDATE \`${this.p}users\` SET mfa_enabled = 1 WHERE id = ?`,
      [userId],
    );
  }

  async disableMfa(conn, userId) {
    await conn.query(`DELETE FROM \`${this.p}mfa_methods\` WHERE user_id = ?`, [userId]);
    await conn.query(`DELETE FROM \`${this.p}recovery_codes\` WHERE user_id = ?`, [userId]);
    await conn.query(`UPDATE \`${this.p}users\` SET mfa_enabled = 0 WHERE id = ?`, [userId]);
  }

  async replaceRecoveryCodes(conn, userId, codeHashes) {
    await conn.query(`DELETE FROM \`${this.p}recovery_codes\` WHERE user_id = ?`, [userId]);
    for (const codeHash of codeHashes) {
      await conn.query(
        `INSERT INTO \`${this.p}recovery_codes\` (id, user_id, code_hash) VALUES (?, ?, ?)`,
        [generateUuid(), userId, codeHash],
      );
    }
  }

  async consumeRecoveryCodeAtomic(conn, userId, codeHash) {
    const [result] = await conn.query(
      `UPDATE \`${this.p}recovery_codes\`
       SET used_at = UTC_TIMESTAMP(6)
       WHERE user_id = ? AND code_hash = ? AND used_at IS NULL
       LIMIT 1`,
      [userId, codeHash],
    );
    return result.affectedRows === 1;
  }

  async countRemainingRecoveryCodes(userId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT COUNT(*) AS remaining FROM \`${this.p}recovery_codes\` WHERE user_id = ? AND used_at IS NULL`,
      [userId],
    );
    return Number(rows[0]?.remaining || 0);
  }
}
