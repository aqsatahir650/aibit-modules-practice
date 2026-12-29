import type { Knex } from "knex";
import { randomUUID } from "crypto";

/**
 * Missed (no-show) fee policy + allow missed_fee ledger rows.
 * Default: enabled at 10% for every salon.
 *
 * Note: some MariaDB/MySQL installs already dropped chk_pay_type; expand is best-effort.
 */
export async function up(knex: Knex): Promise<void> {
  const hasTable = await knex.schema.hasTable("missed_policies");
  if (!hasTable) {
    await knex.raw(`
      CREATE TABLE missed_policies (
        id CHAR(36) NOT NULL PRIMARY KEY,
        salon_id CHAR(36) NULL,
        fee_policy_enabled TINYINT(1) NOT NULL DEFAULT 1,
        fee_percentage DECIMAL(5,2) NOT NULL DEFAULT 10.00,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        CONSTRAINT fk_missed_pol_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE CASCADE,
        UNIQUE KEY uq_missed_pol_salon (salon_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  const existing = await knex("missed_policies").select("salon_id");
  const have = new Set(
    (existing || []).map((r: { salon_id: string | null }) => String(r.salon_id || ""))
  );
  const salons = await knex("salons").select("id");
  const missing = (salons || []).filter((s: { id: string }) => !have.has(String(s.id)));
  if (missing.length) {
    await knex("missed_policies").insert(
      missing.map((s: { id: string }) => ({
        id: randomUUID(),
        salon_id: s.id,
        fee_policy_enabled: 1,
        fee_percentage: 10,
      }))
    );
  }

  // Expand payment_type check when present (optional on this DB).
  for (const dropSql of [
    "ALTER TABLE appointment_payments DROP CONSTRAINT chk_pay_type",
    "ALTER TABLE appointment_payments DROP CHECK chk_pay_type",
  ]) {
    try {
      await knex.raw(dropSql);
      break;
    } catch {
      /* constraint missing or unsupported syntax */
    }
  }
  try {
    await knex.raw(`
      ALTER TABLE appointment_payments
        ADD CONSTRAINT chk_pay_type
          CHECK (payment_type IN (
            'booking_charge',
            'reschedule_fee',
            'cancellation_fee',
            'missed_fee',
            'refund'
          ))
    `);
  } catch {
    /* already exists or checks unsupported — VARCHAR accepts missed_fee either way */
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex("appointment_payments").where({ payment_type: "missed_fee" }).del();

  for (const dropSql of [
    "ALTER TABLE appointment_payments DROP CONSTRAINT chk_pay_type",
    "ALTER TABLE appointment_payments DROP CHECK chk_pay_type",
  ]) {
    try {
      await knex.raw(dropSql);
      break;
    } catch {
      /* ignore */
    }
  }
  try {
    await knex.raw(`
      ALTER TABLE appointment_payments
        ADD CONSTRAINT chk_pay_type
          CHECK (payment_type IN (
            'booking_charge',
            'reschedule_fee',
            'cancellation_fee',
            'refund'
          ))
    `);
  } catch {
    /* ignore */
  }

  await knex.schema.dropTableIfExists("missed_policies");
}
