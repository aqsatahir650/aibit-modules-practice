import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  // Recreate if a prior run left an incomplete table (VARCHAR vs CHAR FK mismatch).
  await knex.schema.dropTableIfExists("branch_services");

  // Match parent id types: CHAR(36) + utf8mb4_unicode_ci (MySQL 8 FK rules).
  await knex.raw(`
    CREATE TABLE branch_services (
      id CHAR(36) COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
      salon_id CHAR(36) COLLATE utf8mb4_unicode_ci NOT NULL,
      service_id CHAR(36) COLLATE utf8mb4_unicode_ci NOT NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_branch_service (salon_id, service_id),
      CONSTRAINT fk_branch_services_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE CASCADE,
      CONSTRAINT fk_branch_services_service FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("branch_services");
}
