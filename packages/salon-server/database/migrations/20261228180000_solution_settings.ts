import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  const exists = await knex.schema.hasTable("solution_settings");
  if (exists) return;
  await knex.schema.createTable("solution_settings", (table) => {
    table.string("setting_key", 64).primary();
    table.text("setting_value", "longtext").notNullable();
    table.datetime("created_at", { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    table.datetime("updated_at", { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("solution_settings");
}
