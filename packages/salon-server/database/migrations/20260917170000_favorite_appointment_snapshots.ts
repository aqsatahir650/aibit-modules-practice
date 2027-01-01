import type { Knex } from "knex";

/**
 * Allow favoriting a booking template before the appointment exists:
 * - appointment_id becomes nullable
 * - appointment_data stores the review-screen snapshot (services, pro, date, time)
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE user_favorite_appointments
      DROP FOREIGN KEY fk_fav_appt_appt
  `).catch(() => undefined);

  await knex.raw(`
    ALTER TABLE user_favorite_appointments
      DROP INDEX uq_fav_appt_user
  `).catch(() => undefined);

  await knex.raw(`
    ALTER TABLE user_favorite_appointments
      MODIFY appointment_id CHAR(36) NULL
  `);

  const hasDataCol = await knex.schema.hasColumn("user_favorite_appointments", "appointment_data");
  if (!hasDataCol) {
    await knex.raw(`
      ALTER TABLE user_favorite_appointments
        ADD COLUMN appointment_data JSON NULL AFTER appointment_id
    `);
  }

  await knex.raw(`
    ALTER TABLE user_favorite_appointments
      ADD CONSTRAINT fk_fav_appt_appt
        FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE
  `).catch(() => undefined);

  await knex.raw(`
    ALTER TABLE user_favorite_appointments
      ADD UNIQUE KEY uq_fav_appt_user (user_id, appointment_id)
  `).catch(() => undefined);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    DELETE FROM user_favorite_appointments WHERE appointment_id IS NULL
  `);

  await knex.raw(`
    ALTER TABLE user_favorite_appointments
      DROP FOREIGN KEY fk_fav_appt_appt
  `).catch(() => undefined);

  await knex.raw(`
    ALTER TABLE user_favorite_appointments
      DROP INDEX uq_fav_appt_user
  `).catch(() => undefined);

  const hasDataCol = await knex.schema.hasColumn("user_favorite_appointments", "appointment_data");
  if (hasDataCol) {
    await knex.raw(`
      ALTER TABLE user_favorite_appointments
        DROP COLUMN appointment_data
    `);
  }

  await knex.raw(`
    ALTER TABLE user_favorite_appointments
      MODIFY appointment_id CHAR(36) NOT NULL
  `);

  await knex.raw(`
    ALTER TABLE user_favorite_appointments
      ADD CONSTRAINT fk_fav_appt_appt
        FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE
  `);

  await knex.raw(`
    ALTER TABLE user_favorite_appointments
      ADD UNIQUE KEY uq_fav_appt_user (user_id, appointment_id)
  `);
}
