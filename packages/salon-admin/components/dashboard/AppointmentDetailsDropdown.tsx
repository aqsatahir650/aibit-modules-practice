'use client';

import React, { useEffect, useMemo, useState, useDeferredValue } from 'react';
import { api, asList, fetchAllPages } from '@/lib/api-client';
import { FORM_LIMITS, clampText } from '@/lib/form-limits';
import { CharCount } from '@/components/ui/char-count';
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, addMinutes, addDays, isSameDay, startOfDay } from 'date-fns';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { daysForHistoryMonths, readStoredHistoryMonths } from '@/lib/history-range';
import { Loader2, ChevronDown, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { appointmentMatchesSearch } from '@/lib/list-search';
import { ListToolbar } from '@/components/ui/ListToolbar';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
import { AppointmentDetailSheet } from '@/components/appointments/AppointmentDetailSheet';
import { CancellationRefundDialog } from '@/components/appointments/CancellationRefundDialog';
import { AppointmentWithDetails } from '@/lib/database.types';
import { isDemoMode } from '@/lib/demo';
import { formatDisplayPhone } from '@/lib/phone-utils';
import { useToast } from '@/hooks/use-toast';
import { RefundCalculation } from '@/components/appointments/CancellationRefundCalculator';
import { resolveRefundPaymentContext, type RefundPaymentContext } from '@/lib/refund-payment-resolve';
import { processAppointmentRefund } from '@/lib/process-appointment-refund';
import { 
  derivePaymentState, 
  getAppointmentStatusLabel,
  getPaymentStatusOnlyLabel,
  getRescheduleHints,
  isRescheduleSourceAppointment,
  isRescheduleTargetAppointment,
  getRescheduledFromId,
} from '@/lib/payment-status';
import {
  buildRescheduleMaps,
  collectChainPaymentRecords,
  expandPaymentLookupIds,
  getPaymentAmountBadges,
  paymentBadgesNeedStack,
} from '@/lib/revenue-metrics';
import { PaymentAmountBadges } from '@/components/payments/PaymentAmountBadges';
import {
  PaymentStatusBadge,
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
} from '@/components/appointments/RescheduleRowLink';
import {
  AppointmentServicesCell,
  DealPackageAmountCell,
  buildAppointmentSerialById,
  getDealDateRangeLabel,
  getUnifiedPackageStatus,
  isPackageStatusFinal,
  packageHasRescheduleSource,
  packageHasRescheduleTarget,
  pickSingChainStatusAppointment,
} from '@/components/appointments/DealParentBlock';
import {
  fetchDealContext,
  buildDealDisplayRows,
  collapseDealVisitsForList,
  collapseSingParentsInDisplayRows,
  paginateDealDisplayRows,
  sortDealDisplayRows,
  getDealDisplayRowAppointment,
  compareSortableValues,
  isOfferPackageManageAll,
  resolvePackageManageMode,
  type DealContext,
  type DealDisplayRow,
} from '@/lib/offer-display';
import { OfferPackageCancelNotice } from '@/components/appointments/OfferPackageCancelNotice';
import { formatServiceStaffLabel } from '@/lib/appointment-staff';
import { getAppointmentDisplayRange } from '@/lib/appointment-segments-time';

interface AppointmentDetailsDropdownProps {
  isOpen: boolean;
  onClose: () => void;
  period: 'today' | 'week' | 'month' | 'all' | 'upcoming';
  status?: 'confirmed' | 'completed' | 'cancelled' | 'missed' | 'paid' | 'unpaid';
  title: string;
  onStatsRefresh?: () => void;
  specificDate?: string; // Optional: filter by specific date (YYYY-MM-DD format)
  useSheet?: boolean; // Optional: render as side panel Sheet instead of Card dropdown
  focusAppointmentId?: string | null;
  onJumpToRelatedPeriod?: (period: 'today' | 'upcoming' | 'month', appointmentId: string) => void;
}

type LinkCatalogRow = {
  id: string;
  reference_id?: string | null;
  notes?: string | null;
  appointment_date?: string;
};

function getDashboardListPeriod(appointmentDate: string): 'today' | 'upcoming' | 'month' | null {
  const date = new Date(appointmentDate);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  if (isSameDay(date, now)) return 'today';
  if (startOfDay(date) > startOfDay(now)) return 'upcoming';
  const monthStart = startOfMonth(now);
  const monthEnd = endOfMonth(now);
  if (date >= monthStart && date <= monthEnd) return 'month';
  return null;
}

// Helper functions from appointments page
function getServicesArray(services: any): any[] {
  if (Array.isArray(services)) return services;
  if (services && typeof services === 'object' && Array.isArray(services.items)) {
    return services.items;
  }
  return [];
}

function getPerServiceLabel(
  appt: AppointmentWithDetails,
  service: any,
  serviceIndex?: number,
  professionals?: Array<{ id: string; name?: string | null }>
): string {
  return formatServiceStaffLabel(service, appt, { serviceIndex, professionals });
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

function getWalkinContact(appointment: AppointmentWithDetails): any | null {
  const contact = (appointment as any).walkin_contact;
  if (!contact) return null;
  if (typeof contact === 'string') {
    try {
      return JSON.parse(contact);
    } catch (err) {
      console.warn('Failed to parse walkin_contact JSON', err);
      return null;
    }
  }
  return contact;
}

function getCustomerName(appointment: AppointmentWithDetails): string {
  if ((appointment as any).profiles) {
    return `${(appointment as any).profiles.first_name || ''} ${(appointment as any).profiles.last_name || ''}`.trim() || 'Customer';
  }
  const walkin = getWalkinContact(appointment);
  if (walkin) {
    const name = `${walkin.first_name || ''} ${walkin.last_name || ''}`.trim();
    if (name) return name;
    if (walkin.email) return walkin.email;
    if (walkin.phone) return walkin.phone;
  }
  return 'Customer';
}

function getCustomerContact(appointment: AppointmentWithDetails): string {
  const profile = (appointment as any).profiles;
  const walkin = getWalkinContact(appointment);
  return (
    formatDisplayPhone(profile?.country_code, profile?.mobile) ||
    formatDisplayPhone(null, walkin?.phone) ||
    profile?.email ||
    walkin?.email ||
    'No contact'
  );
}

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

function formatPaymentLabel(status: string, method: string) {
  const statusLabel = formatLabel(status);
  const methodLabel = formatLabel(method);

  if (!statusLabel && !methodLabel) return 'No Payment';
  if (!methodLabel) return statusLabel || 'No Payment';

  return `${statusLabel} (${methodLabel})`;
}

function getStatusColor(status: string, notes?: string | null) {
  const normalized = (status || '').toString().trim().toLowerCase();
  
  // Target still shown as "Rescheduled" while confirmed/pending → purple
  // Hover darken is handled by the shared Badge component.
  const isTarget =
    !!notes && notes.toLowerCase().includes('[rescheduled_from');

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
    case 'partially_completed':
      return 'bg-indigo-100 text-indigo-800';
    case 'cancelled':
      return 'bg-red-100 text-red-800';
    case 'no_show':
    case 'missed':
      return 'bg-gray-100 text-gray-800';
    default:
      return 'bg-slate-100 text-slate-800';
  }
}

// Removed: getPaymentStatusColor - replaced with getPaymentStatusBadgeClasses from payment-status.ts

function getStatusEdgeBorder(status: string) {
  const normalized = (status || '').toString().trim().toLowerCase();
  switch (normalized) {
    case 'confirmed':
      return 'border-l-4 border-l-blue-500';
    case 'pending':
      return 'border-l-4 border-l-yellow-500';
    case 'completed':
      return 'border-l-4 border-l-emerald-500';
    case 'partially_completed':
      return 'border-l-4 border-l-indigo-500';
    case 'cancelled':
      return 'border-l-4 border-l-rose-500';
    case 'no_show':
      return 'border-l-4 border-l-slate-500';
    default:
      return 'border-l-4 border-l-slate-400';
  }
}

export function AppointmentDetailsDropdown({
  isOpen,
  onClose,
  period,
  status,
  title,
  onStatsRefresh,
  specificDate,
  useSheet = false,
  focusAppointmentId: focusAppointmentIdProp = null,
  onJumpToRelatedPeriod,
}: AppointmentDetailsDropdownProps) {
  const [appointments, setAppointments] = useState<AppointmentWithDetails[]>([]);
  const [professionals, setProfessionals] = useState<Array<{ id: string; name: string }>>([]);
  const [linkCatalog, setLinkCatalog] = useState<LinkCatalogRow[]>([]);
  const [paymentTransactionsMap, setPaymentTransactionsMap] = useState<Record<string, any[]>>({});
  const [dealContext, setDealContext] = useState<DealContext>({
    offersById: {},
    siblingsByGroupId: {},
  });
  const [loading, setLoading] = useState(false);
  const [selectedAppointment, setSelectedAppointment] = useState<AppointmentWithDetails | null>(null);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const [packageSheetAppointments, setPackageSheetAppointments] = useState<AppointmentWithDetails[] | null>(null);
  const [startOnPackageOverview, setStartOnPackageOverview] = useState(false);
  const [refundDialogOpen, setRefundDialogOpen] = useState(false);
  const [pendingCancellation, setPendingCancellation] = useState<{
    id: string;
    status: string;
    appointment: AppointmentWithDetails;
    refundContext: RefundPaymentContext;
    resolvedOriginalAmount: number;
    packageVisitIds?: string[];
    reason?: string;
    paymentMethod?: 'cash' | 'card' | string | null;
  } | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(5); // Default to 5 items per page
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearch = useDeferredValue(searchTerm);
  type ListStatusFilter = 'all' | 'confirmed' | 'completed' | 'cancelled' | 'missed';
  const [listStatusFilter, setListStatusFilter] = useState<ListStatusFilter>('all');
  type SortColumn = 'appointmentId' | 'date' | 'customer' | 'services' | 'amount' | 'paymentStatus' | 'status';
  type SortDirection = 'asc' | 'desc';
  const [sortConfig, setSortConfig] = useState<{ column: SortColumn; direction: SortDirection }>({
    column: 'date',
    direction: 'asc',
  });
  const [focusAppointmentId, setFocusAppointmentId] = useState<string | null>(focusAppointmentIdProp);
  const [statusChangeDialog, setStatusChangeDialog] = useState<{
    open: boolean;
    appointmentId: string | null;
    packageVisits: AppointmentWithDetails[] | null;
    newStatus: string | null;
    appointmentName: string | null;
    reason: string;
    requireReason: boolean;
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
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { toast } = useToast();
  const { salonId, viewingAll } = useSalon();

  // Calculate pagination after grouping linked reschedules
  const searchedAppointments = useMemo(() => {
    const normalizedStatus = (value: string | null | undefined) => {
      const s = (value || '').toString().trim().toLowerCase();
      if (s === 'no_show' || s === 'missed') return 'missed';
      if (s === 'pending') return 'confirmed';
      return s;
    };

    return appointments.filter((appt) => {
      if (listStatusFilter !== 'all') {
        if (normalizedStatus(appt.status) !== listStatusFilter) return false;
      }
      if (!deferredSearch.trim()) return true;
      return appointmentMatchesSearch(appt as any, deferredSearch, getCustomerName(appt));
    });
  }, [appointments, deferredSearch, listStatusFilter]);

  const rescheduleLinkMaps = useMemo(
    () => buildRescheduleLinkMaps((linkCatalog.length ? linkCatalog : appointments) as any[]),
    [linkCatalog, appointments]
  );
  const linkedAppointments = useMemo(
    () => groupReschedulePairs(searchedAppointments, rescheduleLinkMaps),
    [searchedAppointments, rescheduleLinkMaps]
  );

  const handleSort = (column: SortColumn) => {
    setSortConfig((prev) => {
      if (prev.column === column) {
        return { column, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { column, direction: 'asc' };
    });
    setCurrentPage(1);
  };

  const SortIndicator = ({ column }: { column: SortColumn }) => {
    if (sortConfig.column !== column) {
      return <ArrowUpDown className="h-3 w-3 text-slate-400" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-slate-500" />
    ) : (
      <ArrowDown className="h-3 w-3 text-slate-500" />
    );
  };

  const dealDisplayRows = useMemo(() => {
    const rows = collapseSingParentsInDisplayRows(
      collapseDealVisitsForList(
        buildDealDisplayRows(linkedAppointments, dealContext, appointments)
      ),
      appointments
    );

    const getDateTime = (appt: AppointmentWithDetails) => {
      const date = appt.appointment_date || '';
      const time = (appt as any).appointment_time || '00:00';
      return new Date(`${date}T${time}`).getTime();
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
      const paymentState = derivePaymentState(
        appt.status,
        (appt as any).payment_status || null,
        method
      );
      return getPaymentStatusOnlyLabel(paymentState, method);
    };

    const normalizedStatus = (status: string | null | undefined) => {
      const value = (status || '').toString().trim().toLowerCase();
      if (value === 'no_show' || value === 'missed') return 'missed';
      return value || 'unknown';
    };

    return sortDealDisplayRows(rows, (rowA, rowB) => {
      const a = getDealDisplayRowAppointment(rowA);
      const b = getDealDisplayRowAppointment(rowB);
      let aValue: string | number = '';
      let bValue: string | number = '';

      switch (sortConfig.column) {
        case 'appointmentId':
          aValue = getAppointmentDisplayId(a as any).toLowerCase();
          bValue = getAppointmentDisplayId(b as any).toLowerCase();
          break;
        case 'date':
          aValue =
            rowA.kind === 'deal-parent'
              ? Math.min(...rowA.appointments.map((x) => getDateTime(x)))
              : getDateTime(a);
          bValue =
            rowB.kind === 'deal-parent'
              ? Math.min(...rowB.appointments.map((x) => getDateTime(x)))
              : getDateTime(b);
          break;
        case 'customer':
          aValue = getCustomerName(a).toLowerCase();
          bValue = getCustomerName(b).toLowerCase();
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
          aValue =
            rowA.kind === 'deal-parent'
              ? Number(rowA.pricing.packagePaidUSD || 0)
              : Number((a as any).total_amount || 0);
          bValue =
            rowB.kind === 'deal-parent'
              ? Number(rowB.pricing.packagePaidUSD || 0)
              : Number((b as any).total_amount || 0);
          break;
        case 'paymentStatus': {
          const pick = (row: DealDisplayRow<AppointmentWithDetails>, appt: AppointmentWithDetails) =>
            row.kind === 'deal-parent'
              ? row.appointments.find((x) => x.id === row.pricing.chargedAppointmentId) || appt
              : appt;
          aValue = getPaymentStatusText(pick(rowA, a)).toLowerCase();
          bValue = getPaymentStatusText(pick(rowB, b)).toLowerCase();
          break;
        }
        case 'status':
          aValue =
            rowA.kind === 'deal-parent'
              ? normalizedStatus(getUnifiedPackageStatus(rowA.appointments))
              : normalizedStatus(a.status);
          bValue =
            rowB.kind === 'deal-parent'
              ? normalizedStatus(getUnifiedPackageStatus(rowB.appointments))
              : normalizedStatus(b.status);
          break;
        default:
          break;
      }

      return compareSortableValues(aValue, bValue, sortConfig.direction);
    });
  }, [linkedAppointments, dealContext, appointments, sortConfig]);
  const totalBlocks = useMemo(
    () => paginateDealDisplayRows(dealDisplayRows, 1, itemsPerPage).totalBlocks,
    [dealDisplayRows, itemsPerPage]
  );
  const totalPages = Math.max(1, Math.ceil(totalBlocks / itemsPerPage) || 1);
  const safePage = Math.min(currentPage, totalPages);
  const pagedDisplayRows = useMemo(
    () => paginateDealDisplayRows(dealDisplayRows, safePage, itemsPerPage).pageRows,
    [dealDisplayRows, safePage, itemsPerPage]
  );
  const appointmentSerialById = useMemo(
    () => buildAppointmentSerialById(dealDisplayRows),
    [dealDisplayRows]
  );
  const appointmentCount = appointmentSerialById.size;
  const pageAppointmentIds = useMemo(
    () =>
      pagedDisplayRows.flatMap((row) => {
        if (row.kind === 'regular') return [row.appointment.id];
        if (row.kind === 'deal-parent') return [row.primary.id];
        return [];
      }),
    [pagedDisplayRows]
  );
  const pageSerialStart =
    pageAppointmentIds.length > 0
      ? appointmentSerialById.get(pageAppointmentIds[0]) || 1
      : 0;
  const pageSerialEnd =
    pageAppointmentIds.length > 0
      ? appointmentSerialById.get(pageAppointmentIds[pageAppointmentIds.length - 1]) || pageSerialStart
      : 0;
  const paginatedAppointments = useMemo(
    () =>
      pagedDisplayRows.flatMap((row) => {
        if (row.kind === 'regular') return [row.appointment];
        if (row.kind === 'deal-parent') return [row.primary];
        return [];
      }),
    [pagedDisplayRows]
  );

  useEffect(() => {
    setFocusAppointmentId(focusAppointmentIdProp);
  }, [focusAppointmentIdProp]);

  useEffect(() => {
    if (!focusAppointmentId || loading) return;
    const idx = linkedAppointments.findIndex((apt) => apt.id === focusAppointmentId);
    if (idx < 0) return;

    const page = Math.floor(idx / itemsPerPage) + 1;
    setCurrentPage(page);
    const apt = linkedAppointments[idx];
    setSelectedAppointment(apt);
    setDetailSheetOpen(true);

    const scrollId = window.setTimeout(() => {
      document
        .querySelector(`[data-appointment-row="${focusAppointmentId}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    const clearId = window.setTimeout(() => setFocusAppointmentId(null), 1600);

    return () => {
      window.clearTimeout(scrollId);
      window.clearTimeout(clearId);
    };
  }, [focusAppointmentId, loading, linkedAppointments, itemsPerPage]);

  // Reset to page 1 when itemsPerPage or search/filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [itemsPerPage, deferredSearch, listStatusFilter]);

  // Clear search/filter when switching dashboard card / status filter
  useEffect(() => {
    setSearchTerm('');
    setListStatusFilter('all');
  }, [period, status, specificDate]);

  useEffect(() => {
    if (isOpen) {
      fetchAppointments();
      setCurrentPage(1); // Reset to first page when opening
    }
  }, [isOpen, period, status, specificDate]);

  async function fetchAppointments() {
    setLoading(true);
    try {
      const now = new Date();
      let startDate: string;
      let endDate: string;

      if (period === 'today') {
        startDate = format(now, 'yyyy-MM-dd');
        endDate = format(now, 'yyyy-MM-dd');
      } else if (period === 'week') {
        const weekStart = startOfWeek(now, { weekStartsOn: 1 });
        const weekEnd = endOfWeek(now, { weekStartsOn: 1 });
        startDate = format(weekStart, 'yyyy-MM-dd');
        endDate = format(weekEnd, 'yyyy-MM-dd');
      } else if (period === 'month') {
        const monthStart = startOfMonth(now);
        const monthEnd = endOfMonth(now);
        startDate = format(monthStart, 'yyyy-MM-dd');
        endDate = format(monthEnd, 'yyyy-MM-dd');
      } else if (period === 'upcoming') {
        startDate = format(addDays(now, 1), 'yyyy-MM-dd'); // Start from tomorrow (exclude today)
        endDate = '2099-12-31'; // Far future date to get all upcoming
      } else {
        // "All" period: last 24 months (not full history)
        startDate = format(addDays(now, -730), 'yyyy-MM-dd');
        endDate = format(now, 'yyyy-MM-dd');
      }

      // Override with specific date if provided
      if (specificDate) {
        startDate = specificDate;
        endDate = specificDate;
      }

      // Fetch appointments with the same structure as appointments page
      const scopedSalon = viewingAll ? undefined : salonId || undefined;
      const statusQuery =
        status === 'confirmed' || status === 'paid' || status === 'unpaid'
          ? 'confirmed,pending'
          : status === 'completed'
            ? 'completed'
            : status === 'cancelled'
              ? 'cancelled'
              : status === 'missed'
                ? 'no_show,missed'
                : undefined;
      const paymentQuery = status === 'paid' ? 'paid' : status === 'unpaid' ? 'pending' : undefined;
      let data = await fetchAllPages<any>(
        (page, pageSize) =>
          api.appointments(
            {
              page,
              pageSize,
              from: startDate,
              to: endDate,
              status: statusQuery,
              paymentFilter: paymentQuery,
            },
            scopedSalon,
          ),
        200,
        20,
      );
      const error = null;

      const demo = isDemoMode();

      if (period === 'upcoming') {
        if (!demo) {
          if (status === 'paid' || status === 'unpaid') {
            data = data.filter((a: any) => {
              const pay = String(a.payment_status || a.paymentStatus || '').toLowerCase();
              const st = String(a.status || '').toLowerCase();
              if (!['confirmed', 'pending'].includes(st)) return false;
              return status === 'paid' ? pay === 'paid' : pay !== 'paid';
            });
          } else if (status === 'confirmed') {
            data = data.filter((a: any) => ['confirmed', 'pending'].includes(String(a.status || '').toLowerCase()));
          } else if (status === 'cancelled') {
            data = data.filter((a: any) => String(a.status || '').toLowerCase() === 'cancelled');
          }
        }
      } else if (status && !demo) {
        const statusMap: Record<string, string[]> = {
          confirmed: ['confirmed', 'pending'],
          completed: ['completed'],
          cancelled: ['cancelled'],
          missed: ['no_show', 'missed'],
        };
        const allowed = statusMap[status] || [status];
        data = data.filter((a: any) => allowed.includes(String(a.status || '').toLowerCase()));
      }

      if (error) throw error;

      const [catalogData, professionalsData] = await Promise.all([
        // Bounded catalog for reschedule links — avoid full-table download
        fetchAllPages<any>(
          (page, pageSize) =>
            api.appointments(
              { page, pageSize, from: format(addDays(now, -365), 'yyyy-MM-dd') },
              scopedSalon
            ),
          200,
          15,
        ),
        asList<any>(await api.professionals(scopedSalon, false)),
      ]);
      setProfessionals((professionalsData || []) as Array<{ id: string; name: string }>);
      const catalog = ((catalogData || []) as LinkCatalogRow[]).filter((row) => row?.id);
      setLinkCatalog(catalog);

      // Supabase returns one row per appointment, services are in JSONB field
      // But if there are duplicates due to joins, group them
      const appointmentMap = new Map<string, AppointmentWithDetails>();
      
      (data || []).forEach((apt: any) => {
        if (!appointmentMap.has(apt.id)) {
          appointmentMap.set(apt.id, apt as AppointmentWithDetails);
        }
      });

      let updatedAppointments = Array.from(appointmentMap.values());

      if (demo && status) {
        updatedAppointments = updatedAppointments.filter((apt: any) => {
          const s = (apt.status || '').toString().trim().toLowerCase();
          const paymentStatus = (apt.payment_status || '').toString().trim().toLowerCase();

          if (period === 'upcoming') {
            if (status === 'paid') {
              return (s === 'confirmed' || s === 'pending') && paymentStatus === 'paid';
            }
            if (status === 'unpaid') {
              return (s === 'confirmed' || s === 'pending') && (paymentStatus === 'unpaid' || !paymentStatus);
            }
            if (status === 'confirmed') {
              return s === 'confirmed' || s === 'pending';
            }
            if (status === 'cancelled') {
              return s === 'cancelled';
            }
            return ['confirmed', 'pending', 'cancelled', 'completed', 'no_show', 'missed'].includes(s);
          }

          if (status === 'confirmed') return s === 'confirmed' || s === 'pending';
          if (status === 'completed') return s === 'completed';
          if (status === 'cancelled') return s === 'cancelled';
          if (status === 'missed') return s === 'no_show' || s === 'missed';
          return true;
        });
      }

      setAppointments(updatedAppointments);

      let nextDealContext: DealContext = { offersById: {}, siblingsByGroupId: {} };
      try {
        nextDealContext = await fetchDealContext( updatedAppointments);
      } catch {
        nextDealContext = { offersById: {}, siblingsByGroupId: {} };
      }

      // Attach far-apart package visits that fall outside this period filter
      const knownIds = new Set(updatedAppointments.map((a) => a.id));
      const missingSiblingIds = Array.from(
        new Set(
          Object.values(nextDealContext.siblingsByGroupId)
            .flat()
            .map((s) => s.id)
            .filter((id) => !knownIds.has(id))
        )
      );
      let appointmentsWithPackages = updatedAppointments;
      if (missingSiblingIds.length > 0) {
        try {
          const siblingRows = (await Promise.all(missingSiblingIds.map((id) => api.appointment(id).catch(() => null)))).filter(Boolean);
          if (siblingRows?.length) {
            const merged = [...updatedAppointments];
            for (const row of siblingRows as AppointmentWithDetails[]) {
              if (!knownIds.has(row.id)) {
                merged.push(row);
                knownIds.add(row.id);
              }
            }
            appointmentsWithPackages = merged;
            nextDealContext = await fetchDealContext( appointmentsWithPackages);
          }
        } catch {
          // Keep period appointments if sibling fetch fails
        }
      }
      setAppointments(appointmentsWithPackages);
      setDealContext(nextDealContext);

      const maps = buildRescheduleLinkMaps(
        (catalog.length ? catalog : appointmentsWithPackages) as any[]
      );
      const paymentIds = new Set(
        expandPaymentLookupIds(
          appointmentsWithPackages.map((a) => a.id),
          buildRescheduleMaps(
            (catalog.length ? catalog : appointmentsWithPackages) as any[]
          )
        )
      );
      for (const apt of appointmentsWithPackages) {
        const relation = getRescheduleRelationIds(apt.id, maps);
        if (relation.createdFromAppointmentId) paymentIds.add(relation.createdFromAppointmentId);
        if (relation.rescheduledToAppointmentId) paymentIds.add(relation.rescheduledToAppointmentId);
      }

      // Fetch payment transactions for all appointments to show Fee/Refund badges
      if (paymentIds.size > 0) {
        const txData = (await Promise.all(Array.from(paymentIds).map((id) => api.appointment(id).catch(() => null))))
          .flatMap((apt: any) =>
            (apt?.payments || apt?.appointment_payments || []).map((tx: any) => ({
              ...tx,
              appointment_id: tx.appointment_id || tx.appointmentId || apt.id,
            }))
          );
        if (txData) {
          const txMap: Record<string, any[]> = {};
          (txData as any[]).forEach((tx: any) => {
            if (!txMap[tx.appointment_id]) txMap[tx.appointment_id] = [];
            txMap[tx.appointment_id].push(tx);
          });
          setPaymentTransactionsMap(txMap);
        }
      } else {
        setPaymentTransactionsMap({});
      }

      // Also update selectedAppointment if it exists and was updated
      if (selectedAppointment) {
        const updatedSelectedAppointment = appointmentsWithPackages.find(
          (apt) => apt.id === selectedAppointment.id
        );
        if (updatedSelectedAppointment) {
          setSelectedAppointment(updatedSelectedAppointment);
        }
      }
    } catch (error) {
      console.error('Error fetching appointments:', error);
      setAppointments([]);
      setDealContext({ offersById: {}, siblingsByGroupId: {} });
      setLinkCatalog([]);
    } finally {
      setLoading(false);
    }
  }

  // Statuses that require confirmation
  const statusesRequiringConfirmation = ['confirmed', 'completed', 'cancelled', 'no_show'];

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

  const resolveOfferPackageVisits = (
    appointment: AppointmentWithDetails
  ): AppointmentWithDetails[] => {
    if (!isOfferPackageManageAll(appointment as any)) return [];
    const groupId = String((appointment as any).group_booking_id || '');
    if (!groupId) return [appointment];
    const fromContext = dealContext?.siblingsByGroupId?.[groupId] || [];
    const members = (fromContext.length
      ? fromContext
      : appointments.filter((a) => String((a as any).group_booking_id || '') === groupId)
    ) as AppointmentWithDetails[];
    const openOrCurrent = members.filter((a) => {
      const st = String((a as any).status || '').toLowerCase();
      if (a.id === appointment.id) return true;
      return st === 'pending' || st === 'confirmed';
    });
    return openOrCurrent.length ? openOrCurrent : [appointment];
  };

  const handleStatusChangeRequest = (appointmentId: string, newStatus: string) => {
    const appointment = appointments.find(apt => apt.id === appointmentId);
    if (!appointment) return;

    // Hard lock: once an appointment is completed / cancelled / missed, its status cannot be changed
    const lockedStatuses = ['completed', 'cancelled', 'no_show'];
    if (lockedStatuses.includes((appointment as any).status)) {
      toast({
        title: 'Status Locked',
        description: 'This appointment has already been finalized and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    // Get customer name for display
    const customerName = getCustomerName(appointment);

    // Check if confirmation is required
    if (statusesRequiringConfirmation.includes(newStatus)) {
      // Only Cancel expands to the whole offer package. Missed is per-visit (like Completed).
      const offerVisits =
        newStatus === 'cancelled' && isOfferPackageManageAll(appointment as any)
          ? resolveOfferPackageVisits(appointment)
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
        requireReason: newStatus === 'cancelled',
        isOfferPackageAction,
      });
    } else {
      // No confirmation needed, proceed directly
      updateAppointmentStatus(appointmentId, newStatus);
    }
  };

  const handlePackageStatusChangeRequest = (
    visits: AppointmentWithDetails[],
    newStatus: string
  ) => {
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

    const customerName = getCustomerName(visits[0]);
    const appointmentName = customerName ? `${customerName} (package)` : 'Deal package';

    if (newStatus === 'no_show') {
      toast({
        title: 'Mark a single visit',
        description:
          'Open that day’s appointment and mark Missed there. Package cancel still closes the whole package.',
        variant: 'destructive',
      });
      return;
    }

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
    } else {
      updatePackageStatus(visits, newStatus);
    }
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
      updatePackageStatus(statusChangeDialog.packageVisits, statusChangeDialog.newStatus, reason);
      setStatusChangeDialog(emptyStatusDialog());
      return;
    }
    if (statusChangeDialog.appointmentId && statusChangeDialog.newStatus) {
      updateAppointmentStatus(statusChangeDialog.appointmentId, statusChangeDialog.newStatus, reason);
      setStatusChangeDialog(emptyStatusDialog());
    }
  };

  async function updateAppointmentStatus(id: string, status: string, reason?: string) {
    // Validate status value
    const validStatuses = ['pending', 'confirmed', 'completed', 'cancelled', 'no_show'];
    if (!validStatuses.includes(status)) {
      toast({
        title: 'Error',
        description: `Invalid status: ${status}. Must be one of: ${validStatuses.join(', ')}`,
        variant: 'destructive',
      });
      return;
    }

    // Get current appointment from local state for optimistic update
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

    // Hard lock: once an appointment is completed / cancelled / missed, its status cannot be changed
    const lockedStatuses = ['completed', 'cancelled', 'no_show'];
    if (lockedStatuses.includes(previousStatus) && status !== previousStatus) {
      toast({
        title: 'Status Locked',
        description: 'This appointment has already been finalized and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    // Reschedule rules:
    // - Original (source) rescheduled appointments: status cannot be changed at all
    // - Target rescheduled appointments: completed / cancelled / missed only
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

    // Smart validation for inactive professionals (Context-Based + Date-Based)
    if (currentAppointment.professional_id && status !== 'cancelled' && status !== 'no_show') {
      const professional = asList<any>(await api.professionals(viewingAll ? undefined : salonId || undefined, true)).find(
        (p: any) => p.id === currentAppointment.professional_id
      );
      const proError = professional ? null : new Error('Professional not found');

      if (proError) {
        console.error('Error checking professional status:', proError);
      }

      if (professional && !professional.is_active) {
        // Rule 1: Block confirmed/pending for inactive professionals
        const isActivatingAppointment = status === 'confirmed' || status === 'pending';
        if (isActivatingAppointment) {
          toast({
            title: 'Cannot Confirm Appointment',
            description: `Professional "${professional.name}" is currently inactive and unavailable for appointments. Please reassign to an active professional first.`,
            variant: 'destructive',
          });
          return;
        }

        // Rule 2: Block "completed" with context-based checks
        if (status === 'completed') {
          // Check if appointment date is in the future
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

          // Check if previous status was "cancelled"
          if (previousStatus === 'cancelled') {
            toast({
              title: 'Cannot Mark as Completed',
              description: `Cannot mark a cancelled appointment as completed when the professional "${professional.name}" is inactive. Please enable the professional or reassign the appointment first.`,
              variant: 'destructive',
            });
            return;
          }

          // If we reach here: appointment is in the past and was confirmed/pending
          // This is allowed - professional might have completed it before being disabled
        }
      }
    }

    // Refund / policy dialog is cancel-only. Missed never refunds — status update only.
    const isCancelling = status === 'cancelled';
    const isMissed = status === 'no_show';
    const needsRefundDialog = isCancelling && isCardPayment && isPaid;
    const trimmedReason = String(reason || '').trim();

    if (isCancelling && !trimmedReason) {
      toast({
        title: 'Reason required',
        description: 'Please provide a reason for cancellation.',
        variant: 'destructive',
      });
      return;
    }

    if (needsRefundDialog) {
      try {
        const refundContext = await resolveRefundPaymentContext(
          currentAppointment as any
        );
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
        setPendingCancellation({
          id,
          status,
          appointment: currentAppointment,
          refundContext,
          resolvedOriginalAmount: refundContext.originalAmountUsd,
          reason: trimmedReason,
        });
        setRefundDialogOpen(true);
      } catch (resolveError: any) {
        console.error('Failed to resolve refund payment context:', resolveError);
        toast({
          title: 'Error',
          description: resolveError.message || 'Failed to prepare refund. Please try again.',
          variant: 'destructive',
        });
      }
      return;
    }

    // Proceed with normal status update (Missed: no refund)
    await performStatusUpdate(
      id,
      status,
      currentAppointment,
      previousStatus,
      isCashPayment,
      existingPaymentStatus,
      trimmedReason || (isMissed ? 'Marked as missed' : undefined)
    );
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

    const visitIds = visits.map((v) => v.id);
    const primary = visits[0];
    const charged =
      visits.find((v) => Number((v as any).total_amount || 0) > 0.009) || primary;
    const existingPaymentMethod = (charged as any).payment_method;
    const existingPaymentStatus = (charged as any).payment_status;
    const previousStatuses = Object.fromEntries(
      visits.map((v) => [v.id, String((v as any).status || 'confirmed')])
    );
    const isCashPayment = existingPaymentMethod?.toLowerCase() === 'cash';
    const isCardPayment = existingPaymentMethod?.toLowerCase() === 'card';
    const isPaid = existingPaymentStatus?.toLowerCase() === 'paid';
    const isCancelling = status === 'cancelled';
    const isMissed = status === 'no_show';
    // Refund / policy dialog is cancel-only. Missed never refunds — status update only.
    const needsRefundDialog = isCancelling && isCardPayment && isPaid;
    const trimmedReason = String(reason || '').trim();

    if (isCancelling && !trimmedReason) {
      toast({
        title: 'Reason required',
        description: 'Please provide a reason for cancellation.',
        variant: 'destructive',
      });
      return;
    }

    if (needsRefundDialog) {
      try {
        const refundContext = await resolveRefundPaymentContext(charged as any);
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
        setPendingCancellation({
          id: charged.id,
          status,
          appointment: charged,
          refundContext,
          resolvedOriginalAmount: refundContext.originalAmountUsd,
          packageVisitIds: visitIds,
          reason: trimmedReason,
        });
        setRefundDialogOpen(true);
      } catch (resolveError: any) {
        console.error('Failed to resolve refund payment context:', resolveError);
        toast({
          title: 'Error',
          description: resolveError.message || 'Failed to prepare refund. Please try again.',
          variant: 'destructive',
        });
      }
      return;
    }

    await performPackageStatusUpdate(
      visitIds,
      status,
      charged,
      previousStatuses,
      isCashPayment,
      existingPaymentStatus,
      trimmedReason || (isMissed ? 'Marked as missed' : undefined)
    );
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
    // Cash completed ≠ collected — admin marks paid via Collect Cash separately.
    const applyLocal = (apt: AppointmentWithDetails) => {
      if (!idSet.has(apt.id)) return apt;
      return { ...apt, status: status as any };
    };

    setAppointments((prev) => prev.map(applyLocal));
    setPackageSheetAppointments((prev) => (prev ? prev.map(applyLocal) : prev));
    setSelectedAppointment((prev) => (prev && idSet.has(prev.id) ? applyLocal(prev) : prev));

    toast({
      title: 'Success',
      description: `Package status updated to ${status.replace('_', ' ')}`,
    });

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

      if (onStatsRefresh) onStatsRefresh();
    } catch (error: any) {
      console.error('Failed to update package status:', error);
      setAppointments((prev) =>
        prev.map((apt) => {
          if (!idSet.has(apt.id)) return apt;
          const rolled: any = {
            ...apt,
            status: (previousStatuses[apt.id] || apt.status) as any,
          };
          if (apt.id === chargedAppointment.id) {
            rolled.payment_status = existingPaymentStatus as any;
          }
          return rolled;
        })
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
    isCashPayment: boolean,
    existingPaymentStatus: string,
    reason?: string
  ) {
    // Optimistic update - update UI immediately
    setAppointments((prev) =>
      prev.map((apt) => (apt.id === id ? { ...apt, status: status as any } : apt))
    );

    // Show success toast immediately
    toast({ 
      title: 'Success', 
      description: `Appointment status updated to ${status.replace('_', ' ')}`
    });

    try {
      // Perform the update in the background
      let updateError: any = null;
      try {
        // Offer packages: Cancel is whole-package only. Missed / Completed stay per-visit.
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
      } catch (err: any) {
        updateError = err;
      }
      
      if (updateError) {
        // Rollback on error
        setAppointments((prev) =>
          prev.map((apt) => (apt.id === id ? { ...apt, status: previousStatus as any } : apt))
        );
        throw updateError;
      }

      // Fetch the updated appointment with all fields (including notes) to ensure UI reflects latest data
      const updatedAppointment = (await api.appointment(id).catch(() => null)) as any;
      const fetchError = updatedAppointment ? null : new Error('Not found');

      if (!fetchError && updatedAppointment) {
        // Update local state with complete appointment data (including notes)
        setAppointments((prev) =>
          prev.map((apt) => (apt.id === id ? updatedAppointment : apt))
        );

        // Also update selected appointment in this dropdown if it's the one being updated
        if (selectedAppointment?.id === id) {
          setSelectedAppointment(updatedAppointment);
        }
      }
      
      // Cash completed ≠ collected — Collect Cash marks paid separately.

      // Refresh appointments list to reflect changes
      fetchAppointments();
      
      // Refresh dashboard stats if callback is provided
      if (onStatsRefresh) {
        onStatsRefresh();
      }
    } catch (error: any) {
      console.error('Failed to update appointment status:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to update appointment status. Changes have been reverted.',
        variant: 'destructive',
      });
    }
  }

  async function updatePaymentStatus(appointmentId: string, status: string, _isInternalCall: boolean = false): Promise<void> {
    const validStatuses = ['unpaid', 'paid', 'partial', 'refunded'];
    if (!validStatuses.includes(status)) {
      const error = new Error(`Invalid payment status: ${status}. Must be one of: ${validStatuses.join(', ')}`);
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
      throw error;
    }

    const currentAppointment = appointments.find((apt) => apt.id === appointmentId);
    if (!currentAppointment) {
      const error = new Error('Appointment not found');
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
      throw error;
    }

    const method = String((currentAppointment as any).payment_method || '').toLowerCase();
    if (status === 'paid' && method === 'cash') {
      const previous = (currentAppointment as any).payment_status;
      setAppointments((prev) =>
        prev.map((apt) =>
          apt.id === appointmentId ? { ...apt, payment_status: 'paid' as any } : apt
        )
      );
      try {
        await api.collectCash(appointmentId);
        toast({ title: 'Cash collected', description: 'Payment marked as collected for this visit.' });
        if (onStatsRefresh) onStatsRefresh();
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

    setAppointments((prev) =>
      prev.map((apt) => {
        if (packageIdSet.has(apt.id)) {
          const next: any = { ...apt, status: status as any };
          if (apt.id === id || apt.id === refundContext.sourceAppointmentId) {
            next.payment_status = 'refunded';
          }
          return next;
        }
        if (refundContext.sourceAppointmentId && apt.id === refundContext.sourceAppointmentId) {
          return { ...apt, payment_status: 'refunded' as any };
        }
        return apt;
      })
    );
    setPackageSheetAppointments((prev) =>
      prev
        ? prev.map((apt) =>
            packageIdSet.has(apt.id) ? ({ ...apt, status: status as any } as any) : apt
          )
        : prev
    );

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
        const siblingIds = packageIds.filter((pkgId) => pkgId !== id);
        if (siblingIds.length) {
          await Promise.all(
            siblingIds.map((pkgId: string) =>
              api.updateAppointmentStatus(pkgId, status, {
                reason: options.adminComment || 'Package cancelled',
                notifyCustomer: false,
              })
            )
          );
        }
      }

      toast({
        title: 'Success',
        description:
          status === 'no_show'
            ? `Package marked as missed${
                result.effectiveRefundAmountUSD > 0
                  ? ` and refund of ${formatCurrency(convertFromUSD(result.effectiveRefundAmountUSD))} processed`
                  : ''
              }.`
            : packageIds.length > 1
              ? `Package cancelled and refund processed successfully`
              : `Appointment cancelled and refund processed successfully`,
      });

      setTimeout(() => {
        fetchAppointments();
        if (onStatsRefresh) {
          onStatsRefresh();
        }
      }, 500);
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
      setPendingCancellation(null);
      setRefundDialogOpen(false);
    }
  }

  function getCustomerName(appointment: AppointmentWithDetails): string {
    if ((appointment as any).profiles) {
      return `${(appointment as any).profiles.first_name || ''} ${(appointment as any).profiles.last_name || ''}`.trim() || 'Customer';
    }
    const walkin = getWalkinContact(appointment);
    if (walkin) {
      const name = `${walkin.first_name || ''} ${walkin.last_name || ''}`.trim();
      if (name) return name;
      if (walkin.email) return walkin.email;
      if (walkin.phone) return walkin.phone;
    }
    return 'Customer';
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
        members = siblings
          .map((s) => byId.get(s.id))
          .filter(Boolean) as AppointmentWithDetails[];
      }
      if (members.length < 2) {
        members = appointments.filter((a) => (a as any).group_booking_id === groupId);
      }
    }
    if (members.length === 0) members = [appointment];
    return [...members].sort((a, b) => {
      const da = `${a.appointment_date || ''}T${(a as any).appointment_time || (a as any).start_time || ''}`;
      const db = `${b.appointment_date || ''}T${(b as any).appointment_time || (b as any).start_time || ''}`;
      return da.localeCompare(db);
    });
  }

  function handleSelectAppointment(appointment: AppointmentWithDetails) {
    const packageVisits = resolvePackageVisits(appointment);
    setPackageSheetAppointments(packageVisits.length > 0 ? packageVisits : null);
    setStartOnPackageOverview(false);
    setSelectedAppointment(appointment);
    setDetailSheetOpen(true);
  }

  function handleSelectDealPackage(visits: AppointmentWithDetails[], primary: AppointmentWithDetails) {
    const sorted = [...visits].sort((a, b) => {
      const da = `${a.appointment_date || ''}T${(a as any).appointment_time || (a as any).start_time || ''}`;
      const db = `${b.appointment_date || ''}T${(b as any).appointment_time || (b as any).start_time || ''}`;
      return da.localeCompare(db);
    });
    setPackageSheetAppointments(sorted);
    setStartOnPackageOverview(true);
    setSelectedAppointment(primary);
    setDetailSheetOpen(true);
  }

  function handlePackageVisitSelect(appointment: AppointmentWithDetails) {
    setSelectedAppointment(appointment);
    setStartOnPackageOverview(false);
  }

  async function handleJumpToRelatedAppointment(appointmentId: string) {
    const catalogRow = linkCatalog.find((row) => row.id === appointmentId);
    const targetPeriod = catalogRow?.appointment_date
      ? getDashboardListPeriod(catalogRow.appointment_date)
      : null;

    if (
      onJumpToRelatedPeriod &&
      targetPeriod &&
      (targetPeriod !== period || Boolean(status))
    ) {
      onJumpToRelatedPeriod(targetPeriod, appointmentId);
      return;
    }

    const inList = appointments.find((apt) => apt.id === appointmentId);
    if (inList) {
      setFocusAppointmentId(appointmentId);
      handleSelectAppointment(inList);
      return;
    }

    try {
      const data = (await api.appointment(appointmentId).catch(() => null)) as any;
      const error = data ? null : new Error('Not found');
      if (error || !data) return;
      handleSelectAppointment(data as AppointmentWithDetails);
    } catch (error) {
      console.error('Failed to open related appointment', error);
    }
  }

  function handleDetailSheetOpenChange(open: boolean) {
    setDetailSheetOpen(open);
    if (!open) {
      setSelectedAppointment(null);
      setPackageSheetAppointments(null);
      setStartOnPackageOverview(false);
    }
  }

  if (!isOpen) return null;

  function getPaymentBadgesForAmount(appt: AppointmentWithDetails) {
    const maps = buildRescheduleMaps(appointments as any[]);
    const badges = getPaymentAmountBadges(appt as any, paymentTransactionsMap, maps);
    // Dropdown amount column only swaps to badge stack for refund/reschedule/fee clarity
    if (!paymentBadgesNeedStack(badges)) return null;
    return badges;
  }

  const content = (
    <>
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
              </div>
            ) : appointments.length === 0 ? (
              <div className="text-center py-8 text-slate-500 text-sm">
                No appointments found
              </div>
            ) : (
        <>
          {/* Items per page selector */}
          <div className="mb-4 px-4">
            <ListToolbar
              stopPropagation
              rowsValue={itemsPerPage}
              onRowsChange={setItemsPerPage}
              searchValue={searchTerm}
              onSearchChange={setSearchTerm}
              searchPlaceholder="Search id, date, customer, services, amount, status…"
              filters={[
                { label: 'All', value: 'all' },
                { label: 'Confirmed', value: 'confirmed' },
                { label: 'Completed', value: 'completed' },
                { label: 'Cancelled', value: 'cancelled' },
                { label: 'Missed', value: 'missed' },
              ]}
              filterValue={listStatusFilter}
              onFilterChange={setListStatusFilter}
              leading={
                <>
                  Showing {appointmentCount === 0 ? 0 : pageSerialStart}-{pageSerialEnd} of{' '}
                  {appointmentCount} appointments
                </>
              }
            />
          </div>

          {searchedAppointments.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-sm px-4">
              No appointments match your search
            </div>
          ) : (
          <div className="overflow-x-auto px-2">
                <Table>
                  <TableHeader>
                    <TableRow className="h-10">
                      <TableHead className="w-10 text-center text-xs px-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSort('date');
                          }}
                          className="inline-flex items-center gap-1"
                        >
                        <span>Sr.</span>
                          <SortIndicator column="date" />
                        </button>
                      </TableHead>
                      <TableHead className="w-36 text-xs px-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSort('appointmentId');
                          }}
                          className="inline-flex items-center gap-1"
                        >
                        <span>Appointment ID</span>
                          <SortIndicator column="appointmentId" />
                        </button>
                      </TableHead>
                      <TableHead className="w-32 text-xs px-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSort('date');
                          }}
                          className="inline-flex items-center gap-1"
                        >
                        <span>Date &amp; Time</span>
                          <SortIndicator column="date" />
                        </button>
                      </TableHead>
                      <TableHead className="w-28 text-xs px-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSort('customer');
                          }}
                          className="inline-flex items-center gap-1"
                        >
                        <span>Customer</span>
                          <SortIndicator column="customer" />
                        </button>
                      </TableHead>
                      <TableHead className="w-40 text-xs px-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSort('services');
                          }}
                          className="inline-flex items-center gap-1"
                        >
                        <span>Services</span>
                          <SortIndicator column="services" />
                        </button>
                      </TableHead>
                      <TableHead className="w-24 text-xs px-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSort('amount');
                          }}
                          className="inline-flex items-center gap-1"
                        >
                        <span>Amount</span>
                          <SortIndicator column="amount" />
                        </button>
                      </TableHead>
                      <TableHead className="w-32 text-xs px-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSort('paymentStatus');
                          }}
                          className="inline-flex items-center gap-1"
                        >
                          <span>Payment Status</span>
                          <SortIndicator column="paymentStatus" />
                        </button>
                      </TableHead>
                      <TableHead className="w-40 text-xs px-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSort('status');
                          }}
                          className="inline-flex items-center gap-1"
                        >
                          <span>Appointment Status</span>
                          <SortIndicator column="status" />
                        </button>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
            <TableBody className="[&_tr:last-child]:border-b-0 [&_tr:last-child]:!border-l-4">
              {pagedDisplayRows.map((row, index) => {
                      const formatMoney = (usd: number) => formatCurrency(convertFromUSD(usd));

                      if (row.kind === 'deal-parent') {
                        const primary = row.primary;
                        const charged =
                          row.appointments.find((a) => a.id === row.pricing.chargedAppointmentId) ||
                          primary;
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
                        const isSingDeal = String(row.deal?.title || '') === 'Single';
                        const singStatusApt = isSingDeal
                          ? pickSingChainStatusAppointment(row.appointments, primary) || primary
                          : null;
                        const packageStatus = singStatusApt
                          ? String(singStatusApt.status || 'confirmed')
                          : getUnifiedPackageStatus(row.appointments);
                        const statusLabel = singStatusApt
                          ? getAppointmentStatusLabel(
                              singStatusApt.status,
                              (singStatusApt as any).notes,
                              getRescheduleHints(singStatusApt as any)
                            )
                          : getAppointmentStatusLabel(packageStatus, null);
                        const displayId =
                          String((primary as any).main_reference_id || '').trim() ||
                          String((primary as any).main_booking?.reference_id || '').trim() ||
                          getAppointmentDisplayId(primary as any); // BUN-/SING- when decorated
                        const isLastRow = index === pagedDisplayRows.length - 1;
                        const statusBorderClass = getStatusEdgeBorder(packageStatus);
                        const lastRowBorderClass = isLastRow
                          ? statusBorderClass.replace('border-l-4', '!border-l-4')
                          : statusBorderClass;
                        const isFocused =
                          focusAppointmentId === primary.id ||
                          row.appointments.some((a) => a.id === focusAppointmentId);
                        const packageIsFinal = isPackageStatusFinal(row.appointments);
                        const packageIsSource = packageHasRescheduleSource(row.appointments);
                        const packageIsTarget = packageHasRescheduleTarget(row.appointments);
                        const packageStatusLocked = packageIsFinal || packageIsSource;
                        const packageRelation = getPackageRescheduleRelationIds(
                          row.appointments,
                          rescheduleLinkMaps
                        );

                        return (
                          <TableRow
                            key={`deal-parent-${row.groupKey}`}
                            data-appointment-row={primary.id}
                            className={`h-auto cursor-pointer transition-colors ${
                              isFocused ? 'bg-violet-50' : 'hover:bg-slate-50'
                            } ${lastRowBorderClass}`}
                            onClick={() => handleSelectDealPackage(row.appointments, primary)}
                          >
                            <TableCell className="text-center text-xs px-2 py-1.5">
                              {appointmentSerialById.get(primary.id) ?? index + 1}
                            </TableCell>
                            <TableCell className="relative px-2 py-1.5 overflow-visible">
                              <AppointmentIdWithRescheduleLink
                                displayId={displayId}
                                fallbackId={primary.id}
                                pairRole={null}
                                rescheduledToId={packageRelation.rescheduledToId}
                                createdFromId={packageRelation.createdFromId}
                                onRescheduledToClick={
                                  packageRelation.rescheduledToAppointmentId
                                    ? () =>
                                        handleJumpToRelatedAppointment(
                                          packageRelation.rescheduledToAppointmentId!
                                        )
                                    : undefined
                                }
                                onCreatedFromClick={
                                  packageRelation.createdFromAppointmentId
                                    ? () =>
                                        handleJumpToRelatedAppointment(
                                          packageRelation.createdFromAppointmentId!
                                        )
                                    : undefined
                                }
                              />
                            </TableCell>
                            <TableCell className="px-2 py-1.5">
                              <div className="flex flex-col gap-0.5">
                                <span className="text-xs whitespace-nowrap">{dateRangeLabel}</span>
                                <span className="text-xs whitespace-nowrap text-slate-600">
                                  Multiple Time Slots
                                </span>
                              </div>
                            </TableCell>
                            <TableCell className="text-xs px-2 py-1.5 whitespace-nowrap">
                              {getCustomerName(primary)}
                            </TableCell>
                            <TableCell className="px-2 py-1.5">
                              <AppointmentServicesCell
                                title={row.deal.title}
                                services={services}
                                getServiceLabel={(service, idx) =>
                                  getPerServiceLabel(primary, service, idx, professionals)
                                }
                              />
                            </TableCell>
                            <TableCell className="text-xs px-2 py-1.5">
                              <DealPackageAmountCell
                                pricing={row.pricing}
                                formatMoney={formatMoney}
                              />
                            </TableCell>
                            <TableCell className="px-2 py-1.5">
                              <PaymentStatusBadge
                                paymentState={paymentState}
                                paymentMethod={payInfo.method}
                                className="text-[10px]"
                              />
                            </TableCell>
                            <TableCell
                              className="px-2 py-1.5"
                              data-row-action="true"
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    className={`h-auto p-0 hover:bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 ${
                                      packageStatusLocked ? 'opacity-50 cursor-not-allowed' : ''
                                    }`}
                                    disabled={packageStatusLocked}
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    data-row-action="true"
                                  >
                                    <div className="flex items-center gap-1">
                                      <Badge
                                        className={`${getStatusColor(packageStatus, (primary as any).notes)} text-[10px] px-1.5 py-0`}
                                      >
                                        {statusLabel}
                                      </Badge>
                                      {!packageStatusLocked && (
                                        <ChevronDown className="h-2.5 w-2.5 text-slate-400" />
                                      )}
                                    </div>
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
                                        handlePackageStatusChangeRequest(
                                          row.appointments,
                                          'confirmed'
                                        );
                                      }}
                                      onClick={(e) => e.stopPropagation()}
                                      className={packageStatus === 'confirmed' ? 'bg-slate-100' : ''}
                                    >
                                      Confirmed
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    disabled={packageStatusLocked}
                                    onSelect={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      if (packageStatusLocked) return;
                                      handlePackageStatusChangeRequest(
                                        row.appointments,
                                        'completed'
                                      );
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
                                      handlePackageStatusChangeRequest(
                                        row.appointments,
                                        'cancelled'
                                      );
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                    className={packageStatus === 'cancelled' ? 'bg-slate-100' : ''}
                                  >
                                    Cancelled
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </TableRow>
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
                      const statusLabel = getAppointmentStatusLabel(
                        appointment.status,
                        (appointment as any).notes,
                        getRescheduleHints(appointment as any)
                      );
                      const dropdownNotes = (appointment as any).notes as string | null;
                      const dropdownHints = getRescheduleHints(appointment as any);
                      const dropdownIsSource = isRescheduleSourceAppointment(
                        dropdownNotes,
                        appointment.status,
                        dropdownHints
                      );
                      const dropdownIsTarget = isRescheduleTargetAppointment(
                        dropdownNotes,
                        dropdownHints
                      );
                      const visitIndex = paginatedAppointments.findIndex((a) => a.id === appointment.id);
                      const pairRole = getReschedulePairRole(paginatedAppointments, Math.max(0, visitIndex), rescheduleLinkMaps);
                      const relation = getRescheduleRelationIds(appointment.id, rescheduleLinkMaps);
                      const displayId = getAppointmentDisplayId(appointment as any);

                      // Final statuses: cannot change status anymore
                      const isFinalStatus = ['completed', 'cancelled', 'no_show'].includes(appointment.status || '');
                      
                      const totalAmountUSD = Number((appointment as any).total_amount || 0);
                      const formattedAmount = formatCurrency(convertFromUSD(totalAmountUSD));
                      const chainPaymentRecords = dropdownIsTarget
                        ? collectChainPaymentRecords(
                            appointment.id,
                            rescheduleLinkMaps.targetToSourceId,
                            paymentTransactionsMap
                          )
                        : paymentTransactionsMap[appointment.id] || [];
                      const rescheduleFeeUSD = chainPaymentRecords
                        .filter((p: any) => p.direction === 'charge' && p.payment_type === 'reschedule_fee')
                        .reduce((sum: number, p: any) => sum + Number(p.amount_usd || 0), 0);
                      const paymentStatusState =
                        dropdownIsSource && method?.toLowerCase() === 'card'
                          ? 'COLLECTED'
                          : paymentState;

                      const handleRowClick = (event: React.MouseEvent<HTMLTableRowElement>) => {
                        if ((event.target as HTMLElement).closest('[data-row-action="true"]')) {
                          return;
                        }
                        handleSelectAppointment(appointment);
                      };

                const isLastRow = index === pagedDisplayRows.length - 1;
                const statusBorderClass = getStatusEdgeBorder(appointment.status);
                // For last row, ensure left border is preserved with correct color
                const lastRowBorderClass = isLastRow 
                  ? statusBorderClass.replace('border-l-4', '!border-l-4')
                  : statusBorderClass;

                      return (
                        <TableRow
                          key={appointment.id}
                          data-appointment-row={appointment.id}
                          onClick={handleRowClick}
                    className={`h-auto cursor-pointer transition-colors ${
                      focusAppointmentId === appointment.id ? 'bg-violet-50' : 'hover:bg-slate-50'
                    } ${lastRowBorderClass} ${
                      pairRole === 'start' || pairRole === 'middle' ? 'border-b-violet-100' : ''
                    }`}
                        >
                          <TableCell className="text-center text-xs px-2 py-1.5">
                            {appointmentSerialById.get(appointment.id) ?? index + 1}
                          </TableCell>
                          <TableCell className="relative px-2 py-1.5 overflow-visible">
                            <RescheduleConnector role={pairRole} />
                            <AppointmentIdWithRescheduleLink
                              displayId={displayId}
                              fallbackId={appointment.id}
                              pairRole={pairRole}
                              rescheduledToId={relation.rescheduledToId}
                              createdFromId={relation.createdFromId}
                              onRescheduledToClick={
                                relation.rescheduledToAppointmentId
                                  ? () => handleJumpToRelatedAppointment(relation.rescheduledToAppointmentId!)
                                  : undefined
                              }
                              onCreatedFromClick={
                                relation.createdFromAppointmentId
                                  ? () => handleJumpToRelatedAppointment(relation.createdFromAppointmentId!)
                                  : undefined
                              }
                            />
                          </TableCell>
                    <TableCell className="px-2 py-1.5">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs whitespace-nowrap">
                                {format(new Date(appointment.appointment_date), 'MMM d')}
                              </span>
                              <span className="text-xs whitespace-nowrap text-slate-600">
                                {timeRange.label ||
                                  (timeRange.end ? `${timeRange.start} - ${timeRange.end}` : timeRange.start)}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs px-2 py-1.5 whitespace-nowrap">
                            {getCustomerName(appointment)}
                          </TableCell>
                    <TableCell className="px-2 py-1.5">
                            <AppointmentServicesCell
                              services={services}
                              getServiceLabel={(service, index) =>
                                getPerServiceLabel(appointment, service, index, professionals)
                              }
                              emptyLabel={(appointment as any).professional_name || 'Unassigned'}
                            />
                          </TableCell>
                          <TableCell className="text-xs px-2 py-1.5">
                            {(() => {
                              const badges = getPaymentBadgesForAmount(appointment);
                              if (badges) {
                                return (
                                  <PaymentAmountBadges
                                    badges={badges}
                                    formatMoney={(usd) => formatCurrency(convertFromUSD(usd))}
                                    size="sm"
                                    className="items-start"
                                  />
                                );
                              }
                              return (
                                <div className="flex flex-col gap-0.5">
                                  <span className="whitespace-nowrap">{formattedAmount}</span>
                                  {dropdownIsTarget && rescheduleFeeUSD > 0 && (
                                    <span className="text-[10px] font-medium text-purple-600 whitespace-nowrap">
                                      +{formatCurrency(convertFromUSD(rescheduleFeeUSD))} Reschedule Fee
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </TableCell>
                          <TableCell className="px-2 py-1.5">
                            <PaymentStatusBadge
                              paymentState={paymentStatusState}
                              paymentMethod={method}
                              className="text-[10px]"
                            />
                          </TableCell>
                          <TableCell 
                            className="px-2 py-1.5" 
                            data-row-action="true"
                            onClick={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                          >
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  className={`h-auto p-0 hover:bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 ${(dropdownIsSource || isFinalStatus) ? 'opacity-50 cursor-not-allowed' : ''}`}
                                  disabled={dropdownIsSource || isFinalStatus}
                                  onClick={(e) => e.stopPropagation()}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  data-row-action="true"
                                >
                                  <div className="flex items-center gap-1">
                                    <Badge className={`${getStatusColor(appointment.status, (appointment as any).notes)} text-[10px] px-1.5 py-0`}>
                                      {statusLabel}
                                    </Badge>
                                    {!(dropdownIsSource || isFinalStatus) && <ChevronDown className="h-2.5 w-2.5 text-slate-400" />}
                                  </div>
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent 
                                align="end" 
                                onCloseAutoFocus={(e) => e.preventDefault()}
                                onClick={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                              >
                                {!dropdownIsTarget && (
                                <DropdownMenuItem
                                    disabled={dropdownIsSource || isFinalStatus}
                                  onSelect={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                      if (dropdownIsSource || isFinalStatus) return;
                                    handleStatusChangeRequest(appointment.id, 'confirmed');
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  className={appointment.status === 'confirmed' ? 'bg-slate-100' : ''}
                                >
                                  Confirmed
                                </DropdownMenuItem>
                                )}
                                <DropdownMenuItem
                                  disabled={dropdownIsSource || isFinalStatus}
                                  onSelect={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (dropdownIsSource || isFinalStatus) return;
                                      handleStatusChangeRequest(appointment.id, 'completed');
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  className={appointment.status === 'completed' ? 'bg-slate-100' : ''}
                                >
                                  Completed
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  disabled={dropdownIsSource || isFinalStatus}
                                  onSelect={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (dropdownIsSource || isFinalStatus) return;
                                    handleStatusChangeRequest(appointment.id, 'cancelled');
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  className={appointment.status === 'cancelled' ? 'bg-slate-100' : ''}
                                >
                                  Cancelled
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  disabled={dropdownIsSource || isFinalStatus}
                                  onSelect={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (dropdownIsSource || isFinalStatus) return;
                                    handleStatusChangeRequest(appointment.id, 'no_show');
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  className={appointment.status === 'no_show' ? 'bg-slate-100' : ''}
                                >
                                  Missed
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>

          {/* Pagination controls */}
          {totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-3 sm:px-4 py-2 border-t border-slate-100 bg-slate-50/60">
              <p className="text-[10px] sm:text-[11px] text-slate-500">
                Page{' '}
                <span className="font-semibold text-slate-700">
                  {currentPage}
                </span>{' '}
                of{' '}
                <span className="font-semibold text-slate-700">
                  {totalPages}
                </span>
              </p>
              <div className="inline-flex gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="h-6 sm:h-7 px-2 text-[10px] sm:text-[11px]"
                >
                  Prev
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="h-6 sm:h-7 px-2 text-[10px] sm:text-[11px]"
                >
                  Next
                </Button>
              </div>
              </div>
            )}
          </div>
          )}
        </>
      )}
    </>
  );

  const overlayDialogs = (
    <>
        <AppointmentDetailSheet
          open={detailSheetOpen}
          onOpenChange={handleDetailSheetOpenChange}
          appointment={selectedAppointment}
          getStatusColor={getStatusColor}
          onStatusUpdate={fetchAppointments}
        onStatusChange={updateAppointmentStatus}
        onPackageStatusChange={updatePackageStatus}
        dealContext={dealContext}
        onOpenDealSibling={handleJumpToRelatedAppointment}
        packageAppointments={packageSheetAppointments}
        startOnPackageOverview={startOnPackageOverview}
        onPackageVisitSelect={handlePackageVisitSelect}
        catalogProfessionals={professionals}
      />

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

      <AlertDialog open={statusChangeDialog.open} onOpenChange={(open) => {
        if (!open) {
          setStatusChangeDialog(emptyStatusDialog());
        }
      }}>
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
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="dropdown-cancel-reason" className="text-sm text-slate-700">
                  {statusChangeDialog.newStatus === 'no_show' ? (
                    'Reason / Note (optional)'
                  ) : (
                    <>
                      Reason for cancellation <span className="text-red-500">*</span>
                    </>
                  )}
                </Label>
                <CharCount
                  length={statusChangeDialog.reason.length}
                  max={
                    statusChangeDialog.newStatus === 'no_show'
                      ? FORM_LIMITS.missedNote.max
                      : FORM_LIMITS.cancelReason.max
                  }
                />
              </div>
              <Textarea
                id="dropdown-cancel-reason"
                value={statusChangeDialog.reason}
                maxLength={
                  statusChangeDialog.newStatus === 'no_show'
                    ? FORM_LIMITS.missedNote.max
                    : FORM_LIMITS.cancelReason.max
                }
                onChange={(e) => {
                  const maxLen =
                    statusChangeDialog.newStatus === 'no_show'
                      ? FORM_LIMITS.missedNote.max
                      : FORM_LIMITS.cancelReason.max;
                  setStatusChangeDialog((prev) => ({ ...prev, reason: clampText(e.target.value, maxLen) }));
                }}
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
    </>
  );

  if (useSheet) {
    return (
      <>
        <Sheet open={isOpen} onOpenChange={onClose}>
          <SheetContent 
            side="right" 
            className="w-full sm:max-w-4xl overflow-y-auto" 
            data-details-card="appointments"
            onClick={(e: React.MouseEvent) => e.stopPropagation()}
            onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
            onInteractOutside={(e) => {
              const target = e.target as HTMLElement | null;
              if (
                target?.closest('[data-radix-dropdown-menu-content]') ||
                target?.closest('[role="menu"]') ||
                target?.closest('[role="alertdialog"]')
              ) {
                e.preventDefault();
              }
            }}
          >
            <SheetHeader>
              <SheetTitle>{title}</SheetTitle>
            </SheetHeader>
            <div className="mt-6">
              {content}
            </div>
          </SheetContent>
        </Sheet>
        {overlayDialogs}
      </>
    );
  }

  return (
    <>
      <div className="mt-4">
        <Card 
          className="w-full overflow-hidden" 
          data-details-card="appointments"
          onClick={(e: React.MouseEvent) => e.stopPropagation()}
          onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
        >
          <CardHeader className="flex flex-row items-center justify-between pb-2 gap-4">
            <CardTitle className="text-base font-semibold text-slate-900 flex-shrink-0">
              {title}
            </CardTitle>
            <button
              type="button"
              onClick={onClose}
              className="text-red-500 hover:text-red-700 transition-colors font-bold text-lg leading-none w-6 h-6 flex items-center justify-center rounded hover:bg-red-50 flex-shrink-0"
              aria-label="Close"
            >
              ×
            </button>
          </CardHeader>
          <CardContent className="p-0">
            {content}
          </CardContent>
        </Card>
      </div>
      {overlayDialogs}
    </>
  );
}
