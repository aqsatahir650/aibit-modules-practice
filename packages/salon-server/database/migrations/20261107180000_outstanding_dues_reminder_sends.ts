import type { Knex } from "knex";

/**
 * Tracks soft outstanding-dues reminder emails so we only re-send every 3 days
 * per customer per branch (salon timezone 10:00 local).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE outstanding_dues_reminder_sends (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      salon_id CHAR(36) NOT NULL,
      total_usd DECIMAL(12,2) NOT NULL DEFAULT 0,
      fee_count INT NOT NULL DEFAULT 0,
      appointment_count INT NOT NULL DEFAULT 0,
      local_send_date CHAR(10) NOT NULL,
      sent_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      meta JSON NULL,
      CONSTRAINT fk_odr_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_odr_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE CASCADE,
      KEY idx_odr_user_salon_sent (user_id, salon_id, sent_at),
      KEY idx_odr_salon_date (salon_id, local_send_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("outstanding_dues_reminder_sends");
}
