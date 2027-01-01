import { generateUuid } from '../utils/crypto.js';

export class PasskeyRepository {
  constructor(pool, tablePrefix = '') {
    this.pool = pool;
    this.p = tablePrefix;
  }

  async listByUser(userId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT id, credential_id, device_type, backed_up, transports, friendly_name, last_used_at, created_at
       FROM \`${this.p}passkey_credentials\`
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [userId],
    );
    return rows;
  }

  async findByCredentialIdHash(credentialIdHash, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT * FROM \`${this.p}passkey_credentials\` WHERE credential_id_hash = ? LIMIT 1`,
      [credentialIdHash],
    );
    return rows[0] || null;
  }

  async createPasskey(conn, data) {
    const id = generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}passkey_credentials\` (
        id, user_id, credential_id, credential_id_hash, public_key, counter,
        device_type, backed_up, transports, friendly_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.userId,
        data.credentialId,
        data.credentialIdHash,
        data.publicKey,
        data.counter || 0,
        data.deviceType || null,
        data.backedUp ? 1 : 0,
        data.transports ? JSON.stringify(data.transports) : null,
        data.friendlyName || 'Passkey',
      ],
    );
    return id;
  }

  async updateCounter(id, newCounter, conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}passkey_credentials\`
       SET counter = ?, last_used_at = UTC_TIMESTAMP(6)
       WHERE id = ?`,
      [newCounter, id],
    );
  }

  async deletePasskey(id, userId, conn = this.pool) {
    const [result] = await conn.query(
      `DELETE FROM \`${this.p}passkey_credentials\` WHERE id = ? AND user_id = ?`,
      [id, userId],
    );
    return result.affectedRows > 0;
  }
}
