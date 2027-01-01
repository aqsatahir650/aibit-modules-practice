import type { Knex } from "knex";

/**
 * Tracks whether the user chose their own password (email register / set / change / reset)
 * vs an opaque random hash created for OAuth-only accounts.
 */
export async function up(knex: Knex): Promise<void> {
  const hasColumn = await knex.schema.hasColumn("users", "password_set_by_user");
  if (!hasColumn) {
    await knex.schema.alterTable("users", (table) => {
      table.tinyint("password_set_by_user", 1).notNullable().defaultTo(0).after("password_hash");
    });
  }

  // Baseline: treat existing accounts as having a user-chosen password (email/password UX).
  await knex("users").update({ password_set_by_user: 1 });

  // Likely OAuth-only: never went through email verification OTP and never completed a password reset.
  // Email register always inserts a verify_email token when verification is required; OAuth skips that.
  await knex.raw(`
    UPDATE users u
    SET u.password_set_by_user = 0
    WHERE NOT EXISTS (
      SELECT 1 FROM email_tokens et
      WHERE et.user_id = u.id AND et.purpose = 'verify_email'
    )
    AND NOT EXISTS (
      SELECT 1 FROM email_tokens et
      WHERE et.user_id = u.id
        AND et.purpose = 'reset_password'
        AND et.consumed_at IS NOT NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM admins a WHERE a.user_id = u.id
    )
  `);
}

export async function down(knex: Knex): Promise<void> {
  const hasColumn = await knex.schema.hasColumn("users", "password_set_by_user");
  if (hasColumn) {
    await knex.schema.alterTable("users", (table) => {
      table.dropColumn("password_set_by_user");
    });
  }
}
