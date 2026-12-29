import type { Knex } from "knex";
import { newId } from "../../common/ids.js";
import type { ReferenceService } from "../shared/reference.service.js";

export type MainBookingType = "single" | "multi_visit" | "package";

export type MainBookingRow = {
  id: string;
  reference_id: string;
  group_booking_id: string | null;
  booking_type: MainBookingType;
  salon_id: string | null;
  user_id: string | null;
  offer_id: string | null;
  manage_mode: "per_day" | "all";
};

export function labelForBookingType(type: MainBookingType | string | null | undefined): string {
  const t = String(type || "").toLowerCase();
  if (t === "package") return "Package";
  if (t === "single") return "Single";
  if (t === "multi_visit") return "Multi-visit";
  return "Booking";
}

/**
 * Parent booking for every appointment:
 * - SING-… → single-day booking (1+ APT children across reschedule history)
 * - BUN-… → Multi-visit or Package
 * Reschedule of a Single must keep the same SING (never mint a new SING per move).
 */
export class MainBookingService {
  constructor(
    private readonly db: Knex,
    private readonly references: ReferenceService
  ) {}

  /**
   * Create or reuse BUN parent for a Multi-visit / Package group.
   */
  async ensureForGroup(
    input: {
      groupBookingId: string;
      offerId?: string | null;
      salonId?: string | null;
      userId?: string | null;
      force?: boolean;
    },
    trx?: Knex | Knex.Transaction
  ): Promise<MainBookingRow | null> {
    const client = trx ?? this.db;
    const groupBookingId = String(input.groupBookingId || "").trim();
    if (!groupBookingId) return null;

    const existing = await client("main_bookings")
      .where({ group_booking_id: groupBookingId })
      .first();
    if (existing) {
      await client("appointments")
        .where({ group_booking_id: groupBookingId })
        .where((b) => {
          b.whereNull("main_id").orWhereNot("main_id", existing.id);
        })
        .update({ main_id: existing.id });
      return existing as MainBookingRow;
    }

    const offerId = input.offerId ? String(input.offerId) : null;
    const bookingType: MainBookingType = offerId ? "package" : "multi_visit";
    const manageMode = offerId ? "all" : "per_day";

    if (!offerId && !input.force) {
      const countRow = await client("appointments")
        .where({ group_booking_id: groupBookingId })
        .where((b) => {
          b.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
        })
        .count<{ c: number | string }>({ c: "*" })
        .first();
      if (Number(countRow?.c || 0) < 2) return null;
    }

    const ref = await this.references.next("booking_bundle", client as any);
    const id = newId();
    const row: MainBookingRow = {
      id,
      reference_id: ref.referenceId,
      group_booking_id: groupBookingId,
      booking_type: bookingType,
      salon_id: input.salonId ? String(input.salonId) : null,
      user_id: input.userId ? String(input.userId) : null,
      offer_id: offerId,
      manage_mode: manageMode,
    };
    try {
      await client("main_bookings").insert(row);
    } catch (err: any) {
      // Parallel day creates can race on unique(group_booking_id) — reuse winner.
      if (err?.code === "ER_DUP_ENTRY") {
        const raced = await client("main_bookings").where({ group_booking_id: groupBookingId }).first();
        if (raced) {
          await client("appointments")
            .where({ group_booking_id: groupBookingId })
            .where((b) => {
              b.whereNull("main_id").orWhereNot("main_id", raced.id);
            })
            .update({ main_id: raced.id });
          return raced as MainBookingRow;
        }
      }
      throw err;
    }
    await client("appointments")
      .where({ group_booking_id: groupBookingId })
      .update({ main_id: id });
    return row;
  }

  /**
   * Create or reuse SING parent for a single-day appointment (no group).
   * Does not mint a new SING when the appointment already has main_id.
   */
  async ensureForSingle(
    input: {
      appointmentId: string;
      salonId?: string | null;
      userId?: string | null;
    },
    trx?: Knex | Knex.Transaction
  ): Promise<MainBookingRow | null> {
    const client = trx ?? this.db;
    const appointmentId = String(input.appointmentId || "").trim();
    if (!appointmentId) return null;

    const apt = await client("appointments").where({ id: appointmentId }).first();
    if (!apt) return null;

    if (apt.group_booking_id) {
      return this.ensureForGroup(
        {
          groupBookingId: String(apt.group_booking_id),
          offerId: apt.offer_id,
          salonId: input.salonId ?? apt.salon_id,
          userId: input.userId ?? apt.user_id,
          force: true,
        },
        client
      );
    }

    if (apt.main_id) {
      const existing = await client("main_bookings").where({ id: apt.main_id }).first();
      if (existing) return existing as MainBookingRow;
    }

    // Walk reschedule lineage — reuse an ancestor's SING if any.
    const chainParent = await this.findMainIdAlongRescheduleChain(appointmentId, client);
    if (chainParent) {
      await client("appointments").where({ id: appointmentId }).update({ main_id: chainParent.id });
      return chainParent;
    }

    const ref = await this.references.next("booking_single", client as any);
    const id = newId();
    const row: MainBookingRow = {
      id,
      reference_id: ref.referenceId,
      group_booking_id: null,
      booking_type: "single",
      salon_id: input.salonId
        ? String(input.salonId)
        : apt.salon_id
          ? String(apt.salon_id)
          : null,
      user_id: input.userId
        ? String(input.userId)
        : apt.user_id
          ? String(apt.user_id)
          : null,
      offer_id: null,
      manage_mode: "per_day",
    };
    await client("main_bookings").insert(row);
    await client("appointments").where({ id: appointmentId }).update({ main_id: id });
    return row;
  }

  /**
   * Single reschedule: keep ONE SING for source + replacement (and known chain).
   * Never allocates a second SING for the new APT.
   */
  async ensureForSingleReschedule(
    input: {
      sourceAppointmentId: string;
      newAppointmentId: string;
      salonId?: string | null;
      userId?: string | null;
    },
    trx?: Knex | Knex.Transaction
  ): Promise<MainBookingRow | null> {
    const client = trx ?? this.db;
    const sourceId = String(input.sourceAppointmentId || "").trim();
    const newIdApt = String(input.newAppointmentId || "").trim();
    if (!sourceId || !newIdApt) return null;

    const source = await client("appointments").where({ id: sourceId }).first();
    const neu = await client("appointments").where({ id: newIdApt }).first();
    if (!source || !neu) return null;

    // Grouped bookings stay on BUN.
    const groupId = source.group_booking_id || neu.group_booking_id;
    if (groupId) {
      return this.ensureForGroup(
        {
          groupBookingId: String(groupId),
          offerId: source.offer_id || neu.offer_id,
          salonId: input.salonId ?? source.salon_id,
          userId: input.userId ?? source.user_id,
          force: true,
        },
        client
      );
    }

    let parent: MainBookingRow | null = null;
    const preferId = String(source.main_id || neu.main_id || "").trim();
    if (preferId) {
      parent = (await client("main_bookings").where({ id: preferId }).first()) as MainBookingRow;
    }
    if (!parent) {
      parent = await this.findMainIdAlongRescheduleChain(sourceId, client);
    }
    if (!parent) {
      parent = await this.findMainIdAlongRescheduleChain(newIdApt, client);
    }
    if (!parent) {
      // Create exactly one SING and attach the source first.
      parent = await this.ensureForSingle(
        {
          appointmentId: sourceId,
          salonId: input.salonId ?? source.salon_id,
          userId: input.userId ?? source.user_id,
        },
        client
      );
    }
    if (!parent) return null;

    // Attach source + new under the same SING.
    await client("appointments")
      .whereIn("id", [sourceId, newIdApt])
      .update({ main_id: parent.id });

    // Pull nearby chain members that still point at other SING parents / null.
    const chainIds = await this.collectRescheduleChainIds(sourceId, client);
    chainIds.add(newIdApt);
    if (chainIds.size) {
      await client("appointments")
        .whereIn("id", [...chainIds])
        .where((b) => {
          b.whereNull("main_id").orWhereNot("main_id", parent!.id);
        })
        .whereNull("group_booking_id")
        .update({ main_id: parent.id });
    }

    return parent;
  }

  /** Walk rescheduled_from_id / rescheduled_to_id for a main_id. */
  private async findMainIdAlongRescheduleChain(
    startId: string,
    client: Knex | Knex.Transaction
  ): Promise<MainBookingRow | null> {
    const seen = new Set<string>();
    let cursorId: string | null = startId;
    for (let i = 0; i < 30 && cursorId; i += 1) {
      if (seen.has(cursorId)) break;
      seen.add(cursorId);
      const row: { main_id?: string | null; rescheduled_from_id?: string | null } | undefined =
        await client("appointments").where({ id: cursorId }).first();
      if (!row) break;
      if (row.main_id) {
        const parent = await client("main_bookings").where({ id: row.main_id }).first();
        if (parent) return parent as MainBookingRow;
      }
      cursorId = row.rescheduled_from_id ? String(row.rescheduled_from_id) : null;
    }
    return null;
  }

  /** BFS collect ids linked by reschedule from/to. */
  private async collectRescheduleChainIds(
    startId: string,
    client: Knex | Knex.Transaction
  ): Promise<Set<string>> {
    const out = new Set<string>();
    const queue = [startId];
    while (queue.length && out.size < 40) {
      const id = queue.pop()!;
      if (out.has(id)) continue;
      out.add(id);
      const row = await client("appointments").where({ id }).first();
      if (!row) continue;
      for (const key of ["rescheduled_from_id", "rescheduled_to_id"] as const) {
        const next = row[key] ? String(row[key]) : "";
        if (next && !out.has(next)) queue.push(next);
      }
      // Also pull anyone pointing at this id
      const pointing = await client("appointments")
        .where((b) => {
          b.where({ rescheduled_from_id: id }).orWhere({ rescheduled_to_id: id });
        })
        .select("id");
      for (const p of pointing || []) {
        const pid = String(p.id);
        if (!out.has(pid)) queue.push(pid);
      }
    }
    return out;
  }

  async getById(id: string) {
    return this.db("main_bookings").where({ id }).first();
  }

  async getByReference(referenceId: string) {
    return this.db("main_bookings").where({ reference_id: referenceId }).first();
  }

  async getByGroupBookingId(groupBookingId: string) {
    return this.db("main_bookings")
      .where({ group_booking_id: groupBookingId })
      .first();
  }

  async listVisits(mainId: string) {
    return this.db("appointments")
      .where({ main_id: mainId })
      .where((b) => {
        b.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
      })
      .orderBy("appointment_date", "asc")
      .orderBy("start_time", "asc");
  }

  async mapByIds(ids: string[]): Promise<Map<string, MainBookingRow>> {
    const unique = [...new Set(ids.filter(Boolean))];
    const map = new Map<string, MainBookingRow>();
    if (!unique.length) return map;
    const rows = await this.db("main_bookings").whereIn("id", unique);
    for (const row of rows || []) {
      map.set(String(row.id), row as MainBookingRow);
    }
    return map;
  }

  /**
   * Attach SING (single-day) or BUN (multi-visit / package) parent for a confirmed appointment.
   * No-op while the row is still an in-flight payment hold.
   */
  async ensureForAppointment(
    appointmentId: string,
    trx?: Knex | Knex.Transaction,
  ): Promise<MainBookingRow | null> {
    const client = trx ?? this.db;
    const id = String(appointmentId || "").trim();
    if (!id) return null;
    const apt = await client("appointments").where({ id }).first();
    if (!apt) return null;
    if (Number(apt.is_payment_hold) === 1) return null;

    if (apt.group_booking_id) {
      return this.ensureForGroup(
        {
          groupBookingId: String(apt.group_booking_id),
          offerId: apt.offer_id ?? null,
          salonId: apt.salon_id ?? null,
          userId: apt.user_id ?? null,
          force: true,
        },
        client,
      );
    }

    return this.ensureForSingle(
      {
        appointmentId: id,
        salonId: apt.salon_id ?? null,
        userId: apt.user_id ?? null,
      },
      client,
    );
  }

  /**
   * Repair any confirmed/non-hold visits missing main_id (legacy card-hold confirm gap).
   * Returns how many parent links were ensured.
   */
  async backfillMissingParents(): Promise<{ groups: number; singles: number }> {
    let groups = 0;
    let singles = 0;

    const groupRows: Array<{ group_booking_id: string }> = await this.db("appointments")
      .whereNull("main_id")
      .whereNotNull("group_booking_id")
      .where((b) => {
        b.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
      })
      .groupBy("group_booking_id")
      .select("group_booking_id");

    for (const row of groupRows || []) {
      const groupId = String(row.group_booking_id || "").trim();
      if (!groupId) continue;
      const sample = await this.db("appointments").where({ group_booking_id: groupId }).first();
      const main = await this.ensureForGroup({
        groupBookingId: groupId,
        offerId: sample?.offer_id ?? null,
        salonId: sample?.salon_id ?? null,
        userId: sample?.user_id ?? null,
        force: true,
      });
      if (main) groups += 1;
    }

    const singlesRows: Array<{ id: string }> = await this.db("appointments")
      .whereNull("main_id")
      .whereNull("group_booking_id")
      .where((b) => {
        b.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
      })
      .select("id");

    for (const row of singlesRows || []) {
      const main = await this.ensureForAppointment(String(row.id));
      if (main) singles += 1;
    }

    return { groups, singles };
  }
}
