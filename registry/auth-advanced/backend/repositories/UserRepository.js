import { generateUuid } from '../utils/crypto.js';

export class UserRepository {
  constructor(pool, tablePrefix = '') {
    this.pool = pool;
    this.p = tablePrefix;
  }

  async findById(userId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT u.*, p.first_name, p.middle_name, p.last_name, p.full_name, p.display_name,
              p.country_dialing_code, p.alternative_phone_e164, p.date_of_birth, p.gender,
              p.avatar_url, p.avatar_storage_key, p.country, p.state_province, p.city,
              p.postal_code, p.address_line_1, p.address_line_2, p.company_name,
              p.organization_name, p.job_title, p.department, p.custom_attributes
       FROM \`${this.p}users\` u
       LEFT JOIN \`${this.p}user_profiles\` p ON p.user_id = u.id
       WHERE u.id = ? LIMIT 1`,
      [userId],
    );
    return rows[0] || null;
  }

  async findByIdentifier(type, normalizedValue, conn = this.pool) {
    const colMap = {
      email: 'email_normalized',
      username: 'username_normalized',
      phone: 'phone_e164',
    };
    const column = colMap[type];
    if (!column) return null;

    const [rows] = await conn.query(
      `SELECT u.*, p.first_name, p.last_name, p.full_name, p.display_name, p.avatar_url
       FROM \`${this.p}users\` u
       LEFT JOIN \`${this.p}user_profiles\` p ON p.user_id = u.id
       WHERE u.\`${column}\` = ? LIMIT 1`,
      [normalizedValue],
    );
    return rows[0] || null;
  }

  async existsConflict({ emailNormalized, usernameNormalized, phoneE164 }, conn = this.pool) {
    const clauses = [];
    const params = [];
    if (emailNormalized) {
      clauses.push('email_normalized = ?');
      params.push(emailNormalized);
    }
    if (usernameNormalized) {
      clauses.push('username_normalized = ?');
      params.push(usernameNormalized);
    }
    if (phoneE164) {
      clauses.push('phone_e164 = ?');
      params.push(phoneE164);
    }
    if (clauses.length === 0) return false;
    const [rows] = await conn.query(
      `SELECT id FROM \`${this.p}users\` WHERE ${clauses.join(' OR ')} LIMIT 1`,
      params,
    );
    return rows.length > 0;
  }

  async createUser(conn, userData) {
    const id = userData.id || generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}users\` (
        id, email, email_normalized, email_verified_at,
        username, username_normalized, phone_e164, phone_verified_at,
        password_hash, password_algo, password_updated_at, account_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userData.email || null,
        userData.emailNormalized || null,
        userData.emailVerifiedAt || null,
        userData.username || null,
        userData.usernameNormalized || null,
        userData.phoneE164 || null,
        userData.phoneVerifiedAt || null,
        userData.passwordHash || null,
        userData.passwordHash ? 'argon2id' : null,
        userData.passwordHash ? new Date() : null,
        userData.accountStatus || 'active',
      ],
    );
    return id;
  }

  async createProfile(conn, userId, profileData = {}) {
    await conn.query(
      `INSERT INTO \`${this.p}user_profiles\` (
        user_id, first_name, middle_name, last_name, full_name, display_name,
        country_dialing_code, alternative_phone_e164, date_of_birth, gender,
        country, state_province, city, postal_code, address_line_1, address_line_2,
        company_name, organization_name, job_title, department, custom_attributes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        profileData.first_name || null,
        profileData.middle_name || null,
        profileData.last_name || null,
        profileData.full_name || null,
        profileData.display_name || null,
        profileData.country_dialing_code || null,
        profileData.alternative_phone_e164 || null,
        profileData.date_of_birth || null,
        profileData.gender || null,
        profileData.country || null,
        profileData.state_province || null,
        profileData.city || null,
        profileData.postal_code || null,
        profileData.address_line_1 || null,
        profileData.address_line_2 || null,
        profileData.company_name || null,
        profileData.organization_name || null,
        profileData.job_title || null,
        profileData.department || null,
        profileData.custom_attributes ? JSON.stringify(profileData.custom_attributes) : null,
      ],
    );
  }

  async updateProfile(userId, allowlistedColumns, customAttributesPatch, conn = this.pool) {
    const ALLOWED_COLUMNS = new Set([
      'first_name', 'middle_name', 'last_name', 'full_name', 'display_name',
      'country_dialing_code', 'alternative_phone_e164', 'date_of_birth', 'gender',
      'country', 'state_province', 'city', 'postal_code', 'address_line_1',
      'address_line_2', 'company_name', 'organization_name', 'job_title', 'department',
    ]);

    const sets = [];
    const params = [];
    for (const [col, val] of Object.entries(allowlistedColumns || {})) {
      if (ALLOWED_COLUMNS.has(col)) {
        sets.push(`\`${col}\` = ?`);
        params.push(val === '' ? null : val);
      }
    }

    if (customAttributesPatch && Object.keys(customAttributesPatch).length > 0) {
      const [rows] = await conn.query(
        `SELECT custom_attributes FROM \`${this.p}user_profiles\` WHERE user_id = ? LIMIT 1`,
        [userId],
      );
      const current = rows[0]?.custom_attributes
        ? (typeof rows[0].custom_attributes === 'string' ? JSON.parse(rows[0].custom_attributes) : rows[0].custom_attributes)
        : {};
      const merged = { ...current, ...customAttributesPatch };
      sets.push('custom_attributes = ?');
      params.push(JSON.stringify(merged));
    }

    if (sets.length === 0) return;
    params.push(userId);
    await conn.query(
      `UPDATE \`${this.p}user_profiles\` SET ${sets.join(', ')} WHERE user_id = ?`,
      params,
    );
  }

  async updateAvatar(userId, { avatarUrl, avatarStorageKey }, conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}user_profiles\` SET avatar_url = ?, avatar_storage_key = ? WHERE user_id = ?`,
      [avatarUrl, avatarStorageKey, userId],
    );
  }

  async recordLoginAttempt({ identifierHash, userId, ipAddress, method, success, failureReason }, conn = this.pool) {
    await conn.query(
      `INSERT INTO \`${this.p}login_attempts\` (identifier_hash, user_id, ip_address, method, success, failure_reason)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [identifierHash, userId || null, ipAddress, method, success ? 1 : 0, failureReason || null],
    );
  }

  async incrementFailedAttempts(userId, maxAttempts, lockoutSeconds, conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}users\`
       SET failed_login_attempts = failed_login_attempts + 1,
           locked_until = CASE
             WHEN failed_login_attempts + 1 >= ? THEN DATE_ADD(UTC_TIMESTAMP(6), INTERVAL ? SECOND)
             ELSE locked_until
           END,
           account_status = CASE
             WHEN failed_login_attempts + 1 >= ? AND account_status = 'active' THEN 'locked'
             ELSE account_status
           END
       WHERE id = ?`,
      [maxAttempts, lockoutSeconds, maxAttempts, userId],
    );
  }

  async resetLoginFailuresAndTouch(userId, ipPrefix, conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}users\`
       SET failed_login_attempts = 0,
           locked_until = NULL,
           account_status = CASE WHEN account_status = 'locked' THEN 'active' ELSE account_status END,
           last_login_at = UTC_TIMESTAMP(6),
           last_login_ip = ?
       WHERE id = ?`,
      [ipPrefix, userId],
    );
  }

  async updatePassword(conn, userId, passwordHash) {
    await conn.query(
      `UPDATE \`${this.p}users\`
       SET password_hash = ?, password_algo = 'argon2id', password_updated_at = UTC_TIMESTAMP(6)
       WHERE id = ?`,
      [passwordHash, userId],
    );
  }

  async markEmailVerified(userId, conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}users\`
       SET email_verified_at = UTC_TIMESTAMP(6),
           account_status = CASE WHEN account_status = 'pending_verification' THEN 'active' ELSE account_status END
       WHERE id = ?`,
      [userId],
    );
  }

  async markPhoneVerified(userId, conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}users\`
       SET phone_verified_at = UTC_TIMESTAMP(6),
           account_status = CASE WHEN account_status = 'pending_verification' THEN 'active' ELSE account_status END
       WHERE id = ?`,
      [userId],
    );
  }

  async updateEmail(conn, userId, email, emailNormalized) {
    await conn.query(
      `UPDATE \`${this.p}users\`
       SET email = ?, email_normalized = ?, email_verified_at = UTC_TIMESTAMP(6)
       WHERE id = ?`,
      [email, emailNormalized, userId],
    );
  }

  async updatePhone(conn, userId, phoneE164) {
    await conn.query(
      `UPDATE \`${this.p}users\`
       SET phone_e164 = ?, phone_verified_at = UTC_TIMESTAMP(6)
       WHERE id = ?`,
      [phoneE164, userId],
    );
  }

  async updateAccountStatus(userId, status, extras = {}, conn = this.pool) {
    await conn.query(
      `UPDATE \`${this.p}users\`
       SET account_status = ?,
           suspended_at = ?,
           suspended_reason = ?,
           approved_at = ?,
           approved_by = ?,
           deactivated_at = ?,
           deleted_at = ?
       WHERE id = ?`,
      [
        status,
        status === 'suspended' ? new Date() : null,
        extras.suspendedReason || null,
        extras.approvedAt || null,
        extras.approvedBy || null,
        status === 'deactivated' ? new Date() : null,
        status === 'deleted' ? new Date() : null,
        userId,
      ],
    );
  }

  async isMemberOfTenant(userId, tenantId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT 1 FROM \`${this.p}organization_memberships\`
       WHERE user_id = ? AND organization_id = ? AND status = 'active' LIMIT 1`,
      [userId, tenantId],
    );
    return rows.length > 0;
  }

  async updateVerificationFlags(conn, userId, { emailVerified, phoneVerified }) {
    const sets = [];
    if (typeof emailVerified === 'boolean') {
      sets.push(emailVerified ? 'email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP(6))' : 'email_verified_at = NULL');
    }
    if (typeof phoneVerified === 'boolean') {
      sets.push(phoneVerified ? 'phone_verified_at = COALESCE(phone_verified_at, UTC_TIMESTAMP(6))' : 'phone_verified_at = NULL');
    }
    if (emailVerified === true || phoneVerified === true) {
      sets.push("account_status = CASE WHEN account_status = 'pending_verification' THEN 'active' ELSE account_status END");
    }
    if (sets.length === 0) return;
    await conn.query(
      `UPDATE \`${this.p}users\` SET ${sets.join(', ')} WHERE id = ?`,
      [userId],
    );
  }

  async listUsers({ search, roleSlug, status, verified, tenantId = null, sortBy = 'created_at', sortDir = 'desc', page = 1, pageSize = 20 }) {
    const where = ['u.account_status != \'deleted\''];
    const params = [];

    if (tenantId) {
      where.push(`EXISTS (SELECT 1 FROM \`${this.p}organization_memberships\` om WHERE om.user_id = u.id AND om.organization_id = ? AND om.status = 'active')`);
      params.push(tenantId);
    }
    if (search) {
      where.push('(u.email_normalized LIKE ? OR u.username_normalized LIKE ? OR p.full_name LIKE ?)');
      const like = `%${search.toLowerCase()}%`;
      params.push(like, like, like);
    }
    if (status) {
      where.push('u.account_status = ?');
      params.push(status);
    }
    if (verified === 'true') {
      where.push('u.email_verified_at IS NOT NULL');
    } else if (verified === 'false') {
      where.push('u.email_verified_at IS NULL');
    }
    if (roleSlug) {
      where.push(`EXISTS (SELECT 1 FROM \`${this.p}user_roles\` ur JOIN \`${this.p}roles\` r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.slug = ?)`);
      params.push(roleSlug);
    }

    const ALLOWED_SORT = {
      created_at: 'u.created_at',
      email: 'u.email_normalized',
      username: 'u.username_normalized',
      status: 'u.account_status',
      last_login: 'u.last_login_at',
    };
    const orderCol = ALLOWED_SORT[sortBy] || 'u.created_at';
    const dir = String(sortDir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const limit = Math.min(Math.max(Number(pageSize) || 20, 1), 100);
    const offset = (Math.max(Number(page) || 1, 1) - 1) * limit;

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [countRows] = await this.pool.query(
      `SELECT COUNT(*) AS total FROM \`${this.p}users\` u LEFT JOIN \`${this.p}user_profiles\` p ON p.user_id = u.id ${whereSql}`,
      params,
    );
    const [rows] = await this.pool.query(
      `SELECT u.id, u.email, u.username, u.phone_e164, u.email_verified_at, u.phone_verified_at,
              u.account_status, u.mfa_enabled, u.last_login_at, u.created_at,
              p.first_name, p.last_name, p.full_name, p.display_name, p.avatar_url
       FROM \`${this.p}users\` u
       LEFT JOIN \`${this.p}user_profiles\` p ON p.user_id = u.id
       ${whereSql}
       ORDER BY ${orderCol} ${dir}
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );

    return {
      items: rows,
      total: Number(countRows[0]?.total || 0),
      page: Math.max(Number(page) || 1, 1),
      pageSize: limit,
    };
  }
}
