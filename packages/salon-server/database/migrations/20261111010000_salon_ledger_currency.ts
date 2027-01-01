import type { Knex } from "knex";

/**
 * Stable denomination for stored salon amounts (appointments/payments/catalog digits).
 * Display `currency` may change for UI; ledger_currency should not flip with it.
 */
export async function up(knex: Knex): Promise<void> {
  const has = await knex.schema.hasColumn("salons", "ledger_currency");
  if (!has) {
    await knex.schema.alterTable("salons", (table) => {
      table.string("ledger_currency", 8).nullable().after("currency");
    });
  }
  // Initial backfill: assume current currency matches stored digits.
  // Admins who already flipped the symbol without conversion can correct ledger in Settings.
  await knex("salons")
    .whereNull("ledger_currency")
    .update({
      ledger_currency: knex.raw("UPPER(COALESCE(currency, 'USD'))"),
    });
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasColumn("salons", "ledger_currency")) {
    await knex.schema.alterTable("salons", (table) => {
      table.dropColumn("ledger_currency");
    });
  }
}
