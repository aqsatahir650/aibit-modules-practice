import type { Knex } from "knex";

/**
 * Allow multiple reviews on one appointment when different professionals
 * are rated: uniqueness is (appointment_id, user_id, professional_id).
 */
export async function up(knex: Knex): Promise<void> {
  // Keep the newest row when duplicates exist under the old app-level rule.
  await knex.raw(`
    DELETE r1 FROM reviews r1
    INNER JOIN reviews r2
      ON r1.appointment_id <=> r2.appointment_id
     AND r1.user_id <=> r2.user_id
     AND r1.professional_id <=> r2.professional_id
     AND r1.id < r2.id
    WHERE r1.appointment_id IS NOT NULL
      AND r1.user_id IS NOT NULL
      AND r1.professional_id IS NOT NULL
  `);

  const [indexRows] = await knex.raw(`
    SELECT INDEX_NAME
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'reviews'
      AND INDEX_NAME = 'uq_reviews_appt_user_pro'
  `);
  const hasIndex = Array.isArray(indexRows) && indexRows.length > 0;
  if (!hasIndex) {
    await knex.raw(`
      ALTER TABLE reviews
      ADD UNIQUE KEY uq_reviews_appt_user_pro (appointment_id, user_id, professional_id)
    `);
  }
}

export async function down(knex: Knex): Promise<void> {
  const [indexRows] = await knex.raw(`
    SELECT INDEX_NAME
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'reviews'
      AND INDEX_NAME = 'uq_reviews_appt_user_pro'
  `);
  const hasIndex = Array.isArray(indexRows) && indexRows.length > 0;
  if (hasIndex) {
    await knex.raw(`ALTER TABLE reviews DROP INDEX uq_reviews_appt_user_pro`);
  }
}
