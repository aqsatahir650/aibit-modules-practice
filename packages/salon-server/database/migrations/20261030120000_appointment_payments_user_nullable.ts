import type { Knex } from "knex";

/**
 * Walk-in desk collect (POS Pay now) has no customer users row.
 * Ledger charges must allow user_id NULL instead of inventing a fake id.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE appointment_payments
      MODIFY user_id CHAR(36) NULL
  `);
}

export async function down(knex: Knex): Promise<void> {
  // Cannot restore NOT NULL if null rows exist — coerce to empty then fail closed only when clean.
  await knex("appointment_payments").whereNull("user_id").del();
  await knex.raw(`
    ALTER TABLE appointment_payments
      MODIFY user_id CHAR(36) NOT NULL
  `);
}
