import { redactSensitiveData } from '../utils/audit.js';
import { generateUuid } from '../utils/crypto.js';

export class AuditRepository {
  constructor(pool, tablePrefix = '') {
    this.pool = pool;
    this.p = tablePrefix;
  }

  async logEvent({ userId = null, actorId = null, tenantId = null, eventType, severity = 'info', ipAddress = null, userAgent = null, metadata = null }, conn = this.pool) {
    if (!conn) return;
    const safeMeta = metadata ? JSON.stringify(redactSensitiveData(metadata)) : null;
    try {
      await conn.query(
        `INSERT INTO \`${this.p}security_audit_logs\` (user_id, actor_id, tenant_id, event_type, severity, ip_address, user_agent, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, actorId, tenantId, eventType, severity, ipAddress, userAgent ? String(userAgent).slice(0, 250) : null, safeMeta],
      );
    } catch (error) {
      // Migration 007 (audit table) is owned by security-audit-logs / consent /
      // invitation features. Core auth flows still call logEvent; never fail
      // login/register when that optional table is not installed.
      if (error?.code === 'ER_NO_SUCH_TABLE') {
        return;
      }
      throw error;
    }
  }

  async listLogs({ userId = null, tenantId = null, eventType = null, severity = null, search = null, sortDir = 'desc', page = 1, pageSize = 25 }) {
    const where = [];
    const params = [];
    if (tenantId) {
      where.push('tenant_id = ?');
      params.push(tenantId);
    }
    if (userId) {
      where.push('user_id = ?');
      params.push(userId);
    }
    if (eventType) {
      where.push('event_type = ?');
      params.push(eventType);
    }
    if (severity) {
      where.push('severity = ?');
      params.push(severity);
    }
    if (search) {
      where.push('(event_type LIKE ? OR ip_address LIKE ? OR user_id LIKE ?)');
      const like = `%${String(search).trim()}%`;
      params.push(like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const dir = String(sortDir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const limit = Math.min(Math.max(Number(pageSize) || 25, 1), 100);
    const currentPage = Math.max(Number(page) || 1, 1);
    const offset = (currentPage - 1) * limit;

    const [countRows] = await this.pool.query(
      `SELECT COUNT(*) AS total FROM \`${this.p}security_audit_logs\` ${whereSql}`,
      params,
    );
    const [rows] = await this.pool.query(
      `SELECT id, user_id, actor_id, tenant_id, event_type, severity, ip_address, user_agent, metadata, created_at
       FROM \`${this.p}security_audit_logs\`
       ${whereSql}
       ORDER BY id ${dir}
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    return {
      items: rows,
      total: Number(countRows[0]?.total || 0),
      page: currentPage,
      pageSize: limit,
    };
  }

  async recordConsent(conn, { userId, consentType, version, granted, ipAddress, userAgent }) {
    await conn.query(
      `INSERT INTO \`${this.p}user_consents\` (id, user_id, consent_type, version, granted, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [generateUuid(), userId, consentType, version, granted ? 1 : 0, ipAddress || null, userAgent ? String(userAgent).slice(0, 250) : null],
    );
  }

  async createInvitation(conn, { email, emailNormalized, tokenHash, roleSlugs, tenantId, invitedBy, expiresAt }) {
    const id = generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}invitations\` (id, email, email_normalized, token_hash, role_slugs, tenant_id, invited_by, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, email || null, emailNormalized || null, tokenHash, JSON.stringify(roleSlugs || ['user']), tenantId || null, invitedBy || null, expiresAt],
    );
    return id;
  }

  async findValidInvitation(tokenHash, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT * FROM \`${this.p}invitations\`
       WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(6)
       LIMIT 1`,
      [tokenHash],
    );
    return rows[0] || null;
  }

  async markInvitationAcceptedAtomic(conn, invitationId, acceptedBy) {
    const [res] = await conn.query(
      `UPDATE \`${this.p}invitations\`
       SET accepted_at = UTC_TIMESTAMP(6), accepted_by = ?
       WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(6)`,
      [acceptedBy, invitationId],
    );
    return res.affectedRows === 1;
  }

  async listInvitations({ tenantId = null, status = null, search = null } = {}, conn = this.pool) {
    const where = [];
    const params = [];
    if (tenantId) {
      where.push('tenant_id = ?');
      params.push(tenantId);
    }
    if (search) {
      where.push('email_normalized LIKE ?');
      params.push(`%${String(search).toLowerCase().trim()}%`);
    }
    if (status === 'pending') {
      where.push('accepted_at IS NULL AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(6)');
    } else if (status === 'accepted') {
      where.push('accepted_at IS NOT NULL');
    } else if (status === 'revoked') {
      where.push('revoked_at IS NOT NULL');
    } else if (status === 'expired') {
      where.push('accepted_at IS NULL AND revoked_at IS NULL AND expires_at <= UTC_TIMESTAMP(6)');
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [rows] = await conn.query(
      `SELECT id, email, role_slugs, tenant_id, invited_by, expires_at, accepted_at, revoked_at, created_at
       FROM \`${this.p}invitations\`
       ${whereSql}
       ORDER BY created_at DESC LIMIT 100`,
      params,
    );
    return rows;
  }

  async revokeInvitation(invitationId, tenantId = null, conn = this.pool) {
    const where = ['id = ?', 'accepted_at IS NULL'];
    const params = [invitationId];
    if (tenantId) {
      where.push('tenant_id = ?');
      params.push(tenantId);
    }
    const [res] = await conn.query(
      `UPDATE \`${this.p}invitations\` SET revoked_at = UTC_TIMESTAMP(6) WHERE ${where.join(' AND ')}`,
      params,
    );
    return res.affectedRows > 0;
  }
}
