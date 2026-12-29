import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  const hasColumn = await knex.schema.hasColumn("salons", "social_links");
  if (hasColumn) return;
  await knex.schema.alterTable("salons", (table) => {
    table.json("social_links").nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  const hasColumn = await knex.schema.hasColumn("salons", "social_links");
  if (!hasColumn) return;
  await knex.schema.alterTable("salons", (table) => {
    table.dropColumn("social_links");
  });
}
