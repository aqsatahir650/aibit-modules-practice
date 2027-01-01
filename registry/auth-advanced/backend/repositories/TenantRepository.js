import { generateUuid } from '../utils/crypto.js';

export class TenantRepository {
  constructor(pool, tablePrefix = '') {
    this.pool = pool;
    this.p = tablePrefix;
  }

  async createOrganization(conn, { slug, name, createdBy }) {
    const orgId = generateUuid();
    const memberId = generateUuid();
    const ownerRoleId = generateUuid();
    const memberRoleId = generateUuid();

    await conn.query(
      `INSERT INTO \`${this.p}organizations\` (id, slug, name, created_by) VALUES (?, ?, ?, ?)`,
      [orgId, slug, name, createdBy],
    );
    await conn.query(
      `INSERT INTO \`${this.p}organization_memberships\` (id, organization_id, user_id, status) VALUES (?, ?, ?, 'active')`,
      [memberId, orgId, createdBy],
    );
    await conn.query(
      `INSERT INTO \`${this.p}tenant_roles\` (id, organization_id, slug, name, permissions) VALUES (?, ?, 'owner', 'Owner', ?)`,
      [ownerRoleId, orgId, JSON.stringify(['tenant:manage', 'tenant:members:write', 'tenant:read'])],
    );
    await conn.query(
      `INSERT INTO \`${this.p}tenant_roles\` (id, organization_id, slug, name, permissions) VALUES (?, ?, 'member', 'Member', ?)`,
      [memberRoleId, orgId, JSON.stringify(['tenant:read'])],
    );
    await conn.query(
      `INSERT INTO \`${this.p}tenant_role_assignments\` (membership_id, tenant_role_id) VALUES (?, ?)`,
      [memberId, ownerRoleId],
    );

    return { orgId, slug, name };
  }

  async listUserTenants(userId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT o.id, o.slug, o.name, o.status, om.status AS membership_status, om.id AS membership_id
       FROM \`${this.p}organization_memberships\` om
       JOIN \`${this.p}organizations\` o ON o.id = om.organization_id
       WHERE om.user_id = ? AND om.status = 'active' AND o.status = 'active'
       ORDER BY o.name ASC`,
      [userId],
    );
    return rows;
  }

  async verifyMembership(userId, organizationId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT om.id AS membership_id, o.id AS organization_id, o.slug, o.name
       FROM \`${this.p}organization_memberships\` om
       JOIN \`${this.p}organizations\` o ON o.id = om.organization_id
       WHERE om.user_id = ? AND om.organization_id = ? AND om.status = 'active' AND o.status = 'active'
       LIMIT 1`,
      [userId, organizationId],
    );
    if (!rows[0]) return null;

    const [roleRows] = await conn.query(
      `SELECT tr.slug, tr.permissions
       FROM \`${this.p}tenant_role_assignments\` tra
       JOIN \`${this.p}tenant_roles\` tr ON tr.id = tra.tenant_role_id
       WHERE tra.membership_id = ?`,
      [rows[0].membership_id],
    );

    const permissions = new Set();
    for (const r of roleRows) {
      const list = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : (r.permissions || []);
      for (const p of list) permissions.add(p);
    }

    return {
      ...rows[0],
      roles: roleRows.map((r) => r.slug),
      permissions: Array.from(permissions),
    };
  }

  /**
   * Lists members of an organization with only non-sensitive user fields
   * (no password hashes, tokens, phone numbers, or verification secrets).
   */
  async listMembers(organizationId, conn = this.pool) {
    const [rows] = await conn.query(
      `SELECT om.id AS membership_id, om.user_id, om.status AS membership_status, om.joined_at,
              u.email, u.username, up.display_name
       FROM \`${this.p}organization_memberships\` om
       JOIN \`${this.p}users\` u ON u.id = om.user_id
       LEFT JOIN \`${this.p}user_profiles\` up ON up.user_id = u.id
       WHERE om.organization_id = ?
       ORDER BY om.joined_at ASC, om.id ASC`,
      [organizationId],
    );
    if (rows.length === 0) return [];

    const [roleRows] = await conn.query(
      `SELECT tra.membership_id, tr.slug
       FROM \`${this.p}tenant_role_assignments\` tra
       JOIN \`${this.p}tenant_roles\` tr ON tr.id = tra.tenant_role_id
       WHERE tr.organization_id = ?
       ORDER BY tr.slug ASC`,
      [organizationId],
    );
    const rolesByMembership = new Map();
    for (const r of roleRows) {
      if (!rolesByMembership.has(r.membership_id)) rolesByMembership.set(r.membership_id, []);
      rolesByMembership.get(r.membership_id).push(r.slug);
    }

    return rows.map((row) => ({
      membershipId: row.membership_id,
      userId: row.user_id,
      email: row.email ?? null,
      username: row.username ?? null,
      displayName: row.display_name ?? null,
      status: row.membership_status,
      joinedAt: row.joined_at ?? null,
      roles: rolesByMembership.get(row.membership_id) || [],
    }));
  }

  async addMember(conn, { organizationId, userId, roleSlug = 'member' }) {
    const membershipId = generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}organization_memberships\` (id, organization_id, user_id, status)
       VALUES (?, ?, ?, 'active')`,
      [membershipId, organizationId, userId],
    );
    const [roles] = await conn.query(
      `SELECT id FROM \`${this.p}tenant_roles\` WHERE organization_id = ? AND slug = ? LIMIT 1`,
      [organizationId, roleSlug],
    );
    if (roles[0]) {
      await conn.query(
        `INSERT IGNORE INTO \`${this.p}tenant_role_assignments\` (membership_id, tenant_role_id) VALUES (?, ?)`,
        [membershipId, roles[0].id],
      );
    }
    return membershipId;
  }
}
