import type { Knex } from "knex";

type RevenueRow = {
  id: string;
  salon_id?: string | null;
  status?: string | null;
  payment_status?: string | null;
  payment_method?: string | null;
  total_amount?: number | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
  appointment_date?: string | null;
  professional_id?: string | null;
  user_id?: string | null;
  profile_id?: string | null;
  services?: unknown;
};

function money(value: unknown) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

function isRescheduleSource(row: RevenueRow) {
  if (row.rescheduled_to_id) return true;
  return String(row.status || "").toLowerCase() === "cancelled" && String(row.cancellation_reason || "").toLowerCase() === "rescheduled";
}

function paymentState(row: RevenueRow) {
  const status = String(row.status || "").toLowerCase();
  const pay = String(row.payment_status || "").toLowerCase();
  const method = String(row.payment_method || "cash").toLowerCase();
  if (method === "cash") {
    if (status === "cancelled") return pay === "paid" ? "COLLECTED" : "VOIDED";
    if (status === "missed" || status === "no_show") return "NO_PAYMENT_REQUIRED";
    if (pay === "paid") return "COLLECTED";
    return "NOT_COLLECTED";
  }
  if (status === "cancelled" || status === "missed" || status === "no_show") {
    if (pay === "partial") return "PARTIALLY_REFUNDED";
    if (pay === "paid") return "COLLECTED";
    return "REFUNDED";
  }
  if (pay === "refunded") return "REFUNDED";
  if (pay === "partial") return "PARTIALLY_REFUNDED";
  return "COLLECTED";
}

function revenueOf(row: RevenueRow, charged: number, refunded: number) {
  if (isRescheduleSource(row)) return 0;
  const state = paymentState(row);
  if (state === "COLLECTED" || state === "PARTIALLY_REFUNDED") {
    if (charged > 0) return Math.max(0, charged - refunded);
    return Math.max(0, money(row.total_amount));
  }
  if (state === "REFUNDED" && charged > 0 && refunded > 0 && refunded < charged) {
    return Math.max(0, charged - refunded);
  }
  return 0;
}

function refundOf(row: RevenueRow, charged: number, refunded: number) {
  if (isRescheduleSource(row)) return 0;
  const state = paymentState(row);
  if (state !== "REFUNDED" && state !== "PARTIALLY_REFUNDED") return 0;
  if (refunded > 0) return refunded;
  if (charged > 0) return charged;
  return money(row.total_amount);
}

function parseServices(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function scopedAppointments(db: Knex, salonId: string | null, from?: string | null, to?: string | null) {
  let q = db("appointments");
  if (salonId) q = q.where({ salon_id: salonId });
  if (from) q = q.andWhere("appointment_date", ">=", from);
  if (to) q = q.andWhere("appointment_date", "<=", to);
  q = q.where((builder) => {
    builder.whereNull("cancellation_reason").orWhereNotIn("cancellation_reason", ["payment_abandoned", "hold_expired"]);
  });
  q = q.where((builder) => {
    builder.where("is_payment_hold", 0).orWhereNull("is_payment_hold");
  });
  return q;
}

async function paymentTotals(db: Knex, ids: string[]) {
  const map = new Map<string, { charged: number; refunded: number }>();
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    if (!chunk.length) continue;
    const rows = await db("appointment_payments").whereIn("appointment_id", chunk).select("appointment_id", "direction", "payment_type", "amount_usd");
    for (const row of rows) {
      const id = String(row.appointment_id);
      const current = map.get(id) || { charged: 0, refunded: 0 };
      const amount = money(row.amount_usd);
      if (row.direction === "refund") current.refunded += amount;
      else if (row.direction === "charge") current.charged += amount;
      map.set(id, current);
    }
  }
  return map;
}

async function loadWindow(db: Knex, salonId: string | null, from?: string | null, to?: string | null) {
  const rows: RevenueRow[] = [];
  let offset = 0;
  const pageSize = 500;
  for (;;) {
    const page = await scopedAppointments(db, salonId, from, to)
      .clone()
      .select(
        "id",
        "salon_id",
        "status",
        "payment_status",
        "payment_method",
        "total_amount",
        "rescheduled_to_id",
        "cancellation_reason",
        "appointment_date",
        "professional_id",
        "user_id",
        "profile_id",
        "services",
      )
      .orderBy("appointment_date", "asc")
      .limit(pageSize)
      .offset(offset);
    rows.push(...(page as RevenueRow[]));
    if (page.length < pageSize) break;
    offset += pageSize;
    if (offset > 200000) break;
  }
  const totals = await paymentTotals(
    db,
    rows.map((row) => String(row.id)),
  );
  return { rows, totals };
}

function statusBucket(status: string | null | undefined) {
  const value = String(status || "").toLowerCase();
  if (value === "confirmed" || value === "pending") return "confirmed";
  if (value === "completed") return "completed";
  if (value === "cancelled") return "cancelled";
  if (value === "no_show" || value === "missed") return "missed";
  return null;
}

export async function dashboardOverview(
  db: Knex,
  salonId: string | null,
  query: Record<string, unknown>,
) {
  const today = String(query.today || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const monthStart = String(query.monthStart || today.slice(0, 8) + "01").slice(0, 10);
  const monthEnd = String(query.monthEnd || today).slice(0, 10);
  const revenueFrom = String(query.revenueFrom || monthStart).slice(0, 10);
  const chartFrom = String(query.chartFrom || monthStart).slice(0, 10);
  const chartTo = String(query.chartTo || today).slice(0, 10);
  const monthly = String(query.chartBucket || "") === "month";

  const month = await loadWindow(db, salonId, monthStart, monthEnd);
  const upcomingCountRow = await scopedAppointments(db, salonId, null, null)
    .clone()
    .andWhere("appointment_date", ">", today)
    .select(
      db.raw("SUM(CASE WHEN status IN ('confirmed','pending') THEN 1 ELSE 0 END) as confirmed"),
      db.raw("SUM(CASE WHEN status IN ('confirmed','pending') AND LOWER(COALESCE(payment_status, '')) = 'paid' THEN 1 ELSE 0 END) as paid"),
      db.raw("SUM(CASE WHEN status IN ('confirmed','pending') AND LOWER(COALESCE(payment_status, '')) <> 'paid' THEN 1 ELSE 0 END) as unpaid"),
      db.raw("SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled"),
    )
    .first();
  const upcomingPreview = (await scopedAppointments(db, salonId, null, null)
    .clone()
    .andWhere("appointment_date", ">", today)
    .whereIn("status", ["confirmed", "pending", "cancelled"])
    .select(
      "id",
      "status",
      "payment_status",
      "appointment_date",
      "start_time",
      "appointment_time",
      "total_amount",
      "user_id",
      "profile_id",
      "professional_id",
      "services",
      "reference_id",
      "salon_id",
      "walkin_contact",
    )
    .orderBy("appointment_date", "asc")
    .orderBy("start_time", "asc")
    .limit(12)) as Array<Record<string, unknown>>;
  const previewUserIds = [...new Set(upcomingPreview.map((row) => String(row.user_id || row.profile_id || "")).filter(Boolean))];
  const previewProIds = [...new Set(upcomingPreview.map((row) => String(row.professional_id || "")).filter(Boolean))];
  const previewProfiles = previewUserIds.length
    ? await db("profiles").whereIn("id", previewUserIds).select("id", "first_name", "last_name")
    : [];
  const previewPros = previewProIds.length
    ? await db("professionals").whereIn("id", previewProIds).select("id", "name")
    : [];
  const previewProfileById = new Map(previewProfiles.map((row) => [String(row.id), row]));
  const previewProById = new Map(previewPros.map((row) => [String(row.id), row]));

  const revenue = await loadWindow(db, salonId, revenueFrom, null);
  const chart = await loadWindow(db, salonId, chartFrom, chartTo);

  const snapshot = (rows: RevenueRow[], date?: string) => {
    const out = { confirmed: 0, completed: 0, cancelled: 0, missed: 0, total: 0 };
    for (const row of rows) {
      if (date && String(row.appointment_date || "").slice(0, 10) !== date) continue;
      out.total += 1;
      const bucket = statusBucket(row.status);
      if (bucket) out[bucket] += 1;
    }
    return out;
  };

  const upcomingSnapshot = {
    confirmed: Number((upcomingCountRow as { confirmed?: number | string } | undefined)?.confirmed || 0),
    cancelled: Number((upcomingCountRow as { cancelled?: number | string } | undefined)?.cancelled || 0),
    paid: Number((upcomingCountRow as { paid?: number | string } | undefined)?.paid || 0),
    unpaid: Number((upcomingCountRow as { unpaid?: number | string } | undefined)?.unpaid || 0),
  };
  const upcomingRows = upcomingPreview.map((row) => {
    const profile = previewProfileById.get(String(row.user_id || row.profile_id || ""));
    const professional = previewProById.get(String(row.professional_id || ""));
    return {
      ...row,
      appointment_time: row.appointment_time || row.start_time || null,
      professional_name: professional?.name || null,
      profiles: profile ? { first_name: profile.first_name ?? null, last_name: profile.last_name ?? null } : null,
    };
  });

  let totalRevenue = 0;
  let completedJobsCount = 0;
  let cancellationLoss = 0;
  let cashCancellationLoss = 0;
  const statusCounts: Record<string, number> = {};
  for (const row of revenue.rows) {
    const tx = revenue.totals.get(String(row.id)) || { charged: 0, refunded: 0 };
    const amount = revenueOf(row, tx.charged, tx.refunded);
    if (amount > 0) {
      totalRevenue += amount;
      completedJobsCount += 1;
    }
    cancellationLoss += refundOf(row, tx.charged, tx.refunded);
    const state = paymentState(row);
    if (!isRescheduleSource(row) && (state === "NO_PAYMENT_REQUIRED" || state === "VOIDED")) {
      cashCancellationLoss += money(row.total_amount);
    }
    const status = String(row.status || "unknown");
    statusCounts[status] = (statusCounts[status] || 0) + 1;
  }

  const appointmentsByDate: Record<string, { total: number; confirmed: number; completed: number; cancelled: number; missed: number }> = {};
  const revenueByDate: Record<string, number> = {};
  for (const row of chart.rows) {
    const raw = String(row.appointment_date || "").slice(0, 10);
    const key = monthly ? raw.slice(0, 7) : raw;
    if (!appointmentsByDate[key]) appointmentsByDate[key] = { total: 0, confirmed: 0, completed: 0, cancelled: 0, missed: 0 };
    appointmentsByDate[key].total += 1;
    const bucket = statusBucket(row.status);
    if (bucket) appointmentsByDate[key][bucket] += 1;
    const tx = chart.totals.get(String(row.id)) || { charged: 0, refunded: 0 };
    revenueByDate[key] = (revenueByDate[key] || 0) + revenueOf(row, tx.charged, tx.refunded);
  }

  const todaySnap = snapshot(month.rows, today);
  const monthSnap = snapshot(month.rows);

  return {
    todayBookings: todaySnap.total,
    monthBookings: monthSnap.total,
    upcomingBookings: upcomingSnapshot.confirmed,
    statusSnapshots: {
      today: { confirmed: todaySnap.confirmed, completed: todaySnap.completed, cancelled: todaySnap.cancelled, missed: todaySnap.missed },
      month: { confirmed: monthSnap.confirmed, completed: monthSnap.completed, cancelled: monthSnap.cancelled, missed: monthSnap.missed },
    },
    upcomingSnapshot,
    upcomingAppointments: upcomingRows,
    totalRevenue: Number(totalRevenue.toFixed(2)),
    completedJobsCount,
    cancellationLoss: Number(cancellationLoss.toFixed(2)),
    cashCancellationLoss: Number(cashCancellationLoss.toFixed(2)),
    statusData: Object.entries(statusCounts).map(([status, count]) => ({ status, count })),
    appointmentsByDate,
    revenueByDate,
  };
}

export async function paymentsLedgerSummary(db: Knex, salonId: string | null, from: string) {
  const { rows, totals } = await loadWindow(db, salonId, from, null);
  let totalRevenue = 0;
  let unpaidAmount = 0;
  let refundedAmount = 0;
  let paidCount = 0;
  let unpaidCount = 0;
  for (const row of rows) {
    const tx = totals.get(String(row.id)) || { charged: 0, refunded: 0 };
    const amount = revenueOf(row, tx.charged, tx.refunded);
    totalRevenue += amount;
    refundedAmount += refundOf(row, tx.charged, tx.refunded);
    const state = paymentState(row);
    if (state === "NOT_COLLECTED") {
      unpaidAmount += money(row.total_amount);
      unpaidCount += 1;
    }
    if (state === "COLLECTED") paidCount += 1;
  }
  return {
    totalRevenue: Number(totalRevenue.toFixed(2)),
    unpaidAmount: Number(unpaidAmount.toFixed(2)),
    refundedAmount: Number(refundedAmount.toFixed(2)),
    paidCount,
    unpaidCount,
    total: rows.length,
  };
}

export async function reportDetail(db: Knex, salonId: string | null, from: string, to: string) {
  const { rows, totals } = await loadWindow(db, salonId, from, to);
  const professionals = await db("professionals").modify((q) => {
    if (salonId) q.where({ salon_id: salonId });
  });
  const professionalMap = new Map<string, any>();
  for (const pro of professionals) {
    professionalMap.set(String(pro.id), {
      professional_id: pro.id,
      professional_name: pro.name,
      professional_role: pro.role,
      professional_image: pro.image_url,
      total_appointments: 0,
      completed_appointments: 0,
      cancelled_appointments: 0,
      no_shows: 0,
      total_revenue: 0,
      total_loss: 0,
    });
  }

  const customerIds = [...new Set(rows.map((row) => String(row.user_id || row.profile_id || "")).filter(Boolean))];
  const profiles = customerIds.length ? await db("profiles").whereIn("id", customerIds).select("id", "first_name", "last_name", "profile_image_url") : [];
  const profileById = new Map(profiles.map((row) => [String(row.id), row]));
  const customerMap = new Map<string, any>();
  const serviceMap = new Map<string, any>();
  const paymentMap = new Map<string, { method: string; revenue: number; appointments: number }>();

  let totalRevenue = 0;
  let cancellationLoss = 0;
  let paidAppointmentsCount = 0;

  for (const row of rows) {
    const tx = totals.get(String(row.id)) || { charged: 0, refunded: 0 };
    const revenue = revenueOf(row, tx.charged, tx.refunded);
    const loss = refundOf(row, tx.charged, tx.refunded);
    totalRevenue += revenue;
    cancellationLoss += loss;
    if (revenue > 0) paidAppointmentsCount += 1;

    const method = String(row.payment_method || "cash").toLowerCase();
    const pay = paymentMap.get(method) || { method, revenue: 0, appointments: 0 };
    pay.revenue += revenue;
    pay.appointments += 1;
    paymentMap.set(method, pay);

    const proId = String(row.professional_id || "");
    if (proId) {
      const pro = professionalMap.get(proId) || {
        professional_id: proId,
        professional_name: "Unknown",
        total_appointments: 0,
        completed_appointments: 0,
        cancelled_appointments: 0,
        no_shows: 0,
        total_revenue: 0,
        total_loss: 0,
      };
      pro.total_appointments += 1;
      const status = String(row.status || "").toLowerCase();
      if (status === "completed") pro.completed_appointments += 1;
      if (status === "cancelled") pro.cancelled_appointments += 1;
      if (status === "no_show" || status === "missed") pro.no_shows += 1;
      pro.total_revenue += revenue;
      pro.total_loss += loss;
      professionalMap.set(proId, pro);
    }

    const customerId = String(row.user_id || row.profile_id || "");
    if (customerId) {
      const profile = profileById.get(customerId);
      const current = customerMap.get(customerId) || {
        customerId,
        customerName: `${profile?.first_name || ""} ${profile?.last_name || ""}`.trim() || "Customer",
        customerImage: profile?.profile_image_url || null,
        appointments: 0,
        cancelledAppointments: 0,
        revenue: 0,
        loss: 0,
        lastVisit: null as string | null,
      };
      current.appointments += 1;
      if (String(row.status || "").toLowerCase() === "cancelled") current.cancelledAppointments += 1;
      current.revenue += revenue;
      current.loss += loss;
      const date = String(row.appointment_date || "").slice(0, 10);
      if (!current.lastVisit || date > current.lastVisit) current.lastVisit = date;
      customerMap.set(customerId, current);
    }

    for (const service of parseServices(row.services)) {
      const id = String(service.id || service.service_id || service.serviceId || service.name || "");
      if (!id) continue;
      const current = serviceMap.get(id) || {
        service_id: id,
        service_name: service.service_name || service.name || service.title || "Service",
        total_appointments: 0,
        attributed_revenue: 0,
        attributed_loss: 0,
      };
      current.total_appointments += 1;
      current.attributed_revenue += revenue;
      current.attributed_loss += loss;
      serviceMap.set(id, current);
    }
  }

  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const daysDiff = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000) || 1);

  return {
    totalRevenue: Number(totalRevenue.toFixed(2)),
    cashRevenue: Number((paymentMap.get("cash")?.revenue || 0).toFixed(2)),
    cardRevenue: Number((paymentMap.get("card")?.revenue || 0).toFixed(2)),
    averageDailyRevenue: Number((totalRevenue / daysDiff).toFixed(2)),
    averageTicketValue: paidAppointmentsCount ? Number((totalRevenue / paidAppointmentsCount).toFixed(2)) : 0,
    cancellationLoss: Number(cancellationLoss.toFixed(2)),
    professionalPerformance: [...professionalMap.values()]
      .filter((row) => Number(row.total_revenue || 0) > 0 || Number(row.total_appointments || 0) > 0)
      .sort((a, b) => Number(b.total_revenue || 0) - Number(a.total_revenue || 0)),
    servicePerformance: [...serviceMap.values()]
      .filter((row) => Number(row.attributed_revenue || 0) > 0)
      .sort((a, b) => Number(b.attributed_revenue || 0) - Number(a.attributed_revenue || 0)),
    customerRevenue: [...customerMap.values()]
      .filter((row) => Number(row.revenue || 0) > 0)
      .map((row) => ({ ...row, totalValue: Number(row.revenue || 0) + Number(row.loss || 0) }))
      .sort((a, b) => Number(b.revenue || 0) - Number(a.revenue || 0)),
    paymentMethodBreakdown: [...paymentMap.values()].sort((a, b) => b.revenue - a.revenue),
  };
}

export async function branchSummaries(db: Knex, salonIds: string[], historyStart: string, monthStart: string, monthEnd: string, prevStart: string, prevEnd: string) {
  const out: Record<string, { appointments: number; appointmentsTrendPct: number | null; staff: number; revenue: number }> = {};
  for (const salonId of salonIds) {
    const [monthCount, prevCount, staffRow] = await Promise.all([
      scopedAppointments(db, salonId, monthStart, monthEnd).clone().count({ c: "*" }).first(),
      scopedAppointments(db, salonId, prevStart, prevEnd).clone().count({ c: "*" }).first(),
      db("professionals").where({ salon_id: salonId }).count({ c: "*" }).first(),
    ]);
    const current = Number((monthCount as { c?: number })?.c || 0);
    const previous = Number((prevCount as { c?: number })?.c || 0);
    const revenue = await paymentsLedgerSummary(db, salonId, historyStart);
    out[salonId] = {
      appointments: current,
      appointmentsTrendPct: previous > 0 ? Number((((current - previous) / previous) * 100).toFixed(1)) : current > 0 ? 100 : 0,
      staff: Number((staffRow as { c?: number })?.c || 0),
      revenue: revenue.totalRevenue,
    };
  }
  return out;
}

export async function customerSummary(db: Knex, salonId: string | null) {
  let q = db("profiles").whereIn("role", ["customer", "web_customer"]);
  if (salonId) {
    q = q.andWhere((builder) => {
      builder.where("preferred_salon_id", salonId).orWhereIn("id", db("appointments").select("user_id").where({ salon_id: salonId }).whereNotNull("user_id"));
    });
  }
  const totalRow = await q.clone().count({ c: "*" }).first();
  const activeRow = await q.clone().andWhere((builder) => {
    builder.whereNull("account_status").orWhereNot("account_status", "inactive");
  }).count({ c: "*" }).first();
  const total = Number((totalRow as { c?: number } | undefined)?.c || 0);
  const active = Number((activeRow as { c?: number } | undefined)?.c || 0);
  let appointments = 0;
  {
    let countQ = db("appointments").whereIn("user_id", q.clone().select("id"));
    if (salonId) countQ = countQ.andWhere({ salon_id: salonId });
    const counted = await countQ.count({ c: "*" }).first();
    appointments = Number((counted as { c?: number })?.c || 0);
  }
  return {
    total,
    active,
    inactive: Math.max(total - active, 0),
    appointments,
  };
}
