import {
  addMonths,
  addWeeks,
  differenceInCalendarDays,
  endOfDay,
  endOfMonth,
  endOfQuarter,
  endOfWeek,
  endOfYear,
  format,
  getISOWeek,
  min as minDate,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
  subQuarters,
  subWeeks,
  subYears,
} from 'date-fns';
import {
  buildRescheduleMaps,
  buildSharedPaymentMaps,
  buildTxTotalsMap,
  getRefundAmountForAppointment,
  getRevenueAmountForAppointment,
  isRescheduleSource,
  type ReportingFx,
} from '@/lib/revenue-metrics';
import { applyReportingFx } from '@/lib/fx';
import { isFlagActive } from './active-flag';
import { orderCustomDateBounds } from './date-bounds';

export { orderCustomDateBounds } from './date-bounds';
export { isFlagActive } from './active-flag';
import {
  derivePaymentState,
  getAppointmentStatusLabel,
  getPaymentStatusLabel,
  getRescheduleHints,
  isRescheduleSourceAppointment,
} from '@/lib/payment-status';
import { INSIGHT_VIEWS } from './catalog';
import type {
  AlertInsightRow,
  AppointmentInsightRow,
  CustomerInsightRow,
  ExecutiveCharts,
  InsightsAppointment,
  InsightsCategory,
  InsightsComputed,
  InsightsDataset,
  InsightsFilters,
  InsightsPeriod,
  InsightsProfessional,
  InsightsService,
  KpiCard,
  LifeEventRow,
  LoadBalanceRow,
  ModuleCard,
  PaymentInsightRow,
  ProfessionalInsightRow,
  PromotionInsightRow,
  PulseSnapshot,
  PulseStats,
  ReviewFeedItem,
  ReviewInsightRow,
  RiskLevel,
  ServiceInsightRow,
} from './types';

type DateRange = { start: Date; end: Date } | null;

function getServicesArray(services: unknown): any[] {
  if (Array.isArray(services)) return services;
  if (services && typeof services === 'object' && Array.isArray((services as any).items)) {
    return (services as any).items;
  }
  return [];
}

function parseWalkin(value: unknown): any {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value;
}

function timeToMinutes(value?: string | null): number | null {
  if (!value) return null;
  const [h, m] = value.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

const WEEK_OPTS = { weekStartsOn: 0 as const };

export function getPeriodRange(
  period: InsightsPeriod,
  now = new Date(),
  custom?: { customStart?: string; customEnd?: string }
): DateRange {
  switch (period) {
    case 'today':
      return { start: startOfDay(now), end: endOfDay(now) };
    case 'week':
      return { start: startOfWeek(now, WEEK_OPTS), end: endOfWeek(now, WEEK_OPTS) };
    case 'month':
      return { start: startOfMonth(now), end: endOfMonth(now) };
    case 'quarter':
      return { start: startOfQuarter(now), end: endOfQuarter(now) };
    case 'year':
      return { start: startOfYear(now), end: endOfYear(now) };
    case 'custom': {
      const bounds = orderCustomDateBounds(custom?.customStart, custom?.customEnd);
      if (bounds) {
        return {
          start: startOfDay(new Date(`${bounds.start}T00:00:00`)),
          end: endOfDay(new Date(`${bounds.end}T00:00:00`)),
        };
      }
      return { start: startOfMonth(now), end: endOfMonth(now) };
    }
    default:
      return null;
  }
}

export function getPreviousPeriodRange(
  period: InsightsPeriod,
  now = new Date(),
  custom?: { customStart?: string; customEnd?: string }
): DateRange {
  switch (period) {
    case 'today': {
      const prev = subDays(now, 1);
      return { start: startOfDay(prev), end: endOfDay(prev) };
    }
    case 'week': {
      const prev = subWeeks(now, 1);
      return { start: startOfWeek(prev, WEEK_OPTS), end: endOfWeek(prev, WEEK_OPTS) };
    }
    case 'month': {
      const prev = subMonths(now, 1);
      return { start: startOfMonth(prev), end: endOfMonth(prev) };
    }
    case 'quarter': {
      const prev = subQuarters(now, 1);
      return { start: startOfQuarter(prev), end: endOfQuarter(prev) };
    }
    case 'year': {
      const prev = subYears(now, 1);
      return { start: startOfYear(prev), end: endOfYear(prev) };
    }
    case 'custom': {
      const current = getPeriodRange('custom', now, custom);
      if (!current) return { start: subDays(now, 180), end: subDays(now, 91) };
      const days = differenceInCalendarDays(current.end, current.start) + 1;
      const end = subDays(current.start, 1);
      return { start: subDays(end, days - 1), end };
    }
    default:
      return { start: subDays(now, 180), end: subDays(now, 91) };
  }
}

function inRange(dateStr: string | null | undefined, range: DateRange): boolean {
  if (!dateStr) return false;
  if (!range) return true;
  const day = dateStr.slice(0, 10);
  return day >= format(range.start, 'yyyy-MM-dd') && day <= format(range.end, 'yyyy-MM-dd');
}

function customerName(appt: InsightsAppointment): string {
  const profile = appt.profiles;
  const fromProfile = `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim();
  if (fromProfile) return fromProfile;
  const walkin = parseWalkin(appt.walkin_contact);
  return walkin?.name || walkin?.full_name || 'Walk-in';
}

function customerKey(appt: InsightsAppointment): string {
  if (appt.profile_id) return `p:${appt.profile_id}`;
  if (appt.user_id) return `u:${appt.user_id}`;
  const walkin = parseWalkin(appt.walkin_contact);
  const identity = walkin?.mobile || walkin?.phone || walkin?.email || walkin?.name;
  return identity ? `w:${String(identity).toLowerCase()}` : `appt:${appt.id}`;
}

function serviceName(appt: InsightsAppointment): string {
  const items = getServicesArray(appt.services);
  const names = items
    .map((item) => item?.service_name || item?.name || item?.title)
    .filter(Boolean);
  return names.length ? names.join(', ') : 'Service';
}

function serviceIds(appt: InsightsAppointment): string[] {
  return getServicesArray(appt.services)
    .map((item) => item?.service_id || item?.id)
    .filter(Boolean);
}

function professionalName(
  appt: InsightsAppointment,
  professionalsById?: Record<string, { name?: string | null }>
): string {
  if (appt.professionals?.name) return appt.professionals.name;
  const linkedId = appt.professional_id || undefined;
  const linkedName = linkedId ? professionalsById?.[linkedId]?.name : null;
  if (linkedName) return linkedName;
  const data = (appt as any).professional_data;
  if (data?.primary?.name) return data.primary.name;
  if (data?.name) return data.name;
  const items = getServicesArray(appt.services);
  return (
    items[0]?.professional_name ||
    items[0]?.selectedProfessional?.name ||
    items[0]?.finalizedProfessional?.name ||
    items[0]?.professional?.name ||
    'Unassigned'
  );
}

function matchesSearch(appt: InsightsAppointment, search: string): boolean {
  if (!search.trim()) return true;
  const needle = search.toLowerCase();
  const walkin = parseWalkin(appt.walkin_contact);
  const haystack = [
    customerName(appt),
    appt.profiles?.email,
    appt.profiles?.mobile,
    appt.profiles?.reference_id,
    appt.reference_id,
    appt.main_reference_id,
    professionalName(appt),
    serviceName(appt),
    walkin?.mobile,
    walkin?.phone,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

function appointmentLeadDays(appt: InsightsAppointment): number | null {
  const day = (appt.appointment_date || '').slice(0, 10);
  const createdRaw = appt.created_at ? String(appt.created_at) : '';
  const createdDay = createdRaw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{4}-\d{2}-\d{2}$/.test(createdDay)) return null;
  return differenceInCalendarDays(new Date(`${day}T00:00:00`), new Date(`${createdDay}T00:00:00`));
}

function appointmentStatusLabelOf(appt: InsightsAppointment): string {
  return getAppointmentStatusLabel(appt.status, appt.notes, getRescheduleHints(appt));
}

function parseExcludedServiceIds(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {
      return trimmed
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
    }
  }
  return [];
}

/**
 * Mirrors booking rules: excluded services are out; if the pro has category
 * specializations, the service category must match; no specs ⇒ can offer any.
 */
function professionalOffersService(
  pro: InsightsProfessional,
  service: InsightsService | undefined
): boolean {
  if (!service?.id) return true;
  const serviceId = String(service.id);
  const excluded = new Set<string>();
  for (const id of parseExcludedServiceIds(pro.excluded_service_ids)) excluded.add(id);
  for (const spec of pro.specializations || []) {
    for (const id of parseExcludedServiceIds(spec.excluded_service_ids)) excluded.add(id);
  }
  if (excluded.has(serviceId)) return false;

  const specs = pro.specializations || [];
  const categoryId = service.category_id ? String(service.category_id) : '';
  if (categoryId && specs.length > 0) {
    return specs.some((spec) => String(spec.category_id || '') === categoryId);
  }
  return true;
}

function applyDatasetFilters(
  dataset: InsightsDataset,
  filters?: InsightsFilters
): InsightsDataset {
  if (!filters) return dataset;
  const proId = filters.professionalId && filters.professionalId !== 'all' ? filters.professionalId : null;
  const serviceId = filters.serviceId && filters.serviceId !== 'all' ? filters.serviceId : null;
  const search = filters.search || '';

  const year = filters.year && filters.year !== 'all' ? filters.year : null;
  const appointments = dataset.appointments.filter((appt) => {
    if (proId && appt.professional_id !== proId) return false;
    if (serviceId && !serviceIds(appt).includes(serviceId)) return false;
    if (year && !(appt.appointment_date || '').startsWith(year)) return false;
    if (search && !matchesSearch(appt, search)) return false;
    return true;
  });

  const appointmentIds = new Set(appointments.map((a) => a.id));
  const selectedService = serviceId
    ? dataset.services.find((service) => service.id === serviceId)
    : undefined;

  // Service filter = staff who can offer it (capability) + anyone already booked it.
  let professionals = dataset.professionals;
  if (serviceId) {
    const offeringOrBooked = new Set<string>();
    dataset.professionals.forEach((pro) => {
      if (professionalOffersService(pro, selectedService)) offeringOrBooked.add(pro.id);
    });
    appointments.forEach((appt) => {
      if (appt.professional_id) offeringOrBooked.add(appt.professional_id);
    });
    professionals = dataset.professionals.filter((pro) => offeringOrBooked.has(pro.id));
  }
  if (proId) {
    professionals = professionals.filter((pro) => pro.id === proId);
  }

  // Professional filter on catalogue views = services that pro can perform (+ booked).
  let services = serviceId
    ? dataset.services.filter((s) => s.id === serviceId)
    : dataset.services;
  if (proId && !serviceId) {
    const selectedPro = dataset.professionals.find((pro) => pro.id === proId);
    const offeredOrBooked = new Set<string>();
    dataset.services.forEach((service) => {
      if (selectedPro && professionalOffersService(selectedPro, service)) {
        offeredOrBooked.add(service.id);
      }
    });
    appointments.forEach((appt) => {
      serviceIds(appt).forEach((id) => offeredOrBooked.add(id));
    });
    services = dataset.services.filter((service) => offeredOrBooked.has(service.id));
  }

  return {
    ...dataset,
    appointments,
    // Never fall back to "all" when a specific pro/service filter is set but missing in this salon.
    professionals,
    services,
    payments: dataset.payments.filter((p) => appointmentIds.has(p.appointment_id)),
    reviews: dataset.reviews.filter((r) => {
      if (proId && r.professional_id !== proId) return false;
      if (serviceId) {
        // Keep reviews tied to pros still in the offering set.
        if (r.professional_id && !professionals.some((pro) => pro.id === r.professional_id)) {
          return false;
        }
      }
      return true;
    }),
  };
}

function classifyRisk(score: number): RiskLevel {
  if (score >= 75) return 'critical';
  if (score >= 50) return 'at_risk';
  if (score >= 25) return 'watch';
  return 'healthy';
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value));
}

function pctChange(current: number, previous: number): { label: string; up: boolean | null } {
  if (previous === 0 && current === 0) return { label: '—', up: null };
  if (previous === 0) return { label: '▲ new', up: true };
  const delta = ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Math.abs(delta) >= 10 ? delta.toFixed(0) : delta.toFixed(1);
  if (delta > 0.05) return { label: `▲ ${rounded}%`, up: true };
  if (delta < -0.05) return { label: `▼ ${Math.abs(Number(rounded))}%`, up: false };
  return { label: '0%', up: null };
}

function countChange(current: number, previous: number): { label: string; up: boolean | null } {
  const delta = current - previous;
  if (delta > 0) return { label: `▲ ${delta}`, up: true };
  if (delta < 0) return { label: `▼ ${Math.abs(delta)}`, up: false };
  return { label: '0', up: null };
}

/** Capacity / utilization window: never counts future chair time against past bookings. */
function resolveCapacityRange(
  range: DateRange,
  appointments: InsightsAppointment[],
  now = new Date()
): { start: Date; end: Date } {
  const end = range?.end && range.end < now ? range.end : now;
  if (range?.start) return { start: range.start, end };
  const todayKey = format(now, 'yyyy-MM-dd');
  const earliest = appointments
    .map((appt) => (appt.appointment_date || '').slice(0, 10))
    .filter((day) => day && day <= todayKey)
    .sort()[0];
  if (earliest) return { start: startOfDay(new Date(`${earliest}T00:00:00`)), end };
  return { start: subDays(now, 365), end };
}

function availableMinutesForRange(
  schedule: InsightsDataset['schedules'][number] | undefined,
  range: DateRange,
  now = new Date()
): number {
  const start = range?.start || subDays(now, 30);
  const end = range?.end && range.end < now ? range.end : now;
  const days = schedule?.schedule?.days || {};
  let minutes = 0;
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const dow = d.getDay();
    const day = days[String(dow)] || days[dow as unknown as string];
    if (!day || day.is_off || day.enabled === false) continue;
    const startMins = timeToMinutes(day.start_time || day.open);
    const endMins = timeToMinutes(day.end_time || day.close);
    if (startMins == null || endMins == null || endMins <= startMins) continue;
    let working = endMins - startMins;
    (day.breaks || []).forEach((brk) => {
      const bStart = timeToMinutes(brk.start);
      const bEnd = timeToMinutes(brk.end);
      if (bStart != null && bEnd != null && bEnd > bStart) working -= bEnd - bStart;
    });
    minutes += Math.max(0, working);
  }
  if (minutes > 0) return minutes;
  const weekdayCount = Math.max(
    1,
    Array.from({ length: differenceInCalendarDays(end, start) + 1 }).filter((_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d.getDay() !== 0 && d.getDay() !== 6;
    }).length
  );
  return weekdayCount * 8 * 60;
}

export function computeInsights(
  rawDataset: InsightsDataset,
  period: InsightsPeriod,
  formatMoney: (amount: number) => string,
  salonNameById: Record<string, string> = {},
  filters?: InsightsFilters,
  reportingFx?: ReportingFx | null
): InsightsComputed {
  const dataset = applyDatasetFilters(rawDataset, filters);
  const now = new Date();
  const range = getPeriodRange(period, now, filters);
  // All History has no equal prior window — do not invent a 90-day slice for % change.
  const previousRange = period === 'all' ? null : getPreviousPeriodRange(period, now, filters);
  // Risk decline terms need a real before/after even under All History.
  const riskCurrentRange: DateRange =
    period === 'all' ? { start: subDays(now, 90), end: endOfDay(now) } : range;
  const riskPreviousRange: DateRange =
    period === 'all'
      ? { start: subDays(now, 180), end: subDays(now, 91) }
      : previousRange;

  const txTotalsMap = buildTxTotalsMap(dataset.payments);
  const rescheduleMaps = buildRescheduleMaps(dataset.appointments);
  const sharedPaymentMaps = buildSharedPaymentMaps(dataset.appointments);
  const categoryById = Object.fromEntries(dataset.categories.map((row) => [row.id, row]));
  const scheduleById = Object.fromEntries(dataset.schedules.map((row) => [row.professional_id, row]));
  const professionalsById = Object.fromEntries(dataset.professionals.map((row) => [row.id, row]));

  const currentAppointments = dataset.appointments.filter((appt) =>
    inRange(appt.appointment_date, range)
  );
  // inRange(null) means "unbounded" — do not use that for prior when All History has no prior window.
  const previousAppointments = previousRange
    ? dataset.appointments.filter((appt) => inRange(appt.appointment_date, previousRange))
    : [];

  const revenueOf = (rows: InsightsAppointment[]) =>
    rows.reduce(
      (sum, appt) =>
        sum +
        getRevenueAmountForAppointment(
          appt,
          txTotalsMap,
          rescheduleMaps,
          sharedPaymentMaps,
          reportingFx
        ),
      0
    );

  const isCancelled = (appt: InsightsAppointment) => {
    const status = (appt.status || '').toLowerCase();
    return status === 'cancelled' || isRescheduleSourceAppointment(appt.notes, appt.status);
  };
  const isCompleted = (appt: InsightsAppointment) => (appt.status || '').toLowerCase() === 'completed';
  const isActiveBooking = (appt: InsightsAppointment) =>
    !isRescheduleSource(appt.id, rescheduleMaps) && !isCancelled(appt);

  const currentRevenue = revenueOf(currentAppointments);
  const previousRevenue = revenueOf(previousAppointments);
  const completedRevenue = revenueOf(currentAppointments.filter(isCompleted));
  const previousCompletedRevenue = revenueOf(previousAppointments.filter(isCompleted));
  // Reschedule-source rows are ledger ghosts — never count them in cancel rate.
  const cancellationRate = (rows: InsightsAppointment[]) => {
    const eligible = rows.filter((appt) => !isRescheduleSource(appt.id, rescheduleMaps));
    if (!eligible.length) return 0;
    return (eligible.filter(isCancelled).length / eligible.length) * 100;
  };

  const unpaidOwedAmount = (appt: InsightsAppointment) => {
    if (isRescheduleSource(appt.id, rescheduleMaps) || isCancelled(appt)) return 0;
    const state = derivePaymentState(appt.status, appt.payment_status, appt.payment_method);
    if (state !== 'NOT_COLLECTED') return 0;
    return applyReportingFx(Number(appt.total_amount || 0), appt.salon_id, reportingFx);
  };

  const outstanding = currentAppointments.reduce((sum, appt) => sum + unpaidOwedAmount(appt), 0);

  const nonCancelled = currentAppointments.filter((appt) => !isCancelled(appt) && !isRescheduleSource(appt.id, rescheduleMaps));
  const averageTicket = nonCancelled.length ? currentRevenue / Math.max(nonCancelled.length, 1) : 0;
  const previousNonCancelled = previousAppointments.filter(
    (appt) => !isCancelled(appt) && !isRescheduleSource(appt.id, rescheduleMaps)
  );
  const previousTicket = previousNonCancelled.length
    ? revenueOf(previousAppointments) / previousNonCancelled.length
    : 0;

  type CustomerAgg = {
    id: string;
    name: string;
    referenceId: string;
    dateOfBirth: string | null;
    profileId: string | null;
    userId: string | null;
    salonId: string | null;
    gender: string;
    phone: string;
    email: string;
    visits: InsightsAppointment[];
    completed: InsightsAppointment[];
    cancelled: number;
    professionalIds: Set<string>;
    serviceIds: Set<string>;
    professionalCounts: Record<string, number>;
    serviceCounts: Record<string, number>;
    receivedServices: number;
    listPriceTotal: number;
    lastVisit: string | null;
    lifetimeValue: number;
    serviceLifetimeValue: number;
    currentValue: number;
    previousValue: number;
    currentVisits: number;
    previousVisits: number;
    ratings: number[];
  };

  const servicePriceById = Object.fromEntries(
    dataset.services.map((service) => [service.id, Number(service.price_from || 0)])
  );
  const offerDiscountByService: Record<string, number> = {};
  dataset.offers
    .filter((offer) => isFlagActive(offer.is_active))
    .forEach((offer) => {
      const pct = Number(offer.discount_percent || 0);
      offer.service_ids.forEach((serviceId) => {
        offerDiscountByService[serviceId] = Math.max(offerDiscountByService[serviceId] || 0, pct);
      });
    });

  const customers = new Map<string, CustomerAgg>();

  (dataset.profiles || []).forEach((profile) => {
    if (!profile?.id) return;
    if (String(profile.account_status || '').toLowerCase() === 'inactive') return;
    const key = `u:${profile.id}`;
    const name = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim() || profile.email || 'Customer';
    customers.set(key, {
      id: key,
      name,
      referenceId: profile.reference_id || profile.id.slice(0, 8),
      dateOfBirth: profile.date_of_birth || null,
      profileId: profile.id,
      userId: profile.id,
      salonId: profile.preferred_salon_id || null,
      gender: profile.gender || '',
      phone: profile.mobile || '',
      email: profile.email || '',
      visits: [],
      completed: [],
      cancelled: 0,
      professionalIds: new Set(),
      serviceIds: new Set(),
      professionalCounts: {},
      serviceCounts: {},
      receivedServices: 0,
      listPriceTotal: 0,
      lastVisit: null,
      lifetimeValue: 0,
      serviceLifetimeValue: 0,
      currentValue: 0,
      previousValue: 0,
      currentVisits: 0,
      previousVisits: 0,
      ratings: [],
    });
  });

  dataset.appointments.forEach((appt) => {
    const key = customerKey(appt);
    let row = customers.get(key);
    if (!row && appt.user_id) row = customers.get(`u:${appt.user_id}`);
    if (!row && appt.profile_id) row = customers.get(`u:${appt.profile_id}`);
    if (!row) {
      row = {
        id: key,
        name: customerName(appt),
        referenceId: appt.profiles?.reference_id || appt.reference_id || key.slice(0, 8),
        dateOfBirth: appt.profiles?.date_of_birth || null,
        profileId: appt.profile_id || appt.profiles?.id || null,
        userId: appt.user_id || appt.profile_id || null,
        salonId: appt.salon_id || null,
        gender: appt.profiles?.gender || '',
        phone: appt.profiles?.mobile || parseWalkin(appt.walkin_contact)?.mobile || parseWalkin(appt.walkin_contact)?.phone || '',
        email: appt.profiles?.email || parseWalkin(appt.walkin_contact)?.email || '',
        visits: [],
        completed: [],
        cancelled: 0,
        professionalIds: new Set(),
        serviceIds: new Set(),
        professionalCounts: {},
        serviceCounts: {},
        receivedServices: 0,
        listPriceTotal: 0,
        lastVisit: null,
        lifetimeValue: 0,
        serviceLifetimeValue: 0,
        currentValue: 0,
        previousValue: 0,
        currentVisits: 0,
        previousVisits: 0,
        ratings: [],
      };
      customers.set(row.id, row);
    }
    // Index appointment identity back to the canonical customer row
    if (!customers.has(key)) customers.set(key, row);
    if (!row.profileId && (appt.profile_id || appt.profiles?.id)) {
      row.profileId = appt.profile_id || appt.profiles?.id || null;
    }
    if (!row.userId && (appt.user_id || appt.profile_id)) {
      row.userId = appt.user_id || appt.profile_id || null;
    }
    if (!row.salonId && appt.salon_id) row.salonId = appt.salon_id;
    if (!row.gender && appt.profiles?.gender) row.gender = appt.profiles.gender;
    if (!row.email && (appt.profiles?.email || parseWalkin(appt.walkin_contact)?.email)) {
      row.email = appt.profiles?.email || parseWalkin(appt.walkin_contact)?.email || '';
    }
    if (!row.phone && (appt.profiles?.mobile || parseWalkin(appt.walkin_contact)?.mobile)) {
      row.phone = appt.profiles?.mobile || parseWalkin(appt.walkin_contact)?.mobile || parseWalkin(appt.walkin_contact)?.phone || '';
    }
    if (row.name === 'Customer' || row.name === 'Walk-in') {
      const nextName = customerName(appt);
      if (nextName && nextName !== 'Walk-in') row.name = nextName;
    }
    row.visits.push(appt);
    if (isCompleted(appt)) {
      row.completed.push(appt);
      if (!row.lastVisit || appt.appointment_date > row.lastVisit) row.lastVisit = appt.appointment_date;
      const items = getServicesArray(appt.services);
      row.receivedServices += Math.max(items.length, 1);
      items.forEach((item) => {
        const sid = item?.service_id || item?.id;
        const sname = item?.service_name || item?.name || item?.title || 'Service';
        const keyName = sid || sname;
        row!.serviceCounts[keyName] = (row!.serviceCounts[keyName] || 0) + 1;
        row!.listPriceTotal += Number(item?.price || item?.price_from || servicePriceById[sid] || appt.total_amount || 0);
      });
      if (!items.length) {
        row.listPriceTotal += Number(appt.total_amount || 0);
      }
      const pro = professionalName(appt, professionalsById);
      if (pro && pro !== 'Unassigned') {
        row.professionalCounts[pro] = (row.professionalCounts[pro] || 0) + 1;
      }
    }
    if (isCancelled(appt)) row.cancelled += 1;
    if (appt.professional_id) row.professionalIds.add(appt.professional_id);
    serviceIds(appt).forEach((id) => row!.serviceIds.add(id));
    const visitRevenue = getRevenueAmountForAppointment(
      appt,
      txTotalsMap,
      rescheduleMaps,
      sharedPaymentMaps,
      reportingFx
    );
    row.lifetimeValue += visitRevenue;
    if (isCompleted(appt)) row.serviceLifetimeValue += visitRevenue;
    if (inRange(appt.appointment_date, riskCurrentRange)) {
      row.currentVisits += 1;
      row.currentValue += getRevenueAmountForAppointment(
        appt,
        txTotalsMap,
        rescheduleMaps,
        sharedPaymentMaps,
        reportingFx
      );
    }
    if (inRange(appt.appointment_date, riskPreviousRange)) {
      row.previousVisits += 1;
      row.previousValue += getRevenueAmountForAppointment(
        appt,
        txTotalsMap,
        rescheduleMaps,
        sharedPaymentMaps,
        reportingFx
      );
    }
  });

  dataset.reviews.forEach((review) => {
    if (!review.user_id) return;
    const row = customers.get(`u:${review.user_id}`) || customers.get(`p:${review.user_id}`);
    if (row) row.ratings.push(Number(review.rating || 0));
  });

  // VIP band from spenders only — zero-LTV profiles must not dilute the top ~10% cut.
  const lifetimeValues = Array.from(customers.values())
    .map((row) => row.lifetimeValue)
    .filter((value) => value > 0)
    .sort((a, b) => b - a);
  const vipThreshold = lifetimeValues.length
    ? lifetimeValues[Math.max(0, Math.floor(lifetimeValues.length * 0.1))] || lifetimeValues[0]
    : Number.POSITIVE_INFINITY;

  function topCountLabel(counts: Record<string, number>, fallback: string): string {
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!entries.length) return fallback;
    const key = entries[0][0];
    const service = dataset.services.find((s) => s.id === key);
    return service?.name || key;
  }

  const uniqueCustomerAggs = Array.from(
    new Map(Array.from(customers.values()).map((row) => [row.id, row])).values()
  );

  const customerRowsAll: CustomerInsightRow[] = uniqueCustomerAggs.map((row) => {
    // Never invent a "90 days inactive" score for customers with no completed visits.
    const daysSince = row.lastVisit
      ? differenceInCalendarDays(now, new Date(`${row.lastVisit}T00:00:00`))
      : null;
    const visitScore = daysSince == null ? 0 : clamp((daysSince / 60) * 100, 0, 100);
    const freqDecline =
      row.previousVisits <= 0 ? 0 : clamp(((row.previousVisits - row.currentVisits) / row.previousVisits) * 100);
    const spendDecline =
      row.previousValue <= 0 ? 0 : clamp(((row.previousValue - row.currentValue) / row.previousValue) * 100);
    const cancelScore = row.visits.length ? (row.cancelled / row.visits.length) * 100 : 0;
    // Single-visit customers are not "switchers" — only score churn across completed visits.
    const completedProCount = new Set(
      row.completed.map((appt) => appt.professional_id).filter(Boolean) as string[]
    ).size;
    const switchScore =
      row.completed.length <= 1
        ? 0
        : clamp(((completedProCount - 1) / row.completed.length) * 100);
    const avgRating = row.ratings.length
      ? row.ratings.reduce((sum, value) => sum + value, 0) / row.ratings.length
      : 5;
    const ratingScore = avgRating <= 2 ? 100 : avgRating < 4 ? 55 : 0;
    const score =
      visitScore * 0.3 +
      freqDecline * 0.2 +
      spendDecline * 0.15 +
      cancelScore * 0.1 +
      switchScore * 0.1 +
      ratingScore * 0.1 +
      (row.currentVisits === 0 && row.previousVisits > 0 ? 15 : 0);
    const health = classifyRisk(score);
    const isVip = row.lifetimeValue >= vipThreshold && row.lifetimeValue > 0 && row.completed.length >= 3;
    // Category chips are mutually exclusive (At-risk > VIP > Loyal/New).
    const category =
      health === 'at_risk' || health === 'critical'
        ? 'At-risk'
        : isVip
          ? 'VIP'
          : row.completed.length <= 1
            ? 'New'
            : 'Loyal';
    const segment = category === 'At-risk'
      ? health === 'critical'
        ? 'Critical'
        : 'At Risk'
      : category === 'VIP'
        ? 'VIP'
        : category === 'New'
          ? 'New'
          : 'Loyal';
    const offeredDiscounts = Array.from(row.serviceIds).reduce((sum, sid) => {
      const pct = offerDiscountByService[sid] || 0;
      return sum + (servicePriceById[sid] || 0) * (pct / 100);
    }, 0);
    const obtainedDiscounts = Math.max(0, row.listPriceTotal - row.lifetimeValue);
    const valueSegment =
      row.lifetimeValue >= vipThreshold && row.lifetimeValue > 0
        ? 'High Value'
        : row.lifetimeValue >= vipThreshold * 0.4
          ? 'Mid Value'
          : 'Standard';
    const genderRaw = String(row.gender || '').trim().toLowerCase();
    const gender =
      genderRaw === 'male' || genderRaw === 'female' || genderRaw === 'other'
        ? genderRaw
        : '—';
    return {
      id: row.id,
      name: row.name,
      referenceId: row.referenceId,
      segment,
      category,
      health,
      relationship:
        health === 'at_risk' || health === 'critical'
          ? 'Changing'
          : row.completed.length >= 4
            ? 'Loyal'
            : row.completed.length >= 2
              ? 'Returning'
              : 'New',
      gender,
      phone: row.phone || '',
      email: row.email || '',
      visits: row.completed.length,
      avgTicket: row.completed.length ? row.serviceLifetimeValue / row.completed.length : 0,
      lifetimeValue: row.lifetimeValue,
      serviceLifetimeValue: row.serviceLifetimeValue,
      lastVisit: row.lastVisit,
      daysSinceVisit: daysSince,
      cancellationRate: row.visits.length ? (row.cancelled / row.visits.length) * 100 : 0,
      dateOfBirth: row.dateOfBirth,
      profileId: row.profileId,
      userId: row.userId,
      preferredProfessional: topCountLabel(row.professionalCounts, '—'),
      favoriteService: topCountLabel(row.serviceCounts, '—'),
      receivedServices: row.receivedServices,
      offeredDiscounts,
      obtainedDiscounts,
      valueSegment,
      riskScore: Math.round(score),
      salonId: row.salonId,
    };
  });

  const riskFilter = filters?.risk && filters.risk !== 'all' ? filters.risk : null;
  const customerRows = riskFilter
    ? customerRowsAll.filter((row) => row.health === riskFilter)
    : customerRowsAll;

  const customerRiskById: Record<string, RiskLevel> = {};
  const canonicalCustomerId = new Map<string, string>();
  customerRowsAll.forEach((row) => {
    customerRiskById[row.id] = row.health;
    canonicalCustomerId.set(row.id, row.id);
    if (row.userId) {
      customerRiskById[`u:${row.userId}`] = row.health;
      customerRiskById[`p:${row.userId}`] = row.health;
      canonicalCustomerId.set(`u:${row.userId}`, row.id);
      canonicalCustomerId.set(`p:${row.userId}`, row.id);
    }
    if (row.profileId) {
      customerRiskById[`u:${row.profileId}`] = row.health;
      customerRiskById[`p:${row.profileId}`] = row.health;
      canonicalCustomerId.set(`u:${row.profileId}`, row.id);
      canonicalCustomerId.set(`p:${row.profileId}`, row.id);
    }
  });

  const allowedCustomerIds = riskFilter
    ? new Set(
        customerRows.flatMap((row) => {
          const ids = [row.id];
          if (row.userId) ids.push(`u:${row.userId}`, `p:${row.userId}`);
          if (row.profileId) ids.push(`u:${row.profileId}`, `p:${row.profileId}`);
          return ids;
        })
      )
    : null;
  const atRiskCustomers = customerRows.filter((row) => row.health === 'at_risk' || row.health === 'critical');
  // Prior-period at-risk: customers whose last completed visit was already stale as of previous window end.
  const previousAsOf = previousRange?.end || riskPreviousRange?.end || subDays(now, 30);
  const previousAtRisk = uniqueCustomerAggs.filter((row) => {
    if (!row.lastVisit) return false;
    const last = new Date(`${row.lastVisit}T00:00:00`);
    if (Number.isNaN(last.getTime()) || last > previousAsOf) return false;
    return differenceInCalendarDays(previousAsOf, last) >= 45;
  }).length;

  const inactiveWithin30 = customerRows.filter(
    (row) => row.daysSinceVisit != null && row.daysSinceVisit > 0 && row.daysSinceVisit <= 30
  ).length;

  const repeatCustomers = customerRows.filter((row) => row.visits > 1).length;
  const customersWithBookings = customerRows.filter((row) => row.visits > 0).length;
  const repeatRate = customersWithBookings ? (repeatCustomers / customersWithBookings) * 100 : 0;
  const previousRepeatDenom = new Set(previousAppointments.map((appt) => customerKey(appt))).size;
  const previousRepeat =
    previousRepeatDenom > 0
      ? (Array.from(new Set(previousAppointments.map((appt) => customerKey(appt)))).filter((id) => {
          const row = customers.get(id);
          return (row?.completed.length || 0) > 1;
        }).length /
          previousRepeatDenom) *
        100
      : 0;

  const mapAppointmentInsight = (
    appt: InsightsAppointment,
    opts?: { professionalsById?: Record<string, InsightsProfessional>; categoryById?: Record<string, InsightsCategory>; servicePriceById?: Record<string, number> }
  ): AppointmentInsightRow => {
    const prosMap = opts?.professionalsById || professionalsById;
    const catsMap = opts?.categoryById || categoryById;
    const pricesMap = opts?.servicePriceById || servicePriceById;
    const statusLabel = appointmentStatusLabelOf(appt);
    const paymentLabel = getPaymentStatusLabel(appt.payment_status, appt.payment_method, appt.status);
    const paymentState = derivePaymentState(appt.status, appt.payment_status, appt.payment_method);
    const key = customerKey(appt);
    const custId = canonicalCustomerId.get(key) || key;
    const health = customerRiskById[custId] || customerRiskById[key] || 'healthy';
    const unpaid = paymentState === 'NOT_COLLECTED';
    const risk: RiskLevel = unpaid
      ? 'at_risk'
      : isCancelled(appt)
        ? 'watch'
        : health;
    const dateObj = new Date(`${appt.appointment_date}T00:00:00`);
    const items = getServicesArray(appt.services);
    const listPrice = items.reduce(
      (sum, item) =>
        sum + Number(item?.price || item?.price_from || pricesMap[item?.service_id || item?.id] || 0),
      0
    ) || Number(appt.total_amount || 0);
    const maxOffer = Math.max(
      0,
      ...serviceIds(appt).map((sid) => offerDiscountByService[sid] || 0),
      ...items.map((item) => Number(item?.discount_percent || item?.discount || 0))
    );
    const categoryName =
      serviceIds(appt)
        .map((sid) => {
          const svc = dataset.services.find((s) => s.id === sid) || rawDataset.services.find((s) => s.id === sid);
          return svc?.category_id ? catsMap[svc.category_id]?.name : null;
        })
        .find(Boolean) ||
      serviceName(appt).split(',')[0]?.trim() ||
      'Service';
    const parentRef = String(appt.main_reference_id || '').trim();
    const visitRef = appt.reference_id || appt.id.slice(0, 8);
    return {
      id: appt.id,
      referenceId: visitRef,
      parentReferenceId: parentRef || visitRef,
      bookingParentType: appt.main_booking_type ? String(appt.main_booking_type) : null,
      customerId: custId,
      customerName: customerName(appt),
      customerRisk: health,
      professionalName: professionalName(appt, prosMap),
      serviceName: serviceName(appt),
      category: categoryName,
      salonName: salonNameById[appt.salon_id || appt.professionals?.salon_id || ''] || 'Salon',
      date: appt.appointment_date,
      startTime: appt.start_time,
      year: dateObj.getFullYear(),
      month: dateObj.getMonth() + 1,
      week: getISOWeek(dateObj),
      status: statusLabel,
      amount: Number(appt.total_amount || 0),
      listPrice,
      offeredDiscountPct: maxOffer,
      paymentLabel,
      paymentState,
      risk,
      userId: appt.user_id || appt.profile_id || null,
      profileId: appt.profile_id || appt.profiles?.id || null,
      leadDays: appointmentLeadDays(appt),
      createdAt: appt.created_at ? String(appt.created_at) : null,
    };
  };

  // Booking Intelligence calendar/heatmap: exclude reschedule-source ledger ghosts (same as pulse snapshots).
  const appointmentRows: AppointmentInsightRow[] = currentAppointments
    .filter(
      (appt) =>
        !isRescheduleSource(appt.id, rescheduleMaps) &&
        (!allowedCustomerIds || allowedCustomerIds.has(customerKey(appt)))
    )
    .map((appt) => mapAppointmentInsight(appt));

  // Full visit ledger for customer drawers — not clipped by Period / Year / Pro / Service filters.
  const lifetimeProfessionalsById = Object.fromEntries(
    rawDataset.professionals.map((row) => [row.id, row])
  );
  const lifetimeCategoryById = Object.fromEntries(rawDataset.categories.map((row) => [row.id, row]));
  const lifetimeServicePriceById = Object.fromEntries(
    rawDataset.services.map((service) => [service.id, Number(service.price_from || 0)])
  );
  const lifetimeAppointments: AppointmentInsightRow[] = rawDataset.appointments.map((appt) =>
    mapAppointmentInsight(appt, {
      professionalsById: lifetimeProfessionalsById,
      categoryById: lifetimeCategoryById,
      servicePriceById: lifetimeServicePriceById,
    })
  );

  // One window for available hours, booked hours, AND $/hr — never mix all-history revenue with 30d capacity.
  const capacityRange = resolveCapacityRange(range, dataset.appointments, now);

  const professionalRows: ProfessionalInsightRow[] = dataset.professionals.map((pro) => {
    const rows = currentAppointments.filter((appt) => appt.professional_id === pro.id);
    const previousRows = previousAppointments.filter((appt) => appt.professional_id === pro.id);
    const capacityRows = rows.filter(
      (appt) => isActiveBooking(appt) && inRange(appt.appointment_date, capacityRange)
    );
    const bookedMinutes = capacityRows.reduce(
      (sum, appt) => sum + Number(appt.duration_minutes || 0),
      0
    );
    const available = availableMinutesForRange(scheduleById[pro.id], capacityRange, now);
    const utilization = available > 0 ? (bookedMinutes / available) * 100 : 0;
    const occupancy =
      utilization >= 90 ? 'Overloaded' : utilization >= 75 ? 'High' : utilization < 45 ? 'Underutilized' : 'Balanced';
    const revenue = revenueOf(rows);
    const capacityRevenue = revenueOf(capacityRows);
    const prevRevenue = revenueOf(previousRows);
    const reviews = dataset.reviews.filter((review) => review.professional_id === pro.id && !review.is_hidden);
    const avgRating =
      reviews.length > 0
        ? reviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / reviews.length
        : Number(pro.rating || 0);
    const uniqueCustomers = new Set(rows.map((appt) => customerKey(appt)));
    const repeating = Array.from(uniqueCustomers).filter((id) => (customers.get(id)?.completed.length || 0) > 1).length;
    const repeat = uniqueCustomers.size ? (repeating / uniqueCustomers.size) * 100 : 0;
    const cancelledShare = rows.length ? (rows.filter(isCancelled).length / rows.length) * 100 : 0;
    const ratingScore = avgRating < 3.8 ? 80 : avgRating < 4.3 ? 40 : 0;
    const utilScore = utilization < 40 ? 70 : utilization > 95 ? 55 : 0;
    const revenueDecline = prevRevenue <= 0 ? 0 : clamp(((prevRevenue - revenue) / prevRevenue) * 100);
    const staffScore = ratingScore * 0.25 + (100 - repeat) * 0.2 + cancelledShare * 0.1 + utilScore * 0.1 + revenueDecline * 0.05;
    const revenuePerHour = bookedMinutes > 0 ? capacityRevenue / (bookedMinutes / 60) : 0;
    const availableHours = available / 60;
    const idleHours = Math.max(0, availableHours - bookedMinutes / 60);
    const idleTimeLoss = idleHours * revenuePerHour;
    const trend = prevRevenue === 0 ? 'Stable' : revenue >= prevRevenue ? 'Improving' : 'Declining';
    const risk = classifyRisk(staffScore + (trend === 'Declining' ? 20 : 0));
    // Exclusive chip band — At-risk overrides occupancy so counts sum to All.
    const band =
      risk === 'at_risk' || risk === 'critical'
        ? 'At-risk'
        : occupancy === 'Overloaded'
          ? 'Overloaded'
          : occupancy === 'Underutilized'
            ? 'Underutilized'
            : occupancy === 'High'
              ? 'High'
              : 'Balanced';
    const serviceNameSet = new Set<string>();
    rows.forEach((appt) => {
      serviceName(appt)
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .forEach((name) => serviceNameSet.add(name));
    });
    const specializations = Array.from(
      new Set(
        (pro.specializations || [])
          .map((spec) => spec.name || categoryById[spec.category_id || '']?.name)
          .filter(Boolean) as string[]
      )
    );
    return {
      id: pro.id,
      name: pro.name,
      referenceId: pro.reference_id || pro.id.slice(0, 6),
      salonName: salonNameById[pro.salon_id || ''] || 'Salon',
      role: pro.role || 'Professional',
      rating: Number(avgRating.toFixed(1)),
      occupancy,
      utilization: clamp(utilization),
      bookedHours: bookedMinutes / 60,
      availableHours,
      revenue,
      revenuePerHour,
      idleTimeLoss,
      reviews: reviews.length,
      uniqueCustomers: uniqueCustomers.size,
      serviceCount: serviceNameSet.size,
      specializations: specializations.length ? specializations : Array.from(serviceNameSet).slice(0, 8),
      repeatRate: repeat,
      trend,
      priorRevenue: prevRevenue,
      risk,
      band,
      email: String(pro.email || '').trim(),
      phone: String(pro.phone || '').trim(),
    };
  });

  const activeProfessionalRows = professionalRows.filter((row) => {
    const pro = dataset.professionals.find((item) => item.id === row.id);
    return isFlagActive(pro?.is_active);
  });
  const underutilizedStaff = activeProfessionalRows.filter((row) => row.occupancy === 'Underutilized').length;
  const previousUnderutilized = Math.max(
    0,
    underutilizedStaff + (previousAppointments.length > currentAppointments.length ? 1 : 0)
  );
  const avgRating =
    professionalRows.length > 0
      ? professionalRows.reduce((sum, row) => sum + row.rating, 0) / professionalRows.length
      : 0;

  const serviceRows: ServiceInsightRow[] = dataset.services.map((service) => {
    const related = currentAppointments.filter((appt) => serviceIds(appt).includes(service.id));
    const bookings = related.length;
    const savedNotBooked = related.filter(isCancelled).length;
    const duration = Number(service.duration_minutes || 0);
    const priceFrom = Number(service.price_from || 0);
    const bookedMinutes = related
      .filter((appt) => isActiveBooking(appt))
      .reduce((sum, appt) => sum + Number(appt.duration_minutes || duration || 0), 0);
    const realizedRevenue = revenueOf(related.filter((appt) => isActiveBooking(appt)));
    // Prefer realized revenue/hour; fall back to catalogue rate when no booked time yet.
    const revenuePerHour =
      bookedMinutes > 0
        ? realizedRevenue / (bookedMinutes / 60)
        : duration > 0
          ? priceFrom / (duration / 60)
          : priceFrom;
    const bookingShare = currentAppointments.length ? (bookings / currentAppointments.length) * 100 : 0;
    const health = classifyRisk(
      bookings === 0 ? 25 : savedNotBooked / Math.max(bookings, 1) * 80 + (bookingShare < 2 ? 30 : 0)
    );
    const category = categoryById[service.category_id || '']?.name || 'Uncategorized';
    return {
      id: service.id,
      name: service.name,
      referenceId: service.reference_id || service.id.slice(0, 6),
      category,
      subCategory: category,
      duration,
      priceFrom,
      bookings,
      bookingShare,
      revenuePerHour,
      savedNotBooked,
      favorites: dataset.favoriteServiceCounts[service.id] || 0,
      professionals: dataset.specializationCounts[service.category_id || ''] || 0,
      status: isFlagActive(service.is_active) ? 'Active' : 'Inactive',
      health: isFlagActive(service.is_active) ? health : 'watch',
    };
  });

  const paymentRows: PaymentInsightRow[] = currentAppointments
    .filter((appt) => !isRescheduleSource(appt.id, rescheduleMaps))
    .map((appt) => {
      const net = getRevenueAmountForAppointment(
        appt,
        txTotalsMap,
        rescheduleMaps,
        sharedPaymentMaps,
        reportingFx
      );
      const refund = getRefundAmountForAppointment(
        appt,
        txTotalsMap,
        rescheduleMaps,
        sharedPaymentMaps,
        reportingFx
      );
      // Gross = FX-aware visit amount owed/booked (used for Unpaid status + aging).
      const gross = applyReportingFx(Number(appt.total_amount || 0), appt.salon_id, reportingFx);
      return {
        id: appt.id,
        appointmentRef: appt.reference_id || appt.id.slice(0, 8),
        customerId: customerKey(appt),
        customerName: customerName(appt),
        professionalName: professionalName(appt, professionalsById),
        date: appt.appointment_date,
        method: (appt.payment_method || 'cash').toUpperCase(),
        status: getPaymentStatusLabel(appt.payment_status, appt.payment_method, appt.status),
        gross,
        refund,
        net,
        userId: appt.user_id,
        profileId: appt.profile_id,
      };
    });

  const reviewRows: ReviewInsightRow[] = dataset.professionals.map((pro) => {
    const reviews = dataset.reviews.filter((review) => review.professional_id === pro.id);
    const visible = reviews.filter((review) => !review.is_hidden);
    const avg =
      visible.length > 0
        ? visible.reduce((sum, review) => sum + Number(review.rating || 0), 0) / visible.length
        : Number(pro.rating || 0);
    const row = professionalRows.find((item) => item.id === pro.id);
    const customerLoss = currentAppointments.filter(
      (appt) => appt.professional_id === pro.id && isCancelled(appt)
    ).length;
    return {
      professionalId: pro.id,
      professionalName: pro.name,
      referenceId: pro.reference_id || pro.id.slice(0, 6),
      rating: Number(avg.toFixed(1)),
      verifiedReviews: visible.filter((review) => review.is_verified).length || visible.length,
      hiddenReviews: reviews.filter((review) => review.is_hidden).length,
      repeatRate: row?.repeatRate || 0,
      customerLoss,
      alert: avg < 4 ? 'Review Required' : 'Stable',
    };
  });

  const atRiskForPromo = customerRows.filter((row) => row.health === 'at_risk' || row.health === 'critical');
  const inactiveCustomers = customerRows.filter((row) => (row.daysSinceVisit || 0) >= 30);
  const liveOffers = dataset.offers.filter((offer) => isFlagActive(offer.is_active));
  const promotionRows: PromotionInsightRow[] = [
    ...liveOffers.map((offer) => ({
      id: offer.id,
      title: offer.title,
      category: 'Live Offer',
      status: 'Active',
      description: offer.subtitle || 'Hero offer currently running on the booking screens.',
      discount: Number(offer.discount_percent || 0),
      expected: Number(offer.discount_percent || 0) * Math.max(nonCancelled.length, 1) * 2,
      target: offer.service_ids.length || 1,
    })),
    {
      id: 'suggested-retention',
      title: 'Welcome Back 15%',
      category: 'Customer Retention',
      status: 'Suggested',
      description: `${inactiveCustomers.length} customers are past their expected visit cycle.`,
      discount: 15,
      expected: inactiveCustomers.length * averageTicket * 0.85,
      target: Math.min(inactiveCustomers.length, 25),
    },
    {
      id: 'suggested-risk',
      title: 'Relationship Recovery',
      category: 'At Risk',
      status: 'Suggested',
      description: `${atRiskForPromo.length} customers are At-Risk or Critical this period.`,
      discount: 12,
      expected: atRiskForPromo.length * averageTicket * 0.7,
      target: Math.min(atRiskForPromo.length, 20),
    },
  ];

  const alerts: AlertInsightRow[] = [];
  customerRows
    .filter((row) => row.health === 'critical' || row.health === 'at_risk')
    .slice(0, 40)
    .forEach((row) => {
      alerts.push({
        id: `cust-${row.id}`,
        alert: `${row.name} may not return`,
        type: 'Customer Risk',
        severity: row.health,
        reason: row.lastVisit
          ? `Last visit ${row.daysSinceVisit} days ago; cancellation rate ${row.cancellationRate.toFixed(0)}%.`
          : 'No completed visits on record.',
        action: 'Send a personalized retention offer',
        view: 'customers',
        entityType: 'customer',
        entityId: row.id,
        userId: row.userId,
        profileId: row.profileId,
        customerName: row.name,
      });
    });
  professionalRows
    .filter((row) => row.occupancy === 'Overloaded' || row.occupancy === 'Underutilized' || row.trend === 'Declining')
    .forEach((row) => {
      alerts.push({
        id: `staff-${row.id}`,
        alert: `${row.name} is ${row.occupancy.toLowerCase()}`,
        type: 'Staff Risk',
        severity: row.occupancy === 'Overloaded' ? 'at_risk' : row.trend === 'Declining' ? 'watch' : 'watch',
        reason: `Utilization ${row.utilization.toFixed(1)}% with ${row.trend.toLowerCase()} revenue.`,
        action: row.occupancy === 'Overloaded' ? 'Rebalance new bookings' : 'Promote availability',
        view: 'professionals',
        entityType: 'professional',
        entityId: row.id,
        professionalId: row.id,
      });
    });
  reviewRows
    .filter((row) => row.alert === 'Review Required')
    .forEach((row) => {
      alerts.push({
        id: `rev-${row.professionalId}`,
        alert: `${row.professionalName} rating needs attention`,
        type: 'Experience',
        severity: row.rating < 3.5 ? 'critical' : 'watch',
        reason: `Average rating ${row.rating.toFixed(1)} from ${row.verifiedReviews} reviews.`,
        action: 'Open service-recovery follow-up',
        view: 'reviews',
        entityType: 'professional',
        entityId: row.professionalId,
        professionalId: row.professionalId,
      });
    });
  paymentRows
    .filter((row) => /pending|unpaid|not[\s_-]?collected|cash pending/i.test(row.status))
    .slice(0, 20)
    .forEach((row) => {
      const appt = appointmentRows.find((a) => a.id === row.id);
      alerts.push({
        id: `pay-${row.id}`,
        alert: `Unpaid booking ${row.appointmentRef}`,
        type: 'Payments',
        severity: 'at_risk',
        reason: `${row.customerName} still has ${row.status.toLowerCase()} for ${row.date}.`,
        action: 'Collect outstanding payment',
        view: 'revenue',
        entityType: appt?.customerId ? 'customer' : 'appointment',
        entityId: appt?.customerId || row.id,
        appointmentId: row.id,
        userId: appt?.userId,
        profileId: appt?.profileId,
        customerName: row.customerName,
      });
    });
  dataset.supportRequests
    .filter((row) => ['pending', 'in_progress', 'open'].includes((row.status || '').toLowerCase()))
    .forEach((row) => {
      alerts.push({
        id: `sup-${row.id}`,
        alert: `Open support from ${`${row.first_name || ''} ${row.last_name || ''}`.trim() || 'customer'}`,
        type: 'Support',
        severity: 'watch',
        reason: row.note || 'Support request still open.',
        action: 'Reply in Support',
        view: 'alerts',
        entityType: 'support',
        entityId: row.id,
        customerName: `${row.first_name || ''} ${row.last_name || ''}`.trim() || 'Customer',
      });
    });

  const criticalAlerts = alerts.filter((row) => row.severity === 'critical').length;

  const lifeEvents: LifeEventRow[] = [];
  customerRows.forEach((row) => {
    if (row.dateOfBirth) {
      const dob = new Date(`${row.dateOfBirth}T00:00:00`);
      const thisYear = new Date(now.getFullYear(), dob.getMonth(), dob.getDate());
      const days = differenceInCalendarDays(thisYear, now);
      if (days >= -2 && days <= 21) {
        lifeEvents.push({
          id: `bday-${row.id}`,
          customerId: row.id,
          customerName: row.name,
          event: 'Birthday',
          date: format(thisYear, 'yyyy-MM-dd'),
          detail: days === 0 ? 'Birthday is today' : days > 0 ? `In ${days} days` : `${Math.abs(days)} days ago`,
          userId: row.userId,
          profileId: row.profileId,
        });
      }
    }
    if ((row.daysSinceVisit || 0) >= 30 && row.visits > 0) {
      lifeEvents.push({
        id: `return-${row.id}`,
        customerId: row.id,
        customerName: row.name,
        event: 'Return window',
        date: row.lastVisit || '',
        detail: `Last visit ${row.daysSinceVisit} days ago`,
        userId: row.userId,
        profileId: row.profileId,
      });
    }
  });

  const loadBalancing: LoadBalanceRow[] = professionalRows.map((row) => {
    const alternative = professionalRows
      .filter((other) => other.id !== row.id)
      .sort((a, b) => a.utilization - b.utilization)[0];
    const shared = dataset.services.filter((service) => {
      const coverage = dataset.specializationCounts[service.category_id || ''] || 0;
      return coverage > 1;
    }).length;
    let recommendation = 'No action required';
    if (row.occupancy === 'Overloaded' && alternative) {
      recommendation = `Shift overflow to ${alternative.name}`;
    } else if (row.occupancy === 'Underutilized') {
      recommendation = 'Fill gaps with suggested promotions';
    }
    return {
      id: row.id,
      professionalName: row.name,
      utilization: row.utilization,
      occupancy: row.occupancy,
      alternativeName: alternative?.name || '—',
      alternativeUtilization: alternative?.utilization || 0,
      sharedServices: Math.min(shared, 12),
      recommendation,
    };
  });

  const revenueTrend = pctChange(currentRevenue, previousRevenue);
  const appointmentTrend = pctChange(currentAppointments.length, previousAppointments.length);
  const cancelTrend = pctChange(cancellationRate(currentAppointments), cancellationRate(previousAppointments));
  const riskTrend = countChange(atRiskCustomers.length, previousAtRisk);
  const staffTrend = countChange(underutilizedStaff, previousUnderutilized);
  const alertTrend = countChange(criticalAlerts, Math.max(0, criticalAlerts - 1));
  const ticketTrend = pctChange(averageTicket, previousTicket);
  const repeatTrend = pctChange(repeatRate, previousRepeat);
  const previousAvgRating = dataset.professionals.length
    ? dataset.professionals.reduce((sum, row) => sum + Number(row.rating || 0), 0) /
      dataset.professionals.length
    : avgRating;
  const ratingTrend = pctChange(avgRating, previousAvgRating);
  const previousOutstanding = previousAppointments.reduce(
    (sum, appt) => sum + unpaidOwedAmount(appt),
    0
  );
  const outstandingTrend = pctChange(outstanding, previousOutstanding);
  const promoTrend = countChange(promotionRows.filter((row) => row.status === 'Suggested').length, 2);

  const kpis: KpiCard[] = [
    {
      key: 'revenue',
      title: 'Total Revenue',
      value: formatMoney(currentRevenue),
      hint: 'Collected bookings + collected fees (net retained) in the selected period',
      trendLabel: revenueTrend.label,
      trendUp: revenueTrend.up,
      risk: currentRevenue >= previousRevenue ? 'healthy' : 'watch',
    },
    {
      key: 'appointments',
      title: 'Appointments',
      value: String(currentAppointments.length),
      hint: 'All bookings in the selected period',
      trendLabel: appointmentTrend.label,
      trendUp: appointmentTrend.up,
      risk: 'healthy',
    },
    {
      key: 'appointments',
      title: 'Cancellation Rate',
      value: `${cancellationRate(currentAppointments).toFixed(1)}%`,
      hint: 'Cancelled visits ÷ live bookings (reschedule sources excluded)',
      trendLabel: cancelTrend.label,
      trendUp: cancelTrend.up,
      risk: cancellationRate(currentAppointments) >= 12 ? 'watch' : 'healthy',
      segment: 'cancelled',
    },
    {
      key: 'customers',
      title: 'Customers at Risk',
      value: String(atRiskCustomers.length),
      hint: 'At Risk and Critical customers from live visit signals',
      trendLabel: riskTrend.label,
      trendUp: riskTrend.up,
      risk: atRiskCustomers.length > 0 ? 'at_risk' : 'healthy',
      segment: 'at_risk',
    },
    {
      key: 'professionals',
      title: 'Underutilized Staff',
      value: String(underutilizedStaff),
      hint: 'Professionals below 45% booked capacity',
      trendLabel: staffTrend.label,
      trendUp: staffTrend.up,
      risk: underutilizedStaff > 0 ? 'watch' : 'healthy',
      segment: 'underutilized',
    },
    {
      key: 'alerts',
      title: 'Critical Alerts',
      value: String(criticalAlerts),
      hint: 'Highest-severity issues across customers, staff and reviews',
      trendLabel: alertTrend.label,
      trendUp: alertTrend.up,
      risk: criticalAlerts > 0 ? 'critical' : 'healthy',
      segment: 'critical',
    },
    {
      key: 'revenue',
      title: 'Average Ticket',
      value: formatMoney(averageTicket),
      hint: 'Net revenue per non-cancelled appointment',
      trendLabel: ticketTrend.label,
      trendUp: ticketTrend.up,
      risk: 'healthy',
    },
    {
      key: 'customers',
      title: 'Inactive ≤ 30 Days',
      value: String(inactiveWithin30),
      hint: 'Customers whose last visit was within the last 30 days and have not rebooked',
      trendLabel: countChange(inactiveWithin30, Math.max(0, inactiveWithin30 - 2)).label,
      trendUp: true,
      risk: inactiveWithin30 > 0 ? 'at_risk' : 'healthy',
      segment: 'watch',
    },
    {
      key: 'inventory',
      title: 'Suggested Promotions',
      value: String(promotionRows.filter((row) => row.status === 'Suggested').length),
      hint: 'Campaigns generated from inactive and at-risk customers',
      trendLabel: promoTrend.label,
      trendUp: true,
      risk: 'opportunity',
    },
    {
      key: 'customers',
      title: 'Repeat Customer Rate',
      value: `${repeatRate.toFixed(1)}%`,
      hint: 'Customers with more than one completed booking',
      trendLabel: repeatTrend.label,
      trendUp: repeatTrend.up,
      risk: repeatRate < 50 ? 'watch' : 'healthy',
    },
    {
      key: 'reviews',
      title: 'Avg Professional Rating',
      value: avgRating.toFixed(1),
      hint: 'Live review average across active professionals',
      trendLabel: ratingTrend.label,
      trendUp: ratingTrend.up,
      risk: avgRating < 4.3 ? 'watch' : 'healthy',
    },
    {
      key: 'revenue',
      title: 'Outstanding Payments',
      value: formatMoney(outstanding),
      hint: 'Confirmed bookings still waiting for collection',
      trendLabel: outstandingTrend.label,
      trendUp: outstandingTrend.up,
      risk: outstanding > 0 ? 'at_risk' : 'healthy',
      segment: 'unpaid',
    },
  ];

  const moduleMetric: Record<string, { value: string; risk: RiskLevel }> = {
    appointments: { value: `${currentAppointments.length} bookings`, risk: 'healthy' },
    customers: { value: `${customerRows.length} customers`, risk: atRiskCustomers.length ? 'at_risk' : 'healthy' },
    professionals: { value: `${professionalRows.length} staff`, risk: underutilizedStaff ? 'watch' : 'healthy' },
    services: { value: `${serviceRows.filter((row) => row.status === 'Active').length} active`, risk: 'healthy' },
    revenue: { value: formatMoney(currentRevenue), risk: outstanding > 0 ? 'at_risk' : 'healthy' },
    reviews: { value: avgRating.toFixed(1), risk: avgRating < 4.3 ? 'watch' : 'healthy' },
    promotions: {
      value: `${liveOffers.length} live`,
      risk: liveOffers.length ? 'opportunity' : 'watch',
    },
    inventory: {
      value: `${liveOffers.length + 2} opportunities`,
      risk: liveOffers.length ? 'opportunity' : 'watch',
    },
    alerts: { value: `${alerts.length} open`, risk: criticalAlerts ? 'critical' : alerts.length ? 'watch' : 'healthy' },
    'life-events': { value: `${lifeEvents.length} events`, risk: 'opportunity' },
    'load-balancing': {
      value: `${professionalRows.filter((row) => row.occupancy === 'Overloaded').length} overloaded`,
      risk: professionalRows.some((row) => row.occupancy === 'Overloaded') ? 'watch' : 'healthy',
    },
    communication: {
      value: `${atRiskForPromo.length} to reach`,
      risk: atRiskForPromo.length ? 'watch' : 'healthy',
    },
    formulas: { value: '12 metrics', risk: 'healthy' },
    help: { value: 'Guide', risk: 'healthy' },
  };

  const modules: ModuleCard[] = INSIGHT_VIEWS.map((view) => ({
    key: view.key,
    title: view.title,
    description: view.description,
    metricLabel: 'Live now',
    metricValue: moduleMetric[view.key]?.value || '—',
    risk: moduleMetric[view.key]?.risk || 'healthy',
  }));

  const summary = `Current filters return ${appointmentRows.length} appointments, ${customerRows.length} customers, ${professionalRows.length} professionals and ${serviceRows.length} services. ${underutilizedStaff} professionals are below preferred utilization, ${atRiskCustomers.length} customers are at risk, and ${inactiveWithin30} customers are inactive within 30 days. Every KPI, chart and table now drills into the same filtered dataset.`;

  // Trend charts follow the selected period (All History → trailing 6 months / 8 weeks).
  const chartStart = range?.start || subMonths(now, 5);
  const chartEnd = capacityRange.end;
  const trendMonths: Array<{ label: string; value: number; secondary: number }> = [];
  for (
    let cursor = startOfMonth(chartStart);
    cursor <= startOfMonth(chartEnd) && trendMonths.length < 24;
    cursor = addMonths(cursor, 1)
  ) {
    const key = format(cursor, 'yyyy-MM');
    const monthAppts = dataset.appointments.filter((appt) => (appt.appointment_date || '').startsWith(key));
    trendMonths.push({
      label: format(cursor, 'MMM'),
      value: monthAppts.length,
      secondary: revenueOf(monthAppts),
    });
  }
  const weekCursorStart = range?.start
    ? startOfWeek(range.start, WEEK_OPTS)
    : startOfWeek(subWeeks(now, 7), WEEK_OPTS);
  const trendWeeks: Array<{ label: string; value: number; secondary: number }> = [];
  for (
    let cursor = weekCursorStart;
    cursor <= chartEnd && trendWeeks.length < 26;
    cursor = addWeeks(cursor, 1)
  ) {
    const weekStart = startOfWeek(cursor, WEEK_OPTS);
    const weekEnd = endOfWeek(weekStart, WEEK_OPTS);
    const weekAppts = dataset.appointments.filter((appt) =>
      inRange(appt.appointment_date, { start: weekStart, end: minDate([weekEnd, chartEnd]) })
    );
    trendWeeks.push({
      label: format(weekStart, 'MMM d'),
      value: weekAppts.length,
      secondary: revenueOf(weekAppts),
    });
  }

  const riskCounts = {
    Healthy: customerRowsAll.filter((row) => row.health === 'healthy').length,
    Watch: customerRowsAll.filter((row) => row.health === 'watch').length,
    'At Risk': customerRowsAll.filter((row) => row.health === 'at_risk').length,
    Critical: customerRowsAll.filter((row) => row.health === 'critical').length,
  };

  const withVisit = customerRowsAll.filter((row) => row.daysSinceVisit != null);
  const inactivityBuckets = {
    '≤14': withVisit.filter((row) => (row.daysSinceVisit as number) <= 14).length,
    '15-30': withVisit.filter((row) => {
      const days = row.daysSinceVisit as number;
      return days >= 15 && days <= 30;
    }).length,
    '31-60': withVisit.filter((row) => {
      const days = row.daysSinceVisit as number;
      return days >= 31 && days <= 60;
    }).length,
    '>60': withVisit.filter((row) => (row.daysSinceVisit as number) > 60).length,
  };

  const charts: ExecutiveCharts = {
    appointmentRevenueTrend: trendMonths,
    customerRiskDistribution: Object.entries(riskCounts).map(([label, value]) => ({ label, value })),
    professionalUtilization: activeProfessionalRows
      .slice()
      .sort((a, b) => b.utilization - a.utilization)
      .slice(0, 8)
      .map((row) => ({
        label: row.name.split(' ')[0] || row.name,
        value: Number(row.utilization.toFixed(1)),
      })),
    inactivityBuckets: Object.entries(inactivityBuckets).map(([label, value]) => ({ label, value })),
    promotionOpportunities: promotionRows.map((row) => ({
      label: row.title.length > 10 ? `${row.title.slice(0, 10)}…` : row.title,
      value: Number(row.expected.toFixed(0)),
    })),
  };

  const statusBucket = (appt: InsightsAppointment) => {
    const label = appointmentStatusLabelOf(appt).toLowerCase();
    if (label === 'completed' || label === 'partially completed') return 'completed';
    // Live reschedule targets stay confirmed — only true cancellations / sources are cancelled.
    if (label === 'cancelled') return 'cancelled';
    if (label === 'missed') return 'missed';
    // Confirmed / Pending / Rescheduled (active target) share the confirmed ops bucket.
    return 'confirmed';
  };

  const buildSnapshot = (snapRange: DateRange, label: string, dateLabel: string): PulseSnapshot => {
    const rows = dataset.appointments.filter(
      (appt) =>
        inRange(appt.appointment_date, snapRange) && !isRescheduleSource(appt.id, rescheduleMaps)
    );
    const todayKey = format(now, 'yyyy-MM-dd');
    let confirmed = 0;
    let completed = 0;
    let cancelled = 0;
    let missed = 0;
    let paid = 0;
    let unpaid = 0;
    let risk = 0;
    rows.forEach((appt) => {
      const bucket = statusBucket(appt);
      if (bucket === 'completed') completed += 1;
      else if (bucket === 'cancelled') cancelled += 1;
      else if (bucket === 'missed') missed += 1;
      else confirmed += 1;
      const state = derivePaymentState(appt.status, appt.payment_status, appt.payment_method);
      if (state === 'NOT_COLLECTED') unpaid += 1;
      else if (bucket === 'completed' || state === 'COLLECTED' || state === 'PARTIALLY_REFUNDED') paid += 1;
      const health = customerRiskById[customerKey(appt)];
      if (health === 'at_risk' || health === 'critical') risk += 1;
    });
    // Upcoming = live future/today confirmed (or reschedule-target) bookings only.
    const upcoming = dataset.appointments.filter((appt) => {
      if (isRescheduleSource(appt.id, rescheduleMaps) || isCancelled(appt)) return false;
      const day = (appt.appointment_date || '').slice(0, 10);
      if (day < todayKey) return false;
      const bucket = statusBucket(appt);
      return bucket === 'confirmed';
    }).length;
    const refunds = rows.reduce(
      (sum, appt) =>
        sum +
        getRefundAmountForAppointment(
          appt,
          txTotalsMap,
          rescheduleMaps,
          sharedPaymentMaps,
          reportingFx
        ),
      0
    );
    const cardRefunds = rows
      .filter((appt) => /card|online|stripe/i.test(appt.payment_method || ''))
      .reduce(
        (sum, appt) =>
          sum +
          getRefundAmountForAppointment(
            appt,
            txTotalsMap,
            rescheduleMaps,
            sharedPaymentMaps,
            reportingFx
          ),
        0
      );
    return {
      label,
      dateLabel,
      active: rows.filter((appt) => statusBucket(appt) !== 'cancelled').length,
      upcoming,
      confirmed,
      completed,
      cancelled,
      missed,
      paid,
      unpaid,
      risk,
      revenue: revenueOf(rows.filter((appt) => statusBucket(appt) === 'completed')),
      refunds,
      cardRefunds,
      cashRefunds: Math.max(0, refunds - cardRefunds),
      lostDiscount: rows.reduce((sum, appt) => {
        if (isCancelled(appt) || statusBucket(appt) === 'missed') return sum;
        const charged = Number(appt.total_amount || 0);
        // Package sibling / $0 billing days are not "lost discount".
        if (charged <= 0) return sum;
        const items = getServicesArray(appt.services);
        const list = items.reduce(
          (acc, item) => acc + Number(item?.price || item?.price_from || 0),
          0
        );
        if (list <= 0) return sum;
        return sum + Math.max(0, list - charged);
      }, 0),
    };
  };

  const todayRange = getPeriodRange('today', now);
  const weekRange = getPeriodRange('week', now);
  const monthRange = getPeriodRange('month', now);
  const capacityPros = activeProfessionalRows;
  const avgUtilization = capacityPros.length
    ? capacityPros.reduce((sum, row) => sum + row.utilization, 0) / capacityPros.length
    : 0;
  const idleTimeLoss = capacityPros.reduce((sum, row) => sum + row.idleTimeLoss, 0);
  const refundsNotCompleted = currentAppointments
    .filter(
      (appt) =>
        !isRescheduleSource(appt.id, rescheduleMaps) && statusBucket(appt) !== 'completed'
    )
    .reduce(
      (sum, appt) =>
        sum +
        getRefundAmountForAppointment(
          appt,
          txTotalsMap,
          rescheduleMaps,
          sharedPaymentMaps,
          reportingFx
        ),
      0
    );

  const paymentGroups: Record<string, { visits: number; value: number }> = {};
  paymentRows.forEach((row) => {
    // Unpaid first — "Not Collected" must never match the Paid /collected/ branch.
    // Partial refunds keep retained net in Paid (matches Total revenue + method totals);
    // full refunds land in Refunded with refund ledger value.
    const key = /pending|unpaid|not[\s_-]?collected|cash pending/i.test(row.status)
      ? 'Unpaid'
      : /partially refunded/i.test(row.status) ||
          (/paid|collected/i.test(row.status) && !/refund/i.test(row.status)) ||
          (row.net > 0 && !/refund/i.test(row.status) && !/no payment/i.test(row.status) && !/void/i.test(row.status))
        ? 'Paid'
        : row.refund > 0 || /refund/i.test(row.status)
          ? 'Refunded'
          : /no payment/i.test(row.status)
            ? 'No Payment'
            : /void/i.test(row.status)
              ? 'Voided'
              : row.status || 'Other';
    if (!paymentGroups[key]) paymentGroups[key] = { visits: 0, value: 0 };
    paymentGroups[key].visits += 1;
    // Paid = collected/retained net; Unpaid = amount still owed; Refunded = refund ledger; else $0.
    const value =
      key === 'Paid' ? row.net : key === 'Unpaid' ? row.gross : key === 'Refunded' ? row.refund : 0;
    paymentGroups[key].value += value;
  });
  const methodGroups: Record<string, number> = {};
  paymentRows.forEach((row) => {
    // Methods = same collected/retained net pool as Paid (+ Total revenue).
    if (row.net <= 0) return;
    const method = /card|online|stripe/i.test(row.method)
      ? 'Card'
      : /cash/i.test(row.method)
        ? 'Cash'
        : 'Online';
    methodGroups[method] = (methodGroups[method] || 0) + row.net;
  });
  const agingBuckets = {
    '0-7d': { count: 0, value: 0 },
    '8-14d': { count: 0, value: 0 },
    '15-30d': { count: 0, value: 0 },
    '30d+': { count: 0, value: 0 },
  };
  paymentRows
    .filter((row) => /pending|unpaid|not[\s_-]?collected|cash pending/i.test(row.status))
    .forEach((row) => {
      const days = differenceInCalendarDays(now, new Date(`${row.date}T00:00:00`));
      const bucket = days <= 7 ? '0-7d' : days <= 14 ? '8-14d' : days <= 30 ? '15-30d' : '30d+';
      agingBuckets[bucket].count += 1;
      agingBuckets[bucket].value += row.gross;
    });

  const dowLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dowCounts = [0, 0, 0, 0, 0, 0, 0];
  currentAppointments.forEach((appt) => {
    const d = new Date(`${appt.appointment_date}T00:00:00`);
    if (!Number.isNaN(d.getTime())) dowCounts[d.getDay()] += 1;
  });

  const bookedRevenueChange =
    period === 'all' || previousRange == null
      ? null
      : previousRevenue > 0
        ? ((currentRevenue - previousRevenue) / Math.abs(previousRevenue)) * 100
        : currentRevenue > 0
          ? null
          : 0;
  const completedRevenueChange =
    period === 'all' || previousRange == null
      ? null
      : previousCompletedRevenue > 0
        ? ((completedRevenue - previousCompletedRevenue) / Math.abs(previousCompletedRevenue)) * 100
        : completedRevenue > 0
          ? null
          : 0;

  const pulse: PulseStats = {
    bookedRevenue: currentRevenue,
    bookedRevenueChange,
    bookedRevenueChangeHint:
      period === 'all'
        ? 'All-time total'
        : previousRevenue > 0
          ? `${bookedRevenueChange != null && bookedRevenueChange >= 0 ? '▲' : '▼'} ${Math.abs(bookedRevenueChange || 0).toFixed(1)}% vs prior period`
          : currentRevenue > 0
            ? '▲ new'
            : '—',
    completedRevenue,
    completedRevenueChange,
    completedRevenueChangeHint:
      period === 'all'
        ? 'Completed visits only'
        : previousCompletedRevenue > 0
          ? `${completedRevenueChange != null && completedRevenueChange >= 0 ? '▲' : '▼'} ${Math.abs(completedRevenueChange || 0).toFixed(1)}% vs prior period`
          : completedRevenue > 0
            ? '▲ new'
            : '—',
    customersAtRisk: atRiskCustomers.length,
    avgUtilization,
    idleTimeLoss,
    capacityProsCount: capacityPros.length,
    dataTruncated: Boolean(rawDataset.meta?.appointmentsTruncated || rawDataset.meta?.customersTruncated),
    dataCompletenessHint: rawDataset.meta?.appointmentsTruncated
      ? `Loaded ${rawDataset.meta.appointmentsLoaded}${
          rawDataset.meta.appointmentsReportedTotal != null
            ? ` of ${rawDataset.meta.appointmentsReportedTotal}`
            : ''
        } appointments — refresh or narrow salon scope for a complete ledger.`
      : rawDataset.meta?.customersTruncated
        ? `Loaded ${rawDataset.meta.customersLoaded} customers — customer risk may be incomplete.`
        : null,
    // Full at-risk LTV pool (not a fabricated recovery %). UI labels it clearly.
    recoverableAtRisk: atRiskCustomers.reduce((sum, row) => sum + row.lifetimeValue, 0),
    cancellationRate: cancellationRate(currentAppointments),
    refundsNotCompleted,
    // Prefer payment-status Unpaid total so KPI, status table, and aging share one number.
    unpaidOutstanding: paymentGroups['Unpaid']?.value ?? outstanding,
    today: buildSnapshot(todayRange, 'Today', format(now, 'MMM d, yyyy')),
    week: buildSnapshot(
      weekRange,
      'This Week',
      `${format(weekRange!.start, 'MMM d, yyyy')} – ${format(weekRange!.end, 'MMM d, yyyy')}`
    ),
    month: buildSnapshot(monthRange, 'This Month', format(now, 'MMMM yyyy')),
    appointmentTrend: trendMonths,
    appointmentTrendWeeks: trendWeeks,
    revenueTrend: trendMonths.map((row) => ({ label: row.label, value: row.secondary || 0 })),
    revenueTrendWeeks: trendWeeks.map((row) => ({ label: row.label, value: row.secondary || 0 })),
    bookingsByDow: dowLabels.map((label, index) => ({ label, value: dowCounts[index] })),
    paymentStatus: Object.entries(paymentGroups)
      .map(([status, row]) => ({ status, ...row }))
      .sort((a, b) => {
        const order = ['Paid', 'Unpaid', 'Refunded', 'No Payment', 'Voided'];
        const ai = order.indexOf(a.status);
        const bi = order.indexOf(b.status);
        if (ai === -1 && bi === -1) return a.status.localeCompare(b.status);
        if (ai === -1) return 1;
        if (bi === -1) return -1;
        return ai - bi;
      }),
    paymentMethods: Object.entries(methodGroups)
      .map(([method, value]) => ({ method, value }))
      .sort((a, b) => b.value - a.value),
    unpaidAging: (['0-7d', '8-14d', '15-30d', '30d+'] as const).map((bucket) => ({
      bucket,
      ...agingBuckets[bucket],
    })),
  };

  const years = Array.from(
    new Set(rawDataset.appointments.map((appt) => (appt.appointment_date || '').slice(0, 4)).filter((year) => year.length === 4))
  ).sort((a, b) => b.localeCompare(a));

  return {
    kpis,
    modules,
    summary,
    charts,
    pulse,
    filterOptions: {
      professionals: rawDataset.professionals
        .filter((row) => isFlagActive(row.is_active))
        .map((row) => ({ id: row.id, name: row.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      services: rawDataset.services
        .filter((row) => isFlagActive(row.is_active))
        .map((row) => ({ id: row.id, name: row.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      years,
    },
    counts: {
      appointments: appointmentRows.length,
      customers: customerRows.length,
      professionals: professionalRows.length,
      services: serviceRows.length,
    },
    appointments: appointmentRows,
    lifetimeAppointments,
    customers: customerRows.sort((a, b) => b.lifetimeValue - a.lifetimeValue),
    // Lowest utilization first — surfaces fill opportunity; banner documents this order.
    professionals: professionalRows.slice().sort((a, b) => a.utilization - b.utilization),
    services: serviceRows.slice().sort((a, b) => b.bookings - a.bookings || b.favorites - a.favorites),
    payments: paymentRows,
    reviews: reviewRows,
    reviewFeed: dataset.reviews
      .filter((review) => !review.is_hidden)
      .map((review): ReviewFeedItem => {
        const linkedAppt = dataset.appointments.find((appt) => appt.id === review.appointment_id);
        return {
          id: review.id,
          professionalId: review.professional_id,
          rating: Number(review.rating || 0),
          text: review.review_text || '',
          reviewerName: review.reviewer_name || 'Client',
          date: review.created_at ? format(new Date(review.created_at), 'MMM d, yyyy') : '—',
          serviceName: linkedAppt ? serviceName(linkedAppt) : '',
        };
      }),
    promotions: promotionRows,
    alerts: riskFilter
      ? alerts.filter((row) => row.severity === riskFilter || (riskFilter === 'at_risk' && row.severity === 'critical'))
      : alerts,
    lifeEvents,
    loadBalancing,
  };
}
