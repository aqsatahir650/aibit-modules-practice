import type { Knex } from "knex";

/**
 * Outstanding cash policy fees (reschedule / cancellation) need a collectable state.
 * Existing ledger rows are treated as already collected (historical settled events).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE appointment_payments
      ADD COLUMN collection_status VARCHAR(16) NOT NULL DEFAULT 'collected'
        AFTER meta,
      ADD COLUMN collected_at DATETIME(3) NULL
        AFTER collection_status,
      ADD COLUMN collected_via VARCHAR(32) NULL
        AFTER collected_at,
      ADD COLUMN collected_by CHAR(36) NULL
        AFTER collected_via
  `);

  await knex.raw(`
    UPDATE appointment_payments
    SET collection_status = 'collected',
        collected_at = COALESCE(collected_at, created_at)
    WHERE collection_status = 'collected'
  `);

  await knex.raw(`
    ALTER TABLE appointment_payments
      ADD CONSTRAINT chk_pay_collection_status
        CHECK (collection_status IN ('outstanding','collected','waived'))
  `);

  await knex.raw(`
    CREATE INDEX idx_pay_user_collection
      ON appointment_payments (user_id, collection_status, payment_type)
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`DROP INDEX idx_pay_user_collection ON appointment_payments`);
  await knex.raw(`
    ALTER TABLE appointment_payments
      DROP CHECK chk_pay_collection_status
  `);
  await knex.raw(`
    ALTER TABLE appointment_payments
      DROP COLUMN collected_by,
      DROP COLUMN collected_via,
      DROP COLUMN collected_at,
      DROP COLUMN collection_status
  `);
}
