import type { Knex } from "knex";

/**
 * Merge Single reschedule chains under ONE SING parent.
 * Previously each APT in a reschedule lineage could have gotten its own SING-…;
 * collapse them so list shows one SING with multiple APT children.
 */
export async function up(knex: Knex): Promise<void> {
  const singles: Array<{
    id: string;
    main_id: string | null;
    rescheduled_from_id: string | null;
    rescheduled_to_id: string | null;
    status: string | null;
    created_at: string | Date | null;
  }> = await knex("appointments")
    .whereNull("group_booking_id")
    .where((b) => {
      b.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
    })
    .select(
      "id",
      "main_id",
      "rescheduled_from_id",
      "rescheduled_to_id",
      "status",
      "created_at"
    );

  if (!singles.length) return;

  const byId = new Map(singles.map((a) => [String(a.id), a]));

  // Union-find over reschedule links
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x) || x;
    if (p !== x) {
      const root = find(p);
      parent.set(x, root);
      return root;
    }
    return x;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  for (const a of singles) {
    const id = String(a.id);
    if (!parent.has(id)) parent.set(id, id);
    if (a.rescheduled_from_id && byId.has(String(a.rescheduled_from_id))) {
      union(id, String(a.rescheduled_from_id));
    }
    if (a.rescheduled_to_id && byId.has(String(a.rescheduled_to_id))) {
      union(id, String(a.rescheduled_to_id));
    }
  }

  const components = new Map<string, typeof singles>();
  for (const a of singles) {
    const root = find(String(a.id));
    if (!components.has(root)) components.set(root, []);
    components.get(root)!.push(a);
  }

  const singParents = await knex("main_bookings")
    .where({ booking_type: "single" })
    .select("id", "reference_id");
  const singById = new Map(singParents.map((p) => [String(p.id), p]));

  const emptyOrphans: string[] = [];

  for (const members of components.values()) {
    if (members.length < 2) continue; // nothing to merge

    // Prefer main_id of the "current" visit (no rescheduled_to_id), else any SING, else first.
    const current =
      members.find((m) => !m.rescheduled_to_id && String(m.status || "") !== "cancelled") ||
      members.find((m) => !m.rescheduled_to_id) ||
      members[members.length - 1];

    let canonicalMainId =
      (current?.main_id && singById.has(String(current.main_id))
        ? String(current.main_id)
        : null) ||
      members.map((m) => (m.main_id ? String(m.main_id) : "")).find((id) => id && singById.has(id)) ||
      null;

    // Prefer lowest SING- reference among candidates for stability
    const candidateIds = [
      ...new Set(
        members
          .map((m) => (m.main_id ? String(m.main_id) : ""))
          .filter((id) => id && singById.has(id))
      ),
    ];
    if (candidateIds.length > 1) {
      candidateIds.sort((a, b) => {
        const ra = String(singById.get(a)?.reference_id || "");
        const rb = String(singById.get(b)?.reference_id || "");
        return ra.localeCompare(rb);
      });
      canonicalMainId = candidateIds[0];
    }

    if (!canonicalMainId) continue;

    const memberIds = members.map((m) => String(m.id));
    await knex("appointments").whereIn("id", memberIds).update({ main_id: canonicalMainId });

    for (const cid of candidateIds) {
      if (cid === canonicalMainId) continue;
      emptyOrphans.push(cid);
    }
  }

  // Delete SING parents that no longer have any appointments
  if (emptyOrphans.length) {
    const unique = [...new Set(emptyOrphans)];
    for (const mainId of unique) {
      const still = await knex("appointments").where({ main_id: mainId }).first();
      if (!still) {
        await knex("main_bookings").where({ id: mainId, booking_type: "single" }).del();
      }
    }
  }

  // Sweep: any empty single parents left over from earlier ensure races
  const allSing = await knex("main_bookings").where({ booking_type: "single" }).select("id");
  for (const row of allSing || []) {
    const still = await knex("appointments").where({ main_id: row.id }).first();
    if (!still) {
      await knex("main_bookings").where({ id: row.id }).del();
    }
  }
}

export async function down(_knex: Knex): Promise<void> {
  // Irreversible merge — no-op
}
