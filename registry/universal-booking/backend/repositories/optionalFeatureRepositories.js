import { tbl } from '../utils/tablePrefix.js';
import { parseJsonCol } from './mysqlClient.js';
import { toMysqlDatetime } from '../utils/timezone.js';

export function createOptionalFeatureRepositories({ prefix, query }) {
  const T_REC_RULES = tbl(prefix, 'recurrence_rules');
  const T_REC_OCC = tbl(prefix, 'recurrence_occurrences');
  const T_PKGS = tbl(prefix, 'packages');
  const T_PKG_SVC = tbl(prefix, 'package_services');
  const T_CUST_PKGS = tbl(prefix, 'customer_packages');
  const T_PKG_LEDGER = tbl(prefix, 'package_credit_ledger');
  const T_GRP_SESS = tbl(prefix, 'group_sessions');
  const T_GRP_PART = tbl(prefix, 'group_participants');
  const T_WAITLIST = tbl(prefix, 'waitlist_entries');
  const T_COUPONS = tbl(prefix, 'coupons');
  const T_PRICING = tbl(prefix, 'pricing_rules');
  const T_PAY = tbl(prefix, 'payment_transactions');
  const T_TPL = tbl(prefix, 'notification_templates');
  const T_OUTBOX = tbl(prefix, 'notification_outbox');
  const T_CAL_CONN = tbl(prefix, 'calendar_connections');
  const T_CAL_MAP = tbl(prefix, 'calendar_event_mappings');
  const T_BOOKINGS = tbl(prefix, 'bookings');
  const T_ITEMS = tbl(prefix, 'booking_items');

  return {
    recurring: {
      async createRule(data, conn) {
        const res = await query(
          `INSERT INTO ${T_REC_RULES} (tenant_id, branch_id, external_customer_id, frequency, interval_value, weekdays_json, start_date, end_date, max_occurrences, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
          [
            data.tenant_id,
            data.branch_id,
            data.external_customer_id ?? null,
            data.frequency,
            data.interval_value || 1,
            JSON.stringify(data.weekdays_json || []),
            data.start_date,
            data.end_date ?? null,
            data.max_occurrences || 12,
          ],
          conn
        );
        return res.insertId;
      },
      async addOccurrence(data, conn) {
        await query(
          `INSERT INTO ${T_REC_OCC} (recurrence_rule_id, occurrence_index, booking_id, scheduled_start_at, scheduled_end_at, status, conflict_reason)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            data.recurrence_rule_id,
            data.occurrence_index,
            data.booking_id ?? null,
            toMysqlDatetime(data.scheduled_start_at),
            toMysqlDatetime(data.scheduled_end_at),
            data.status || 'scheduled',
            data.conflict_reason ?? null,
          ],
          conn
        );
      },
      async listByCustomer(tenantId, customerId, conn = null) {
        const rules = await query(
          `SELECT * FROM ${T_REC_RULES} WHERE tenant_id = ? AND external_customer_id = ? ORDER BY created_at DESC`,
          [tenantId, customerId],
          conn
        );
        if (!rules.length) return [];
        const ids = rules.map((r) => r.id);
        const occs = await query(
          `SELECT * FROM ${T_REC_OCC} WHERE recurrence_rule_id IN (${ids.map(() => '?').join(',')}) ORDER BY occurrence_index ASC`,
          ids,
          conn
        );
        return rules.map((r) => ({
          ...r,
          weekdays_json: parseJsonCol(r.weekdays_json, []),
          occurrences: occs.filter((o) => o.recurrence_rule_id === r.id),
        }));
      },
      async getRuleWithOccurrences(tenantId, ruleId, conn = null) {
        const rows = await query(`SELECT * FROM ${T_REC_RULES} WHERE tenant_id = ? AND id = ? LIMIT 1`, [tenantId, ruleId], conn);
        if (!rows.length) return null;
        const occs = await query(
          `SELECT * FROM ${T_REC_OCC} WHERE recurrence_rule_id = ? ORDER BY occurrence_index ASC`,
          [ruleId],
          conn
        );
        return { ...rows[0], weekdays_json: parseJsonCol(rows[0].weekdays_json, []), occurrences: occs };
      },
      async updateOccurrenceStatus(occurrenceId, status, conn = null) {
        await query(`UPDATE ${T_REC_OCC} SET status = ? WHERE id = ?`, [status, occurrenceId], conn);
      },
      async updateRuleStatus(ruleId, status, conn = null) {
        await query(`UPDATE ${T_REC_RULES} SET status = ? WHERE id = ?`, [status, ruleId], conn);
      },
    },

    packages: {
      async listPackages(tenantId, { activeOnly = true, includeArchived = false } = {}, conn = null) {
        const T_PKG_ITEMS = tbl(prefix, 'package_items');
        const clauses = ['tenant_id = ?'];
        if (activeOnly) {
          clauses.push('is_active = 1');
        } else if (!includeArchived) {
          clauses.push(`COALESCE(status, 'active') != 'archived'`);
        }
        const pkgs = await query(`SELECT * FROM ${T_PKGS} WHERE ${clauses.join(' AND ')} ORDER BY id ASC`, [tenantId], conn);
        if (!pkgs.length) return [];
        const ids = pkgs.map((p) => p.id);
        const ph = ids.map(() => '?').join(',');
        const [ps, items] = await Promise.all([
          query(`SELECT * FROM ${T_PKG_SVC} WHERE package_id IN (${ph})`, ids, conn),
          query(`SELECT * FROM ${T_PKG_ITEMS} WHERE package_id IN (${ph}) ORDER BY day_number ASC, sort_order ASC, id ASC`, ids, conn).catch(() => []),
        ]);
        return pkgs.map((p) => ({
          ...p,
          status: p.status || (p.is_active ? 'active' : 'inactive'),
          package_type: p.package_type || 'credit_bundle',
          eligible_branches_json: parseJsonCol(p.eligible_branches_json, null),
          eligible_staff_json: parseJsonCol(p.eligible_staff_json, null),
          policy_overrides_json: parseJsonCol(p.policy_overrides_json, null),
          payment_methods_json: parseJsonCol(p.payment_methods_json, null),
          services: ps.filter((s) => s.package_id === p.id),
          items: items.filter((it) => it.package_id === p.id),
        }));
      },
      async getPackageById(tenantId, packageId, conn = null) {
        const all = await this.listPackages(tenantId, { activeOnly: false, includeArchived: true }, conn);
        return all.find((p) => Number(p.id) === Number(packageId)) || null;
      },
      async getPackageImpact(tenantId, packageId, conn = null) {
        const rows = await query(
          `SELECT COUNT(*) AS total_purchases,
                  SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_entitlements,
                  COALESCE(SUM(GREATEST(0, total_credits - used_credits - reserved_credits)), 0) AS remaining_credits,
                  COALESCE(SUM(used_credits), 0) AS redeemed_credits
           FROM ${T_CUST_PKGS}
           WHERE tenant_id = ? AND package_id = ?`,
          [tenantId, Number(packageId)],
          conn
        ).catch(() => [{}]);
        const r = rows[0] || {};
        const totalPurchases = Number(r.total_purchases || 0);
        const activeEntitlements = Number(r.active_entitlements || 0);
        const redeemedCredits = Number(r.redeemed_credits || 0);
        return {
          packageId: Number(packageId),
          totalPurchases,
          activeEntitlements,
          remainingCredits: Number(r.remaining_credits || 0),
          redeemedCredits,
          canHardDelete: totalPurchases === 0,
        };
      },
      async setPackageStatus(tenantId, packageId, { is_active, status } = {}, conn = null) {
        const resolvedStatus = status || (is_active ? 'active' : 'inactive');
        const resolvedActive = resolvedStatus === 'active' ? 1 : 0;
        const res = await query(
          `UPDATE ${T_PKGS} SET is_active = ? WHERE id = ? AND tenant_id = ?`,
          [resolvedActive, Number(packageId), tenantId],
          conn
        );
        if (!Number(res.affectedRows || 0)) return false;
        return { id: Number(packageId), is_active: Boolean(resolvedActive), status: resolvedStatus };
      },
      async deletePackage(tenantId, packageId, conn = null) {
        const impact = await this.getPackageImpact(tenantId, packageId, conn);
        if (!impact.canHardDelete) {
          return { deleted: false, archived: false, blocked: true, impact };
        }
        const T_PKG_ITEMS = tbl(prefix, 'package_items');
        await query(`DELETE FROM ${T_PKG_ITEMS} WHERE package_id = ?`, [Number(packageId)], conn).catch(() => {});
        await query(`DELETE FROM ${T_PKG_SVC} WHERE package_id = ?`, [Number(packageId)], conn).catch(() => {});
        const res = await query(`DELETE FROM ${T_PKGS} WHERE id = ? AND tenant_id = ?`, [Number(packageId), tenantId], conn);
        return { deleted: Number(res.affectedRows || 0) > 0, blocked: false, impact };
      },
      async savePackage(tenantId, data, conn = null) {
        const T_PKG_ITEMS = tbl(prefix, 'package_items');
        let pkgId = data.id;
        const pkgType = ['single_offer', 'multi_bundle', 'single_day', 'multi_day', 'credit_bundle'].includes(data.package_type)
          ? data.package_type
          : 'credit_bundle';
        const totalCredits = Number(data.total_credits ?? (Array.isArray(data.items) ? data.items.reduce((acc, i) => acc + Number(i.quantity || 1), 0) : 1)) || 1;
        if (pkgId) {
          const existingRows = await query(
            `SELECT * FROM ${T_PKGS} WHERE id = ? AND tenant_id = ? LIMIT 1`,
            [Number(pkgId), tenantId],
            conn
          );
          if (!existingRows.length) {
            const err = new Error(`Package #${pkgId} not found.`);
            err.statusCode = 404;
            err.code = 'NOT_FOUND';
            throw err;
          }
          pkgId = Number(pkgId);
          const prev = existingRows[0];
          await query(
            `UPDATE ${T_PKGS} SET code = ?, name = ?, description = ?, package_type = ?, total_credits = ?, price_minor = ?, currency = ?, validity_days = ?, redemption_limit_per_visit = ?, eligible_branches_json = ?, policy_overrides_json = ?, payment_methods_json = ?, is_active = ? WHERE id = ? AND tenant_id = ?`,
            [
              data.code !== undefined ? data.code : prev.code,
              data.name !== undefined ? data.name : prev.name,
              data.description !== undefined ? data.description : prev.description,
              data.package_type !== undefined ? pkgType : (prev.package_type || 'credit_bundle'),
              totalCredits,
              data.price_minor !== undefined ? Number(data.price_minor || 0) : Number(prev.price_minor || 0),
              data.currency || prev.currency || 'USD',
              data.validity_days !== undefined ? data.validity_days : prev.validity_days,
              data.redemption_limit_per_visit !== undefined ? data.redemption_limit_per_visit : prev.redemption_limit_per_visit,
              data.eligible_branches_json !== undefined ? (data.eligible_branches_json ? JSON.stringify(data.eligible_branches_json) : null) : prev.eligible_branches_json,
              data.policy_overrides_json !== undefined ? (data.policy_overrides_json ? JSON.stringify(data.policy_overrides_json) : null) : prev.policy_overrides_json,
              data.payment_methods_json !== undefined ? (data.payment_methods_json ? JSON.stringify(data.payment_methods_json) : null) : prev.payment_methods_json,
              data.is_active !== undefined ? (data.is_active !== false ? 1 : 0) : prev.is_active,
              pkgId,
              tenantId,
            ],
            conn
          );
        } else {
          const res = await query(
            `INSERT INTO ${T_PKGS} (tenant_id, code, name, description, package_type, total_credits, price_minor, currency, validity_days, redemption_limit_per_visit, eligible_branches_json, policy_overrides_json, payment_methods_json, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              tenantId,
              data.code,
              data.name,
              data.description ?? null,
              pkgType,
              totalCredits,
              Number(data.price_minor || 0),
              data.currency || 'USD',
              data.validity_days ?? null,
              data.redemption_limit_per_visit ?? null,
              data.eligible_branches_json ? JSON.stringify(data.eligible_branches_json) : null,
              data.policy_overrides_json ? JSON.stringify(data.policy_overrides_json) : null,
              data.payment_methods_json ? JSON.stringify(data.payment_methods_json) : null,
              data.is_active !== false ? 1 : 0,
            ],
            conn
          );
          pkgId = res.insertId;
        }
        if (Array.isArray(data.serviceIds)) {
          await query(`DELETE FROM ${T_PKG_SVC} WHERE package_id = ?`, [pkgId], conn);
          for (const sid of data.serviceIds) {
            await query(`INSERT INTO ${T_PKG_SVC} (package_id, service_id, credits_per_booking) VALUES (?, ?, 1)`, [pkgId, Number(sid)], conn);
          }
        }
        if (Array.isArray(data.items)) {
          await query(`DELETE FROM ${T_PKG_ITEMS} WHERE package_id = ?`, [pkgId], conn).catch(() => {});
          for (let idx = 0; idx < data.items.length; idx += 1) {
            const it = data.items[idx];
            if (!it.service_id) continue;
            await query(
              `INSERT INTO ${T_PKG_ITEMS} (package_id, service_id, variant_key, day_number, visit_label, quantity, allocation_bps, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                pkgId,
                Number(it.service_id),
                it.variant_key ?? null,
                Math.max(1, Math.round(Number(it.day_number || 1))),
                it.visit_label ? String(it.visit_label).slice(0, 120) : null,
                Math.max(1, Math.round(Number(it.quantity || 1))),
                Math.max(0, Math.min(10000, Math.round(Number(it.allocation_bps || 0)))),
                Number(it.sort_order ?? idx),
              ],
              conn
            ).catch(() => {});
          }
        }
        return pkgId;
      },
      async purchaseCustomerPackage(tenantId, { packageId, externalCustomerId, totalCredits, expiresAt }, conn) {
        const res = await query(
          `INSERT INTO ${T_CUST_PKGS} (tenant_id, package_id, external_customer_id, total_credits, used_credits, reserved_credits, expires_at, status)
           VALUES (?, ?, ?, ?, 0, 0, ?, 'active')`,
          [tenantId, packageId, externalCustomerId, totalCredits, expiresAt ? toMysqlDatetime(expiresAt) : null],
          conn
        );
        const cpId = res.insertId;
        await query(
          `INSERT INTO ${T_PKG_LEDGER} (customer_package_id, delta_credits, action, note) VALUES (?, ?, 'purchase', 'Package purchased')`,
          [cpId, totalCredits],
          conn
        );
        return cpId;
      },
      async listCustomerPackages(tenantId, externalCustomerId, conn = null) {
        const rows = await query(
          `SELECT cp.*, p.name AS package_name, p.code AS package_code
           FROM ${T_CUST_PKGS} cp
           INNER JOIN ${T_PKGS} p ON p.id = cp.package_id
           WHERE cp.tenant_id = ? AND cp.external_customer_id = ?
           ORDER BY cp.purchased_at DESC`,
          [tenantId, externalCustomerId],
          conn
        );
        if (!rows.length) return [];
        const pkgIds = [...new Set(rows.map((r) => r.package_id))];
        const ps = await query(
          `SELECT * FROM ${T_PKG_SVC} WHERE package_id IN (${pkgIds.map(() => '?').join(',')})`,
          pkgIds,
          conn
        );
        return rows.map((r) => ({
          ...r,
          remaining_credits: Math.max(0, Number(r.total_credits) - Number(r.used_credits) - Number(r.reserved_credits)),
          services: ps.filter((s) => s.package_id === r.package_id),
        }));
      },
      async lockCustomerPackageForUpdate(tenantId, customerPackageId, conn) {
        const rows = await query(
          `SELECT * FROM ${T_CUST_PKGS} WHERE tenant_id = ? AND id = ? FOR UPDATE`,
          [tenantId, customerPackageId],
          conn
        );
        return rows[0] || null;
      },
      async consumeCredits(customerPackageId, bookingId, credits, conn) {
        await query(
          `UPDATE ${T_CUST_PKGS}
           SET used_credits = used_credits + ?,
               status = IF(used_credits + reserved_credits >= total_credits, 'exhausted', 'active')
           WHERE id = ?`,
          [credits, customerPackageId],
          conn
        );
        await query(
          `INSERT INTO ${T_PKG_LEDGER} (customer_package_id, booking_id, delta_credits, action, note)
           VALUES (?, ?, ?, 'redeem', 'Credits redeemed for booking')`,
          [customerPackageId, bookingId, -Math.abs(credits)],
          conn
        );
      },
      async restoreCredits(customerPackageId, bookingId, credits, conn) {
        await query(
          `UPDATE ${T_CUST_PKGS}
           SET used_credits = GREATEST(0, used_credits - ?),
               status = 'active'
           WHERE id = ?`,
          [credits, customerPackageId],
          conn
        );
        await query(
          `INSERT INTO ${T_PKG_LEDGER} (customer_package_id, booking_id, delta_credits, action, note)
           VALUES (?, ?, ?, 'restore', 'Credits restored upon cancellation')`,
          [customerPackageId, bookingId, Math.abs(credits)],
          conn
        );
      },
    },

    groups: {
      async listSessions(tenantId, { branchId = null, serviceId = null, fromDate = null, toDate = null } = {}, conn = null) {
        const clauses = ['gs.tenant_id = ?'];
        const params = [tenantId];
        if (branchId) {
          clauses.push('gs.branch_id = ?');
          params.push(branchId);
        }
        if (serviceId) {
          clauses.push('gs.service_id = ?');
          params.push(serviceId);
        }
        if (fromDate) {
          clauses.push('gs.start_at >= ?');
          params.push(toMysqlDatetime(fromDate));
        }
        if (toDate) {
          clauses.push('gs.start_at <= ?');
          params.push(toMysqlDatetime(toDate));
        }
        const rows = await query(
          `SELECT gs.*, GREATEST(0, gs.max_capacity - gs.booked_seats) AS remaining_seats
           FROM ${T_GRP_SESS} gs
           WHERE ${clauses.join(' AND ')}
           ORDER BY gs.start_at ASC`,
          params,
          conn
        );
        return rows;
      },
      async lockSessionForUpdate(tenantId, sessionId, conn) {
        const rows = await query(
          `SELECT * FROM ${T_GRP_SESS} WHERE tenant_id = ? AND id = ? FOR UPDATE`,
          [tenantId, sessionId],
          conn
        );
        return rows[0] || null;
      },
      async saveSession(tenantId, data, conn = null) {
        if (data.id) {
          await query(
            `UPDATE ${T_GRP_SESS} SET branch_id = ?, service_id = ?, staff_id = ?, resource_id = ?, title = ?, start_at = ?, end_at = ?, max_capacity = ?, min_attendance = ?, price_minor = ?, status = ? WHERE id = ? AND tenant_id = ?`,
            [
              data.branch_id,
              data.service_id,
              data.staff_id ?? null,
              data.resource_id ?? null,
              data.title,
              toMysqlDatetime(data.start_at),
              toMysqlDatetime(data.end_at),
              Number(data.max_capacity),
              Number(data.min_attendance || 1),
              data.price_minor ?? null,
              data.status || 'scheduled',
              data.id,
              tenantId,
            ],
            conn
          );
          return data.id;
        }
        const res = await query(
          `INSERT INTO ${T_GRP_SESS} (tenant_id, branch_id, service_id, staff_id, resource_id, title, start_at, end_at, max_capacity, min_attendance, booked_seats, price_minor, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'scheduled')`,
          [
            tenantId,
            data.branch_id,
            data.service_id,
            data.staff_id ?? null,
            data.resource_id ?? null,
            data.title,
            toMysqlDatetime(data.start_at),
            toMysqlDatetime(data.end_at),
            Number(data.max_capacity),
            Number(data.min_attendance || 1),
            data.price_minor ?? null,
          ],
          conn
        );
        return res.insertId;
      },
      async incrementBookedSeats(sessionId, seats, conn) {
        await query(`UPDATE ${T_GRP_SESS} SET booked_seats = booked_seats + ? WHERE id = ?`, [seats, sessionId], conn);
      },
      async decrementBookedSeats(sessionId, seats, conn) {
        await query(`UPDATE ${T_GRP_SESS} SET booked_seats = GREATEST(0, booked_seats - ?) WHERE id = ?`, [seats, sessionId], conn);
      },
      async addParticipant(data, conn) {
        const res = await query(
          `INSERT INTO ${T_GRP_PART} (group_session_id, booking_id, external_customer_id, participant_name, seats, attendance_status)
           VALUES (?, ?, ?, ?, ?, 'registered')`,
          [data.group_session_id, data.booking_id, data.external_customer_id ?? null, data.participant_name, data.seats || 1],
          conn
        );
        return res.insertId;
      },
      async listParticipants(sessionId, conn = null) {
        return query(`SELECT * FROM ${T_GRP_PART} WHERE group_session_id = ? ORDER BY id ASC`, [sessionId], conn);
      },
      async updateParticipantAttendance(participantId, status, conn = null) {
        await query(`UPDATE ${T_GRP_PART} SET attendance_status = ? WHERE id = ?`, [status, participantId], conn);
      },
    },

    waitlist: {
      async listEntries(tenantId, filters = {}, conn = null) {
        const clauses = ['tenant_id = ?'];
        const params = [tenantId];
        if (filters.externalCustomerId) {
          clauses.push('external_customer_id = ?');
          params.push(filters.externalCustomerId);
        }
        if (filters.branchId) {
          clauses.push('branch_id = ?');
          params.push(filters.branchId);
        } else if (Array.isArray(filters.branchIds)) {
          if (filters.branchIds.length === 0) return [];
          clauses.push(`branch_id IN (${filters.branchIds.map(() => '?').join(',')})`);
          params.push(...filters.branchIds.map(Number));
        }
        if (filters.serviceId) {
          clauses.push('service_id = ?');
          params.push(filters.serviceId);
        }
        if (filters.desiredDate) {
          clauses.push('desired_date = ?');
          params.push(filters.desiredDate);
        }
        if (filters.status) {
          clauses.push('status = ?');
          params.push(filters.status);
        }
        return query(
          `SELECT * FROM ${T_WAITLIST} WHERE ${clauses.join(' AND ')} ORDER BY desired_date ASC, position_order ASC, id ASC`,
          params,
          conn
        );
      },
      async createEntry(tenantId, data, conn = null) {
        const existing = await query(
          `SELECT COALESCE(MAX(position_order), 0) AS max_pos FROM ${T_WAITLIST} WHERE tenant_id = ? AND branch_id = ? AND service_id = ? AND desired_date = ?`,
          [tenantId, data.branch_id, data.service_id, data.desired_date],
          conn
        );
        const nextPos = Number(existing[0]?.max_pos || 0) + 1;
        const res = await query(
          `INSERT INTO ${T_WAITLIST}
           (tenant_id, branch_id, service_id, staff_id, resource_id, group_session_id, external_customer_id,
            customer_name, customer_email, customer_phone, desired_date, time_window_start, time_window_end,
            party_size, position_order, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting')`,
          [
            tenantId,
            data.branch_id,
            data.service_id,
            data.staff_id ?? null,
            data.resource_id ?? null,
            data.group_session_id ?? null,
            data.external_customer_id ?? null,
            data.customer_name,
            data.customer_email,
            data.customer_phone ?? null,
            data.desired_date,
            data.time_window_start ?? null,
            data.time_window_end ?? null,
            Number(data.party_size || 1),
            nextPos,
          ],
          conn
        );
        return { id: res.insertId, position_order: nextPos, ...data, status: 'waiting' };
      },
      async updateEntryStatus(tenantId, entryId, { status, claimToken = null, claimExpiresAt = null }, conn = null) {
        await query(
          `UPDATE ${T_WAITLIST} SET status = ?, claim_token = COALESCE(?, claim_token), claim_expires_at = COALESCE(?, claim_expires_at) WHERE id = ? AND tenant_id = ?`,
          [status, claimToken, claimExpiresAt ? toMysqlDatetime(claimExpiresAt) : null, entryId, tenantId],
          conn
        );
      },
    },

    discounts: {
      async findCouponByCode(tenantId, code, conn = null) {
        const rows = await query(
          `SELECT * FROM ${T_COUPONS} WHERE tenant_id = ? AND code = ? LIMIT 1`,
          [tenantId, String(code).trim().toUpperCase()],
          conn
        );
        if (!rows.length) return null;
        return { ...rows[0], eligible_services_json: parseJsonCol(rows[0].eligible_services_json, null) };
      },
      async listCoupons(tenantId, conn = null) {
        const rows = await query(`SELECT * FROM ${T_COUPONS} WHERE tenant_id = ? ORDER BY id DESC`, [tenantId], conn);
        return rows.map((r) => ({ ...r, eligible_services_json: parseJsonCol(r.eligible_services_json, null) }));
      },
      async saveCoupon(tenantId, data, conn = null) {
        const code = String(data.code).trim().toUpperCase();
        if (data.id) {
          await query(
            `UPDATE ${T_COUPONS} SET code = ?, description = ?, discount_type = ?, discount_value = ?, currency = ?, min_subtotal_minor = ?, max_discount_minor = ?, max_redemptions = ?, valid_from = ?, valid_to = ?, is_active = ? WHERE id = ? AND tenant_id = ?`,
            [
              code,
              data.description ?? null,
              data.discount_type || 'percentage',
              Number(data.discount_value),
              data.currency ?? null,
              Number(data.min_subtotal_minor || 0),
              data.max_discount_minor ?? null,
              data.max_redemptions ?? null,
              data.valid_from ? toMysqlDatetime(data.valid_from) : null,
              data.valid_to ? toMysqlDatetime(data.valid_to) : null,
              data.is_active !== false ? 1 : 0,
              data.id,
              tenantId,
            ],
            conn
          );
          return data.id;
        }
        const res = await query(
          `INSERT INTO ${T_COUPONS} (tenant_id, code, description, discount_type, discount_value, currency, min_subtotal_minor, max_discount_minor, max_redemptions, valid_from, valid_to, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tenantId,
            code,
            data.description ?? null,
            data.discount_type || 'percentage',
            Number(data.discount_value),
            data.currency ?? null,
            Number(data.min_subtotal_minor || 0),
            data.max_discount_minor ?? null,
            data.max_redemptions ?? null,
            data.valid_from ? toMysqlDatetime(data.valid_from) : null,
            data.valid_to ? toMysqlDatetime(data.valid_to) : null,
            data.is_active !== false ? 1 : 0,
          ],
          conn
        );
        return res.insertId;
      },
      async incrementCouponRedemption(couponId, conn) {
        await query(`UPDATE ${T_COUPONS} SET redeemed_count = redeemed_count + 1 WHERE id = ?`, [couponId], conn);
      },
      async listPricingRules(tenantId, conn = null) {
        const rows = await query(`SELECT * FROM ${T_PRICING} WHERE tenant_id = ? AND is_active = 1`, [tenantId], conn);
        return rows.map((r) => ({ ...r, condition_json: parseJsonCol(r.condition_json, {}) }));
      },
      async listAllPricingRules(tenantId, conn = null) {
        const rows = await query(`SELECT * FROM ${T_PRICING} WHERE tenant_id = ? ORDER BY id DESC`, [tenantId], conn);
        return rows.map((r) => ({ ...r, condition_json: parseJsonCol(r.condition_json, {}) }));
      },
      async savePricingRule(tenantId, data, conn = null) {
        const conditionJson = JSON.stringify(data.condition_json || {});
        if (data.id) {
          await query(
            `UPDATE ${T_PRICING}
             SET branch_id = ?, service_id = ?, name = ?, rule_type = ?, condition_json = ?, adjustment_type = ?, adjustment_value = ?, is_active = ?
             WHERE id = ? AND tenant_id = ?`,
            [
              data.branch_id ?? null,
              data.service_id ?? null,
              data.name,
              data.rule_type || 'day_of_week',
              conditionJson,
              data.adjustment_type || 'percentage',
              Number(data.adjustment_value || 0),
              data.is_active !== false ? 1 : 0,
              Number(data.id),
              tenantId,
            ],
            conn
          );
          return Number(data.id);
        }
        const res = await query(
          `INSERT INTO ${T_PRICING} (tenant_id, branch_id, service_id, name, rule_type, condition_json, adjustment_type, adjustment_value, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tenantId,
            data.branch_id ?? null,
            data.service_id ?? null,
            data.name,
            data.rule_type || 'day_of_week',
            conditionJson,
            data.adjustment_type || 'percentage',
            Number(data.adjustment_value || 0),
            data.is_active !== false ? 1 : 0,
          ],
          conn
        );
        return res.insertId;
      },
      async deletePricingRule(tenantId, id, conn = null) {
        const res = await query(`DELETE FROM ${T_PRICING} WHERE tenant_id = ? AND id = ?`, [tenantId, Number(id)], conn);
        return Number(res.affectedRows || 0) > 0;
      },
    },

    payments: {
      async createTransaction(data, conn = null) {
        const res = await query(
          `INSERT INTO ${T_PAY} (tenant_id, booking_id, provider_name, provider_intent_id, payment_mode, transaction_type, amount_minor, currency, status, idempotency_key, metadata_json, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            data.tenant_id,
            data.booking_id,
            data.provider_name,
            data.provider_intent_id ?? null,
            data.payment_mode,
            data.transaction_type || 'charge',
            Number(data.amount_minor),
            data.currency || 'USD',
            data.status || 'pending',
            data.idempotency_key ?? null,
            JSON.stringify(data.metadata_json || {}),
            data.expires_at ? toMysqlDatetime(data.expires_at) : null,
          ],
          conn
        );
        return res.insertId;
      },
      async findByProviderIntent(providerName, providerIntentId, conn = null) {
        const rows = await query(
          `SELECT * FROM ${T_PAY} WHERE provider_name = ? AND provider_intent_id = ? AND transaction_type = 'charge' LIMIT 1`,
          [providerName, providerIntentId],
          conn
        );
        return rows[0] || null;
      },
      async updateTransactionStatus(id, status, conn = null) {
        await query(`UPDATE ${T_PAY} SET status = ? WHERE id = ?`, [status, id], conn);
      },
      async listByBooking(bookingId, conn = null) {
        try {
          return await query(`SELECT * FROM ${T_PAY} WHERE booking_id = ? ORDER BY created_at ASC`, [bookingId], conn);
        } catch (err) {
          if (err?.code === 'ER_NO_SUCH_TABLE') return [];
          throw err;
        }
      },
      async listAll(tenantId, { branchId = null, branchIds = null, limit = 100 } = {}, conn = null) {
        const clauses = ['p.tenant_id = ?'];
        const params = [tenantId];
        if (branchId) {
          clauses.push('b.branch_id = ?');
          params.push(branchId);
        } else if (Array.isArray(branchIds)) {
          if (branchIds.length === 0) return [];
          clauses.push(`b.branch_id IN (${branchIds.map(() => '?').join(',')})`);
          params.push(...branchIds.map(Number));
        }
        try {
          return await query(
            `SELECT p.*, b.reference_code, b.branch_id, b.customer_email, b.status AS booking_status
             FROM ${T_PAY} p
             LEFT JOIN ${T_BOOKINGS} b ON b.id = p.booking_id
             WHERE ${clauses.join(' AND ')}
             ORDER BY p.created_at DESC LIMIT ?`,
            [...params, Number(limit)],
            conn
          );
        } catch (err) {
          if (err?.code === 'ER_NO_SUCH_TABLE') return [];
          throw err;
        }
      },
      async createRefundRecord(data, conn = null) {
        const T_REFUNDS = tbl(prefix, 'refund_records');
        const res = await query(
          `INSERT INTO ${T_REFUNDS}
           (tenant_id, booking_id, payment_reference, amount_minor, currency, reason, status, provider, provider_refund_id, processed_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            data.tenant_id || 'default',
            data.booking_id,
            data.payment_reference ?? null,
            Number(data.amount_minor || 0),
            data.currency || 'USD',
            data.reason ?? null,
            data.status || 'manual',
            data.provider || 'manual',
            data.provider_refund_id ?? null,
            data.processed_by ?? null,
          ],
          conn
        );
        return { id: res.insertId, ...data };
      },
      async listRefundRecords(tenantId, { branchId = null, branchIds = null, limit = 100 } = {}, conn = null) {
        const T_REFUNDS = tbl(prefix, 'refund_records');
        const clauses = ['r.tenant_id = ?'];
        const params = [tenantId];
        if (branchId) {
          clauses.push('b.branch_id = ?');
          params.push(branchId);
        } else if (Array.isArray(branchIds)) {
          if (branchIds.length === 0) return [];
          clauses.push(`b.branch_id IN (${branchIds.map(() => '?').join(',')})`);
          params.push(...branchIds.map(Number));
        }
        try {
          return await query(
            `SELECT r.*, b.reference_code, b.branch_id
             FROM ${T_REFUNDS} r
             LEFT JOIN ${T_BOOKINGS} b ON b.id = r.booking_id
             WHERE ${clauses.join(' AND ')}
             ORDER BY r.created_at DESC LIMIT ?`,
            [...params, Number(limit)],
            conn
          );
        } catch (err) {
          if (err?.code === 'ER_NO_SUCH_TABLE') return [];
          throw err;
        }
      },
    },

    notifications: {
      async listTemplates(tenantId, conn = null) {
        return query(`SELECT * FROM ${T_TPL} WHERE tenant_id = ? ORDER BY event_key ASC, channel ASC`, [tenantId], conn);
      },
      async upsertTemplate(tenantId, tpl, conn = null) {
        await query(
          `INSERT INTO ${T_TPL} (tenant_id, event_key, channel, subject, body_template, is_active)
           VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE subject = VALUES(subject), body_template = VALUES(body_template), is_active = VALUES(is_active)`,
          [tenantId, tpl.event_key, tpl.channel || 'email', tpl.subject, tpl.body_template, tpl.is_active !== false ? 1 : 0],
          conn
        );
      },
      async enqueueOutbox(job, conn = null) {
        await query(
          `INSERT IGNORE INTO ${T_OUTBOX} (tenant_id, booking_id, event_key, channel, recipient, dedupe_key, payload_json, status, scheduled_for)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
          [
            job.tenant_id || 'default',
            job.booking_id ?? null,
            job.event_key,
            job.channel || 'email',
            job.recipient,
            job.dedupe_key,
            JSON.stringify(job.payload_json || {}),
            toMysqlDatetime(job.scheduled_for || new Date()),
          ],
          conn
        );
      },
      async fetchDueOutbox(limit = 25, conn = null) {
        const nowSql = toMysqlDatetime(new Date());
        const rows = await query(
          `SELECT * FROM ${T_OUTBOX}
           WHERE status IN ('pending', 'failed')
             AND scheduled_for <= ?
             AND (next_retry_at IS NULL OR next_retry_at <= ?)
             AND attempts < max_attempts
           ORDER BY scheduled_for ASC LIMIT ?`,
          [nowSql, nowSql, Number(limit)],
          conn
        );
        return rows.map((r) => ({ ...r, payload_json: parseJsonCol(r.payload_json, {}) }));
      },
      async markOutboxSent(id, conn = null) {
        await query(
          `UPDATE ${T_OUTBOX} SET status = 'sent', attempts = attempts + 1, sent_at = ? WHERE id = ?`,
          [toMysqlDatetime(new Date()), id],
          conn
        );
      },
      async markOutboxFailed(id, { attempts, maxAttempts, error }, conn = null) {
        const nextAttempts = attempts + 1;
        const dead = nextAttempts >= maxAttempts;
        const backoffSeconds = Math.min(3600, Math.pow(2, nextAttempts) * 30);
        const nextRetry = dead ? null : toMysqlDatetime(new Date(Date.now() + backoffSeconds * 1000));
        await query(
          `UPDATE ${T_OUTBOX} SET status = ?, attempts = ?, next_retry_at = ?, last_error = ? WHERE id = ?`,
          [dead ? 'dead_letter' : 'failed', nextAttempts, nextRetry, String(error).slice(0, 500), id],
          conn
        );
      },
    },

    calendar: {
      async listConnections(tenantId, conn = null) {
        return query(`SELECT * FROM ${T_CAL_CONN} WHERE tenant_id = ? ORDER BY id ASC`, [tenantId], conn);
      },
      async saveConnection(tenantId, data, conn = null) {
        const res = await query(
          `INSERT INTO ${T_CAL_CONN} (tenant_id, staff_id, branch_id, provider, external_calendar_id, sync_direction, status)
           VALUES (?, ?, ?, 'google', ?, ?, 'connected')`,
          [tenantId, data.staff_id ?? null, data.branch_id ?? null, data.external_calendar_id || 'primary', data.sync_direction || 'one_way_push'],
          conn
        );
        return res.insertId;
      },
      async disconnectConnection(tenantId, id, conn = null) {
        const res = await query(
          `UPDATE ${T_CAL_CONN} SET status = 'disconnected' WHERE tenant_id = ? AND id = ?`,
          [tenantId, Number(id)],
          conn
        );
        return Number(res.affectedRows || 0) > 0;
      },
      async getMapping(bookingItemId, connectionId, conn = null) {
        const rows = await query(
          `SELECT * FROM ${T_CAL_MAP} WHERE booking_item_id = ? AND connection_id = ? LIMIT 1`,
          [bookingItemId, connectionId],
          conn
        );
        return rows[0] || null;
      },
      async upsertMapping(data, conn = null) {
        await query(
          `INSERT INTO ${T_CAL_MAP} (booking_item_id, connection_id, external_event_id, sync_hash, sync_status, last_error)
           VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE external_event_id = VALUES(external_event_id), sync_hash = VALUES(sync_hash), sync_status = VALUES(sync_status), last_error = VALUES(last_error)`,
          [data.booking_item_id, data.connection_id, data.external_event_id, data.sync_hash, data.sync_status || 'synced', data.last_error ?? null],
          conn
        );
      },
    },

    reports: {
      async getOverviewMetrics(tenantId, { branchId = null, serviceId = null, staffId = null, bookingSource = null, fromDate = null, toDate = null } = {}, conn = null) {
        const clauses = ['b.tenant_id = ?'];
        const params = [tenantId];
        if (branchId) {
          clauses.push('b.branch_id = ?');
          params.push(Number(branchId));
        }
        if (bookingSource) {
          clauses.push('b.booking_source = ?');
          params.push(String(bookingSource));
        }
        if (fromDate) {
          clauses.push('b.start_at >= ?');
          params.push(toMysqlDatetime(fromDate));
        }
        if (toDate) {
          clauses.push('b.start_at <= ?');
          params.push(toMysqlDatetime(toDate));
        }
        if (serviceId) {
          clauses.push(`EXISTS (SELECT 1 FROM ${T_ITEMS} bi_f WHERE bi_f.booking_id = b.id AND bi_f.service_id = ?)`);
          params.push(Number(serviceId));
        }
        if (staffId) {
          clauses.push(`EXISTS (SELECT 1 FROM ${T_ITEMS} bi_s WHERE bi_s.booking_id = b.id AND bi_s.staff_id = ?)`);
          params.push(Number(staffId));
        }
        const where = clauses.join(' AND ');
        const T_BRA = tbl(prefix, 'booking_resource_assignments');
        const summaryRows = await query(
          `SELECT
             COUNT(*) AS total_bookings,
             SUM(CASE WHEN b.status IN ('confirmed', 'checked_in', 'in_progress', 'partially_completed') THEN 1 ELSE 0 END) AS confirmed_bookings,
             SUM(CASE WHEN b.status = 'completed' THEN 1 ELSE 0 END) AS completed_bookings,
             SUM(CASE WHEN b.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_bookings,
             SUM(CASE WHEN b.status = 'no_show' THEN 1 ELSE 0 END) AS no_show_bookings,
             COALESCE(SUM(CASE WHEN b.status IN ('confirmed', 'checked_in', 'in_progress', 'partially_completed', 'completed') THEN b.total_minor ELSE 0 END), 0) AS recognized_revenue_minor,
             COALESCE(SUM(b.paid_minor), 0) AS collected_payment_minor,
             COALESCE(SUM(b.refunded_minor), 0) AS refunded_minor,
             COALESCE(SUM(b.tax_minor), 0) AS tax_minor,
             COALESCE(SUM(b.fee_minor), 0) AS fee_minor,
             COALESCE(SUM(b.discount_minor), 0) AS discount_minor,
             COALESCE(SUM(b.cancellation_fee_minor), 0) AS cancellation_fee_minor,
             COALESCE(SUM(b.waived_fee_minor), 0) AS waived_fee_minor,
             COALESCE(SUM(GREATEST(0, (CASE WHEN b.status IN ('cancelled','rejected','no_show') THEN b.cancellation_fee_minor ELSE b.total_minor END) - b.paid_minor - b.waived_fee_minor)), 0) AS outstanding_due_minor
           FROM ${T_BOOKINGS} b
           WHERE ${where}`,
          params,
          conn
        );
        const popularity = await query(
          `SELECT bi.service_id, bi.service_name_snapshot AS service_name, COUNT(*) AS booking_count, COALESCE(SUM(bi.line_total_minor), 0) AS revenue_minor
           FROM ${T_ITEMS} bi
           INNER JOIN ${T_BOOKINGS} b ON b.id = bi.booking_id
           WHERE ${where}
             AND bi.status != 'cancelled'
           GROUP BY bi.service_id, bi.service_name_snapshot
           ORDER BY booking_count DESC
           LIMIT 10`,
          params,
          conn
        );
        const staffUtil = await query(
          `SELECT bi.staff_id, COUNT(*) AS appointment_count, COALESCE(SUM(bi.duration_minutes), 0) AS booked_minutes
           FROM ${T_ITEMS} bi
           INNER JOIN ${T_BOOKINGS} b ON b.id = bi.booking_id
           WHERE ${where}
             AND bi.staff_id IS NOT NULL AND bi.status != 'cancelled'
           GROUP BY bi.staff_id`,
          params,
          conn
        );
        const resourceUtil = await query(
          `SELECT bra.resource_id, COUNT(*) AS booking_count, COALESCE(SUM(bi.duration_minutes), 0) AS booked_minutes
           FROM ${T_BRA} bra
           INNER JOIN ${T_ITEMS} bi ON bi.id = bra.booking_item_id
           INNER JOIN ${T_BOOKINGS} b ON b.id = bi.booking_id
           WHERE ${where}
             AND bi.status != 'cancelled'
           GROUP BY bra.resource_id`,
          params,
          conn
        ).catch(() => []);
        const sourceBreakdown = await query(
          `SELECT b.booking_source AS source, COUNT(*) AS count, COALESCE(SUM(b.total_minor), 0) AS revenue_minor
           FROM ${T_BOOKINGS} b
           WHERE ${where}
           GROUP BY b.booking_source
           ORDER BY count DESC`,
          params,
          conn
        );
        const byCurrencyRows = await query(
          `SELECT
             b.currency,
             COUNT(*) AS total_bookings,
             SUM(CASE WHEN b.status IN ('confirmed', 'checked_in', 'in_progress', 'partially_completed') THEN 1 ELSE 0 END) AS confirmed_bookings,
             SUM(CASE WHEN b.status = 'completed' THEN 1 ELSE 0 END) AS completed_bookings,
             SUM(CASE WHEN b.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_bookings,
             SUM(CASE WHEN b.status = 'no_show' THEN 1 ELSE 0 END) AS no_show_bookings,
             COALESCE(SUM(CASE WHEN b.status IN ('confirmed', 'checked_in', 'in_progress', 'partially_completed', 'completed') THEN b.total_minor ELSE 0 END), 0) AS recognized_revenue_minor,
             COALESCE(SUM(b.paid_minor), 0) AS collected_payment_minor,
             COALESCE(SUM(LEAST(b.paid_minor, COALESCE(b.deposit_required_minor, 0))), 0) AS deposits_collected_minor,
             COALESCE(SUM(b.refunded_minor), 0) AS refunded_minor,
             COALESCE(SUM(CASE WHEN b.status NOT IN ('cancelled','rejected') THEN b.tax_minor ELSE 0 END), 0) AS tax_minor,
             COALESCE(SUM(CASE WHEN b.status NOT IN ('cancelled','rejected') THEN b.fee_minor ELSE 0 END), 0) AS fee_minor,
             COALESCE(SUM(CASE WHEN b.status NOT IN ('cancelled','rejected') THEN b.discount_minor ELSE 0 END), 0) AS discount_minor,
             COALESCE(SUM(GREATEST(0, (CASE WHEN b.status IN ('cancelled','rejected') THEN 0 ELSE b.total_minor END) - b.paid_minor - b.waived_fee_minor)), 0) AS outstanding_due_minor
           FROM ${T_BOOKINGS} b
           WHERE ${where}
           GROUP BY b.currency`,
          params,
          conn
        ).catch(() => []);
        const T_BRANCHES = tbl(prefix, 'branches');
        const byBranchRows = await query(
          `SELECT
             b.branch_id,
             br.name AS branch_name,
             br.code AS branch_code,
             b.currency,
             COUNT(*) AS total_bookings,
             SUM(CASE WHEN b.status IN ('confirmed', 'checked_in', 'in_progress', 'partially_completed') THEN 1 ELSE 0 END) AS confirmed_bookings,
             SUM(CASE WHEN b.status = 'completed' THEN 1 ELSE 0 END) AS completed_bookings,
             SUM(CASE WHEN b.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_bookings,
             SUM(CASE WHEN b.status = 'no_show' THEN 1 ELSE 0 END) AS no_show_bookings,
             COALESCE(SUM(CASE WHEN b.status IN ('confirmed', 'checked_in', 'in_progress', 'partially_completed', 'completed') THEN b.total_minor ELSE 0 END), 0) AS recognized_revenue_minor,
             COALESCE(SUM(b.paid_minor), 0) AS collected_payment_minor,
             COALESCE(SUM(LEAST(b.paid_minor, COALESCE(b.deposit_required_minor, 0))), 0) AS deposits_collected_minor,
             COALESCE(SUM(b.refunded_minor), 0) AS refunded_minor,
             COALESCE(SUM(CASE WHEN b.status NOT IN ('cancelled','rejected') THEN b.tax_minor ELSE 0 END), 0) AS tax_minor,
             COALESCE(SUM(CASE WHEN b.status NOT IN ('cancelled','rejected') THEN b.discount_minor ELSE 0 END), 0) AS discount_minor,
             COALESCE(SUM(GREATEST(0, (CASE WHEN b.status IN ('cancelled','rejected') THEN 0 ELSE b.total_minor END) - b.paid_minor - b.waived_fee_minor)), 0) AS outstanding_due_minor
           FROM ${T_BOOKINGS} b
           LEFT JOIN ${T_BRANCHES} br ON br.id = b.branch_id
           WHERE ${where}
           GROUP BY b.branch_id, br.name, br.code, b.currency`,
          params,
          conn
        ).catch(() => []);
        const trendRows = await query(
          `SELECT
             DATE_FORMAT(b.start_at, '%Y-%m-%d') AS date_key,
             b.currency,
             COUNT(*) AS bookings,
             COALESCE(SUM(CASE WHEN b.status IN ('confirmed', 'checked_in', 'in_progress', 'partially_completed', 'completed') THEN b.total_minor ELSE 0 END), 0) AS recognized_revenue_minor,
             COALESCE(SUM(b.paid_minor), 0) AS collected_payment_minor
           FROM ${T_BOOKINGS} b
           WHERE ${where}
           GROUP BY DATE_FORMAT(b.start_at, '%Y-%m-%d'), b.currency
           ORDER BY date_key ASC`,
          params,
          conn
        ).catch(() => []);

        const mapBucket = (row) => {
          const c = Number(row.collected_payment_minor || 0);
          const r = Number(row.refunded_minor || 0);
          return {
            currency: row.currency || 'USD',
            totalBookings: Number(row.total_bookings || 0),
            confirmedBookings: Number(row.confirmed_bookings || 0),
            completedBookings: Number(row.completed_bookings || 0),
            cancelledBookings: Number(row.cancelled_bookings || 0),
            noShowBookings: Number(row.no_show_bookings || 0),
            recognizedRevenueMinor: Number(row.recognized_revenue_minor || 0),
            collectedPaymentMinor: c,
            depositsCollectedMinor: Number(row.deposits_collected_minor || 0),
            refundedMinor: r,
            netCollectionsMinor: Math.max(0, c - r),
            taxMinor: Number(row.tax_minor || 0),
            feeMinor: Number(row.fee_minor || 0),
            discountMinor: Number(row.discount_minor || 0),
            outstandingDueMinor: Number(row.outstanding_due_minor || 0),
          };
        };

        const byCurrency = byCurrencyRows.map(mapBucket);
        const currencies = byCurrency.map((c) => c.currency);
        const hasMixedCurrencies = currencies.length > 1;
        const summary = summaryRows[0] || {};
        const collected = Number(summary.collected_payment_minor || 0);
        const refunded = Number(summary.refunded_minor || 0);
        return {
          summary: {
            currency: currencies.length === 1 ? currencies[0] : (currencies.length === 0 ? 'USD' : null),
            totalBookings: Number(summary.total_bookings || 0),
            confirmedBookings: Number(summary.confirmed_bookings || 0),
            completedBookings: Number(summary.completed_bookings || 0),
            cancelledBookings: Number(summary.cancelled_bookings || 0),
            noShowBookings: Number(summary.no_show_bookings || 0),
            recognizedRevenueMinor: hasMixedCurrencies ? 0 : Number(summary.recognized_revenue_minor || 0),
            collectedPaymentMinor: hasMixedCurrencies ? 0 : collected,
            depositsCollectedMinor: hasMixedCurrencies ? 0 : byCurrency.reduce((s, c) => s + c.depositsCollectedMinor, 0),
            refundedMinor: hasMixedCurrencies ? 0 : refunded,
            netCollectionsMinor: hasMixedCurrencies ? 0 : Math.max(0, collected - refunded),
            taxMinor: hasMixedCurrencies ? 0 : Number(summary.tax_minor || 0),
            feeMinor: hasMixedCurrencies ? 0 : Number(summary.fee_minor || 0),
            discountMinor: hasMixedCurrencies ? 0 : Number(summary.discount_minor || 0),
            cancellationFeeMinor: hasMixedCurrencies ? 0 : Number(summary.cancellation_fee_minor || 0),
            waivedFeeMinor: hasMixedCurrencies ? 0 : Number(summary.waived_fee_minor || 0),
            outstandingDueMinor: hasMixedCurrencies ? 0 : Number(summary.outstanding_due_minor || 0),
          },
          currencies,
          hasMixedCurrencies,
          byCurrency,
          byBranch: byBranchRows.map((row) => ({
            branchId: row.branch_id,
            branchName: row.branch_name || (row.branch_id ? `Branch #${row.branch_id}` : 'Unassigned'),
            branchCode: row.branch_code || null,
            ...mapBucket(row),
          })),
          trends: trendRows.map((row) => ({
            date: row.date_key,
            currency: row.currency || 'USD',
            bookings: Number(row.bookings || 0),
            recognizedRevenueMinor: Number(row.recognized_revenue_minor || 0),
            collectedPaymentMinor: Number(row.collected_payment_minor || 0),
          })),
          servicePopularity: popularity,
          staffUtilization: staffUtil,
          resourceUtilization: resourceUtil,
          sourceBreakdown,
        };
      },
    },
  };
}
