import { tbl } from '../utils/tablePrefix.js';
import { parseJsonCol } from './mysqlClient.js';
import { toMysqlDatetime } from '../utils/timezone.js';
import { ACTIVE_OCCUPANCY_STATUSES } from '../config/statusMachine.js';

export function createBookingRepository({ prefix, query }) {
  const T_BOOKINGS = tbl(prefix, 'bookings');
  const T_ITEMS = tbl(prefix, 'booking_items');
  const T_BRA = tbl(prefix, 'booking_resource_assignments');
  const T_HIST = tbl(prefix, 'booking_status_history');
  const T_HOLDS = tbl(prefix, 'booking_holds');
  const T_IDEMP = tbl(prefix, 'idempotency_keys');
  const T_GVT = tbl(prefix, 'guest_verification_tokens');
  const T_STAFF = tbl(prefix, 'staff_profiles');
  const T_RES = tbl(prefix, 'resources');

  const activePh = ACTIVE_OCCUPANCY_STATUSES.map(() => '?').join(',');

  async function hydrateBookings(rows, conn = null) {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const ph = ids.map(() => '?').join(',');
    const [items, history] = await Promise.all([
      query(`SELECT * FROM ${T_ITEMS} WHERE booking_id IN (${ph}) ORDER BY start_at ASC, id ASC`, ids, conn),
      query(`SELECT * FROM ${T_HIST} WHERE booking_id IN (${ph}) ORDER BY created_at ASC, id ASC`, ids, conn),
    ]);
    const itemIds = items.map((i) => i.id);
    const resAssign = itemIds.length
      ? await query(
          `SELECT * FROM ${T_BRA} WHERE booking_item_id IN (${itemIds.map(() => '?').join(',')})`,
          itemIds,
          conn
        )
      : [];

    return rows.map((b) => ({
      ...b,
      customer_snapshot_json: parseJsonCol(b.customer_snapshot_json, {}),
      custom_fields_json: parseJsonCol(b.custom_fields_json, {}),
      policy_snapshot_json: parseJsonCol(b.policy_snapshot_json, {}),
      pricing_snapshot_json: parseJsonCol(b.pricing_snapshot_json, {}),
      items: items
        .filter((i) => i.booking_id === b.id)
        .map((i) => ({
          ...i,
          addons_snapshot_json: parseJsonCol(i.addons_snapshot_json, []),
          resources: resAssign.filter((ra) => ra.booking_item_id === i.id),
        })),
      statusHistory: history.filter((h) => h.booking_id === b.id),
    }));
  }

  return {
    async lockInventoryForTransaction({ staffIds = [], resourceIds = [] }, conn) {
      if (staffIds.length) {
        const clean = [...new Set(staffIds.map(Number).filter(Boolean))];
        if (clean.length) {
          await query(
            `SELECT id FROM ${T_STAFF} WHERE id IN (${clean.map(() => '?').join(',')}) FOR UPDATE`,
            clean,
            conn
          );
        }
      }
      if (resourceIds.length) {
        const clean = [...new Set(resourceIds.map(Number).filter(Boolean))];
        if (clean.length) {
          await query(
            `SELECT id FROM ${T_RES} WHERE id IN (${clean.map(() => '?').join(',')}) FOR UPDATE`,
            clean,
            conn
          );
        }
      }
    },

    async findOverlappingItems(
      { tenantId, branchId = null, startAt, endAt, excludeBookingId = null, excludeItemId = null },
      conn = null
    ) {
      const clauses = [
        'b.tenant_id = ?',
        `b.status IN (${activePh})`,
        `bi.status NOT IN ('cancelled', 'no_show')`,
        'bi.occupied_start_at < ? AND bi.occupied_end_at > ?',
      ];
      const params = [tenantId, ...ACTIVE_OCCUPANCY_STATUSES, toMysqlDatetime(endAt), toMysqlDatetime(startAt)];
      if (branchId) {
        clauses.push('b.branch_id = ?');
        params.push(branchId);
      }
      if (excludeBookingId) {
        clauses.push('b.id != ?');
        params.push(excludeBookingId);
      }
      if (excludeItemId) {
        clauses.push('bi.id != ?');
        params.push(excludeItemId);
      }

      const items = await query(
        `SELECT bi.*, b.branch_id, b.external_customer_id, b.status AS booking_status
         FROM ${T_ITEMS} bi
         INNER JOIN ${T_BOOKINGS} b ON b.id = bi.booking_id
         WHERE ${clauses.join(' AND ')}`,
        params,
        conn
      );
      if (!items.length) return [];
      const itemIds = items.map((i) => i.id);
      const bra = await query(
        `SELECT * FROM ${T_BRA} WHERE booking_item_id IN (${itemIds.map(() => '?').join(',')})`,
        itemIds,
        conn
      );
      return items.map((i) => ({
        ...i,
        resources: bra.filter((r) => r.booking_item_id === i.id),
      }));
    },

    async findActiveHolds({ tenantId, branchId = null, startAt, endAt, excludeHoldToken = null }, conn = null) {
      const nowSql = toMysqlDatetime(new Date());
      const clauses = [
        'tenant_id = ?',
        `status = 'active'`,
        'expires_at > ?',
        'occupied_start_at < ? AND occupied_end_at > ?',
      ];
      const params = [tenantId, nowSql, toMysqlDatetime(endAt), toMysqlDatetime(startAt)];
      if (branchId) {
        clauses.push('branch_id = ?');
        params.push(branchId);
      }
      if (excludeHoldToken) {
        clauses.push('hold_token != ?');
        params.push(excludeHoldToken);
      }
      return query(`SELECT * FROM ${T_HOLDS} WHERE ${clauses.join(' AND ')}`, params, conn);
    },

    async listActiveHolds(
      { tenantId, branchId = null, branchIds = null, now = new Date(), limit = 200 },
      conn = null
    ) {
      const clauses = ['tenant_id = ?', `status = 'active'`, 'expires_at > ?'];
      const params = [tenantId, toMysqlDatetime(now)];
      if (branchId) {
        clauses.push('branch_id = ?');
        params.push(Number(branchId));
      } else if (Array.isArray(branchIds)) {
        const cleanIds = [...new Set(branchIds.map(Number).filter(Boolean))];
        if (!cleanIds.length) return [];
        clauses.push(`branch_id IN (${cleanIds.map(() => '?').join(',')})`);
        params.push(...cleanIds);
      }
      const safeLimit = Math.min(500, Math.max(1, Number(limit) || 200));
      return query(
        `SELECT * FROM ${T_HOLDS} WHERE ${clauses.join(' AND ')} ORDER BY expires_at ASC LIMIT ?`,
        [...params, safeLimit],
        conn
      );
    },

    async findOverlappingOvernightBookings({ tenantId, branchId, checkinDate, checkoutDate, excludeBookingId = null }, conn = null) {
      const clauses = [
        'b.tenant_id = ?',
        'b.branch_id = ?',
        `b.status IN (${activePh})`,
        'b.checkin_date IS NOT NULL AND b.checkout_date IS NOT NULL',
        'b.checkin_date < ? AND b.checkout_date > ?',
      ];
      const params = [tenantId, branchId, ...ACTIVE_OCCUPANCY_STATUSES, checkoutDate, checkinDate];
      if (excludeBookingId) {
        clauses.push('b.id != ?');
        params.push(excludeBookingId);
      }
      const rows = await query(`SELECT b.* FROM ${T_BOOKINGS} b WHERE ${clauses.join(' AND ')}`, params, conn);
      return hydrateBookings(rows, conn);
    },

    async createHold(data, conn = null) {
      const res = await query(
        `INSERT INTO ${T_HOLDS}
         (tenant_id, hold_token, branch_id, service_id, staff_id, resource_id, group_session_id,
          external_customer_id, quantity, start_at, end_at, occupied_start_at, occupied_end_at,
          checkin_date, checkout_date, expires_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
        [
          data.tenant_id,
          data.hold_token,
          data.branch_id,
          data.service_id,
          data.staff_id ?? null,
          data.resource_id ?? null,
          data.group_session_id ?? null,
          data.external_customer_id ?? null,
          Number(data.quantity || 1),
          toMysqlDatetime(data.start_at),
          toMysqlDatetime(data.end_at),
          toMysqlDatetime(data.occupied_start_at),
          toMysqlDatetime(data.occupied_end_at),
          data.checkin_date ?? null,
          data.checkout_date ?? null,
          toMysqlDatetime(data.expires_at),
        ],
        conn
      );
      return { id: res.insertId, ...data };
    },

    async getHoldByToken(tenantId, holdToken, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_HOLDS} WHERE tenant_id = ? AND hold_token = ? LIMIT 1`,
        [tenantId, holdToken],
        conn
      );
      return rows[0] || null;
    },

    async updateHoldStatus(holdId, status, conn = null) {
      await query(`UPDATE ${T_HOLDS} SET status = ? WHERE id = ?`, [status, holdId], conn);
    },

    async expireStaleHolds(now = new Date(), conn = null) {
      const res = await query(
        `UPDATE ${T_HOLDS} SET status = 'expired' WHERE status = 'active' AND expires_at <= ?`,
        [toMysqlDatetime(now)],
        conn
      );
      return res.affectedRows || 0;
    },

    async createBooking(booking, items, conn) {
      const res = await query(
        `INSERT INTO ${T_BOOKINGS}
         (tenant_id, branch_id, reference_code, external_customer_id, is_guest, booking_source, queue_number, estimated_wait_minutes, status,
          payment_status, service_mode, service_address, travel_buffer_minutes, variant_label,
          customer_first_name, customer_last_name, customer_email, customer_phone,
          customer_snapshot_json, custom_fields_json, notes, internal_notes, is_demo, timezone, start_at, end_at,
          checkin_date, checkout_date, participant_count, currency, subtotal_minor, discount_minor,
          tax_minor, fee_minor, fee_breakdown_json, tax_breakdown_json, total_minor, deposit_due_minor, paid_minor,
          cancellation_fee_minor, refunded_minor, coupon_code, policy_snapshot_json,
          pricing_snapshot_json, recurrence_rule_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          booking.tenant_id,
          booking.branch_id,
          booking.reference_code,
          booking.external_customer_id ?? null,
          booking.is_guest ? 1 : 0,
          booking.booking_source || 'customer_web',
          booking.queue_number ?? null,
          booking.estimated_wait_minutes ?? null,
          booking.status,
          booking.payment_status || 'unpaid',
          booking.service_mode || 'in_branch',
          booking.service_address ?? null,
          Number(booking.travel_buffer_minutes || 0),
          booking.variant_label ?? null,
          booking.customer_first_name,
          booking.customer_last_name ?? null,
          booking.customer_email,
          booking.customer_phone ?? null,
          JSON.stringify(booking.customer_snapshot_json || {}),
          JSON.stringify(booking.custom_fields_json || {}),
          booking.notes ?? null,
          booking.internal_notes ?? null,
          booking.is_demo ? 1 : 0,
          booking.timezone || 'UTC',
          toMysqlDatetime(booking.start_at),
          toMysqlDatetime(booking.end_at),
          booking.checkin_date ?? null,
          booking.checkout_date ?? null,
          Number(booking.participant_count || 1),
          booking.currency || 'USD',
          Number(booking.subtotal_minor || 0),
          Number(booking.discount_minor || 0),
          Number(booking.tax_minor || 0),
          Number(booking.fee_minor || 0),
          JSON.stringify(booking.fee_breakdown_json || []),
          JSON.stringify(booking.tax_breakdown_json || []),
          Number(booking.total_minor || 0),
          Number(booking.deposit_due_minor || 0),
          Number(booking.paid_minor || 0),
          Number(booking.cancellation_fee_minor || 0),
          Number(booking.refunded_minor || 0),
          booking.coupon_code ?? null,
          JSON.stringify(booking.policy_snapshot_json || {}),
          JSON.stringify(booking.pricing_snapshot_json || {}),
          booking.recurrence_rule_id ?? null,
          booking.created_by ?? null,
        ],
        conn
      );
      const bookingId = res.insertId;

      for (const item of items) {
        const itemRes = await query(
          `INSERT INTO ${T_ITEMS}
           (booking_id, service_id, staff_id, group_session_id, customer_package_id, service_name_snapshot,
            booking_mode_snapshot, delivery_type_snapshot, meeting_url, duration_minutes, prep_minutes,
            cleanup_minutes, buffer_before_minutes, buffer_after_minutes, start_at, end_at,
            occupied_start_at, occupied_end_at, quantity, unit_price_minor, addons_total_minor,
            line_total_minor, currency, status, addons_snapshot_json, staff_notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            bookingId,
            item.service_id,
            item.staff_id ?? null,
            item.group_session_id ?? null,
            item.customer_package_id ?? null,
            item.service_name_snapshot,
            item.booking_mode_snapshot,
            item.delivery_type_snapshot || 'physical',
            item.meeting_url ?? null,
            item.duration_minutes,
            item.prep_minutes || 0,
            item.cleanup_minutes || 0,
            item.buffer_before_minutes || 0,
            item.buffer_after_minutes || 0,
            toMysqlDatetime(item.start_at),
            toMysqlDatetime(item.end_at),
            toMysqlDatetime(item.occupied_start_at),
            toMysqlDatetime(item.occupied_end_at),
            item.quantity || 1,
            item.unit_price_minor || 0,
            item.addons_total_minor || 0,
            item.line_total_minor || 0,
            item.currency || booking.currency || 'USD',
            item.status || 'confirmed',
            JSON.stringify(item.addons_snapshot_json || []),
            item.staff_notes ?? null,
          ],
          conn
        );
        const itemId = itemRes.insertId;
        for (const ra of item.resources || []) {
          await query(
            `INSERT INTO ${T_BRA} (booking_item_id, resource_id, quantity, occupied_start_at, occupied_end_at)
             VALUES (?, ?, ?, ?, ?)`,
            [
              itemId,
              ra.resource_id,
              ra.quantity || 1,
              toMysqlDatetime(item.occupied_start_at),
              toMysqlDatetime(item.occupied_end_at),
            ],
            conn
          );
        }
      }

      await query(
        `INSERT INTO ${T_HIST} (booking_id, from_status, to_status, actor_user_id, actor_role, reason)
         VALUES (?, NULL, ?, ?, ?, ?)`,
        [bookingId, booking.status, booking.created_by ?? null, booking.actor_role || 'customer', 'Booking created'],
        conn
      );

      return this.getBookingById(booking.tenant_id, bookingId, conn);
    },

    async getBookingById(tenantId, bookingId, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_BOOKINGS} WHERE tenant_id = ? AND id = ? LIMIT 1`,
        [tenantId, bookingId],
        conn
      );
      if (!rows.length) return null;
      const hydrated = await hydrateBookings(rows, conn);
      return hydrated[0];
    },

    async getBookingByReference(tenantId, referenceCode, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_BOOKINGS} WHERE tenant_id = ? AND reference_code = ? LIMIT 1`,
        [tenantId, referenceCode],
        conn
      );
      if (!rows.length) return null;
      const hydrated = await hydrateBookings(rows, conn);
      return hydrated[0];
    },

    async listBookings(tenantId, filters = {}, conn = null) {
      const clauses = ['b.tenant_id = ?'];
      const params = [tenantId];

      if (filters.branchId) {
        clauses.push('b.branch_id = ?');
        params.push(filters.branchId);
      } else if (Array.isArray(filters.branchIds)) {
        const cleanIds = [...new Set(filters.branchIds.map(Number).filter(Boolean))];
        if (!cleanIds.length) {
          const page = Math.max(1, Number(filters.page) || 1);
          const limit = Math.min(200, Math.max(1, Number(filters.limit) || 25));
          return { items: [], total: 0, page, limit };
        }
        clauses.push(`b.branch_id IN (${cleanIds.map(() => '?').join(',')})`);
        params.push(...cleanIds);
      }
      if (filters.externalCustomerId) {
        clauses.push('b.external_customer_id = ?');
        params.push(filters.externalCustomerId);
      }
      if (filters.status) {
        clauses.push('b.status = ?');
        params.push(filters.status);
      }
      if (filters.bookingSource) {
        if (filters.bookingSource === 'manual') {
          clauses.push(`b.booking_source IN ('admin_manual', 'receptionist', 'staff_created')`);
        } else {
          clauses.push('b.booking_source = ?');
          params.push(filters.bookingSource);
        }
      }
      if (filters.paymentStatus) {
        clauses.push('b.payment_status = ?');
        params.push(filters.paymentStatus);
      }
      if (filters.fromDate) {
        clauses.push('b.end_at >= ?');
        params.push(toMysqlDatetime(filters.fromDate));
      }
      if (filters.toDate) {
        clauses.push('b.start_at <= ?');
        params.push(toMysqlDatetime(filters.toDate));
      }
      if (filters.search) {
        const q = `%${filters.search}%`;
        clauses.push('(b.reference_code LIKE ? OR b.customer_email LIKE ? OR b.customer_first_name LIKE ? OR b.customer_last_name LIKE ? OR b.customer_phone LIKE ?)');
        params.push(q, q, q, q, q);
      }
      if (filters.staffId) {
        clauses.push(`EXISTS (SELECT 1 FROM ${T_ITEMS} bi WHERE bi.booking_id = b.id AND bi.staff_id = ?)`);
        params.push(filters.staffId);
      }
      if (filters.resourceId) {
        clauses.push(
          `EXISTS (SELECT 1 FROM ${T_ITEMS} bi INNER JOIN ${T_BRA} bra ON bra.booking_item_id = bi.id WHERE bi.booking_id = b.id AND bra.resource_id = ?)`
        );
        params.push(filters.resourceId);
      }
      if (filters.presetKey && filters.presetKey !== 'all') {
        const T_SVCS = tbl(prefix, 'services');
        const targetPreset = String(filters.presetKey).trim();
        const snapExpr = `NULLIF(JSON_UNQUOTE(JSON_EXTRACT(b.pricing_snapshot_json, '$.presetKey')), '')`;
        const svcExistsExpr = (pk) =>
          `EXISTS (SELECT 1 FROM ${T_ITEMS} bi2 INNER JOIN ${T_SVCS} sv2 ON sv2.id = bi2.service_id WHERE bi2.booking_id = b.id AND sv2.preset_key = ${pk})`;
        const anySvcPresetExpr = `EXISTS (SELECT 1 FROM ${T_ITEMS} bi2 INNER JOIN ${T_SVCS} sv2 ON sv2.id = bi2.service_id WHERE bi2.booking_id = b.id AND sv2.preset_key IS NOT NULL AND sv2.preset_key != '')`;
        if (targetPreset === 'legacy' || targetPreset === 'legacy_unassigned') {
          clauses.push(`(${snapExpr} IS NULL AND NOT ${anySvcPresetExpr})`);
        } else if (targetPreset === 'multi-domain') {
          clauses.push(`(${snapExpr} = 'multi-domain' OR (${snapExpr} IS NULL AND (${svcExistsExpr("'multi-domain'")} OR NOT ${anySvcPresetExpr})))`);
        } else if (filters.includeLegacy) {
          clauses.push(`(${snapExpr} = ? OR (${snapExpr} IS NULL AND (${svcExistsExpr('?')} OR NOT ${anySvcPresetExpr})))`);
          params.push(targetPreset, targetPreset);
        } else {
          clauses.push(`(${snapExpr} = ? OR (${snapExpr} IS NULL AND ${svcExistsExpr('?')}))`);
          params.push(targetPreset, targetPreset);
        }
      }

      const page = Math.max(1, Number(filters.page || 1));
      const limit = Math.min(1000, Math.max(1, Number(filters.limit || 20)));
      const offset = (page - 1) * limit;

      const countRows = await query(
        `SELECT COUNT(*) AS total FROM ${T_BOOKINGS} b WHERE ${clauses.join(' AND ')}`,
        params,
        conn
      );
      const total = Number(countRows[0]?.total || 0);

      const rows = await query(
        `SELECT b.* FROM ${T_BOOKINGS} b WHERE ${clauses.join(' AND ')} ORDER BY b.start_at DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset],
        conn
      );
      const items = await hydrateBookings(rows, conn);
      return { items, total, page, limit };
    },

    async updateBookingStatus(
      tenantId,
      bookingId,
      { fromStatus, toStatus, actorUserId = null, actorRole = null, reason = null, cancelledAt = null, cancellationReason = null },
      conn
    ) {
      await query(
        `UPDATE ${T_BOOKINGS}
         SET status = ?,
             cancelled_at = COALESCE(?, cancelled_at),
             cancellation_reason = COALESCE(?, cancellation_reason),
             approved_by = COALESCE(?, approved_by),
             approved_at = COALESCE(?, approved_at),
             rejected_reason = COALESCE(?, rejected_reason)
         WHERE id = ? AND tenant_id = ?`,
        [
          toStatus,
          cancelledAt ? toMysqlDatetime(cancelledAt) : null,
          cancellationReason,
          fromStatus === 'pending_approval' && toStatus === 'confirmed' ? actorUserId : null,
          fromStatus === 'pending_approval' && toStatus === 'confirmed' ? toMysqlDatetime(new Date()) : null,
          toStatus === 'rejected' ? reason : null,
          bookingId,
          tenantId,
        ],
        conn
      );
      if (toStatus === 'cancelled' || toStatus === 'rejected' || toStatus === 'no_show' || toStatus === 'completed') {
        const itemStatus = toStatus === 'rejected' ? 'cancelled' : toStatus;
        await query(`UPDATE ${T_ITEMS} SET status = ? WHERE booking_id = ? AND status != 'cancelled'`, [itemStatus, bookingId], conn);
      }
      await query(
        `INSERT INTO ${T_HIST} (booking_id, from_status, to_status, actor_user_id, actor_role, reason)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [bookingId, fromStatus, toStatus, actorUserId, actorRole, reason],
        conn
      );
    },

    async updateBookingPaymentStatus(tenantId, bookingId, { paymentStatus, paidMinor, refundedMinor = null }, conn) {
      if (refundedMinor !== null && refundedMinor !== undefined) {
        await query(
          `UPDATE ${T_BOOKINGS} SET payment_status = ?, paid_minor = ?, refunded_minor = ? WHERE id = ? AND tenant_id = ?`,
          [paymentStatus, Number(paidMinor || 0), Number(refundedMinor || 0), bookingId, tenantId],
          conn
        );
      } else {
        await query(
          `UPDATE ${T_BOOKINGS} SET payment_status = ?, paid_minor = ? WHERE id = ? AND tenant_id = ?`,
          [paymentStatus, Number(paidMinor || 0), bookingId, tenantId],
          conn
        );
      }
    },

    async updateBookingItemSchedule(
      bookingItemId,
      { staffId, startAt, endAt, occupiedStartAt, occupiedEndAt, resourceIds = null },
      conn
    ) {
      await query(
        `UPDATE ${T_ITEMS}
         SET staff_id = ?, start_at = ?, end_at = ?, occupied_start_at = ?, occupied_end_at = ?
         WHERE id = ?`,
        [
          staffId ?? null,
          toMysqlDatetime(startAt),
          toMysqlDatetime(endAt),
          toMysqlDatetime(occupiedStartAt),
          toMysqlDatetime(occupiedEndAt),
          bookingItemId,
        ],
        conn
      );
      if (Array.isArray(resourceIds)) {
        await query(`DELETE FROM ${T_BRA} WHERE booking_item_id = ?`, [bookingItemId], conn);
        for (const rId of resourceIds) {
          await query(
            `INSERT INTO ${T_BRA} (booking_item_id, resource_id, quantity, occupied_start_at, occupied_end_at)
             VALUES (?, ?, 1, ?, ?)`,
            [bookingItemId, rId, toMysqlDatetime(occupiedStartAt), toMysqlDatetime(occupiedEndAt)],
            conn
          );
        }
      } else {
        await query(
          `UPDATE ${T_BRA} SET occupied_start_at = ?, occupied_end_at = ? WHERE booking_item_id = ?`,
          [toMysqlDatetime(occupiedStartAt), toMysqlDatetime(occupiedEndAt), bookingItemId],
          conn
        );
      }
    },

    async syncBookingWindowFromItems(tenantId, bookingId, { incrementReschedule = false } = {}, conn) {
      const items = await query(
        `SELECT * FROM ${T_ITEMS} WHERE booking_id = ? AND status != 'cancelled' ORDER BY start_at ASC`,
        [bookingId],
        conn
      );
      if (!items.length) return;
      const minStart = items.reduce((min, i) => (new Date(i.start_at) < new Date(min) ? i.start_at : min), items[0].start_at);
      const maxEnd = items.reduce((max, i) => (new Date(i.end_at) > new Date(max) ? i.end_at : max), items[0].end_at);
      await query(
        `UPDATE ${T_BOOKINGS}
         SET start_at = ?, end_at = ?, reschedule_count = reschedule_count + ?
         WHERE id = ? AND tenant_id = ?`,
        [toMysqlDatetime(minStart), toMysqlDatetime(maxEnd), incrementReschedule ? 1 : 0, bookingId, tenantId],
        conn
      );
    },

    async updateItemStatusAndNotes(bookingId, itemId, { status, staffNotes }, conn) {
      await query(
        `UPDATE ${T_ITEMS} SET status = COALESCE(?, status), staff_notes = COALESCE(?, staff_notes) WHERE id = ? AND booking_id = ?`,
        [status ?? null, staffNotes ?? null, itemId, bookingId],
        conn
      );
    },

    async updateItemAllocation(bookingId, itemId, patch, conn = null) {
      await query(
        `UPDATE ${T_ITEMS}
         SET payment_allocation_minor = COALESCE(?, payment_allocation_minor),
             paid_allocation_minor = COALESCE(?, paid_allocation_minor),
             refund_allocation_minor = COALESCE(?, refund_allocation_minor),
             reschedule_count = reschedule_count + ?
         WHERE id = ? AND booking_id = ?`,
        [
          patch.paymentAllocationMinor ?? null,
          patch.paidAllocationMinor ?? null,
          patch.refundAllocationMinor ?? null,
          patch.incrementReschedule ? 1 : 0,
          itemId,
          bookingId,
        ],
        conn
      );
    },

    async updateBookingFinancials(tenantId, bookingId, patch, conn = null) {
      const sets = [];
      const params = [];
      if (patch.subtotalMinor !== undefined) { sets.push('subtotal_minor = ?'); params.push(Number(patch.subtotalMinor)); }
      if (patch.discountMinor !== undefined) { sets.push('discount_minor = ?'); params.push(Number(patch.discountMinor)); }
      if (patch.taxMinor !== undefined) { sets.push('tax_minor = ?'); params.push(Number(patch.taxMinor)); }
      if (patch.feeMinor !== undefined) { sets.push('fee_minor = ?'); params.push(Number(patch.feeMinor)); }
      if (patch.tipMinor !== undefined) { sets.push('tip_minor = ?'); params.push(Number(patch.tipMinor)); }
      if (patch.totalMinor !== undefined) { sets.push('total_minor = ?'); params.push(Number(patch.totalMinor)); }
      if (patch.paidMinor !== undefined) { sets.push('paid_minor = ?'); params.push(Number(patch.paidMinor)); }
      if (patch.outstandingDueMinor !== undefined) { sets.push('outstanding_due_minor = ?'); params.push(Number(patch.outstandingDueMinor)); }
      if (patch.cancellationFeeMinor !== undefined) { sets.push('cancellation_fee_minor = ?'); params.push(Number(patch.cancellationFeeMinor)); }
      if (patch.waivedFeeMinor !== undefined) { sets.push('waived_fee_minor = ?'); params.push(Number(patch.waivedFeeMinor)); }
      if (patch.refundedMinor !== undefined) { sets.push('refunded_minor = ?'); params.push(Number(patch.refundedMinor)); }
      if (patch.refundStatus !== undefined) { sets.push('refund_status = ?'); params.push(patch.refundStatus); }
      if (patch.queueStatus !== undefined) { sets.push('queue_status = ?'); params.push(patch.queueStatus); }
      if (patch.paymentStatus !== undefined) { sets.push('payment_status = ?'); params.push(patch.paymentStatus); }
      if (patch.status !== undefined) { sets.push('status = ?'); params.push(patch.status); }
      if (!sets.length) return;
      params.push(bookingId, tenantId);
      await query(`UPDATE ${T_BOOKINGS} SET ${sets.join(', ')} WHERE id = ? AND tenant_id = ?`, params, conn);
    },

    async getIdempotencyRecord(tenantId, scope, key, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_IDEMP} WHERE tenant_id = ? AND scope = ? AND idempotency_key = ? LIMIT 1`,
        [tenantId, scope, key],
        conn
      );
      if (!rows.length) return null;
      return { ...rows[0], response_json: parseJsonCol(rows[0].response_json, {}) };
    },

    async saveIdempotencyRecord(tenantId, scope, key, requestHash, responseStatus, responseJson, ttlHours = 24, conn) {
      const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000);
      await query(
        `INSERT INTO ${T_IDEMP} (tenant_id, scope, idempotency_key, request_hash, response_status, response_json, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [tenantId, scope, key, requestHash, responseStatus, JSON.stringify(responseJson), toMysqlDatetime(expiresAt)],
        conn
      );
    },

    async saveGuestVerificationToken({ bookingId, email, tokenHash, expiresAt }, conn = null) {
      await query(
        `INSERT INTO ${T_GVT} (booking_id, email, token_hash, expires_at) VALUES (?, ?, ?, ?)`,
        [bookingId, email, tokenHash, toMysqlDatetime(expiresAt)],
        conn
      );
    },

    async findValidGuestToken(tokenHash, conn = null) {
      const rows = await query(
        `SELECT * FROM ${T_GVT} WHERE token_hash = ? AND expires_at > ? LIMIT 1`,
        [tokenHash, toMysqlDatetime(new Date())],
        conn
      );
      return rows[0] || null;
    },
  };
}
