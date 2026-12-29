import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { env } from "../../src/config/env.js";

/**
 * Security / migration hardening:
 * - Fix user_favorite_appointments to use appointment_id FK
 * - Promos + redemptions tables (replace hardcoded-only catalog)
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS promos (
      id CHAR(36) NOT NULL PRIMARY KEY,
      code VARCHAR(32) NOT NULL,
      amount_usd DECIMAL(10,2) NOT NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      max_redemptions_per_user INT NULL,
      starts_at DATETIME(3) NULL,
      ends_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_promos_code (code)
    )
  `);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS promo_redemptions (
      id CHAR(36) NOT NULL PRIMARY KEY,
      promo_id CHAR(36) NOT NULL,
      user_id CHAR(36) NOT NULL,
      appointment_id CHAR(36) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_promo_red_promo FOREIGN KEY (promo_id) REFERENCES promos(id) ON DELETE CASCADE,
      CONSTRAINT fk_promo_red_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      KEY idx_promo_red_user (user_id, promo_id)
    )
  `);

  const count = await knex("promos").count({ c: "*" }).first();
  if (Number(count?.c ?? 0) === 0) {
    await knex("promos").insert([
      { id: randomUUID(), code: "SAVE30", amount_usd: 30, is_active: 1, max_redemptions_per_user: 1 },
      { id: randomUUID(), code: "FIRST20", amount_usd: 20, is_active: 1, max_redemptions_per_user: 1 },
    ]);
  }

  const hasFav = await knex.schema.hasTable("user_favorite_appointments");
  if (hasFav) {
    const cols = await knex("information_schema.COLUMNS")
      .select("COLUMN_NAME")
      .where({ TABLE_SCHEMA: env.MYSQL_DATABASE, TABLE_NAME: "user_favorite_appointments" });
    const names = new Set(cols.map((c: { COLUMN_NAME: string }) => c.COLUMN_NAME));
    if (!names.has("appointment_id")) {
      await knex.raw(`DROP TABLE IF EXISTS user_favorite_appointments`);
      await knex.raw(`
        CREATE TABLE user_favorite_appointments (
          id CHAR(36) NOT NULL PRIMARY KEY,
          user_id CHAR(36) NOT NULL,
          appointment_id CHAR(36) NOT NULL,
          created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          CONSTRAINT fk_fav_appt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          CONSTRAINT fk_fav_appt_appt FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE,
          UNIQUE KEY uq_fav_appt_user (user_id, appointment_id)
        )
      `);
    }
  } else {
    await knex.raw(`
      CREATE TABLE user_favorite_appointments (
        id CHAR(36) NOT NULL PRIMARY KEY,
        user_id CHAR(36) NOT NULL,
        appointment_id CHAR(36) NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        CONSTRAINT fk_fav_appt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_fav_appt_appt FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE,
        UNIQUE KEY uq_fav_appt_user (user_id, appointment_id)
      )
    `);
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`DROP TABLE IF EXISTS promo_redemptions`);
  await knex.raw(`DROP TABLE IF EXISTS promos`);
}
