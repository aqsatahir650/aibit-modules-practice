import { tbl } from '../utils/tablePrefix.js';
import { parseJsonCol } from './mysqlClient.js';
import { evaluateStaffServiceEligibility, normalizeCategorySpecs, normalizeExclusions } from '../services/eligibilityService.js';

export function createStaffRepository({ prefix, query }) {
  const T_STAFF = tbl(prefix, 'staff_profiles');
  const T_SB = tbl(prefix, 'staff_branches');
  const T_SS = tbl(prefix, 'staff_services');
  const T_SHIFTS = tbl(prefix, 'staff_shifts');
  const T_BREAKS = tbl(prefix, 'staff_breaks');
  const T_TIMEOFF = tbl(prefix, 'staff_time_off');
  const T_CAT_SPEC = tbl(prefix, 'staff_category_specializations');
  const T_SVC_EXCL = tbl(prefix, 'staff_service_exclusions');
  const T_SERVICES = tbl(prefix, 'services');

  return {
    async listStaff(tenantId, { branchId = null, serviceId = null, serviceCategoryId = null, activeOnly = true, presetKey = null, customerVisibleOnly = false } = {}, conn = null) {
      const clauses = ['tenant_id = ?'];
      const params = [tenantId];
      if (activeOnly) clauses.push('is_active = 1');
      if (presetKey && presetKey !== 'all') {
        if (presetKey === 'multi-domain') {
          clauses.push(`(preset_key IS NULL OR preset_key = 'multi-domain')`);
        } else {
          clauses.push('preset_key = ?');
          params.push(presetKey);
        }
      }

      const staff = await query(`SELECT * FROM ${T_STAFF} WHERE ${clauses.join(' AND ')} ORDER BY id ASC`, params, conn);
      if (!staff.length) return [];

      const ids = staff.map((s) => s.id);
      const ph = ids.map(() => '?').join(',');
      const [branches, services, shifts, breaks, timeOff, catSpecs, svcExcls, targetSvcRows] = await Promise.all([
        query(`SELECT * FROM ${T_SB} WHERE staff_id IN (${ph})`, ids, conn),
        query(`SELECT * FROM ${T_SS} WHERE staff_id IN (${ph})`, ids, conn),
        query(`SELECT * FROM ${T_SHIFTS} WHERE staff_id IN (${ph}) ORDER BY day_of_week ASC, start_time ASC`, ids, conn),
        query(`SELECT * FROM ${T_BREAKS} WHERE staff_id IN (${ph})`, ids, conn),
        query(`SELECT * FROM ${T_TIMEOFF} WHERE staff_id IN (${ph}) AND status = 'approved'`, ids, conn),
        query(`SELECT * FROM ${T_CAT_SPEC} WHERE staff_id IN (${ph})`, ids, conn).catch(() => []),
        query(`SELECT * FROM ${T_SVC_EXCL} WHERE staff_id IN (${ph})`, ids, conn).catch(() => []),
        serviceId
          ? query(`SELECT id, category_id, status, created_at FROM ${T_SERVICES} WHERE id = ? LIMIT 1`, [Number(serviceId)], conn).catch(() => [])
          : Promise.resolve([]),
      ]);

      const targetService = serviceId
        ? targetSvcRows[0] || { id: Number(serviceId), category_id: serviceCategoryId, status: 'active' }
        : null;

      return staff
        .map((st) => {
          const sb = branches.filter((b) => b.staff_id === st.id);
          const ss = services.filter((s) => s.staff_id === st.id);
          const rawSpecs = catSpecs.filter((c) => c.staff_id === st.id);
          const rawExcls = svcExcls.filter((e) => e.staff_id === st.id);
          const normalizedSpecs = normalizeCategorySpecs(rawSpecs);
          const normalizedExcls = normalizeExclusions(rawExcls);
          return {
            ...st,
            customer_visible: st.customer_visible !== undefined ? Boolean(st.customer_visible) : true,
            experience_years: st.experience_years ?? null,
            skills_json: parseJsonCol(st.skills_json, []),
            branchIds: sb.map((b) => Number(b.branch_id)),
            services: ss,
            categorySpecializations: normalizedSpecs,
            exclusions: normalizedExcls,
            excludedServiceIds: normalizedExcls.map((e) => Number(e.service_id)),
            shifts: shifts.filter((sh) => sh.staff_id === st.id),
            breaks: breaks.filter((br) => br.staff_id === st.id),
            timeOff: timeOff.filter((to) => to.staff_id === st.id),
          };
        })
        .filter((st) => {
          if (customerVisibleOnly && st.customer_visible === false) return false;
          if (targetService) {
            return evaluateStaffServiceEligibility(st, targetService, { branchId }).eligible;
          }
          if (branchId != null) {
            if (!st.branchIds.length || !st.branchIds.includes(Number(branchId))) {
              return false;
            }
          }
          return true;
        });
    },

    async getStaffByExternalUser(tenantId, externalUserId, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_STAFF} WHERE tenant_id = ? AND external_user_id = ? LIMIT 1`,
        [tenantId, externalUserId],
        conn
      );
      if (!rows.length) return null;
      const all = await this.listStaff(tenantId, { activeOnly: false }, conn);
      return all.find((s) => s.id === rows[0].id) || null;
    },

    async saveStaff(tenantId, data, conn = null) {
      let staffId = data.id;
      const customerVisible = data.customer_visible !== undefined ? (data.customer_visible ? 1 : 0) : 1;
      const experienceYears =
        data.experience_years !== undefined && data.experience_years !== null && data.experience_years !== ''
          ? Math.max(0, Math.round(Number(data.experience_years)))
          : null;

      if (staffId) {
        const existingRows = await query(
          `SELECT * FROM ${T_STAFF} WHERE id = ? AND tenant_id = ? LIMIT 1`,
          [Number(staffId), tenantId],
          conn
        );
        if (!existingRows.length) {
          const err = new Error(`Professional #${staffId} not found.`);
          err.statusCode = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }
        const prev = existingRows[0];
        staffId = Number(staffId);
        await query(
          `UPDATE ${T_STAFF}
           SET preset_key = ?, external_user_id = ?, display_name = ?, title = ?, email = ?, phone = ?,
               avatar_url = ?, bio = ?, skills_json = ?, max_daily_appointments = ?, is_active = ?,
               customer_visible = ?, experience_years = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            data.preset_key !== undefined ? data.preset_key : prev.preset_key,
            data.external_user_id !== undefined ? data.external_user_id : prev.external_user_id,
            data.display_name !== undefined ? data.display_name : prev.display_name,
            data.title !== undefined ? data.title : prev.title,
            data.email !== undefined ? data.email : prev.email,
            data.phone !== undefined ? data.phone : prev.phone,
            data.avatar_url !== undefined ? data.avatar_url : prev.avatar_url,
            data.bio !== undefined ? data.bio : prev.bio,
            data.skills_json !== undefined ? JSON.stringify(data.skills_json || []) : prev.skills_json,
            data.max_daily_appointments !== undefined ? data.max_daily_appointments : prev.max_daily_appointments,
            data.is_active !== undefined ? (data.is_active !== false ? 1 : 0) : prev.is_active,
            data.customer_visible !== undefined ? customerVisible : prev.customer_visible,
            data.experience_years !== undefined ? experienceYears : prev.experience_years,
            staffId,
            tenantId,
          ],
          conn
        );
      } else {
        const res = await query(
          `INSERT INTO ${T_STAFF}
           (tenant_id, preset_key, external_user_id, display_name, title, email, phone, avatar_url, bio, skills_json, max_daily_appointments, is_active, customer_visible, experience_years)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tenantId,
            data.preset_key ?? null,
            data.external_user_id ?? null,
            data.display_name,
            data.title ?? null,
            data.email ?? null,
            data.phone ?? null,
            data.avatar_url ?? null,
            data.bio ?? null,
            JSON.stringify(data.skills_json || []),
            data.max_daily_appointments ?? null,
            data.is_active !== false ? 1 : 0,
            customerVisible,
            experienceYears,
          ],
          conn
        );
        staffId = res.insertId;
      }

      if (Array.isArray(data.branchIds)) {
        await query(`DELETE FROM ${T_SB} WHERE staff_id = ?`, [staffId], conn);
        const uniqueBranches = [...new Set(data.branchIds.map(Number).filter((n) => Number.isFinite(n) && n > 0))];
        for (let i = 0; i < uniqueBranches.length; i += 1) {
          await query(
            `INSERT INTO ${T_SB} (staff_id, branch_id, is_primary) VALUES (?, ?, ?)`,
            [staffId, uniqueBranches[i], i === 0 ? 1 : 0],
            conn
          );
        }
      }

      if (Array.isArray(data.services)) {
        await query(`DELETE FROM ${T_SS} WHERE staff_id = ?`, [staffId], conn);
        for (const s of data.services) {
          const svcId = Number(s.service_id ?? s);
          if (!svcId) continue;
          await query(
            `INSERT INTO ${T_SS} (staff_id, service_id, custom_price_minor, custom_duration_minutes) VALUES (?, ?, ?, ?)`,
            [staffId, svcId, s.custom_price_minor ?? null, s.custom_duration_minutes ?? null],
            conn
          );
        }
      }

      if (Array.isArray(data.shifts)) {
        await query(`DELETE FROM ${T_SHIFTS} WHERE staff_id = ?`, [staffId], conn);
        for (const sh of data.shifts) {
          if (!sh.branch_id || !sh.start_time || !sh.end_time) continue;
          await query(
            `INSERT INTO ${T_SHIFTS} (staff_id, branch_id, day_of_week, start_time, end_time, is_overnight, effective_from, effective_to)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              staffId,
              Number(sh.branch_id),
              Number(sh.day_of_week),
              sh.start_time,
              sh.end_time,
              sh.is_overnight ? 1 : 0,
              sh.effective_from ?? null,
              sh.effective_to ?? null,
            ],
            conn
          );
        }
      }

      if (Array.isArray(data.breaks)) {
        await query(`DELETE FROM ${T_BREAKS} WHERE staff_id = ?`, [staffId], conn);
        for (const br of data.breaks) {
          if (!br.start_time || !br.end_time) continue;
          await query(
            `INSERT INTO ${T_BREAKS} (staff_id, day_of_week, specific_date, start_time, end_time, label)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [staffId, br.day_of_week ?? null, br.specific_date ?? null, br.start_time, br.end_time, br.label ?? null],
            conn
          );
        }
      }

      if (Array.isArray(data.categorySpecializations)) {
        await query(`DELETE FROM ${T_CAT_SPEC} WHERE staff_id = ?`, [staffId], conn);
        const specs = normalizeCategorySpecs(data.categorySpecializations);
        for (const sp of specs) {
          if (!sp.category_id) continue;
          await query(
            `INSERT INTO ${T_CAT_SPEC} (staff_id, category_id, branch_id, auto_inherit_new_services, assigned_at)
             VALUES (?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
            [
              staffId,
              sp.category_id,
              sp.branch_id ?? null,
              sp.auto_inherit_new_services ? 1 : 0,
              sp.assigned_at ? String(sp.assigned_at).slice(0, 19).replace('T', ' ') : null,
            ],
            conn
          );
        }
      }

      if (Array.isArray(data.exclusions) || Array.isArray(data.excludedServiceIds)) {
        await query(`DELETE FROM ${T_SVC_EXCL} WHERE staff_id = ?`, [staffId], conn);
        const excls = normalizeExclusions(data.exclusions ?? data.excludedServiceIds);
        for (const ex of excls) {
          if (!ex.service_id) continue;
          await query(
            `INSERT INTO ${T_SVC_EXCL} (staff_id, service_id, branch_id, reason)
             VALUES (?, ?, ?, ?)`,
            [staffId, ex.service_id, ex.branch_id ?? null, ex.reason ? String(ex.reason).slice(0, 240) : null],
            conn
          );
        }
      }

      return staffId;
    },

    async addTimeOff(staffId, data, conn = null) {
      const res = await query(
        `INSERT INTO ${T_TIMEOFF} (staff_id, branch_id, start_date, end_date, start_time, end_time, reason, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          staffId,
          data.branch_id ?? null,
          data.start_date,
          data.end_date,
          data.start_time ?? null,
          data.end_time ?? null,
          data.reason ?? null,
          data.status || 'approved',
        ],
        conn
      );
      return res.insertId;
    },
  };
}

