import type { Knex } from "knex";

/**
 * Additive booking channel for admin UI badges (POS vs customer website).
 * Nullable so existing rows and older clients keep working unchanged.
 */
export async function up(knex: Knex): Promise<void> {
  const has = await knex.schema.hasColumn("appointments", "booking_source");
  if (has) return;
  await knex.schema.alterTable("appointments", (table) => {
    table.string("booking_source", 16).nullable().after("payment_method");
  });
}

export async function down(knex: Knex): Promise<void> {
  const has = await knex.schema.hasColumn("appointments", "booking_source");
  if (!has) return;
  await knex.schema.alterTable("appointments", (table) => {
    table.dropColumn("booking_source");
  });
}
