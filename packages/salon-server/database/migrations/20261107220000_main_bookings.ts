import type { Knex } from "knex";
import { randomUUID } from "node:crypto";

/**
 * Parent MAIN booking for Multi-visit (per_day) and Package (offer) groups.
 * Additive: keeps group_booking_id; children keep APT-… reference_id.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE main_bookings (
      id CHAR(36) NOT NULL PRIMARY KEY,
      reference_id VARCHAR(32) NOT NULL,
      group_booking_id CHAR(36) NOT NULL,
      booking_type VARCHAR(24) NOT NULL,
      salon_id CHAR(36) NULL,
      user_id CHAR(36) NULL,
      offer_id CHAR(36) NULL,
      manage_mode VARCHAR(16) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_main_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      CONSTRAINT fk_main_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_main_offer FOREIGN KEY (offer_id) REFERENCES hero_offers(id) ON DELETE SET NULL,
      CONSTRAINT chk_main_type CHECK (booking_type IN ('multi_visit','package')),
      CONSTRAINT chk_main_manage CHECK (manage_mode IN ('per_day','all')),
      UNIQUE KEY uq_main_reference (reference_id),
      UNIQUE KEY uq_main_group (group_booking_id),
      KEY idx_main_salon (salon_id),
      KEY idx_main_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const hasMainId = await knex.schema.hasColumn("appointments", "main_id");
  if (!hasMainId) {
    await knex.raw(`
      ALTER TABLE appointments
        ADD COLUMN main_id CHAR(36) NULL AFTER group_booking_id,
        ADD KEY idx_appt_main (main_id),
        ADD CONSTRAINT fk_appt_main FOREIGN KEY (main_id) REFERENCES main_bookings(id) ON DELETE SET NULL
    `);
  }

  // Backfill: every group with offer → package; groups with 2+ visits and no offer → multi_visit.
  const groups: Array<{
    group_booking_id: string;
    offer_id: string | null;
    salon_id: string | null;
    user_id: string | null;
    visit_count: number | string;
  }> = await knex("appointments")
    .whereNotNull("group_booking_id")
    .where((b) => {
      b.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
    })
    .groupBy("group_booking_id")
    .select(
      "group_booking_id",
      knex.raw("MAX(offer_id) as offer_id"),
      knex.raw("MAX(salon_id) as salon_id"),
      knex.raw("MAX(user_id) as user_id"),
      knex.raw("COUNT(*) as visit_count")
    );

  const { year, month } = (() => {
    const d = new Date();
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
  })();

  // Allocate MAIN references via counter so they stay unique with live traffic.
  let lastNumber = 0;
  const counter = await knex("reference_counters")
    .where({ scope: "main_booking", year, month })
    .first();
  if (counter) lastNumber = Number(counter.last_number || 0);

  for (const g of groups || []) {
    const groupId = String(g.group_booking_id || "").trim();
    if (!groupId) continue;
    const offerId = g.offer_id ? String(g.offer_id) : null;
    const visitCount = Number(g.visit_count || 0);
    if (!offerId && visitCount < 2) continue;

    const existing = await knex("main_bookings").where({ group_booking_id: groupId }).first();
    if (existing) {
      await knex("appointments")
        .where({ group_booking_id: groupId })
        .whereNull("main_id")
        .update({ main_id: existing.id });
      continue;
    }

    lastNumber += 1;
    const referenceId = `MAIN-${year}${String(month).padStart(2, "0")}-${String(lastNumber).padStart(4, "0")}`;
    const id = randomUUID();
    const bookingType = offerId ? "package" : "multi_visit";
    const manageMode = offerId ? "all" : "per_day";

    await knex("main_bookings").insert({
      id,
      reference_id: referenceId,
      group_booking_id: groupId,
      booking_type: bookingType,
      salon_id: g.salon_id || null,
      user_id: g.user_id || null,
      offer_id: offerId,
      manage_mode: manageMode,
    });
    await knex("appointments").where({ group_booking_id: groupId }).update({ main_id: id });
  }

  await knex.raw(
    `INSERT INTO reference_counters (scope, year, month, last_number)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE last_number = GREATEST(last_number, VALUES(last_number))`,
    ["main_booking", year, month, lastNumber]
  );
}

export async function down(knex: Knex): Promise<void> {
  const hasMainId = await knex.schema.hasColumn("appointments", "main_id");
  if (hasMainId) {
    await knex.raw(`
      ALTER TABLE appointments
        DROP FOREIGN KEY fk_appt_main,
        DROP KEY idx_appt_main,
        DROP COLUMN main_id
    `);
  }
  await knex.schema.dropTableIfExists("main_bookings");
  await knex("reference_counters").where({ scope: "main_booking" }).del();
}
