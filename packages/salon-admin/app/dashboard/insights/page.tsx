'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/components/dashboard-layout';
import { ExecutiveDashboard } from '@/components/insights/ExecutiveDashboard';
import { InsightDetailView } from '@/components/insights/InsightViews';
import { PERIOD_LABELS, PULSE, PulseFilterBar } from '@/components/insights/pulse/theme';
import { useInsightsData } from '@/hooks/useInsightsData';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { INSIGHT_VIEW_SUBTITLES, INSIGHT_VIEW_TITLES, isInsightsViewKey } from '@/lib/insights/catalog';
import { useSalon } from '@/lib/salon-context';
import type { InsightsFilters, InsightsPeriod, InsightsViewKey } from '@/lib/insights/types';
import { cn } from '@/lib/utils';

const DEFAULT_FILTERS: InsightsFilters = {
  risk: 'all',
  professionalId: 'all',
  serviceId: 'all',
  search: '',
  year: 'all',
  customStart: '',
  customEnd: '',
};

function InsightsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { viewingAll, salonId, selectSalon, isHQ, salons } = useSalon();
  const [period, setPeriod] = useState<InsightsPeriod>('all');
  const [filters, setFilters] = useState<InsightsFilters>(DEFAULT_FILTERS);
  const viewParam = searchParams.get('view');
  const view: InsightsViewKey | null = isInsightsViewKey(viewParam) ? viewParam : null;
  const segment = searchParams.get('segment') || undefined;
  // Customers (and alerts→customers) don't use pro/service filters — clear so they can't silently skew the list.
  const hideEntityFilters = view === 'customers' || view === 'alerts';
  const effectiveFilters = useMemo<InsightsFilters>(
    () =>
      hideEntityFilters
        ? { ...filters, professionalId: 'all', serviceId: 'all' }
        : filters,
    [filters, hideEntityFilters]
  );
  const { data, loading, refreshing, error, reload, live, lastUpdatedAt } = useInsightsData(
    period,
    effectiveFilters
  );
  useSignalPageReady(!loading && !!data, `insights:${view || 'dashboard'}`);

  useEffect(() => {
    if (!hideEntityFilters) return;
    if (filters.professionalId === 'all' && filters.serviceId === 'all') return;
    setFilters((prev) => ({ ...prev, professionalId: 'all', serviceId: 'all' }));
  }, [hideEntityFilters, filters.professionalId, filters.serviceId]);

  const title = view ? INSIGHT_VIEW_TITLES[view] : 'Overview';
  const subtitle = view ? INSIGHT_VIEW_SUBTITLES[view] : INSIGHT_VIEW_SUBTITLES.dashboard;
  const hideFilters = view === 'help';
  const professionals = useMemo(() => data?.filterOptions.professionals || [], [data]);
  const services = useMemo(() => data?.filterOptions.services || [], [data]);
  const years = useMemo(() => data?.filterOptions.years || [], [data]);
  const updatedLabel = lastUpdatedAt
    ? new Date(lastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  function openView(nextView: InsightsViewKey, nextSegment?: string) {
    const params = new URLSearchParams();
    params.set('view', nextView);
    if (nextSegment) params.set('segment', nextSegment);
    router.push(`/dashboard/insights/?${params.toString()}`);
  }

  function handleSalonChange(next: string) {
    // Branch-scoped catalogues differ — drop stale pro/service filters on switch.
    setFilters((prev) => ({
      ...prev,
      professionalId: 'all',
      serviceId: 'all',
    }));
    if (next === 'all') {
      if (isHQ) selectSalon(null);
      return;
    }
    const salon = salons.find((row) => row.id === next);
    selectSalon(next, { name: salon?.name, city: salon?.city });
  }

  function handleRiskJump(kind: 'customer' | 'professional' | 'service' | 'promotion') {
    if (kind === 'customer') openView('customers', 'at_risk');
    if (kind === 'professional') openView('professionals', 'at_risk');
    if (kind === 'service') openView('services');
    if (kind === 'promotion') openView('inventory');
  }

  return (
    <div className={cn(PULSE.page, 'mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5')}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
            {title}
          </h1>
          <p className="text-sm text-[var(--admin-muted)]">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center justify-start sm:justify-end gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium',
              live
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-[var(--admin-border)] bg-[var(--admin-blue-soft)] text-[var(--admin-muted)]'
            )}
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', live ? 'bg-emerald-500' : 'bg-slate-400')} />
            {live ? 'Live data' : 'Connecting…'}
            {updatedLabel ? ` · ${updatedLabel}` : ''}
            {refreshing ? ' · refreshing' : ''}
          </span>
          {!hideFilters ? (
            <>
              <button
                type="button"
                onClick={() => void reload()}
                className="rounded-lg border border-[var(--admin-border)] bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/35"
              >
                Refresh
              </button>
              <span className="rounded-lg border border-[var(--admin-blue)]/20 bg-[var(--admin-blue-soft)] px-3 py-1.5 text-[11px] font-medium text-[var(--admin-blue-strong)]">
                {PERIOD_LABELS[period]}
              </span>
            </>
          ) : null}
        </div>
      </div>

      {!hideFilters ? (
        <PulseFilterBar
          period={period}
          onPeriodChange={setPeriod}
          filters={filters}
          onFiltersChange={setFilters}
          salons={salons}
          salonId={salonId}
          viewingAll={viewingAll}
          onSalonChange={handleSalonChange}
          professionals={professionals}
          services={services}
          years={years}
          showSalonFilter={isHQ}
          showEntityFilters={!hideEntityFilters}
          onRiskJump={handleRiskJump}
        />
      ) : null}

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>
      ) : null}

      {loading || !data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="h-28 animate-pulse rounded-2xl bg-[var(--admin-border)]/70" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--admin-border)]/70" />
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--admin-border)]/70" />
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--admin-border)]/70" />
          </div>
        </div>
      ) : view ? (
        <InsightDetailView view={view} segment={segment} data={data} onOpen={openView} />
      ) : (
        <ExecutiveDashboard data={data} onOpen={openView} />
      )}
    </div>
  );
}

export default function InsightsPage() {
  return (
    <DashboardLayout>
      <Suspense
        fallback={
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="h-28 animate-pulse rounded-2xl bg-[var(--admin-border)]/70" />
            ))}
          </div>
        }
      >
        <InsightsContent />
      </Suspense>
    </DashboardLayout>
  );
}
