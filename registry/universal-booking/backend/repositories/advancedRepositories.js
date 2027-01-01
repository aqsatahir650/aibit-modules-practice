import { tbl } from '../utils/tablePrefix.js';
import { parseJsonCol } from './mysqlClient.js';
import { toMysqlDatetime } from '../utils/timezone.js';
import { DEFAULT_ROLE_PERMISSIONS } from '../config/statusMachine.js';

export function createAdvancedRepositories({ prefix, query }) {
  const T_CARTS = tbl(prefix, 'booking_carts');
  const T_CART_ITEMS = tbl(prefix, 'booking_cart_items');
  const T_LEDGER = tbl(prefix, 'financial_ledger_entries');
  const T_WAIVERS = tbl(prefix, 'customer_dues_waivers');
  const T_MEM = tbl(prefix, 'memberships');
  const T_CUST_MEM = tbl(prefix, 'customer_memberships');
  const T_RBAC = tbl(prefix, 'role_permissions');
  const T_CHANGES = tbl(prefix, 'booking_change_history');

  return {
    carts: {
      async getCart(tenantId, cartToken, conn = null) {
        const rows = await query(
          `SELECT * FROM ${T_CARTS} WHERE tenant_id = ? AND cart_token = ? LIMIT 1`,
          [tenantId, cartToken],
          conn
        );
        if (!rows.length) return null;
        const cart = rows[0];
        const items = await query(
          `SELECT * FROM ${T_CART_ITEMS} WHERE cart_id = ? ORDER BY sort_order ASC, id ASC`,
          [cart.id],
          conn
        );
        return {
          ...cart,
          items: items.map((i) => ({
            ...i,
            resource_ids_json: parseJsonCol(i.resource_ids_json, []),
            addon_ids_json: parseJsonCol(i.addon_ids_json, []),
          })),
        };
      },
      async upsertCart(tenantId, data, conn = null) {
        const existing = await this.getCart(tenantId, data.cart_token, conn);
        if (existing) {
          await query(
            `UPDATE ${T_CARTS}
             SET external_customer_id = COALESCE(?, external_customer_id),
                 branch_id = COALESCE(?, branch_id),
                 scheduling_mode = COALESCE(?, scheduling_mode),
                 coupon_code = ?,
                 currency = COALESCE(?, currency),
                 status = COALESCE(?, status)
             WHERE id = ?`,
            [
              data.external_customer_id ?? null,
              data.branch_id ?? null,
              data.scheduling_mode ?? null,
              data.coupon_code !== undefined ? data.coupon_code : existing.coupon_code,
              data.currency ?? null,
              data.status ?? null,
              existing.id,
            ],
            conn
          );
          return this.getCart(tenantId, data.cart_token, conn);
        }
        await query(
          `INSERT INTO ${T_CARTS} (tenant_id, cart_token, external_customer_id, branch_id, scheduling_mode, coupon_code, currency, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
          [
            tenantId,
            data.cart_token,
            data.external_customer_id ?? null,
            data.branch_id ?? null,
            data.scheduling_mode || 'together',
            data.coupon_code ?? null,
            data.currency || 'USD',
          ],
          conn
        );
        return this.getCart(tenantId, data.cart_token, conn);
      },
      async addItem(cartId, item, conn = null) {
        const res = await query(
          `INSERT INTO ${T_CART_ITEMS}
           (cart_id, service_id, variant_key, staff_id, resource_ids_json, addon_ids_json, start_at, quantity, unit_price_snapshot_minor, notes, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            cartId,
            item.service_id,
            item.variant_key ?? null,
            item.staff_id ?? null,
            JSON.stringify(item.resource_ids_json || []),
            JSON.stringify(item.addon_ids_json || []),
            item.start_at ? toMysqlDatetime(item.start_at) : null,
            Number(item.quantity || 1),
            Number(item.unit_price_snapshot_minor || 0),
            item.notes ?? null,
            Number(item.sort_order || 0),
          ],
          conn
        );
        return res.insertId;
      },
      async updateItem(cartId, itemId, patch, conn = null) {
        await query(
          `UPDATE ${T_CART_ITEMS}
           SET variant_key = COALESCE(?, variant_key),
               staff_id = ?,
               resource_ids_json = COALESCE(?, resource_ids_json),
               addon_ids_json = COALESCE(?, addon_ids_json),
               start_at = ?,
               quantity = COALESCE(?, quantity),
               notes = COALESCE(?, notes)
           WHERE id = ? AND cart_id = ?`,
          [
            patch.variant_key ?? null,
            patch.staff_id !== undefined ? patch.staff_id : null,
            patch.resource_ids_json ? JSON.stringify(patch.resource_ids_json) : null,
            patch.addon_ids_json ? JSON.stringify(patch.addon_ids_json) : null,
            patch.start_at ? toMysqlDatetime(patch.start_at) : null,
            patch.quantity ?? null,
            patch.notes ?? null,
            itemId,
            cartId,
          ],
          conn
        );
      },
      async removeItem(cartId, itemId, conn = null) {
        await query(`DELETE FROM ${T_CART_ITEMS} WHERE id = ? AND cart_id = ?`, [itemId, cartId], conn);
      },
      async clearCart(cartId, conn = null) {
        await query(`DELETE FROM ${T_CART_ITEMS} WHERE cart_id = ?`, [cartId], conn);
      },
    },

    ledger: {
      async addEntry(data, conn = null) {
        if (data.idempotency_key) {
          const existing = await query(
            `SELECT * FROM ${T_LEDGER} WHERE tenant_id = ? AND idempotency_key = ? LIMIT 1`,
            [data.tenant_id || 'default', data.idempotency_key],
            conn
          );
          if (existing.length) return existing[0];
        }
        const res = await query(
          `INSERT INTO ${T_LEDGER}
           (tenant_id, branch_id, booking_id, booking_item_id, external_customer_id, customer_email, entry_type,
            direction, amount_minor, currency, payment_method, reference, reason, idempotency_key,
            actor_user_id, actor_role, metadata_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            data.tenant_id || 'default',
            data.branch_id ?? null,
            data.booking_id,
            data.booking_item_id ?? null,
            data.external_customer_id ?? null,
            data.customer_email ?? null,
            data.entry_type,
            data.direction || 'debit',
            Math.round(Number(data.amount_minor || 0)),
            data.currency || 'USD',
            data.payment_method ?? null,
            data.reference ?? null,
            data.reason ?? null,
            data.idempotency_key ?? null,
            data.actor_user_id ?? null,
            data.actor_role ?? null,
            JSON.stringify(data.metadata_json || {}),
          ],
          conn
        );
        return { id: res.insertId, ...data };
      },
      async listEntries(tenantId, filters = {}, conn = null) {
        const clauses = ['tenant_id = ?'];
        const params = [tenantId];
        if (filters.bookingId) {
          clauses.push('booking_id = ?');
          params.push(filters.bookingId);
        }
        if (filters.branchId) {
          clauses.push('branch_id = ?');
          params.push(filters.branchId);
        } else if (Array.isArray(filters.branchIds)) {
          if (filters.branchIds.length === 0) return [];
          clauses.push(`branch_id IN (${filters.branchIds.map(() => '?').join(',')})`);
          params.push(...filters.branchIds.map(Number));
        }
        if (filters.customerEmail) {
          clauses.push('customer_email = ?');
          params.push(filters.customerEmail);
        }
        if (filters.entryType) {
          clauses.push('entry_type = ?');
          params.push(filters.entryType);
        }
        const rows = await query(
          `SELECT * FROM ${T_LEDGER} WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ?`,
          [...params, Number(filters.limit || 200)],
          conn
        );
        return rows.map((r) => ({ ...r, metadata_json: parseJsonCol(r.metadata_json, {}) }));
      },
      async addWaiver(data, conn = null) {
        const res = await query(
          `INSERT INTO ${T_WAIVERS}
           (tenant_id, branch_id, booking_id, customer_email, waived_amount_minor, currency, fee_type, reason, approved_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            data.tenant_id || 'default',
            data.branch_id ?? null,
            data.booking_id,
            data.customer_email ?? null,
            Math.round(Number(data.waived_amount_minor || 0)),
            data.currency || 'USD',
            data.fee_type || 'due_balance',
            data.reason,
            data.approved_by ?? null,
          ],
          conn
        );
        return { id: res.insertId, ...data };
      },
      async listWaivers(tenantId, { bookingId = null, branchId = null, branchIds = null, limit = 100 } = {}, conn = null) {
        const clauses = ['tenant_id = ?'];
        const params = [tenantId];
        if (bookingId) {
          clauses.push('booking_id = ?');
          params.push(bookingId);
        }
        if (branchId) {
          clauses.push('branch_id = ?');
          params.push(branchId);
        } else if (Array.isArray(branchIds)) {
          if (branchIds.length === 0) return [];
          clauses.push(`branch_id IN (${branchIds.map(() => '?').join(',')})`);
          params.push(...branchIds.map(Number));
        }
        return query(
          `SELECT * FROM ${T_WAIVERS} WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ?`,
          [...params, Number(limit)],
          conn
        );
      },
    },

    memberships: {
      async listMemberships(tenantId, { activeOnly = false, presetKey = null } = {}, conn = null) {
        const clauses = ['tenant_id = ?'];
        const params = [tenantId];
        if (activeOnly) clauses.push('is_active = 1');
        if (presetKey && presetKey !== 'all') {
          clauses.push('(preset_key IS NULL OR preset_key = ?)');
          params.push(presetKey);
        }
        const rows = await query(`SELECT * FROM ${T_MEM} WHERE ${clauses.join(' AND ')} ORDER BY id ASC`, params, conn);
        return rows.map((r) => ({
          ...r,
          eligible_service_ids_json: parseJsonCol(r.eligible_service_ids_json, []),
          eligible_branch_ids_json: parseJsonCol(r.eligible_branch_ids_json, []),
        }));
      },
      async saveMembership(tenantId, data, conn = null) {
        if (data.id) {
          await query(
            `UPDATE ${T_MEM}
             SET name = ?, description = ?, billing_cycle = ?, price_minor = ?, currency = ?,
                 credits_per_cycle = ?, discount_bps = ?, eligible_service_ids_json = ?, eligible_branch_ids_json = ?, is_active = ?
             WHERE id = ? AND tenant_id = ?`,
            [
              data.name,
              data.description ?? null,
              data.billing_cycle || 'monthly',
              Math.round(Number(data.price_minor || 0)),
              data.currency || 'USD',
              Number(data.credits_per_cycle || 0),
              Number(data.discount_bps || 0),
              JSON.stringify(data.eligible_service_ids_json || []),
              JSON.stringify(data.eligible_branch_ids_json || []),
              data.is_active !== false ? 1 : 0,
              data.id,
              tenantId,
            ],
            conn
          );
          return data.id;
        }
        const res = await query(
          `INSERT INTO ${T_MEM}
           (tenant_id, preset_key, code, name, description, billing_cycle, price_minor, currency, credits_per_cycle, discount_bps, eligible_service_ids_json, eligible_branch_ids_json, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tenantId,
            data.preset_key ?? null,
            data.code,
            data.name,
            data.description ?? null,
            data.billing_cycle || 'monthly',
            Math.round(Number(data.price_minor || 0)),
            data.currency || 'USD',
            Number(data.credits_per_cycle || 0),
            Number(data.discount_bps || 0),
            JSON.stringify(data.eligible_service_ids_json || []),
            JSON.stringify(data.eligible_branch_ids_json || []),
            data.is_active !== false ? 1 : 0,
          ],
          conn
        );
        return res.insertId;
      },
      async listCustomerMemberships(tenantId, { customerEmail = null } = {}, conn = null) {
        const clauses = ['tenant_id = ?'];
        const params = [tenantId];
        if (customerEmail) {
          clauses.push('customer_email = ?');
          params.push(customerEmail);
        }
        return query(`SELECT * FROM ${T_CUST_MEM} WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`, params, conn);
      },
      async assignCustomerMembership(tenantId, data, conn = null) {
        const res = await query(
          `INSERT INTO ${T_CUST_MEM}
           (tenant_id, membership_id, external_customer_id, customer_email, status, credits_remaining, current_period_start, current_period_end)
           VALUES (?, ?, ?, ?, 'active', ?, ?, ?)`,
          [
            tenantId,
            data.membership_id,
            data.external_customer_id ?? null,
            data.customer_email,
            Number(data.credits_remaining || 0),
            data.current_period_start ? toMysqlDatetime(data.current_period_start) : toMysqlDatetime(new Date()),
            data.current_period_end ? toMysqlDatetime(data.current_period_end) : null,
          ],
          conn
        );
        return res.insertId;
      },
    },

    rbac: {
      async getRolePermissions(tenantId, conn = null) {
        const rows = await query(`SELECT * FROM ${T_RBAC} WHERE tenant_id = ?`, [tenantId], conn);
        const merged = { ...DEFAULT_ROLE_PERMISSIONS };
        for (const r of rows) {
          merged[r.role_key] = parseJsonCol(r.permissions_json, []);
        }
        return merged;
      },
      async saveRolePermissions(tenantId, roleKey, permissions, updatedBy = null, conn = null) {
        await query(
          `INSERT INTO ${T_RBAC} (tenant_id, role_key, permissions_json, updated_by)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE permissions_json = VALUES(permissions_json), updated_by = VALUES(updated_by)`,
          [tenantId, roleKey, JSON.stringify(permissions || []), updatedBy],
          conn
        );
      },
      async deleteRolePermissions(tenantId, roleKey, conn = null) {
        const res = await query(
          `DELETE FROM ${T_RBAC} WHERE tenant_id = ? AND role_key = ?`,
          [tenantId, roleKey],
          conn
        );
        return Number(res.affectedRows || 0) > 0;
      },
    },

    changeHistory: {
      async addChange(data, conn = null) {
        const res = await query(
          `INSERT INTO ${T_CHANGES}
           (tenant_id, booking_id, change_type, before_json, after_json, price_delta_minor, reason, actor_user_id, actor_role)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            data.tenant_id || 'default',
            data.booking_id,
            data.change_type,
            JSON.stringify(data.before_json || {}),
            JSON.stringify(data.after_json || {}),
            Math.round(Number(data.price_delta_minor || 0)),
            data.reason ?? null,
            data.actor_user_id ?? null,
            data.actor_role ?? null,
          ],
          conn
        );
        return { id: res.insertId, ...data };
      },
      async listByBooking(tenantId, bookingId, conn = null) {
        const rows = await query(
          `SELECT * FROM ${T_CHANGES} WHERE tenant_id = ? AND booking_id = ? ORDER BY created_at DESC, id DESC`,
          [tenantId, bookingId],
          conn
        );
        return rows.map((r) => ({
          ...r,
          before_json: parseJsonCol(r.before_json, {}),
          after_json: parseJsonCol(r.after_json, {}),
        }));
      },
    },

    favorites: {
      async list(tenantId, externalCustomerId, conn = null) {
        const T_FAV = tbl(prefix, 'customer_favorites');
        return query(
          `SELECT * FROM ${T_FAV} WHERE tenant_id = ? AND external_customer_id = ? ORDER BY created_at DESC`,
          [tenantId, String(externalCustomerId)],
          conn
        );
      },
      async add(tenantId, externalCustomerId, { targetType, targetId }, conn = null) {
        const T_FAV = tbl(prefix, 'customer_favorites');
        await query(
          `INSERT IGNORE INTO ${T_FAV} (tenant_id, external_customer_id, target_type, target_id) VALUES (?, ?, ?, ?)`,
          [tenantId, String(externalCustomerId), targetType, Number(targetId)],
          conn
        );
        return { saved: true, target_type: targetType, target_id: Number(targetId) };
      },
      async remove(tenantId, externalCustomerId, { targetType, targetId }, conn = null) {
        const T_FAV = tbl(prefix, 'customer_favorites');
        const res = await query(
          `DELETE FROM ${T_FAV} WHERE tenant_id = ? AND external_customer_id = ? AND target_type = ? AND target_id = ?`,
          [tenantId, String(externalCustomerId), targetType, Number(targetId)],
          conn
        );
        return Number(res.affectedRows || 0) > 0;
      },
    },

    reviews: {
      async listPublic(tenantId, { serviceId = null, staffId = null, limit = 50 } = {}, conn = null) {
        const T_REV = tbl(prefix, 'booking_reviews');
        const clauses = ['tenant_id = ?', "status = 'published'"];
        const params = [tenantId];
        if (serviceId) {
          clauses.push('service_id = ?');
          params.push(Number(serviceId));
        }
        if (staffId) {
          clauses.push('staff_id = ?');
          params.push(Number(staffId));
        }
        return query(
          `SELECT * FROM ${T_REV} WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ?`,
          [...params, Number(limit)],
          conn
        );
      },
      async listByCustomer(tenantId, externalCustomerId, conn = null) {
        const T_REV = tbl(prefix, 'booking_reviews');
        return query(
          `SELECT * FROM ${T_REV} WHERE tenant_id = ? AND external_customer_id = ? ORDER BY created_at DESC`,
          [tenantId, String(externalCustomerId)],
          conn
        );
      },
      async listAll(tenantId, { status = null, branchId = null, branchIds = null, limit = 100 } = {}, conn = null) {
        if (Array.isArray(branchIds) && branchIds.length === 0) return [];
        const T_REV = tbl(prefix, 'booking_reviews');
        const clauses = ['tenant_id = ?'];
        const params = [tenantId];
        if (status) {
          clauses.push('status = ?');
          params.push(status);
        }
        if (branchId) {
          clauses.push('branch_id = ?');
          params.push(Number(branchId));
        } else if (Array.isArray(branchIds) && branchIds.length > 0) {
          const cleanIds = branchIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
          if (cleanIds.length === 0) return [];
          clauses.push(`branch_id IN (${cleanIds.map(() => '?').join(', ')})`);
          params.push(...cleanIds);
        }
        return query(
          `SELECT * FROM ${T_REV} WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ?`,
          [...params, Number(limit)],
          conn
        );
      },
      async findByBookingAndCustomer(tenantId, bookingId, externalCustomerId, conn = null) {
        const T_REV = tbl(prefix, 'booking_reviews');
        const rows = await query(
          `SELECT * FROM ${T_REV} WHERE tenant_id = ? AND booking_id = ? AND external_customer_id = ? LIMIT 1`,
          [tenantId, Number(bookingId), String(externalCustomerId)],
          conn
        );
        return rows[0] || null;
      },
      async create(tenantId, data, conn = null) {
        const T_REV = tbl(prefix, 'booking_reviews');
        const res = await query(
          `INSERT INTO ${T_REV}
           (tenant_id, branch_id, booking_id, service_id, staff_id, external_customer_id, customer_name, rating, comment, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tenantId,
            data.branch_id ?? null,
            Number(data.booking_id),
            data.service_id ? Number(data.service_id) : null,
            data.staff_id ? Number(data.staff_id) : null,
            String(data.external_customer_id),
            data.customer_name ?? null,
            Math.min(5, Math.max(1, Math.round(Number(data.rating || 5)))),
            data.comment ? String(data.comment).slice(0, 2000) : null,
            data.status || 'published',
          ],
          conn
        );
        return { id: res.insertId, tenant_id: tenantId, ...data };
      },
      async moderate(tenantId, reviewId, { status, adminReply = null, moderatedBy = null }, conn = null) {
        const T_REV = tbl(prefix, 'booking_reviews');
        const res = await query(
          `UPDATE ${T_REV}
           SET status = COALESCE(?, status),
               admin_reply = COALESCE(?, admin_reply),
               moderated_by = ?,
               moderated_at = NOW()
           WHERE tenant_id = ? AND id = ?`,
          [status ?? null, adminReply != null ? String(adminReply).slice(0, 1500) : null, moderatedBy, tenantId, Number(reviewId)],
          conn
        );
        return Number(res.affectedRows || 0) > 0;
      },
    },

    webhookEvents: {
      async hasProcessed(providerName, eventId, conn = null) {
        const T_WH = tbl(prefix, 'payment_webhook_events');
        const rows = await query(
          `SELECT id FROM ${T_WH} WHERE provider_name = ? AND event_id = ? LIMIT 1`,
          [String(providerName), String(eventId)],
          conn
        );
        return rows.length > 0;
      },
      async recordProcessed({ tenantId = 'default', providerName, eventId, eventType = null, payloadHash = null, status = 'processed' }, conn = null) {
        const T_WH = tbl(prefix, 'payment_webhook_events');
        await query(
          `INSERT IGNORE INTO ${T_WH} (tenant_id, provider_name, event_id, event_type, payload_hash, status)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [tenantId, String(providerName), String(eventId), eventType, payloadHash, status],
          conn
        );
      },
    },

    integrationEvents: {
      async enqueue(data, conn = null) {
        const T_EVT = tbl(prefix, 'integration_events');
        const existing = await query(
          `SELECT * FROM ${T_EVT} WHERE tenant_id = ? AND idempotency_key = ? LIMIT 1`,
          [data.tenant_id || 'default', data.idempotency_key],
          conn
        );
        if (existing.length) {
          return { ...existing[0], payload_json: parseJsonCol(existing[0].payload_json, {}) };
        }
        const res = await query(
          `INSERT INTO ${T_EVT}
           (tenant_id, branch_id, event_name, entity_type, entity_id, idempotency_key, payload_json, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
          [
            data.tenant_id || 'default',
            data.branch_id ?? null,
            data.event_name,
            data.entity_type || 'booking',
            String(data.entity_id),
            data.idempotency_key,
            JSON.stringify(data.payload_json || {}),
          ],
          conn
        );
        return { id: res.insertId, status: 'pending', ...data };
      },
      async listPending(limit = 25, conn = null) {
        const T_EVT = tbl(prefix, 'integration_events');
        const nowSql = toMysqlDatetime(new Date());
        const rows = await query(
          `SELECT * FROM ${T_EVT}
           WHERE status IN ('pending', 'failed')
             AND (next_retry_at IS NULL OR next_retry_at <= ?)
             AND attempts < max_attempts
           ORDER BY created_at ASC LIMIT ?`,
          [nowSql, Number(limit)],
          conn
        );
        return rows.map((r) => ({ ...r, payload_json: parseJsonCol(r.payload_json, {}) }));
      },
      async listAll(tenantId, { eventName = null, status = null, limit = 100 } = {}, conn = null) {
        const T_EVT = tbl(prefix, 'integration_events');
        const clauses = ['tenant_id = ?'];
        const params = [tenantId];
        if (eventName) {
          clauses.push('event_name = ?');
          params.push(eventName);
        }
        if (status) {
          clauses.push('status = ?');
          params.push(status);
        }
        const rows = await query(
          `SELECT * FROM ${T_EVT} WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ?`,
          [...params, Number(limit)],
          conn
        );
        return rows.map((r) => ({ ...r, payload_json: parseJsonCol(r.payload_json, {}) }));
      },
      async markDelivered(id, conn = null) {
        const T_EVT = tbl(prefix, 'integration_events');
        await query(
          `UPDATE ${T_EVT} SET status = 'delivered', attempts = attempts + 1, delivered_at = NOW() WHERE id = ?`,
          [Number(id)],
          conn
        );
      },
      async markFailed(id, error, conn = null) {
        const T_EVT = tbl(prefix, 'integration_events');
        await query(
          `UPDATE ${T_EVT}
           SET attempts = attempts + 1,
               status = IF(attempts + 1 >= max_attempts, 'dead_letter', 'failed'),
               next_retry_at = IF(attempts + 1 >= max_attempts, NULL, DATE_ADD(NOW(), INTERVAL LEAST(3600, POW(2, attempts + 1) * 30) SECOND)),
               last_error = ?
           WHERE id = ?`,
          [String(error || 'dispatch_error').slice(0, 500), Number(id)],
          conn
        );
      },
    },
  };
}
