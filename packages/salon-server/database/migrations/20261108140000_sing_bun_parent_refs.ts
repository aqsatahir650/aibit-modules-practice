import type { Knex } from "knex";
import { randomUUID } from "node:crypto";

/**
 * Parent refs: SING-… (single-day, 1 child) and BUN-… (Multi-visit / Package).
 * Renames legacy MAIN-… → BUN-… and backfills SING parents for APT rows without main_id.
 */
export async function up(knex: Knex): Promise<void> {
  // MariaDB: DROP CONSTRAINT (not DROP CHECK). Allow booking_type=single; nullable group for SING.
  await knex.raw(`ALTER TABLE main_bookings DROP CONSTRAINT chk_main_type`).catch(() => undefined);

  await knex.raw(`
    ALTER TABLE main_bookings
      MODIFY COLUMN group_booking_id CHAR(36) NULL
  `);

  await knex.raw(`
    ALTER TABLE main_bookings
      ADD CONSTRAINT chk_main_type CHECK (booking_type IN ('single','multi_visit','package'))
  `).catch(() => undefined);

  // Rename legacy MAIN-… → BUN-… (same YYYYMM-#### suffix).
  const mains: Array<{ id: string; reference_id: string }> = await knex("main_bookings")
    .where("reference_id", "like", "MAIN-%")
    .select("id", "reference_id");

  let maxBunNumber = 0;
  const ym = (() => {
    const d = new Date();
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
  })();

  for (const row of mains || []) {
    const oldRef = String(row.reference_id || "");
    const m = oldRef.match(/^MAIN-(\d{4})(\d{2})-(\d+)$/i);
    if (!m) continue;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const num = Number(m[3]);
    const newRef = `BUN-${year}${String(month).padStart(2, "0")}-${String(num).padStart(4, "0")}`;
    const clash = await knex("main_bookings").where({ reference_id: newRef }).first();
    if (clash && String(clash.id) !== String(row.id)) continue;
    await knex("main_bookings").where({ id: row.id }).update({ reference_id: newRef });
    if (year === ym.year && month === ym.month) {
      maxBunNumber = Math.max(maxBunNumber, num);
    }
  }

  // Also scan existing BUN counters / refs for this month.
  const bunRows: Array<{ reference_id: string }> = await knex("main_bookings")
    .where("reference_id", "like", `BUN-${ym.year}${String(ym.month).padStart(2, "0")}-%`)
    .select("reference_id");
  for (const r of bunRows || []) {
    const m = String(r.reference_id).match(/-(\d+)$/);
    if (m) maxBunNumber = Math.max(maxBunNumber, Number(m[1]));
  }

  await knex.raw(
    `INSERT INTO reference_counters (scope, year, month, last_number)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE last_number = GREATEST(last_number, VALUES(last_number))`,
    ["booking_bundle", ym.year, ym.month, maxBunNumber]
  );

  // Backfill SING parent for every non-hold appointment without main_id.
  const orphans: Array<{
    id: string;
    salon_id: string | null;
    user_id: string | null;
    group_booking_id: string | null;
    offer_id: string | null;
  }> = await knex("appointments")
    .whereNull("main_id")
    .where((b) => {
      b.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
    })
    .select("id", "salon_id", "user_id", "group_booking_id", "offer_id");

  // Group orphans that share a group_booking_id → one BUN.
  const byGroup = new Map<string, typeof orphans>();
  const singles: typeof orphans = [];
  for (const apt of orphans || []) {
    const gid = apt.group_booking_id ? String(apt.group_booking_id) : "";
    if (gid) {
      if (!byGroup.has(gid)) byGroup.set(gid, []);
      byGroup.get(gid)!.push(apt);
    } else {
      singles.push(apt);
    }
  }

  let bunSeq = maxBunNumber;
  for (const [groupId, members] of byGroup) {
    const existing = await knex("main_bookings").where({ group_booking_id: groupId }).first();
    if (existing) {
      await knex("appointments")
        .where({ group_booking_id: groupId })
        .whereNull("main_id")
        .update({ main_id: existing.id });
      continue;
    }
    const offerId = members.find((m) => m.offer_id)?.offer_id || null;
    const bookingType = offerId ? "package" : "multi_visit";
    bunSeq += 1;
    const id = randomUUID();
    const referenceId = `BUN-${ym.year}${String(ym.month).padStart(2, "0")}-${String(bunSeq).padStart(4, "0")}`;
    await knex("main_bookings").insert({
      id,
      reference_id: referenceId,
      group_booking_id: groupId,
      booking_type: bookingType,
      salon_id: members[0]?.salon_id || null,
      user_id: members[0]?.user_id || null,
      offer_id: offerId,
      manage_mode: offerId ? "all" : "per_day",
    });
    await knex("appointments").where({ group_booking_id: groupId }).update({ main_id: id });
  }

  await knex.raw(
    `INSERT INTO reference_counters (scope, year, month, last_number)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE last_number = GREATEST(last_number, VALUES(last_number))`,
    ["booking_bundle", ym.year, ym.month, bunSeq]
  );

  let singSeq = 0;
  const singCounter = await knex("reference_counters")
    .where({ scope: "booking_single", year: ym.year, month: ym.month })
    .first();
  if (singCounter) singSeq = Number(singCounter.last_number || 0);

  for (const apt of singles) {
    singSeq += 1;
    const id = randomUUID();
    const referenceId = `SING-${ym.year}${String(ym.month).padStart(2, "0")}-${String(singSeq).padStart(4, "0")}`;
    await knex("main_bookings").insert({
      id,
      reference_id: referenceId,
      group_booking_id: null,
      booking_type: "single",
      salon_id: apt.salon_id || null,
      user_id: apt.user_id || null,
      offer_id: null,
      manage_mode: "per_day",
    });
    await knex("appointments").where({ id: apt.id }).update({ main_id: id });
  }

  await knex.raw(
    `INSERT INTO reference_counters (scope, year, month, last_number)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE last_number = GREATEST(last_number, VALUES(last_number))`,
    ["booking_single", ym.year, ym.month, singSeq]
  );
}

export async function down(knex: Knex): Promise<void> {
  // Best-effort: drop single parents; restore MAIN prefix for BUN rows that came from MAIN.
  await knex("appointments")
    .whereIn(
      "main_id",
      knex("main_bookings").select("id").where({ booking_type: "single" })
    )
    .update({ main_id: null });
  await knex("main_bookings").where({ booking_type: "single" }).del();

  await knex.raw(`ALTER TABLE main_bookings DROP CONSTRAINT chk_main_type`).catch(() => undefined);

  await knex.raw(`
    ALTER TABLE main_bookings
      MODIFY COLUMN group_booking_id CHAR(36) NOT NULL
  `);

  await knex.raw(`
    ALTER TABLE main_bookings
      ADD CONSTRAINT chk_main_type CHECK (booking_type IN ('multi_visit','package'))
  `).catch(() => undefined);

  await knex("reference_counters").whereIn("scope", ["booking_single", "booking_bundle"]).del();
}
