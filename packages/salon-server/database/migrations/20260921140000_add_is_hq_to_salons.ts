import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  const hasColumn = await knex.schema.hasColumn("salons", "is_hq");
  if (!hasColumn) {
    await knex.schema.alterTable("salons", (table) => {
      table.tinyint("is_hq", 1).notNullable().defaultTo(0).after("is_active");
    });
  }

  // Ensure Lumina DHA is designated as the HQ branch by default
  await knex("salons")
    .where("id", "22222222-2222-4222-8222-222222222222")
    .update({ is_hq: 1 });
}

export async function down(knex: Knex): Promise<void> {
  const hasColumn = await knex.schema.hasColumn("salons", "is_hq");
  if (hasColumn) {
    await knex.schema.alterTable("salons", (table) => {
      table.dropColumn("is_hq");
    });
  }
}
