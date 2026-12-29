import { addDays, format, parseISO } from 'date-fns';
import { api, asList, fetchAllPages } from '@/lib/api-client';
import type {
  ExistingOrder,
  PosClient,
  PosOffer,
  PosService,
  PosStaff,
  ScheduleMode,
} from '@/lib/pos/types';
import { POS_DATA, applyStaticPosCatalog, STATIC_POS_DATA } from '@/lib/pos/data';
import { clock, setBusyWindows } from '@/lib/pos/engine';
import {
  fetchServerAvailability,
  fetchServerAvailabilityWithBusy,
  slotsByProfessionalId,
} from '@/lib/server-availability';

export type PosBranch = { id: string; name: string; currency?: string | null };

export type LivePosCatalog = {
  branches: PosBranch[];
  clients: PosClient[];
  staff: PosStaff[];
  services: PosService[];
  offers: PosOffer[];
  categoryNames: Record<string, string>;
};

function splitName(full: string) {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { first: 'Guest', last: 'Client' };
  if (parts.length === 1) return { first: parts[0], last: 'Client' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

function money(n: unknown) {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
}

function timeShort(t: unknown) {
  const s = String(t || '09:00');
  return s.slice(0, 5);
}

function minsFromTime(t: string) {
  const [h, m] = timeShort(t).split(':').map(Number);
  return h * 60 + m;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Roll back partial POS creates so failed saves never leave orphan slots.
 * Package groups: cancelGroup (retry). Fallback: cancel each appointment (no fee policy).
 */
async function rollbackPosCreates(opts: {
  groupBookingId: string | null;
  createdIds: string[];
  reason: string;
}): Promise<{ ok: true } | { ok: false; detail: string }> {
  const ids = [...new Set(opts.createdIds.filter(Boolean))];
  if (!ids.length && !opts.groupBookingId) return { ok: true };

  const cancelBody = {
    reason: opts.reason,
    applyPolicy: false,
  };

  if (opts.groupBookingId) {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await api.cancelGroup(opts.groupBookingId, cancelBody);
        return { ok: true };
      } catch (err) {
        lastErr = err;
        if (attempt === 0) await sleep(350);
      }
    }
    // Group cancel failed — cancel each created visit individually
    const failed: string[] = [];
    for (const id of ids) {
      try {
        await api.cancelAppointment(id, cancelBody);
      } catch {
        failed.push(id);
      }
    }
    if (!failed.length) return { ok: true };
    const groupMsg =
      lastErr instanceof Error ? lastErr.message : 'cancelGroup failed';
    return {
      ok: false,
      detail: `Could not fully undo package group ${opts.groupBookingId} (${groupMsg}). Still open: ${failed.join(', ')}. Cancel them in Appointments.`,
    };
  }

  const failed: string[] = [];
  for (const id of ids) {
    let cancelled = false;
    for (let attempt = 0; attempt < 2 && !cancelled; attempt++) {
      try {
        await api.cancelAppointment(id, cancelBody);
        cancelled = true;
      } catch {
        if (attempt === 0) await sleep(350);
      }
    }
    if (!cancelled) failed.push(id);
  }
  if (!failed.length) return { ok: true };
  return {
    ok: false,
    detail: `Could not undo appointment(s) ${failed.join(', ')}. Cancel them in Appointments so the professional slot is freed.`,
  };
}

const EMPTY_OFFER: PosOffer = {
  id: 'none',
  name: 'No offer',
  desc: 'Standard pricing',
  type: 'none',
  value: 0,
};

/**
 * Replace every catalog slice with this salon's payload.
 * Empty arrays are intentional (branch has no clients/services) — never keep the previous branch.
 */
export function hydratePosCatalog(catalog: LivePosCatalog) {
  POS_DATA.branches = catalog.branches.slice();
  POS_DATA.clients = catalog.clients.slice();
  POS_DATA.staff = catalog.staff.map((s) => ({ ...s, branch: [...s.branch] }));
  POS_DATA.services = catalog.services.slice();
  POS_DATA.offers = catalog.offers.length ? catalog.offers.slice() : [{ ...EMPTY_OFFER }];
}

/** Wipe live slices while a branch catalog is loading so UI never shows another salon's data. */
export function resetPosCatalogShell(branches?: PosBranch[]) {
  if (branches?.length) POS_DATA.branches = branches.slice();
  POS_DATA.clients = [];
  POS_DATA.staff = [];
  POS_DATA.services = [];
  POS_DATA.offers = [{ ...EMPTY_OFFER }];
}

/**
 * Demo-only filler when there is no live salon catalog (no salon selected / API hard-fail).
 * Do not call after a successful live load — empty branch data must stay empty.
 */
export function ensurePosCatalogFilled(opts?: {
  salonId?: string;
  branches?: { id: string; name: string }[];
  /** When false (default), never inject demo rows over a live empty catalog. */
  allowDemoFill?: boolean;
}) {
  if (!opts?.allowDemoFill) return false;

  const salonId = opts?.salonId;
  if (opts?.branches?.length) {
    POS_DATA.branches = opts.branches;
  } else if (!POS_DATA.branches.length) {
    applyStaticPosCatalog(opts);
    return true;
  }

  let filled = false;
  if (!POS_DATA.services.length) {
    POS_DATA.services = STATIC_POS_DATA.services.map((s) => ({ ...s }));
    filled = true;
  }
  if (!POS_DATA.staff.length) {
    POS_DATA.staff = STATIC_POS_DATA.staff.map((s) => ({
      ...s,
      branch: salonId ? [salonId, ...s.branch] : [...s.branch],
    }));
    filled = true;
  }
  if (!POS_DATA.clients.length) {
    POS_DATA.clients = STATIC_POS_DATA.clients.map((c) => ({ ...c }));
    filled = true;
  }
  if (!POS_DATA.offers.length || (POS_DATA.offers.length === 1 && POS_DATA.offers[0].id === 'none')) {
    POS_DATA.offers = STATIC_POS_DATA.offers.map((o) => ({ ...o }));
    filled = true;
  }
  return filled;
}

function parseExcludedServiceIds(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mapCustomerToPosClient(c: Record<string, unknown>, idx = 0): PosClient | null {
  if (!c?.id) return null;
  const first = String(c.first_name || c._displayFirstName || '').trim();
  const last = String(c.last_name || c._displayLastName || '').trim();
  const name = [first, last].filter(Boolean).join(' ') || String(c.email || 'Customer');
  const accountStatus = String(c.account_status || c.status || 'active').toLowerCase();
  const isActive =
    c.is_active !== false &&
    c.is_active !== 0 &&
    accountStatus !== 'inactive' &&
    accountStatus !== 'disabled' &&
    accountStatus !== 'blocked';
  const imageUrl =
    String(c.profile_image_url || c.avatar_url || c.image_url || '').trim() || null;
  return {
    id: String(c.id),
    name,
    phone: String(c.mobile || c.phone || ''),
    email: String(c.email || ''),
    visits: Number(c.total_appointments || c.visits || 0),
    points: Number(c.loyalty_points || c.points || 0),
    membership: isActive ? 'active' : 'inactive',
    notes: String(c.notes || ''),
    last: String(c.updated_at || c.created_at || '').slice(0, 10) || `Row ${idx + 1}`,
    imageUrl,
    isActive,
  };
}

/** Server-side CRM search so POS does not need the full customer ledger in memory. */
export async function searchPosClients(salonId: string, q: string): Promise<PosClient[]> {
  const term = String(q || '').trim();
  if (!salonId || term.length < 2) return [];
  const rows = asList<Record<string, unknown>>(
    await api.customers({ page: 1, pageSize: 20, q: term, salonId }, salonId)
  );
  return rows
    .map((c, idx) => mapCustomerToPosClient(c, idx))
    .filter((c): c is PosClient => Boolean(c))
    .filter((c) => c.isActive !== false);
}

export async function loadPosCatalog(salonId: string): Promise<LivePosCatalog> {
  // includeInactive=true so POS can show inactive cards as disabled (not hide them)
  // Customers: bound the dump (search can use API q= later) so POS open stays fast.
  const [servicesRaw, prosRaw, customersRaw, offersRaw, categoriesRaw] = await Promise.all([
    api.services(salonId, true),
    api.professionals(salonId, false),
    Promise.resolve([]),
    api.offers(salonId),
    api.categories(salonId),
  ]);

  const categories = asList<{ id: string; name: string }>(categoriesRaw);
  const categoryNames: Record<string, string> = {};
  categories.forEach((c) => {
    categoryNames[c.id] = c.name;
  });

  const serviceRows = asList<Record<string, unknown>>(servicesRaw);
  const byCategoryId = new Map<string, string[]>();
  for (const s of serviceRows) {
    const catId = String(s.category_id || '');
    if (!catId) continue;
    const id = String(s.id);
    const list = byCategoryId.get(catId);
    if (list) list.push(id);
    else byCategoryId.set(catId, [id]);
  }

  const proRows = asList<Record<string, unknown>>(prosRaw).filter(
    (p) => p.is_active !== false && p.is_active !== 0
  );

  // Service IDs at least one active pro can perform (category − exclusions)
  const assignedServiceIds = new Set<string>();
  for (const p of proRows) {
    const specs = asList<{ category_id?: string; excluded_service_ids?: unknown }>(
      p.specializations || p.professional_specializations
    );
    for (const sp of specs) {
      const catId = String(sp.category_id || '');
      if (!catId) continue;
      const excluded = new Set(parseExcludedServiceIds(sp.excluded_service_ids));
      for (const serviceId of byCategoryId.get(catId) || []) {
        if (!excluded.has(serviceId)) assignedServiceIds.add(serviceId);
      }
    }
  }

  const services: PosService[] = serviceRows.map((s) => {
    const catId = String(s.category_id || '');
    const catName = categoryNames[catId] || 'General';
    const price = money(s.price ?? s.price_from ?? s.base_price);
    const id = String(s.id);
    const isActive = s.is_active !== false && s.is_active !== 0 && s.is_active !== '0';
    return {
      id,
      name: String(s.name || 'Service'),
      cat: catName,
      duration: Number(s.duration_minutes || 30),
      price,
      skills: [catName],
      isActive,
      hasPro: assignedServiceIds.has(id),
    };
  });

  const staff: PosStaff[] = proRows.map((p) => {
    const specs = asList<{ category_id?: string }>(
      p.specializations || p.professional_specializations
    );
    const skills = specs
      .map((sp) => categoryNames[String(sp.category_id || '')])
      .filter(Boolean) as string[];
    const allCats = Object.values(categoryNames);
    const imageUrl = String(p.image_url || p.profile_image_url || p.avatar_url || '').trim() || null;
    return {
      id: String(p.id),
      name: String(p.name || 'Professional'),
      skills: skills.length ? skills : allCats.length ? allCats : ['General'],
      branch: [salonId],
      imageUrl,
    };
  });

  const clients: PosClient[] = asList<Record<string, unknown>>(customersRaw)
    .map((c, idx) => mapCustomerToPosClient(c, idx))
    .filter((c): c is PosClient => Boolean(c))
    .filter((c) => c.isActive !== false);

  const offers: PosOffer[] = [
    { id: 'none', name: 'No offer', desc: 'Standard pricing', type: 'none', value: 0 },
    ...asList<Record<string, unknown>>(offersRaw)
      .filter((o) => o.is_active !== false && o.is_active !== 0)
      .map((o) => {
        const links = asList<Record<string, unknown>>(o.services).map((link) => ({
          serviceId: String(link.service_id || link.serviceId || link.id || ''),
          dayNumber: Math.max(1, Number(link.day_number ?? link.dayNumber ?? 1) || 1),
          name: link.name ? String(link.name) : undefined,
          duration: Number(link.duration_minutes ?? link.duration ?? 0) || undefined,
          price: money(link.price_from ?? link.price ?? 0) || undefined,
        })).filter((l) => l.serviceId);

        const pct = money(o.discount_percent ?? o.discount_value ?? o.value ?? 0);
        const payRaw = String(o.payment_methods || '').toLowerCase();
        const allowed = asList<string>(o.allowed_payment_methods).map((m) => String(m).toLowerCase());
        let paymentMethods: 'cash' | 'card' | 'both' = 'both';
        if (payRaw === 'cash' || payRaw === 'card' || payRaw === 'both') {
          paymentMethods = payRaw;
        } else if (allowed.length) {
          const hasCash = allowed.includes('cash');
          const hasCard = allowed.includes('card');
          paymentMethods = hasCash && hasCard ? 'both' : hasCard ? 'card' : hasCash ? 'cash' : 'both';
        }

        const pricingRaw = (o.pricing || null) as Record<string, unknown> | null;
        const pricing = pricingRaw
          ? {
              original: money(pricingRaw.original),
              discounted: money(pricingRaw.discounted),
              total: money(pricingRaw.total),
              savings: money(pricingRaw.savings ?? pricingRaw.discount),
              discountPercent: money(pricingRaw.discountPercent ?? pct),
            }
          : null;

        return {
          id: String(o.id),
          name: String(o.title || o.name || 'Offer'),
          desc: String(o.subtitle || o.description || (links.length ? 'Package' : 'Promo')),
          type: (pct > 0 ? 'percent' : 'none') as 'none' | 'percent' | 'fixed',
          value: pct,
          isPackage: links.length > 0,
          totalDays: Math.max(1, Number(o.total_days ?? o.totalDays ?? 1) || 1),
          startsAt: o.starts_at != null ? String(o.starts_at) : o.startsAt != null ? String(o.startsAt) : null,
          endsAt: o.ends_at != null ? String(o.ends_at) : o.endsAt != null ? String(o.endsAt) : null,
          paymentMethods,
          services: links,
          pricing,
        };
      }),
  ];

  return {
    branches: [],
    clients,
    staff,
    services,
    offers,
    categoryNames,
  };
}

export async function loadExistingOrders(salonId: string): Promise<ExistingOrder[]> {
  // Only open bookings from today forward — never pull full history into POS
  const today = format(new Date(), 'yyyy-MM-dd');
  const rows = await fetchAllPages<Record<string, unknown>>(
    (page, pageSize) =>
      api.appointments(
        { page, pageSize, from: today, status: 'confirmed,pending' },
        salonId
      ),
    100,
    5
  );

  return rows
    .filter((a) => !['cancelled', 'completed', 'no_show', 'missed'].includes(String(a.status || '').toLowerCase()))
    .slice(0, 80)
    .map((a) => {
      const profile = (a.profiles || a.profile || {}) as Record<string, unknown>;
      const walkin = (a.walkin_contact || a.walkin_customers || {}) as Record<string, unknown>;
      const first =
        String(profile.first_name || walkin.first_name || '').trim() ||
        String(a.customer_name || '').trim();
      const last = String(profile.last_name || walkin.last_name || '').trim();
      const name =
        [first, last].filter(Boolean).join(' ') ||
        String(walkin.name || profile.email || 'Guest client');
      const services = asList<Record<string, unknown>>(a.services);
      const lines = services
        .map((s) => ({
          serviceId: String(s.id || s.service_id || ''),
          proId: String(s.professional_id || a.professional_id || ''),
        }))
        .filter((l) => l.serviceId);

      const dateIso = String(a.appointment_date || '').slice(0, 10);
      let dateLabel = dateIso;
      try {
        if (dateIso) dateLabel = format(parseISO(dateIso), 'EEE d MMM');
      } catch {
        /* keep iso */
      }
      const today = format(new Date(), 'yyyy-MM-dd');
      if (dateIso === today) dateLabel = 'Today';
      if (dateIso === format(addDays(new Date(), 1), 'yyyy-MM-dd')) dateLabel = 'Tomorrow';

      const apptDate = dateIso
        ? parseISO(`${dateIso}T${timeShort(a.start_time || a.appointment_time)}:00`)
        : new Date();
      const hoursAway = Math.max(0, (apptDate.getTime() - Date.now()) / 36e5);

      const statusRaw = String(a.status || 'Booked');
      const statusMap: Record<string, string> = {
        confirmed: 'Confirmed',
        booked: 'Booked',
        pending: 'Booked',
        checked_in: 'Checked in',
        in_service: 'Checked in',
      };

      return {
        orderId: String(a.reference_id || a.appointment_number || a.id),
        status: statusMap[statusRaw.toLowerCase()] || statusRaw,
        branch: String(a.salon_id || salonId),
        source: a.walkin_contact || a.walkin_customers ? 'Walk-in' : 'Existing booking',
        bookingSource: a.booking_source ? String(a.booking_source) : null,
        client: {
          id: String(a.user_id || a.profile_id || walkin.id || a.id),
          name,
          phone: String(profile.mobile || walkin.phone || ''),
          email: String(profile.email || walkin.email || ''),
          visits: 0,
          points: 0,
          membership: a.user_id ? 'Customer' : 'Guest',
          notes: String(a.notes || ''),
          last: dateIso,
        },
        guest: !a.user_id,
        guestProfile: !a.user_id
          ? {
              id: String(a.id),
              type: 'guest' as const,
              name,
              phone: String(walkin.phone || ''),
              email: String(walkin.email || ''),
              createdAt: String(a.created_at || new Date().toISOString()),
            }
          : null,
        date: dateLabel,
        dateValue: dateIso,
        time: timeShort(a.start_time || a.appointment_time),
        scheduleMode: 'sequential' as ScheduleMode,
        lines,
        offer: a.offer_id && UUID_RE.test(String(a.offer_id)) ? String(a.offer_id) : 'none',
        voucher: 0,
        tip: 0,
        payment: String(a.payment_method || 'Cash').replace(/^\w/, (c) => c.toUpperCase()),
        paymentTreatment:
          String(a.payment_status) === 'paid' ? 'Pay now' : 'Pay after service',
        // Always use stored booking total — never reprice from today's catalog
        totalAmount: money(a.total_amount),
        paidAmount:
          String(a.payment_status) === 'paid'
            ? money(a.total_amount)
            : money(a.amount_paid ?? a.paid_amount ?? 0),
        createdAt: String(a.created_at || new Date().toISOString()),
        appointmentHoursAway: hoursAway,
        _backendId: String(a.id),
        _userId: a.user_id ? String(a.user_id) : null,
      } as ExistingOrder & { _backendId?: string; _userId?: string | null };
    });
}

export function buildQuickDates() {
  const today = new Date();
  return [
    { label: 'Today', value: format(today, 'yyyy-MM-dd') },
    { label: 'Tomorrow', value: format(addDays(today, 1), 'yyyy-MM-dd') },
    { label: format(addDays(today, 2), 'EEE d MMM'), value: format(addDays(today, 2), 'yyyy-MM-dd') },
    { label: format(addDays(today, 3), 'EEE d MMM'), value: format(addDays(today, 3), 'yyyy-MM-dd') },
  ];
}

/**
 * Pull real busy intervals + slots for professionals on a date.
 * Pass the longest *single* service duration (not the sum) so multi-pro
 * sequential chains are not under-generated — UI still filters with slotFeasible.
 */
export async function refreshPosAvailability(opts: {
  salonId: string;
  dateIso: string;
  professionalIds: string[];
  durationMinutes: number;
  excludeAppointmentId?: string;
  /** When false, return busy without writing engine (caller merges). Default true. */
  applyBusy?: boolean;
}) {
  if (!opts.professionalIds.length || !opts.dateIso) {
    if (opts.applyBusy !== false) setBusyWindows({});
    return { byPro: {} as Record<string, string[]>, busy: {} as Record<string, [number, number][]> };
  }

  const durationMinutes = Math.max(15, Math.round(opts.durationMinutes) || 30);

  const rows = asList<Record<string, unknown>>(
    await api.availability(opts.dateIso, opts.professionalIds, {
      durationMinutes,
      salonId: opts.salonId,
      excludeAppointmentId: opts.excludeAppointmentId,
    })
  );

  const busy: Record<string, [number, number][]> = {};
  const byPro: Record<string, string[]> = {};

  rows.forEach((row) => {
    const id = String(row.professionalId || row.professional_id || '');
    if (!id) return;
    byPro[id] = asList<string>(row.slots).map((s) => timeShort(s));
    const intervals = asList<Record<string, unknown>>(row.busy).map((b) => {
      const start = minsFromTime(String(b.start_time || b.start || '00:00'));
      const end = minsFromTime(String(b.end_time || b.end || '00:00'));
      return [start, end] as [number, number];
    });
    busy[id] = intervals;
  });

  if (opts.applyBusy !== false) setBusyWindows(busy);
  return { byPro, busy };
}

function phoneDigits(raw: unknown): string {
  return String(raw || '').replace(/\D/g, '');
}

function phonesMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  return short.length >= 7 && long.endsWith(short);
}

export type PosCustomerBusyInterval = {
  appointmentId: string | null;
  referenceId: string | null;
  salonId: string | null;
  salonName: string | null;
  start: string;
  end: string;
};

export type PosCustomerDayConflict = {
  date: string;
  referenceId: string | null;
  appointmentId: string | null;
  salonName?: string | null;
  start?: string | null;
  end?: string | null;
  message: string;
};

export type PosVisitTimeWindow = {
  start: string;
  end: string;
  startMin: number;
  endMin: number;
};

function timeHm(raw: unknown): string {
  return timeShort(raw);
}

/** Backend rangesOverlap parity: [start,end) style — touching endpoints do not conflict. */
export function posTimeRangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return minsFromTime(aStart) < minsFromTime(bEnd) && minsFromTime(bStart) < minsFromTime(aEnd);
}

/**
 * Visit wall-clock window for overlap checks (Together / By service / Multi-visit day).
 * Continuous: start + sum(durations). By service: earliest start → latest end.
 */
export function computePosVisitWindow(opts: {
  startTime?: string | null;
  lines: { serviceId: string; scheduledTime?: string | null }[];
  services: PosService[];
  perService?: boolean;
}): PosVisitTimeWindow | null {
  const lines = opts.lines || [];
  if (!lines.length) return null;

  if (opts.perService) {
    if (lines.some((l) => !l.scheduledTime)) return null;
    let startMin = Number.POSITIVE_INFINITY;
    let endMin = 0;
    for (const line of lines) {
      const svc = opts.services.find((s) => s.id === line.serviceId);
      const dur = Math.max(0, Number(svc?.duration) || 0);
      const sMin = minsFromTime(line.scheduledTime!);
      startMin = Math.min(startMin, sMin);
      endMin = Math.max(endMin, sMin + dur);
    }
    if (!Number.isFinite(startMin) || endMin <= startMin) return null;
    return {
      start: clock(startMin),
      end: clock(endMin),
      startMin,
      endMin,
    };
  }

  if (!opts.startTime) return null;
  const startMin = minsFromTime(opts.startTime);
  const total = lines.reduce((sum, line) => {
    const svc = opts.services.find((s) => s.id === line.serviceId);
    return sum + Math.max(0, Number(svc?.duration) || 0);
  }, 0);
  if (total <= 0) return null;
  const endMin = startMin + total;
  return {
    start: clock(startMin),
    end: clock(endMin),
    startMin,
    endMin,
  };
}

export function formatPosCustomerOverlapMessage(
  date: string,
  hit: PosCustomerBusyInterval
): string {
  const time =
    hit.start && hit.end
      ? ` ${timeHm(hit.start)}–${timeHm(hit.end)}`
      : hit.start
        ? ` ${timeHm(hit.start)}`
        : '';
  const salon = hit.salonName ? ` at ${hit.salonName}` : '';
  const ref = hit.referenceId ? ` (${hit.referenceId})` : '';
  return `This customer already has an overlapping appointment on ${date}${time}${salon}${ref}. Choose another time or manage that booking in Appointments (check other branches if needed).`;
}

export function findPosCustomerBusyOverlap(
  date: string,
  window: PosVisitTimeWindow | null,
  busy: PosCustomerBusyInterval[]
): PosCustomerDayConflict | null {
  if (!window || !busy.length) return null;
  const hit = busy.find((b) => posTimeRangesOverlap(window.start, window.end, b.start, b.end));
  if (!hit) return null;
  return {
    date,
    referenceId: hit.referenceId,
    appointmentId: hit.appointmentId,
    salonName: hit.salonName,
    start: hit.start,
    end: hit.end,
    message: formatPosCustomerOverlapMessage(date, hit),
  };
}

/** True when [start, start+spanMinutes) overlaps any busy window. */
export function posStartOverlapsCustomerBusy(
  startTime: string,
  spanMinutes: number,
  busy: PosCustomerBusyInterval[]
): boolean {
  if (!startTime || spanMinutes <= 0 || !busy.length) return false;
  const startMin = minsFromTime(startTime);
  const end = clock(startMin + spanMinutes);
  return busy.some((b) => posTimeRangesOverlap(startTime, end, b.start, b.end));
}

function mapBusyRow(row: Record<string, unknown>): PosCustomerBusyInterval | null {
  const start = timeHm(row.start_time || row.start || row.appointment_time);
  let end = timeHm(row.end_time || row.end || '');
  if (!start) return null;
  if (!end || end === start) {
    const duration = Math.max(0, Number(row.duration_minutes || row.durationMinutes) || 0);
    end = duration > 0 ? clock(minsFromTime(start) + duration) : start;
  }
  if (minsFromTime(end) <= minsFromTime(start)) return null;
  const appointmentId = row.appointment_id || row.appointmentId || row.id;
  const referenceId = row.reference_id || row.referenceId;
  const salonName = row.salon_name || row.salonName || row.salon_title;
  const salonId = row.salon_id || row.salonId;
  return {
    appointmentId: appointmentId ? String(appointmentId) : null,
    referenceId: referenceId ? String(referenceId) : null,
    salonId: salonId ? String(salonId) : null,
    salonName: salonName ? String(salonName) : null,
    start,
    end,
  };
}

/**
 * Customer busy windows for a date — mirrors assertNoCustomerTimeOverlap:
 * CRM = all branches; walk-in = same salon by phone/email.
 * Uses dedicated desk API (not salon-scoped appointments list).
 */
export async function fetchPosCustomerBusyIntervals(opts: {
  salonId: string;
  date: string;
  client?: PosClient | null;
  guest?: boolean;
  guestProfile?: { phone?: string; email?: string } | null;
  excludeAppointmentId?: string | null;
  /** @deprecated unused — kept for call-site compatibility */
  professionalIds?: string[];
}): Promise<PosCustomerBusyInterval[]> {
  const date = String(opts.date || '').slice(0, 10);
  if (!opts.salonId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];

  const clientId = opts.client?.id != null ? String(opts.client.id) : '';
  const isCrm = Boolean(clientId && UUID_RE.test(clientId));
  const walkinPhone = String(opts.guestProfile?.phone || opts.client?.phone || '').trim();
  const walkinEmail = String(opts.guestProfile?.email || opts.client?.email || '')
    .trim()
    .toLowerCase();
  const walkinDigits = phoneDigits(walkinPhone);

  if (!isCrm && walkinDigits.length < 7 && !walkinEmail) return [];

  try {
    const query: {
      date: string;
      salonId: string;
      customerUserId?: string;
      excludeAppointmentId?: string;
      phone?: string;
      email?: string;
    } = {
      date,
      salonId: opts.salonId,
    };
    if (opts.excludeAppointmentId) query.excludeAppointmentId = opts.excludeAppointmentId;
    if (isCrm) query.customerUserId = clientId;
    else {
      if (walkinPhone) query.phone = walkinPhone;
      if (walkinEmail) query.email = walkinEmail;
    }

    const res = (await api.customerBusy(query, opts.salonId)) as {
      intervals?: Record<string, unknown>[];
    };
    const rows = asList<Record<string, unknown>>(res?.intervals ?? res);
    return rows
      .map((row) => mapBusyRow(row))
      .filter((x): x is PosCustomerBusyInterval => Boolean(x));
  } catch {
    /* Fallback: availability includeUserBusy (CRM only) */
    try {
      if (!isCrm) return [];
      const fallbackPro =
        (opts.professionalIds || []).find((id) => UUID_RE.test(id)) ||
        POS_DATA.staff.map((p) => p.id).find((id) => UUID_RE.test(id)) ||
        null;
      if (!fallbackPro) return [];
      const { userBusy } = await fetchServerAvailabilityWithBusy({
        date,
        professionalIds: [fallbackPro],
        salonId: opts.salonId,
        durationMinutes: 30,
        excludeAppointmentId: opts.excludeAppointmentId || null,
        includeUserBusy: true,
        customerUserId: clientId,
      });
      return userBusy
        .map((row) =>
          mapBusyRow({
            ...row,
            appointment_id: row.appointment_id,
            reference_id: row.reference_id || row.referenceId,
            salon_name: row.salon_name || row.salonName,
          } as Record<string, unknown>)
        )
        .filter((x): x is PosCustomerBusyInterval => Boolean(x));
    } catch {
      return [];
    }
  }
}

/**
 * Authoritative overlap check (catalog durations — same as create).
 * Falls back to local window + busy intervals if the desk API is unavailable.
 */
export async function findPosCustomerTimeOverlap(opts: {
  salonId: string;
  date: string;
  startTime?: string | null;
  lines: { serviceId: string; scheduledTime?: string | null }[];
  services: PosService[];
  perService?: boolean;
  client?: PosClient | null;
  guest?: boolean;
  guestProfile?: { phone?: string; email?: string } | null;
  excludeAppointmentId?: string | null;
  professionalIds?: string[];
  /** Reuse a prior fetch for the same date/client (local fallback only). */
  busy?: PosCustomerBusyInterval[] | null;
}): Promise<PosCustomerDayConflict | null> {
  if (!opts.startTime && !opts.perService) return null;
  if (!opts.lines.length) return null;

  const clientId = opts.client?.id != null ? String(opts.client.id) : '';
  const isCrm = Boolean(clientId && UUID_RE.test(clientId));
  const walkinPhone = String(opts.guestProfile?.phone || opts.client?.phone || '').trim();
  const walkinEmail = String(opts.guestProfile?.email || opts.client?.email || '')
    .trim()
    .toLowerCase();

  const servicePayload = opts.lines
    .filter((l) => UUID_RE.test(l.serviceId))
    .map((l) => {
      const row: {
        id: string;
        scheduled_start_time?: string | null;
        scheduled_end_time?: string | null;
      } = { id: l.serviceId };
      if (opts.perService && l.scheduledTime) {
        const svc = opts.services.find((s) => s.id === l.serviceId);
        const start = timeShort(l.scheduledTime);
        row.scheduled_start_time = start;
        row.scheduled_end_time = clock(
          minsFromTime(start) + Math.max(0, Number(svc?.duration) || 0)
        );
      }
      return row;
    });

  if (servicePayload.length) {
    try {
      const earliest =
        opts.perService
          ? [...servicePayload]
              .map((s) => s.scheduled_start_time)
              .filter(Boolean)
              .sort()[0]
          : opts.startTime;
      if (!earliest) return null;

      const body: Record<string, unknown> = {
        salonId: opts.salonId,
        appointmentDate: opts.date,
        startTime: timeShort(earliest),
        services: servicePayload,
        excludeAppointmentId: opts.excludeAppointmentId || null,
      };
      if (isCrm) body.customerUserId = clientId;
      else {
        body.walkinContact = {
          phone: walkinPhone || null,
          email: walkinEmail || null,
        };
      }

      const res = (await api.customerOverlapCheck(body, opts.salonId)) as {
        ok?: boolean;
        message?: string | null;
        conflict?: {
          appointmentId?: string | null;
          referenceId?: string | null;
          salonName?: string | null;
          start?: string | null;
          end?: string | null;
        } | null;
      };
      if (res?.ok === false && res.message) {
        return {
          date: opts.date,
          referenceId: res.conflict?.referenceId || null,
          appointmentId: res.conflict?.appointmentId || null,
          salonName: res.conflict?.salonName || null,
          start: res.conflict?.start || null,
          end: res.conflict?.end || null,
          message: String(res.message),
        };
      }
      if (res?.ok === true) return null;
    } catch {
      /* fall through to local busy check */
    }
  }

  const window = computePosVisitWindow({
    startTime: opts.startTime,
    lines: opts.lines,
    services: opts.services,
    perService: opts.perService,
  });
  if (!window) return null;
  const busy =
    opts.busy ||
    (await fetchPosCustomerBusyIntervals({
      salonId: opts.salonId,
      date: opts.date,
      client: opts.client,
      guest: opts.guest,
      guestProfile: opts.guestProfile,
      excludeAppointmentId: opts.excludeAppointmentId,
      professionalIds: opts.professionalIds,
    }));
  return findPosCustomerBusyOverlap(opts.date, window, busy);
}

/**
 * @deprecated Prefer findPosCustomerTimeOverlap — kept for any residual callers.
 * Without a time window this cannot mirror backend; returns null.
 */
export async function findPosCustomerDayConflict(_opts: {
  salonId: string;
  date: string;
  client?: PosClient | null;
  guest?: boolean;
  guestProfile?: { phone?: string; email?: string } | null;
  excludeAppointmentId?: string | null;
}): Promise<PosCustomerDayConflict | null> {
  return null;
}

/**
 * Authoritative pre-submit check (Appointments parity): each sequential segment
 * start must appear in server availability for that professional + duration.
 */
export async function ensurePosVisitAvailability(opts: {
  salonId: string;
  date: string;
  startTime: string;
  lines: { serviceId: string; proId: string | null; scheduledTime?: string | null }[];
  services: PosService[];
  excludeAppointmentId?: string;
  visitLabel?: string;
  /** By service: each line uses its own scheduledTime (gaps allowed). */
  perService?: boolean;
}) {
  const label = opts.visitLabel ? `${opts.visitLabel}: ` : '';
  let offset = 0;
  const startBase = minsFromTime(opts.startTime);
  const perService = Boolean(opts.perService);

  for (let i = 0; i < opts.lines.length; i++) {
    const line = opts.lines[i];
    const svc = opts.services.find((s) => s.id === line.serviceId);
    if (!svc) throw new Error(`${label}Unknown service on order`);
    if (!line.proId || !UUID_RE.test(line.proId)) {
      throw new Error(`${label}Assign a live professional to every service`);
    }

    const want =
      perService && line.scheduledTime
        ? timeShort(line.scheduledTime)
        : clock(startBase + offset);
    const rows = await fetchServerAvailability({
      date: opts.date,
      professionalIds: [line.proId],
      durationMinutes: svc.duration,
      salonId: opts.salonId,
      excludeAppointmentId: opts.excludeAppointmentId || null,
    });
    const starts = (slotsByProfessionalId(rows)[line.proId] || []).map((s) => timeShort(s));
    const open = rows.find((r) => String(r.professionalId) === String(line.proId));
    const proName =
      POS_DATA.staff.find((p) => p.id === line.proId)?.name || 'Professional';

    if (open && open.open === false) {
      throw new Error(`${label}${proName} is not available on ${opts.date}.`);
    }
    if (!starts.includes(want)) {
      throw new Error(
        `${label}${proName} is not free at ${want} for ${svc.name} (${svc.duration} min). Pick another time.`
      );
    }
    if (!perService) offset += svc.duration;
  }
}

export type PosBookingQuote = {
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  taxPercent: number;
  total: number;
};

/** Server quote with salon tax policy — same as Appointments / website. */
export async function quotePosBooking(opts: {
  salonId: string;
  serviceIds: string[];
  offerId?: string | null;
}): Promise<PosBookingQuote | null> {
  const serviceIds = opts.serviceIds.filter((id) => UUID_RE.test(id));
  if (!opts.salonId || !serviceIds.length) return null;
  try {
    const quote = (await api.quoteBooking({
      salonId: opts.salonId,
      serviceIds,
      ...(opts.offerId && UUID_RE.test(opts.offerId) ? { offerId: opts.offerId } : {}),
    })) as {
      subtotal?: number;
      discountAmount?: number;
      taxAmount?: number;
      taxPercent?: number;
      total?: number;
    };
    if (quote?.total == null || !Number.isFinite(Number(quote.total))) return null;
    return {
      subtotal: money(quote.subtotal),
      discountAmount: money(quote.discountAmount),
      taxAmount: money(quote.taxAmount),
      taxPercent: money(quote.taxPercent),
      total: money(quote.total),
    };
  } catch {
    return null;
  }
}

/** Service IDs for quoting (packages preserve multi-day multiplicity). */
export function posQuoteServiceIds(state: {
  offer?: string;
  lines?: { serviceId: string }[];
  packageVisits?: { lines: { serviceId: string }[] }[];
}, offers?: PosOffer[]): string[] {
  const offerMeta =
    offers?.find((o) => o.id === state.offer) || POS_DATA.offers.find((o) => o.id === state.offer);
  if (offerMeta?.isPackage && offerMeta.services?.length) {
    return offerMeta.services.map((s) => s.serviceId).filter((id) => UUID_RE.test(id));
  }
  if (state.packageVisits?.length) {
    return state.packageVisits.flatMap((v) => v.lines.map((l) => l.serviceId)).filter((id) => UUID_RE.test(id));
  }
  return (state.lines || []).map((l) => l.serviceId).filter((id) => UUID_RE.test(id));
}

export type SubmitPosBookingInput = {
  salonId: string;
  state: {
    source: string | null;
    client: PosClient | null;
    guest: boolean;
    guestProfile: { name?: string; phone?: string; email?: string } | null;
    lines: { serviceId: string; proId: string | null; scheduledTime?: string | null }[];
    date: string;
    dateValue: string;
    packageVisitDates?: Record<number, string>;
    packageVisits?: {
      dayNumber: number;
      date: string;
      time: string | null;
      lines: { serviceId: string; proId: string | null; scheduledTime?: string | null }[];
    }[];
    activePackageDay?: number;
    /** Free-form multi-day overflow split (website isDurationSplit) */
    isDurationSplit?: boolean;
    catalogMode?: 'services' | 'packages';
    /** Together vs By service — website schedulingMode parity */
    serviceSchedulingMode?: 'continuous' | 'per_service';
    time: string | null;
    offer: string;
    notes: string;
    referral: string;
    payment: string;
    paymentTreatment: string;
    tip: number;
    voucher?: number;
    manualDiscountMode?: 'percent' | 'fixed';
    manualDiscountValue?: number;
  };
  services: PosService[];
  offers?: PosOffer[];
  /** Fallback total if quote fails */
  total: number;
  excludeAppointmentId?: string;
};

function deskManualDiscount(base: number, state: SubmitPosBookingInput['state']): number {
  const mode = state.manualDiscountMode === 'fixed' ? 'fixed' : 'percent';
  const raw = Math.max(0, Number(state.manualDiscountValue) || 0);
  const baseN = Math.max(0, Number(base) || 0);
  if (baseN <= 0.009 || raw <= 0) return 0;
  if (mode === 'fixed') return Math.min(baseN, Number(raw.toFixed(2)));
  return Math.min(baseN, Number(((baseN * Math.min(100, raw)) / 100).toFixed(2)));
}

function buildServicePayload(
  lines: { serviceId: string; proId: string | null; scheduledTime?: string | null }[],
  services: PosService[],
  opts?: { perService?: boolean }
) {
  return lines.map((l) => {
    const svc = services.find((s) => s.id === l.serviceId);
    if (!svc) throw new Error('Unknown service on order');
    if (!UUID_RE.test(svc.id)) {
      throw new Error('Demo services cannot be booked. Load a live salon catalog first.');
    }
    if (!l.proId || !UUID_RE.test(l.proId)) {
      throw new Error('Assign a live professional to every service');
    }
    const row: Record<string, unknown> = {
      id: svc.id,
      name: svc.name,
      duration_minutes: svc.duration,
      price: svc.price,
      professional_id: l.proId,
    };
    if (opts?.perService && l.scheduledTime) {
      const start = timeShort(l.scheduledTime);
      row.scheduled_start_time = start;
      row.scheduled_end_time = clock(minsFromTime(start) + svc.duration);
    }
    return row as {
      id: string;
      name: string;
      duration_minutes: number;
      price: number;
      professional_id: string;
      scheduled_start_time?: string;
      scheduled_end_time?: string;
    };
  });
}

export async function submitPosBooking(input: SubmitPosBookingInput) {
  const { salonId, state, services, total } = input;
  if (!state.source) throw new Error('Choose a booking source');

  const offerMeta =
    input.offers?.find((o) => o.id === state.offer) ||
    POS_DATA.offers.find((o) => o.id === state.offer);
  const isDurationSplit = Boolean(
    state.isDurationSplit && state.packageVisits && state.packageVisits.length > 0
  );
  const isPackage = Boolean(offerMeta?.isPackage && UUID_RE.test(state.offer) && !isDurationSplit);

  if (isPackage) {
    const start = offerMeta?.startsAt ? String(offerMeta.startsAt).slice(0, 10) : '';
    const today = format(new Date(), 'yyyy-MM-dd');
    if (!start || today >= start) {
      throw new Error(
        'This package’s first day has already started. POS can only book packages before the offer start date.'
      );
    }
  }

  if (isPackage && offerMeta?.paymentMethods && offerMeta.paymentMethods !== 'both') {
    const method = String(state.payment).toLowerCase() === 'card' ? 'card' : 'cash';
    if (method !== offerMeta.paymentMethods) {
      throw new Error(
        `This package only accepts ${offerMeta.paymentMethods === 'card' ? 'Card' : 'Cash'} payment`
      );
    }
  }

  const todayIso = format(new Date(), 'yyyy-MM-dd');
  const paymentMethod: 'cash' | 'card' =
    String(state.payment).toLowerCase() === 'card' ? 'card' : 'cash';
  const payNow =
    state.paymentTreatment === 'Pay now' ||
    state.paymentTreatment === 'Full prepayment' ||
    state.paymentTreatment === 'Pay now (collect)';

  // Resolve visits — website daySelections parity (date + time + pros per visit)
  type VisitPlan = {
    day: number;
    date: string;
    time: string;
    lines: { serviceId: string; proId: string | null; scheduledTime?: string | null }[];
    perService?: boolean;
  };

  const isPerService =
    !isPackage &&
    !isDurationSplit &&
    state.serviceSchedulingMode === 'per_service' &&
    state.lines.length >= 2 &&
    state.lines.every((l) => Boolean(l.scheduledTime));

  let visitPlans: VisitPlan[] = [];
  if ((isPackage || isDurationSplit) && state.packageVisits?.length) {
    // Merge active desk buffer into visits (same as persistActivePackageVisit)
    const activeDay = Math.max(1, state.activePackageDay || 1);
    const merged = state.packageVisits.map((v) =>
      v.dayNumber === activeDay
        ? {
            ...v,
            date: state.dateValue || v.date,
            time: state.time ?? v.time,
            lines: state.lines,
          }
        : v
    );
    visitPlans = merged.map((v) => {
      if (!v.date || !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) {
        throw new Error(`Set a date for visit ${v.dayNumber}`);
      }
      if (!v.time) throw new Error(`Choose a start time for visit ${v.dayNumber}`);
      if (!v.lines?.length) throw new Error(`Visit ${v.dayNumber} has no services`);
      if (v.lines.some((l) => !l.proId)) {
        throw new Error(`Assign a professional for every service on visit ${v.dayNumber}`);
      }
      return {
        day: v.dayNumber,
        date: v.date,
        time: timeShort(v.time),
        lines: v.lines,
      };
    });
    visitPlans.sort((a, b) => a.day - b.day);
    for (let i = 1; i < visitPlans.length; i++) {
      if (visitPlans[i].date <= visitPlans[i - 1].date) {
        throw new Error(
          `Visit ${visitPlans[i].day} must be after visit ${visitPlans[i - 1].day} (same as website package booking)`
        );
      }
    }
  } else {
    if (!state.lines.length) throw new Error('Select at least one service');
    if (state.lines.some((l) => !l.proId)) throw new Error('Assign a professional to every service');
    const dateIso =
      state.dateValue ||
      (state.date.match(/^\d{4}-\d{2}-\d{2}$/) ? state.date : format(new Date(), 'yyyy-MM-dd'));

    if (isPerService) {
      const times = state.lines
        .map((l) => timeShort(l.scheduledTime!))
        .slice()
        .sort();
      // Customer cannot have overlapping service windows (Appointments parity)
      for (let i = 0; i < state.lines.length; i++) {
        const aStart = minsFromTime(state.lines[i].scheduledTime!);
        const aSvc = services.find((s) => s.id === state.lines[i].serviceId);
        const aEnd = aStart + (aSvc?.duration || 0);
        for (let j = i + 1; j < state.lines.length; j++) {
          const bStart = minsFromTime(state.lines[j].scheduledTime!);
          const bSvc = services.find((s) => s.id === state.lines[j].serviceId);
          const bEnd = bStart + (bSvc?.duration || 0);
          if (aStart < bEnd && aEnd > bStart) {
            throw new Error(
              `"${aSvc?.name || 'Service'}" overlaps "${bSvc?.name || 'Service'}". Pick non-overlapping times.`
            );
          }
        }
      }
      visitPlans = [
        {
          day: 1,
          date: dateIso,
          time: times[0],
          lines: state.lines,
          perService: true,
        },
      ];
    } else {
      if (!state.time) throw new Error('Choose a start time');
      visitPlans = [
        {
          day: 1,
          date: dateIso,
          time: timeShort(state.time),
          lines: state.lines,
        },
      ];
    }
  }

  const totalDays = visitPlans.length;

  // Quote all service IDs (packages preserve multi-day multiplicity) — same as website
  const quoteServiceIds =
    isPackage && offerMeta?.services?.length
      ? offerMeta.services.map((s) => s.serviceId).filter((id) => UUID_RE.test(id))
      : visitPlans.flatMap((v) => v.lines.map((l) => l.serviceId));

  // Duration splits are not offers — never send offerId (website parity)
  const quoteOfferId =
    !isDurationSplit && state.offer && state.offer !== 'none' && UUID_RE.test(state.offer)
      ? state.offer
      : null;

  let totalAmount = total;
  let taxMeta: Record<string, unknown> | null = null;
  try {
    const quote = (await api.quoteBooking({
      salonId,
      serviceIds: quoteServiceIds,
      ...(quoteOfferId ? { offerId: quoteOfferId } : {}),
    })) as {
      subtotal?: number;
      taxAmount?: number;
      taxPercent?: number;
      total?: number;
    };
    if (quote?.total != null && Number.isFinite(Number(quote.total))) {
      totalAmount = Number(quote.total);
    }
    if (Number(quote?.taxAmount) > 0.009) {
      taxMeta = {
        subtotal: Number(quote.subtotal) || 0,
        tax_percentage: Number(quote.taxPercent) || 0,
        tax_amount: Number(quote.taxAmount) || 0,
        total: totalAmount,
      };
    }
  } catch {
    /* keep local total */
  }

  const preManualTotal = Math.max(0, totalAmount);
  const manualDisc = deskManualDiscount(preManualTotal, state);
  totalAmount = Math.max(0, Number((preManualTotal - manualDisc).toFixed(2)));

  /**
   * Duration-split (multi-day services, no offer): each visit keeps its own day total.
   * Offer packages keep billing on day 1 with siblings at $0.
   */
  const perVisitTotals: number[] = new Array(totalDays).fill(0);
  if (isDurationSplit && totalDays > 1) {
    for (let i = 0; i < visitPlans.length; i++) {
      const ids = visitPlans[i].lines.map((l) => l.serviceId).filter((id) => UUID_RE.test(id));
      let dayTotal = visitPlans[i].lines.reduce((sum, l) => {
        const svc = services.find((s) => s.id === l.serviceId);
        return sum + (Number(svc?.price) || 0);
      }, 0);
      if (ids.length) {
        try {
          const dayQuote = (await api.quoteBooking({ salonId, serviceIds: ids })) as {
            total?: number;
          };
          if (dayQuote?.total != null && Number.isFinite(Number(dayQuote.total))) {
            dayTotal = Number(dayQuote.total);
          }
        } catch {
          /* keep catalog sum */
        }
      }
      perVisitTotals[i] = Math.max(0, dayTotal);
    }
    // Apply manual discount across visits by share of pre-discount day totals.
    const daySum = perVisitTotals.reduce((a, b) => a + b, 0);
    if (manualDisc > 0.009 && daySum > 0.009) {
      let allocated = 0;
      for (let i = 0; i < perVisitTotals.length; i++) {
        if (i === perVisitTotals.length - 1) {
          perVisitTotals[i] = Math.max(0, Number((perVisitTotals[i] - (manualDisc - allocated)).toFixed(2)));
        } else {
          const share = Number(((perVisitTotals[i] / daySum) * manualDisc).toFixed(2));
          allocated += share;
          perVisitTotals[i] = Math.max(0, Number((perVisitTotals[i] - share).toFixed(2)));
        }
      }
    }
  } else {
    perVisitTotals[0] = totalAmount;
  }

  const discountNote =
    manualDisc > 0.009
      ? state.manualDiscountMode === 'percent'
        ? `Manual discount: ${Number(state.manualDiscountValue) || 0}% (−$${manualDisc.toFixed(2)})`
        : `Manual discount: −$${manualDisc.toFixed(2)}`
      : null;
  const noteParts = [
    'Created via POS',
    state.source ? `Source: ${state.source}` : null,
    discountNote,
    `Payment: ${payNow ? 'Pay now' : 'Pay after service'} · ${paymentMethod}`,
    isPackage && totalDays > 1 ? `Package visits: ${totalDays}` : null,
    isDurationSplit && totalDays > 1
      ? `Multi-day booking (duration split): ${totalDays} visits`
      : null,
  ].filter(Boolean);

  // Soft-limit gate: after 3 appointments with unpaid cash fees, block until collected.
  const clientUserId =
    state.client && UUID_RE.test(String(state.client.id)) ? String(state.client.id) : '';
  if (clientUserId) {
    try {
      const outstanding = (await api.outstandingFees(
        { userId: clientUserId },
        salonId
      )) as {
        blocksNewBooking?: boolean;
        totalUsd?: number;
        openAppointmentCount?: number;
        softLimit?: number;
      };
      if (outstanding?.blocksNewBooking) {
        throw new Error(
          `This customer has $${Number(outstanding.totalUsd || 0).toFixed(2)} in outstanding fees across ${outstanding.openAppointmentCount || 0} appointments (limit ${outstanding.softLimit || 3}). Collect or waive dues on Customers before booking another appointment.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.toLowerCase().includes('outstanding')) throw err;
      // If the outstanding endpoint fails, do not block POS booking.
    }
  }

  const customerFields: Record<string, unknown> = {};
  if (state.client && UUID_RE.test(String(state.client.id))) {
    customerFields.customerUserId = String(state.client.id);
  } else {
    const nameSource =
      state.client?.name ||
      state.guestProfile?.name ||
      (state.source === 'Walk-in' ? 'Walk-in Guest' : 'Guest Client');
    const { first, last } = splitName(nameSource);
    customerFields.walkinContact = {
      first_name: first,
      last_name: last,
      phone: state.client?.phone || state.guestProfile?.phone || null,
      email: state.client?.email || state.guestProfile?.email || null,
      ...(taxMeta ? { tax_info: taxMeta } : {}),
    };
  }

  const groupBookingId =
    (isPackage || isDurationSplit) && totalDays > 1
      ? typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
          })
      : null;

  const createdIds: string[] = [];
  let primaryCreated: Record<string, unknown> | null = null;
  const day1Date = visitPlans[0]?.date;
  let failingVisitLabel = '';

  try {
    for (let i = 0; i < visitPlans.length; i++) {
      const visit = visitPlans[i];
      failingVisitLabel =
        totalDays > 1
          ? `Visit ${visit.day} (${visit.date} ${visit.time})`
          : `${visit.date} ${visit.time}`;

      await ensurePosVisitAvailability({
        salonId,
        date: visit.date,
        startTime: visit.time,
        lines: visit.lines,
        services,
        excludeAppointmentId: input.excludeAppointmentId,
        visitLabel: totalDays > 1 ? `Visit ${visit.day}` : undefined,
        perService: Boolean(visit.perService),
      });

      let servicesForDay;
      try {
        servicesForDay = buildServicePayload(visit.lines, services, {
          perService: Boolean(visit.perService),
        });
      } catch (err) {
        throw new Error(
          `${failingVisitLabel}: ${err instanceof Error ? err.message : 'Invalid services'}`
        );
      }

      const visitTotal =
        isPackage && totalDays > 1
          ? i === 0
            ? totalAmount
            : 0
          : isDurationSplit && totalDays > 1
            ? perVisitTotals[i] ?? 0
            : totalAmount;

      const body: Record<string, unknown> = {
        salonId,
        appointmentDate: visit.date,
        startTime: visit.time,
        services: servicesForDay,
        professionalId: servicesForDay[0]?.professional_id,
        paymentMethod,
        notes: [...noteParts, totalDays > 1 ? `Day ${visit.day}` : null].filter(Boolean).join(' | ') || undefined,
        // Offer package: day 1 holds package total, siblings $0.
        // Duration-split: each visit stores that day's total.
        totalAmount: visitTotal,
        markCollected:
          isDurationSplit && totalDays > 1 ? Boolean(payNow) : i === 0 ? payNow : false,
        bookingSource: 'pos',
        ...customerFields,
      };

      if (quoteOfferId) {
        body.offerId = quoteOfferId;
      }
      if (groupBookingId) {
        body.groupBookingId = groupBookingId;
      }

      try {
        const created = (await api.createAppointment(body, salonId)) as Record<string, unknown>;
        if (created?.id) createdIds.push(String(created.id));
        if (i === 0) primaryCreated = created;
      } catch (err) {
        const raw = err instanceof Error ? err.message : 'Failed to create appointment';
        throw new Error(
          raw.toLowerCase().includes('visit ') || raw.toLowerCase().includes(failingVisitLabel.toLowerCase())
            ? raw
            : `${failingVisitLabel}: ${raw}`
        );
      }
    }
  } catch (err) {
    const createMsg = err instanceof Error ? err.message : 'Failed to create booking';
    if (createdIds.length || groupBookingId) {
      const rolled = await rollbackPosCreates({
        groupBookingId,
        createdIds,
        reason: 'POS booking failed mid-create — auto rollback',
      });
      if (!rolled.ok) {
        throw new Error(`${createMsg} — ${rolled.detail}`);
      }
    }
    throw err instanceof Error ? err : new Error(createMsg);
  }

  const created = primaryCreated || {};

  // Walk-in check-in only for same-day visit 1 (booking already committed — do not roll back)
  if (state.source === 'Walk-in' && created?.id && day1Date === todayIso) {
    try {
      await api.updateAppointmentStatus(String(created.id), 'checked_in');
    } catch {
      /* optional if permission narrow */
    }
  }

  return created;
}

export async function reschedulePosBooking(
  appointmentId: string,
  opts: { appointmentDate: string; startTime: string; professionalId?: string }
) {
  return api.rescheduleAppointment(appointmentId, opts);
}
