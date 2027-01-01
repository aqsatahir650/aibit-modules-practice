'use client';

import { useEffect, useState, useRef, useMemo, useCallback, useDeferredValue, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AppointmentDetailSheet } from '@/components/appointments/AppointmentDetailSheet';
import { AppointmentsStatsRow } from '@/components/appointments/AppointmentsStatsRow';
import {
  AppointmentBranchLabel,
  resolveAppointmentBranchName,
} from '@/components/appointments/AppointmentBranchLabel';
import {
  APPOINTMENT_META_TAG_SCALE,
  appointmentMetaTagClass,
} from '@/components/appointments/appointmentMetaTag';
import { CancellationRefundDialog } from '@/components/appointments/CancellationRefundDialog';
import { OfferPackageCancelNotice } from '@/components/appointments/OfferPackageCancelNotice';
import { api, asList, fetchAllPages, fetchPaymentsForAppointmentIds } from '@/lib/api-client';
import { getPageSnapshot, pageSnapshotKey, setPageSnapshot } from '@/lib/page-snapshot-cache';
import { fetchPaged, mergeById } from '@/lib/fetch-paged';
import {
  DEFAULT_HISTORY_MONTHS,
  HISTORY_RANGE_OPTIONS,
  historyRangeLabel,
  historyMonthsCoveringDate,
  historyStartDate,
  persistHistoryMonths,
  readStoredHistoryMonths,
  type HistoryRangeMonths,
} from '@/lib/history-range';
import { 
  Calendar,
  ChevronDown,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Loader2,
  CalendarDays,
  CheckCircle2,
  Clock3,
  XCircle,
  Ban,
  RotateCcw,
  MoreHorizontal,
  Download,
  SlidersHorizontal,
  RefreshCw,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useRequireBranchAction } from '@/hooks/useRequireBranchAction';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { useCurrency } from '@/lib/currency-context';
import { useSalon, useScopedSalonId } from '@/lib/salon-context';
import { RefundCalculation } from '@/components/appointments/CancellationRefundCalculator';
import { resolveRefundPaymentContext, resolveRefundPaymentContextFromCache, needsAsyncRefundResolve, type RefundPaymentContext } from '@/lib/refund-payment-resolve';
import { processAppointmentRefund } from '@/lib/process-appointment-refund';
import {
  type AuthNamesMap,
  collectUserIdsNeedingAuthDisplay,
  fetchAuthNamesMap,
  getCustomerDisplayName,
} from '@/lib/customer-display';
import { appointmentMatchesSearch } from '@/lib/list-search';
import { useSalonLiveSync, notifySalonDataChanged, type SalonLiveEvent } from '@/hooks/useSalonLiveSync';
import { 
  Database, 
  AppointmentWithDetails, 
  Service, 
  Professional,
  AppointmentServices 
} from '@/lib/database.types';
import { format, addMinutes, startOfDay, addDays, isSameDay, subDays } from 'date-fns';
import { CreateAppointmentDialog } from '@/components/dialogs/appointments/CreateAppointmentDialog';
import type FullCalendar from '@fullcalendar/react';
import dynamic from 'next/dynamic';

const CalendarWrapper = dynamic(
  () => import('@/components/appointments/CalendarWrapper'),
  { ssr: false, loading: () => <div className="h-[600px] flex items-center justify-center bg-[var(--admin-canvas)] rounded-xl border border-[var(--admin-border)]"><Loader2 className="h-8 w-8 animate-spin text-[var(--admin-blue)]" /></div> }
);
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
  expandPaymentLookupIds,
  getPaymentAmountBadges,
  paymentBadgesNeedStack,
} from '@/lib/revenue-metrics';
import { PaymentAmountBadges } from '@/components/payments/PaymentAmountBadges';
import {
  PaymentStatusCell,
  canMarkCashPaymentPaid,
} from '@/components/appointments/PaymentColumnBadges';
import {
  buildRescheduleLinkMaps,
  groupReschedulePairs,
  getReschedulePairRole,
  getRescheduleRelationIds,
  getPackageRescheduleRelationIds,
  getAppointmentDisplayId,
} from '@/lib/reschedule-link';
import {
  RescheduleConnector,
  AppointmentIdWithRescheduleLink,
  RescheduleRelationLabel,
} from '@/components/appointments/RescheduleRowLink';
import {
  MultiDayServiceBadge,
  PackageBadge,
  PackageConnector,
  ServiceTypeBadge,
  getOfferPackageAdjacentRole,
} from '@/components/appointments/PackageRowLink';
import {
  BookingSourceBadge,
  normalizeBookingSource,
} from '@/components/appointments/BookingSourceBadge';
import { ListSearchInput } from '@/components/ui/ListSearchInput';
import {
  AppointmentServicesCell,
  DealPackageAmountCell,
  OfferAwareAppointmentAmountCell,
  buildAppointmentSerialById,
  getAppointmentServiceDisplayName,
  getDealDateRangeLabel,
  getUnifiedPackageStatus,
  isPackageStatusFinal,
  packageHasRescheduleSource,
  packageHasRescheduleTarget,
  DealVisitStatusSummary,
  pickSingChainStatusAppointment,
  sortSingExpandVisitsNewestFirst,
} from '@/components/appointments/DealParentBlock';
import {
  APPOINTMENT_CHILD_ROW_CLASS,
  APPOINTMENT_PARENT_EXPANDED_CLASS,
  AppointmentChildIdStack,
  AppointmentChildTreeIndex,
  AppointmentChildTreeRail,
  AppointmentChildSpacerRow,
  appointmentChildCellClass,
  appointmentChildMobileCardClass,
  getAppointmentChildNestPosition,
} from '@/components/appointments/AppointmentChildHierarchy';
import {
  getMainBookingLabel,
  getMainOrAppointmentDisplayId,
  getMainReferenceId,
  isMainMultiVisit,
  isMainPackage,
  isMainSingle,
} from '@/lib/main-booking-display';
import { appointmentNeedsStatusChange } from '@/lib/appointment-status-needs';
import {
  fetchDealContextBundle,
  hydratePackageVisitAppointments,
  buildDealDisplayRows,
  expandMultiDayDealsForAppointmentsList,
  countAppointmentsTableRows,
  paginateDealDisplayRows,
  sortDealDisplayRows,
  getDealDisplayRowAppointment,
  compareSortableValues,
  getAppointmentVisitAmountUSD,
  resolvePackageManageMode,
  isOfferPackageManageAll,
  isPerDayGroupBooking,
  getDealVisitInfo,
  getGroupVisitDayNumber,
  getActivePackageSiblings,
  getSameGenerationPackageSiblings,
  isDealSiblingRescheduleSource,
  type DealContext,
  type DealDisplayRow,
} from '@/lib/offer-display';
import { formatServiceStaffLabel } from '@/lib/appointment-staff';
import {
  getAppointmentDisplayRange,
  getServiceTimeWindows,
  normalizeTimeString,
} from '@/lib/appointment-segments-time';

type Appointment = Database['public']['Tables']['appointments']['Row'];

function getServicesArray(services: any): any[] {
  if (Array.isArray(services)) return services;
  if (services && typeof services === 'object' && Array.isArray(services.items)) {
    return services.items;
  }
  return [];
}

function getProfessionalName(appointment: AppointmentWithDetails): string {
  // Try to get professional name from various sources
  const apptAny = appointment as any;
  
  // First, try the direct field (if it exists)
  if (apptAny.professional_name) {
    return apptAny.professional_name;
  }
  
  // Then, try to extract from professional_data JSONB
  if (apptAny.professional_data) {
    const proData = typeof apptAny.professional_data === 'string' 
      ? JSON.parse(apptAny.professional_data) 
      : apptAny.professional_data;
    
    if (proData.primary?.name) return proData.primary.name;
    if (proData.original?.name) return proData.original.name;
  }
  
  // Finally, try to get from services array
  const services = getServicesArray(apptAny.services);
  if (services.length > 0) {
    const firstService = services[0];
    if (firstService?.professional_name) return firstService.professional_name;
    if (firstService?.selectedProfessional?.name) return firstService.selectedProfessional.name;
    if (firstService?.finalizedProfessional?.name) return firstService.finalizedProfessional.name;
  }
  
  return 'Unassigned';
}

function getPerServiceLabel(
  appt: AppointmentWithDetails,
  service: any,
  serviceIndex?: number,
  professionals?: Array<{ id: string; name?: string | null }>
): string {
  return formatServiceStaffLabel(service, appt, { serviceIndex, professionals });
}

// This function is kept for backward compatibility but will be replaced with currency-aware formatting
function getTotalAmountPKR(appt: AppointmentWithDetails): string {
  return `PKR ${Number((appt as any).total_amount || 0).toFixed(2)}`;
}

function getTimeRange(appt: AppointmentWithDetails): {
  start: string;
  end: string;
  label: string;
  hasMultipleTimes: boolean;
} {
  const range = getAppointmentDisplayRange(appt);
  return {
    start: range.start,
    end: range.end,
    label: range.label,
    hasMultipleTimes: range.hasMultipleTimes,
  };
}

// getCustomerName will be defined inside the component to access authNamesMap

function getPaymentInfo(appointment: AppointmentWithDetails): { method: string; status: string } {
  const method = (appointment as any).payment_method || 'N/A';
  const status = (appointment as any).payment_status || 'N/A';
  return { method, status };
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

// Removed: formatPaymentLabel - replaced with getPaymentStatusLabel from payment-status.ts

function getAppointmentListTab(appointmentDate: string): 'today' | 'upcoming' | 'all' {
  const date = new Date(appointmentDate);
  if (Number.isNaN(date.getTime())) return 'all';
  if (isSameDay(date, new Date())) return 'today';
  if (date > new Date()) return 'upcoming';
  return 'all';
}

type AppointmentStartLike = {
  appointment_date?: string | null;
  appointment_time?: string | null;
  start_time?: string | null;
};

function getAppointmentStartDateTime(appt: AppointmentStartLike): Date | null {
  const date = String(appt.appointment_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const rawTime = String(appt.start_time || appt.appointment_time || '00:00');
  const match = rawTime.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  const hh = match ? match[1].padStart(2, '0') : '00';
  const mm = match ? match[2] : '00';
  const ss = match?.[3] ?? '00';
  const start = new Date(`${date}T${hh}:${mm}:${ss}`);
  return Number.isNaN(start.getTime()) ? null : start;
}

/**
 * Completed / Missed stay disabled until the appointment start time has been reached
 * (covers Upcoming days and Today slots that have not started yet).
 */
function isAppointmentBeforeStart(appt: AppointmentStartLike): boolean {
  const start = getAppointmentStartDateTime(appt);
  if (!start) {
    const date = String(appt.appointment_date || '').slice(0, 10);
    return Boolean(date && date > format(new Date(), 'yyyy-MM-dd'));
  }
  return Date.now() < start.getTime();
}

function isPackageBeforeStart(visits: AppointmentStartLike[]): boolean {
  return visits.length > 0 && visits.some((v) => isAppointmentBeforeStart(v));
}

const BEFORE_START_STATUS_MESSAGE =
  'Completed and Missed are available only after the appointment start time.';

export default function AppointmentsPage() {
  const searchParams = useSearchParams();
  const { salonId, salonReady, viewingAll, selectedSalon, salons } = useSalon();
  const { requireBranch } = useRequireBranchAction();
  const scopedSalonId = useScopedSalonId();
  // Versioned key so old 24-month snapshots cannot paint after the window change
  const snapshotKey = pageSnapshotKey('appointments-v3', scopedSalonId);
  const initialSnap = getPageSnapshot<{
    appointments: AppointmentWithDetails[];
    services: Service[];
    serviceCategories: any[];
    professionals: Professional[];
    professionalSpecializations: any[];
    authNamesMap: AuthNamesMap;
    rescheduleFeeMap: Record<string, number>;
    paymentTransactionsMap: Record<string, any[]>;
    dealContext: DealContext;
  }>(snapshotKey);

  const [appointments, setAppointments] = useState<AppointmentWithDetails[]>(
    () => initialSnap?.appointments || []
  );
  const [services, setServices] = useState<Service[]>(() => initialSnap?.services || []);
  const [serviceCategories, setServiceCategories] = useState<any[]>(
    () => initialSnap?.serviceCategories || []
  );
  const [professionals, setProfessionals] = useState<Professional[]>(
    () => initialSnap?.professionals || []
  );
  const [professionalSpecializations, setProfessionalSpecializations] = useState<any[]>(
    () => initialSnap?.professionalSpecializations || []
  );
  const [loading, setLoading] = useState(() => !(initialSnap?.appointments?.length));
  useSignalPageReady(salonReady && !loading);
  const [loadingMore, setLoadingMore] = useState(false);
  const [historyMonths, setHistoryMonths] = useState<HistoryRangeMonths>(DEFAULT_HISTORY_MONTHS);
  const [serverSummary, setServerSummary] = useState<{
    total: number;
    todayCount: number;
    upcomingCount: number;
    pastCount: number;
    needsStatusCount: number;
    confirmed: number;
    completed: number;
    pendingPayment: number;
    cancelledOrVoided: number;
  } | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogPreFilledData, setDialogPreFilledData] = useState<{ appointment_date?: string; appointment_time?: string } | undefined>(undefined);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [activeTab, setActiveTab] = useState('all');
  const [focusAppointmentId, setFocusAppointmentId] = useState<string | null>(null);
  const [focusSearch, setFocusSearch] = useState<string | null>(null);
  const deepLinkOpenedRef = useRef<string | null>(null);
  const deepLinkInflightRef = useRef<string | null>(null);
  const deepLinkDateRef = useRef<string | null>(null);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [calendarView, setCalendarView] = useState('dayGridMonth');
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const [selectedAppointmentDetail, setSelectedAppointmentDetail] = useState<AppointmentWithDetails | null>(null);
  const [packageSheetAppointments, setPackageSheetAppointments] = useState<AppointmentWithDetails[] | null>(null);
  const [startOnPackageOverview, setStartOnPackageOverview] = useState(false);
  const [refundDialogOpen, setRefundDialogOpen] = useState(false);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [pendingCancellation, setPendingCancellation] = useState<{
    id: string;
    status: string;
    appointment: AppointmentWithDetails;
    refundContext: RefundPaymentContext;
    resolvedOriginalAmount: number;
    packageVisitIds?: string[];
    /** Customer-visible cancel reason collected before refund dialog */
    reason?: string;
    /** cash | card — cash uses same policy, fee becomes outstanding dues */
    paymentMethod?: string;
  } | null>(null);
  const [authNamesMap, setAuthNamesMap] = useState<AuthNamesMap>(() => initialSnap?.authNamesMap || {});
  const authNamesMapRef = useRef<AuthNamesMap>({});
  const fetchGenRef = useRef(0);
  const [ledgerReload, setLedgerReload] = useState(0);
  const appointmentsRef = useRef<AppointmentWithDetails[]>([]);
  appointmentsRef.current = appointments;
  // Map of appointment_id → reschedule fee amount (USD) for target rescheduled appointments
  const [rescheduleFeeMap, setRescheduleFeeMap] = useState<Record<string, number>>(
    () => initialSnap?.rescheduleFeeMap || {}
  );
  // Map of appointment_id → all payment transactions (for Fee/Refund badges in Amount column)
  const [paymentTransactionsMap, setPaymentTransactionsMap] = useState<Record<string, any[]>>(
    () => initialSnap?.paymentTransactionsMap || {}
  );
  const [dealContext, setDealContext] = useState<DealContext>(
    () => initialSnap?.dealContext || { offersById: {}, siblingsByGroupId: {} }
  );
  const calendarRef = useRef<FullCalendar>(null);
  const { toast } = useToast();
  const { convertFromUSD, formatCurrency } = useCurrency();

  const refundPaymentCache = useMemo(
    () => ({
      appointmentsById: Object.fromEntries(appointments.map((a) => [a.id, a as any])),
      paymentTransactionsMap,
    }),
    [appointments, paymentTransactionsMap]
  );

  // Helper function to format currency amounts
  function formatAmount(amountUSD: number) {
    return formatCurrency(convertFromUSD(amountUSD));
  }

  // Keep ref in sync with state
  useEffect(() => {
    authNamesMapRef.current = authNamesMap;
  }, [authNamesMap]);

  function getCustomerName(appointment: AppointmentWithDetails): string {
    return getCustomerDisplayName(appointment, authNamesMap);
  }

  useEffect(() => {
    setHistoryMonths(readStoredHistoryMonths());
  }, []);

  useEffect(() => {
    if (!salonReady) return;
    const snap = getPageSnapshot<{
      appointments: AppointmentWithDetails[];
      services: Service[];
      serviceCategories: any[];
      professionals: Professional[];
      professionalSpecializations: any[];
      authNamesMap: AuthNamesMap;
      rescheduleFeeMap: Record<string, number>;
      paymentTransactionsMap: Record<string, any[]>;
      dealContext: DealContext;
    }>(snapshotKey);
    if (snap?.appointments?.length) {
      setAppointments(snap.appointments);
      setServices(snap.services || []);
      setServiceCategories(snap.serviceCategories || []);
      setProfessionals(snap.professionals || []);
      setProfessionalSpecializations(snap.professionalSpecializations || []);
      setAuthNamesMap(snap.authNamesMap || {});
      setRescheduleFeeMap(snap.rescheduleFeeMap || {});
      setPaymentTransactionsMap(snap.paymentTransactionsMap || {});
      setDealContext(snap.dealContext || { offersById: {}, siblingsByGroupId: {} });
      setLoading(false);
    }
    void fetchData({ silent: Boolean(snap?.appointments?.length) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on salon scope / history window changes
  }, [salonReady, salonId, viewingAll, historyMonths]);

  // Tab query only. The appointment itself is opened by id after the branch is ready.
  useEffect(() => {
    const tab = searchParams?.get('tab');
    if (tab && ['today', 'upcoming', 'all', 'past', 'needs_status', 'calendar'].includes(tab)) {
      setActiveTab(tab);
    }
  }, [searchParams]);

  useEffect(() => {
    const date = deepLinkDateRef.current;
    if (!date) return;
    setHistoryMonths((current) => historyMonthsCoveringDate(date, current));
  }, [historyMonths]);

  // Update current time every minute
  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);

    return () => clearInterval(interval);
  }, []);

  // Update calendar when time changes
  useEffect(() => {
    if (calendarRef.current) {
      const calendarApi = calendarRef.current.getApi();
      calendarApi.updateSize();
    }
  }, [currentTime]);

  useEffect(() => {
    if (!detailSheetOpen || !selectedAppointmentDetail) return;
    const updated = appointments.find((appt) => appt.id === selectedAppointmentDetail.id);
    if (updated && updated !== selectedAppointmentDetail) {
      setSelectedAppointmentDetail(updated);
    }
  }, [appointments, detailSheetOpen, selectedAppointmentDetail]);


  const fetchData = useCallback(async (opts?: { silent?: boolean }) => {
    const gen = ++fetchGenRef.current;
    const silent = Boolean(opts?.silent);
    try {
      if (!silent && appointmentsRef.current.length === 0) {
        setLoading(true);
        setLoadingMore(false);
      } else {
        setLoadingMore(true);
      }

      const todayStr = format(startOfDay(new Date()), 'yyyy-MM-dd');
      // Selected rolling history window (default 1 month) — keeps lists consistent with Payments / Dashboard
      const historyStart = historyStartDate(historyMonths);
      const pageSize = 100;

      // Instant tab/KPI counts from SQL aggregates (do not wait on ledger download)
      try {
        const summary = (await api.appointmentsSummary(
          { from: historyStart, today: todayStr },
          scopedSalonId
        )) as any;
        if (gen === fetchGenRef.current && summary && typeof summary === 'object') {
          setServerSummary({
            total: Number(summary.total) || 0,
            todayCount: Number(summary.todayCount) || 0,
            upcomingCount: Number(summary.upcomingCount) || 0,
            pastCount: Number(summary.pastCount) || 0,
            needsStatusCount: Number(summary.needsStatusCount) || 0,
            confirmed: Number(summary.confirmed) || 0,
            completed: Number(summary.completed) || 0,
            pendingPayment: Number(summary.pendingPayment) || 0,
            cancelledOrVoided: Number(summary.cancelledOrVoided) || 0,
          });
        }
      } catch {
        /* fall back to client-derived counts while rows load */
      }

      const ingestChunkSideData = async (rows: AppointmentWithDetails[]) => {
        if (rows.length === 0) return;

        const seedMaps = buildRescheduleMaps(rows as any[]);
        let paymentLookupIds = expandPaymentLookupIds(
          rows.map((a) => a.id),
          seedMaps
        );
        const knownIds = new Set(rows.map((a) => a.id));
        const missingAncestorIds = paymentLookupIds.filter((id) => !knownIds.has(id)).slice(0, 20);
        if (missingAncestorIds.length > 0) {
          const fetchedAncestors = (
            await Promise.all(
              missingAncestorIds.map((id) => api.appointment(id).catch(() => null))
            )
          ).filter(Boolean) as any[];
          if (fetchedAncestors.length > 0) {
            paymentLookupIds = expandPaymentLookupIds(
              rows.map((a) => a.id),
              buildRescheduleMaps([...rows, ...fetchedAncestors] as any[])
            );
          }
        }

        const targetAppointments = rows.filter((a) =>
          isRescheduleTargetAppointment((a as any).notes, getRescheduleHints(a as any))
        );

        const [allPaymentTxns, authNames] = await Promise.all([
          fetchPaymentsForAppointmentIds(paymentLookupIds, scopedSalonId),
          fetchAuthNamesMap(collectUserIdsNeedingAuthDisplay(rows)),
        ]);

        if (gen !== fetchGenRef.current) return;

        if (Object.keys(authNames).length > 0) {
          setAuthNamesMap((prev) => {
            const next = { ...prev, ...authNames };
            authNamesMapRef.current = next;
            return next;
          });
        }

        if (allPaymentTxns.length > 0 || paymentLookupIds.length > 0) {
          setPaymentTransactionsMap((prev) => {
            const next = { ...prev };
            const byAppt: Record<string, any[]> = {};
            allPaymentTxns.forEach((pt: any) => {
              if (!byAppt[pt.appointment_id]) byAppt[pt.appointment_id] = [];
              byAppt[pt.appointment_id].push(pt);
            });
            for (const id of paymentLookupIds) {
              next[id] = byAppt[id] || next[id] || [];
            }
            return next;
          });
        }

        if (targetAppointments.length > 0) {
          const sourceFeeMap: Record<string, number> = {};
          allPaymentTxns.forEach((row: any) => {
            if (row.payment_type === 'reschedule_fee' && row.direction === 'charge') {
              sourceFeeMap[row.appointment_id] = Number(row.amount_usd);
            }
          });
          setRescheduleFeeMap((prev) => {
            const next = { ...prev };
            targetAppointments.forEach((a: any) => {
              const srcId = getRescheduledFromId((a as any).notes, getRescheduleHints(a));
              // Fee may be ledgered on the source (typical) or on the new appointment.
              if (srcId && sourceFeeMap[srcId] !== undefined) {
                next[a.id] = sourceFeeMap[srcId];
              } else if (sourceFeeMap[a.id] !== undefined) {
                next[a.id] = sourceFeeMap[a.id];
              }
            });
            return next;
          });
        }
      };

      // Catalog data in parallel with phase 1 — don't wait for full history
      const metaPromise = Promise.all([
        api.services(scopedSalonId, true),
        api.professionals(scopedSalonId, true),
        api.categories(scopedSalonId),
        Promise.resolve([]),
      ]);

      // Calendar only needs the visible month. Tables load one server page each.
      const monthStart = format(startOfDay(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), 'yyyy-MM-dd');
      const monthEndDate = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0);
      const monthEnd = format(monthEndDate, 'yyyy-MM-dd');
      const calendarRows = (await fetchAllPages<AppointmentWithDetails>(
        (page, pageSize) => api.appointments({ page, pageSize, from: monthStart, to: monthEnd }, scopedSalonId),
        200,
        15,
      )) as AppointmentWithDetails[];

      if (gen !== fetchGenRef.current) return;

      setAppointments(calendarRows);
      if (!silent) setLoading(false);
      setLoadingMore(false);
      await ingestChunkSideData(calendarRows);

      const [servicesRes, professionalsRes, categoriesRes] = await metaPromise;
      if (gen !== fetchGenRef.current) return;

      const professionals = asList<any>(professionalsRes);
      setServices(asList(servicesRes));
      setProfessionals(professionals);
      setServiceCategories(asList(categoriesRes));
      setProfessionalSpecializations(
        professionals.flatMap((pro: any) =>
          (pro.specializations || []).map((spec: any) => ({
            professional_id: pro.id,
            category_id: spec.category_id,
          }))
        )
      );

      const dealFinal = await fetchDealContextBundle(calendarRows).catch(() => ({
        context: { offersById: {}, siblingsByGroupId: {} } as DealContext,
        siblingAppointments: [] as AppointmentWithDetails[],
      }));
      if (gen !== fetchGenRef.current) return;
      setDealContext(dealFinal.context);
      const catalogWithSiblings = mergeById(
        calendarRows,
        (dealFinal.siblingAppointments || []) as AppointmentWithDetails[]
      );
      setAppointments(catalogWithSiblings);
      setLedgerReload((value) => value + 1);

      setPageSnapshot(snapshotKey, {
        appointments: catalogWithSiblings,
        services: asList(servicesRes),
        serviceCategories: asList(categoriesRes),
        professionals,
        professionalSpecializations: professionals.flatMap((pro: any) =>
          (pro.specializations || []).map((spec: any) => ({
            professional_id: pro.id,
            category_id: spec.category_id,
          }))
        ),
        authNamesMap: authNamesMapRef.current,
        rescheduleFeeMap: {},
        paymentTransactionsMap: {},
        dealContext: dealFinal.context,
      });
    } catch (error: any) {
      if (gen !== fetchGenRef.current) return;
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      if (gen === fetchGenRef.current) {
        if (!silent) setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [toast, scopedSalonId, snapshotKey, historyMonths]);

  const upsertLiveAppointment = useCallback(
    async (appointmentId: string) => {
      // Match the same history window used by fetchData
      const historyFloor = historyStartDate(historyMonths);

      const data = (await api.appointment(appointmentId)) as any;
      if (!data) return false;
      if (!viewingAll && salonId && data.salon_id && data.salon_id !== salonId) {
        return true;
      }

      if (String(data.appointment_date || '').slice(0, 10) < historyFloor) {
        setAppointments((prev) => prev.filter((row) => row.id !== appointmentId));
        setPaymentTransactionsMap((prev) => {
          if (!(appointmentId in prev)) return prev;
          const next = { ...prev };
          delete next[appointmentId];
          return next;
        });
        return true;
      }

      const paymentRows = ((data.payments as any[]) || []).length
        ? data.payments
        : await fetchPaymentsForAppointmentIds([appointmentId], scopedSalonId);

      setAppointments((prev) => {
        const index = prev.findIndex((row) => row.id === appointmentId);
        if (index >= 0) {
          const next = [...prev];
          next[index] = {
            ...next[index],
            ...data,
            appointment_segments: data.appointment_segments || [],
          };
          return next;
        }
        return [...prev, data as AppointmentWithDetails].sort((a, b) =>
          String(a.appointment_date || '').localeCompare(String(b.appointment_date || ''))
        );
      });

      setPaymentTransactionsMap((prev) => ({
        ...prev,
        [appointmentId]: paymentRows || [],
      }));

      if (isRescheduleTargetAppointment((data as any).notes, getRescheduleHints(data as any))) {
        const sourceId = getRescheduledFromId((data as any).notes, getRescheduleHints(data as any));
        if (sourceId) {
          const source = (await api.appointment(sourceId)) as { payments?: any[] };
          const feeRows = (source.payments || []).filter(
            (row: any) => row.payment_type === 'reschedule_fee' && row.direction === 'charge'
          );
          const fee = Number(feeRows?.[0]?.amount_usd);
          if (!Number.isNaN(fee)) {
            setRescheduleFeeMap((prev) => ({ ...prev, [appointmentId]: fee }));
          }
        }
      }

      return true;
    },
    [salonId, viewingAll, historyMonths, scopedSalonId]
  );

  const handleLiveEvents = useCallback(
    async (events: SalonLiveEvent[]) => {
      const deleted = new Set<string>();
      const upsertIds = new Set<string>();

      for (const event of events) {
        if (!event.appointmentId) {
          await fetchData({ silent: true });
          return;
        }
        if (event.table === 'appointments' && event.eventType === 'DELETE') {
          deleted.add(event.appointmentId);
          continue;
        }
        upsertIds.add(event.appointmentId);
      }

      if (deleted.size > 0) {
        setAppointments((prev) => prev.filter((row) => !deleted.has(row.id)));
        setPaymentTransactionsMap((prev) => {
          const next = { ...prev };
          deleted.forEach((id) => {
            delete next[id];
          });
          return next;
        });
      }

      const ids = Array.from(upsertIds).filter((id) => !deleted.has(id));
      if (ids.length === 0) return;

      // Burst of many rows → one silent list refresh is cheaper than N round-trips
      if (ids.length > 4) {
        await fetchData({ silent: true });
        return;
      }

      const results = await Promise.all(ids.map((id) => upsertLiveAppointment(id)));
      if (results.some((ok) => !ok)) {
        await fetchData({ silent: true });
      }
    },
    [fetchData, upsertLiveAppointment]
  );

  useSalonLiveSync({
    enabled: salonReady,
    onEvents: (events) => {
      void handleLiveEvents(events);
    },
  });

  async function updateAppointmentStatus(id: string, status: string, reason?: string) {
    if (!requireBranch('update this appointment')) return;
    const validStatuses = ['pending', 'confirmed', 'completed', 'cancelled', 'no_show'];
    if (!validStatuses.includes(status)) {
      toast({
        title: 'Error',
        description: `Invalid status: ${status}. Must be one of: ${validStatuses.join(', ')}`,
        variant: 'destructive',
      });
      return;
    }

    const currentAppointment = appointments.find((apt) => apt.id === id);
    if (!currentAppointment) {
      toast({
        title: 'Error',
        description: 'Appointment not found',
        variant: 'destructive',
      });
      return;
    }

    const existingPaymentMethod = (currentAppointment as any).payment_method;
    const existingPaymentStatus = (currentAppointment as any).payment_status;
    const previousStatus = (currentAppointment as any).status;
    const currentNotes = (currentAppointment as any).notes as string | null;
    const isCashPayment = existingPaymentMethod?.toLowerCase() === 'cash';
    const isCardPayment = existingPaymentMethod?.toLowerCase() === 'card';
    const isPaid = existingPaymentStatus?.toLowerCase() === 'paid';

    const lockedStatuses = ['completed', 'cancelled', 'no_show'];
    if (lockedStatuses.includes(previousStatus) && status !== previousStatus) {
      toast({
        title: 'Status Locked',
        description: 'This appointment has already been finalized and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    const rescheduleHints = getRescheduleHints(currentAppointment as any);
    const isRescheduleSource = isRescheduleSourceAppointment(
      currentNotes,
      currentAppointment.status,
      rescheduleHints
    );
    const isRescheduleTarget = isRescheduleTargetAppointment(currentNotes, rescheduleHints);

    if (isRescheduleSource) {
      toast({
        title: 'Status Locked',
        description: 'This appointment was rescheduled from and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    if (isRescheduleTarget) {
      const blockedStatuses = ['pending', 'confirmed'];
      if (blockedStatuses.includes(status)) {
        toast({
          title: 'Status Not Allowed',
          description: 'Rescheduled appointments can only be marked as Completed, Cancelled, or Missed.',
          variant: 'destructive',
        });
        return;
      }
    }

    if (
      isAppointmentBeforeStart(currentAppointment as AppointmentStartLike) &&
      (status === 'completed' || status === 'no_show')
    ) {
      toast({
        title: 'Status Not Allowed',
        description: BEFORE_START_STATUS_MESSAGE,
        variant: 'destructive',
      });
      return;
    }

    if (currentAppointment.professional_id && status !== 'cancelled' && status !== 'no_show') {
      const professional = professionals.find((p) => p.id === currentAppointment.professional_id);

      if (professional && !professional.is_active) {
        const isActivatingAppointment = status === 'confirmed' || status === 'pending';
        if (isActivatingAppointment) {
          toast({
            title: 'Cannot Confirm Appointment',
            description: `Professional "${professional.name}" is currently inactive and unavailable for appointments. Please reassign to an active professional first.`,
            variant: 'destructive',
          });
          return;
        }

        if (status === 'completed') {
          const appointmentDate = new Date(currentAppointment.appointment_date);
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          appointmentDate.setHours(0, 0, 0, 0);

          if (appointmentDate > today) {
            toast({
              title: 'Cannot Mark as Completed',
              description: `This appointment is scheduled for a future date. Professional "${professional.name}" is currently inactive.`,
              variant: 'destructive',
            });
            return;
          }

          if (previousStatus === 'cancelled') {
            toast({
              title: 'Cannot Mark as Completed',
              description: `Cannot mark a cancelled appointment as completed when the professional "${professional.name}" is inactive. Please enable the professional or reassign the appointment first.`,
              variant: 'destructive',
            });
            return;
          }
        }
      }
    }

    const isCancelling = status === 'cancelled';
    const isMissed = status === 'no_show';
    // Policy dialog for card (paid) refunds AND cash outstanding fees. Missed = status only.
    const needsPolicyDialog =
      isCancelling && ((isCardPayment && isPaid) || isCashPayment);
    const trimmedReason = String(reason || '').trim();

    if (isCancelling && !trimmedReason) {
      toast({
        title: 'Reason required',
        description: 'Please provide a reason for cancellation.',
        variant: 'destructive',
      });
      return;
    }

    setStatusUpdatingId(id);

    if (needsPolicyDialog) {
      try {
        let refundContext: RefundPaymentContext;
        if (isCashPayment) {
          refundContext = {
            paymentIntentId: null,
            originalAmountUsd: Number((currentAppointment as any).total_amount || 0),
            sourceAppointmentId: null,
            skipStripeRefund: true,
            resolvedFrom: 'appointment',
          };
        } else {
          refundContext = resolveRefundPaymentContextFromCache(
            currentAppointment as any,
            refundPaymentCache
          );
          if (needsAsyncRefundResolve(refundContext)) {
            refundContext = await resolveRefundPaymentContext(
              currentAppointment as any,
              refundPaymentCache
            );
          }
          if (!refundContext.paymentIntentId && !refundContext.skipStripeRefund) {
            toast({
              title: 'Error',
              description:
                'Cannot process refund: payment intent not found for this appointment. ' +
                'If it was rescheduled, the original booking payment could not be located.',
              variant: 'destructive',
            });
            return;
          }
        }
        setPendingCancellation({
          id,
          status,
          appointment: currentAppointment,
          refundContext,
          resolvedOriginalAmount: refundContext.originalAmountUsd,
          reason: trimmedReason,
          paymentMethod: isCashPayment ? 'cash' : 'card',
        });
        setRefundDialogOpen(true);
      } catch (resolveError: any) {
        console.error('Failed to resolve refund payment context:', resolveError);
        toast({
          title: 'Error',
          description: resolveError.message || 'Failed to prepare cancellation. Please try again.',
          variant: 'destructive',
        });
      } finally {
        setStatusUpdatingId(null);
      }
      return;
    }

    try {
      await performStatusUpdate(
        id,
        status,
        currentAppointment,
        previousStatus,
        isCashPayment,
        existingPaymentStatus,
        trimmedReason || (isMissed ? 'Marked as missed' : undefined)
      );
    } finally {
      setStatusUpdatingId(null);
    }
  }

  async function updatePackageStatus(visits: AppointmentWithDetails[], status: string, reason?: string) {
    const validStatuses = ['pending', 'confirmed', 'completed', 'cancelled', 'no_show'];
    if (!validStatuses.includes(status)) {
      toast({
        title: 'Error',
        description: `Invalid status: ${status}. Must be one of: ${validStatuses.join(', ')}`,
        variant: 'destructive',
      });
      return;
    }

    if (!visits.length) {
      toast({
        title: 'Error',
        description: 'Package visits not found',
        variant: 'destructive',
      });
      return;
    }

    const visitIds = visits.map((v) => v.id);
    const primary = visits[0];
    const charged =
      visits.find((v) => Number((v as any).total_amount || 0) > 0.009) || primary;
    // Cancel/fee dialog must target an open visit (or group preview) — not a completed Day 1.
    const openVisits = visits.filter((v) =>
      ['pending', 'confirmed'].includes(String((v as any).status || '').toLowerCase())
    );
    const cancelTarget = openVisits[0] || charged;

    if (isPackageStatusFinal(visits)) {
      toast({
        title: 'Status Locked',
        description: 'This package has already been finalized and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    if (packageHasRescheduleSource(visits)) {
      toast({
        title: 'Status Locked',
        description: 'This package was rescheduled from and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    if (packageHasRescheduleTarget(visits)) {
      const blockedStatuses = ['pending', 'confirmed'];
      if (blockedStatuses.includes(status)) {
        toast({
          title: 'Status Not Allowed',
          description: 'Rescheduled packages can only be marked as Completed, Cancelled, or Missed.',
          variant: 'destructive',
        });
        return;
      }
    }

    if (status === 'no_show') {
      toast({
        title: 'Mark a single visit',
        description:
          'Missed applies to one package day at a time. Use that visit’s status menu after its start time.',
        variant: 'destructive',
      });
      return;
    }

    if (isPackageBeforeStart(visits as AppointmentStartLike[]) && status === 'completed') {
      toast({
        title: 'Status Not Allowed',
        description: BEFORE_START_STATUS_MESSAGE,
        variant: 'destructive',
      });
      return;
    }

    const existingPaymentMethod = (charged as any).payment_method;
    const existingPaymentStatus = (charged as any).payment_status;
    const previousStatuses = Object.fromEntries(
      visits.map((v) => [v.id, (v as any).status as string])
    );
    const isCashPayment = existingPaymentMethod?.toLowerCase() === 'cash';
    const isCardPayment = existingPaymentMethod?.toLowerCase() === 'card';
    const isPaid = existingPaymentStatus?.toLowerCase() === 'paid';

    const isCancelling = status === 'cancelled';
    const isMissed = status === 'no_show';
    // Policy dialog for card (paid) refunds AND cash outstanding fees. Missed = status only.
    const needsPolicyDialog =
      isCancelling && ((isCardPayment && isPaid) || isCashPayment);
    const trimmedReason = String(reason || '').trim();

    if (isCancelling && !trimmedReason) {
      toast({
        title: 'Reason required',
        description: 'Please provide a reason for cancellation.',
        variant: 'destructive',
      });
      return;
    }

    setStatusUpdatingId(primary.id);

    if (needsPolicyDialog) {
      try {
        const openShareTotal = openVisits.reduce(
          (sum, v) => sum + getAppointmentVisitAmountUSD(v as any),
          0
        );
        let refundContext: RefundPaymentContext;
        if (isCashPayment) {
          refundContext = {
            paymentIntentId: null,
            originalAmountUsd:
              openShareTotal > 0.009
                ? openShareTotal
                : Number((cancelTarget as any).visit_share_usd || (cancelTarget as any).total_amount || 0),
            sourceAppointmentId: null,
            skipStripeRefund: true,
            resolvedFrom: 'appointment',
          };
        } else {
          refundContext = resolveRefundPaymentContextFromCache(
            cancelTarget as any,
            refundPaymentCache
          );
          if (needsAsyncRefundResolve(refundContext)) {
            refundContext = await resolveRefundPaymentContext(
              cancelTarget as any,
              refundPaymentCache
            );
          }
          if (!refundContext.paymentIntentId && !refundContext.skipStripeRefund) {
            toast({
              title: 'Error',
              description:
                'Cannot process refund: payment intent not found for this package. ' +
                'If it was rescheduled, the original booking payment could not be located.',
              variant: 'destructive',
            });
            return;
          }
          if (openShareTotal > 0.009) {
            refundContext = { ...refundContext, originalAmountUsd: openShareTotal };
          }
        }
        setPendingCancellation({
          id: cancelTarget.id,
          status,
          appointment: cancelTarget,
          refundContext,
          resolvedOriginalAmount: refundContext.originalAmountUsd,
          packageVisitIds: visitIds,
          reason: trimmedReason,
          paymentMethod: isCashPayment ? 'cash' : 'card',
        });
        setRefundDialogOpen(true);
      } catch (resolveError: any) {
        console.error('Failed to resolve refund payment context:', resolveError);
        toast({
          title: 'Error',
          description: resolveError.message || 'Failed to prepare cancellation. Please try again.',
          variant: 'destructive',
        });
      } finally {
        setStatusUpdatingId(null);
      }
      return;
    }

    try {
      await performPackageStatusUpdate(
        visitIds,
        status,
        charged,
        previousStatuses,
        isCashPayment,
        existingPaymentStatus,
        trimmedReason || (isMissed ? 'Marked as missed' : undefined)
      );
    } finally {
      setStatusUpdatingId(null);
    }
  }

  async function performPackageStatusUpdate(
    visitIds: string[],
    status: string,
    chargedAppointment: AppointmentWithDetails,
    previousStatuses: Record<string, string>,
    isCashPayment: boolean,
    existingPaymentStatus: string,
    reason?: string
  ) {
    const idSet = new Set(visitIds);
    const chargedId = chargedAppointment.id;
    // Cash completed ≠ collected — admin marks paid via Collect Cash separately.

    const applyLocal = (apt: AppointmentWithDetails) => {
      if (!idSet.has(apt.id)) return apt;
      return { ...apt, status: status as any };
    };

    setAppointments((prev) => prev.map(applyLocal));
    setPackageSheetAppointments((prev) => (prev ? prev.map(applyLocal) : prev));
    setSelectedAppointmentDetail((prev) => (prev && idSet.has(prev.id) ? applyLocal(prev) : prev));

    try {
      if (status === 'cancelled') {
        const groupId = String((chargedAppointment as any).group_booking_id || '');
        if (groupId && isOfferPackageManageAll(chargedAppointment as any)) {
          await api.cancelGroup(groupId, { reason: reason || undefined, applyPolicy: true });
        } else {
          const [firstId, ...siblingIds] = visitIds;
          if (firstId) {
            await api.cancelAppointment(firstId, {
              reason: reason || undefined,
              applyPolicy: true,
            });
          }
          if (siblingIds.length) {
            await Promise.all(
              siblingIds.map((visitId: string) =>
                api.updateAppointmentStatus(visitId, 'cancelled', {
                  reason: reason || 'Cancelled',
                  notifyCustomer: false,
                })
              )
            );
          }
        }
      } else {
        const [firstId, ...siblingIds] = visitIds;
        if (firstId) {
          await api.updateAppointmentStatus(
            firstId,
            status,
            reason ? { reason } : undefined
          );
        }
        if (siblingIds.length) {
          await Promise.all(
            siblingIds.map((visitId: string) =>
              api.updateAppointmentStatus(visitId, status, {
                ...(reason ? { reason } : {}),
                notifyCustomer: status === 'no_show' ? false : undefined,
              })
            )
          );
        }
      }

    } catch (error: any) {
      console.error('Failed to update package status:', error);
      setAppointments((prev) =>
        prev.map((apt) => {
          if (!idSet.has(apt.id)) return apt;
          const rolled: any = {
            ...apt,
            status: (previousStatuses[apt.id] || apt.status) as any,
          };
          if (apt.id === chargedId) {
            rolled.payment_status = existingPaymentStatus as any;
          }
          return rolled;
        })
      );
      setPackageSheetAppointments((prev) =>
        prev
          ? prev.map((apt) => {
              if (!idSet.has(apt.id)) return apt;
              const rolled: any = {
                ...apt,
                status: (previousStatuses[apt.id] || apt.status) as any,
              };
              if (apt.id === chargedId) {
                rolled.payment_status = existingPaymentStatus as any;
              }
              return rolled;
            })
          : prev
      );
      toast({
        title: 'Error',
        description: error.message || 'Failed to update package status. Changes have been reverted.',
        variant: 'destructive',
      });
    }
  }

  async function performStatusUpdate(
    id: string,
    status: string,
    currentAppointment: AppointmentWithDetails,
    previousStatus: string,
    _isCashPayment: boolean,
    existingPaymentStatus: string,
    reason?: string
  ) {
    // Cash completed ≠ collected — admin marks paid via Collect Cash separately.
    setAppointments((prev) =>
      prev.map((apt) => (apt.id === id ? { ...apt, status: status as any } : apt))
    );

    if (selectedAppointmentDetail?.id === id) {
      setSelectedAppointmentDetail((prev) =>
        prev && prev.id === id ? { ...prev, status: status as any } : prev
      );
    }

    try {
      // Offer packages: Cancel is whole-package only while siblings are still open.
      // Remaining-visit cancel (after Visit 1 completed) still uses cancelGroup for open days.
      if (status === 'cancelled' && isOfferPackageManageAll(currentAppointment as any)) {
        const groupId = String((currentAppointment as any).group_booking_id || '');
        if (groupId) {
          await api.cancelGroup(groupId, { reason: reason || undefined, applyPolicy: true });
        } else {
          await api.cancelAppointment(id, { reason: reason || undefined, applyPolicy: true });
        }
      } else if (status === 'cancelled') {
        await api.cancelAppointment(id, { reason: reason || undefined, applyPolicy: true });
      } else {
        await api.updateAppointmentStatus(id, status, reason ? { reason } : undefined);
      }
    } catch (error: any) {
      console.error('Failed to update appointment status:', error);
      setAppointments((prev) =>
        prev.map((apt) =>
          apt.id === id
            ? { ...apt, status: previousStatus as any, payment_status: existingPaymentStatus as any }
            : apt
        )
      );
      toast({
        title: 'Error',
        description: error.message || 'Failed to update appointment status. Changes have been reverted.',
        variant: 'destructive',
      });
    }
  }

  async function handleRefundConfirm(
    refundCalculation: RefundCalculation,
    options: { applyPolicy: boolean; adminComment: string }
  ) {
    if (!pendingCancellation) return;

    const { id, status, appointment, refundContext, packageVisitIds } = pendingCancellation;
    const previousStatus = (appointment as any).status;
    const packageIds = packageVisitIds?.length ? packageVisitIds : [id];
    const packageIdSet = new Set(packageIds);

    setStatusUpdatingId(packageIds[0] || id);

    try {
      const result = await processAppointmentRefund({
        appointmentId: id,
        status,
        appointment: appointment as any,
        refundCalculation,
        options,
        refundContext,
        notificationType: status === 'no_show' ? 'appointment_missed' : 'appointment_cancelled',
      });

      // cancelGroup already closed every open visit — do not re-update siblings.
      if (packageIds.length > 1 && !result.cancelledAsGroup) {
        const siblingIds = packageIds.filter((visitId) => visitId !== id);
        if (siblingIds.length) {
          await Promise.all(
            siblingIds.map((visitId: string) =>
              api.updateAppointmentStatus(visitId, status, {
                reason: options.adminComment || 'Package cancelled',
                // Primary cancel already notified the customer once.
                notifyCustomer: false,
              })
            )
          );
        }
      }

      const isCashCancel =
        String(pendingCancellation.paymentMethod || (appointment as any).payment_method || '')
          .toLowerCase() === 'cash';
      const feeUsd = Number(result.effectiveChargeAmountUSD || 0);
      toast({
        title: 'Success',
        description:
          status === 'no_show'
            ? `Package marked as missed${
                result.effectiveRefundAmountUSD > 0
                  ? ` and refund of ${formatAmount(result.effectiveRefundAmountUSD)} processed`
                  : ''
              }.`
            : isCashCancel
              ? packageIds.length > 1
                ? feeUsd > 0.009
                  ? `Package cancelled. Cancellation fee ${formatAmount(feeUsd)} added to outstanding dues.`
                  : 'Package cancelled successfully.'
                : feeUsd > 0.009
                  ? `Appointment cancelled. Cancellation fee ${formatAmount(feeUsd)} added to outstanding dues.`
                  : 'Appointment cancelled successfully.'
              : packageIds.length > 1
                ? `Package cancelled and refund processed successfully`
                : `Appointment cancelled and refund processed successfully`,
      });

      const applyRefunded = (apt: AppointmentWithDetails) => {
        if (packageIdSet.has(apt.id)) {
          const next: any = { ...apt, status: status as any };
          // Cash stays unpaid/paid as-is; only card refunds flip payment_status.
          if (
            !isCashCancel &&
            (apt.id === id || apt.id === refundContext.sourceAppointmentId)
          ) {
            next.payment_status = 'refunded';
          }
          return next;
        }
        if (
          !isCashCancel &&
          refundContext.sourceAppointmentId &&
          apt.id === refundContext.sourceAppointmentId
        ) {
          return { ...apt, payment_status: 'refunded' as any };
        }
        return apt;
      };

      setAppointments((prev) => prev.map(applyRefunded));
      setPackageSheetAppointments((prev) => (prev ? prev.map(applyRefunded) : prev));
      setSelectedAppointmentDetail((prev) =>
        prev && packageIdSet.has(prev.id) ? applyRefunded(prev) : prev
      );
    } catch (error: any) {
      console.error('Failed to process refund:', error);
      setAppointments((prev) =>
        prev.map((apt) =>
          apt.id === id
            ? {
                ...apt,
                status: previousStatus as any,
                payment_status: (appointment as any).payment_status,
              }
            : apt
        )
      );
      toast({
        title: 'Error',
        description: error.message || 'Failed to process refund. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setStatusUpdatingId(null);
      setPendingCancellation(null);
      setRefundDialogOpen(false);
    }
  }

  async function updatePaymentStatus(appointmentId: string, status: string, _isInternalCall: boolean = false): Promise<void> {
    // Validate status value based on appointments table schema
    const validStatuses = ['unpaid', 'paid', 'partial', 'refunded'];
    if (!validStatuses.includes(status)) {
      const error = new Error(`Invalid payment status: ${status}. Must be one of: ${validStatuses.join(', ')}`);
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive',
      });
      throw error;
    }

    // Get current appointment from local state for rollback
    const currentAppointment = appointments.find((apt) => apt.id === appointmentId);
    if (!currentAppointment) {
      const error = new Error('Appointment not found');
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive',
      });
      throw error;
    }

    const previousPaymentStatus = (currentAppointment as any).payment_status;
    const method = String((currentAppointment as any).payment_method || '').toLowerCase();

    // Cash collect is explicit — does not force appointment status to completed.
    if (status === 'paid' && method === 'cash') {
      if (isAppointmentBeforeStart(currentAppointment as AppointmentStartLike)) {
        toast({
          title: 'Not available yet',
          description: 'Payment can be marked Paid only after the appointment start time.',
          variant: 'destructive',
        });
        return;
      }
      const previous = (currentAppointment as any).payment_status;
      setAppointments((prev) =>
        prev.map((apt) =>
          apt.id === appointmentId ? { ...apt, payment_status: 'paid' as any } : apt
        )
      );
      try {
        await api.collectCash(appointmentId);
        toast({
          title: 'Cash collected',
          description: 'Payment marked as Paid / collected for this visit.',
        });
      } catch (error: any) {
        setAppointments((prev) =>
          prev.map((apt) =>
            apt.id === appointmentId ? { ...apt, payment_status: previous as any } : apt
          )
        );
        toast({
          title: 'Error',
          description: error?.message || 'Failed to collect cash payment.',
          variant: 'destructive',
        });
        throw error;
      }
      return;
    }

    toast({
      title: 'Info',
      description:
        method === 'card'
          ? 'Card payment status is managed by Stripe / refunds.'
          : 'Only unpaid cash visits can be marked collected from here.',
      variant: 'default',
    });
    void previousPaymentStatus;
  }

  function resolvePackageVisits(appointment: AppointmentWithDetails): AppointmentWithDetails[] {
    // Offer packages only — per-day groups are managed as separate appointments
    if (resolvePackageManageMode(appointment as any) !== 'all') return [];
    const groupId = (appointment as any).group_booking_id as string | null | undefined;
    const byId = new Map<string, AppointmentWithDetails>();
    for (const a of appointments) byId.set(a.id, a);
    let members: AppointmentWithDetails[] = [];
    if (groupId) {
      const siblings = dealContext?.siblingsByGroupId?.[groupId] || [];
      if (siblings.length) {
        // Include every sibling present in catalog — no status filter
        members = siblings
          .map((s) => byId.get(s.id))
          .filter(Boolean) as AppointmentWithDetails[];
      }
      if (members.length < siblings.length) {
        // Prefer catalog peers even when dealContext is ahead of local rows
        const fromCatalog = appointments.filter(
          (a) => (a as any).group_booking_id === groupId
        );
        const merged = new Map<string, AppointmentWithDetails>();
        for (const m of members) merged.set(m.id, m);
        for (const m of fromCatalog) merged.set(m.id, m);
        members = Array.from(merged.values());
      }
      if (members.length < 2) {
        members = appointments.filter((a) => (a as any).group_booking_id === groupId);
      }
    }
    if (members.length === 0) {
      members = [appointment];
    }
    return [...members].sort((a, b) => {
      const da = `${a.appointment_date || ''}T${(a as any).appointment_time || (a as any).start_time || ''}`;
      const db = `${b.appointment_date || ''}T${(b as any).appointment_time || (b as any).start_time || ''}`;
      return da.localeCompare(db);
    });
  }

  async function handleSelectAppointment(appointment: AppointmentWithDetails) {
    const localPackageVisits = resolvePackageVisits(appointment);
    const packageVisits =
      resolvePackageManageMode(appointment as any) === 'all'
        ? await hydratePackageVisitAppointments({
            appointment,
            packageVisits: localPackageVisits,
            catalog: appointments,
            dealContext,
          })
        : localPackageVisits;
    if (packageVisits.length > 1) {
      setAppointments((prev) => mergeById(prev, packageVisits));
    }
    setPackageSheetAppointments(packageVisits.length > 0 ? packageVisits : null);
    setStartOnPackageOverview(false);
    setSelectedAppointmentDetail(appointment);
    setDetailSheetOpen(true);
  }

  async function handleSelectDealPackage(
    visits: AppointmentWithDetails[],
    primary: AppointmentWithDetails
  ) {
    const hydrated = await hydratePackageVisitAppointments({
      appointment: primary,
      packageVisits: visits,
      catalog: appointments,
      dealContext,
    });
    const sorted = (hydrated.length > 1 ? hydrated : visits).sort((a, b) => {
      const da = `${a.appointment_date || ''}T${(a as any).appointment_time || (a as any).start_time || ''}`;
      const db = `${b.appointment_date || ''}T${(b as any).appointment_time || (b as any).start_time || ''}`;
      return da.localeCompare(db);
    });
    if (sorted.length > 1) {
      setAppointments((prev) => mergeById(prev, sorted));
    }
    setPackageSheetAppointments(sorted);
    setStartOnPackageOverview(true);
    setSelectedAppointmentDetail(primary);
    setDetailSheetOpen(true);
  }

  function handlePackageVisitSelect(appointment: AppointmentWithDetails) {
    setSelectedAppointmentDetail(appointment);
    setStartOnPackageOverview(false);
  }

  async function handleJumpToRelatedAppointment(appointmentId: string) {
    let related = appointments.find((appt) => appt.id === appointmentId);
    if (!related) {
      try {
        related = (await api.appointment(appointmentId)) as AppointmentWithDetails;
        setAppointments((prev) =>
          prev.some((a) => a.id === related!.id) ? prev : [...prev, related!]
        );
      } catch {
        toast({
          title: 'Not found',
          description: 'Could not open the related day for this booking.',
          variant: 'destructive',
        });
        return;
      }
    }
    setFocusAppointmentId(appointmentId);
    setActiveTab(getAppointmentListTab(related.appointment_date));
    void handleSelectAppointment(related);
    window.setTimeout(() => setFocusAppointmentId(null), 1600);
  }

  // Open the exact appointment from a notification, POS link, or shared URL.
  useEffect(() => {
    const deepLinkId = searchParams?.get('appointment_id')?.trim() || '';
    if (!deepLinkId) {
      deepLinkOpenedRef.current = null;
      deepLinkDateRef.current = null;
      return;
    }
    if (!salonReady) return;
    if (deepLinkOpenedRef.current === deepLinkId || deepLinkInflightRef.current === deepLinkId) return;

    let cancelled = false;
    deepLinkInflightRef.current = deepLinkId;

    void (async () => {
      try {
        const loaded = appointmentsRef.current.find((appt) => appt.id === deepLinkId);
        const appointment = (loaded || (await api.appointment(deepLinkId))) as AppointmentWithDetails;
        if (cancelled) return;
        if (!appointment?.id) throw new Error('Appointment not found');

        setAppointments((prev) =>
          prev.some((row) => row.id === appointment.id) ? prev : [...prev, appointment]
        );

        const date = String(appointment.appointment_date || '').slice(0, 10);
        deepLinkDateRef.current = date || null;
        if (date) setHistoryMonths((current) => historyMonthsCoveringDate(date, current));
        setActiveTab('all');
        setFocusSearch(String((appointment as { reference_id?: string | null }).reference_id || appointment.id));
        setFocusAppointmentId(appointment.id);
        await handleSelectAppointment(appointment);
        if (!cancelled) deepLinkOpenedRef.current = deepLinkId;
      } catch {
        if (!cancelled) {
          toast({
            title: 'Appointment not found',
            description: 'This notification does not point to an appointment you can open.',
            variant: 'destructive',
          });
        }
      } finally {
        if (deepLinkInflightRef.current === deepLinkId) deepLinkInflightRef.current = null;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [searchParams, salonReady, toast]);

  function handleDetailSheetOpenChange(open: boolean) {
    setDetailSheetOpen(open);
    if (!open) {
      setSelectedAppointmentDetail(null);
      setPackageSheetAppointments(null);
      setStartOnPackageOverview(false);
    }
  }

  // Handler to refresh appointment detail when status is updated
  const handleAppointmentDetailRefresh = useCallback(async () => {
    if (!selectedAppointmentDetail?.id) return;

    const appointmentId = selectedAppointmentDetail.id;
    try {
      const updatedAppointment = await api.appointment(appointmentId);
      const error = null;

      if (!error && updatedAppointment) {
        setSelectedAppointmentDetail(updatedAppointment as any);
        setAppointments((prev) =>
          prev.map((apt) =>
            apt.id === (updatedAppointment as any).id
              ? { ...apt, ...updatedAppointment, appointment_segments: (updatedAppointment as any).appointment_segments || [] }
              : apt
          )
        );
      } else {
        await fetchData();
      }
    } catch (error) {
      console.error('Failed to refresh appointment detail', error);
      await fetchData();
    }
  }, [selectedAppointmentDetail?.id, fetchData]);

function getStatusColor(
  status: string,
  notes?: string | null,
  hints?: { rescheduled_from_id?: string | null; rescheduled_to_id?: string | null; cancellation_reason?: string | null } | null
) {
  const normalized = (status || '').toString().trim().toLowerCase();

  // Active reschedule target → purple "Rescheduled".
  // Closed source uses real status color (Cancelled = rose) — linkage is via Linked UI.
  if (
    isRescheduleTargetAppointment(notes, hints) &&
    (normalized === 'confirmed' || normalized === 'pending')
  ) {
    return 'border-transparent bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200/80';
  }

  switch (normalized) {
    case 'confirmed':
      return 'border-transparent bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/80';
    case 'pending':
      return 'border-transparent bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/80';
    case 'completed':
      return 'border-transparent bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200/80';
    case 'partially_completed':
      return 'border-transparent bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200/80';
    case 'cancelled':
      return 'border-transparent bg-rose-100 text-rose-800 ring-1 ring-inset ring-rose-300/90';
    case 'no_show':
    case 'missed':
      return 'border-transparent bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200';
    default:
      return 'border-transparent bg-slate-50 text-slate-700 ring-1 ring-inset ring-slate-200/80';
  }
}

  // Removed: getPaymentStatusColor - replaced with getPaymentStatusBadgeClasses from payment-status.ts

  function getCalendarStatusColor(
    status: string,
    notes?: string | null,
    hints?: { rescheduled_from_id?: string | null; rescheduled_to_id?: string | null; cancellation_reason?: string | null } | null
  ) {
    const normalized = (status || '').toString().trim().toLowerCase();

    if (isRescheduleSourceAppointment(notes, status, hints)) {
      return '#a855f7'; // Purple for closed-for-reschedule source
    }
    if (
      isRescheduleTargetAppointment(notes, hints) &&
      (normalized === 'confirmed' || normalized === 'pending')
    ) {
      return '#a855f7'; // Purple for active reschedule target
    }

    switch (normalized) {
      case 'confirmed':
        return '#10b981';
      case 'pending':
        return '#f59e0b';
      case 'completed':
        return '#0ea5e9';
      case 'partially_completed':
        return '#6366f1';
      case 'cancelled':
        return '#ef4444';
      case 'no_show':
        return '#94a3b8';
      default:
        return '#64748b';
    }
  }

  function convertToCalendarEvents(appointments: AppointmentWithDetails[]) {
    return appointments.flatMap((appointment) => {
      const customer = getCustomerName(appointment);
      const allServices = getServiceNames(appointment.services);
      const professional = getProfessionalName(appointment);
      const color = getCalendarStatusColor(
        appointment.status,
        (appointment as any).notes,
        getRescheduleHints(appointment as any)
      );
      const date = appointment.appointment_date;
      const windows = getServiceTimeWindows(appointment);
      const range = getAppointmentDisplayRange(appointment);

      const baseProps = {
        customer,
        services: allServices,
        professional,
        status: appointment.status,
        notes: appointment.notes,
        appointmentId: appointment.id,
        hasMultipleTimes: range.hasMultipleTimes,
      };

      // By-service / gapped: one calendar block per segment so gaps stay free
      if (range.isGapped && windows.length > 1) {
        return windows.map((window, index) => {
          const startRaw = normalizeTimeString(window.startRaw);
          const endRaw = normalizeTimeString(window.endRaw);
          return {
            id: `${appointment.id}::seg::${index}`,
            title: `${customer} - ${window.serviceName}`,
            start: `${date}T${startRaw}`,
            end: `${date}T${endRaw}`,
            backgroundColor: color,
            borderColor: color,
            textColor: '#ffffff',
            extendedProps: {
              ...baseProps,
              services: window.serviceName,
              professional: window.professionalId
                ? professionals.find((p) => p.id === window.professionalId)?.name || professional
                : professional,
            },
          };
        });
      }

      // Together / continuous: single block using wall-clock earliest–latest
      // Prefer segment/end_time over start+duration_minutes (duration is service sum, not span)
      const startRaw =
        normalizeTimeString(range.startRaw) ||
        normalizeTimeString((appointment as any).start_time || appointment.appointment_time);
      const endRaw =
        normalizeTimeString(range.endRaw) ||
        (startRaw
          ? format(
              addMinutes(
                new Date(`${date}T${startRaw}`),
                appointment.duration_minutes || 0
              ),
              'HH:mm:ss'
            )
          : startRaw);

      return [
        {
          id: appointment.id,
          title: `${customer} - ${allServices}`,
          start: `${date}T${startRaw}`,
          end: `${date}T${endRaw}`,
          backgroundColor: color,
          borderColor: color,
          textColor: '#ffffff',
          extendedProps: baseProps,
        },
      ];
    });
  }

  function getServiceNames(services: any): string {
    if (Array.isArray(services)) {
      return services.map((s: any) => s.service_name || s.name).join(', ');
    }
    return 'Unknown Service';
  }

  function handleCalendarDateSelect(selectInfo: any) {
    if (!requireBranch('create an appointment')) {
      if (calendarRef.current) {
        const calendarApi = calendarRef.current.getApi();
        calendarApi.unselect();
      }
      return;
    }
    const { start, end, allDay, view } = selectInfo;
    const clickedDate = new Date(start);
    const currentView = view.type;
    
    setCalendarView(currentView);
    
    let preFilledData = {
      customer_type: 'registered' as 'registered' | 'walkin',
      user_id: '',
      walkin_first_name: '',
      walkin_last_name: '',
      walkin_email: '',
      walkin_phone: '',
      selected_service_ids: [] as string[],
      serviceProfessionalMap: {} as { [serviceId: string]: string },
      appointment_date: format(clickedDate, 'yyyy-MM-dd'),
      appointment_time: format(clickedDate, 'HH:mm'),
      notes: '',
    } as any;

    if (currentView === 'dayGridMonth') {
      preFilledData.appointment_date = format(clickedDate, 'yyyy-MM-dd');
      preFilledData.appointment_time = format(clickedDate, 'HH:mm');
    } else if (currentView === 'timeGridWeek') {
      preFilledData.appointment_date = format(clickedDate, 'yyyy-MM-dd');
      preFilledData.appointment_time = format(clickedDate, 'HH:mm');
    } else if (currentView === 'timeGridDay') {
      preFilledData.appointment_date = format(clickedDate, 'yyyy-MM-dd');
      preFilledData.appointment_time = format(clickedDate, 'HH:mm');
    }

    setDialogPreFilledData({
      appointment_date: preFilledData.appointment_date,
      appointment_time: preFilledData.appointment_time,
    });
    setDialogOpen(true);
    
    if (calendarRef.current) {
      const calendarApi = calendarRef.current.getApi();
      calendarApi.unselect();
    }
  }

  function handleCalendarViewChange(viewInfo: any) {
    setCalendarView(viewInfo.view.type);
  }

  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const todayAppointments = appointments.filter(
    (appt) =>
      appt.appointment_date === todayStr &&
      !['cancelled', 'completed', 'no_show', 'missed'].includes(String(appt.status || '').toLowerCase())
  );
  const upcomingAppointments = appointments.filter((appt) => {
    const date = String(appt.appointment_date || '');
    const status = String(appt.status || '').toLowerCase();
    if (['cancelled', 'completed', 'no_show', 'missed'].includes(status)) return false;
    return date > todayStr;
  });
  const pastAppointments = appointments.filter((appt) => {
    const date = String(appt.appointment_date || '');
    const status = String(appt.status || '').toLowerCase();
    if (['cancelled', 'completed', 'no_show', 'missed'].includes(status)) {
      return date <= todayStr;
    }
    return date < todayStr;
  });
  // Prefer selected branch TZ so Needs status matches salon-local reminder rules.
  // Viewing all locations → fall back to browser local (no single salon clock).
  const needsStatusTimezone = viewingAll
    ? null
    : selectedSalon?.timezone ||
      salons.find((s) => s.id === salonId)?.timezone ||
      null;
  const needsStatusChangeAppointments = appointments.filter((appt) =>
    appointmentNeedsStatusChange(appt as any, new Date(), needsStatusTimezone)
  );

  // Tab/KPI totals must match table pagination (multi-day packages = one row per day).
  const todayRowCount = useMemo(
    () => countAppointmentsTableRows(todayAppointments, dealContext, appointments),
    [todayAppointments, dealContext, appointments]
  );
  const upcomingRowCount = useMemo(
    () => countAppointmentsTableRows(upcomingAppointments, dealContext, appointments),
    [upcomingAppointments, dealContext, appointments]
  );
  const pastRowCount = useMemo(
    () => countAppointmentsTableRows(pastAppointments, dealContext, appointments),
    [pastAppointments, dealContext, appointments]
  );
  const needsStatusChangeRowCount = useMemo(
    () =>
      countAppointmentsTableRows(
        needsStatusChangeAppointments,
        dealContext,
        appointments
      ),
    [needsStatusChangeAppointments, dealContext, appointments]
  );
  const clientAllRowCount = useMemo(
    () => countAppointmentsTableRows(appointments, dealContext, appointments),
    [appointments, dealContext]
  );
  // Prefer server aggregates so badges stay stable while history pages load
  const todayRowCountDisplay = serverSummary?.todayCount ?? todayRowCount;
  const upcomingRowCountDisplay = serverSummary?.upcomingCount ?? upcomingRowCount;
  const pastRowCountDisplay = serverSummary?.pastCount ?? pastRowCount;
  const needsStatusChangeRowCountDisplay =
    serverSummary?.needsStatusCount ?? needsStatusChangeRowCount;
  const allRowCount = serverSummary?.total ?? clientAllRowCount;

  const appointmentStats = useMemo(() => {
    if (serverSummary) {
      return {
        total: serverSummary.total,
        confirmed: serverSummary.confirmed,
        completed: serverSummary.completed,
        pendingPayment: serverSummary.pendingPayment,
        cancelledOrVoided: serverSummary.cancelledOrVoided,
      };
    }
    // Same row unit as Total / table (multi-day package → one row per day).
    const rows = expandMultiDayDealsForAppointmentsList(
      buildDealDisplayRows(appointments, dealContext, appointments),
      appointments
    );

    let confirmed = 0;
    let completed = 0;
    let cancelledOrVoided = 0;
    let pendingPayment = 0;

    for (const row of rows) {
      const appt = getDealDisplayRowAppointment(row) as AppointmentWithDetails;
      const status = String(appt.status || '').toLowerCase();
      const hints = getRescheduleHints(appt as any);
      const isRescheduledSource = isRescheduleSourceAppointment(
        (appt as any).notes,
        appt.status,
        hints
      );
      const payInfo = getPaymentInfo(appt);
      const paymentState = derivePaymentState(
        appt.status,
        (appt as any).payment_status || null,
        payInfo.method
      );
      if (paymentState === 'NOT_COLLECTED') pendingPayment += 1;

      // Exclusive status buckets: Confirmed + Completed + Cancelled/Voided = Total.
      if (
        status === 'cancelled' ||
        status === 'no_show' ||
        status === 'missed' ||
        isRescheduledSource
      ) {
        cancelledOrVoided += 1;
      } else if (status === 'completed') {
        completed += 1;
      } else {
        // Active bookings (confirmed / pending appointment status)
        confirmed += 1;
      }
    }

    return {
      total: rows.length,
      confirmed,
      completed,
      pendingPayment,
      cancelledOrVoided,
    };
  }, [appointments, dealContext, serverSummary]);

  const calendarEvents = useMemo(() => convertToCalendarEvents(appointments), [appointments, authNamesMap, professionals]);

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
              Appointments
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Manage bookings, schedules, and appointment history (last{' '}
              {historyRangeLabel(historyMonths)})
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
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
            <Button
              variant="outline"
              size="sm"
              onClick={() => setActiveTab('calendar')}
              className="h-9 sm:h-10 rounded-lg border-[var(--admin-border)] bg-white text-slate-700 shadow-sm hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/30"
            >
              <Calendar className="h-4 w-4 mr-1.5" />
              <span className="hidden sm:inline">Calendar View</span>
              <span className="sm:hidden">Calendar</span>
            </Button>
            {/* New appointments go through POS — header create button intentionally omitted */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 sm:h-10 w-9 sm:w-10 px-0 rounded-lg border-[var(--admin-border)] bg-white text-slate-600 shadow-sm hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
                  aria-label="More actions"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  onSelect={() => {
                    void fetchData({ silent: true });
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5 mr-2" />
                  Refresh list
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setActiveTab('calendar')}>
                  <Calendar className="h-3.5 w-3.5 mr-2" />
                  Open calendar
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <AppointmentsStatsRow
          total={appointmentStats.total}
          confirmed={appointmentStats.confirmed}
          completed={appointmentStats.completed}
          pendingPayment={appointmentStats.pendingPayment}
          cancelledOrVoided={appointmentStats.cancelledOrVoided}
        />

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-4">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <TabsList className="flex-wrap h-auto rounded-xl bg-white p-1 border border-[var(--admin-border)] gap-0.5 shadow-sm">
              {[
                { value: 'all', label: `All (${allRowCount})` },
                { value: 'today', label: `Today (${todayRowCountDisplay})` },
                { value: 'upcoming', label: `Upcoming (${upcomingRowCountDisplay})` },
                { value: 'past', label: `Past (${pastRowCountDisplay})` },
                {
                  value: 'needs_status',
                  label: `Needs status (${needsStatusChangeRowCountDisplay})`,
                },
                { value: 'calendar', label: 'Calendar' },
              ].map((tab) => (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-medium text-slate-600 data-[state=active]:bg-[var(--admin-blue)] data-[state=active]:text-white data-[state=active]:shadow-sm"
                >
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {loadingMore && (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--admin-blue)]" />
                Loading more…
              </span>
            )}
          </div>

          <TabsContent value="today" className="mt-0">
            <AppointmentTable
              appointments={todayAppointments}
              allAppointments={appointments}
              onStatusChange={updateAppointmentStatus}
              onPackageStatusChange={updatePackageStatus}
              onPaymentStatusChange={updatePaymentStatus}
              onSelectAppointment={handleSelectAppointment}
              onSelectDealPackage={handleSelectDealPackage}
              onJumpToRelatedAppointment={handleJumpToRelatedAppointment}
              selectedAppointmentId={selectedAppointmentDetail?.id || null}
              focusAppointmentId={focusAppointmentId}
              getStatusColor={getStatusColor}
              getPaymentStatusColor={() => ''} // Removed: no longer needed
              loading={loading}
              authNamesMap={authNamesMap}
              rescheduleFeeMap={rescheduleFeeMap}
              paymentTransactionsMap={paymentTransactionsMap}
              statusUpdatingId={statusUpdatingId}
              dealContext={dealContext}
              professionals={professionals}
              defaultDateDirection="asc"
              ledgerView="today"
              historyStart={historyStartDate(historyMonths)}
              reloadKey={ledgerReload}
            />
          </TabsContent>

          <TabsContent value="upcoming" className="mt-0">
            <AppointmentTable
              appointments={upcomingAppointments}
              allAppointments={appointments}
              onStatusChange={updateAppointmentStatus}
              onPackageStatusChange={updatePackageStatus}
              onPaymentStatusChange={updatePaymentStatus}
              onSelectAppointment={handleSelectAppointment}
              onSelectDealPackage={handleSelectDealPackage}
              onJumpToRelatedAppointment={handleJumpToRelatedAppointment}
              selectedAppointmentId={selectedAppointmentDetail?.id || null}
              focusAppointmentId={focusAppointmentId}
              getStatusColor={getStatusColor}
              getPaymentStatusColor={() => ''} // Removed: no longer needed
              loading={loading}
              authNamesMap={authNamesMap}
              rescheduleFeeMap={rescheduleFeeMap}
              paymentTransactionsMap={paymentTransactionsMap}
              statusUpdatingId={statusUpdatingId}
              dealContext={dealContext}
              professionals={professionals}
              defaultDateDirection="asc"
              ledgerView="upcoming"
              historyStart={historyStartDate(historyMonths)}
              reloadKey={ledgerReload}
            />
          </TabsContent>

          <TabsContent value="past" className="mt-0">
            <AppointmentTable
              appointments={pastAppointments}
              allAppointments={appointments}
              onStatusChange={updateAppointmentStatus}
              onPackageStatusChange={updatePackageStatus}
              onPaymentStatusChange={updatePaymentStatus}
              onSelectAppointment={handleSelectAppointment}
              onSelectDealPackage={handleSelectDealPackage}
              onJumpToRelatedAppointment={handleJumpToRelatedAppointment}
              selectedAppointmentId={selectedAppointmentDetail?.id || null}
              focusAppointmentId={focusAppointmentId}
              getStatusColor={getStatusColor}
              getPaymentStatusColor={() => ''}
              loading={loading}
              authNamesMap={authNamesMap}
              rescheduleFeeMap={rescheduleFeeMap}
              paymentTransactionsMap={paymentTransactionsMap}
              statusUpdatingId={statusUpdatingId}
              dealContext={dealContext}
              professionals={professionals}
              defaultDateDirection="desc"
              ledgerView="past"
              historyStart={historyStartDate(historyMonths)}
              reloadKey={ledgerReload}
            />
          </TabsContent>

          <TabsContent value="needs_status" className="mt-0">
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Appointments whose end time has passed and still need{' '}
              <span className="font-semibold">Completed</span> or{' '}
              <span className="font-semibold">Missed</span>. Reminder-only — status
              is not changed automatically.
            </div>
            <AppointmentTable
              appointments={needsStatusChangeAppointments}
              allAppointments={appointments}
              onStatusChange={updateAppointmentStatus}
              onPackageStatusChange={updatePackageStatus}
              onPaymentStatusChange={updatePaymentStatus}
              onSelectAppointment={handleSelectAppointment}
              onSelectDealPackage={handleSelectDealPackage}
              onJumpToRelatedAppointment={handleJumpToRelatedAppointment}
              selectedAppointmentId={selectedAppointmentDetail?.id || null}
              focusAppointmentId={focusAppointmentId}
              getStatusColor={getStatusColor}
              getPaymentStatusColor={() => ''}
              loading={loading}
              authNamesMap={authNamesMap}
              rescheduleFeeMap={rescheduleFeeMap}
              paymentTransactionsMap={paymentTransactionsMap}
              statusUpdatingId={statusUpdatingId}
              dealContext={dealContext}
              professionals={professionals}
              defaultDateDirection="desc"
              ledgerView="needs_status"
              historyStart={historyStartDate(historyMonths)}
              reloadKey={ledgerReload}
            />
          </TabsContent>

          <TabsContent value="all" className="mt-0">
            <AppointmentTable
              appointments={appointments}
              allAppointments={appointments}
              onStatusChange={updateAppointmentStatus}
              onPackageStatusChange={updatePackageStatus}
              onPaymentStatusChange={updatePaymentStatus}
              onSelectAppointment={handleSelectAppointment}
              onSelectDealPackage={handleSelectDealPackage}
              onJumpToRelatedAppointment={handleJumpToRelatedAppointment}
              selectedAppointmentId={selectedAppointmentDetail?.id || null}
              focusAppointmentId={activeTab === 'all' ? focusAppointmentId : null}
              focusSearch={activeTab === 'all' ? focusSearch : null}
              onFocusAppointment={() => setFocusAppointmentId(null)}
              getStatusColor={getStatusColor}
              getPaymentStatusColor={() => ''} // Removed: no longer needed
              loading={loading}
              authNamesMap={authNamesMap}
              rescheduleFeeMap={rescheduleFeeMap}
              paymentTransactionsMap={paymentTransactionsMap}
              statusUpdatingId={statusUpdatingId}
              dealContext={dealContext}
              professionals={professionals}
              defaultDateDirection="asc"
              ledgerView="all"
              historyStart={historyStartDate(historyMonths)}
              reloadKey={ledgerReload}
            />
          </TabsContent>

          <TabsContent value="calendar" className="mt-0">
            <Card className="border border-[var(--admin-border)] shadow-sm overflow-hidden bg-white">
              {/* ── Calendar global styles ── */}
              <style jsx global>{`
                /* ── Base layout ── */
                .sal-calendar .fc { font-family: inherit; }
                .sal-calendar .fc-view-harness { background: #fff; }

                /* ── Header toolbar ── */
                .sal-calendar .fc-header-toolbar {
                  padding: 0.75rem 1rem 0.5rem;
                  background: linear-gradient(to right, #E7F4F2, #ffffff);
                  border-bottom: 1px solid #D5E4E1;
                  margin-bottom: 0 !important;
                  gap: 0.5rem;
                  flex-wrap: wrap;
                }
                .sal-calendar .fc-toolbar-title {
                  font-size: 1rem !important;
                  font-weight: 700 !important;
                  color: #22282E !important;
                  letter-spacing: -0.01em;
                }

                /* ── Toolbar buttons ── */
                .sal-calendar .fc-button {
                  background: #fff !important;
                  border: 1px solid #D5E4E1 !important;
                  color: #475569 !important;
                  font-size: 0.75rem !important;
                  font-weight: 500 !important;
                  padding: 0.3rem 0.65rem !important;
                  border-radius: 0.375rem !important;
                  box-shadow: 0 1px 2px rgba(0,0,0,.05) !important;
                  text-transform: capitalize !important;
                  transition: background 0.15s, color 0.15s, border-color 0.15s !important;
                }
                .sal-calendar .fc-button:hover:not(:disabled) {
                  background: #E7F4F2 !important;
                  border-color: #B7D9D3 !important;
                  color: #2F7A6E !important;
                }
                .sal-calendar .fc-button:focus { box-shadow: 0 0 0 3px rgba(62,156,140,.25) !important; outline: none !important; }
                .sal-calendar .fc-button-active,
                .sal-calendar .fc-button-primary:not(:disabled).fc-button-active {
                  background: #3E9C8C !important;
                  border-color: #3E9C8C !important;
                  color: #fff !important;
                  box-shadow: none !important;
                }
                .sal-calendar .fc-today-button {
                  background: #3E9C8C !important;
                  border-color: #3E9C8C !important;
                  color: #fff !important;
                }
                .sal-calendar .fc-today-button:hover:not(:disabled) {
                  background: #2F7A6E !important;
                  border-color: #2F7A6E !important;
                }
                .sal-calendar .fc-today-button:disabled {
                  opacity: 0.5 !important;
                }
                .sal-calendar .fc-button-group .fc-button { border-radius: 0 !important; }
                .sal-calendar .fc-button-group .fc-button:first-child { border-radius: 0.375rem 0 0 0.375rem !important; }
                .sal-calendar .fc-button-group .fc-button:last-child  { border-radius: 0 0.375rem 0.375rem 0 !important; }

                /* ── Column / day headers ── */
                .sal-calendar .fc-col-header-cell {
                  background: #F4F8F7;
                  border-color: #D5E4E1 !important;
                }
                .sal-calendar .fc-col-header-cell-cushion {
                  font-size: 0.7rem !important;
                  font-weight: 600 !important;
                  color: #64748b !important;
                  text-transform: uppercase !important;
                  letter-spacing: 0.06em !important;
                  padding: 6px 4px !important;
                  text-decoration: none !important;
                }

                /* ── Grid cells ── */
                .sal-calendar .fc-daygrid-day,
                .sal-calendar .fc-timegrid-slot {
                  border-color: #f1f5f9 !important;
                }
                .sal-calendar .fc-daygrid-day:hover { background: #f8fafc; }
                .sal-calendar .fc-daygrid-day.fc-day-today {
                  background: #E7F4F2 !important;
                }
                .sal-calendar .fc-timegrid-col.fc-day-today { background: #E7F4F2 !important; }
                .sal-calendar .fc-daygrid-day-number {
                  font-size: 0.78rem !important;
                  font-weight: 500 !important;
                  color: #475569 !important;
                  text-decoration: none !important;
                  padding: 4px 6px !important;
                }
                .sal-calendar .fc-day-today .fc-daygrid-day-number {
                  background: #3E9C8C !important;
                  color: #fff !important;
                  border-radius: 9999px !important;
                  width: 24px !important;
                  height: 24px !important;
                  display: flex !important;
                  align-items: center !important;
                  justify-content: center !important;
                  margin: 3px !important;
                  padding: 0 !important;
                  font-weight: 700 !important;
                }

                /* ── Events ── */
                .sal-calendar .fc-event {
                  border: none !important;
                  border-radius: 5px !important;
                  cursor: pointer !important;
                  box-shadow: 0 1px 3px rgba(0,0,0,.12) !important;
                  transition: opacity 0.15s, transform 0.1s !important;
                }
                .sal-calendar .fc-event:hover { opacity: 0.88 !important; transform: translateY(-1px) !important; }
                .sal-calendar .fc-event-main { padding: 2px 5px !important; }
                .sal-calendar .fc-event-title { font-size: 0.7rem !important; font-weight: 500 !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }
                .sal-calendar .fc-daygrid-event { margin: 1px 2px !important; }

                /* ── "more" link ── */
                .sal-calendar .fc-daygrid-more-link {
                  font-size: 0.68rem !important;
                  color: #3E9C8C !important;
                  font-weight: 600 !important;
                  padding: 1px 4px !important;
                  border-radius: 4px !important;
                }
                .sal-calendar .fc-daygrid-more-link:hover { background: #E7F4F2 !important; }

                /* ── Time grid slots ── */
                .sal-calendar .fc-timegrid-slot-label-cushion {
                  font-size: 0.68rem !important;
                  color: #94a3b8 !important;
                }
                .sal-calendar .fc-timegrid-slot-lane { border-color: #f1f5f9 !important; }
                .sal-calendar .fc-timegrid-slot-minor { border-color: #f8fafc !important; }

                /* ── Now indicator ── */
                .sal-calendar .fc-now-indicator { border-color: #ef4444 !important; border-width: 2px !important; z-index: 10 !important; }
                .sal-calendar .fc-now-indicator-line { border-color: #ef4444 !important; border-width: 2px !important; }
                .sal-calendar .fc-now-indicator-arrow { border-color: #ef4444 !important; }

                /* ── Scrollbar ── */
                .sal-calendar .fc-scroller::-webkit-scrollbar { width: 5px; height: 5px; }
                .sal-calendar .fc-scroller::-webkit-scrollbar-track { background: #f1f5f9; }
                .sal-calendar .fc-scroller::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 9999px; }

                /* ── Popover ── */
                .sal-calendar .fc-popover {
                  border: 1px solid #e2e8f0 !important;
                  border-radius: 0.5rem !important;
                  box-shadow: 0 4px 16px rgba(0,0,0,.12) !important;
                  max-width: 220px !important;
                  z-index: 9999 !important;
                  position: absolute !important;
                }
                .sal-calendar .fc-popover-header {
                  background: #f8fafc !important;
                  border-bottom: 1px solid #e2e8f0 !important;
                  font-size: 0.75rem !important;
                  font-weight: 600 !important;
                  color: #1e293b !important;
                  padding: 6px 10px !important;
                  border-radius: 0.5rem 0.5rem 0 0 !important;
                  position: sticky !important;
                  top: 0 !important;
                }
                .sal-calendar .fc-popover-body {
                  max-height: 220px !important;
                  overflow-y: auto !important;
                  padding: 4px 6px !important;
                  scrollbar-width: thin !important;
                  scrollbar-color: #cbd5e1 #f1f5f9 !important;
                }
                .sal-calendar .fc-popover-body::-webkit-scrollbar { width: 4px !important; }
                .sal-calendar .fc-popover-body::-webkit-scrollbar-track { background: #f1f5f9 !important; }
                .sal-calendar .fc-popover-body::-webkit-scrollbar-thumb { background: #cbd5e1 !important; border-radius: 9999px !important; }

                /* ── Mobile responsive ── */
                @media (max-width: 640px) {
                  .sal-calendar .fc-header-toolbar { flex-direction: column; align-items: stretch; gap: 0.4rem; padding: 0.6rem; }
                  .sal-calendar .fc-toolbar-chunk { display: flex; justify-content: center; }
                  .sal-calendar .fc-button { font-size: 0.7rem !important; padding: 0.25rem 0.5rem !important; }
                  .sal-calendar .fc-toolbar-title { font-size: 0.9rem !important; text-align: center; }
                  .sal-calendar .fc-daygrid-day { min-height: 56px !important; }
                }
              `}</style>

              {/* ── Status Legend + Hint bar ── */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[var(--admin-blue-soft)]/50 border-b border-[var(--admin-border)]">
                <div className="flex flex-wrap items-center gap-3">
                  {[
                    { color: '#10b981', label: 'Confirmed' },
                    { color: '#0ea5e9', label: 'Completed' },
                    { color: '#ef4444', label: 'Cancelled' },
                    { color: '#94a3b8', label: 'Missed' },
                    { color: '#8b5cf6', label: 'Rescheduled' },
                  ].map(({ color, label }) => (
                    <span key={label} className="flex items-center gap-1.5 text-xs text-slate-600">
                      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
                      {label}
                    </span>
                  ))}
                </div>
                <span className="text-xs text-slate-400 italic hidden sm:block">
                  Click a date to create · Click an event to view
                </span>
              </div>

              {/* ── FullCalendar ── */}
              <div className="sal-calendar">
                <CalendarWrapper
                  ref={calendarRef}
                  initialView="dayGridMonth"
                  headerToolbar={{
                    left: 'prev,next today',
                    center: 'title',
                    right: 'dayGridMonth,timeGridWeek,timeGridDay',
                  }}
                  buttonText={{
                    today: 'Today',
                    month: 'Month',
                    week: 'Week',
                    day: 'Day',
                  }}
                  events={calendarEvents}
                  eventContent={(arg: any) => {
                    const { event, view } = arg;
                    const isTimeGrid = view.type.startsWith('timeGrid');
                    const ep = event.extendedProps as {
                      customer: string;
                      services: string;
                      professional: string;
                      status: string;
                    };
                    const timeText = arg.timeText;
                    return (
                      <div className="overflow-hidden w-full h-full flex flex-col justify-start" style={{ minWidth: 0 }}>
                        {isTimeGrid ? (
                          <>
                            <div className="flex items-center gap-1" style={{ padding: '2px 5px 0' }}>
                              <span className="font-semibold text-white truncate" style={{ fontSize: '0.7rem', lineHeight: 1.3 }}>
                                {ep.customer}
                              </span>
                            </div>
                            <div style={{ padding: '0 5px', fontSize: '0.62rem', opacity: 0.88, lineHeight: 1.3, color: '#fff' }} className="truncate">
                              {ep.services}
                            </div>
                            {ep.professional && (
                              <div style={{ padding: '0 5px 2px', fontSize: '0.6rem', opacity: 0.75, color: '#fff' }} className="truncate">
                                {ep.professional}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="flex items-center gap-1" style={{ padding: '2px 5px' }}>
                            {timeText && (
                              <span style={{ fontSize: '0.63rem', opacity: 0.85, flexShrink: 0, color: '#fff' }}>{timeText}</span>
                            )}
                            <span className="font-medium text-white truncate" style={{ fontSize: '0.68rem' }}>
                              {ep.customer}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  }}
                  eventClick={(info: any) => {
                    info.jsEvent?.preventDefault();
                    const appointmentId =
                      (info.event.extendedProps as { appointmentId?: string })?.appointmentId ||
                      String(info.event.id).split('::seg::')[0];
                    const appointment = appointments.find((appt) => appt.id === appointmentId);
                    if (appointment) {
                      void handleSelectAppointment(appointment);
                    } else {
                      toast({
                        title: 'Appointment not found',
                        description: 'This appointment could not be loaded. Please refresh and try again.',
                        variant: 'destructive',
                      });
                    }
                  }}
                  select={handleCalendarDateSelect}
                  viewDidMount={handleCalendarViewChange}
                  selectable={true}
                  selectMirror={true}
                  selectOverlap={true}
                  height="auto"
                  contentHeight="auto"
                  eventDisplay="block"
                  dayMaxEvents={3}
                  moreLinkClick="popover"
                  now={currentTime.toISOString()}
                  nowIndicator={true}
                  scrollTime={format(currentTime, 'HH:mm')}
                  slotMinTime="08:00:00"
                  slotMaxTime="20:00:00"
                  slotDuration="00:30:00"
                  slotLabelInterval="01:00:00"
                />
              </div>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
      <AppointmentDetailSheet
        open={detailSheetOpen}
        onOpenChange={handleDetailSheetOpenChange}
        appointment={selectedAppointmentDetail}
        getStatusColor={getStatusColor}
        onStatusUpdate={handleAppointmentDetailRefresh}
        onStatusChange={updateAppointmentStatus}
        onPaymentStatusChange={updatePaymentStatus}
        onPackageStatusChange={updatePackageStatus}
        authNamesMap={authNamesMap}
        dealContext={dealContext}
        onOpenDealSibling={handleJumpToRelatedAppointment}
        packageAppointments={packageSheetAppointments}
        startOnPackageOverview={startOnPackageOverview}
        onPackageVisitSelect={handlePackageVisitSelect}
        catalogProfessionals={professionals}
      />

      {/* Cancellation Refund Dialog */}
      {pendingCancellation && (
        <CancellationRefundDialog
          open={refundDialogOpen}
          onOpenChange={setRefundDialogOpen}
          onConfirm={handleRefundConfirm}
          appointmentDate={(pendingCancellation.appointment as any).appointment_date}
          appointmentTime={(pendingCancellation.appointment as any).appointment_time}
          originalAmount={pendingCancellation.resolvedOriginalAmount}
          appointmentStatus={pendingCancellation.status}
          customerName={getCustomerName(pendingCancellation.appointment)}
          appointmentId={(pendingCancellation.appointment as any).id}
          appointmentReferenceId={(pendingCancellation.appointment as any).reference_id}
          forceFullRefund={false}
          initialAdminComment={pendingCancellation.reason || ''}
          paymentMethod={
            pendingCancellation.paymentMethod ||
            (pendingCancellation.appointment as any).payment_method ||
            'card'
          }
          groupBookingId={
            pendingCancellation.packageVisitIds?.length
              ? String((pendingCancellation.appointment as any).group_booking_id || '') || null
              : isOfferPackageManageAll(pendingCancellation.appointment as any)
                ? String((pendingCancellation.appointment as any).group_booking_id || '') || null
                : null
          }
        />
      )}
    </DashboardLayout>
  );
}

function AppointmentTable({
  appointments,
  allAppointments,
  onStatusChange,
  onPackageStatusChange,
  onPaymentStatusChange,
  onSelectAppointment,
  onSelectDealPackage,
  onJumpToRelatedAppointment,
  selectedAppointmentId,
  focusAppointmentId,
  focusSearch,
  onFocusAppointment,
  getStatusColor,
  getPaymentStatusColor,
  loading,
  authNamesMap,
  rescheduleFeeMap,
  paymentTransactionsMap,
  statusUpdatingId,
  dealContext: dealContextProp,
  professionals,
  /** BUG-011: Upcoming/All → nearest first (asc). Past history → newest first (desc). */
  defaultDateDirection = 'asc',
  ledgerView,
  historyStart,
  reloadKey = 0,
}: {
  appointments: AppointmentWithDetails[];
  allAppointments?: AppointmentWithDetails[];
  onStatusChange: (id: string, status: string, reason?: string) => void;
  onPackageStatusChange?: (visits: AppointmentWithDetails[], status: string, reason?: string) => void;
  onPaymentStatusChange: (appointmentId: string, status: string) => void;
  onSelectAppointment: (appointment: AppointmentWithDetails) => void;
  onSelectDealPackage?: (
    visits: AppointmentWithDetails[],
    primary: AppointmentWithDetails
  ) => void;
  onJumpToRelatedAppointment?: (appointmentId: string) => void;
  selectedAppointmentId?: string | null;
  focusAppointmentId?: string | null;
  focusSearch?: string | null;
  onFocusAppointment?: () => void;
  getStatusColor: (
    status: string,
    notes?: string | null,
    hints?: {
      rescheduled_from_id?: string | null;
      rescheduled_to_id?: string | null;
      cancellation_reason?: string | null;
    } | null
  ) => string;
  getPaymentStatusColor: (status: string) => string; // Deprecated: kept for compatibility but not used
  loading: boolean;
  authNamesMap: AuthNamesMap;
  rescheduleFeeMap: Record<string, number>;
  paymentTransactionsMap: Record<string, any[]>;
  statusUpdatingId?: string | null;
  dealContext?: DealContext | null;
  professionals?: Array<{ id: string; name?: string | null }>;
  defaultDateDirection?: 'asc' | 'desc';
  ledgerView?: 'all' | 'today' | 'upcoming' | 'past' | 'needs_status';
  historyStart?: string;
  reloadKey?: number;
}) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { toast } = useToast();
  const { salonReady, salons } = useSalon();
  const scopedSalonId = useScopedSalonId();
  const { requireBranch } = useRequireBranchAction();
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

  const [openPaymentDropdown, setOpenPaymentDropdown] = useState<string | null>(null);
  const [paymentUpdatingId, setPaymentUpdatingId] = useState<string | null>(null);

  const markCashPaid = useCallback(
    async (appointmentId: string) => {
      setOpenPaymentDropdown(null);
      setPaymentUpdatingId(appointmentId);
      try {
        await Promise.resolve(onPaymentStatusChange(appointmentId, 'paid'));
      } finally {
        setPaymentUpdatingId(null);
      }
    },
    [onPaymentStatusChange]
  );

  const renderPaymentCell = useCallback(
    (
      appt: AppointmentWithDetails,
      paymentState: string | null | undefined,
      paymentMethod: string | null | undefined,
      dropdownKey: string,
      className?: string
    ) => {
      const beforeStart = isAppointmentBeforeStart(appt as AppointmentStartLike);
      const editable = canMarkCashPaymentPaid(appt as any, { beforeStart });
      return (
        <PaymentStatusCell
          paymentState={paymentState}
          paymentMethod={paymentMethod}
          className={className}
          editable={editable}
          open={openPaymentDropdown === dropdownKey}
          onOpenChange={(open) => setOpenPaymentDropdown(open ? dropdownKey : null)}
          onMarkPaid={() => void markCashPaid(appt.id)}
          busy={paymentUpdatingId === appt.id}
        />
      );
    },
    [markCashPaid, openPaymentDropdown, paymentUpdatingId]
  );

  const listForMaps = allAppointments?.length ? allAppointments : appointments;
  const rescheduleMaps = useMemo(
    () => buildRescheduleMaps(listForMaps as any[]),
    [listForMaps]
  );
  const rescheduledToMeta = useMemo(() => {
    const map: Record<string, { paymentReferenceId: string | null; referenceId: string | null }> = {};
    listForMaps.forEach((appt: any) => {
      const hints = getRescheduleHints(appt);
      if (isRescheduleTargetAppointment(appt.notes, hints)) {
        const sourceId = getRescheduledFromId(appt.notes, hints);
        if (sourceId) {
          map[sourceId] = {
            paymentReferenceId: appt.payment_reference_id || null,
            referenceId: appt.reference_id || null,
          };
        }
      }
      if (appt.rescheduled_to_id) {
        const targetId = String(appt.rescheduled_to_id).trim();
        if (targetId && !map[appt.id]) {
          const target = listForMaps.find((a: any) => a.id === targetId);
          map[appt.id] = {
            paymentReferenceId: (target as any)?.payment_reference_id || null,
            referenceId: (target as any)?.reference_id || null,
          };
        }
      }
    });
    return map;
  }, [listForMaps]);

  function getCustomerName(appointment: AppointmentWithDetails): string {
    return getCustomerDisplayName(appointment, authNamesMap);
  }

  type StatusFilter = 'all' | 'confirmed' | 'completed' | 'cancelled' | 'missed';
  type PaymentFilter = 'all' | 'pending' | 'collected' | 'refunded' | 'voided';
  type TypeFilter = 'all' | 'packages' | 'services';
  type BookedByFilter = 'all' | 'customer' | 'pos' | 'admin';
  type SortMode = 'scheduled' | 'latest';
  type SortColumn =
    | 'appointmentId'
    | 'date'
    | 'createdAt'
    | 'customer'
    | 'services'
    | 'amount'
    | 'paymentStatus'
    | 'status';
  type SortDirection = 'asc' | 'desc';

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [bookedByFilter, setBookedByFilter] = useState<BookedByFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('scheduled');
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearch = useDeferredValue(searchTerm);

  useEffect(() => {
    if (!focusSearch) return;
    setSearchTerm(focusSearch);
    setPage(1);
  }, [focusSearch]);
  /** History status chips prefer newest-first; active/upcoming prefer nearest scheduled first. */
  const scheduledDateDirectionFor = useCallback(
    (status: StatusFilter): SortDirection => {
      if (status === 'completed' || status === 'cancelled' || status === 'missed') return 'desc';
      return defaultDateDirection;
    },
    [defaultDateDirection]
  );
  const [sortConfig, setSortConfig] = useState<{ column: SortColumn; direction: SortDirection }>({
    column: 'date',
    direction: defaultDateDirection,
  });
  const [page, setPage] = useState(1);
  const [openStatusDropdown, setOpenStatusDropdown] = useState<string | null>(null);
  /** Expanded MAIN / multi-visit / package parent rows (groupKey). */
  const [expandedMainKeys, setExpandedMainKeys] = useState<Set<string>>(new Set());
  const [pageSize, setPageSize] = useState(10);
  const [ledgerAppointments, setLedgerAppointments] = useState<AppointmentWithDetails[] | null>(null);
  const [ledgerTotal, setLedgerTotal] = useState<number | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(Boolean(ledgerView));
  const [tableDealContext, setTableDealContext] = useState<DealContext | null>(null);
  const [tablePayments, setTablePayments] = useState<Record<string, any[]>>({});
  const dealContext = ledgerView ? tableDealContext || dealContextProp : dealContextProp;
  const paymentMap = ledgerView ? { ...paymentTransactionsMap, ...tablePayments } : paymentTransactionsMap;

  const toggleMainExpanded = useCallback((groupKey: string) => {
    setExpandedMainKeys((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  }, []);
  const [salonTaxOptions, setSalonTaxOptions] = useState<{
    salonTaxPercent: number | null;
    salonTaxEnabled: boolean;
  }>({ salonTaxPercent: null, salonTaxEnabled: false });

  const rowAmountUSD = useCallback(
    (appt: AppointmentWithDetails) => {
      const deal = getDealVisitInfo(appt as any, dealContext);
      return getAppointmentVisitAmountUSD(appt as any, {
        ...salonTaxOptions,
        offerDiscountPercent: deal?.discountPercent ?? null,
      });
    },
    [salonTaxOptions, dealContext]
  );

  useEffect(() => {
    if (!salonReady) return;
    let cancelled = false;
    void (async () => {
      try {
        const policies = (await api.policies(scopedSalonId || undefined)) as {
          tax?: { tax_enabled?: boolean | number | null; tax_percentage?: number | null } | null;
        };
        const tax = policies?.tax;
        if (cancelled) return;
        setSalonTaxOptions({
          salonTaxEnabled: Boolean(tax?.tax_enabled === true || tax?.tax_enabled === 1),
          salonTaxPercent:
            tax?.tax_percentage != null && Number.isFinite(Number(tax.tax_percentage))
              ? Number(tax.tax_percentage)
              : null,
        });
      } catch {
        if (!cancelled) {
          setSalonTaxOptions({ salonTaxPercent: null, salonTaxEnabled: false });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [salonReady, scopedSalonId]);
  const [statusChangeDialog, setStatusChangeDialog] = useState<{
    open: boolean;
    appointmentId: string | null;
    packageVisits: AppointmentWithDetails[] | null;
    newStatus: string | null;
    appointmentName: string | null;
    reason: string;
    requireReason: boolean;
    /** Offer package (manage-all): cancel/miss applies to whole group */
    isOfferPackageAction: boolean;
  }>({
    open: false,
    appointmentId: null,
    packageVisits: null,
    newStatus: null,
    appointmentName: null,
    reason: '',
    requireReason: false,
    isOfferPackageAction: false,
  });

  const statusesRequiringConfirmation = ['confirmed', 'completed', 'cancelled', 'no_show', 'pending'];

  /** Open/current siblings for offer-package cancel / miss confirm popup */
  const resolveOfferPackageCancelVisits = (
    appointment: AppointmentWithDetails
  ): AppointmentWithDetails[] => {
    if (!isOfferPackageManageAll(appointment as any)) return [];
    const groupId = String((appointment as any).group_booking_id || '');
    if (!groupId) return [appointment];
    const catalog = allAppointments?.length ? allAppointments : appointments;
    const fromContext = dealContext?.siblingsByGroupId?.[groupId] || [];
    const members = (fromContext.length
      ? fromContext
      : catalog.filter((a) => String((a as any).group_booking_id || '') === groupId)
    ) as AppointmentWithDetails[];
    const openOrCurrent = members.filter((a) => {
      const st = String((a as any).status || '').toLowerCase();
      if (a.id === appointment.id) return true;
      return st === 'pending' || st === 'confirmed';
    });
    return openOrCurrent.length ? openOrCurrent : [appointment];
  };

  const emptyStatusDialog = () => ({
    open: false as const,
    appointmentId: null,
    packageVisits: null,
    newStatus: null,
    appointmentName: null,
    reason: '',
    requireReason: false,
    isOfferPackageAction: false,
  });

  const handleStatusChangeRequest = (appointmentId: string, newStatus: string) => {
    if (!requireBranch('update this appointment')) return;
    setOpenStatusDropdown(null);
    const appointment =
      appointments.find((apt) => apt.id === appointmentId) ||
      allAppointments?.find((apt) => apt.id === appointmentId);
    if (!appointment) {
      onStatusChange(appointmentId, newStatus);
      return;
    }

    if (
      isAppointmentBeforeStart(appointment as AppointmentStartLike) &&
      (newStatus === 'completed' || newStatus === 'no_show')
    ) {
      toast({
        title: 'Status Not Allowed',
        description: BEFORE_START_STATUS_MESSAGE,
        variant: 'destructive',
      });
      return;
    }

    const lockedStatuses = ['completed', 'cancelled', 'no_show'];
    if (lockedStatuses.includes((appointment as any).status) && newStatus !== appointment.status) {
      toast({
        title: 'Status Locked',
        description: 'This appointment has already been finalized and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    const customerName = getCustomerName(appointment);
    if (statusesRequiringConfirmation.includes(newStatus)) {
      // Only Cancel expands to the whole offer package. Missed is per-visit (like Completed).
      const offerVisits =
        newStatus === 'cancelled' && isOfferPackageManageAll(appointment as any)
          ? resolveOfferPackageCancelVisits(appointment)
          : [];
      const isOfferPackageAction = offerVisits.length > 0;
      setStatusChangeDialog({
        open: true,
        appointmentId: isOfferPackageAction ? null : appointmentId,
        packageVisits: isOfferPackageAction ? offerVisits : null,
        newStatus,
        appointmentName: isOfferPackageAction
          ? `${customerName || 'Customer'} (package offer)`
          : customerName || 'Appointment',
        reason: '',
        // Cancel requires a reason; Missed note is optional (no refund dialog).
        requireReason: newStatus === 'cancelled',
        isOfferPackageAction,
      });
      return;
    }

    onStatusChange(appointmentId, newStatus);
  };

  const handlePackageStatusChangeRequest = (
    visits: AppointmentWithDetails[],
    newStatus: string
  ) => {
    if (!requireBranch('update this appointment')) return;
    setOpenStatusDropdown(null);
    if (!visits.length) return;

    if (isPackageStatusFinal(visits)) {
      toast({
        title: 'Status Locked',
        description: 'This package has already been finalized and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    if (packageHasRescheduleSource(visits)) {
      toast({
        title: 'Status Locked',
        description: 'This package was rescheduled from and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    // Package-level Completed still applies to all visits — require every visit to have started.
    // Missed is per-visit only (use each visit's own status menu), so it is not offered here.
    if (newStatus === 'no_show') {
      toast({
        title: 'Mark a single visit',
        description: 'Open that day’s appointment and mark Missed there. Package cancel still closes the whole package.',
        variant: 'destructive',
      });
      return;
    }

    if (isPackageBeforeStart(visits as AppointmentStartLike[]) && newStatus === 'completed') {
      toast({
        title: 'Status Not Allowed',
        description: BEFORE_START_STATUS_MESSAGE,
        variant: 'destructive',
      });
      return;
    }

    const customerName = getCustomerName(visits[0]);
    const appointmentName = customerName ? `${customerName} (package)` : 'Deal package';

    if (statusesRequiringConfirmation.includes(newStatus)) {
      const isOfferPackageAction =
        newStatus === 'cancelled' && visits.some((v) => isOfferPackageManageAll(v as any));
      setStatusChangeDialog({
        open: true,
        appointmentId: null,
        packageVisits: visits,
        newStatus,
        appointmentName,
        reason: '',
        requireReason: newStatus === 'cancelled',
        isOfferPackageAction,
      });
      return;
    }

    onPackageStatusChange?.(visits, newStatus);
  };

  const handleConfirmStatusChange = () => {
    const trimmedReason = statusChangeDialog.reason.trim();
    if (statusChangeDialog.requireReason && !trimmedReason) {
      toast({
        title: 'Reason required',
        description: 'Please provide a reason for cancellation. The customer will be notified.',
        variant: 'destructive',
      });
      return;
    }
    const reason = trimmedReason || undefined;
    if (statusChangeDialog.packageVisits?.length && statusChangeDialog.newStatus) {
      onPackageStatusChange?.(statusChangeDialog.packageVisits, statusChangeDialog.newStatus, reason);
    } else if (statusChangeDialog.appointmentId && statusChangeDialog.newStatus) {
      onStatusChange(statusChangeDialog.appointmentId, statusChangeDialog.newStatus, reason);
    }
    setStatusChangeDialog(emptyStatusDialog());
  };

  const renderStatusBadgeContent = (
    appointment: AppointmentWithDetails,
    statusLabel: string,
    showChevron: boolean,
    options?: { statusForColor?: string | null; updating?: boolean; compact?: boolean }
  ) => {
    const isUpdating = options?.updating ?? statusUpdatingId === appointment.id;
    if (isUpdating) {
      return (
        <div
          className={appointmentMetaTagClass(
            'border border-transparent text-slate-500'
          )}
        >
          <Loader2
            className={`${APPOINTMENT_META_TAG_SCALE.icon} animate-spin flex-shrink-0`}
          />
          <span className="truncate">Updating…</span>
        </div>
      );
    }
    const colorStatus = options?.statusForColor ?? appointment.status;
    const hints = getRescheduleHints(appointment as any);
    const iconClass = `${APPOINTMENT_META_TAG_SCALE.icon} flex-shrink-0`;
    const StatusIcon =
      statusLabel === 'Rescheduled'
        ? CalendarDays
        : String(colorStatus || '').toLowerCase() === 'confirmed'
          ? CheckCircle2
          : String(colorStatus || '').toLowerCase() === 'completed'
            ? CheckCircle2
            : String(colorStatus || '').toLowerCase() === 'pending'
              ? Clock3
              : String(colorStatus || '').toLowerCase() === 'cancelled'
                ? XCircle
                : String(colorStatus || '').toLowerCase() === 'no_show' ||
                    String(colorStatus || '').toLowerCase() === 'missed'
                  ? Ban
                  : null;

    const tone = getStatusColor(colorStatus, (appointment as any).notes, hints);

    return (
      <Badge
        className={appointmentMetaTagClass(tone, 'hover:bg-transparent')}
      >
        {StatusIcon ? <StatusIcon className={iconClass} aria-hidden /> : null}
        <span className="min-w-0 truncate">{statusLabel}</span>
        {showChevron ? (
          <ChevronDown
            className={`${APPOINTMENT_META_TAG_SCALE.icon} opacity-70 flex-shrink-0`}
            aria-hidden
          />
        ) : (
          /* Invisible chevron keeps width aligned with editable status pills */
          <ChevronDown
            className={`${APPOINTMENT_META_TAG_SCALE.icon} opacity-0 pointer-events-none flex-shrink-0`}
            aria-hidden
          />
        )}
      </Badge>
    );
  };

  /** Newest-booked rank for Latest tab (not scheduled date). */
  const getLatestBookedRank = (appt: AppointmentWithDetails): number => {
    const num = Number((appt as any).appointment_number);
    if (Number.isFinite(num) && num > 0) return num;

    const ref = String((appt as any).reference_id || getAppointmentDisplayId(appt as any) || '');
    const refMatch = ref.match(/(\d+)\s*$/);
    if (refMatch) {
      const parsed = Number(refMatch[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }

    const raw = (appt as any).created_at;
    if (raw) {
      const ms = new Date(raw).getTime();
      if (Number.isFinite(ms)) return ms;
    }
    return 0;
  };

  const handleSort = (column: SortColumn) => {
    // Leaving Latest Booked sort mode when sorting by another column.
    if (sortMode === 'latest' && column !== 'createdAt') {
      setSortMode('scheduled');
    }
    setSortConfig((prev) => {
      if (prev.column === column) {
        return { column, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      // Date: nearest-first for upcoming views; createdAt always newest-booked first.
      return {
        column,
        direction:
          column === 'date'
            ? scheduledDateDirectionFor(statusFilter)
            : column === 'createdAt'
              ? 'desc'
              : 'asc',
      };
    });
  };

  const handleStatusFilterChange = (value: StatusFilter) => {
    setStatusFilter(value);
    // Align Scheduled-date order with the chip (does not override Latest booked / other columns).
    if (sortMode === 'scheduled' && sortConfig.column === 'date') {
      setSortConfig({ column: 'date', direction: scheduledDateDirectionFor(value) });
    }
  };

  const handleSortModeChange = (value: SortMode) => {
    setSortMode(value);
    if (value === 'latest') {
      setSortConfig({ column: 'createdAt', direction: 'desc' });
      return;
    }
    setSortConfig((prev) =>
      prev.column === 'createdAt'
        ? { column: 'date', direction: scheduledDateDirectionFor(statusFilter) }
        : prev
    );
  };

  // Latest Booked mode always means "newest booked first".
  const activeSortColumn: SortColumn =
    sortMode === 'latest' ? 'createdAt' : sortConfig.column;
  const activeSortDirection: SortDirection =
    sortMode === 'latest' ? 'desc' : sortConfig.direction;

  const SortIndicator = ({ column }: { column: SortColumn }) => {
    // Latest mode sorts by booked rank (no column) — don't mark Date as active.
    if (activeSortColumn !== column) {
      return <ArrowUpDown className="h-3 w-3 text-slate-400" />;
    }
    return activeSortDirection === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-slate-500" />
    ) : (
      <ArrowDown className="h-3 w-3 text-slate-500" />
    );
  };

  const normalizeStatusValue = (status: string | null | undefined) =>
    (status || '').toString().trim().toLowerCase();

  // Map status to a solid left border color for the row edge highlight
  const getStatusEdgeBorder = (
    status: string,
    notes?: string | null,
    hints?: { rescheduled_from_id?: string | null; rescheduled_to_id?: string | null } | null
  ) => {
    const normalized = normalizeStatusValue(status);
    if (
      isRescheduleTargetAppointment(notes, hints) &&
      (normalized === 'confirmed' || normalized === 'pending')
    ) {
      return 'border-l-4 border-l-violet-500';
    }
    switch (normalized) {
      case 'confirmed':
        return 'border-l-4 border-l-emerald-500';
      case 'pending':
        return 'border-l-4 border-l-amber-500';
      case 'completed':
        return 'border-l-4 border-l-sky-500';
      case 'cancelled':
        return 'border-l-4 border-l-rose-500';
      case 'no_show':
        return 'border-l-4 border-l-slate-400';
      default:
        return 'border-l-4 border-l-slate-300';
    }
  };

  const normalizedStatus = (status: string | null | undefined) => {
    const value = normalizeStatusValue(status);
    if (value === 'no_show' || value === 'missed') return 'missed';
    if (!value) return 'unknown';
    return value;
  };

  const tableAppointments = ledgerView ? ledgerAppointments || [] : appointments;

  useEffect(() => {
    if (!ledgerView || !salonReady) return;
    let cancelled = false;
    setLedgerLoading(true);
    const today = format(startOfDay(new Date()), 'yyyy-MM-dd');
    void api
      .appointmentsLedger(
        {
          page,
          pageSize,
          from: ledgerView === 'all' || ledgerView === 'past' ? historyStart : undefined,
          view: ledgerView === 'all' ? undefined : ledgerView,
          today,
          q: deferredSearch.trim() || undefined,
          status: statusFilter === 'all' ? undefined : statusFilter === 'missed' ? 'no_show,missed' : statusFilter === 'confirmed' ? 'confirmed,pending' : statusFilter,
          paymentFilter: paymentFilter === 'all' ? undefined : paymentFilter,
          typeFilter: typeFilter === 'all' ? undefined : typeFilter,
          bookedBy: bookedByFilter === 'all' ? undefined : bookedByFilter,
          sort: sortMode === 'latest' ? 'createdAt' : sortConfig.column,
          sortDir: sortMode === 'latest' ? 'desc' : sortConfig.direction,
        },
        scopedSalonId,
      )
      .then((raw) => {
        if (cancelled) return;
        const payload = raw as { items?: AppointmentWithDetails[]; total?: number };
        const rows = asList<AppointmentWithDetails>(payload);
        setLedgerAppointments(rows);
        setLedgerTotal(Number(payload?.total || 0));
        void fetchDealContextBundle(rows)
          .then((bundle) => {
            if (!cancelled) setTableDealContext(bundle.context);
          })
          .catch(() => undefined);
        void fetchPaymentsForAppointmentIds(
          rows.map((row) => row.id).filter(Boolean),
          scopedSalonId,
        )
          .then((payments) => {
            if (cancelled) return;
            const next: Record<string, any[]> = {};
            for (const payment of payments || []) {
              const id = String(payment.appointment_id || '');
              if (!id) continue;
              (next[id] ||= []).push(payment);
            }
            setTablePayments(next);
          })
          .catch(() => undefined);
      })
      .catch(() => {
        if (!cancelled) {
          setLedgerAppointments([]);
          setLedgerTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLedgerLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    ledgerView,
    salonReady,
    scopedSalonId,
    page,
    pageSize,
    historyStart,
    deferredSearch,
    statusFilter,
    paymentFilter,
    typeFilter,
    bookedByFilter,
    sortMode,
    sortConfig.column,
    sortConfig.direction,
    reloadKey,
  ]);

  const filteredAppointments = useMemo(() => tableAppointments.filter((appt) => {
    if (typeFilter === 'packages') {
      if (!isOfferPackageManageAll(appt as any)) return false;
    } else if (typeFilter === 'services') {
      if (isOfferPackageManageAll(appt as any)) return false;
    }
    if (bookedByFilter !== 'all') {
      if (normalizeBookingSource((appt as any).booking_source) !== bookedByFilter) {
        return false;
      }
    }
    if (statusFilter !== 'all') {
      const normalized = normalizedStatus(appt.status);
      // Confirmed filter = active booking status (confirmed or pending), not payment state.
      if (statusFilter === 'confirmed') {
        if (normalized !== 'confirmed' && normalized !== 'pending') return false;
      } else if (normalized !== statusFilter) {
        return false;
      }
    }
    if (paymentFilter !== 'all') {
      const method = String((appt as any).payment_method || '').toLowerCase();
      const paymentState = derivePaymentState(
        appt.status,
        (appt as any).payment_status,
        method
      );
      if (paymentFilter === 'pending' && paymentState !== 'NOT_COLLECTED') return false;
      if (paymentFilter === 'collected' && paymentState !== 'COLLECTED') return false;
      if (
        paymentFilter === 'refunded' &&
        paymentState !== 'REFUNDED' &&
        paymentState !== 'PARTIALLY_REFUNDED'
      ) {
        return false;
      }
      if (
        paymentFilter === 'voided' &&
        paymentState !== 'VOIDED' &&
        paymentState !== 'NO_PAYMENT_REQUIRED'
      ) {
        return false;
      }
    }
    if (!deferredSearch.trim()) return true;
    return appointmentMatchesSearch(
      appt as any,
      deferredSearch,
      getCustomerDisplayName(appt, authNamesMap)
    );
  }), [tableAppointments, statusFilter, paymentFilter, typeFilter, bookedByFilter, deferredSearch, authNamesMap]);


  const sortedAppointments = useMemo(() => {
    return [...filteredAppointments].sort((a, b) => {
      const getDateTime = (appt: AppointmentWithDetails) => {
        const date = appt.appointment_date || '';
        const time = (appt as any).appointment_time || (appt as any).start_time || '00:00';
        return new Date(`${date}T${time}`).getTime();
      };

      const getAmount = (appt: AppointmentWithDetails) => rowAmountUSD(appt);

      const getServicesText = (appt: AppointmentWithDetails) => {
        const services = getServicesArray((appt as any).services);
        if (!services.length) return '';
        return services
          .map((s: any) => s.service_name || s.name || s.title || '')
          .filter(Boolean)
          .join(', ');
      };
      const getPaymentStatusText = (appt: AppointmentWithDetails) => {
        const { method } = getPaymentInfo(appt);
        const dbPaymentStatus = (appt as any).payment_status || null;
        const appointmentStatus = appt.status || null;
        const paymentState = derivePaymentState(appointmentStatus, dbPaymentStatus, method);
        return getPaymentStatusOnlyLabel(paymentState, method);
      };

      const getCustomerNameForSort = (appt: AppointmentWithDetails): string =>
        getCustomerDisplayName(appt, authNamesMap);

      let aValue: number | string = '';
      let bValue: number | string = '';

      switch (activeSortColumn) {
        case 'date':
          aValue = getDateTime(a);
          bValue = getDateTime(b);
          break;
        case 'createdAt':
          aValue = getLatestBookedRank(a);
          bValue = getLatestBookedRank(b);
          break;
        case 'customer':
          aValue = getCustomerNameForSort(a).toLowerCase();
          bValue = getCustomerNameForSort(b).toLowerCase();
          break;
        case 'services':
          aValue = getServicesText(a).toLowerCase();
          bValue = getServicesText(b).toLowerCase();
          break;
        case 'amount':
          aValue = getAmount(a);
          bValue = getAmount(b);
          break;
        case 'paymentStatus':
          aValue = getPaymentStatusText(a).toLowerCase();
          bValue = getPaymentStatusText(b).toLowerCase();
          break;
        case 'status':
          aValue = normalizedStatus(a.status);
          bValue = normalizedStatus(b.status);
          break;
        case 'appointmentId':
          aValue = getAppointmentDisplayId(a as any).toLowerCase();
          bValue = getAppointmentDisplayId(b as any).toLowerCase();
          break;
        default:
          aValue = 0;
          bValue = 0;
      }

      return compareSortableValues(aValue, bValue, activeSortDirection);
    });
  }, [filteredAppointments, activeSortColumn, activeSortDirection, authNamesMap, rowAmountUSD]);

  const rescheduleLinkMaps = useMemo(
    () =>
      buildRescheduleLinkMaps(
        (ledgerView ? tableAppointments : allAppointments?.length ? allAppointments : appointments) as any[],
      ),
    [allAppointments, appointments, ledgerView, tableAppointments]
  );

  const linkedAppointments = useMemo(
    () => groupReschedulePairs(sortedAppointments, rescheduleLinkMaps),
    [sortedAppointments, rescheduleLinkMaps]
  );

  const dealCatalog = ledgerView
    ? tableAppointments
    : allAppointments?.length
      ? allAppointments
      : appointments;

  const dealDisplayRows = useMemo(() => {
    // Multi-day packages: one table row per day so Amount can show that day's services
    const rows = expandMultiDayDealsForAppointmentsList(
      buildDealDisplayRows(linkedAppointments, dealContext, dealCatalog),
      dealCatalog
    );

    const getDateTime = (appt: AppointmentWithDetails) => {
      const date = appt.appointment_date || '';
      const time = (appt as any).appointment_time || (appt as any).start_time || '00:00';
      return new Date(`${date}T${time}`).getTime();
    };

    const getAmount = (row: DealDisplayRow<AppointmentWithDetails>, appt: AppointmentWithDetails) => {
      if (row.kind === 'deal-parent') return Number(row.pricing.packagePaidUSD || 0);
      return rowAmountUSD(appt);
    };

    const getServicesText = (appt: AppointmentWithDetails) => {
      const services = getServicesArray((appt as any).services);
      if (!services.length) return '';
      return services
        .map((s: any) => s.service_name || s.name || s.title || '')
        .filter(Boolean)
        .join(', ');
    };

    const getPaymentStatusText = (appt: AppointmentWithDetails) => {
      const { method } = getPaymentInfo(appt);
      const dbPaymentStatus = (appt as any).payment_status || null;
      const appointmentStatus = appt.status || null;
      const paymentState = derivePaymentState(appointmentStatus, dbPaymentStatus, method);
      return getPaymentStatusOnlyLabel(paymentState, method);
    };

    return sortDealDisplayRows(rows, (rowA, rowB) => {
      const a = getDealDisplayRowAppointment(rowA);
      const b = getDealDisplayRowAppointment(rowB);
      let aValue: string | number = '';
      let bValue: string | number = '';

      switch (activeSortColumn) {
        case 'appointmentId':
          aValue = getAppointmentDisplayId(a as any).toLowerCase();
          bValue = getAppointmentDisplayId(b as any).toLowerCase();
          break;
        case 'date':
          if (rowA.kind === 'deal-parent') {
            const dates = rowA.appointments.map((x) => getDateTime(x));
            aValue = Math.min(...dates);
          } else {
            aValue = getDateTime(a);
          }
          if (rowB.kind === 'deal-parent') {
            const dates = rowB.appointments.map((x) => getDateTime(x));
            bValue = Math.min(...dates);
          } else {
            bValue = getDateTime(b);
          }
          break;
        case 'createdAt': {
          const latestRank = (row: typeof rowA) => {
            if (row.kind === 'deal-parent') {
              const ranks = row.appointments.map((x) => getLatestBookedRank(x));
              return ranks.length ? Math.max(...ranks) : 0;
            }
            return getLatestBookedRank(row.appointment);
          };
          aValue = latestRank(rowA);
          bValue = latestRank(rowB);
          break;
        }
        case 'customer':
          aValue = getCustomerDisplayName(a, authNamesMap).toLowerCase();
          bValue = getCustomerDisplayName(b, authNamesMap).toLowerCase();
          break;
        case 'services':
          aValue =
            rowA.kind === 'deal-parent'
              ? (rowA.deal.title || '').toLowerCase()
              : getServicesText(a).toLowerCase();
          bValue =
            rowB.kind === 'deal-parent'
              ? (rowB.deal.title || '').toLowerCase()
              : getServicesText(b).toLowerCase();
          break;
        case 'amount':
          aValue = getAmount(rowA, a);
          bValue = getAmount(rowB, b);
          break;
        case 'paymentStatus':
          aValue = getPaymentStatusText(
            rowA.kind === 'deal-parent'
              ? rowA.appointments.find((x) => x.id === rowA.pricing.chargedAppointmentId) || a
              : a
          ).toLowerCase();
          bValue = getPaymentStatusText(
            rowB.kind === 'deal-parent'
              ? rowB.appointments.find((x) => x.id === rowB.pricing.chargedAppointmentId) || b
              : b
          ).toLowerCase();
          break;
        case 'status':
          aValue =
            rowA.kind === 'deal-parent'
              ? normalizedStatus(
                  String(rowA.deal?.title || '') === 'Single'
                    ? pickSingChainStatusAppointment(rowA.appointments, a)?.status || a.status
                    : getUnifiedPackageStatus(rowA.appointments)
                )
              : normalizedStatus(a.status);
          bValue =
            rowB.kind === 'deal-parent'
              ? normalizedStatus(
                  String(rowB.deal?.title || '') === 'Single'
                    ? pickSingChainStatusAppointment(rowB.appointments, b)?.status || b.status
                    : getUnifiedPackageStatus(rowB.appointments)
                )
              : normalizedStatus(b.status);
          break;
        default:
          break;
      }

      return compareSortableValues(aValue, bValue, activeSortDirection);
    });
  }, [linkedAppointments, dealContext, dealCatalog, activeSortColumn, activeSortDirection, authNamesMap, rowAmountUSD]);

  const totalBlocks = useMemo(() => {
    if (ledgerView && ledgerTotal != null) return ledgerTotal;
    return paginateDealDisplayRows(dealDisplayRows, 1, pageSize).totalBlocks;
  }, [dealDisplayRows, pageSize, ledgerView, ledgerTotal]);
  const totalPages = Math.max(1, Math.ceil(totalBlocks / pageSize) || 1);
  const currentPage = Math.min(page, totalPages);

  const pagedDisplayRows = useMemo(
    () =>
      ledgerView
        ? dealDisplayRows
        : paginateDealDisplayRows(dealDisplayRows, currentPage, pageSize).pageRows,
    [dealDisplayRows, currentPage, pageSize, ledgerView]
  );

  const appointmentSerialById = useMemo(
    () => buildAppointmentSerialById(dealDisplayRows),
    [dealDisplayRows]
  );

  const startIndex = totalBlocks === 0 ? 0 : (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalBlocks);

  // Flat appointment list for focus / pair role on the current page
  const pagedAppointments = useMemo(
    () =>
      pagedDisplayRows.flatMap((row) => {
        if (row.kind === 'regular') return [row.appointment];
        if (row.kind === 'deal-parent') return [row.primary];
        return [];
      }),
    [pagedDisplayRows]
  );

  const resolveOfferPackageVisits = useCallback(
    (appointment: AppointmentWithDetails): AppointmentWithDetails[] | null => {
      if (!isOfferPackageManageAll(appointment as any)) return null;
      const groupId = (appointment as any).group_booking_id as string | null | undefined;
      if (!groupId) return null;
      const byId = new Map<string, AppointmentWithDetails>();
      for (const a of dealCatalog) byId.set(a.id, a);
      const siblings = dealContext?.siblingsByGroupId?.[groupId] || [];
      let members: AppointmentWithDetails[] = [];
      if (siblings.length) {
        members = siblings
          .map((s) => byId.get(s.id))
          .filter(Boolean) as AppointmentWithDetails[];
      }
      if (members.length < 2) {
        members = dealCatalog.filter((a) => (a as any).group_booking_id === groupId);
      }
      if (members.length < 2) return null;
      return [...members].sort((a, b) => {
        const da = `${a.appointment_date || ''}T${(a as any).appointment_time || (a as any).start_time || ''}`;
        const db = `${b.appointment_date || ''}T${(b as any).appointment_time || (b as any).start_time || ''}`;
        return da.localeCompare(db);
      });
    },
    [dealCatalog, dealContext]
  );

  const openOfferPackageOverview = useCallback(
    (appointment: AppointmentWithDetails) => {
      const visits = resolveOfferPackageVisits(appointment);
      if (!visits?.length) return;
      if (onSelectDealPackage) {
        onSelectDealPackage(visits, appointment);
        return;
      }
      onSelectAppointment(appointment);
    },
    [resolveOfferPackageVisits, onSelectDealPackage, onSelectAppointment]
  );

  const getOfferPackageRowMeta = useCallback(
    (appointment: AppointmentWithDetails, pageIndex: number) => {
      const dealInfo = getDealVisitInfo(appointment as any, dealContext);
      const groupId = (appointment as any).group_booking_id as string | null | undefined;
      const siblingCount =
        dealInfo?.siblingCount ||
        (groupId ? dealContext?.siblingsByGroupId?.[groupId]?.length || 0 : 0);
      const isPackage =
        isOfferPackageManageAll(appointment as any) && Boolean(groupId) && siblingCount > 1;
      const isMultiDay =
        !isPackage &&
        isPerDayGroupBooking(appointment as any) &&
        Boolean(groupId) &&
        siblingCount > 1;
      const packageRole = isPackage
        ? getOfferPackageAdjacentRole(pagedAppointments as any, pageIndex)
        : null;
      const allPackageSiblings = isPackage
        ? dealInfo?.siblings?.length
          ? dealInfo.siblings
          : groupId
            ? dealContext?.siblingsByGroupId?.[groupId] || []
            : []
        : [];
      // Linked Related: same generation only (never mix closed sources with replacements).
      const packageSiblings = isPackage
        ? getSameGenerationPackageSiblings(appointment as any, allPackageSiblings as any[])
        : [];
      let visitLabel: string | null = null;
      if (isPackage) {
        // Sources: no Visit X of N (dayLabel already null from getDealVisitInfo).
        visitLabel = dealInfo?.dayLabel || null;
      } else if (isMultiDay && groupId) {
        const siblings = dealContext?.siblingsByGroupId?.[groupId] || [];
        if (isDealSiblingRescheduleSource(appointment as any)) {
          visitLabel = null;
        } else {
          const active = getActivePackageSiblings(siblings as any[]);
          const day = getGroupVisitDayNumber(appointment as any, active);
          visitLabel = active.length > 1 ? `Visit ${day} of ${active.length}` : null;
        }
      }
      return {
        isPackage,
        isMultiDay,
        visitLabel,
        packageRole,
        packageSiblings,
        offerTitle: dealInfo?.title || null,
      };
    },
    [dealContext, pagedAppointments]
  );

  // Reset to first page only when the user changes filters/sort/page size — NOT when
  // background chunks append more rows (that was jumping people back to page 1).
  useEffect(() => {
    if (focusAppointmentId) return;
    setPage(1);
  }, [statusFilter, paymentFilter, typeFilter, bookedByFilter, sortMode, deferredSearch, sortConfig.column, sortConfig.direction, pageSize, focusAppointmentId]);

  useEffect(() => {
    if (!focusAppointmentId) return;
    if (
      statusFilter !== 'all' ||
      paymentFilter !== 'all' ||
      typeFilter !== 'all' ||
      bookedByFilter !== 'all'
    ) {
      setStatusFilter('all');
      setPaymentFilter('all');
      setTypeFilter('all');
      setBookedByFilter('all');
      return;
    }
    // Map appointment → deal-aware block page (package counts as one block)
    const rows = expandMultiDayDealsForAppointmentsList(
      buildDealDisplayRows(linkedAppointments, dealContext, dealCatalog),
      dealCatalog
    );
    let blockIdx = 0;
    for (const row of rows) {
      if (row.kind === 'deal-parent') {
        if (row.appointments.some((a) => a.id === focusAppointmentId)) {
          setPage(Math.floor(blockIdx / pageSize) + 1);
          return;
        }
        blockIdx += 1;
      } else if (row.kind === 'regular') {
        if (row.appointment.id === focusAppointmentId) {
          setPage(Math.floor(blockIdx / pageSize) + 1);
          return;
        }
        blockIdx += 1;
      }
    }
  }, [focusAppointmentId, statusFilter, paymentFilter, typeFilter, bookedByFilter, linkedAppointments, pageSize, dealContext, dealCatalog]);

  useEffect(() => {
    if (!focusAppointmentId) return;
    const scrollTargetId = (() => {
      for (const row of pagedDisplayRows) {
        if (row.kind === 'regular' && row.appointment.id === focusAppointmentId) {
          return row.appointment.id;
        }
        if (
          row.kind === 'deal-parent' &&
          row.appointments.some((a) => a.id === focusAppointmentId)
        ) {
          return row.primary.id;
        }
      }
      return null;
    })();
    if (!scrollTargetId) return;
    const timer = window.setTimeout(() => {
      const row = document.querySelector(`[data-appointment-row="${scrollTargetId}"]`);
      row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (row) onFocusAppointment?.();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusAppointmentId, pagedDisplayRows, onFocusAppointment]);

  const statusFilterOptions = [
    { label: 'All Statuses', value: 'all' as StatusFilter },
    { label: 'Confirmed', value: 'confirmed' as StatusFilter },
    { label: 'Completed', value: 'completed' as StatusFilter },
    { label: 'Cancelled', value: 'cancelled' as StatusFilter },
    { label: 'Missed', value: 'missed' as StatusFilter },
  ];
  const paymentFilterOptions = [
    { label: 'All Payments', value: 'all' as PaymentFilter },
    { label: 'Pending Payment', value: 'pending' as PaymentFilter },
    { label: 'Collected', value: 'collected' as PaymentFilter },
    { label: 'Refunded', value: 'refunded' as PaymentFilter },
    { label: 'Voided / N/A', value: 'voided' as PaymentFilter },
  ];
  const typeFilterOptions = [
    { label: 'All Services', value: 'all' as TypeFilter },
    { label: 'Packages', value: 'packages' as TypeFilter },
    { label: 'Services', value: 'services' as TypeFilter },
  ];
  const bookedByFilterOptions = [
    { label: 'All Booked By', value: 'all' as BookedByFilter },
    { label: 'Customer', value: 'customer' as BookedByFilter },
    { label: 'POS', value: 'pos' as BookedByFilter },
    { label: 'Staff', value: 'admin' as BookedByFilter },
  ];

  const hasActiveListFilters =
    statusFilter !== 'all' ||
    paymentFilter !== 'all' ||
    typeFilter !== 'all' ||
    bookedByFilter !== 'all' ||
    sortMode !== 'scheduled' ||
    searchTerm.trim().length > 0;

  const resetListFilters = () => {
    setStatusFilter('all');
    setPaymentFilter('all');
    setTypeFilter('all');
    setBookedByFilter('all');
    setSortMode('scheduled');
    setSearchTerm('');
    setSortConfig({
      column: 'date',
      direction: scheduledDateDirectionFor('all'),
    });
  };

  const exportFilteredCsv = () => {
    const escape = (value: unknown) => {
      const raw = String(value ?? '');
      if (/[",\n\r]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
      return raw;
    };
    const rows: string[][] = [
      [
        'Appointment ID',
        'Date',
        'Time',
        'Customer',
        'Service',
        'Amount (USD)',
        'Payment',
        'Status',
        'Booked By',
      ],
    ];
    for (const appt of sortedAppointments) {
      const services = getServicesArray((appt as any).services);
      const serviceNames = services
        .map((s: any) => s.service_name || s.name || s.title || '')
        .filter(Boolean)
        .join('; ');
      const timeRange = getTimeRange(appt);
      const payInfo = getPaymentInfo(appt);
      const paymentState = derivePaymentState(
        appt.status,
        (appt as any).payment_status || null,
        payInfo.method
      );
      rows.push([
        getMainOrAppointmentDisplayId(appt as any),
        appt.appointment_date || '',
        timeRange.label ||
          (timeRange.end ? `${timeRange.start} – ${timeRange.end}` : timeRange.start) ||
          '',
        getCustomerName(appt),
        serviceNames,
        String(rowAmountUSD(appt)),
        getPaymentStatusOnlyLabel(paymentState, payInfo.method),
        getAppointmentStatusLabel(
          appt.status,
          (appt as any).notes,
          getRescheduleHints(appt as any)
        ),
        normalizeBookingSource((appt as any).booking_source) || '',
      ]);
    }
    const csv = rows.map((row) => row.map(escape).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `appointments_${format(new Date(), 'yyyyMMdd_HHmm')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filterSelectClass =
    'h-9 rounded-lg border-[var(--admin-border)] bg-white text-xs sm:text-sm shadow-sm focus:ring-[var(--admin-blue)]';

  const renderListToolbar = (showing: ReactNode) => (
    <>
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 bg-white">
        <div className="flex flex-row flex-wrap items-center gap-2 sm:gap-2.5">
          <ListSearchInput
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search name, ID, or service…"
            className="w-full sm:w-[16rem] md:w-[18rem] min-w-0 shrink"
            inputClassName="h-9 rounded-lg border-[var(--admin-border)] bg-white text-sm shadow-sm focus-visible:ring-[var(--admin-blue)]"
          />
          <Select
            value={statusFilter}
            onValueChange={(value) => handleStatusFilterChange(value as StatusFilter)}
          >
            <SelectTrigger className={`${filterSelectClass} w-[9.5rem]`} aria-label="Status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              {statusFilterOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={paymentFilter}
            onValueChange={(value) => setPaymentFilter(value as PaymentFilter)}
          >
            <SelectTrigger className={`${filterSelectClass} w-[10.5rem]`} aria-label="Payment">
              <SelectValue placeholder="Payment" />
            </SelectTrigger>
            <SelectContent>
              {paymentFilterOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={typeFilter}
            onValueChange={(value) => setTypeFilter(value as TypeFilter)}
          >
            <SelectTrigger className={`${filterSelectClass} w-[9rem]`} aria-label="Service">
              <SelectValue placeholder="Service" />
            </SelectTrigger>
            <SelectContent>
              {typeFilterOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={bookedByFilter}
            onValueChange={(value) => setBookedByFilter(value as BookedByFilter)}
          >
            <SelectTrigger className={`${filterSelectClass} w-[10rem]`} aria-label="Booked By">
              <SelectValue placeholder="Booked By" />
            </SelectTrigger>
            <SelectContent>
              {bookedByFilterOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hasActiveListFilters ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-lg border-[var(--admin-border)] bg-white text-xs shadow-sm hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
              onClick={resetListFilters}
            >
              Reset
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 w-9 px-0 rounded-lg border-[var(--admin-border)] bg-white text-slate-500 shadow-sm hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] ml-auto"
                aria-label="List options"
                title="List options"
              >
                <SlidersHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                onSelect={() => handleSortModeChange('scheduled')}
                className={sortMode === 'scheduled' ? 'bg-slate-100' : ''}
              >
                Sort by scheduled date
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => handleSortModeChange('latest')}
                className={sortMode === 'latest' ? 'bg-slate-100' : ''}
              >
                Sort by latest booked
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 sm:px-5 py-3 border-b border-slate-100 bg-slate-50/70">
        <div className="min-w-0 text-xs sm:text-sm text-slate-500">{showing}</div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">Rows:</span>
            <Select
              value={pageSize.toString()}
              onValueChange={(value) => setPageSize(Number(value))}
            >
              <SelectTrigger className="h-8 w-[4.5rem] rounded-lg text-xs bg-white border-[var(--admin-border)] shadow-sm focus:ring-[var(--admin-blue)]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[5, 10, 15, 20, 25, 50].map((n) => (
                  <SelectItem key={n} value={n.toString()}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 rounded-lg border-[var(--admin-border)] bg-white text-xs shadow-sm hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
            onClick={exportFilteredCsv}
          >
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export
          </Button>
        </div>
      </div>
    </>
  );

  if ((loading || ledgerLoading) && tableAppointments.length === 0) {
    return (
      <Card className="border-[var(--admin-border)] shadow-sm">
        <CardContent className="text-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--admin-blue)] mx-auto" />
        </CardContent>
      </Card>
    );
  }

  if (tableAppointments.length === 0) {
    return (
      <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
        <CardContent className="p-0">
          {renderListToolbar(
            <>
              Showing <span className="font-semibold text-slate-700">0-0</span> of{' '}
              <span className="font-semibold text-slate-700">0</span> appointments
            </>
          )}
        <div className="text-center py-12">
            <div className="space-y-3">
              <div className="w-16 h-16 mx-auto bg-[var(--admin-blue-soft)] rounded-full flex items-center justify-center">
                <svg className="w-8 h-8 text-[var(--admin-blue)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-medium text-slate-900 mb-1">No appointments found</h3>
                <p className="text-sm text-slate-500">There are no appointments scheduled yet</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (sortedAppointments.length === 0) {
    return (
      <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
        <CardContent className="p-0">
          {renderListToolbar(
            <>
              Showing <span className="font-semibold text-slate-700">0-0</span> of{' '}
              <span className="font-semibold text-slate-700">0</span> appointments
            </>
          )}
        <div className="text-center py-12">
            <div className="space-y-3">
              <div className="w-16 h-16 mx-auto bg-[var(--admin-blue-soft)] rounded-full flex items-center justify-center">
                <svg className="w-8 h-8 text-[var(--admin-blue)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-medium text-slate-900 mb-1">No appointments match your filters</h3>
                <p className="text-sm text-slate-500">Try adjusting your filters or search criteria</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-[var(--admin-border)] shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.04)] overflow-hidden bg-white rounded-xl">
      <CardContent className="p-0">
        {renderListToolbar(
          <>
            Showing{' '}
            <span className="font-semibold text-slate-900 tabular-nums">
              {totalBlocks === 0 ? 0 : startIndex + 1}–{endIndex}
            </span>{' '}
            of <span className="font-semibold text-slate-900 tabular-nums">{totalBlocks}</span> appointments
            {deferredSearch.trim() ? (
              <span className="text-slate-400"> (filtered by &apos;{deferredSearch.trim()}&apos;)</span>
            ) : null}
          </>
        )}

        {/* Mobile Card View */}
        <div className="block md:hidden space-y-2 px-3 py-3">
          {pagedDisplayRows.map((row, index) => {
            const formatMoney = (usd: number) => formatCurrency(convertFromUSD(usd));

            if (row.kind === 'deal-parent') {
              const primary = row.primary;
              const charged =
                row.appointments.find((a) => a.id === row.pricing.chargedAppointmentId) || primary;
              const payInfo = getPaymentInfo(charged);
              const paymentState = derivePaymentState(
                charged.status,
                (charged as any).payment_status || null,
                payInfo.method
              );
              const services = getServicesArray((primary as any).services);
              const dateRangeLabel =
                getDealDateRangeLabel(row.appointments) ||
                format(new Date(primary.appointment_date), 'MMM d');
              const multiVisitParent =
                isMainMultiVisit(primary as any) ||
                (row.deal?.title === 'Multi-visit' &&
                  !isMainPackage(primary as any) &&
                  !isMainSingle(primary as any));
              const singParent = isMainSingle(primary as any) || row.deal?.title === 'Single';
              const singStatusApt =
                (singParent
                  ? pickSingChainStatusAppointment(row.appointments, primary)
                  : null) || primary;
              const packageStatus = singParent
                ? String(singStatusApt.status || 'confirmed')
                : getUnifiedPackageStatus(row.appointments);
              const statusLabel = singParent
                ? getAppointmentStatusLabel(
                    singStatusApt.status,
                    (singStatusApt as any).notes,
                    getRescheduleHints(singStatusApt as any)
                  )
                : getAppointmentStatusLabel(packageStatus, null);
              const mainDisplayId = getMainOrAppointmentDisplayId(primary as any);
              const isMainExpanded = expandedMainKeys.has(row.groupKey);
              const statusBorderClass = singParent
                ? getStatusEdgeBorder(
                    packageStatus,
                    (singStatusApt as any).notes,
                    getRescheduleHints(singStatusApt as any)
                  )
                : getStatusEdgeBorder(packageStatus);
              const isSelected = selectedAppointmentId === primary.id;
              const packageIsFinal = isPackageStatusFinal(row.appointments);
              const packageIsSource = packageHasRescheduleSource(row.appointments);
              const packageIsTarget = packageHasRescheduleTarget(row.appointments);
              const packageRelation = getPackageRescheduleRelationIds(
                row.appointments,
                rescheduleLinkMaps
              );
              const isUpdatingPackage =
                statusUpdatingId === primary.id ||
                row.appointments.some((a) => a.id === statusUpdatingId);
              const packageStatusLocked =
                multiVisitParent ||
                singParent ||
                packageIsFinal ||
                packageIsSource ||
                isUpdatingPackage ||
                !onPackageStatusChange;
              const packageIsUpcoming = isPackageBeforeStart(row.appointments);

              return (
                <div key={`deal-parent-${row.groupKey}`} className="space-y-1.5">
                <Card
                  data-appointment-row={primary.id}
                  className={`cursor-pointer transition-colors ${statusBorderClass} ${
                    isSelected
                      ? 'bg-[var(--admin-blue-soft)]'
                      : isMainExpanded
                        ? APPOINTMENT_PARENT_EXPANDED_CLASS
                        : ''
                  }`}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('[data-row-action="true"]')) return;
                    onSelectDealPackage
                      ? onSelectDealPackage(row.appointments, primary)
                      : onSelectAppointment(primary);
                  }}
                >
                  <CardContent className="p-3">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <button
                            type="button"
                            data-row-action="true"
                            title={isMainExpanded ? 'Hide visits' : 'Show visits'}
                            aria-expanded={isMainExpanded}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleMainExpanded(row.groupKey);
                            }}
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                          >
                            <ChevronDown
                              className={`h-3.5 w-3.5 transition-transform ${
                                isMainExpanded ? 'rotate-0' : '-rotate-90'
                              }`}
                              aria-hidden
                            />
                          </button>
                          <span className="text-[10px] text-slate-500">
                            #{appointmentSerialById.get(primary.id) ?? startIndex + index + 1}
                          </span>
                          <span className="text-[9px] text-slate-400 font-mono">
                            {mainDisplayId}
                          </span>
                          <BookingSourceBadge source={(primary as any).booking_source} />
                        </div>
                        <AppointmentBranchLabel
                          name={getBranchName(primary)}
                          className="mb-0.5 max-w-[14rem]"
                        />
                        {(packageRelation.rescheduledToId || packageRelation.createdFromId) && (
                          <RescheduleRelationLabel
                            rescheduledToId={packageRelation.rescheduledToId}
                            createdFromId={packageRelation.createdFromId}
                            onRescheduledToClick={
                              packageRelation.rescheduledToAppointmentId &&
                              onJumpToRelatedAppointment
                                ? () =>
                                    onJumpToRelatedAppointment(
                                      packageRelation.rescheduledToAppointmentId!
                                    )
                                : undefined
                            }
                            onCreatedFromClick={
                              packageRelation.createdFromAppointmentId &&
                              onJumpToRelatedAppointment
                                ? () =>
                                    onJumpToRelatedAppointment(
                                      packageRelation.createdFromAppointmentId!
                                    )
                                : undefined
                            }
                          />
                        )}
                        <h3 className="font-normal text-sm text-slate-800 truncate tracking-tight">
                          {/* @ts-ignore */}
                          {getCustomerName(primary)}
                        </h3>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <DealPackageAmountCell pricing={row.pricing} formatMoney={formatMoney} />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-start gap-2 text-[10px] text-slate-600">
                        <Calendar className="h-3 w-3 text-slate-400 flex-shrink-0 mt-0.5" />
                        <div className="flex flex-col gap-0.5">
                          <span className="text-slate-900">{dateRangeLabel}</span>
                          <span>Multiple Time Slots</span>
                        </div>
                      </div>
                      <AppointmentServicesCell
                        leading={
                          singParent ? (
                            <ServiceTypeBadge />
                          ) : multiVisitParent ? (
                            <MultiDayServiceBadge />
                          ) : (
                            <PackageBadge
                              title={row.deal.title || 'Open package overview'}
                              onClick={() =>
                                onSelectDealPackage
                                  ? onSelectDealPackage(row.appointments, primary)
                                  : onSelectAppointment(primary)
                              }
                            />
                          )
                        }
                        displayName={
                          singParent
                            ? getAppointmentServiceDisplayName(
                                getServicesArray((primary as any).services)
                              ) || row.deal.title
                            : row.deal.title
                        }
                      />
                      <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                        {renderPaymentCell(
                          primary,
                          paymentState,
                          payInfo.method,
                          `mobile-pay-pkg-${row.groupKey}`,
                          'text-[9px]'
                        )}
                        <div
                          className="ml-auto"
                          data-row-action="true"
                          onClick={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                        >
                          {multiVisitParent ? (
                            <DealVisitStatusSummary
                              appointments={row.appointments}
                              density="compact"
                              className="items-end"
                            />
                          ) : singParent ? (
                            renderStatusBadgeContent(
                              singStatusApt as AppointmentWithDetails,
                              statusLabel,
                              false,
                              {
                                statusForColor: packageStatus,
                                updating: isUpdatingPackage,
                              }
                            )
                          ) : (
                          <DropdownMenu
                            open={openStatusDropdown === `mobile-pkg-${row.groupKey}`}
                            onOpenChange={(open) => {
                              setOpenStatusDropdown(open ? `mobile-pkg-${row.groupKey}` : null);
                            }}
                            modal={false}
                          >
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className={`h-6 px-2 text-[9px] hover:bg-transparent hover:text-inherit ${
                                  packageStatusLocked ? 'cursor-not-allowed disabled:opacity-100' : ''
                                }`}
                                disabled={packageStatusLocked}
                                data-row-action="true"
                              >
                                {renderStatusBadgeContent(primary, statusLabel, !packageStatusLocked, {
                                  statusForColor: packageStatus,
                                  updating: isUpdatingPackage,
                                })}
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="end"
                              onCloseAutoFocus={(e) => e.preventDefault()}
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              {!packageIsTarget && (
                                <DropdownMenuItem
                                  disabled={packageStatusLocked}
                                  onSelect={(e) => {
                                    e.preventDefault();
                                    if (packageStatusLocked) return;
                                    handlePackageStatusChangeRequest(row.appointments, 'confirmed');
                                  }}
                                  className={packageStatus === 'confirmed' ? 'bg-slate-100' : ''}
                                >
                                  Confirmed
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem
                                disabled={packageStatusLocked || packageIsUpcoming}
                                onSelect={(e) => {
                                  e.preventDefault();
                                  if (packageStatusLocked || packageIsUpcoming) return;
                                  handlePackageStatusChangeRequest(row.appointments, 'completed');
                                }}
                                className={packageStatus === 'completed' ? 'bg-slate-100' : ''}
                              >
                                Completed
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={packageStatusLocked}
                                onSelect={(e) => {
                                  e.preventDefault();
                                  if (packageStatusLocked) return;
                                  handlePackageStatusChangeRequest(row.appointments, 'cancelled');
                                }}
                                className={packageStatus === 'cancelled' ? 'bg-slate-100' : ''}
                              >
                                Cancelled
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                          )}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
                {isMainExpanded
                  ? (singParent
                      ? sortSingExpandVisitsNewestFirst(row.appointments)
                      : row.appointments
                    ).map((visit, visitIdx, visitList) => (
                      <Card
                        key={`m-visit-${visit.id}`}
                        data-appointment-row={visit.id}
                        className={appointmentChildMobileCardClass(
                          visitIdx === visitList.length - 1,
                          visitIdx === 0
                        )}
                        onClick={() => onSelectAppointment(visit)}
                      >
                        <CardContent className="p-2.5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="inline-flex items-center gap-2 min-w-0">
                              <AppointmentChildTreeIndex
                                index={visitIdx}
                                isFirst={visitIdx === 0}
                                isLast={visitIdx === visitList.length - 1}
                                className="mx-0 h-8 w-8 flex-shrink-0"
                              />
                              <span className="font-mono text-[10px] text-slate-600 truncate">
                                {getAppointmentDisplayId(visit as any)}
                              </span>
                            </div>
                            <div
                              data-row-action="true"
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              {(() => {
                                const visitHints = getRescheduleHints(visit as any);
                                const visitIsSource = isRescheduleSourceAppointment(
                                  (visit as any).notes,
                                  visit.status,
                                  visitHints
                                );
                                const visitIsTarget = isRescheduleTargetAppointment(
                                  (visit as any).notes,
                                  visitHints
                                );
                                const visitFinal = ['completed', 'cancelled', 'no_show'].includes(
                                  String(visit.status || '')
                                );
                                const visitUpdating = statusUpdatingId === visit.id;
                                const visitUpcoming = isAppointmentBeforeStart(
                                  visit as AppointmentStartLike
                                );
                                const visitLocked =
                                  visitIsSource || visitFinal || visitUpdating;
                                return (
                                  <DropdownMenu
                                    open={openStatusDropdown === `mobile-visit-${visit.id}`}
                                    onOpenChange={(open) => {
                                      setOpenStatusDropdown(
                                        open ? `mobile-visit-${visit.id}` : null
                                      );
                                    }}
                                    modal={false}
                                  >
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className={`h-6 px-1 text-[9px] hover:bg-transparent hover:text-inherit ${
                                          visitLocked ? 'cursor-not-allowed disabled:opacity-100' : ''
                                        }`}
                                        disabled={visitLocked}
                                        data-row-action="true"
                                      >
                                        {renderStatusBadgeContent(
                                          visit,
                                          getAppointmentStatusLabel(
                                            visit.status,
                                            (visit as any).notes,
                                            visitHints
                                          ),
                                          true,
                                          { compact: true }
                                        )}
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent
                                      align="end"
                                      onCloseAutoFocus={(e) => e.preventDefault()}
                                      onClick={(e) => e.stopPropagation()}
                                      onMouseDown={(e) => e.stopPropagation()}
                                    >
                                      {!visitIsTarget && (
                                        <DropdownMenuItem
                                          disabled={visitLocked}
                                          onSelect={(e) => {
                                            e.preventDefault();
                                            if (visitLocked) return;
                                            handleStatusChangeRequest(visit.id, 'confirmed');
                                          }}
                                          className={
                                            visit.status === 'confirmed' ? 'bg-slate-100' : ''
                                          }
                                        >
                                          Confirmed
                                        </DropdownMenuItem>
                                      )}
                                      <DropdownMenuItem
                                        disabled={visitLocked || visitUpcoming}
                                        onSelect={(e) => {
                                          e.preventDefault();
                                          if (visitLocked || visitUpcoming) return;
                                          handleStatusChangeRequest(visit.id, 'completed');
                                        }}
                                        className={
                                          visit.status === 'completed' ? 'bg-slate-100' : ''
                                        }
                                      >
                                        Completed
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        disabled={visitLocked}
                                        onSelect={(e) => {
                                          e.preventDefault();
                                          if (visitLocked) return;
                                          handleStatusChangeRequest(visit.id, 'cancelled');
                                        }}
                                        className={
                                          visit.status === 'cancelled' ? 'bg-slate-100' : ''
                                        }
                                      >
                                        Cancelled
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        disabled={visitLocked || visitUpcoming}
                                        onSelect={(e) => {
                                          e.preventDefault();
                                          if (visitLocked || visitUpcoming) return;
                                          handleStatusChangeRequest(visit.id, 'no_show');
                                        }}
                                        className={
                                          visit.status === 'no_show' ? 'bg-slate-100' : ''
                                        }
                                      >
                                        Missed
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                );
                              })()}
                            </div>
                          </div>
                          <p className="text-[10px] text-slate-500">
                            {singParent
                              ? format(new Date(visit.appointment_date), 'MMM d')
                              : `Visit ${visitIdx + 1} · ${format(
                                  new Date(visit.appointment_date),
                                  'MMM d'
                                )}`}
                          </p>
                        </CardContent>
                      </Card>
                    ))
                  : null}
                </div>
              );
            }

            if (row.kind === 'deal-visit') {
              return null;
            }

            const appointment = row.appointment;
            const services = getServicesArray((appointment as any).services);
            const timeRange = getTimeRange(appointment);
            const paymentInfo = getPaymentInfo(appointment);
            const { method } = paymentInfo;
            const dbPaymentStatus = (appointment as any).payment_status || null;
            const appointmentStatus = appointment.status || null;
            
            // Derive internal payment state from DB values
            const paymentState = derivePaymentState(appointmentStatus, dbPaymentStatus, method);
            const isSelected = selectedAppointmentId === appointment.id;
            const statusLabel = getAppointmentStatusLabel(
              appointment.status,
              (appointment as any).notes,
              getRescheduleHints(appointment as any)
            );
            const totalAmountUSD = rowAmountUSD(appointment);
            const mobileNotes = (appointment as any).notes as string | null;
            const mobileHints = getRescheduleHints(appointment as any);
            const statusBorderClass = getStatusEdgeBorder(
              appointment.status,
              mobileNotes,
              mobileHints
            );
            const isFinalStatus = ['completed', 'cancelled', 'no_show'].includes(
              (appointment.status as any) || ''
            );
            const mobileIsSource = isRescheduleSourceAppointment(
              mobileNotes,
              appointment.status,
              mobileHints
            );
            const mobileIsTarget = isRescheduleTargetAppointment(mobileNotes, mobileHints);
            const isUpdatingStatus = statusUpdatingId === appointment.id;
            const isUpcomingAppointment = isAppointmentBeforeStart(appointment);
            const mobileRelation = getRescheduleRelationIds(appointment.id, rescheduleLinkMaps);
            const mobileVisitIndex = pagedAppointments.findIndex((a) => a.id === appointment.id);
            const mobilePackageMeta = getOfferPackageRowMeta(
              appointment,
              Math.max(0, mobileVisitIndex)
            );
            const mobileSingExpandKey = `sing:${String((appointment as any).main_id || appointment.id)}`;
            const mobileCanExpandSingle =
              Boolean(getMainReferenceId(appointment as any)) &&
              (isMainSingle(appointment as any) ||
                String(getMainReferenceId(appointment as any) || '').startsWith('SING-'));
            const mobileSingExpanded =
              mobileCanExpandSingle && expandedMainKeys.has(mobileSingExpandKey);

              return (
                <div key={appointment.id} className="space-y-1.5">
                <Card
                data-appointment-row={appointment.id}
                className={`cursor-pointer transition-colors ${statusBorderClass} ${
                  isSelected
                    ? 'bg-[var(--admin-blue-soft)]'
                    : mobileSingExpanded
                      ? APPOINTMENT_PARENT_EXPANDED_CLASS
                      : mobilePackageMeta.packageRole
                        ? 'bg-fuchsia-50/40'
                        : ''
                }`}
                onClick={(e) => {
                  // Don't open detail sheet if clicking on dropdown or its trigger
                  if ((e.target as HTMLElement).closest('[data-row-action="true"]')) {
                    return;
                  }
                  onSelectAppointment(appointment);
                }}
              >
                <CardContent className="p-3">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        {mobileCanExpandSingle ? (
                          <button
                            type="button"
                            data-row-action="true"
                            title={mobileSingExpanded ? 'Hide visit' : 'Show visit'}
                            aria-expanded={mobileSingExpanded}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleMainExpanded(mobileSingExpandKey);
                            }}
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                          >
                            <ChevronDown
                              className={`h-3.5 w-3.5 transition-transform ${
                                mobileSingExpanded ? 'rotate-0' : '-rotate-90'
                              }`}
                              aria-hidden
                            />
                          </button>
                        ) : null}
                        {isUpdatingStatus ? (
                          <div className="flex items-center gap-1.5">
                            <Loader2 className="h-3 w-3 animate-spin text-slate-500" />
                            <span className="text-[9px] text-slate-500">Updating…</span>
                          </div>
                        ) : (
                          <Badge className={`${getStatusColor(appointment.status, (appointment as any).notes, getRescheduleHints(appointment as any))} inline-flex items-center gap-1 text-[10px] px-2 py-0.5 font-medium`}>
                            {statusLabel}
                          </Badge>
                        )}
                        <span className="text-[10px] text-slate-500">
                          #{appointmentSerialById.get(appointment.id) ?? startIndex + index + 1}
                        </span>
                        <span className="text-[9px] text-slate-400 font-mono">
                          {getMainOrAppointmentDisplayId(appointment as any)}
                        </span>
                        <BookingSourceBadge source={(appointment as any).booking_source} />
                      </div>
                      {mobilePackageMeta.visitLabel ? (
                        <p className="text-[9px] leading-tight text-slate-400 mb-0.5">
                          {mobilePackageMeta.visitLabel}
                        </p>
                      ) : null}
                      <AppointmentBranchLabel
                        name={getBranchName(appointment)}
                        className="mb-0.5 max-w-[14rem]"
                      />
                      {(mobileRelation.rescheduledToId || mobileRelation.createdFromId) && (
                        <RescheduleRelationLabel
                          rescheduledToId={mobileRelation.rescheduledToId}
                          createdFromId={mobileRelation.createdFromId}
                          onRescheduledToClick={
                            mobileRelation.rescheduledToAppointmentId && onJumpToRelatedAppointment
                              ? () => onJumpToRelatedAppointment(mobileRelation.rescheduledToAppointmentId!)
                              : undefined
                          }
                          onCreatedFromClick={
                            mobileRelation.createdFromAppointmentId && onJumpToRelatedAppointment
                              ? () => onJumpToRelatedAppointment(mobileRelation.createdFromAppointmentId!)
                              : undefined
                          }
                        />
                      )}
                      <h3 className="font-normal text-sm text-slate-800 truncate tracking-tight">
                        {/* @ts-ignore - getCustomerName is hoisted */}
                        {getCustomerName(appointment)}
                      </h3>
                    </div>
                    <div className="text-right flex-shrink-0">
                      {(() => {
                        const badges = getPaymentAmountBadges(
                          appointment as any,
                          paymentMap,
                          rescheduleMaps,
                          rescheduledToMeta
                        );
                        if (paymentBadgesNeedStack(badges)) {
                          return (
                            <PaymentAmountBadges
                              badges={badges}
                              formatMoney={(usd) => formatCurrency(convertFromUSD(usd))}
                            />
                          );
                        }
                        return (
                          <>
                            <OfferAwareAppointmentAmountCell
                              appointment={appointment as any}
                              amountUSD={totalAmountUSD}
                              formatMoney={formatMoney}
                              className="items-end"
                            />
                            {mobileIsTarget && rescheduleFeeMap[appointment.id] !== undefined && (
                              <Badge className="bg-green-100 text-green-700 border border-green-200 text-[9px] px-1 py-0 mt-0.5 font-medium">
                                +{formatCurrency(convertFromUSD(rescheduleFeeMap[appointment.id]))} Fee
                              </Badge>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-[10px] text-slate-600">
                      <Calendar className="h-3 w-3 text-slate-400 flex-shrink-0" />
                      <span>{format(new Date(appointment.appointment_date), 'MMM d, yyyy')}</span>
                      <span className="text-slate-400">•</span>
                      <span>
                        {timeRange.label ||
                          (timeRange.end ? `${timeRange.start} - ${timeRange.end}` : timeRange.start)}
                      </span>
                    </div>

                    <AppointmentServicesCell
                      leading={
                        mobilePackageMeta.isPackage ? (
                          <PackageBadge
                            title={mobilePackageMeta.offerTitle || 'Open package overview'}
                            onClick={() => openOfferPackageOverview(appointment)}
                          />
                        ) : mobilePackageMeta.isMultiDay ? (
                          <MultiDayServiceBadge />
                        ) : (
                          <ServiceTypeBadge />
                        )
                      }
                      displayName={
                        mobilePackageMeta.isPackage ? mobilePackageMeta.offerTitle : undefined
                      }
                      services={services}
                      getServiceLabel={(service, index) =>
                        getPerServiceLabel(appointment, service, index, professionals)
                      }
                    />

                    <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                      {renderPaymentCell(
                        appointment,
                        paymentState,
                        method,
                        `mobile-pay-${appointment.id}`,
                        'text-[9px]'
                      )}
                      <DropdownMenu 
                        open={openStatusDropdown === `mobile-${appointment.id}`}
                        onOpenChange={(open) => {
                          if (open) {
                            setOpenStatusDropdown(`mobile-${appointment.id}`);
                          } else {
                            setOpenStatusDropdown(null);
                          }
                        }}
                        modal={false}
                      >
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className={`h-6 px-2 text-[9px] ml-auto ${
                              mobileIsSource || isFinalStatus || isUpdatingStatus
                                ? 'cursor-not-allowed disabled:opacity-100'
                                : ''
                            }`}
                            disabled={mobileIsSource || isFinalStatus || isUpdatingStatus}
                            onClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                            }}
                            onMouseDown={(e) => {
                              e.stopPropagation();
                            }}
                            data-row-action="true"
                          >
                            {isUpdatingStatus ? (
                              <>
                                <Loader2 className="h-2.5 w-2.5 animate-spin mr-1" />
                                Updating…
                              </>
                            ) : (
                              <>
                                Change Status
                                {!(mobileIsSource || isFinalStatus) && (
                                  <ChevronDown className="h-2.5 w-2.5 ml-1" />
                                )}
                              </>
                            )}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent 
                          align="end" 
                          onCloseAutoFocus={(e) => e.preventDefault()}
                          onClick={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                        >
                          {!mobileIsTarget && (
                            <DropdownMenuItem
                              disabled={mobileIsSource || isFinalStatus || isUpdatingStatus}
                              onSelect={(e) => {
                                e.preventDefault();
                                if (mobileIsSource || isFinalStatus || isUpdatingStatus) return;
                                handleStatusChangeRequest(appointment.id, 'confirmed');
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className={appointment.status === 'confirmed' ? 'bg-slate-100' : ''}
                            >
                              Confirmed
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            disabled={
                              mobileIsSource ||
                              isFinalStatus ||
                              isUpdatingStatus ||
                              isUpcomingAppointment
                            }
                            onSelect={(e) => {
                              e.preventDefault();
                              if (
                                mobileIsSource ||
                                isFinalStatus ||
                                isUpdatingStatus ||
                                isUpcomingAppointment
                              )
                                return;
                              handleStatusChangeRequest(appointment.id, 'completed');
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className={appointment.status === 'completed' ? 'bg-slate-100' : ''}
                          >
                            Completed
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={mobileIsSource || isFinalStatus || isUpdatingStatus}
                            onSelect={(e) => {
                              e.preventDefault();
                              if (mobileIsSource || isFinalStatus || isUpdatingStatus) return;
                              handleStatusChangeRequest(appointment.id, 'cancelled');
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className={appointment.status === 'cancelled' ? 'bg-slate-100' : ''}
                          >
                            Cancelled
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={
                              mobileIsSource ||
                              isFinalStatus ||
                              isUpdatingStatus ||
                              isUpcomingAppointment
                            }
                            onSelect={(e) => {
                              e.preventDefault();
                              if (
                                mobileIsSource ||
                                isFinalStatus ||
                                isUpdatingStatus ||
                                isUpcomingAppointment
                              )
                                return;
                              handleStatusChangeRequest(appointment.id, 'no_show');
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className={appointment.status === 'no_show' ? 'bg-slate-100' : ''}
                          >
                            Missed
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </CardContent>
              </Card>
              {mobileSingExpanded ? (
                <Card
                  data-appointment-row={appointment.id}
                  className={appointmentChildMobileCardClass(true, true)}
                  onClick={() => onSelectAppointment(appointment)}
                >
                  <CardContent className="p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-2 min-w-0">
                        <AppointmentChildTreeIndex
                          index={0}
                          isFirst
                          isLast
                          className="mx-0 h-8 w-8 flex-shrink-0"
                        />
                        <span className="font-mono text-[10px] text-slate-600 truncate">
                          {getAppointmentDisplayId(appointment as any)}
                        </span>
                      </div>
                      <Badge
                        className={`${getStatusColor(
                          appointment.status,
                          mobileNotes,
                          mobileHints
                        )} text-[9px]`}
                      >
                        {statusLabel}
                      </Badge>
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Visit 1 of 1 ·{' '}
                      {format(new Date(appointment.appointment_date), 'MMM d')}
                    </p>
                  </CardContent>
                </Card>
              ) : null}
              </div>
            );
          })}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block w-full overflow-x-hidden font-sans antialiased">
          <Table
            containerClassName="!overflow-x-hidden !overflow-y-visible"
            className="w-full table-fixed border-collapse text-[13px] text-slate-800 [&_th]:align-middle [&_td]:align-middle [&_td]:h-full"
          >
            <TableHeader>
              <TableRow className="h-12 bg-slate-50/90 hover:bg-slate-50/90">
                <TableHead className="w-[3.5%] text-center align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 px-3 py-3.5 border-b border-slate-200/90">
                  #
                </TableHead>
                <TableHead className="w-[15%] text-center align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 px-4 py-3.5 border-b border-slate-200/90">
                  <button
                    type="button"
                    onClick={() => handleSort('appointmentId')}
                    className="inline-flex items-center justify-center gap-1.5 text-slate-400 hover:text-slate-600 transition-colors w-full"
                  >
                    <span>Appointment</span>
                    <SortIndicator column="appointmentId" />
                  </button>
                </TableHead>
                <TableHead className="w-[13%] text-center align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 px-4 py-3.5 border-b border-slate-200/90">
                  <button
                    type="button"
                    onClick={() => handleSort('date')}
                    className="inline-flex items-center justify-center gap-1.5 text-slate-400 hover:text-slate-600 transition-colors w-full"
                  >
                    <span>Date &amp; Time</span>
                    <SortIndicator column="date" />
                  </button>
                </TableHead>
                <TableHead className="w-[13%] text-left align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 px-4 py-3.5 border-b border-slate-200/90">
                  <button
                    type="button"
                    onClick={() => handleSort('customer')}
                    className="inline-flex items-center justify-start gap-1.5 text-slate-400 hover:text-slate-600 transition-colors w-full"
                  >
                    <span>Customer</span>
                    <SortIndicator column="customer" />
                  </button>
                </TableHead>
                <TableHead className="w-[15%] text-center align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 px-4 py-3.5 border-b border-slate-200/90">
                  <button
                    type="button"
                    onClick={() => handleSort('services')}
                    className="inline-flex items-center justify-center gap-1.5 text-slate-400 hover:text-slate-600 transition-colors w-full"
                  >
                    <span className="hidden xl:inline">Service / Package</span>
                    <span className="xl:hidden">Service</span>
                    <SortIndicator column="services" />
                  </button>
                </TableHead>
                <TableHead className="w-[10%] text-center align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 px-4 py-3.5 border-b border-slate-200/90">
                  <button
                    type="button"
                    onClick={() => handleSort('amount')}
                    className="inline-flex items-center justify-center gap-1.5 text-slate-400 hover:text-slate-600 transition-colors w-full"
                  >
                    <span>Amount</span>
                    <SortIndicator column="amount" />
                  </button>
                </TableHead>
                <TableHead className="w-[11%] text-center align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 px-4 py-3.5 border-b border-slate-200/90">
                  <button
                    type="button"
                    onClick={() => handleSort('paymentStatus')}
                    className="inline-flex items-center justify-center gap-1.5 text-slate-400 hover:text-slate-600 transition-colors w-full"
                  >
                    <span>Payment</span>
                    <SortIndicator column="paymentStatus" />
                  </button>
                </TableHead>
                <TableHead className="w-[11%] text-center align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 px-4 py-3.5 border-b border-slate-200/90">
                  <button
                    type="button"
                    onClick={() => handleSort('status')}
                    className="inline-flex items-center justify-center gap-1.5 text-slate-400 hover:text-slate-600 transition-colors w-full"
                  >
                    <span>Status</span>
                    <SortIndicator column="status" />
                  </button>
                </TableHead>
                <TableHead className="w-[11%] text-center align-middle text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 px-3 py-3.5 border-b border-slate-200/90">
                  Branch
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedDisplayRows.map((row, index) => {
              const formatMoney = (usd: number) => formatCurrency(convertFromUSD(usd));

              if (row.kind === 'deal-parent') {
                const primary = row.primary;
                const charged =
                  row.appointments.find((a) => a.id === row.pricing.chargedAppointmentId) || primary;
                const payInfo = getPaymentInfo(charged);
                const paymentState = derivePaymentState(
                  charged.status,
                  (charged as any).payment_status || null,
                  payInfo.method
                );
                const services = getServicesArray((primary as any).services);
                const dateRangeLabel =
                  getDealDateRangeLabel(row.appointments) ||
                  format(new Date(primary.appointment_date), 'MMM d');
                const displayId = getMainOrAppointmentDisplayId(primary as any);
                const multiVisitParent =
                  isMainMultiVisit(primary as any) ||
                  (row.deal?.title === 'Multi-visit' &&
                    !isMainPackage(primary as any) &&
                    !isMainSingle(primary as any));
                const singParent =
                  isMainSingle(primary as any) || row.deal?.title === 'Single';
                const singStatusApt =
                  (singParent
                    ? pickSingChainStatusAppointment(row.appointments, primary)
                    : null) || primary;
                const packageStatus = singParent
                  ? String(singStatusApt.status || 'confirmed')
                  : getUnifiedPackageStatus(row.appointments);
                const statusLabel = singParent
                  ? getAppointmentStatusLabel(
                      singStatusApt.status,
                      (singStatusApt as any).notes,
                      getRescheduleHints(singStatusApt as any)
                    )
                  : getAppointmentStatusLabel(packageStatus, null);
                const mainLabel =
                  getMainBookingLabel(primary as any) ||
                  (singParent
                    ? 'Single'
                    : multiVisitParent
                      ? 'Multi-visit'
                      : 'Package');
                const isMainExpanded = expandedMainKeys.has(row.groupKey);
                const statusBorderClass = singParent
                  ? getStatusEdgeBorder(
                      packageStatus,
                      (singStatusApt as any).notes,
                      getRescheduleHints(singStatusApt as any)
                    )
                  : getStatusEdgeBorder(packageStatus);
                const isSelected = selectedAppointmentId === primary.id;
                const packageIsFinal = isPackageStatusFinal(row.appointments);
                const packageIsSource = packageHasRescheduleSource(row.appointments);
                const packageIsTarget = packageHasRescheduleTarget(row.appointments);
                const packageRelation = getPackageRescheduleRelationIds(
                  row.appointments,
                  rescheduleLinkMaps
                );
                const isUpdatingPackage =
                  statusUpdatingId === primary.id ||
                  row.appointments.some((a) => a.id === statusUpdatingId);
                const packageStatusLocked =
                  multiVisitParent ||
                  singParent ||
                  packageIsFinal ||
                  packageIsSource ||
                  isUpdatingPackage ||
                  !onPackageStatusChange;
                const packageIsUpcoming = isPackageBeforeStart(row.appointments);

                return (
                  <>
                  <TableRow
                    key={`deal-parent-${row.groupKey}`}
                    data-appointment-row={primary.id}
                    className={`h-auto cursor-pointer transition-colors duration-150 ${
                      isSelected
                        ? 'bg-[var(--admin-blue-soft)]/60'
                        : isMainExpanded
                          ? `${APPOINTMENT_PARENT_EXPANDED_CLASS} hover:bg-[var(--admin-blue-soft)]/55`
                          : 'bg-white hover:bg-slate-50/80'
                    }${isMainExpanded ? ' border-b-0 [&>td]:border-b-0' : ''}`}
                    onClick={() =>
                      onSelectDealPackage
                        ? onSelectDealPackage(row.appointments, primary)
                        : onSelectAppointment(primary)
                    }
                  >
                    <TableCell
                      className={`text-center align-middle text-[12px] text-slate-400 tabular-nums px-3 py-5 border-b border-slate-100 ${statusBorderClass}`}
                    >
                      {appointmentSerialById.get(primary.id) ?? startIndex + index + 1}
                    </TableCell>
                    <TableCell className="relative text-center align-middle px-4 py-5 overflow-hidden border-b border-slate-100">
                      <div className="inline-flex items-center justify-center gap-2 max-w-full">
                        <button
                          type="button"
                          data-row-action="true"
                          title={isMainExpanded ? 'Hide visits' : 'Show visits'}
                          aria-expanded={isMainExpanded}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            toggleMainExpanded(row.groupKey);
                          }}
                          onMouseDown={(e) => e.stopPropagation()}
                          className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${
                              isMainExpanded ? 'rotate-0' : '-rotate-90'
                            }`}
                            aria-hidden
                          />
                        </button>
                        <AppointmentIdWithRescheduleLink
                          className="items-center text-center"
                          displayId={displayId}
                          fallbackId={primary.id}
                          pairRole={null}
                          rescheduledToId={packageRelation.rescheduledToId}
                          createdFromId={packageRelation.createdFromId}
                          onRescheduledToClick={
                            packageRelation.rescheduledToAppointmentId && onJumpToRelatedAppointment
                              ? () =>
                                  onJumpToRelatedAppointment(
                                    packageRelation.rescheduledToAppointmentId!
                                  )
                              : undefined
                          }
                          onCreatedFromClick={
                            packageRelation.createdFromAppointmentId && onJumpToRelatedAppointment
                              ? () =>
                                  onJumpToRelatedAppointment(
                                    packageRelation.createdFromAppointmentId!
                                  )
                              : undefined
                          }
                          visitLabel={
                            singParent
                              ? mainLabel
                              : `${mainLabel} · ${row.appointments.length} visits`
                          }
                          inlineBadge={
                            <BookingSourceBadge
                              source={(primary as any).booking_source}
                              showIcon
                            />
                          }
                        />
                      </div>
                    </TableCell>
                    <TableCell className="text-center align-middle px-4 py-5 border-b border-slate-100">
                      <div className="inline-flex flex-col items-center justify-center gap-1.5 min-w-0">
                        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-900 tracking-tight break-words">
                          <CalendarDays className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" aria-hidden />
                          {dateRangeLabel}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-normal text-slate-500 tracking-tight break-words">
                          <Clock3 className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" aria-hidden />
                          Multiple time slots
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-left align-middle px-4 py-5 border-b border-slate-100">
                      <div className="flex w-full min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[12px] font-semibold text-[var(--admin-blue-strong)] ring-1 ring-[var(--admin-blue)]/10">
                          {(getCustomerName(primary) || '?').trim().charAt(0).toUpperCase() || '?'}
                        </span>
                        <span className="min-w-0 truncate font-semibold text-slate-900 text-[13px] leading-snug tracking-tight text-left">
                          {getCustomerName(primary)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-center align-middle px-4 py-5 border-b border-slate-100">
                      <AppointmentServicesCell
                        className="items-center text-center"
                        leading={
                          singParent ? (
                            <ServiceTypeBadge />
                          ) : multiVisitParent ? (
                            <MultiDayServiceBadge />
                          ) : (
                            <PackageBadge
                              title={row.deal.title || 'Open package overview'}
                              onClick={() =>
                                onSelectDealPackage
                                  ? onSelectDealPackage(row.appointments, primary)
                                  : onSelectAppointment(primary)
                              }
                            />
                          )
                        }
                        displayName={
                          singParent
                            ? getAppointmentServiceDisplayName(
                                getServicesArray((primary as any).services)
                              ) || row.deal.title
                            : row.deal.title
                        }
                      />
                    </TableCell>
                    <TableCell className="text-center align-middle px-4 py-5 border-b border-slate-100">
                      <div className="inline-flex w-full items-center justify-center">
                        <DealPackageAmountCell className="items-center text-center" pricing={row.pricing} formatMoney={formatMoney} />
                      </div>
                    </TableCell>
                    <TableCell
                      className="text-center align-middle px-4 py-5 border-b border-slate-100"
                      data-row-action="true"
                      onClick={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-center">
                        {renderPaymentCell(
                          primary,
                          paymentState,
                          payInfo.method,
                          `desktop-pay-pkg-${row.groupKey}`
                        )}
                      </div>
                    </TableCell>
                    <TableCell
                      className="text-center align-middle px-4 py-5 border-b border-slate-100"
                      data-row-action="true"
                      onClick={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-col items-center justify-center gap-1">
                      {multiVisitParent ? (
                        <DealVisitStatusSummary appointments={row.appointments} />
                      ) : singParent ? (
                        renderStatusBadgeContent(
                          singStatusApt as AppointmentWithDetails,
                          statusLabel,
                          false,
                          {
                            statusForColor: packageStatus,
                            updating: isUpdatingPackage,
                          }
                        )
                      ) : (
                      <DropdownMenu
                        open={openStatusDropdown === `desktop-pkg-${row.groupKey}`}
                        onOpenChange={(open) => {
                          setOpenStatusDropdown(open ? `desktop-pkg-${row.groupKey}` : null);
                        }}
                        modal={false}
                      >
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            className={`h-auto p-0 hover:bg-transparent hover:text-inherit focus-visible:ring-0 focus-visible:ring-offset-0 ${
                              packageStatusLocked ? 'cursor-not-allowed disabled:opacity-100' : ''
                            }`}
                            disabled={packageStatusLocked}
                            onClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            data-row-action="true"
                          >
                            {renderStatusBadgeContent(
                              primary,
                              statusLabel,
                              !packageStatusLocked,
                              {
                                statusForColor: packageStatus,
                                updating: isUpdatingPackage,
                              }
                            )}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          onCloseAutoFocus={(e) => e.preventDefault()}
                          onClick={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                        >
                          {!packageIsTarget && (
                            <DropdownMenuItem
                              disabled={packageStatusLocked}
                              onSelect={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (packageStatusLocked) return;
                                handlePackageStatusChangeRequest(row.appointments, 'confirmed');
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className={packageStatus === 'confirmed' ? 'bg-slate-100' : ''}
                            >
                              Confirmed
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            disabled={packageStatusLocked || packageIsUpcoming}
                            onSelect={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (packageStatusLocked || packageIsUpcoming) return;
                              handlePackageStatusChangeRequest(row.appointments, 'completed');
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className={packageStatus === 'completed' ? 'bg-slate-100' : ''}
                          >
                            Completed
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={packageStatusLocked}
                            onSelect={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (packageStatusLocked) return;
                              handlePackageStatusChangeRequest(row.appointments, 'cancelled');
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className={packageStatus === 'cancelled' ? 'bg-slate-100' : ''}
                          >
                            Cancelled
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      )}
                      </div>
                    </TableCell>
                    <TableCell className="text-center align-middle px-3 py-5 border-b border-slate-100">
                      <div className="inline-flex w-full items-center justify-center">
                        <AppointmentBranchLabel
                          name={getBranchName(primary)}
                          density="table"
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                  {isMainExpanded ? (
                    <>
                      <AppointmentChildSpacerRow
                        key={`deal-child-gap-top-${row.groupKey}`}
                      />
                      {(singParent
                        ? sortSingExpandVisitsNewestFirst(row.appointments)
                        : row.appointments
                      ).map((visit, visitIdx, visitList) => {
                        const visitTime = getTimeRange(visit);
                        const visitStatusLabel = getAppointmentStatusLabel(
                          visit.status,
                          (visit as any).notes,
                          getRescheduleHints(visit as any)
                        );
                        const visitSelected = selectedAppointmentId === visit.id;
                        const nestPos = getAppointmentChildNestPosition(
                          visitIdx,
                          visitList.length
                        );
                        const childLead = appointmentChildCellClass(
                          'lead',
                          visitSelected,
                          nestPos
                        );
                        const childMid = appointmentChildCellClass(
                          'mid',
                          visitSelected,
                          nestPos
                        );
                        const childEnd = appointmentChildCellClass(
                          'end',
                          visitSelected,
                          nestPos
                        );
                        return (
                          <TableRow
                            key={`deal-visit-${row.groupKey}-${visit.id}`}
                            data-appointment-row={visit.id}
                            className={APPOINTMENT_CHILD_ROW_CLASS}
                            onClick={() => onSelectAppointment(visit)}
                          >
                            {visitIdx === 0 ? (
                              <TableCell
                                rowSpan={visitList.length}
                                className="relative bg-transparent p-0 align-top"
                              >
                                {/* Continuous tree for the whole child group (one cell, no cuts) */}
                                <AppointmentChildTreeRail count={visitList.length} />
                                <div className="min-h-[4.25rem]" aria-hidden />
                              </TableCell>
                            ) : null}
                            <TableCell className={`text-center align-middle px-3 ${childLead}`}>
                              <AppointmentChildIdStack
                                visitLabel={
                                  singParent ? 'Visit' : `Visit ${visitIdx + 1}`
                                }
                                displayId={getAppointmentDisplayId(visit as any)}
                              />
                            </TableCell>
                            <TableCell className={`text-center align-middle px-3 ${childMid}`}>
                              <div className="inline-flex flex-col items-center gap-0.5 text-xs text-slate-600">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                  <CalendarDays className="h-3 w-3 text-slate-400" aria-hidden />
                                  {format(new Date(visit.appointment_date), 'EEE, MMM d')}
                                </span>
                                <span className="inline-flex items-center gap-1.5 text-slate-400">
                                  <Clock3 className="h-3 w-3 text-slate-400" aria-hidden />
                                  {visitTime.label ||
                                    (visitTime.end
                                      ? `${visitTime.start} – ${visitTime.end}`
                                      : visitTime.start)}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell className={`text-center align-middle px-3 text-xs text-slate-400 ${childMid}`}>
                              —
                            </TableCell>
                            <TableCell className={`text-center align-middle px-3 ${childMid}`}>
                              <AppointmentServicesCell
                                className="items-center text-center"
                                leading={<ServiceTypeBadge />}
                                services={getServicesArray((visit as any).services)}
                                getServiceLabel={(service, sIdx) =>
                                  getPerServiceLabel(visit, service, sIdx, professionals)
                                }
                              />
                            </TableCell>
                            <TableCell className={`text-center align-middle px-3 ${childMid}`}>
                              <div className="inline-flex flex-col items-center gap-0.5">
                                <span className="text-[13px] font-bold text-slate-900 tabular-nums">
                                  {formatMoney(
                                    getAppointmentVisitAmountUSD(visit as any, {
                                      ...salonTaxOptions,
                                      offerDiscountPercent:
                                        row.deal?.discountPercent ??
                                        getDealVisitInfo(visit as any, dealContext)
                                          ?.discountPercent ??
                                        null,
                                    })
                                  )}
                                </span>
                                <span className="text-[10px] text-slate-400">Visit share</span>
                              </div>
                            </TableCell>
                            <TableCell
                              className={`text-center align-middle px-3 ${childMid}`}
                              data-row-action="true"
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-center justify-center">
                                {renderPaymentCell(
                                  visit,
                                  derivePaymentState(
                                    visit.status,
                                    (visit as any).payment_status || null,
                                    getPaymentInfo(visit).method
                                  ),
                                  getPaymentInfo(visit).method,
                                  `desktop-pay-visit-${visit.id}`
                                )}
                              </div>
                            </TableCell>
                            <TableCell
                              className={`text-center align-middle px-3 ${childMid}`}
                              data-row-action="true"
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-center justify-center">
                                {(() => {
                                  const visitHints = getRescheduleHints(visit as any);
                                  const visitIsSource = isRescheduleSourceAppointment(
                                    (visit as any).notes,
                                    visit.status,
                                    visitHints
                                  );
                                  const visitIsTarget = isRescheduleTargetAppointment(
                                    (visit as any).notes,
                                    visitHints
                                  );
                                  const visitFinal = [
                                    'completed',
                                    'cancelled',
                                    'no_show',
                                  ].includes(String(visit.status || ''));
                                  const visitUpdating = statusUpdatingId === visit.id;
                                  const visitUpcoming = isAppointmentBeforeStart(
                                    visit as AppointmentStartLike
                                  );
                                  const visitLocked =
                                    visitIsSource || visitFinal || visitUpdating;
                                  return (
                                    <DropdownMenu
                                      open={openStatusDropdown === `desktop-visit-${visit.id}`}
                                      onOpenChange={(open) => {
                                        setOpenStatusDropdown(
                                          open ? `desktop-visit-${visit.id}` : null
                                        );
                                      }}
                                      modal={false}
                                    >
                                      <DropdownMenuTrigger asChild>
                                        <Button
                                          variant="ghost"
                                          className={`h-auto p-0 hover:bg-transparent hover:text-inherit focus-visible:ring-0 focus-visible:ring-offset-0 ${
                                            visitLocked ? 'cursor-not-allowed disabled:opacity-100' : ''
                                          }`}
                                          disabled={visitLocked}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                          }}
                                          onMouseDown={(e) => e.stopPropagation()}
                                          data-row-action="true"
                                        >
                                          {renderStatusBadgeContent(
                                            visit,
                                            visitStatusLabel,
                                            true,
                                            { compact: true }
                                          )}
                                        </Button>
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent
                                        align="end"
                                        onCloseAutoFocus={(e) => e.preventDefault()}
                                        onClick={(e) => e.stopPropagation()}
                                        onMouseDown={(e) => e.stopPropagation()}
                                      >
                                        {!visitIsTarget && (
                                          <DropdownMenuItem
                                            disabled={visitLocked}
                                            onSelect={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              if (visitLocked) return;
                                              handleStatusChangeRequest(visit.id, 'confirmed');
                                            }}
                                            onClick={(e) => e.stopPropagation()}
                                            className={
                                              visit.status === 'confirmed' ? 'bg-slate-100' : ''
                                            }
                                          >
                                            Confirmed
                                          </DropdownMenuItem>
                                        )}
                                        <DropdownMenuItem
                                          disabled={visitLocked || visitUpcoming}
                                          onSelect={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (visitLocked || visitUpcoming) return;
                                            handleStatusChangeRequest(visit.id, 'completed');
                                          }}
                                          onClick={(e) => e.stopPropagation()}
                                          className={
                                            visit.status === 'completed' ? 'bg-slate-100' : ''
                                          }
                                        >
                                          Completed
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          disabled={visitLocked}
                                          onSelect={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (visitLocked) return;
                                            handleStatusChangeRequest(visit.id, 'cancelled');
                                          }}
                                          onClick={(e) => e.stopPropagation()}
                                          className={
                                            visit.status === 'cancelled' ? 'bg-slate-100' : ''
                                          }
                                        >
                                          Cancelled
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          disabled={visitLocked || visitUpcoming}
                                          onSelect={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (visitLocked || visitUpcoming) return;
                                            handleStatusChangeRequest(visit.id, 'no_show');
                                          }}
                                          onClick={(e) => e.stopPropagation()}
                                          className={
                                            visit.status === 'no_show' ? 'bg-slate-100' : ''
                                          }
                                        >
                                          Missed
                                        </DropdownMenuItem>
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  );
                                })()}
                              </div>
                            </TableCell>
                            <TableCell className={`text-center align-middle pl-3 ${childEnd}`}>
                              <div className="inline-flex w-full items-center justify-center">
                                <AppointmentBranchLabel
                                  name={getBranchName(visit)}
                                  density="table"
                                />
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      <AppointmentChildSpacerRow
                        key={`deal-child-gap-bottom-${row.groupKey}`}
                      />
                    </>
                  ) : null}
                  </>
                );
              }

              if (row.kind === 'deal-visit') {
                return null;
              }

              const appointment = row.appointment;
              const services = getServicesArray((appointment as any).services);
              const timeRange = getTimeRange(appointment);
              const paymentInfo = getPaymentInfo(appointment);
              const { method } = paymentInfo;
              // Derive internal payment state from DB values
              const dbPaymentStatus = (appointment as any).payment_status || null;
              const appointmentStatus = appointment.status || null;
              const paymentState = derivePaymentState(appointmentStatus, dbPaymentStatus, method);
              
              const isFinalStatus = ['completed', 'cancelled', 'no_show'].includes(
                (appointment.status as any) || ''
              );
              
              const isSelected = selectedAppointmentId === appointment.id;
              const statusLabel = getAppointmentStatusLabel(
                appointment.status,
                (appointment as any).notes,
                getRescheduleHints(appointment as any)
              );
              const desktopNotes = (appointment as any).notes as string | null;
              const desktopHints = getRescheduleHints(appointment as any);
              const desktopIsSource = isRescheduleSourceAppointment(
                desktopNotes,
                appointment.status,
                desktopHints
              );
              const desktopIsTarget = isRescheduleTargetAppointment(desktopNotes, desktopHints);
              const isUpdatingStatus = statusUpdatingId === appointment.id;
              const isUpcomingAppointment = isAppointmentBeforeStart(appointment);
              const visitIndex = pagedAppointments.findIndex((a) => a.id === appointment.id);
              const pairRole = getReschedulePairRole(pagedAppointments, Math.max(0, visitIndex), rescheduleLinkMaps);
              const relation = getRescheduleRelationIds(appointment.id, rescheduleLinkMaps);
              // Prefer SING-/BUN- parent booking id on the list row; children keep APT under expand.
              const displayId = getMainOrAppointmentDisplayId(appointment as any);
              const singExpandKey = `sing:${String((appointment as any).main_id || appointment.id)}`;
              const canExpandSingle =
                Boolean(getMainReferenceId(appointment as any)) &&
                (isMainSingle(appointment as any) ||
                  String(getMainReferenceId(appointment as any) || '').startsWith('SING-'));
              const isSingExpanded = canExpandSingle && expandedMainKeys.has(singExpandKey);
              const desktopPackageMeta = getOfferPackageRowMeta(
                appointment,
                Math.max(0, visitIndex)
              );
              const packageRole = desktopPackageMeta.packageRole;
              const rowClasses = `h-auto cursor-pointer transition-colors duration-150 ${
                isSelected
                  ? 'bg-[var(--admin-blue-soft)]/60'
                  : isSingExpanded
                    ? `${APPOINTMENT_PARENT_EXPANDED_CLASS} hover:bg-[var(--admin-blue-soft)]/55`
                    : packageRole
                      ? 'bg-fuchsia-50/35 hover:bg-fuchsia-50/50'
                      : 'bg-white hover:bg-slate-50/80'
              }`;
              
              // Offer packages: ledger (package charge / Included). Else visit amount.
              const totalAmountUSD = rowAmountUSD(appointment);

              const handleRowClick = (event: React.MouseEvent<HTMLTableRowElement>) => {
                if ((event.target as HTMLElement).closest('[data-row-action="true"]')) {
                  return;
                }
                onSelectAppointment(appointment);
              };

              const statusBorderClass = getStatusEdgeBorder(
                appointment.status,
                desktopNotes,
                desktopHints
              );

              return (
                <>
                <TableRow
                  key={appointment.id}
                  data-appointment-row={appointment.id}
                  onClick={handleRowClick}
                  className={`${rowClasses} ${
                    isSingExpanded
                      ? 'border-b-0 [&>td]:border-b-0'
                      : pairRole === 'start' || pairRole === 'middle'
                        ? 'border-b-[var(--admin-border)]'
                        : packageRole === 'start' || packageRole === 'middle'
                          ? 'border-b-fuchsia-100'
                          : ''
                  }`}
                >
                  <TableCell
                    className={`text-center align-middle text-[12px] text-slate-400 tabular-nums px-3 py-5 border-b border-slate-100 ${statusBorderClass}`}
                  >
                    {appointmentSerialById.get(appointment.id) ?? startIndex + index + 1}
                  </TableCell>
                  <TableCell className="relative text-center align-middle px-4 py-5 overflow-hidden border-b border-slate-100">
                    {pairRole ? (
                      <RescheduleConnector role={pairRole} />
                    ) : (
                      <PackageConnector role={packageRole} />
                    )}
                    <div className="inline-flex items-center justify-center gap-2 max-w-full">
                      {canExpandSingle ? (
                        <button
                          type="button"
                          data-row-action="true"
                          title={isSingExpanded ? 'Hide visit' : 'Show visit'}
                          aria-expanded={isSingExpanded}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            toggleMainExpanded(singExpandKey);
                          }}
                          onMouseDown={(e) => e.stopPropagation()}
                          className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${
                              isSingExpanded ? 'rotate-0' : '-rotate-90'
                            }`}
                            aria-hidden
                          />
                        </button>
                      ) : null}
                    <AppointmentIdWithRescheduleLink
                      className="items-center text-center"
                      displayId={displayId}
                      fallbackId={appointment.id}
                      pairRole={pairRole}
                      packagePairRole={packageRole}
                      visitLabel={
                        canExpandSingle ? 'Single' : desktopPackageMeta.visitLabel
                      }
                      rescheduledToId={relation.rescheduledToId}
                      createdFromId={relation.createdFromId}
                      onRescheduledToClick={
                        relation.rescheduledToAppointmentId && onJumpToRelatedAppointment
                          ? () => onJumpToRelatedAppointment(relation.rescheduledToAppointmentId!)
                          : undefined
                      }
                      onCreatedFromClick={
                        relation.createdFromAppointmentId && onJumpToRelatedAppointment
                          ? () => onJumpToRelatedAppointment(relation.createdFromAppointmentId!)
                          : undefined
                      }
                      packageSiblingIds={
                        desktopPackageMeta.isPackage &&
                        desktopPackageMeta.packageSiblings.length > 0
                          ? desktopPackageMeta.packageSiblings.map((s: any) => ({
                              id: s.id,
                              reference_id:
                                s.reference_id || getAppointmentDisplayId(s as any),
                            }))
                          : undefined
                      }
                      onPackageSiblingClick={
                        onJumpToRelatedAppointment
                          ? (id) => onJumpToRelatedAppointment(id)
                          : undefined
                      }
                        inlineBadge={
                        statusLabel === 'Rescheduled' && !desktopIsSource ? (
                          <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                            Current
                          </span>
                        ) : (
                          <BookingSourceBadge
                            source={(appointment as any).booking_source}
                            showIcon
                          />
                        )
                      }
                    />
                    </div>
                  </TableCell>
                  <TableCell className="text-center align-middle px-4 py-5 border-b border-slate-100">
                    <div className="inline-flex flex-col items-center justify-center gap-1.5 min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-900 tracking-tight break-words">
                        <CalendarDays className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" aria-hidden />
                        {format(new Date(appointment.appointment_date), 'EEE, MMM d, yyyy')}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-normal text-slate-500 tracking-tight break-words">
                        <Clock3 className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" aria-hidden />
                        {timeRange.label ||
                          (timeRange.end ? `${timeRange.start} – ${timeRange.end}` : timeRange.start)}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-left align-middle px-4 py-5 border-b border-slate-100">
                    <div className="flex w-full min-w-0 items-center gap-2.5">
                      <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[12px] font-semibold text-[var(--admin-blue-strong)] ring-1 ring-[var(--admin-blue)]/10">
                        {(getCustomerName(appointment) || '?').trim().charAt(0).toUpperCase() || '?'}
                      </span>
                      <span className="min-w-0 truncate font-semibold text-slate-900 text-[13px] leading-snug tracking-tight text-left">
                        {getCustomerName(appointment)}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-center align-middle px-4 py-5 border-b border-slate-100">
                    <AppointmentServicesCell
                      className="items-center text-center"
                      leading={
                        desktopPackageMeta.isPackage ? (
                          <PackageBadge
                            title={desktopPackageMeta.offerTitle || 'Open package overview'}
                            onClick={() => openOfferPackageOverview(appointment)}
                          />
                        ) : desktopPackageMeta.isMultiDay ? (
                          <MultiDayServiceBadge />
                        ) : (
                          <ServiceTypeBadge />
                        )
                      }
                      displayName={
                        desktopPackageMeta.isPackage ? desktopPackageMeta.offerTitle : undefined
                      }
                      services={services}
                      getServiceLabel={(service, index) =>
                        getPerServiceLabel(appointment, service, index, professionals)
                      }
                    />
                  </TableCell>
                  <TableCell className="text-center align-middle px-4 py-5 border-b border-slate-100">
                    <div className="inline-flex w-full flex-col items-center justify-center min-w-0">
                      {(() => {
                        const badges = getPaymentAmountBadges(
                          appointment as any,
                          paymentMap,
                          rescheduleMaps,
                          rescheduledToMeta
                        );
                        if (paymentBadgesNeedStack(badges)) {
                          return (
                            <PaymentAmountBadges
                              badges={badges}
                              formatMoney={(usd) => formatCurrency(convertFromUSD(usd))}
                              size="xs"
                              className="items-center"
                            />
                          );
                        }
                        return (
                          <OfferAwareAppointmentAmountCell
                            appointment={appointment as any}
                            amountUSD={totalAmountUSD}
                            formatMoney={formatMoney}
                            showVisitShare={desktopPackageMeta.isPackage}
                            className="items-center text-center"
                          />
                        );
                      })()}
                    </div>
                  </TableCell>
                  <TableCell
                    className="text-center align-middle px-4 py-5 border-b border-slate-100"
                    data-row-action="true"
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-center">
                      {renderPaymentCell(
                        appointment,
                        paymentState,
                        method,
                        `desktop-pay-${appointment.id}`
                      )}
                    </div>
                  </TableCell>
                  <TableCell
                    className="text-center align-middle px-4 py-5 border-b border-slate-100"
                    data-row-action="true"
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-center">
                    <DropdownMenu
                      open={openStatusDropdown === `desktop-${appointment.id}`}
                      onOpenChange={(open) => {
                        if (open) {
                          setOpenStatusDropdown(`desktop-${appointment.id}`);
                        } else {
                          setOpenStatusDropdown(null);
                        }
                      }}
                      modal={false}
                    >
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          className={`h-auto p-0 hover:bg-transparent hover:text-inherit focus-visible:ring-0 focus-visible:ring-offset-0 ${
                            desktopIsSource || isFinalStatus || isUpdatingStatus
                              ? 'cursor-not-allowed disabled:opacity-100'
                              : ''
                          }`}
                          disabled={desktopIsSource || isFinalStatus || isUpdatingStatus}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                          }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                          }}
                          data-row-action="true"
                        >
                          {renderStatusBadgeContent(
                            appointment,
                            statusLabel,
                            !(desktopIsSource || isFinalStatus)
                          )}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent 
                        align="end" 
                        onCloseAutoFocus={(e) => e.preventDefault()}
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        {!desktopIsTarget && (
                          <DropdownMenuItem
                            disabled={desktopIsSource || isFinalStatus || isUpdatingStatus}
                            onSelect={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (desktopIsSource || isFinalStatus || isUpdatingStatus) return;
                              handleStatusChangeRequest(appointment.id, 'confirmed');
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className={appointment.status === 'confirmed' ? 'bg-slate-100' : ''}
                          >
                            Confirmed
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          disabled={
                            desktopIsSource ||
                            isFinalStatus ||
                            isUpdatingStatus ||
                            isUpcomingAppointment
                          }
                          onSelect={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (
                              desktopIsSource ||
                              isFinalStatus ||
                              isUpdatingStatus ||
                              isUpcomingAppointment
                            )
                              return;
                            handleStatusChangeRequest(appointment.id, 'completed');
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className={appointment.status === 'completed' ? 'bg-slate-100' : ''}
                        >
                          Completed
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={desktopIsSource || isFinalStatus || isUpdatingStatus}
                          onSelect={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (desktopIsSource || isFinalStatus || isUpdatingStatus) return;
                            handleStatusChangeRequest(appointment.id, 'cancelled');
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className={appointment.status === 'cancelled' ? 'bg-slate-100' : ''}
                        >
                          Cancelled
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={
                            desktopIsSource ||
                            isFinalStatus ||
                            isUpdatingStatus ||
                            isUpcomingAppointment
                          }
                          onSelect={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (
                              desktopIsSource ||
                              isFinalStatus ||
                              isUpdatingStatus ||
                              isUpcomingAppointment
                            )
                              return;
                            handleStatusChangeRequest(appointment.id, 'no_show');
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className={appointment.status === 'no_show' ? 'bg-slate-100' : ''}
                        >
                          Missed
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    </div>
                  </TableCell>
                  <TableCell className="text-center align-middle px-3 py-5 border-b border-slate-100">
                    <div className="inline-flex w-full items-center justify-center">
                      <AppointmentBranchLabel
                        name={getBranchName(appointment)}
                        density="table"
                      />
                    </div>
                  </TableCell>
              </TableRow>
              {isSingExpanded ? (
                <>
                <AppointmentChildSpacerRow
                  key={`sing-child-gap-top-${appointment.id}`}
                />
                <TableRow
                  key={`sing-visit-${appointment.id}`}
                  data-appointment-row={appointment.id}
                  className={APPOINTMENT_CHILD_ROW_CLASS}
                  onClick={handleRowClick}
                >
                  <TableCell className="relative bg-transparent p-0 align-top">
                    <AppointmentChildTreeRail count={1} />
                    <div className="min-h-[4.25rem]" aria-hidden />
                  </TableCell>
                  <TableCell
                    className={`text-center align-middle px-3 ${appointmentChildCellClass('lead', isSelected, 'only')}`}
                  >
                    <AppointmentChildIdStack
                      visitLabel="Visit"
                      displayId={getAppointmentDisplayId(appointment as any)}
                    />
                  </TableCell>
                  <TableCell
                    className={`text-center align-middle px-3 ${appointmentChildCellClass('mid', isSelected, 'only')}`}
                  >
                    <div className="inline-flex flex-col items-center gap-0.5 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                        <CalendarDays className="h-3 w-3 text-slate-400" aria-hidden />
                        {format(new Date(appointment.appointment_date), 'EEE, MMM d')}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-slate-400">
                        <Clock3 className="h-3 w-3 text-slate-400" aria-hidden />
                        {timeRange.label ||
                          (timeRange.end
                            ? `${timeRange.start} – ${timeRange.end}`
                            : timeRange.start)}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell
                    className={`text-center align-middle px-3 text-xs text-slate-400 ${appointmentChildCellClass('mid', isSelected, 'only')}`}
                  >
                    —
                  </TableCell>
                  <TableCell
                    className={`text-center align-middle px-3 ${appointmentChildCellClass('mid', isSelected, 'only')}`}
                  >
                    <AppointmentServicesCell
                      className="items-center text-center"
                      leading={<ServiceTypeBadge />}
                      services={services}
                      getServiceLabel={(service, sIdx) =>
                        getPerServiceLabel(appointment, service, sIdx, professionals)
                      }
                    />
                  </TableCell>
                  <TableCell
                    className={`text-center align-middle px-3 ${appointmentChildCellClass('mid', isSelected, 'only')}`}
                  >
                    <div className="inline-flex flex-col items-center gap-0.5">
                      <span className="text-[13px] font-bold text-slate-900 tabular-nums">
                        {formatMoney(Number((appointment as any).total_amount || 0))}
                      </span>
                      <span className="text-[10px] text-slate-400">Visit share</span>
                    </div>
                  </TableCell>
                  <TableCell
                    className={`text-center align-middle px-3 ${appointmentChildCellClass('mid', isSelected, 'only')}`}
                    data-row-action="true"
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-center">
                      {renderPaymentCell(
                        appointment,
                        paymentState,
                        method,
                        `desktop-pay-sing-${appointment.id}`
                      )}
                    </div>
                  </TableCell>
                  <TableCell
                    className={`text-center align-middle px-3 ${appointmentChildCellClass('mid', isSelected, 'only')}`}
                  >
                    <div className="flex items-center justify-center">
                      {renderStatusBadgeContent(
                        appointment,
                        statusLabel,
                        false,
                        { statusForColor: appointment.status }
                      )}
                    </div>
                  </TableCell>
                  <TableCell
                    className={`text-center align-middle pl-3 ${appointmentChildCellClass('end', isSelected, 'only')}`}
                  >
                    <div className="inline-flex w-full items-center justify-center">
                      <AppointmentBranchLabel
                        name={getBranchName(appointment)}
                        density="table"
                      />
                    </div>
                  </TableCell>
                </TableRow>
                <AppointmentChildSpacerRow
                  key={`sing-child-gap-bottom-${appointment.id}`}
                />
                </>
              ) : null}
              </>
              );
            })}
          </TableBody>
        </Table>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 sm:px-5 py-4 border-t border-slate-100 bg-slate-50/80">
          <div className="flex flex-col gap-2.5 min-w-0">
            <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              Status Legend
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {[
                {
                  icon: CheckCircle2,
                  tone: 'text-emerald-600',
                  label: 'Confirmed',
                  hint: 'Booking verified',
                },
                {
                  icon: CheckCircle2,
                  tone: 'text-sky-600',
                  label: 'Completed',
                  hint: 'Visit finished',
                },
                {
                  icon: RotateCcw,
                  tone: 'text-violet-600',
                  label: 'Rescheduled',
                  hint: 'Moved to new slot',
                },
                {
                  icon: XCircle,
                  tone: 'text-rose-600',
                  label: 'Cancelled',
                  hint: 'Booking cancelled',
                },
                {
                  icon: Ban,
                  tone: 'text-slate-500',
                  label: 'Missed / Voided',
                  hint: 'No-show or void',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-600"
                    title={`${item.label} — ${item.hint}`}
                  >
                    <Icon className={`h-3.5 w-3.5 flex-shrink-0 ${item.tone}`} aria-hidden />
                    <span className="font-medium text-slate-700">{item.label}</span>
                    <span className="hidden lg:inline text-slate-400">- {item.hint}</span>
                  </span>
                );
              })}
            </div>
          </div>
          {totalPages > 1 ? (
            <div className="inline-flex items-center gap-2 flex-shrink-0">
              <p className="text-xs text-slate-500">
                Page{' '}
                <span className="font-semibold text-slate-700 tabular-nums">{currentPage}</span>
                {' '}of{' '}
                <span className="font-semibold text-slate-700 tabular-nums">{totalPages}</span>
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={currentPage === 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2.5 text-xs rounded-lg border-[var(--admin-border)]"
              >
                Prev
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={currentPage === totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-2.5 text-xs rounded-lg bg-[var(--admin-blue)] text-white hover:bg-[var(--admin-blue-strong)]"
              >
                Next
              </Button>
            </div>
          ) : null}
        </div>

      </CardContent>

      <AlertDialog
        open={statusChangeDialog.open}
        onOpenChange={(open) => {
          if (!open) {
            setStatusChangeDialog(emptyStatusDialog());
          }
        }}
      >
        <AlertDialogContent
          className={
            statusChangeDialog.isOfferPackageAction ? 'max-w-lg sm:max-w-xl' : undefined
          }
          onCloseAutoFocus={(e) => e.preventDefault()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {statusChangeDialog.isOfferPackageAction
                ? statusChangeDialog.newStatus === 'no_show'
                  ? 'Mark package as missed'
                  : 'Cancel package offer'
                : 'Confirm Status Change'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-slate-600">
                <p>
                  {statusChangeDialog.isOfferPackageAction ? (
                    <>
                      Confirm to set the whole package to{' '}
                      <span className="font-semibold text-slate-900">
                        {statusChangeDialog.newStatus === 'no_show' ? 'Missed' : 'Cancelled'}
                      </span>
                      {statusChangeDialog.appointmentName ? (
                        <>
                          {' '}
                          for{' '}
                          <span className="font-semibold text-slate-900">
                            {statusChangeDialog.appointmentName}
                          </span>
                        </>
                      ) : null}
                      .
                    </>
                  ) : (
                    <>
                      Are you sure you want to change the appointment status to{' '}
                      <span className="font-semibold text-slate-900">
                        {statusChangeDialog.newStatus === 'no_show'
                          ? 'Missed'
                          : statusChangeDialog.newStatus
                              ?.replace('_', ' ')
                              .replace(/\b\w/g, (l) => l.toUpperCase())}
                      </span>
                      {statusChangeDialog.appointmentName && (
                        <>
                          {' '}
                          for{' '}
                          <span className="font-semibold text-slate-900">
                            {statusChangeDialog.appointmentName}
                          </span>
                          ?
                        </>
                      )}
                      {statusChangeDialog.requireReason
                        ? ' The customer will be notified with your reason.'
                        : null}
                    </>
                  )}
                </p>
                {statusChangeDialog.isOfferPackageAction &&
                statusChangeDialog.packageVisits?.length ? (
                  <OfferPackageCancelNotice
                    visits={statusChangeDialog.packageVisits}
                    actionLabel={
                      statusChangeDialog.newStatus === 'no_show' ? 'Missed' : 'Cancelled'
                    }
                  />
                ) : null}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {statusChangeDialog.requireReason || statusChangeDialog.newStatus === 'no_show' ? (
            <div className="space-y-2 px-1">
              <Label htmlFor="cancel-reason" className="text-sm text-slate-700">
                {statusChangeDialog.newStatus === 'no_show' ? (
                  'Reason / Note (optional)'
                ) : (
                  <>
                    Reason for cancellation <span className="text-red-500">*</span>
                  </>
                )}
              </Label>
              <Textarea
                id="cancel-reason"
                value={statusChangeDialog.reason}
                onChange={(e) =>
                  setStatusChangeDialog((prev) => ({ ...prev, reason: e.target.value }))
                }
                placeholder={
                  statusChangeDialog.newStatus === 'no_show'
                    ? 'Optional note (e.g. client did not arrive, unreachable by phone)'
                    : 'Enter the reason (visible to the customer)'
                }
                className="min-h-[88px] resize-y"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              />
              {statusChangeDialog.newStatus === 'no_show' ? (
                <p className="text-xs text-slate-500">
                  Optional. Customer will receive a notification that their appointment was marked
                  as missed.
                </p>
              ) : null}
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel onMouseDown={(e) => e.stopPropagation()}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                if (statusChangeDialog.requireReason && !statusChangeDialog.reason.trim()) {
                  e.preventDefault();
                  toast({
                    title: 'Reason required',
                    description: 'Please provide a reason for cancellation.',
                    variant: 'destructive',
                  });
                  return;
                }
                handleConfirmStatusChange();
              }}
            >
              {statusChangeDialog.isOfferPackageAction
                ? statusChangeDialog.newStatus === 'no_show'
                  ? 'Mark package missed'
                  : 'Cancel whole package'
                : 'Confirm'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}