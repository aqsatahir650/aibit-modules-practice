import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  const exists = await knex.schema.hasTable("app_theme_presets");
  if (exists) return;

  await knex.schema.createTable("app_theme_presets", (table) => {
    table.string("id", 36).primary();
    table.string("name", 100).notNullable();
    table.json("colors").notNullable();
    table.string("created_by", 36).nullable();
    table.timestamps(true, true);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("app_theme_presets");
}
