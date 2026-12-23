import { generateUuid } from '../utils/crypto.js';

export class SettingsRepository {
  constructor(pool, tablePrefix = '') {
    this.pool = pool;
    this.p = tablePrefix;
  }

  async getSetting(key, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT setting_key, setting_value, updated_by, updated_at
       FROM \`${this.p}auth_settings\`
       WHERE setting_key = ? LIMIT 1`,
      [key],
    );
    if (!rows[0]) return null;
    const raw = rows[0].setting_value;
    return {
      key: rows[0].setting_key,
      value: typeof raw === 'string' ? JSON.parse(raw) : raw,
      updatedBy: rows[0].updated_by,
      updatedAt: rows[0].updated_at,
    };
  }

  async upsertSetting(key, value, actorId = null, conn = this.pool) {
    const id = generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}auth_settings\` (id, setting_key, setting_value, updated_by)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by), updated_at = UTC_TIMESTAMP(6)`,
      [id, key, JSON.stringify(value), actorId],
    );
  }
}
