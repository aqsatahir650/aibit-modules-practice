import { generateUuid } from '../utils/crypto.js';

export class SocialAccountRepository {
  constructor(pool, tablePrefix = '') {
    this.pool = pool;
    this.p = tablePrefix;
  }

  async findByProviderUser(provider, providerUserId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT * FROM \`${this.p}social_accounts\`
       WHERE provider = ? AND provider_user_id = ? LIMIT 1`,
      [provider, providerUserId],
    );
    return rows[0] || null;
  }

  async listByUser(userId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT id, provider, provider_user_id, provider_email, provider_email_verified, linked_at, last_used_at
       FROM \`${this.p}social_accounts\`
       WHERE user_id = ?
       ORDER BY linked_at ASC`,
      [userId],
    );
    return rows;
  }

  async linkAccount(conn, { userId, provider, providerUserId, providerEmail, providerEmailVerified, profileData }) {
    const id = generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}social_accounts\`
       (id, user_id, provider, provider_user_id, provider_email, provider_email_verified, profile_data)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        provider,
        providerUserId,
        providerEmail || null,
        providerEmailVerified ? 1 : 0,
        profileData ? JSON.stringify(profileData) : null,
      ],
    );
    return id;
  }

  async touchLastUsed(id, conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}social_accounts\` SET last_used_at = UTC_TIMESTAMP(6) WHERE id = ?`,
      [id],
    );
  }

  async unlinkProvider(userId, provider, conn = this.pool) {
    const [res] = await conn.query(
      `DELETE FROM \`${this.p}social_accounts\` WHERE user_id = ? AND provider = ?`,
      [userId, provider],
    );
    return res.affectedRows > 0;
  }
}
