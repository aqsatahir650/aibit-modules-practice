import type { Knex } from "knex";

/**
 * Optional email-only customization for Insights promotional campaigns.
 * Non-email channels ignore this column; existing drafts remain valid with NULL.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE insight_campaigns
      ADD COLUMN email_customization JSON NULL AFTER message
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    ALTER TABLE insight_campaigns
      DROP COLUMN email_customization
  `);
}
