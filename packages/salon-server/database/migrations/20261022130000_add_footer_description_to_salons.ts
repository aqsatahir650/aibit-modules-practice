import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("salons", (table) => {
    table.string("footer_description", 255).nullable();
  });

  // Seed short footer copy from existing main description (first 100 chars).
  const rows = await knex("salons").select("id", "description").whereNull("footer_description");
  for (const row of rows) {
    const raw = typeof row.description === "string" ? row.description.trim() : "";
    if (!raw) continue;
    const footer = raw.length > 100 ? `${raw.slice(0, 100).trimEnd()}` : raw;
    await knex("salons").where({ id: row.id }).update({ footer_description: footer });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("salons", (table) => {
    table.dropColumn("footer_description");
  });
}
