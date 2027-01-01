import type { Knex } from "knex";

/**
 * Idempotency log for branch status-reminder emails
 * (after open +30m / before close −15m, once per salon per slot per local day).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE appointment_status_reminder_sends (
      id CHAR(36) NOT NULL PRIMARY KEY,
      salon_id CHAR(36) NOT NULL,
      slot VARCHAR(24) NOT NULL,
      local_send_date CHAR(10) NOT NULL,
      appointment_count INT NOT NULL DEFAULT 0,
      sent_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      meta JSON NULL,
      CONSTRAINT fk_asr_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE CASCADE,
      UNIQUE KEY uq_asr_salon_slot_date (salon_id, slot, local_send_date),
      KEY idx_asr_salon_sent (salon_id, sent_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("appointment_status_reminder_sends");
}
