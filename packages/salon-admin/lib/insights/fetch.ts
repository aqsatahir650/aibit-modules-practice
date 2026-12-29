import { api, asList, fetchAllPagesExhaustive, fetchPaymentsForAppointmentIds } from '@/lib/api-client';
import { isFlagActive } from './active-flag';
import type { InsightsCustomerProfile, InsightsDataset, InsightsOffer } from './types';

type ScopedQuery = <T>(query: T, opts?: { includeBrandWide?: boolean }) => T;

function asRecords<T = any>(data: unknown): T[] {
  return asList<T>(data);
}

function mapCustomerProfile(row: Record<string, unknown>): InsightsCustomerProfile {
  return {
    id: String(row.id),
    first_name: (row.first_name as string | null) ?? null,
    last_name: (row.last_name as string | null) ?? null,
    email: (row.email as string | null) ?? null,
    mobile: (row.mobile as string | null) ?? null,
    country_code: (row.country_code as string | null) ?? null,
    gender: (row.gender as string | null) ?? null,
    date_of_birth: (row.date_of_birth as string | null) ?? null,
    reference_id: (row.reference_id as string | null) ?? null,
    preferred_salon_id: (row.preferred_salon_id as string | null) ?? null,
    account_status: (row.account_status as string | null) ?? null,
    created_at: (row.created_at as string | null) ?? null,
    role: (row.role as string | null) ?? null,
  };
}

/**
 * Full Insights ledger for the current salon scope.
 * - Appointments: true all-history (no rolling 365-day cut).
 * - Exhaustive pagination so KPIs are not silently truncated.
 */
export async function fetchInsightsDataset(
  _withSalon?: ScopedQuery,
  salonId?: string,
  window?: { from?: string; to?: string },
): Promise<InsightsDataset> {
  const [
    appointmentPage,
    professionalsRaw,
    servicesRaw,
    categories,
    reviews,
    offers,
    supportRequests,
    customerPage,
    favoriteSummary,
  ] = await Promise.all([
    fetchAllPagesExhaustive<any>((page, pageSize) =>
      api.appointments({ page, pageSize, from: window?.from, to: window?.to }, salonId),
      { pageSize: 200, maxPages: 20 },
    ),
    asRecords(await api.professionals(salonId, true)),
    asRecords(await api.services(salonId, true)),
    asRecords(await api.categories(salonId)),
    asRecords(await api.reviews(salonId)),
    asRecords(await api.offers(salonId)),
    asRecords(await api.support(salonId)),
    fetchAllPagesExhaustive<Record<string, unknown>>(
      (page, pageSize) => api.customers({ page, pageSize, includeCounts: '1' }, salonId),
      { pageSize: 200, maxPages: 20 },
    ),
    api.favoriteSummary(salonId).catch(() => ({ services: {}, professionals: {} })),
  ]);

  const appointments = appointmentPage.items || [];
  const payments = await fetchPaymentsForAppointmentIds(
    appointments.map((a: any) => a.id),
    salonId
  );

  const professionals = (professionalsRaw || []).map((pro: any) => ({
    ...pro,
    is_active: isFlagActive(pro?.is_active),
  }));
  const services = (servicesRaw || []).map((svc: any) => ({
    ...svc,
    is_active: isFlagActive(svc?.is_active),
  }));

  const schedules: any[] = [];
  const specializationCounts: Record<string, number> = {};
  await Promise.all(
    professionals.map(async (pro: any) => {
      const specs = pro.specializations || [];
      for (const spec of specs) {
        if (!spec.category_id) continue;
        specializationCounts[spec.category_id] = (specializationCounts[spec.category_id] || 0) + 1;
      }
      if (!pro.id) return;
      try {
        const schedule = (await api.schedule(pro.id)) as { professional_id?: string; schedule?: unknown };
        if (!schedule) return;
        schedules.push({
          professional_id: schedule.professional_id || pro.id,
          schedule: typeof schedule.schedule === 'string' ? JSON.parse(schedule.schedule) : schedule.schedule,
        });
      } catch {
        // schedule is optional for insights
      }
    })
  );

  const offerServiceMap: Record<string, string[]> = {};
  (offers || []).forEach((offer: any) => {
    const links = offer.services || offer.service_ids || [];
    offerServiceMap[offer.id] = (links as any[])
      .map((row) => (typeof row === 'string' ? row : row.service_id))
      .filter(Boolean);
  });

  const mappedOffers: InsightsOffer[] = (offers || []).map((offer: any) => ({
    ...offer,
    is_active: isFlagActive(offer?.is_active),
    service_ids: offerServiceMap[offer.id] || offer.service_ids || [],
  }));

  const profiles = (customerPage.items || [])
    .map(mapCustomerProfile)
    .filter((row) => {
      const role = String(row.role || '').toLowerCase();
      return role !== 'admin' && role !== 'super_admin';
    });

  return {
    appointments,
    professionals,
    services,
    categories: categories || [],
    reviews: reviews || [],
    offers: mappedOffers,
    payments: payments || [],
    schedules,
    supportRequests: supportRequests || [],
    profiles,
    favoriteServiceCounts: (favoriteSummary as any)?.services || {},
    favoriteProfessionalCounts: (favoriteSummary as any)?.professionals || {},
    specializationCounts,
    meta: {
      appointmentsTruncated: Boolean(appointmentPage.truncated),
      appointmentsReportedTotal: appointmentPage.reportedTotal,
      appointmentsLoaded: appointments.length,
      customersTruncated: Boolean(customerPage.truncated),
      customersLoaded: profiles.length,
    },
  };
}
