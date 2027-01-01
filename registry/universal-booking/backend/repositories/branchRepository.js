import { tbl } from '../utils/tablePrefix.js';

export function createBranchRepository({ prefix, query }) {
  const T_BRANCHES = tbl(prefix, 'branches');
  const T_HOURS = tbl(prefix, 'branch_operating_hours');
  const T_HOLIDAYS = tbl(prefix, 'holidays');

  return {
    async listBranches(tenantId, { activeOnly = false } = {}, conn = null) {
      const where = activeOnly ? 'WHERE tenant_id = ? AND is_active = 1' : 'WHERE tenant_id = ?';
      const branches = await query(
        `SELECT * FROM ${T_BRANCHES} ${where} ORDER BY is_default DESC, id ASC`,
        [tenantId],
        conn
      );
      if (!branches.length) return [];
      const ids = branches.map((b) => b.id);
      const hours = await query(
        `SELECT * FROM ${T_HOURS} WHERE branch_id IN (${ids.map(() => '?').join(',')}) ORDER BY day_of_week ASC, open_time ASC`,
        ids,
        conn
      );
      return branches.map((b) => ({
        ...b,
        operatingHours: hours.filter((h) => h.branch_id === b.id),
      }));
    },

    async getBranchById(tenantId, branchId, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_BRANCHES} WHERE tenant_id = ? AND id = ? LIMIT 1`,
        [tenantId, branchId],
        conn
      );
      if (!rows.length) return null;
      const hours = await query(
        `SELECT * FROM ${T_HOURS} WHERE branch_id = ? ORDER BY day_of_week ASC, open_time ASC`,
        [branchId],
        conn
      );
      return { ...rows[0], operatingHours: hours };
    },

    async saveBranch(tenantId, data, conn = null) {
      let branchId = data.id;
      if (branchId) {
        await query(
          `UPDATE ${T_BRANCHES}
           SET code = ?, name = ?, timezone = ?, currency = ?, address_line1 = ?, city = ?,
               state = ?, postal_code = ?, country = ?, phone = ?, email = ?, capacity_limit = ?,
               is_default = ?, is_active = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            data.code,
            data.name,
            data.timezone || 'UTC',
            data.currency || 'USD',
            data.address_line1 ?? null,
            data.city ?? null,
            data.state ?? null,
            data.postal_code ?? null,
            data.country ?? null,
            data.phone ?? null,
            data.email ?? null,
            data.capacity_limit ?? null,
            data.is_default ? 1 : 0,
            data.is_active !== false ? 1 : 0,
            branchId,
            tenantId,
          ],
          conn
        );
      } else {
        const res = await query(
          `INSERT INTO ${T_BRANCHES}
           (tenant_id, code, name, timezone, currency, address_line1, city, state, postal_code, country, phone, email, capacity_limit, is_default, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tenantId,
            data.code,
            data.name,
            data.timezone || 'UTC',
            data.currency || 'USD',
            data.address_line1 ?? null,
            data.city ?? null,
            data.state ?? null,
            data.postal_code ?? null,
            data.country ?? null,
            data.phone ?? null,
            data.email ?? null,
            data.capacity_limit ?? null,
            data.is_default ? 1 : 0,
            data.is_active !== false ? 1 : 0,
          ],
          conn
        );
        branchId = res.insertId;
      }

      if (Array.isArray(data.operatingHours)) {
        await query(`DELETE FROM ${T_HOURS} WHERE branch_id = ?`, [branchId], conn);
        for (const h of data.operatingHours) {
          await query(
            `INSERT INTO ${T_HOURS} (branch_id, day_of_week, open_time, close_time, is_overnight, is_closed)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              branchId,
              h.day_of_week,
              h.open_time || '09:00:00',
              h.close_time || '18:00:00',
              h.is_overnight ? 1 : 0,
              h.is_closed ? 1 : 0,
            ],
            conn
          );
        }
      }
      return branchId;
    },

    async listHolidays(tenantId, { branchId = null, fromDate = null, toDate = null } = {}, conn = null) {
      const clauses = ['tenant_id = ?'];
      const params = [tenantId];
      if (branchId) {
        clauses.push('(branch_id IS NULL OR branch_id = ?)');
        params.push(branchId);
      }
      if (fromDate) {
        clauses.push('holiday_date >= ?');
        params.push(fromDate);
      }
      if (toDate) {
        clauses.push('holiday_date <= ?');
        params.push(toDate);
      }
      return query(
        `SELECT * FROM ${T_HOLIDAYS} WHERE ${clauses.join(' AND ')} ORDER BY holiday_date ASC`,
        params,
        conn
      );
    },

    async saveHoliday(tenantId, data, conn = null) {
      const res = await query(
        `INSERT INTO ${T_HOLIDAYS} (tenant_id, branch_id, holiday_date, name, is_closed, custom_open_time, custom_close_time)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          data.branch_id ?? null,
          data.holiday_date,
          data.name,
          data.is_closed !== false ? 1 : 0,
          data.custom_open_time ?? null,
          data.custom_close_time ?? null,
        ],
        conn
      );
      return res.insertId;
    },

    async deleteHoliday(tenantId, holidayId, conn = null) {
      await query(`DELETE FROM ${T_HOLIDAYS} WHERE id = ? AND tenant_id = ?`, [holidayId, tenantId], conn);
    },
  };
}
