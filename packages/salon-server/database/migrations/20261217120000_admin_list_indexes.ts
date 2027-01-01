import type { Knex } from "knex";

async function addIndex(knex: Knex, table: string, name: string, columns: string) {
  const exists = await knex.raw(
    `SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1`,
    [table, name],
  );
  const rows = Array.isArray(exists) ? exists[0] : exists;
  if (Array.isArray(rows) && rows.length) return;
  await knex.raw(`ALTER TABLE \`${table}\` ADD INDEX \`${name}\` (${columns})`);
}

export async function up(knex: Knex): Promise<void> {
  await addIndex(knex, "profiles", "idx_profiles_role_status_created", "`role`, `account_status`, `created_at`");
  await addIndex(knex, "profiles", "idx_profiles_email", "`email`");
  await addIndex(knex, "profiles", "idx_profiles_mobile", "`mobile`");
  await addIndex(knex, "appointments", "idx_appt_salon_created", "`salon_id`, `created_at`");
  await addIndex(knex, "support_requests", "idx_support_salon_status_created", "`salon_id`, `status`, `created_at`");
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE `profiles` DROP INDEX `idx_profiles_role_status_created`").catch(() => undefined);
  await knex.raw("ALTER TABLE `profiles` DROP INDEX `idx_profiles_email`").catch(() => undefined);
  await knex.raw("ALTER TABLE `profiles` DROP INDEX `idx_profiles_mobile`").catch(() => undefined);
  await knex.raw("ALTER TABLE `appointments` DROP INDEX `idx_appt_salon_created`").catch(() => undefined);
  await knex.raw("ALTER TABLE `support_requests` DROP INDEX `idx_support_salon_status_created`").catch(() => undefined);
}
