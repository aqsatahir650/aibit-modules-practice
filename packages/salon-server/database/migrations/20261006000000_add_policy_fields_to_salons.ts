import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("salons", (table) => {
    table.text("privacy_policy").nullable();
    table.text("terms_of_service").nullable();
    table.text("terms_of_use").nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("salons", (table) => {
    table.dropColumn("privacy_policy");
    table.dropColumn("terms_of_service");
    table.dropColumn("terms_of_use");
  });
}
