'use client';

import { useEffect, useState, useDeferredValue, useCallback, useMemo, useRef } from 'react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api, asList, fetchPaymentsForAppointmentIds } from '@/lib/api-client';
import { getPageSnapshot, pageSnapshotKey, setPageSnapshot } from '@/lib/page-snapshot-cache';
import {
  DEFAULT_HISTORY_MONTHS,
  HISTORY_RANGE_OPTIONS,
  historyRangeLabel,
  historyStartDate,
  persistHistoryMonths,
  readStoredHistoryMonths,
  type HistoryRangeMonths,
} from '@/lib/history-range';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Banknote, ArrowUpDown, ArrowUp, ArrowDown, CalendarDays, Clock3, ChevronDown, UserRound } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useCurrency } from '@/lib/currency-context';
import { useSalon, useScopedSalonId } from '@/lib/salon-context';
import { useSalonLiveSync } from '@/hooks/useSalonLiveSync';
import { 
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { 
  Database, 
  AppointmentWithDetails 
} from '@/lib/database.types';
import { format, addMinutes, startOfDay, subDays } from 'date-fns';
import { getAppointmentDisplayRange } from '@/lib/appointment-segments-time';
import { 
  derivePaymentState, 
  getPaymentStatusOnlyLabel,
  getAppointmentStatusLabel,
  getRescheduleHints,
  isRescheduleSourceAppointment,
  isRescheduleTargetAppointment,
  getRescheduledFromId,
} from '@/lib/payment-status';
import {
  buildRescheduleMaps,
  buildSharedPaymentMaps,
  buildTxTotalsMap,
  expandPaymentLookupIds,
  getPaymentAmountBadges,
  paymentBadgesNeedStack,
  getRefundAmountForAppointment,
  sumPolicyFeesForAppointment,
  buildTotalRevenueLedger,
  getSharedPaymentCandidateKey,
  type BookingSettlement,
  type PaymentAmountBadgeMode,
} from '@/lib/revenue-metrics';
import { applyReportingFx } from '@/lib/fx';
import { PaymentAmountBadges } from '@/components/payments/PaymentAmountBadges';
import { PaymentsStatsRow } from '@/components/payments/PaymentsStatsRow';
import type { RevenuePresentRow } from '@/components/payments/RevenueItemsDialog';
import { sumMainVisitAmountsUsd } from '@/lib/main-booking-display';
import {
  buildRescheduleLinkMaps,
  groupReschedulePairs,
  getReschedulePairRole,
  getRescheduleRelationIds,
  getPackageRescheduleRelationIds,
  getAppointmentDisplayId,
} from '@/lib/reschedule-link';
import { getMainOrAppointmentDisplayId } from '@/lib/main-booking-display';
import {
  resolvePaymentBookingKind,
  resolvePaymentIdDisplay,
  resolveSharedPaymentGroupVisits,
} from '@/lib/payment-id-display';
import {
  RescheduleConnector,
  RescheduleRelationLabel,
} from '@/components/appointments/RescheduleRowLink';
import {
  PaymentStatusBadge,
} from '@/components/appointments/PaymentColumnBadges';
import { generatePaymentReferenceId, getYearMonth } from '@/lib/reference-id-generator';
import { PaymentDetailsSheet } from '@/components/payments/PaymentDetailsSheet';
import {
  AppointmentBranchLabel,
  resolveAppointmentBranchName,
} from '@/components/appointments/AppointmentBranchLabel';
import {
  AppointmentServicesCell,
  DealPackageAmountCell,
  DealVisitAmountCell,
  getDealDateRangeLabel,
  getUnifiedPackageStatus,
  pickSingChainStatusAppointment,
} from '@/components/appointments/DealParentBlock';
import {
  buildDealDisplayRows,
  collapseDealVisitsForList,
  collapseSingParentsInDisplayRows,
  fetchDealContextBundle,
  hydratePackageVisitAppointments,
  mergeAppointmentsById,
  getDealVisitInfo,
  getAppointmentVisitAmountUSD,
  getServiceLinePriceUSD,
  sortDealDisplayRows,
  getDealDisplayRowAppointment,
  compareSortableValues,
  type DealContext,
  type DealDisplayRow,
} from '@/lib/offer-display';
import { formatServiceStaffLabel } from '@/lib/appointment-staff';
import {
  type AuthNamesMap,
  fetchAuthNamesMap,
  getCustomerDisplayName,
} from '@/lib/customer-display';
import { paymentMatchesSearch } from '@/lib/list-search';
import { ListToolbar } from '@/components/ui/ListToolbar';
import { isPlausibleVisitTax, normalizeStoredTaxInfo } from '@/lib/tax-calculator';
import { fetchPaged } from '@/lib/fetch-paged';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';

export default function PaymentsPage() {
  const { salonId, salonReady, viewingAll, salons } = useSalon();
  const scopedSalonId = useScopedSalonId();
  const salonNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const salon of salons || []) {
      if (salon?.id && salon.name) map.set(salon.id, salon.name);
    }
    return map;
  }, [salons]);
  const getBranchName = useCallback(
    (apt: AppointmentWithDetails | null | undefined) =>
      resolveAppointmentBranchName(apt as any, salonNameById),
    [salonNameById]
  );
  // Versioned key so old 24-month snapshots cannot paint after the window change
  const snapshotKey = pageSnapshotKey('payments-v3', scopedSalonId);
  const initialSnap = getPageSnapshot<{
    appointments: AppointmentWithDetails[];
    unpaidAppointments: AppointmentWithDetails[];
    paymentTransactionsMap: Record<string, any[]>;
    authNamesMap: AuthNamesMap;
    dealContext: DealContext;
  }>(snapshotKey);

  const [appointments, setAppointments] = useState<AppointmentWithDetails[]>(
    () => initialSnap?.appointments || []
  );
  const [unpaidAppointments, setUnpaidAppointments] = useState<AppointmentWithDetails[]>(
    () => initialSnap?.unpaidAppointments || []
  );
  const [paymentTransactionsMap, setPaymentTransactionsMap] = useState<Record<string, any[]>>(
    () => initialSnap?.paymentTransactionsMap || {}
  );
  const [loading, setLoading] = useState(() => !(initialSnap?.appointments?.length));
  useSignalPageReady(salonReady && !loading);
  const [loadingMore, setLoadingMore] = useState(false);
  const [historyMonths, setHistoryMonths] = useState<HistoryRangeMonths>(DEFAULT_HISTORY_MONTHS);
  const [currentPage, setCurrentPage] = useState(1);
  const [paymentBlockTotal, setPaymentBlockTotal] = useState(0);
  const [paymentSummary, setPaymentSummary] = useState<{
    totalRevenue: number;
    unpaidAmount: number;
    refundedAmount: number;
  } | null>(null);
  const fetchGenRef = useRef(0);
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'paid' | 'refunded'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearch = useDeferredValue(searchTerm);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [authNamesMap, setAuthNamesMap] = useState<AuthNamesMap>(() => initialSnap?.authNamesMap || {});
  const [selectedAppointment, setSelectedAppointment] = useState<AppointmentWithDetails | null>(null);
  const [packageSheetAppointments, setPackageSheetAppointments] = useState<AppointmentWithDetails[] | null>(null);
  const [startOnPackageOverview, setStartOnPackageOverview] = useState(false);
  const [paymentDetailsOpen, setPaymentDetailsOpen] = useState(false);
  const [expandedMainKeys, setExpandedMainKeys] = useState<Set<string>>(new Set());
  const toggleMainExpanded = useCallback((groupKey: string) => {
    setExpandedMainKeys((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  }, []);
  const [dealContext, setDealContext] = useState<DealContext>(
    () => initialSnap?.dealContext || { offersById: {}, siblingsByGroupId: {} }
  );
  type SortColumn = 'paymentId' | 'date' | 'customer' | 'professional' | 'amount' | 'status' | 'appointmentStatus';
  type SortDirection = 'asc' | 'desc';
  const [sortConfig, setSortConfig] = useState<{ column: SortColumn; direction: SortDirection }>({
    column: 'date',
    direction: 'desc',
  });
  const { toast } = useToast();
  const { convertFromUSD, formatCurrency, reportingFx } = useCurrency();

  useEffect(() => {
    setHistoryMonths(readStoredHistoryMonths());
  }, []);

  useEffect(() => {
    if (!salonReady) return;
    const snap = getPageSnapshot<{
      appointments: AppointmentWithDetails[];
      unpaidAppointments: AppointmentWithDetails[];
      paymentTransactionsMap: Record<string, any[]>;
      authNamesMap: AuthNamesMap;
      dealContext: DealContext;
    }>(snapshotKey);
    if (snap?.appointments?.length) {
      setAppointments(snap.appointments);
      setUnpaidAppointments(snap.unpaidAppointments || []);
      setPaymentTransactionsMap(snap.paymentTransactionsMap || {});
      setAuthNamesMap(snap.authNamesMap || {});
      setDealContext(snap.dealContext || { offersById: {}, siblingsByGroupId: {} });
      setLoading(false);
    }
    void fetchData({ silent: Boolean(snap?.appointments?.length) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on salon scope / history window changes
  }, [salonReady, salonId, viewingAll, historyMonths, currentPage, itemsPerPage, statusFilter, deferredSearch, sortConfig.column, sortConfig.direction]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, itemsPerPage, deferredSearch]);

  const fetchData = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = Boolean(opts?.silent);
    const gen = ++fetchGenRef.current;
    try {
      if (!silent) setLoading(true);

      let paymentMap: Record<string, any[]> = {};
      const seenAuthUserIds = new Set<string>();
      // Same selected history window as Dashboard / Appointments — default 1 month
      const historyStart = historyStartDate(historyMonths);

      const refreshDealContext = async (rows: any[]) => {
        try {
          const bundle = await fetchDealContextBundle(rows);
          if (gen !== fetchGenRef.current) {
            return { context: bundle.context, siblingAppointments: bundle.siblingAppointments };
          }
          setDealContext(bundle.context);
          return { context: bundle.context, siblingAppointments: bundle.siblingAppointments };
        } catch {
          const empty = {
            context: { offersById: {}, siblingsByGroupId: {} } as DealContext,
            siblingAppointments: [] as any[],
          };
          if (gen !== fetchGenRef.current) return empty;
          setDealContext(empty.context);
          return empty;
        }
      };

      const collectAuthUserIds = (page: any[]) => {
        const ids: string[] = [];
        page.forEach((appt: any) => {
          const profile = appt.profiles;
          if (profile && (appt.user_id || appt.profile_id)) {
            const userId = appt.user_id || appt.profile_id;
            const hasNullNames = !profile.first_name && !profile.last_name;
            if (hasNullNames && userId && !seenAuthUserIds.has(userId)) {
              seenAuthUserIds.add(userId);
              ids.push(userId);
            }
          }
        });
        return ids;
      };

      const ledger = (await api.appointmentsLedger(
        {
          page: currentPage,
          pageSize: itemsPerPage,
          from: historyStart,
          q: deferredSearch.trim() || undefined,
          paymentFilter: statusFilter === 'all' ? undefined : statusFilter,
          sort: sortConfig.column === 'date' ? 'date' : sortConfig.column,
          sortDir: sortConfig.direction,
        },
        scopedSalonId,
      )) as { items?: any[]; total?: number };
      const rows = asList<any>(ledger);
      setPaymentBlockTotal(Number(ledger?.total || rows.length || 0));
      try {
        const summary = (await api.paymentsLedgerSummary({ from: historyStart }, scopedSalonId)) as {
          totalRevenue?: number;
          unpaidAmount?: number;
          refundedAmount?: number;
        };
        setPaymentSummary({
          totalRevenue: Number(summary?.totalRevenue || 0),
          unpaidAmount: Number(summary?.unpaidAmount || 0),
          refundedAmount: Number(summary?.refundedAmount || 0),
        });
      } catch {
        /* cards fall back to the current page */
      }
      if (gen !== fetchGenRef.current) return;

      const seedMaps = buildRescheduleMaps(rows as any[]);
      let paymentLookupIds = expandPaymentLookupIds(
        rows.map((a: any) => a.id).filter(Boolean),
        seedMaps
      );

      // Pull missing ancestors when multi-hop sources fall outside the date window
      let catalogRows = rows as AppointmentWithDetails[];
      const knownIds = new Set(catalogRows.map((a: any) => a.id));
      const missingAncestorIds = paymentLookupIds.filter((id) => !knownIds.has(id)).slice(0, 20);
      if (missingAncestorIds.length > 0) {
        const fetchedAncestors = (
          await Promise.all(
            missingAncestorIds.map((id) => api.appointment(id).catch(() => null))
          )
        ).filter(Boolean) as AppointmentWithDetails[];
        if (fetchedAncestors.length > 0) {
          catalogRows = mergeAppointmentsById(catalogRows, fetchedAncestors);
          paymentLookupIds = expandPaymentLookupIds(
            catalogRows.map((a: any) => a.id).filter(Boolean),
            buildRescheduleMaps(catalogRows as any[])
          );
        }
      }

      // Permanently attach every package/multi-visit sibling (all statuses), even outside the revenue window
      const dealBundle = await refreshDealContext(catalogRows);
      if (gen !== fetchGenRef.current) return;
      catalogRows = mergeAppointmentsById(
        catalogRows,
        (dealBundle.siblingAppointments || []) as AppointmentWithDetails[]
      );

      const [allPayments, authNames] = await Promise.all([
        fetchPaymentsForAppointmentIds(paymentLookupIds, scopedSalonId),
        fetchAuthNamesMap(collectAuthUserIds(catalogRows)),
      ]);
      if (gen !== fetchGenRef.current) return;

      allPayments.forEach((pt: any) => {
        const existing = paymentMap[pt.appointment_id] || [];
        paymentMap[pt.appointment_id] = [...existing, pt];
      });

      const nextAuth = Object.keys(authNames).length > 0 ? authNames : {};
      if (Object.keys(nextAuth).length > 0) {
        setAuthNamesMap((prev) => ({ ...prev, ...nextAuth }));
      }

      const unpaid = catalogRows.filter(
        (appt: any) =>
          appt.status === 'completed' &&
          (appt.payment_status === 'unpaid' || !appt.payment_status)
      ) as AppointmentWithDetails[];

      setPaymentTransactionsMap({ ...paymentMap });
      setAppointments(catalogRows);
      setUnpaidAppointments(unpaid);

      if (gen !== fetchGenRef.current) return;

      setPageSnapshot(snapshotKey, {
        appointments: catalogRows,
        unpaidAppointments: unpaid,
        paymentTransactionsMap: { ...paymentMap },
        authNamesMap: { ...(nextAuth || {}) },
        dealContext: dealBundle.context || { offersById: {}, siblingsByGroupId: {} },
      });
    } catch (error: any) {
      if (gen !== fetchGenRef.current) return;
      if (!silent) {
        toast({
          title: 'Error',
          description: error.message,
          variant: 'destructive',
        });
      }
    } finally {
      if (gen === fetchGenRef.current) {
        if (!silent) setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [toast, scopedSalonId, snapshotKey, historyMonths, currentPage, itemsPerPage, statusFilter, deferredSearch, sortConfig.column, sortConfig.direction]);

  useSalonLiveSync({
    enabled: salonReady,
    onEvents: () => {
      void fetchData({ silent: true });
    },
  });

  async function updatePaymentStatus(id: string, status: string) {
    try {
      // Validate status value based on appointments table schema
      const validStatuses = ['unpaid', 'paid', 'refunded'];
      if (!validStatuses.includes(status)) {
        throw new Error(`Invalid payment status: ${status}. Must be one of: ${validStatuses.join(', ')}`);
      }

      // Prepare update data
      const updateData: any = { 
        payment_status: status as any,
        updated_at: new Date().toISOString(),
      };

      // Generate payment reference ID if status is 'paid' and doesn't have one yet
      if (status === 'paid') {
        await api.appointment(id);
      }

      if (status === 'paid') {
        await api.updateAppointmentStatus(id, 'completed');
      }
      toast({ title: 'Success', description: `Payment status updated to ${status}` });
      
      // Update local state immediately for better UX
      setAppointments((prev) =>
        prev.map((apt) => {
          if (apt.id === id) {
            return { ...apt, payment_status: status as any };
          }
          return apt;
        })
      );
      
      fetchData({ silent: true });
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive',
      });
    }
  }

  // Removed: getStatusColor - replaced with getPaymentStatusBadgeClasses from payment-status.ts

  function getAppointmentStatusColor(
    status: string,
    notes?: string | null,
    hints?: { rescheduled_from_id?: string | null; rescheduled_to_id?: string | null; cancellation_reason?: string | null } | null
  ) {
    const normalized = (status || '').toString().trim().toLowerCase();
    const isTarget =
      Boolean(hints?.rescheduled_from_id) ||
      (!!notes && notes.toLowerCase().includes('[rescheduled_from'));

    // Active reschedule target → purple "Rescheduled".
    // Closed source uses real status color (Cancelled).
    if (isTarget && (normalized === 'confirmed' || normalized === 'pending')) {
      return 'bg-purple-100 text-purple-800';
    }

    switch (normalized) {
      case 'confirmed':
        return 'bg-blue-100 text-blue-800';
      case 'pending':
        return 'bg-yellow-100 text-yellow-800';
      case 'completed':
        return 'bg-green-100 text-green-800';
      case 'cancelled':
        return 'bg-red-100 text-red-800';
      case 'no_show':
      case 'missed':
        return 'bg-gray-100 text-gray-800';
      default:
        return 'bg-slate-100 text-slate-800';
    }
  }

  function getCustomerName(appointment: AppointmentWithDetails): string {
    return getCustomerDisplayName(appointment, authNamesMap);
  }

  function getAppointmentServices(appointment: AppointmentWithDetails): any[] {
    const raw = (appointment as any).services;
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === 'object' && Array.isArray(raw.items)) return raw.items;
    return [];
  }

  function getServiceStaffLabel(appointment: AppointmentWithDetails, service: any, index: number): string {
    return formatServiceStaffLabel(service, appointment, { serviceIndex: index });
  }

  function getProfessionalEntries(appointment: AppointmentWithDetails): Array<{ id: string; name: string }> {
    const byId = new Map<string, { id: string; name: string }>();
    const byName = new Map<string, string>();
    const parseJsonMaybe = (value: any) => {
      if (typeof value !== 'string') return value;
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    };
    const getServicesArray = (raw: any): any[] => {
      const parsed = parseJsonMaybe(raw);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) return parsed.items;
      return [];
    };

    const upsert = (pro: any) => {
      if (!pro || typeof pro !== 'object') return;
      if ((pro.price != null || pro.duration || pro.duration_minutes) && !pro.role) return;
      const name = String(pro.name || pro.full_name || pro.professional_name || '').trim();
      if (!name || name === 'Unassigned') return;
      const rawId = pro.id || pro.professional_id || null;
      const nameKey = name.toLowerCase();
      const existingId = (rawId && byId.has(String(rawId)) ? String(rawId) : null) || byName.get(nameKey) || null;
      const id = existingId || String(rawId || nameKey);
      if (!byId.has(id)) {
        byId.set(id, { id, name });
        byName.set(nameKey, id);
      }
    };

    const pickServicePro = (svc: any) =>
      svc?.selectedProfessional ||
      svc?.finalizedProfessional ||
      svc?.professional ||
      (svc?.professional_id || svc?.professional_name
        ? { id: svc.professional_id, name: svc.professional_name }
        : null);

    getServicesArray((appointment as any).services).forEach((svc: any) => {
      upsert(pickServicePro(svc));
    });

    if (byId.size === 0) {
      const professionalData = parseJsonMaybe((appointment as any).professional_data);
      upsert(professionalData?.primary);
      upsert((appointment as any).professionals);
    }

    return Array.from(byId.values());
  }

  function getProfessionalName(appointment: AppointmentWithDetails): string {
    const names = getProfessionalEntries(appointment).map((p) => p.name);
    if (names.length === 0) return 'Unassigned';
    return names.join(', ');
  }

  function handleSort(column: SortColumn) {
    setSortConfig((prev) => {
      if (prev.column === column) {
        return { column, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { column, direction: 'asc' };
    });
    setCurrentPage(1);
  }

  function SortIndicator({ column }: { column: SortColumn }) {
    if (sortConfig.column !== column) {
      return <ArrowUpDown className="h-3 w-3 text-slate-400" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-slate-600" />
    ) : (
      <ArrowDown className="h-3 w-3 text-slate-600" />
    );
  }

  function getTimeRange(appt: AppointmentWithDetails): {
    start: string;
    end: string;
    label: string;
  } {
    const range = getAppointmentDisplayRange(appt);
    return { start: range.start, end: range.end, label: range.label };
  }

  function getTaxInfo(appt: AppointmentWithDetails): {
    subtotal: number;
    taxAmount: number;
    total: number;
    taxPercentage: number;
    taxEnabled: boolean;
  } | null {
    try {
      const professionalData = (appt as any).professional_data;
      const stored = normalizeStoredTaxInfo(professionalData?.tax_info);
      if (!stored) return null;
      const rawServices = (appt as any).services;
      const services = Array.isArray(rawServices)
        ? rawServices
        : rawServices && typeof rawServices === 'object' && Array.isArray(rawServices.items)
          ? rawServices.items
          : [];
      const visitServicesSubtotal = services.reduce(
        (sum: number, service: any) => sum + getServiceLinePriceUSD(service),
        0
      );
      const dealInfo = getDealVisitInfo(appt as any, dealContext);
      const isMultiDayDeal = dealInfo
        ? dealInfo.siblingCount > 1 || dealInfo.totalDays > 1
        : Boolean((appt as any).offer_id && (appt as any).group_booking_id);
      if (
        !isPlausibleVisitTax(stored, visitServicesSubtotal, Number((appt as any).total_amount || 0), {
          isMultiDayDeal,
        })
      ) {
        return null;
      }
      return stored;
    } catch {
      return null;
    }
  }

  function getPaymentBadgesForAmount(appt: any) {
    return getPaymentAmountBadges(
      appt,
      paymentTransactionsMap,
      rescheduleMaps,
      rescheduledToMap
    );
  }

  /** Parent Multi-visit / Package Amount = sum of visits, not charged-visit only. */
  function resolveParentBookingSettlement(
    visits: AppointmentWithDetails[] | null | undefined
  ): BookingSettlement {
    const list = visits || [];
    if (!list.length) return 'none';
    let anyPaid = false;
    let anyDue = false;
    for (const v of list) {
      const state = derivePaymentState(
        (v as any).status || null,
        (v as any).payment_status || null,
        (v as any).payment_method || 'cash'
      );
      if (state === 'COLLECTED' || state === 'PARTIALLY_REFUNDED') anyPaid = true;
      else if (state === 'NOT_COLLECTED') anyDue = true;
    }
    if (anyPaid && !anyDue) return 'paid';
    if (anyDue && !anyPaid) return 'due';
    if (anyPaid && anyDue) return 'due';
    return anyPaid ? 'paid' : 'none';
  }

  function getParentPackageAmountBadges(item: {
    appointment: AppointmentWithDetails;
    packageVisits?: AppointmentWithDetails[] | null;
    dealPricing?: {
      packagePaidUSD: number;
      packageCatalogUSD: number | null;
      discountPercent: number;
      chargedAppointmentId: string | null;
    } | null;
  }): PaymentAmountBadgeMode {
    const visits = item.packageVisits?.length
      ? item.packageVisits
      : [item.appointment];
    const packageTotal =
      item.dealPricing && Number(item.dealPricing.packagePaidUSD) > 0.009
        ? Number(item.dealPricing.packagePaidUSD)
        : sumMainVisitAmountsUsd(visits as any[]);
    const base = getPaymentBadgesForAmount(item.appointment as any);
    const settlement = resolveParentBookingSettlement(visits);

    if (base.mode === 'reschedule-moved') return base;

    if (base.mode === 'breakdown') {
      return {
        ...base,
        bookingCharge: packageTotal,
        bookingSettlement: settlement,
        chargeLabel: 'Booking',
      };
    }
    if (base.mode === 'reschedule') {
      return {
        ...base,
        bookingCharge: packageTotal,
        bookingSettlement: settlement,
      };
    }
    return {
      mode: 'single',
      totalAmount: packageTotal,
      bookingSettlement: settlement,
      rescheduleFee: base.rescheduleFee,
      cancellationFee: base.cancellationFee,
      missedFee: base.missedFee,
      rescheduleFeePaid: (base as { rescheduleFeePaid?: number }).rescheduleFeePaid,
      cancellationFeePaid: (base as { cancellationFeePaid?: number }).cancellationFeePaid,
      missedFeePaid: (base as { missedFeePaid?: number }).missedFeePaid,
      paidDues: base.paidDues,
      outstandingDues: base.outstandingDues,
      collectedDues: (base as { collectedDues?: number }).collectedDues,
    };
  }

  /**
   * Outstanding dues alone must not hide an already-collected booking as Pending
   * (Amount column shows "Reschedule fee · Due"). Collected dues on voided/cancelled
   * → Paid. Waived-only → stay Unpaid.
   */
  function resolvePaymentStatusForRow(
    appointment: any,
    baseState: ReturnType<typeof derivePaymentState>,
    packageVisits?: AppointmentWithDetails[] | null
  ): ReturnType<typeof derivePaymentState> {
    const visitIds =
      packageVisits && packageVisits.length > 0
        ? packageVisits.map((v) => String(v.id))
        : [String(appointment.id)];
    let outstandingUsd = 0;
    let collectedUsd = 0;
    let waivedUsd = 0;
    for (const id of visitIds) {
      const dues = sumPolicyFeesForAppointment(id, paymentTransactionsMap as any);
      outstandingUsd += dues.outstandingUsd;
      collectedUsd += dues.collectedUsd;
      waivedUsd += dues.waivedUsd;
    }

    const bookingCollected =
      baseState === 'COLLECTED' ||
      baseState === 'PARTIALLY_REFUNDED' ||
      (packageVisits || []).some((v) => {
        const state = derivePaymentState(
          (v as any).status || null,
          (v as any).payment_status || null,
          (v as any).payment_method || 'cash'
        );
        return state === 'COLLECTED' || state === 'PARTIALLY_REFUNDED';
      });

    // Booking already collected → keep Paid/Collected; dues remain visible in Amount.
    if (outstandingUsd > 0.009 && !bookingCollected) return 'NOT_COLLECTED';
    if (outstandingUsd > 0.009 && bookingCollected) {
      return baseState === 'PARTIALLY_REFUNDED' ? 'PARTIALLY_REFUNDED' : 'COLLECTED';
    }

    const voidLike =
      baseState === 'VOIDED' ||
      baseState === 'NO_PAYMENT_REQUIRED' ||
      (baseState === 'REFUNDED' &&
        String(appointment.payment_method || '').toLowerCase() !== 'card');
    if (collectedUsd > 0.009 && voidLike) return 'COLLECTED';
    if (waivedUsd > 0.009 && collectedUsd <= 0.009 && voidLike) {
      return 'NOT_COLLECTED';
    }
    return baseState;
  }

  function formatLabel(value: string) {
    if (!value || value === 'N/A') return null;
    return value
      .toString()
      .split(/[\s_-]+/)
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }

  function getPaymentBookingKindForItem(item: {
    isPackage: boolean;
    appointment: AppointmentWithDetails;
    packageVisits?: AppointmentWithDetails[] | null;
    paymentIdRowSpan?: number;
  }) {
    const sharedCount = Math.max(
      item.packageVisits?.length || 0,
      item.paymentIdRowSpan || 0,
      resolveSharedPaymentGroupVisits(item.appointment as any, appointments as any[]).length
    );
    // isPackage on list items means "MAIN/group parent row", not offer Package.
    // Classify Package only when offer_id is present; else Multi-visit if 2+ siblings.
    const offerId = (item.appointment as any)?.offer_id;
    return resolvePaymentBookingKind({
      isPackageRow: Boolean(item.isPackage && offerId),
      offerId,
      groupBookingId: (item.appointment as any)?.group_booking_id,
      sharedVisitCount: sharedCount,
    });
  }

  function PaymentBookingKindBadge({
    item,
  }: {
    item: {
      isPackage: boolean;
      appointment: AppointmentWithDetails;
      packageVisits?: AppointmentWithDetails[] | null;
      paymentIdRowSpan?: number;
    };
  }) {
    const badge = getPaymentBookingKindForItem(item);
    const className =
      badge.kind === 'package'
        ? 'bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border-[var(--admin-border)]'
        : badge.kind === 'multi-day'
          ? 'bg-sky-50 text-sky-700 border-sky-200'
          : 'bg-[var(--admin-canvas)] text-slate-600 border-[var(--admin-border)]';
    return (
      <Badge
        variant="outline"
        className={`mt-0.5 h-4 px-1.5 py-0 text-[9px] font-medium leading-none ${className}`}
      >
        {badge.label}
      </Badge>
    );
  }

  // Removed: formatPaymentLabel - replaced with getPaymentStatusLabel from payment-status.ts

  // sourceApptId → target payment/reference ids (for "Moved → PAY-…" badges)
  const rescheduledToMap: Record<string, { paymentReferenceId: string | null; referenceId: string | null }> = {};
  appointments.forEach((appt: any) => {
    const notes = appt.notes || '';
    const hints = getRescheduleHints(appt);
    if (isRescheduleTargetAppointment(notes, hints)) {
      const sourceId = getRescheduledFromId(notes, hints);
      if (sourceId) {
        rescheduledToMap[sourceId] = {
          paymentReferenceId: appt.payment_reference_id || null,
          referenceId: appt.reference_id || null,
        };
      }
    }
    if (appt.rescheduled_to_id) {
      const targetId = String(appt.rescheduled_to_id).trim();
      if (targetId && !rescheduledToMap[appt.id]) {
        const target = appointments.find((a: any) => a.id === targetId) as any;
        rescheduledToMap[appt.id] = {
          paymentReferenceId: target?.payment_reference_id || null,
          referenceId: target?.reference_id || null,
        };
      }
    }
  });

  const rescheduleMaps = buildRescheduleMaps(appointments as any[]);
  const sharedPaymentMaps = buildSharedPaymentMaps(appointments as any[]);
  const allPaymentTxs = Object.values(paymentTransactionsMap).flat() as any[];
  const txTotalsMap = buildTxTotalsMap(allPaymentTxs);
  // Revenue = collected visits + collected fees outside visit-eligible rows.
  // Single ledger so "Show revenue items" always matches Total Revenue.
  const revenueLedger = buildTotalRevenueLedger(
    appointments as any[],
    paymentTransactionsMap as any,
    txTotalsMap,
    rescheduleMaps,
    sharedPaymentMaps,
    reportingFx
  );
  const visitRevenue = revenueLedger.visitCollectionsUsd;
  const collectedDuesOutsideVisits = revenueLedger.collectedFeesUsd;
  const totalRevenue = paymentSummary?.totalRevenue ?? revenueLedger.totalUsd;

  const appointmentById = useMemo(() => {
    const map = new Map<string, AppointmentWithDetails>();
    for (const apt of appointments) map.set(String((apt as any).id), apt);
    return map;
  }, [appointments]);

  const revenuePresentRows: RevenuePresentRow[] = useMemo(() => {
    return revenueLedger.items.map((item) => {
      const apt = appointmentById.get(item.appointmentId) as any;
      const rawServices = apt?.services;
      const services = Array.isArray(rawServices)
        ? rawServices
        : rawServices?.items && Array.isArray(rawServices.items)
          ? rawServices.items
          : [];
      const firstService =
        services[0]?.name ||
        services[0]?.service_name ||
        services[0]?.title ||
        '';
      const payDisplay = apt
        ? resolvePaymentIdDisplay(apt, appointments as any[])
        : null;
      const bookingId = apt
        ? getMainOrAppointmentDisplayId(apt)
        : item.appointmentId.slice(0, 8);
      const customerName = apt
        ? getCustomerDisplayName(apt, authNamesMap)
        : '—';
      return {
        id: item.appointmentId,
        kind: item.kind,
        amountUsd: item.amountUsd,
        amountLabel: formatCurrency(convertFromUSD(item.amountUsd)),
        paymentId: payDisplay?.kind === 'id' ? payDisplay.value : '',
        bookingId: String(bookingId || ''),
        customerName,
        serviceLabel: String(firstService || ''),
      };
    });
  }, [revenueLedger.items, appointmentById, appointments, authNamesMap, formatCurrency, convertFromUSD]);

  // Unpaid = awaiting visit payment + outstanding cancel/reschedule dues (not waived).
  const unpaidVisits = appointments.reduce((sum, a) => {
    const apptStatus = (a as any).status || null;
    const dbPaymentStatus = (a as any).payment_status || null;
    const paymentMethod = (a as any).payment_method || 'cash';
    const paymentState = derivePaymentState(apptStatus, dbPaymentStatus, paymentMethod);
    const totalAmount = Number((a as any).total_amount || 0);

    // Only count NOT_COLLECTED as unpaid visit balance
    if (paymentState === 'NOT_COLLECTED') {
      return sum + applyReportingFx(totalAmount, (a as any).salon_id, reportingFx);
    }
    return sum;
  }, 0);
  const outstandingDuesReporting = appointments.reduce((sum, a: any) => {
    const fees = sumPolicyFeesForAppointment(String(a.id), paymentTransactionsMap as any);
    if (fees.outstandingUsd <= 0.009) return sum;
    return sum + applyReportingFx(fees.outstandingUsd, a.salon_id, reportingFx);
  }, 0);
  const unpaidAmount = paymentSummary?.unpaidAmount ?? unpaidVisits + outstandingDuesReporting;

  // Refunded amount = only refunded rows, excluding moved-source rows.
  const refundedAmountFromPage = appointments.reduce((sum, a: any) => {
    return (
      sum +
      getRefundAmountForAppointment(a, txTotalsMap, rescheduleMaps, sharedPaymentMaps, reportingFx)
    );
  }, 0);
  const refundedAmount = paymentSummary?.refundedAmount ?? refundedAmountFromPage;

  // Pagination calculations
  const statusOptions: { value: typeof statusFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'paid', label: 'Paid' },
    { value: 'unpaid', label: 'Unpaid' },
    { value: 'refunded', label: 'Refunded' },
  ];

  const filteredAppointments = (statusFilter === 'all'
    ? appointments
    : appointments.filter((appt: any) => {
        const apptStatus = (appt as any).status || null;
        const dbPaymentStatus = (appt as any).payment_status || null;
        const paymentMethod = (appt as any).payment_method || 'cash';
        const paymentState = derivePaymentState(apptStatus, dbPaymentStatus, paymentMethod);
        const dues = sumPolicyFeesForAppointment(String(appt.id), paymentTransactionsMap as any);

        // Map internal state to filter values (+ outstanding / collected dues)
        let filterMatch = false;
        if (statusFilter === 'paid') {
          // Outstanding/waived dues keep the row out of Paid.
          filterMatch =
            dues.outstandingUsd <= 0.009 &&
            dues.waivedUsd <= 0.009 &&
            (paymentState === 'COLLECTED' || dues.collectedUsd > 0.009);
        } else if (statusFilter === 'unpaid') {
          filterMatch =
            paymentState === 'NOT_COLLECTED' ||
            dues.outstandingUsd > 0.009 ||
            (dues.waivedUsd > 0.009 && dues.collectedUsd <= 0.009);
        } else if (statusFilter === 'refunded') {
          filterMatch = paymentState === 'REFUNDED' || paymentState === 'PARTIALLY_REFUNDED';
        }
        
        return filterMatch;
      })
  ).filter((appt: any) => {
    if (!deferredSearch.trim()) return true;
    if (
      paymentMatchesSearch(
        appt,
        deferredSearch,
        getCustomerDisplayName(appt, authNamesMap)
      )
    ) {
      return true;
    }
    // Shared PAY-… on sibling visits (multi-day / same PaymentIntent)
    const payId = resolvePaymentIdDisplay(appt, appointments);
    if (payId.kind !== 'id') return false;
    const q = deferredSearch.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const id = payId.value.toLowerCase().replace(/[^a-z0-9]/g, '');
    return Boolean(q) && id.includes(q);
  });

  const sortedAppointments = [...filteredAppointments].sort((a: any, b: any) => {
    const direction = sortConfig.direction === 'asc' ? 1 : -1;
    let aValue: string | number = '';
    let bValue: string | number = '';

    switch (sortConfig.column) {
      case 'paymentId':
        aValue = String(a.payment_reference_id || '').toLowerCase();
        bValue = String(b.payment_reference_id || '').toLowerCase();
        break;
      case 'date': {
        const aDate = new Date(`${a.appointment_date}T${String(a.start_time || a.appointment_time || '00:00:00').slice(0, 8)}`);
        const bDate = new Date(`${b.appointment_date}T${String(b.start_time || b.appointment_time || '00:00:00').slice(0, 8)}`);
        aValue = aDate.getTime();
        bValue = bDate.getTime();
        break;
      }
      case 'customer':
        aValue = getCustomerName(a).toLowerCase();
        bValue = getCustomerName(b).toLowerCase();
        break;
      case 'professional':
        aValue = getProfessionalName(a).toLowerCase();
        bValue = getProfessionalName(b).toLowerCase();
        break;
      case 'amount':
        aValue = Number(a.total_amount || 0);
        bValue = Number(b.total_amount || 0);
        break;
      case 'status': {
        const aState = derivePaymentState(a.status, a.payment_status, a.payment_method || 'cash');
        const bState = derivePaymentState(b.status, b.payment_status, b.payment_method || 'cash');
        aValue = getPaymentStatusOnlyLabel(aState, a.payment_method || 'cash').toLowerCase();
        bValue = getPaymentStatusOnlyLabel(bState, b.payment_method || 'cash').toLowerCase();
        break;
      }
      case 'appointmentStatus':
        aValue = getAppointmentStatusLabel(a.status, a.notes).toLowerCase();
        bValue = getAppointmentStatusLabel(b.status, b.notes).toLowerCase();
        break;
      default:
        break;
    }

    if (aValue < bValue) return -1 * direction;
    if (aValue > bValue) return 1 * direction;
    return 0;
  });

  // Reschedule "from / to" chips always use APT-… appointment ids (never bare UUID / PAY-).
  const rescheduleLinkMaps = buildRescheduleLinkMaps(
    appointments as any[],
    getAppointmentDisplayId
  );
  const linkedAppointments = groupReschedulePairs(sortedAppointments, rescheduleLinkMaps);
  const paymentDisplayRowsSorted = sortDealDisplayRows(
    collapseSingParentsInDisplayRows(
      collapseDealVisitsForList(
        buildDealDisplayRows(linkedAppointments as any[], dealContext, appointments as any[])
      ),
      appointments as any[]
    ),
    (rowA, rowB) => {
      const a = getDealDisplayRowAppointment(rowA) as any;
      const b = getDealDisplayRowAppointment(rowB) as any;
      let aValue: string | number = '';
      let bValue: string | number = '';

      switch (sortConfig.column) {
        case 'paymentId':
          aValue = String(
            rowA.kind === 'deal-parent'
              ? (rowA.appointments.find((x: any) => x.id === rowA.pricing.chargedAppointmentId) || a)
                  .payment_reference_id || ''
              : a.payment_reference_id || ''
          ).toLowerCase();
          bValue = String(
            rowB.kind === 'deal-parent'
              ? (rowB.appointments.find((x: any) => x.id === rowB.pricing.chargedAppointmentId) || b)
                  .payment_reference_id || ''
              : b.payment_reference_id || ''
          ).toLowerCase();
          break;
        case 'date': {
          const getTs = (appt: any) =>
            new Date(
              `${appt.appointment_date}T${String(appt.start_time || appt.appointment_time || '00:00:00').slice(0, 8)}`
            ).getTime();
          if (rowA.kind === 'deal-parent') {
            aValue = Math.min(...rowA.appointments.map((x: any) => getTs(x)));
          } else {
            aValue = getTs(a);
          }
          if (rowB.kind === 'deal-parent') {
            bValue = Math.min(...rowB.appointments.map((x: any) => getTs(x)));
          } else {
            bValue = getTs(b);
          }
          break;
        }
        case 'customer':
          aValue = getCustomerName(a).toLowerCase();
          bValue = getCustomerName(b).toLowerCase();
          break;
        case 'professional':
          aValue =
            rowA.kind === 'deal-parent'
              ? String(rowA.deal.title || '').toLowerCase()
              : getProfessionalName(a).toLowerCase();
          bValue =
            rowB.kind === 'deal-parent'
              ? String(rowB.deal.title || '').toLowerCase()
              : getProfessionalName(b).toLowerCase();
          break;
        case 'amount':
          aValue =
            rowA.kind === 'deal-parent'
              ? Number(rowA.pricing.packagePaidUSD || 0)
              : Number(a.total_amount || 0);
          bValue =
            rowB.kind === 'deal-parent'
              ? Number(rowB.pricing.packagePaidUSD || 0)
              : Number(b.total_amount || 0);
          break;
        case 'status': {
          const pick = (row: DealDisplayRow<any>, appt: any) =>
            row.kind === 'deal-parent'
              ? row.appointments.find((x: any) => x.id === row.pricing.chargedAppointmentId) || appt
              : appt;
          const apptA = pick(rowA, a);
          const apptB = pick(rowB, b);
          const aState = derivePaymentState(
            apptA.status,
            apptA.payment_status,
            apptA.payment_method || 'cash'
          );
          const bState = derivePaymentState(
            apptB.status,
            apptB.payment_status,
            apptB.payment_method || 'cash'
          );
          aValue = getPaymentStatusOnlyLabel(aState, apptA.payment_method || 'cash').toLowerCase();
          bValue = getPaymentStatusOnlyLabel(bState, apptB.payment_method || 'cash').toLowerCase();
          break;
        }
        case 'appointmentStatus':
          aValue =
            rowA.kind === 'deal-parent'
              ? (() => {
                  const sing =
                    String(rowA.deal?.title || '') === 'Single'
                      ? pickSingChainStatusAppointment(rowA.appointments, a)
                      : null;
                  return sing
                    ? getAppointmentStatusLabel(
                        sing.status,
                        (sing as any).notes,
                        getRescheduleHints(sing as any)
                      ).toLowerCase()
                    : getAppointmentStatusLabel(
                        getUnifiedPackageStatus(rowA.appointments),
                        null
                      ).toLowerCase();
                })()
              : getAppointmentStatusLabel(a.status, a.notes).toLowerCase();
          bValue =
            rowB.kind === 'deal-parent'
              ? (() => {
                  const sing =
                    String(rowB.deal?.title || '') === 'Single'
                      ? pickSingChainStatusAppointment(rowB.appointments, b)
                      : null;
                  return sing
                    ? getAppointmentStatusLabel(
                        sing.status,
                        (sing as any).notes,
                        getRescheduleHints(sing as any)
                      ).toLowerCase()
                    : getAppointmentStatusLabel(
                        getUnifiedPackageStatus(rowB.appointments),
                        null
                      ).toLowerCase();
                })()
              : getAppointmentStatusLabel(b.status, b.notes).toLowerCase();
          break;
        default:
          break;
      }

      return compareSortableValues(aValue, bValue, sortConfig.direction);
    }
  );

  // Keep shared multi-day PAY siblings adjacent so Payment ID rowspan can merge.
  const paymentDisplayRows = (() => {
    const rows = paymentDisplayRowsSorted;
    const out: typeof rows = [];
    const emitted = new Set<string>();
    for (const row of rows) {
      if (row.kind !== 'regular') {
        out.push(row);
        continue;
      }
      const apptId = String(row.appointment.id);
      if (emitted.has(apptId)) continue;
      const siblings = resolveSharedPaymentGroupVisits(
        row.appointment as any,
        appointments as any[]
      );
      if (siblings.length > 1) {
        const siblingIds = new Set(siblings.map((s) => String(s.id)));
        for (const candidate of rows) {
          if (candidate.kind !== 'regular') continue;
          const id = String(candidate.appointment.id);
          if (!siblingIds.has(id) || emitted.has(id)) continue;
          out.push(candidate);
          emitted.add(id);
        }
      } else {
        out.push(row);
        emitted.add(apptId);
      }
    }
    return out;
  })();

  const totalPages = Math.ceil((paymentBlockTotal || paymentDisplayRows.length) / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + paymentDisplayRows.length;
  const pageDisplayRows = paymentDisplayRows;
  const paginatedListItemsBase = pageDisplayRows.map((row) => {
    if (row.kind === 'deal-parent') {
      const charged =
        row.appointments.find((a) => a.id === row.pricing.chargedAppointmentId) || row.primary;
      const isSingDeal = String(row.deal.title || '') === 'Single';
      const singStatusApt = isSingDeal
        ? pickSingChainStatusAppointment(row.appointments, row.primary) || row.primary
        : null;
      return {
        key: `pkg-${row.groupKey}`,
        appointment: charged as AppointmentWithDetails,
        packageVisits: row.appointments as AppointmentWithDetails[],
        dealPricing: row.pricing,
        dealTitle: row.deal.title,
        dealPackageLabel: row.deal.packageLabel,
        dealDiscountPercent: row.deal.discountPercent,
        dateRangeLabel: getDealDateRangeLabel(row.appointments),
        isPackage: true as const,
        packageStatus: singStatusApt
          ? String(singStatusApt.status || 'confirmed')
          : getUnifiedPackageStatus(row.appointments),
        packageStatusAppointment: (singStatusApt || null) as AppointmentWithDetails | null,
        paymentIdMergeKey: null as string | null,
        paymentIdRowSpan: 1,
        showPaymentIdCell: true,
      };
    }
    const sharedVisits = resolveSharedPaymentGroupVisits(
      row.appointment as any,
      appointments as any[]
    );
    const mergeKey =
      sharedVisits.length > 1
        ? getSharedPaymentCandidateKey(row.appointment as any) ||
          resolvePaymentIdDisplay(row.appointment as any, appointments).value
        : null;
    return {
      key: String(row.appointment.id),
      appointment: row.appointment as AppointmentWithDetails,
      packageVisits:
        sharedVisits.length > 1
          ? (sharedVisits as AppointmentWithDetails[])
          : (null as AppointmentWithDetails[] | null),
      dealPricing: null as {
        packagePaidUSD: number;
        packageCatalogUSD: number;
        discountPercent: number;
        chargedAppointmentId: string | null;
      } | null,
      dealTitle: null as string | null,
      dealPackageLabel: null as string | null,
      dealDiscountPercent: 0,
      dateRangeLabel: null as string | null,
      isPackage: false as const,
      packageStatus: null as string | null,
      packageStatusAppointment: null as AppointmentWithDetails | null,
      paymentIdMergeKey: mergeKey,
      paymentIdRowSpan: 1,
      showPaymentIdCell: true,
    };
  });

  // Merge Payment ID cells for consecutive multi-day / shared-PAY rows on this page.
  const paginatedListItems = (() => {
    const items = paginatedListItemsBase.map((item) => ({ ...item }));
    let i = 0;
    while (i < items.length) {
      const key = items[i].paymentIdMergeKey;
      if (!key || items[i].isPackage) {
        i += 1;
        continue;
      }
      let j = i + 1;
      while (j < items.length && items[j].paymentIdMergeKey === key && !items[j].isPackage) {
        j += 1;
      }
      const span = j - i;
      if (span > 1) {
        items[i].paymentIdRowSpan = span;
        items[i].showPaymentIdCell = true;
        for (let k = i + 1; k < j; k += 1) {
          items[k].paymentIdRowSpan = 0;
          items[k].showPaymentIdCell = false;
        }
      }
      i = j;
    }
    return items;
  })();
  const formatMoney = (usd: number) => formatCurrency(convertFromUSD(usd));

  async function openPaymentDetails(
    appointment: AppointmentWithDetails,
    packageVisits?: AppointmentWithDetails[] | null,
    overview = false
  ) {
    const sharedVisits =
      packageVisits?.length && packageVisits.length > 1
        ? packageVisits
        : resolveSharedPaymentGroupVisits(appointment as any, appointments as any[]);

    // Hydrate full package/multi-visit set (all statuses) — never stop at Visit 1
    const visits = await hydratePackageVisitAppointments({
      appointment,
      packageVisits:
        sharedVisits.length > 1
          ? (sharedVisits as AppointmentWithDetails[])
          : packageVisits,
      catalog: appointments,
      dealContext,
    });

    // Keep catalog warm for subsequent opens / list grouping
    if (visits.length > 1) {
      setAppointments((prev) => mergeAppointmentsById(prev, visits));
    }

    setSelectedAppointment(appointment);
    setPackageSheetAppointments(visits.length > 1 ? visits : null);
    setStartOnPackageOverview(Boolean(overview && visits.length > 1));
    setPaymentDetailsOpen(true);
  }

  function openRelatedPaymentDetails(appointmentId: string) {
    for (const row of paymentDisplayRows) {
      if (row.kind === 'deal-parent') {
        const match = row.appointments.find((a) => a.id === appointmentId);
        if (!match) continue;
        const charged =
          row.appointments.find((a) => a.id === row.pricing.chargedAppointmentId) || row.primary;
        void openPaymentDetails(
          charged as AppointmentWithDetails,
          row.appointments as AppointmentWithDetails[],
          true
        );
        return;
      }
      if (row.appointment.id === appointmentId) {
        void openPaymentDetails(row.appointment as AppointmentWithDetails);
        return;
      }
    }

    const related = appointments.find((appt) => appt.id === appointmentId);
    if (related) void openPaymentDetails(related);
  }

  function handlePaymentDetailsOpenChange(open: boolean) {
    setPaymentDetailsOpen(open);
    if (!open) {
      setSelectedAppointment(null);
      setPackageSheetAppointments(null);
      setStartOnPackageOverview(false);
    }
  }

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">Payments</h1>
            <p className="text-sm text-slate-600 mt-1">
              Manage transactions and revenue (last {historyRangeLabel(historyMonths)})
            </p>
          </div>
          <Select
            value={String(historyMonths)}
            onValueChange={(value) => {
              const next = Number(value) as HistoryRangeMonths;
              setHistoryMonths(next);
              persistHistoryMonths(next);
            }}
          >
            <SelectTrigger className="h-9 sm:h-10 w-[140px] rounded-lg border-[var(--admin-border)] bg-white text-xs sm:text-sm shadow-sm">
              <SelectValue placeholder="History" />
            </SelectTrigger>
            <SelectContent>
              {HISTORY_RANGE_OPTIONS.map((opt) => (
                <SelectItem key={opt.months} value={String(opt.months)}>
                  Last {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <PaymentsStatsRow
          totalRevenue={formatCurrency(convertFromUSD(totalRevenue))}
          unpaidAmount={formatCurrency(convertFromUSD(unpaidAmount))}
          refundedAmount={formatCurrency(convertFromUSD(refundedAmount))}
          revenueBreakdown={{
            visitCollections: formatCurrency(convertFromUSD(visitRevenue)),
            collectedFees: formatCurrency(convertFromUSD(collectedDuesOutsideVisits)),
            total: formatCurrency(convertFromUSD(totalRevenue)),
          }}
          revenueItems={revenuePresentRows}
        />

        {loading && appointments.length === 0 ? (
          <Card className="border-[var(--admin-border)] shadow-sm">
            <CardContent className="text-center py-8 sm:py-12">
              <div className="animate-spin rounded-full h-6 w-6 sm:h-8 sm:w-8 border-b-2 border-[var(--admin-blue)] mx-auto" />
            </CardContent>
          </Card>
        ) : appointments.length === 0 ? (
          <Card className="border-[var(--admin-border)] shadow-sm">
            <CardContent className="text-center py-8 sm:py-12">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--admin-blue-soft)]">
                <Banknote className="h-5 w-5 text-[var(--admin-blue)]" />
              </div>
              <p className="text-xs sm:text-sm text-slate-500">No appointments found</p>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden bg-white">
            <CardHeader className="px-3 sm:px-4 pt-3.5 sm:pt-4 pb-3 border-b border-[var(--admin-border)] bg-[var(--admin-canvas)]/40">
              <ListToolbar
                rowsValue={itemsPerPage}
                onRowsChange={(rows) => {
                  setItemsPerPage(rows);
                  setCurrentPage(1);
                }}
                searchValue={searchTerm}
                onSearchChange={setSearchTerm}
                searchPlaceholder="Search PAY-/SING-/BUN- id, date, customer, services…"
                filters={statusOptions}
                filterValue={statusFilter}
                onFilterChange={setStatusFilter}
                leading={
                  <div className="flex items-center gap-2 min-w-0">
                    <CardTitle className="text-lg sm:text-xl text-slate-900">Payment History</CardTitle>
                    {loadingMore && (
                      <span className="text-[10px] sm:text-xs font-normal text-slate-400 whitespace-nowrap">
                        Loading more…
                      </span>
                    )}
                  </div>
                }
                leadingClassName="text-slate-900"
              />
            </CardHeader>
            <CardContent className="p-0">
              {paginatedListItems.length === 0 ? (
                <div className="text-center py-10 px-4">
                  <p className="text-sm text-slate-600">No payments match your search</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Try a name, appointment id, or payment id
                  </p>
                </div>
              ) : (
              <>
              {/* Mobile Card View */}
              <div className="block md:hidden space-y-2 px-3 pb-3">
                {paginatedListItems.map((item, index) => {
                  const appointment = item.appointment;
                  const timeRange = item.isPackage
                    ? { start: item.dateRangeLabel || '', end: '', label: item.dateRangeLabel || '' }
                    : getTimeRange(appointment);
                  const appointmentStatus = (appointment as any).status || null;
                  const dbPaymentStatus = (appointment as any).payment_status || null;
                  const paymentMethod = (appointment as any).payment_method || 'cash';
                  const notes = (appointment as any).notes || '';
                  const serialNumber = (currentPage - 1) * itemsPerPage + index + 1;
                  
                  // Derive internal payment state from DB values
                  const paymentState = derivePaymentState(appointmentStatus, dbPaymentStatus, paymentMethod);

                  // Rescheduled-source: detect via notes OR reverse-lookup (no-fee reschedules)
                  const isRescheduledSource =
                    isRescheduleSourceAppointment(
                      notes,
                      appointmentStatus,
                      getRescheduleHints(appointment as any)
                    ) || (appointment as any).id in rescheduledToMap;
                  const paymentStatusState = resolvePaymentStatusForRow(
                    appointment,
                    isRescheduledSource && paymentMethod?.toLowerCase() === 'card'
                      ? 'COLLECTED'
                      : paymentState,
                    item.packageVisits
                  );
                  const packageStatusApt = item.packageStatusAppointment;
                  const appointmentStatusLabel = item.isPackage
                    ? packageStatusApt
                      ? getAppointmentStatusLabel(
                          packageStatusApt.status,
                          (packageStatusApt as any).notes,
                          getRescheduleHints(packageStatusApt as any)
                        )
                      : getAppointmentStatusLabel(item.packageStatus, null)
                    : getAppointmentStatusLabel(
                        appointmentStatus,
                        notes,
                        getRescheduleHints(appointment as any)
                      );
                  const appointmentStatusClasses = item.isPackage
                    ? packageStatusApt
                      ? getAppointmentStatusColor(
                          packageStatusApt.status,
                          (packageStatusApt as any).notes,
                          getRescheduleHints(packageStatusApt as any)
                        )
                      : getAppointmentStatusColor(item.packageStatus, null)
                    : getAppointmentStatusColor(
                        appointmentStatus,
                        notes,
                        getRescheduleHints(appointment as any)
                      );
                  const mobileRelation = item.isPackage
                    ? getPackageRescheduleRelationIds(
                        item.packageVisits || [appointment],
                        rescheduleLinkMaps
                      )
                    : getRescheduleRelationIds(appointment.id, rescheduleLinkMaps);

                  return (
                    <div key={item.key} className="space-y-1.5">
                    <Card 
                      className="border border-[var(--admin-border)] cursor-pointer hover:border-[var(--admin-blue)]/40 hover:bg-[var(--admin-blue-soft)]/40 hover:shadow-sm transition-all"
                      onClick={() => {
                        void openPaymentDetails(appointment, item.packageVisits, item.isPackage);
                      }}
                    >
                      <CardContent className="p-3">
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                              <Badge className={`${appointmentStatusClasses} text-[9px] px-1.5 py-0`}>
                                {appointmentStatusLabel}
                              </Badge>
                              <span className="text-[10px] text-slate-500">Sr.{serialNumber}</span>
                            </div>
                            {(mobileRelation.rescheduledToId || mobileRelation.createdFromId) ? (
                              <RescheduleRelationLabel
                                rescheduledToId={mobileRelation.rescheduledToId}
                                createdFromId={mobileRelation.createdFromId}
                                toLabel="Linked to"
                                fromLabel="Linked from"
                                onRescheduledToClick={
                                  mobileRelation.rescheduledToAppointmentId
                                    ? () =>
                                        openRelatedPaymentDetails(
                                          mobileRelation.rescheduledToAppointmentId!
                                        )
                                    : undefined
                                }
                                onCreatedFromClick={
                                  mobileRelation.createdFromAppointmentId
                                    ? () =>
                                        openRelatedPaymentDetails(
                                          mobileRelation.createdFromAppointmentId!
                                        )
                                    : undefined
                                }
                              />
                            ) : null}
                            <h3 className="font-semibold text-sm text-slate-900 truncate">
                              {getCustomerName(appointment)}
                            </h3>
                            <div className="mt-1.5">
                              <AppointmentServicesCell
                                title={
                                  item.isPackage
                                    ? item.dealTitle
                                    : getDealVisitInfo(appointment as any, dealContext)?.title || null
                                }
                                services={getAppointmentServices(appointment)}
                                getServiceLabel={(service, index) =>
                                  getServiceStaffLabel(appointment, service, index)
                                }
                                emptyLabel={getProfessionalName(appointment)}
                              />
                            </div>
                            {(() => {
                              const payId = resolvePaymentIdDisplay(
                                appointment as any,
                                item.isPackage
                                  ? (item.packageVisits as any[]) || [appointment]
                                  : appointments
                              );
                              const aptId = getMainOrAppointmentDisplayId(appointment as any);
                              const expandKey = item.isPackage ? item.key : null;
                              const isExpanded =
                                Boolean(expandKey) && expandedMainKeys.has(String(expandKey));
                              return (
                                <div className="mt-0.5 flex flex-col items-start gap-0.5">
                                  <div className="flex flex-wrap items-center gap-1">
                                    {expandKey ? (
                                      <button
                                        type="button"
                                        data-row-action="true"
                                        title={isExpanded ? 'Hide visits' : 'Show visits'}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          toggleMainExpanded(String(expandKey));
                                        }}
                                        className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded text-slate-500"
                                      >
                                        <ChevronDown
                                          className={`h-3 w-3 transition-transform ${
                                            isExpanded ? 'rotate-0' : '-rotate-90'
                                          }`}
                                        />
                                      </button>
                                    ) : null}
                                    <p
                                      className={`text-[9px] ${
                                        payId.kind === 'id'
                                          ? 'text-slate-400 font-mono'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {payId.value}
                                    </p>
                                    <PaymentBookingKindBadge item={item} />
                                  </div>
                                  {aptId ? (
                                    <p
                                      className="text-[9px] text-slate-400 font-mono"
                                      title={item.isPackage ? 'Main booking ID' : 'Appointment ID'}
                                    >
                                      {aptId}
                                    </p>
                                  ) : null}
                                  <AppointmentBranchLabel
                                    name={getBranchName(appointment)}
                                    className="max-w-[14rem]"
                                  />
                                </div>
                              );
                            })()}
                          </div>
                          <div className="text-right flex-shrink-0">
                            {(() => {
                              const taxInfo = getTaxInfo(appointment);
                              const totalAmount = Number((appointment as any).total_amount || 0);
                              if (item.isPackage) {
                                const parentBadges = getParentPackageAmountBadges(item);
                                return (
                                  <PaymentAmountBadges
                                    badges={parentBadges}
                                    formatMoney={(usd) => formatCurrency(convertFromUSD(usd))}
                                  />
                                );
                              }
                              const paymentSummary = getPaymentBadgesForAmount(appointment as any);

                              if (paymentBadgesNeedStack(paymentSummary)) {
                                return (
                                  <PaymentAmountBadges
                                    badges={paymentSummary}
                                    formatMoney={(usd) => formatCurrency(convertFromUSD(usd))}
                                  />
                                );
                              }

                              if (taxInfo && taxInfo.taxEnabled) {
                                const dealInfo = getDealVisitInfo(appointment as any, dealContext);
                                const isPackageChargeRow =
                                  !!dealInfo &&
                                  (dealInfo.chargedAppointmentId === appointment.id ||
                                    (dealInfo.siblingCount <= 1 && dealInfo.packagePaidUSD > 0) ||
                                    (Number((appointment as any).total_amount || 0) > 0.009 &&
                                      !dealInfo.visitIncluded));
                                const displayTotal = isPackageChargeRow
                                  ? Number(dealInfo?.packagePaidUSD || totalAmount || 0)
                                  : Number(totalAmount || 0);
                                return (
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <div className="text-xs font-semibold text-slate-900 cursor-help text-right">
                                          {dealInfo ? (
                                            isPackageChargeRow ? (
                                              <DealPackageAmountCell
                                                pricing={{
                                                  packagePaidUSD: dealInfo.packagePaidUSD,
                                                  packageCatalogUSD: dealInfo.packageCatalogUSD,
                                                  discountPercent: dealInfo.discountPercent,
                                                  chargedAppointmentId: dealInfo.chargedAppointmentId,
                                                }}
                                                formatMoney={formatMoney}
                                                className="items-end"
                                              />
                                            ) : (
                                              <DealVisitAmountCell
                                                included
                                                visitAmountUSD={dealInfo.visitAmountUSD}
                                                formatMoney={formatMoney}
                                                className="items-end"
                                              />
                                            )
                                          ) : (
                                            formatCurrency(convertFromUSD(totalAmount))
                                          )}
                                        </div>
                                      </TooltipTrigger>
                                      <TooltipContent className="bg-slate-900 text-white text-xs p-2">
                                        <div className="space-y-1">
                                          <div className="flex justify-between gap-4">
                                            <span>Subtotal:</span>
                                            <span>{formatCurrency(convertFromUSD(taxInfo.subtotal))}</span>
                                          </div>
                                          <div className="flex justify-between gap-4">
                                            <span>Tax ({taxInfo.taxPercentage}%):</span>
                                            <span>{formatCurrency(convertFromUSD(taxInfo.taxAmount))}</span>
                                          </div>
                                          <div className="flex justify-between gap-4 border-t border-slate-700 pt-1 mt-1">
                                            <span className="font-semibold">Total:</span>
                                            <span className="font-semibold">
                                              {formatCurrency(convertFromUSD(displayTotal))}
                                            </span>
                                          </div>
                                        </div>
                                      </TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                );
                              }
                              const dealInfo = getDealVisitInfo(appointment as any, dealContext);
                              if (dealInfo) {
                                const isPackageChargeRow =
                                  dealInfo.chargedAppointmentId === appointment.id ||
                                  (dealInfo.siblingCount <= 1 && dealInfo.packagePaidUSD > 0);
                                return isPackageChargeRow ? (
                                  <DealPackageAmountCell
                                    pricing={{
                                      packagePaidUSD: dealInfo.packagePaidUSD,
                                      packageCatalogUSD: dealInfo.packageCatalogUSD,
                                      discountPercent: dealInfo.discountPercent,
                                      chargedAppointmentId: dealInfo.chargedAppointmentId,
                                    }}
                                    formatMoney={formatMoney}
                                    className="items-end"
                                  />
                                ) : (
                                  <DealVisitAmountCell
                                    included
                                    visitAmountUSD={dealInfo.visitAmountUSD}
                                    formatMoney={formatMoney}
                                    className="items-end"
                                  />
                                );
                              }
                              return (
                                <div className="text-xs font-semibold text-slate-900">
                                  {formatCurrency(convertFromUSD(totalAmount))}
                                </div>
                              );
                            })()}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 text-[10px] text-slate-600">
                            <span>
                              {item.isPackage
                                ? (item.dateRangeLabel || format(new Date(appointment.appointment_date), 'MMM d, yyyy'))
                                : format(new Date(appointment.appointment_date), 'MMM d, yyyy')}
                            </span>
                            {!item.isPackage && (
                              <>
                                <span className="text-slate-400">•</span>
                                <span>{timeRange.label || `${timeRange.start}${timeRange.end ? ` - ${timeRange.end}` : ''}`}</span>
                              </>
                            )}
                            {item.isPackage && (
                              <>
                                <span className="text-slate-400">•</span>
                                <span>Multiple Time Slots</span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-2 pt-1 border-t border-slate-100 flex-wrap">
                            <PaymentStatusBadge
                              paymentState={paymentStatusState}
                              paymentMethod={paymentMethod}
                              className="text-[9px]"
                            />
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                    {item.isPackage &&
                    expandedMainKeys.has(item.key) &&
                    item.packageVisits?.length
                      ? item.packageVisits.map((visit, visitIdx) => (
                          <Card
                            key={`pay-visit-${visit.id}`}
                            className="border border-[var(--admin-border)] ml-3 bg-[var(--admin-canvas)]/70 cursor-pointer"
                            onClick={() => void openPaymentDetails(visit, item.packageVisits, false)}
                          >
                            <CardContent className="p-2.5 space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] text-slate-600">
                                  {getAppointmentDisplayId(visit as any)}
                                </span>
                                <span className="text-[9px] text-slate-500">
                                  Visit {visitIdx + 1}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-500">
                                {format(new Date(visit.appointment_date), 'MMM d, yyyy')}
                              </p>
                            </CardContent>
                          </Card>
                        ))
                      : null}
                  </div>
                  );
                })}
              </div>

              {/* Desktop Table View — Payments columns, Appointments alignment/theme */}
              <div className="hidden md:block w-full overflow-x-hidden font-sans antialiased rounded-lg border border-[var(--admin-border)]">
              <Table
                containerClassName="!overflow-x-hidden !overflow-y-visible"
                className="w-full table-fixed border-collapse text-[13px] text-slate-800 [&_tr]:hover:bg-transparent [&_th]:border-y [&_th]:border-y-[var(--admin-border)] [&_th]:border-x [&_th]:border-x-[var(--admin-border)]/60 [&_th]:align-middle [&_td]:border-y [&_td]:border-y-[var(--admin-border)] [&_td]:border-x [&_td]:border-x-[var(--admin-border)]/60 [&_td]:align-middle [&_td]:h-full"
              >
                <TableHeader>
                  <TableRow className="h-12 bg-[var(--admin-canvas)] hover:bg-[var(--admin-canvas)]">
                      <TableHead className="w-[4%] text-center align-middle text-xs font-semibold text-slate-600 px-2">
                        Sr.
                      </TableHead>
                      <TableHead className="w-[14%] text-center align-middle text-xs font-semibold text-slate-600 px-3">
                        <button
                          type="button"
                          onClick={() => handleSort('paymentId')}
                          className="inline-flex items-center justify-center gap-1 text-slate-600"
                        >
                          <span>Payment ID</span>
                          <SortIndicator column="paymentId" />
                        </button>
                      </TableHead>
                      <TableHead className="w-[14%] text-center align-middle text-xs font-semibold text-slate-600 px-3">
                        <button
                          type="button"
                          onClick={() => handleSort('date')}
                          className="inline-flex items-center justify-center gap-1 text-slate-600"
                        >
                          <span>Date &amp; Time</span>
                          <SortIndicator column="date" />
                        </button>
                      </TableHead>
                      <TableHead className="w-[12%] text-center align-middle text-xs font-semibold text-slate-600 px-3">
                        <button
                          type="button"
                          onClick={() => handleSort('customer')}
                          className="inline-flex items-center justify-center gap-1 text-slate-600"
                        >
                          <span>Customer</span>
                          <SortIndicator column="customer" />
                        </button>
                      </TableHead>
                      <TableHead className="w-[16%] text-center align-middle text-xs font-semibold text-slate-600 px-3">
                        <button
                          type="button"
                          onClick={() => handleSort('professional')}
                          className="inline-flex items-center justify-center gap-1 text-slate-600"
                        >
                          <span>Services</span>
                          <SortIndicator column="professional" />
                        </button>
                      </TableHead>
                      <TableHead className="w-[12%] text-center align-middle text-xs font-semibold text-slate-600 px-3">
                        <button
                          type="button"
                          onClick={() => handleSort('amount')}
                          className="inline-flex items-center justify-center gap-1 text-slate-600"
                        >
                          <span>Amount</span>
                          <SortIndicator column="amount" />
                        </button>
                      </TableHead>
                      <TableHead className="w-[14%] text-center align-middle text-xs font-semibold text-slate-600 px-3">
                        <button
                          type="button"
                          onClick={() => handleSort('status')}
                          className="inline-flex items-center justify-center gap-1 text-slate-600"
                        >
                          <span>Payment Status</span>
                          <SortIndicator column="status" />
                        </button>
                      </TableHead>
                      <TableHead className="w-[14%] text-center align-middle text-xs font-semibold text-slate-600 px-3">
                        <button
                          type="button"
                          onClick={() => handleSort('appointmentStatus')}
                          className="inline-flex items-center justify-center gap-1 text-slate-600"
                        >
                          <span>Appointment Status</span>
                          <SortIndicator column="appointmentStatus" />
                        </button>
                      </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedListItems.map((item, index) => {
                    const appointment = item.appointment;
                    const timeRange = item.isPackage
                      ? { start: item.dateRangeLabel || '', end: '', label: item.dateRangeLabel || '' }
                      : getTimeRange(appointment);
                    const appointmentStatus = (appointment as any).status || null;
                    const dbPaymentStatus = (appointment as any).payment_status || null;
                    const paymentMethod = (appointment as any).payment_method || 'cash';
                    const notes = (appointment as any).notes || '';
                    const serialNumber = (currentPage - 1) * itemsPerPage + index + 1;
                    
                    // Derive internal payment state from DB values
                    const paymentState = derivePaymentState(appointmentStatus, dbPaymentStatus, paymentMethod);

                    // Rescheduled-source: detect via notes OR reverse-lookup (no-fee reschedules)
                    const isRescheduledSource =
                      isRescheduleSourceAppointment(
                        notes,
                        appointmentStatus,
                        getRescheduleHints(appointment as any)
                      ) || (appointment as any).id in rescheduledToMap;
                    const paymentStatusState = resolvePaymentStatusForRow(
                      appointment,
                      isRescheduledSource && paymentMethod?.toLowerCase() === 'card'
                        ? 'COLLECTED'
                        : paymentState,
                      item.packageVisits
                    );
                    const packageStatusApt = item.packageStatusAppointment;
                    const appointmentStatusLabel = item.isPackage
                      ? packageStatusApt
                        ? getAppointmentStatusLabel(
                            packageStatusApt.status,
                            (packageStatusApt as any).notes,
                            getRescheduleHints(packageStatusApt as any)
                          )
                        : getAppointmentStatusLabel(item.packageStatus, null)
                      : getAppointmentStatusLabel(
                          appointmentStatus,
                          notes,
                          getRescheduleHints(appointment as any)
                        );
                    const appointmentStatusClasses = item.isPackage
                      ? packageStatusApt
                        ? getAppointmentStatusColor(
                            packageStatusApt.status,
                            (packageStatusApt as any).notes,
                            getRescheduleHints(packageStatusApt as any)
                          )
                        : getAppointmentStatusColor(item.packageStatus, null)
                      : getAppointmentStatusColor(
                          appointmentStatus,
                          notes,
                          getRescheduleHints(appointment as any)
                        );
                    const pairRole = item.isPackage ? null : getReschedulePairRole(paginatedListItems.map((x) => x.appointment), index, rescheduleLinkMaps);
                    const relation = item.isPackage
                      ? getPackageRescheduleRelationIds(
                          item.packageVisits || [appointment],
                          rescheduleLinkMaps
                        )
                      : getRescheduleRelationIds(appointment.id, rescheduleLinkMaps);
                    const dateLabel = item.isPackage
                      ? (item.dateRangeLabel || format(new Date(appointment.appointment_date), 'EEE, MMM d, yyyy'))
                      : format(new Date(appointment.appointment_date), 'EEE, MMM d, yyyy');
                    const timeLabel = item.isPackage
                      ? 'Multiple time slots'
                      : timeRange.label ||
                        (timeRange.end
                          ? `${timeRange.start} – ${timeRange.end}`
                          : timeRange.start);
                    
                    const isMainExpanded =
                      item.isPackage && expandedMainKeys.has(item.key);

                    return (
                      <>
                      <TableRow 
                        key={item.key}
                        className={`h-auto cursor-pointer hover:bg-transparent bg-white ${
                          pairRole === 'start' || pairRole === 'middle' ? 'border-b-[var(--admin-border)]' : ''
                        }`}
                        onClick={() => {
                          void openPaymentDetails(
                            appointment,
                            item.packageVisits,
                            item.isPackage
                          );
                        }}
                      >
                          <TableCell className="text-center align-middle text-xs text-slate-500 tabular-nums px-3 py-5">
                            {serialNumber}
                        </TableCell>
                          {item.showPaymentIdCell ? (
                          <TableCell
                            className="relative !text-center align-middle px-3 py-5 overflow-visible"
                            rowSpan={item.paymentIdRowSpan > 1 ? item.paymentIdRowSpan : undefined}
                          >
                          <RescheduleConnector role={pairRole} />
                          <div className={`flex flex-col items-center justify-center gap-0.5 min-w-0 text-center ${pairRole ? 'pl-3.5' : ''}`}>
                            {(() => {
                              const payId = resolvePaymentIdDisplay(
                                appointment as any,
                                item.packageVisits?.length
                                  ? (item.packageVisits as any[])
                                  : appointments
                              );
                              const aptId = getMainOrAppointmentDisplayId(appointment as any);
                              const isExpanded =
                                item.isPackage && expandedMainKeys.has(item.key);
                              const idTitle = item.isPackage
                                ? 'Main booking ID'
                                : 'Appointment ID';
                              const expandBtn = item.isPackage ? (
                                <button
                                  type="button"
                                  data-row-action="true"
                                  title={isExpanded ? 'Hide visits' : 'Show visits'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleMainExpanded(item.key);
                                  }}
                                  className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                                >
                                  <ChevronDown
                                    className={`h-3 w-3 transition-transform ${
                                      isExpanded ? 'rotate-0' : '-rotate-90'
                                    }`}
                                  />
                                </button>
                              ) : null;
                              const idBlock = aptId ? (
                                <span
                                  className="font-mono text-[10px] text-slate-500 tracking-tight break-all"
                                  title={idTitle}
                                >
                                  {aptId}
                                </span>
                              ) : null;
                              if (payId.kind === 'id') {
                                return (
                                  <>
                                    <div className="flex items-center justify-center gap-1">
                                      {expandBtn}
                                      <span className="font-mono text-[13px] font-semibold text-[#0F2744] tracking-tight break-all">
                                        {payId.value}
                                      </span>
                                    </div>
                                    {idBlock}
                                    <PaymentBookingKindBadge item={item} />
                                  </>
                                );
                              }
                              return (
                                <>
                                  <div className="flex items-center justify-center gap-1">
                                    {expandBtn}
                                    <span className="text-[12px] font-medium text-slate-500 leading-snug">
                                      {payId.value}
                                    </span>
                                  </div>
                                  {idBlock}
                                  <PaymentBookingKindBadge item={item} />
                                </>
                              );
                            })()}
                            <AppointmentBranchLabel
                              name={getBranchName(appointment)}
                              className="mt-0.5 max-w-[11rem]"
                            />
                          </div>
                        </TableCell>
                          ) : null}
                          <TableCell className="text-center align-middle px-3 py-5">
                          <div className="flex h-full w-full flex-col items-center justify-center gap-1 min-w-0 text-center">
                            <span className="inline-flex items-center gap-1.5 text-[13px] lg:text-sm font-normal text-slate-800 tracking-tight break-words">
                              <CalendarDays className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" aria-hidden />
                              {dateLabel}
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-xs font-normal text-slate-500 tracking-tight break-words">
                              <Clock3 className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" aria-hidden />
                              {timeLabel}
                            </span>
                          </div>
                        </TableCell>
                          <TableCell className="text-center align-middle px-3 py-5">
                            <div className="inline-flex h-full w-full items-center justify-center gap-2 min-w-0 max-w-full">
                              <UserRound className="h-4 w-4 flex-shrink-0 text-slate-400" aria-hidden />
                              <span className="font-normal text-slate-800 break-words text-[13px] lg:text-sm leading-snug tracking-tight">
                                {getCustomerName(appointment)}
                              </span>
                            </div>
                        </TableCell>
                          <TableCell className="text-center align-middle px-3 py-5">
                            <AppointmentServicesCell
                              className="items-center text-center"
                              title={
                                item.isPackage
                                  ? item.dealTitle
                                  : getDealVisitInfo(appointment as any, dealContext)?.title || null
                              }
                              services={getAppointmentServices(appointment)}
                              getServiceLabel={(service, index) =>
                                getServiceStaffLabel(appointment, service, index)
                              }
                              emptyLabel={getProfessionalName(appointment)}
                            />
                        </TableCell>
                          <TableCell className="text-center align-middle px-3 py-5">
                            <div className="flex h-full w-full flex-col items-center justify-center min-w-0 text-center">
                            {(() => {
                              const taxInfo = getTaxInfo(appointment);
                              const totalAmount = Number((appointment as any).total_amount || 0);
                              if (item.isPackage) {
                                const parentBadges = getParentPackageAmountBadges(item);
                                return (
                                  <PaymentAmountBadges
                                    badges={parentBadges}
                                    formatMoney={(usd) => formatCurrency(convertFromUSD(usd))}
                                    size="xs"
                                    className="items-center"
                                  />
                                );
                              }
                              const paymentSummary = getPaymentBadgesForAmount(appointment as any);

                              if (paymentBadgesNeedStack(paymentSummary)) {
                                return (
                                  <PaymentAmountBadges
                                    badges={paymentSummary}
                                    formatMoney={(usd) => formatCurrency(convertFromUSD(usd))}
                                    size="xs"
                                    className="items-center"
                                  />
                                );
                              }

                              const dealInfo = getDealVisitInfo(appointment as any, dealContext);
                              if (dealInfo) {
                                const isPackageChargeRow =
                                  dealInfo.chargedAppointmentId === appointment.id ||
                                  (dealInfo.siblingCount <= 1 && dealInfo.packagePaidUSD > 0);
                                return isPackageChargeRow ? (
                                  <DealPackageAmountCell
                                    pricing={{
                                      packagePaidUSD: dealInfo.packagePaidUSD,
                                      packageCatalogUSD: dealInfo.packageCatalogUSD,
                                      discountPercent: dealInfo.discountPercent,
                                      chargedAppointmentId: dealInfo.chargedAppointmentId,
                                    }}
                                    formatMoney={formatMoney}
                                    className="items-center text-center"
                                  />
                                ) : (
                                  <DealVisitAmountCell
                                    included
                                    visitAmountUSD={dealInfo.visitAmountUSD}
                                    formatMoney={formatMoney}
                                    className="items-center text-center"
                                  />
                                );
                              }

                              const amountNode = (
                                <span className="text-[15px] font-bold text-slate-900 tabular-nums tracking-tight leading-none">
                                  {formatCurrency(convertFromUSD(totalAmount))}
                                </span>
                              );

                              if (taxInfo && taxInfo.taxEnabled) {
                                return (
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <div className="cursor-help w-fit mx-auto">{amountNode}</div>
                                      </TooltipTrigger>
                                      <TooltipContent className="bg-slate-900 text-white text-xs p-2">
                                        <div className="space-y-1">
                                          <div className="flex justify-between gap-4">
                                            <span>Subtotal:</span>
                                            <span>{formatCurrency(convertFromUSD(taxInfo.subtotal))}</span>
                                          </div>
                                          <div className="flex justify-between gap-4">
                                            <span>Tax ({taxInfo.taxPercentage}%):</span>
                                            <span>{formatCurrency(convertFromUSD(taxInfo.taxAmount))}</span>
                                          </div>
                                          <div className="flex justify-between gap-4 border-t border-slate-700 pt-1 mt-1">
                                            <span className="font-semibold">Total:</span>
                                            <span className="font-semibold">
                                              {formatCurrency(convertFromUSD(totalAmount))}
                                            </span>
                                          </div>
                                        </div>
                                      </TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                );
                              }

                              return amountNode;
                            })()}
                            </div>
                          </TableCell>
                        <TableCell className="text-center align-middle px-3 py-5">
                            <div className="flex h-full w-full items-center justify-center">
                            <PaymentStatusBadge
                              paymentState={paymentStatusState}
                              paymentMethod={paymentMethod}
                            />
                            </div>
                        </TableCell>
                        <TableCell className="text-center align-middle px-3 py-5">
                            <div className="flex h-full w-full flex-col items-center justify-center gap-1">
                            <Badge className={`${appointmentStatusClasses} text-[10px] px-1.5 py-0.5`}>
                              {appointmentStatusLabel}
                            </Badge>
                            {(relation.rescheduledToId || relation.createdFromId) ? (
                              <RescheduleRelationLabel
                                rescheduledToId={relation.rescheduledToId}
                                createdFromId={relation.createdFromId}
                                toLabel="Linked to"
                                fromLabel="Linked from"
                                onRescheduledToClick={
                                  relation.rescheduledToAppointmentId
                                    ? () =>
                                        openRelatedPaymentDetails(
                                          relation.rescheduledToAppointmentId!
                                        )
                                    : undefined
                                }
                                onCreatedFromClick={
                                  relation.createdFromAppointmentId
                                    ? () =>
                                        openRelatedPaymentDetails(
                                          relation.createdFromAppointmentId!
                                        )
                                    : undefined
                                }
                              />
                            ) : null}
                            </div>
                        </TableCell>
                      </TableRow>
                      {isMainExpanded && item.packageVisits?.length
                        ? item.packageVisits.map((visit, visitIdx) => (
                            <TableRow
                              key={`pay-visit-${item.key}-${visit.id}`}
                              className="h-auto cursor-pointer bg-[var(--admin-canvas)]/70 hover:bg-slate-50"
                              onClick={() =>
                                void openPaymentDetails(visit, item.packageVisits, false)
                              }
                            >
                              <TableCell className="text-center text-[10px] text-slate-400 px-3 py-3">
                                {visitIdx + 1}
                              </TableCell>
                              <TableCell className="text-center px-3 py-3 pl-8">
                                <span className="font-mono text-[11px] text-slate-600">
                                  {getAppointmentDisplayId(visit as any)}
                                </span>
                              </TableCell>
                              <TableCell className="text-center px-3 py-3 text-xs text-slate-600">
                                {format(new Date(visit.appointment_date), 'EEE, MMM d')}
                              </TableCell>
                              <TableCell className="text-center px-3 py-3 text-xs text-slate-400">
                                —
                              </TableCell>
                              <TableCell className="text-center px-3 py-3 text-xs text-slate-500">
                                Visit {visitIdx + 1}
                              </TableCell>
                              <TableCell className="text-center px-3 py-3 text-xs tabular-nums">
                                {formatMoney(
                                  getAppointmentVisitAmountUSD(visit as any, {
                                    offerDiscountPercent:
                                      item.dealDiscountPercent ??
                                      getDealVisitInfo(visit as any, dealContext)
                                        ?.discountPercent ??
                                      null,
                                  })
                                )}
                              </TableCell>
                              <TableCell className="text-center px-3 py-3">
                                <PaymentStatusBadge
                                  paymentState={derivePaymentState(
                                    visit.status,
                                    (visit as any).payment_status || null,
                                    String((visit as any).payment_method || '')
                                  )}
                                  paymentMethod={String((visit as any).payment_method || '')}
                                />
                              </TableCell>
                              <TableCell className="text-center px-3 py-3">
                                <Badge
                                  className={`${getAppointmentStatusColor(
                                    visit.status,
                                    (visit as any).notes,
                                    getRescheduleHints(visit as any)
                                  )} text-[10px] px-1.5 py-0.5`}
                                >
                                  {getAppointmentStatusLabel(
                                    visit.status,
                                    (visit as any).notes,
                                    getRescheduleHints(visit as any)
                                  )}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))
                        : null}
                      </>
                    );
                  })}
                </TableBody>
              </Table>
              </div>
              </>
              )}
            </CardContent>
            {paginatedListItems.length > 0 && totalPages > 1 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-t border-[var(--admin-border)] bg-[var(--admin-canvas)]/50">
                <p className="text-[10px] sm:text-[11px] text-slate-500">
                  Page{' '}
                  <span className="font-semibold text-slate-700 tabular-nums">
                    {currentPage}
                  </span>{' '}
                  of{' '}
                  <span className="font-semibold text-slate-700 tabular-nums">
                    {totalPages}
                  </span>
                </p>
                <div className="inline-flex gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={currentPage === 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="h-7 px-2.5 text-[10px] sm:text-[11px] border-[var(--admin-border)]"
                  >
                    Prev
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={currentPage === totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="h-7 px-2.5 text-[10px] sm:text-[11px] bg-[var(--admin-blue)] text-white hover:bg-[var(--admin-blue-strong)]"
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </Card>
        )}
        
        {/* Payment Details Sheet */}
        <PaymentDetailsSheet
          open={paymentDetailsOpen}
          onOpenChange={handlePaymentDetailsOpenChange}
          appointment={selectedAppointment}
          dealContext={dealContext}
          packageAppointments={packageSheetAppointments}
          startOnPackageOverview={startOnPackageOverview}
          onPackageVisitSelect={(visit) => {
            setSelectedAppointment(visit);
            setStartOnPackageOverview(false);
          }}
        />
      </div>
    </DashboardLayout>
  );
}
