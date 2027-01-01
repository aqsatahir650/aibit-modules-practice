import { tbl } from '../utils/tablePrefix.js';
import { parseJsonCol } from './mysqlClient.js';
import { toMysqlDatetime } from '../utils/timezone.js';

export function createResourceRepository({ prefix, query }) {
  const T_RES = tbl(prefix, 'resources');
  const T_SR = tbl(prefix, 'service_resources');
  const T_BLOCKS = tbl(prefix, 'availability_blocks');

  return {
    async listResources(tenantId, { branchId = null, serviceId = null, activeOnly = true, presetKey = null } = {}, conn = null) {
      const clauses = ['tenant_id = ?'];
      const params = [tenantId];
      if (branchId) {
        clauses.push('branch_id = ?');
        params.push(branchId);
      }
      if (activeOnly) {
        clauses.push(`status = 'active'`);
      }
      if (presetKey && presetKey !== 'all') {
        if (presetKey === 'multi-domain') {
          clauses.push(`(preset_key IS NULL OR preset_key = 'multi-domain')`);
        } else {
          clauses.push('preset_key = ?');
          params.push(presetKey);
        }
      }
      const resources = await query(`SELECT * FROM ${T_RES} WHERE ${clauses.join(' AND ')} ORDER BY id ASC`, params, conn);
      if (!resources.length) return [];

      const srRows = await query(`SELECT * FROM ${T_SR}`, [], conn);
      const mapped = resources.map((r) => ({
        ...r,
        operating_hours_json: parseJsonCol(r.operating_hours_json, null),
        serviceLinks: srRows.filter((sr) => sr.resource_id === r.id),
      }));

      if (serviceId) {
        const requiredLinks = srRows.filter((sr) => Number(sr.service_id) === Number(serviceId));
        if (requiredLinks.length > 0) {
          const allowedIds = new Set(requiredLinks.map((l) => Number(l.resource_id)));
          return mapped.filter((r) => allowedIds.has(Number(r.id)));
        }
      }
      return mapped;
    },

    async saveResource(tenantId, data, conn = null) {
      if (data.id) {
        await query(
          `UPDATE ${T_RES}
           SET preset_key = ?, branch_id = ?, category = ?, code = ?, name = ?, description = ?, sharing_mode = ?,
               capacity = ?, operating_hours_json = ?, status = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            data.preset_key ?? null,
            data.branch_id,
            data.category || 'room',
            data.code,
            data.name,
            data.description ?? null,
            data.sharing_mode || 'exclusive',
            Number(data.capacity || 1),
            data.operating_hours_json ? JSON.stringify(data.operating_hours_json) : null,
            data.status || 'active',
            data.id,
            tenantId,
          ],
          conn
        );
        return data.id;
      }
      const res = await query(
        `INSERT INTO ${T_RES} (tenant_id, preset_key, branch_id, category, code, name, description, sharing_mode, capacity, operating_hours_json, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          data.preset_key ?? null,
          data.branch_id,
          data.category || 'room',
          data.code,
          data.name,
          data.description ?? null,
          data.sharing_mode || 'exclusive',
          Number(data.capacity || 1),
          data.operating_hours_json ? JSON.stringify(data.operating_hours_json) : null,
          data.status || 'active',
        ],
        conn
      );
      return res.insertId;
    },

    async linkServiceResources(serviceId, resourceLinks = [], conn = null) {
      await query(`DELETE FROM ${T_SR} WHERE service_id = ?`, [serviceId], conn);
      for (const link of resourceLinks) {
        await query(
          `INSERT INTO ${T_SR} (service_id, resource_id, is_required, quantity_required) VALUES (?, ?, ?, ?)`,
          [serviceId, link.resource_id, link.is_required !== false ? 1 : 0, Number(link.quantity_required || 1)],
          conn
        );
      }
    },

    async listBlocks(tenantId, { branchId = null, branchIds = null, startAt = null, endAt = null } = {}, conn = null) {
      if (Array.isArray(branchIds) && branchIds.length === 0) return [];
      const clauses = ['tenant_id = ?'];
      const params = [tenantId];
      if (branchId) {
        clauses.push('branch_id = ?');
        params.push(Number(branchId));
      } else if (Array.isArray(branchIds) && branchIds.length > 0) {
        const cleanIds = branchIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
        if (cleanIds.length === 0) return [];
        clauses.push(`branch_id IN (${cleanIds.map(() => '?').join(', ')})`);
        params.push(...cleanIds);
      }
      if (startAt && endAt) {
        clauses.push('start_at < ? AND end_at > ?');
        params.push(toMysqlDatetime(endAt), toMysqlDatetime(startAt));
      }
      return query(`SELECT * FROM ${T_BLOCKS} WHERE ${clauses.join(' AND ')} ORDER BY start_at ASC`, params, conn);
    },

    async createBlock(tenantId, data, conn = null) {
      const res = await query(
        `INSERT INTO ${T_BLOCKS} (tenant_id, branch_id, target_type, target_id, start_at, end_at, reason, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          data.branch_id,
          data.target_type,
          data.target_id,
          toMysqlDatetime(data.start_at),
          toMysqlDatetime(data.end_at),
          data.reason ?? null,
          data.created_by ?? null,
        ],
        conn
      );
      return res.insertId;
    },

    async updateBlock(tenantId, blockId, data, conn = null) {
      await query(
        `UPDATE ${T_BLOCKS}
         SET branch_id = ?, target_type = ?, target_id = ?, start_at = ?, end_at = ?, reason = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          data.branch_id,
          data.target_type,
          data.target_id,
          toMysqlDatetime(data.start_at),
          toMysqlDatetime(data.end_at),
          data.reason ?? null,
          blockId,
          tenantId,
        ],
        conn
      );
    },

    async deleteBlock(tenantId, blockId, conn = null) {
      await query(`DELETE FROM ${T_BLOCKS} WHERE id = ? AND tenant_id = ?`, [blockId, tenantId], conn);
    },
  };
}
