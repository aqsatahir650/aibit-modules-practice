import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("salons", (table) => {
    table.string("logo_url", 2048).nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("salons", (table) => {
    table.dropColumn("logo_url");
  });
}
