import type { Knex } from "knex";

/** Global brand theme — single row for all branches (not salon-scoped). */
export async function up(knex: Knex): Promise<void> {
  const exists = await knex.schema.hasTable("app_theme");
  if (exists) return;

  await knex.raw(`
    CREATE TABLE app_theme (
      id CHAR(36) NOT NULL PRIMARY KEY,
      mode ENUM('default', 'custom') NOT NULL DEFAULT 'default',
      colors JSON NULL,
      updated_by CHAR(36) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_app_theme_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  await knex("app_theme").insert({
    id: "00000000-0000-4000-8000-000000000001",
    mode: "default",
    colors: null,
    updated_by: null,
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("app_theme");
}
