import type { Knex } from "knex";
import { parsePagination } from "../../common/pagination.js";
import { normalizeAppointmentStatus } from "../../common/time.js";

export type LedgerActor = { role: string; userId: string };

const TERMINAL = ["cancelled", "completed", "no_show", "missed"];

function text(value: unknown): string {
  return String(value ?? "").trim();
}

function hideHolds(q: Knex.QueryBuilder) {
  q.where((builder) => {
    builder.whereNull("cancellation_reason").orWhereNotIn("cancellation_reason", ["payment_abandoned", "hold_expired"]);
  });
  q.where((builder) => {
    builder.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
  });
}

/** Shared appointment filters. Existing callers stay unchanged when optional keys are absent. */
export function applyAppointmentListFilters(
  q: Knex.QueryBuilder,
  actor: LedgerActor,
  query: Record<string, unknown>,
  salonScope: string | null,
) {
  if (actor.role === "customer") q.where({ user_id: actor.userId });
  else if (salonScope) q.where({ salon_id: salonScope });
  if (query.userId) q.andWhere({ user_id: String(query.userId) });
  if (query.professionalId) q.andWhere({ professional_id: String(query.professionalId) });
  if (query.status) {
    const rawStatus = String(query.status);
    if (rawStatus.includes(",")) {
      const statuses = rawStatus
        .split(",")
        .map((s) => normalizeAppointmentStatus(s.trim()))
        .filter(Boolean);
      q.whereIn("status", statuses);
    } else {
      q.andWhere({ status: normalizeAppointmentStatus(rawStatus) });
    }
  }
  if (query.from) q.andWhere("appointment_date", ">=", String(query.from).slice(0, 10));
  if (query.to) q.andWhere("appointment_date", "<=", String(query.to).slice(0, 10));
  if (query.groupBookingId) q.andWhere({ group_booking_id: String(query.groupBookingId) });
  if (query.groupBookingIds) {
    const ids = String(query.groupBookingIds)
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
      .slice(0, 200);
    if (ids.length) q.whereIn("group_booking_id", ids);
  }
  if (String(query.includePaymentHolds || "") !== "1") hideHolds(q);

  const view = text(query.view).toLowerCase();
  const today = text(query.today).slice(0, 10) || new Date().toISOString().slice(0, 10);
  if (view === "today") {
    q.andWhere("appointment_date", today).whereNotIn("status", TERMINAL);
  } else if (view === "upcoming") {
    q.andWhere("appointment_date", ">", today).whereNotIn("status", TERMINAL);
  } else if (view === "past") {
    q.andWhere((builder) => {
      builder.where("appointment_date", "<", today).orWhere((inner) => {
        inner.where("appointment_date", "<=", today).whereIn("status", TERMINAL);
      });
    });
  } else if (view === "needs_status") {
    const nowClock = text(query.nowTime) || new Date().toISOString().slice(11, 19);
    q.whereIn("status", ["confirmed", "pending"]);
    q.where((builder) => {
      builder.whereNull("rescheduled_to_id").orWhere("rescheduled_to_id", "");
    });
    q.where((builder) => {
      builder.whereNull("cancellation_reason").orWhereNot("cancellation_reason", "rescheduled");
    });
    q.andWhere((builder) => {
      builder.where("appointment_date", "<", today).orWhere((inner) => {
        inner
          .where("appointment_date", today)
          .andWhereRaw("COALESCE(NULLIF(end_time,''), NULLIF(start_time,''), '00:00:00') <= ?", [nowClock]);
      });
    });
  }

  const typeFilter = text(query.typeFilter).toLowerCase();
  if (typeFilter === "packages") {
    q.whereNotNull("offer_id").whereNotNull("group_booking_id");
  } else if (typeFilter === "services") {
    q.andWhere((builder) => {
      builder.whereNull("offer_id").orWhereNull("group_booking_id");
    });
  }

  const bookedBy = text(query.bookedBy).toLowerCase();
  if (bookedBy === "pos" || bookedBy === "customer" || bookedBy === "admin") {
    q.andWhereRaw("LOWER(COALESCE(booking_source, '')) = ?", [bookedBy]);
  }

  applyPaymentFilter(q, text(query.paymentFilter).toLowerCase());
  applySearch(q, text(query.q));
  return q;
}

function applyPaymentFilter(q: Knex.QueryBuilder, paymentFilter: string) {
  if (!paymentFilter || paymentFilter === "all") return;
  const method = "LOWER(COALESCE(payment_method, 'cash'))";
  const pay = "LOWER(COALESCE(payment_status, ''))";
  if (paymentFilter === "pending" || paymentFilter === "unpaid") {
    q.andWhereRaw(
      `(
        (${method} = 'cash' AND status IN ('confirmed','pending','completed') AND ${pay} <> 'paid')
        OR (${method} <> 'cash' AND status IN ('confirmed','pending','completed') AND ${pay} NOT IN ('paid','refunded','partial'))
      )`,
    );
    return;
  }
  if (paymentFilter === "collected" || paymentFilter === "paid") {
    q.andWhereRaw(`${pay} = 'paid'`);
    return;
  }
  if (paymentFilter === "refunded") {
    q.andWhereRaw(`${pay} IN ('refunded','partial')`);
    return;
  }
  if (paymentFilter === "voided") {
    q.andWhereRaw(
      `(
        status IN ('cancelled','no_show','missed')
        AND ${pay} NOT IN ('paid','refunded','partial','collected')
      )`,
    );
  }
}

function applySearch(q: Knex.QueryBuilder, raw: string) {
  if (!raw) return;
  const clean = raw.replace(/[%_]/g, "").trim().replace(/\s+/g, " ");
  if (!clean) return;
  const term = `%${clean}%`;
  // "APT2026120014" / "apt 202612 0014" should still hit "APT-202612-0014".
  const compact = clean.replace(/[^A-Za-z0-9]/g, "");
  const compactTerm = compact.length >= 3 ? `%${compact}%` : null;
  const compactRef = (column: string) => `REPLACE(REPLACE(${column}, '-', ''), ' ', '') LIKE ?`;
  q.andWhere((builder) => {
    builder
      .where("reference_id", "like", term)
      .orWhere("payment_reference_id", "like", term)
      .orWhere("id", "like", `${clean}%`)
      .orWhere("appointment_date", "like", term)
      .orWhereExists(function mainBooking() {
        this.select(1)
          .from("main_bookings")
          .whereRaw("main_bookings.id = appointments.main_id")
          .andWhere((ref) => {
            ref.where("main_bookings.reference_id", "like", term);
            if (compactTerm) ref.orWhereRaw(compactRef("main_bookings.reference_id"), [compactTerm]);
          });
      })
      .orWhereExists(function profiles() {
        this.select(1)
          .from("profiles")
          .whereRaw("(profiles.id = appointments.user_id OR profiles.id = appointments.profile_id)")
          .andWhere((name) => {
            name
              .where("profiles.first_name", "like", term)
              .orWhere("profiles.last_name", "like", term)
              .orWhereRaw("CONCAT_WS(' ', profiles.first_name, profiles.last_name) LIKE ?", [term])
              .orWhere("profiles.email", "like", term)
              .orWhere("profiles.mobile", "like", term)
              .orWhere("profiles.reference_id", "like", term);
          });
      })
      .orWhereRaw("CAST(walkin_contact AS CHAR) LIKE ?", [term])
      .orWhereRaw("CAST(services AS CHAR) LIKE ?", [term])
      .orWhereExists(function pros() {
        this.select(1)
          .from("professionals")
          .whereRaw("professionals.id = appointments.professional_id")
          .andWhere("professionals.name", "like", term);
      });
    if (compactTerm) {
      builder
        .orWhereRaw(compactRef("reference_id"), [compactTerm])
        .orWhereRaw(compactRef("payment_reference_id"), [compactTerm]);
    }
  });
}

function blockKeySql() {
  return `CASE
    WHEN appointments.group_booking_id IS NOT NULL AND appointments.group_booking_id <> ''
      AND (
        appointments.offer_id IS NOT NULL
        OR (
          SELECT COUNT(*) FROM appointments sib
          WHERE sib.group_booking_id = appointments.group_booking_id
        ) >= 2
      )
    THEN appointments.group_booking_id
    ELSE appointments.id
  END`;
}

function orderClause(query: Record<string, unknown>) {
  const sort = text(query.sort).toLowerCase() || "date";
  const dir = text(query.sortDir).toLowerCase() === "asc" ? "asc" : "desc";
  if (sort === "createdat" || sort === "latest") return { column: "created_at", dir: dir as "asc" | "desc" };
  if (sort === "amount") return { column: "total_amount", dir: dir as "asc" | "desc" };
  if (sort === "status") return { column: "status", dir: dir as "asc" | "desc" };
  if (sort === "appointmentid") return { column: "reference_id", dir: dir as "asc" | "desc" };
  if (sort === "paymentstatus") return { column: "payment_status", dir: dir as "asc" | "desc" };
  return { column: "appointment_date", dir: dir as "asc" | "desc" };
}

export async function listAdminLedger(
  db: Knex,
  actor: LedgerActor,
  query: Record<string, unknown>,
  salonScope: string | null,
  decorate: (rows: Array<Record<string, unknown>>) => Promise<Array<Record<string, unknown>>>,
) {
  const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? 10) || 10));
  const page = Math.max(1, Number(query.page ?? 1) || 1);
  const offset = (page - 1) * pageSize;
  const base = applyAppointmentListFilters(db("appointments"), actor, query, salonScope);
  const blockExpr = blockKeySql();

  const totalRow = await base
    .clone()
    .countDistinct({ c: db.raw(blockExpr) })
    .first();
  const total = Number((totalRow as { c?: number | string } | undefined)?.c ?? 0);

  const order = orderClause(query);
  // Derived table keeps ONLY_FULL_GROUP_BY happy: group and order on the block alias.
  const scopedBlocks = base.clone().select("appointments.*").select(db.raw(`${blockExpr} as block_key`));
  const keyRows = await db
    .from(scopedBlocks.as("ledger_rows"))
    .select("block_key")
    .groupBy("block_key")
    .orderByRaw(`MAX(\`${order.column}\`) ${order.dir}`)
    .orderByRaw(`MAX(start_time) ${order.dir}`)
    .limit(pageSize)
    .offset(offset);

  const keys = (keyRows as Array<{ block_key?: string }>).map((row) => String(row.block_key || "")).filter(Boolean);
  if (!keys.length) {
    return { items: [], page, pageSize, total, blockCount: total };
  }

  const rows = await db("appointments")
    .where((builder) => {
      builder.whereIn("id", keys).orWhereIn("group_booking_id", keys);
    })
    .orderBy("appointment_date", order.dir)
    .orderBy("start_time", order.dir);

  const scoped = salonScope
    ? rows.filter((row) => !row.salon_id || String(row.salon_id) === salonScope)
    : rows;

  return {
    items: await decorate(scoped as Array<Record<string, unknown>>),
    page,
    pageSize,
    total,
    blockCount: total,
  };
}

export function ledgerPageSize(query: Record<string, unknown>) {
  return parsePagination({ ...query, pageSize: Math.min(50, Number(query.pageSize ?? 10) || 10) });
}
