import { generateUuid } from '../utils/crypto.js';

export class RbacRepository {
  constructor(pool, tablePrefix = '') {
    this.pool = pool;
    this.p = tablePrefix;
  }

  async getUserRolesAndPermissions(userId, conn = this.pool) {
    const [roleRows] = await conn.query(
      `SELECT r.id, r.slug, r.name, r.is_admin
       FROM \`${this.p}user_roles\` ur
       JOIN \`${this.p}roles\` r ON r.id = ur.role_id
       WHERE ur.user_id = ?`,
      [userId],
    );

    const [rolePermRows] = await conn.query(
      `SELECT DISTINCT p.key_name
       FROM \`${this.p}user_roles\` ur
       JOIN \`${this.p}role_permissions\` rp ON rp.role_id = ur.role_id
       JOIN \`${this.p}permissions\` p ON p.id = rp.permission_id
       WHERE ur.user_id = ?`,
      [userId],
    );

    const [directPermRows] = await conn.query(
      `SELECT p.key_name, up.effect
       FROM \`${this.p}user_permissions\` up
       JOIN \`${this.p}permissions\` p ON p.id = up.permission_id
       WHERE up.user_id = ?`,
      [userId],
    );

    const permSet = new Set(rolePermRows.map((r) => r.key_name));
    for (const dp of directPermRows) {
      if (dp.effect === 'allow') permSet.add(dp.key_name);
      if (dp.effect === 'deny') permSet.delete(dp.key_name);
    }

    return {
      roles: roleRows.map((r) => r.slug),
      roleDetails: roleRows,
      permissions: Array.from(permSet),
    };
  }

  async assignRoleBySlug(conn, userId, slug, assignedBy = null) {
    const [roles] = await conn.query(
      `SELECT id FROM \`${this.p}roles\` WHERE slug = ? LIMIT 1`,
      [slug],
    );
    if (roles.length === 0) return false;
    await conn.query(
      `INSERT IGNORE INTO \`${this.p}user_roles\` (user_id, role_id, assigned_by) VALUES (?, ?, ?)`,
      [userId, roles[0].id, assignedBy],
    );
    return true;
  }

  async setUserRoles(conn, userId, roleSlugs, assignedBy = null) {
    await conn.query(`DELETE FROM \`${this.p}user_roles\` WHERE user_id = ?`, [userId]);
    for (const slug of roleSlugs) {
      await this.assignRoleBySlug(conn, userId, slug, assignedBy);
    }
  }

  async listRoles(conn = this.pool) {
    const [roles] = await conn.query(`SELECT * FROM \`${this.p}roles\` ORDER BY is_system DESC, name ASC`);
    const [rpRows] = await conn.query(
      `SELECT rp.role_id, p.id, p.key_name, p.name
       FROM \`${this.p}role_permissions\` rp
       JOIN \`${this.p}permissions\` p ON p.id = rp.permission_id`,
    );
    const byRole = new Map();
    for (const row of rpRows) {
      if (!byRole.has(row.role_id)) byRole.set(row.role_id, []);
      byRole.get(row.role_id).push({ id: row.id, keyName: row.key_name, name: row.name });
    }
    return roles.map((r) => ({ ...r, permissions: byRole.get(r.id) || [] }));
  }

  async createRole({ slug, name, description, isAdmin = false, permissionKeys = [] }, conn = this.pool) {
    const id = generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}roles\` (id, slug, name, description, is_admin) VALUES (?, ?, ?, ?, ?)`,
      [id, slug, name, description || null, isAdmin ? 1 : 0],
    );
    if (permissionKeys.length > 0) {
      await this.setRolePermissions(id, permissionKeys, conn);
    }
    return id;
  }

  async updateRole(roleId, { name, description, isAdmin, permissionKeys }, conn = this.pool) {
    const sets = [];
    const params = [];
    if (name !== undefined) {
      sets.push('name = ?');
      params.push(String(name).trim());
    }
    if (description !== undefined) {
      sets.push('description = ?');
      params.push(description ? String(description).trim() : null);
    }
    if (typeof isAdmin === 'boolean') {
      sets.push('is_admin = ?');
      params.push(isAdmin ? 1 : 0);
    }
    if (sets.length > 0) {
      params.push(roleId);
      await conn.query(
        `UPDATE \`${this.p}roles\` SET ${sets.join(', ')} WHERE id = ?`,
        params,
      );
    }
    if (Array.isArray(permissionKeys)) {
      await this.setRolePermissions(roleId, permissionKeys, conn);
    }
  }

  async setRolePermissions(roleId, permissionKeys, conn = this.pool) {
    await conn.query(`DELETE FROM \`${this.p}role_permissions\` WHERE role_id = ?`, [roleId]);
    if (!permissionKeys.length) return;
    const [perms] = await conn.query(
      `SELECT id FROM \`${this.p}permissions\` WHERE key_name IN (${permissionKeys.map(() => '?').join(',')})`,
      permissionKeys,
    );
    for (const p of perms) {
      await conn.query(
        `INSERT IGNORE INTO \`${this.p}role_permissions\` (role_id, permission_id) VALUES (?, ?)`,
        [roleId, p.id],
      );
    }
  }

  async listPermissions(conn = this.pool) {
    const [rows] = await conn.query(`SELECT * FROM \`${this.p}permissions\` ORDER BY category ASC, key_name ASC`);
    return rows;
  }

  async createPermission({ keyName, name, description, category = 'custom' }, conn = this.pool) {
    const id = generateUuid();
    await conn.query(
      `INSERT INTO \`${this.p}permissions\` (id, key_name, name, description, category, is_system) VALUES (?, ?, ?, ?, ?, 0)`,
      [id, keyName, name, description || null, category],
    );
    return id;
  }
}
