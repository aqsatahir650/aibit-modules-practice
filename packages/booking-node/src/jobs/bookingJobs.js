import { BOOKING_EVENTS } from '../core/events/eventBus.js';

/**
 * Configurable, idempotent, explicitly started scheduled jobs.
 * Never auto-started on module import.
 */
export function createBookingJobs({ db, featureRegistry, eventBus, adapters = {} }) {
  async function expirePendingBookings({ tenantId = 'default' } = {}) {
    if (!featureRegistry.isEnabled('automatedWorkflows')) {
      return { skipped: true, reason: 'automatedWorkflows disabled' };
    }

    const startedAt = new Date();
    const expired = await db.withTransaction(async (tx) => {
      const [rows] = await tx.query(
        `SELECT id, booking_reference FROM booking_reservations
         WHERE tenant_id = ? AND status = 'pending' AND pending_expires_at IS NOT NULL AND pending_expires_at <= UTC_TIMESTAMP()
         LIMIT 50 FOR UPDATE`,
        [tenantId]
      );
      if (!rows.length) return [];

      const ids = rows.map((r) => r.id);
      await tx.query(
        `UPDATE booking_reservations SET status = 'cancelled', cancellation_reason = 'Pending approval hold expired', cancelled_at = UTC_TIMESTAMP()
         WHERE id IN (?) AND status = 'pending'`,
        [ids]
      );
      for (const r of rows) {
        await tx.query(
          `INSERT INTO booking_status_history (tenant_id, booking_id, previous_status, new_status, reason, actor_id, actor_role)
           VALUES (?, ?, 'pending', 'cancelled', 'Pending approval hold expired', 'job:expirePendingBookings', 'system')`,
          [tenantId, r.id]
        );
      }
      return rows;
    });

    await db.query(
      `INSERT INTO booking_job_executions (job_name, lock_key, status, processed_count, details_json, started_at, finished_at)
       VALUES ('expirePendingBookings', ?, 'completed', ?, ?, ?, UTC_TIMESTAMP())`,
      [tenantId, expired.length, JSON.stringify({ ids: expired.map((e) => e.id) }), startedAt]
    );

    for (const r of expired) {
      await eventBus.emitAfterCommit(BOOKING_EVENTS.CANCELLED, {
        bookingId: r.id,
        bookingReference: r.booking_reference,
        reason: 'Pending hold expired',
      });
    }

    return { processed: expired.length };
  }

  async function processEventOutbox({ batchSize = 25 } = {}) {
    if (!featureRegistry.isEnabled('automatedWorkflows')) {
      return { skipped: true, reason: 'automatedWorkflows disabled' };
    }

    const processed = await db.withTransaction(async (tx) => {
      const [rows] = await tx.query(
        `SELECT * FROM booking_event_outbox
         WHERE status = 'pending' AND available_at <= UTC_TIMESTAMP() AND attempts < 5
         ORDER BY id ASC LIMIT ? FOR UPDATE`,
        [Number(batchSize)]
      );
      let count = 0;
      for (const row of rows) {
        try {
          if (typeof adapters.onOutboxDeliver === 'function') {
            const payload = typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json;
            await adapters.onOutboxDeliver(row.event_name, payload);
          }
          await tx.query(
            `UPDATE booking_event_outbox SET status = 'delivered', processed_at = UTC_TIMESTAMP(), attempts = attempts + 1 WHERE id = ?`,
            [row.id]
          );
          count += 1;
        } catch (err) {
          await tx.query(
            `UPDATE booking_event_outbox SET attempts = attempts + 1, last_error = ?,
              available_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL (attempts + 1) * 60 SECOND)
             WHERE id = ?`,
            [String(err?.message || 'Delivery failed').slice(0, 500), row.id]
          );
        }
      }
      return count;
    });

    return { processed };
  }

  return {
    expirePendingBookings,
    processEventOutbox,
  };
}
