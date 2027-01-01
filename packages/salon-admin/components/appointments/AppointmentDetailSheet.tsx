'use client';

import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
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
import { Phone, Mail, ChevronDown, UserRoundCog } from 'lucide-react';
import { PolicyFeeHistoryRow } from '@/components/payments/PolicyFeeHistoryRow';
import {
  getPolicyFeeCollectionStatus,
  policyFeeTypeLabel,
  wasPaidAsOutstandingDues,
} from '@/lib/policy-fee-display';
import {
  AppointmentBranchLabel,
  resolveAppointmentBranchName,
} from '@/components/appointments/AppointmentBranchLabel';
import { AppointmentWithDetails } from '@/lib/database.types';
import { format, addMinutes, subDays } from 'date-fns';
import { getAppointmentDisplayRange, getServiceTimeWindows } from '@/lib/appointment-segments-time';
import { useCurrency } from '@/lib/currency-context';
import { api, asList, fetchAllPages } from '@/lib/api-client';
import { FORM_LIMITS, clampText } from '@/lib/form-limits';
import { CharCount } from '@/components/ui/char-count';
import { formatApiDateTime } from '@/lib/format-api-datetime';
import { useToast } from '@/hooks/use-toast';
import { useRequireBranchAction } from '@/hooks/useRequireBranchAction';
import { AdjustAppointmentDialog } from '@/components/appointments/AdjustAppointmentDialog';
import {
  type AuthNamesMap,
  getCustomerContactDetails,
  getCustomerDisplayName,
} from '@/lib/customer-display';
import {
  getActivePackageSiblings,
  getAppointmentVisitAmountBreakdown,
  getDealVisitInfo,
  getGroupVisitDayNumber,
  getPackageGenerationVisits,
  isDealSiblingRescheduleSource,
  isOfferPackageManageAll,
  isPerDayGroupBooking,
  resolveLiveMultiDayVisitNumbering,
  resolvePackageManageMode,
  type DealContext,
} from '@/lib/offer-display';
import {
  buildMultiDayBookingChargeNote,
  buildPerDayVisitHistoryRows,
  getPerDayHistoryChargeAmount,
  getPerDayHistoryChargeLabel,
} from '@/lib/multi-day-payment-display';
import { OfferPackageCancelNotice } from '@/components/appointments/OfferPackageCancelNotice';
import { useSalon, useScopedSalonId } from '@/lib/salon-context';
import {
  getServiceProfessionalId,
  resolveServiceStaffName,
  type StaffCatalogEntry,
} from '@/lib/appointment-staff';
import {
  appointmentNotesAreDescriptive,
  formatAppointmentNotesForDisplay,
} from '@/lib/appointment-notes-display';
import {
  findStoredTaxInfo,
  formatTaxPercentLabel,
} from '@/lib/tax-calculator';
import {
  DealParentDetailSection,
  PackagePriceBreakdownLines,
  buildDealPackagePriceBreakdown,
  getDealDateRangeLabel,
  getUnifiedPackageStatus,
  isPackageStatusFinal,
  packageHasRescheduleSource,
  packageHasRescheduleTarget,
} from '@/components/appointments/DealParentBlock';
import { cn } from '@/lib/utils';

interface AppointmentDetailSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment: AppointmentWithDetails | null;
  getStatusColor: (status: string, notes?: string | null) => string;
  onStatusUpdate?: () => void;
  /** Prefer parent handler so refund / lock rules stay consistent with the table */
  onStatusChange?: (id: string, status: string, reason?: string) => void;
  /** Mark unpaid cash as collected (visit share for offer packages). Does not change status. */
  onPaymentStatusChange?: (appointmentId: string, status: string) => void | Promise<void>;
  /** Update every visit in a deal package to the same status */
  onPackageStatusChange?: (visits: AppointmentWithDetails[], status: string, reason?: string) => void;
  authNamesMap?: AuthNamesMap;
  dealContext?: DealContext | null;
  onOpenDealSibling?: (appointmentId: string) => void;
  /** When opening from package row: all visits in the deal */
  packageAppointments?: AppointmentWithDetails[] | null;
  /** Start on package overview instead of a visit */
  startOnPackageOverview?: boolean;
  /** Notify parent when user picks a package day (so list selection can sync) */
  onPackageVisitSelect?: (appointment: AppointmentWithDetails) => void;
  catalogProfessionals?: StaffCatalogEntry[];
}

function safeJsonParse<T = any>(value: T): T {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as T;
  } catch (err) {
    console.warn('Failed to parse JSON value', err);
    return value;
  }
}

function getServicesArray(services: any): any[] {
  if (!services) return [];
  const parsed = safeJsonParse(services);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray((parsed as any).items)) return (parsed as any).items;
    if (Array.isArray((parsed as any).data)) return (parsed as any).data;
    if (Array.isArray((parsed as any).services)) return (parsed as any).services;
  }
  return [];
}

function getTimeRange(appt: AppointmentWithDetails): {
  start: string;
  end: string;
  label: string;
  hasMultipleTimes: boolean;
  shortLabel: string;
} {
  const range = getAppointmentDisplayRange(appt);
  return {
    start: range.start,
    end: range.end,
    label: range.label,
    hasMultipleTimes: range.hasMultipleTimes,
    shortLabel: range.shortLabel,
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

function getCustomerType(appointment: AppointmentWithDetails): string {
  if ((appointment as any).user_id || (appointment as any).profile_id) {
    return 'Registered';
  }
  if (getWalkinContact(appointment)) {
    return 'Walk-In';
  }
  return 'Un-Registered';
}

// This function is kept for backward compatibility but will be replaced with currency-aware formatting
function getTotalAmountPKR(appt: AppointmentWithDetails): string {
  return `PKR ${Number((appt as any).total_amount || 0).toFixed(2)}`;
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

function pickNumberValue(...values: any[]): number | null {
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const num = Number(value);
    if (!Number.isNaN(num)) {
      return num;
    }
  }
  return null;
}

function getServiceDuration(service: any): number {
  return (
    pickNumberValue(
      service?.duration_minutes,
      service?.durationMinutes,
      service?.duration,
      service?.duration_min,
      service?.duration_value,
      service?.durationMins,
      service?.durationMinutes,
      service?.durationInMinutes,
      service?.duration_in_minutes,
      service?.service_duration,
      service?.service_duration_minutes,
      service?.payload?.duration_minutes,
      service?.payload?.duration,
      service?.service_payload?.duration_minutes,
      service?.service_payload?.duration,
      service?.service?.duration_minutes,
      service?.service?.duration,
      service?.metadata?.duration_minutes
    ) || 0
  );
}

function getServicePrice(service: any): number {
  return (
    pickNumberValue(
      service?.price,
      service?.service_price,
      service?.price_from,
      service?.price_to,
      service?.priceFrom,
      service?.priceTo,
      service?.total,
      service?.total_price,
      service?.total_amount,
      service?.amount,
      service?.price_value,
      service?.payload?.price,
      service?.payload?.amount,
      service?.service_payload?.price,
      service?.service_payload?.amount,
      service?.pricing?.price,
      service?.pricing?.amount,
      service?.service?.price_from,
      service?.service?.price_to,
      service?.service?.price,
      service?.servicePrice,
      service?.servicePrice?.amount,
      service?.line_total,
      service?.line_total_amount,
      service?.payment?.amount,
      service?.payment?.price
    ) || 0
  );
}

function getAppointmentDuration(appt: AppointmentWithDetails, services: any[]): number {
  const appointmentLevelDuration = pickNumberValue(
    (appt as any).duration_minutes,
    (appt as any).duration
  );

  if (appointmentLevelDuration && appointmentLevelDuration > 0) {
    return appointmentLevelDuration;
  }

  if (services.length === 0) return 0;

  const servicesDuration = services.reduce((sum, service) => sum + getServiceDuration(service), 0);
  return servicesDuration || 0;
}

function getAssignedProfessionalIds(appt: AppointmentWithDetails | null | undefined, services: any[]): string[] {
  const ids: string[] = [];
  const push = (value?: unknown) => {
    if (value == null || value === 'any' || value === 'unassigned') return;
    const id = String(value).trim();
    if (id && !ids.includes(id)) ids.push(id);
  };

  services.forEach((service, index) => {
    push(getServiceProfessionalId(service, appt, index));
  });

  const segments = ((appt as any)?.appointment_segments || []) as any[];
  segments.forEach((segment) => push(segment?.professional_id));
  push((appt as any)?.professional_id);

  return ids;
}

function catalogFromMap(professionalsMap?: Record<string, any>): StaffCatalogEntry[] {
  return Object.values(professionalsMap || {})
    .map((pro: any) => ({
      id: String(pro?.id || ''),
      name: pro?.name || null,
    }))
    .filter((pro) => pro.id);
}

function extractProfessionalEntries(
  appt: AppointmentWithDetails,
  services: any[],
  professionalsMap?: Record<string, any>
) {
  type Entry = { id: string; name: string; role?: string; image?: string | null };
  const entries = new Map<string, Entry>();
  const catalog = catalogFromMap(professionalsMap);

  const lookup = (id: string | null | undefined) => {
    if (!id) return null;
    return professionalsMap?.[id] || professionalsMap?.[String(id)] || null;
  };

  const addResolved = (id: string | null, service: any, index: number) => {
    if (!id || id === 'any') return;
    const catalogPro = lookup(id);
    const name =
      resolveServiceStaffName(service, appt, { serviceIndex: index, professionals: catalog }) ||
      catalogPro?.name ||
      service?.professional?.name ||
      service?.selectedProfessional?.name ||
      service?.professional_name ||
      (id ? 'Professional' : null);
    if (!name) return;
    const role =
      catalogPro?.role ||
      service?.professional?.role ||
      service?.selectedProfessional?.role ||
      service?.professional_role ||
      undefined;
    const image =
      catalogPro?.image_url ||
      catalogPro?.image ||
      service?.professional?.image_url ||
      service?.selectedProfessional?.image ||
      null;
    const existing = entries.get(id);
    if (!existing) {
      entries.set(id, { id, name, role, image });
      return;
    }
    if (!existing.role && role) existing.role = role;
    if (!existing.image && image) existing.image = image;
    if (existing.name === 'Unassigned' && name) existing.name = name;
  };

  services.forEach((service, index) => {
    addResolved(getServiceProfessionalId(service, appt, index), service, index);
  });

  const assignedIds = getAssignedProfessionalIds(appt, services);
  assignedIds.forEach((id) => {
    if (entries.has(id)) return;
    const catalogPro = lookup(id);
    if (catalogPro?.name) {
      entries.set(id, {
        id,
        name: catalogPro.name,
        role: catalogPro.role,
        image: catalogPro.image_url || catalogPro.image || null,
      });
    }
  });

  const list = Array.from(entries.values()).filter(
    (entry) => entry.name && entry.name !== 'Unassigned'
  );
  if (list.length > 0) return list;

  if (assignedIds.length > 0) {
    return assignedIds.map((id) => {
      const catalogPro = lookup(id);
      return {
        id,
        name: catalogPro?.name || 'Professional',
        role: catalogPro?.role,
        image: catalogPro?.image_url || catalogPro?.image || null,
      };
    });
  }

  return [{
    id: 'unassigned',
    name: 'Unassigned',
    role: undefined,
    image: null,
  }];
}

import { 
  getPaymentMethodLabel,
  getAppointmentStatusLabel,
  getRescheduleHints,
  isRescheduleSourceAppointment,
  isRescheduleTargetAppointment,
  getRescheduledFromId,
  derivePaymentState,
  resolveCancelOrRescheduleBy,
} from '@/lib/payment-status';
import { formatDisplayPhone } from '@/lib/phone-utils';
import { PaymentStatusBadge } from '@/components/appointments/PaymentColumnBadges';
import { resolvePaymentIdDisplay } from '@/lib/payment-id-display';
import { CancelOrRescheduleByCallout } from '@/components/appointments/CancelOrRescheduleByCallout';

function getCustomerAvatar(appt: AppointmentWithDetails, services: any[]) {
  const profile = (appt as any).profiles;
  const candidates = [
    profile?.profile_image_url,
    profile?.avatar_url,
    profile?.image_url,
    profile?.photo,
  ];
  const firstServiceCustomerImage =
    services[0]?.customer?.image ||
    services[0]?.customer?.avatar ||
    services[0]?.customer?.photo ||
    services[0]?.customer_image;
  if (firstServiceCustomerImage) candidates.push(firstServiceCustomerImage);
  return candidates.find((url) => typeof url === 'string' && url.length > 0) || null;
}

function getProfessionalAvatarImage(entry: { image?: string | null }) {
  return entry?.image || null;
}

function getServiceProfessionalImage(service: any) {
  return (
    service?.professional_image ||
    service?.professional?.image ||
    service?.selectedProfessional?.image ||
    service?.assigned_professional_image ||
    service?.staff_image ||
    service?.professional_image_url ||
    null
  );
}

function getSortedAppointmentSegments(appointmentSegments: any[]): any[] {
  if (!Array.isArray(appointmentSegments) || appointmentSegments.length === 0) return [];
  return [...appointmentSegments].sort((a, b) =>
    String(a?.start_time || '').localeCompare(String(b?.start_time || ''))
  );
}

function getServiceProfessionalFromSegments(
  service: any,
  appointmentSegments: any[],
  serviceIndex: number
): { name: string; id?: string; image?: string | null } | null {
  if (!appointmentSegments || appointmentSegments.length === 0) return null;

  const sorted = getSortedAppointmentSegments(appointmentSegments);
  const segment =
    appointmentSegments.find(
      (seg: any) =>
        seg.service_index === serviceIndex ||
        seg.service_id === service?.service_id ||
        seg.service_id === service?.id
    ) || sorted[serviceIndex];

  if (segment?.professional_id) {
    return {
      id: segment.professional_id,
      name: segment.professional_name || '',
      image: segment.professional_image || null,
    };
  }

  return null;
}

function resolveServiceProfessionalDisplay(
  service: any,
  serviceIndex: number,
  appointment: AppointmentWithDetails | null,
  appointmentSegments: any[],
  professionalsMap: Record<string, any>
): { name: string; image: string | null } {
  const segmentProfessional = getServiceProfessionalFromSegments(
    service,
    appointmentSegments,
    serviceIndex
  );
  const professionalId = getServiceProfessionalId(service, appointment, serviceIndex);
  const catalogPro = professionalId
    ? professionalsMap[professionalId] || professionalsMap[String(professionalId)]
    : null;
  const name =
    resolveServiceStaffName(service, appointment, {
      serviceIndex,
      professionals: catalogFromMap(professionalsMap),
    }) ||
    catalogPro?.name ||
    segmentProfessional?.name ||
    '';

  return {
    name: name || (professionalId ? 'Professional' : 'Unassigned'),
    image:
      catalogPro?.image_url ||
      catalogPro?.image ||
      segmentProfessional?.image ||
      getServiceProfessionalImage(service) ||
      null,
  };
}

function getServiceProfessionalIdentifiers(service: any): string[] {
  const ids: string[] = [];
  const push = (value?: unknown) => {
    if (value == null || value === 'any' || value === 'unassigned') return;
    const id = String(value).trim();
    if (id) ids.push(id);
  };
  push(service?.professional_id);
  push(service?.professional?.id);
  push(service?.selectedProfessional?.id);
  push(service?.assigned_professional_id);
  push(service?.staff_id);
  if (Array.isArray(service?.professionalIds)) {
    service.professionalIds.forEach(push);
  }
  if (Array.isArray(service?.professional_ids)) {
    service.professional_ids.forEach(push);
  }
  return ids;
}

function findEntryIdForService(
  service: any,
  entries: Array<{ id: string; name: string; role?: string }>
) {
  const candidateIds = getServiceProfessionalIdentifiers(service);
  for (const id of candidateIds) {
    const match = entries.find((entry) => String(entry.id) === String(id));
    if (match) return match.id;
  }
  const serviceName = (
    service?.professional_name ||
    service?.professional?.name ||
    service?.selectedProfessional?.name ||
    service?.assigned_professional_name ||
    service?.staff_name ||
    ''
  ).trim();
  if (serviceName) {
    const lower = serviceName.toLowerCase();
    const match = entries.find((entry) => entry.name.trim().toLowerCase() === lower);
    if (match) return match.id;
  }
  return entries[0]?.id || null;
}

function computeProfessionalSlots(
  appt: AppointmentWithDetails,
  services: any[],
  entries: Array<{ id: string; name: string }>,
  fallbackDuration: number
) {
  const slots: Record<
    string,
    Array<{ start: Date; end: Date; serviceName: string }>
  > = {};
  entries.forEach((entry) => {
    slots[entry.id] = [];
  });

  const baseDateStr = (appt as any).appointment_date;
  const startTimeStr = (appt as any).start_time || (appt as any).appointment_time || '00:00';
  if (!baseDateStr || !entries.length) {
    return slots;
  }

  const segments = getSortedAppointmentSegments((appt as any).appointment_segments || []);
  if (segments.length > 0 && segments.length === services.length) {
    segments.forEach((segment, index) => {
      const matched = entries.find(
        (entry) => String(entry.id) === String(segment.professional_id)
      );
      const entryId = matched?.id || findEntryIdForService(services[index], entries);
      if (!entryId) return;
      const start = new Date(`${baseDateStr}T${segment.start_time || startTimeStr}`);
      const end = segment.end_time
        ? new Date(`${baseDateStr}T${segment.end_time}`)
        : addMinutes(start, Number(segment.duration_minutes || 0));
      slots[entryId] = slots[entryId] || [];
      slots[entryId].push({
        start,
        end,
        serviceName: services[index]?.service_name || services[index]?.name || 'Service',
      });
    });
    return slots;
  }

  let cursor = new Date(`${baseDateStr}T${startTimeStr}`);

  services.forEach((service) => {
    const duration = getServiceDuration(service) || fallbackDuration || 0;
    const start = new Date(cursor);
    const end = duration > 0 ? addMinutes(start, duration) : new Date(start);
    const entryId = findEntryIdForService(service, entries);
    if (entryId) {
      slots[entryId] = slots[entryId] || [];
      slots[entryId].push({
        start,
        end,
        serviceName: service?.service_name || service?.name || 'Service',
      });
    }
    if (duration > 0) {
      cursor = new Date(end);
    }
  });

  return slots;
}

function formatSlotTime(date: Date) {
  return format(date, 'h:mm a');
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

/** Completed / Missed stay disabled until appointment start time. */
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

function getInitials(name: string) {
  if (!name) return '—';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

function AvatarPreview({
  name,
  imageUrl,
  size = 'md',
}: {
  name: string;
  imageUrl?: string | null;
  size?: 'sm' | 'md';
}) {
  const dimension = size === 'sm' ? 'h-8 w-8 text-xs' : 'h-12 w-12 text-sm';
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={name}
        className={`${dimension} rounded-full object-cover border border-[var(--admin-border)] bg-white`}
      />
    );
  }
  return (
    <div
      className={`${dimension} rounded-full bg-slate-200 text-slate-600 flex items-center justify-center font-semibold uppercase`}
    >
      {getInitials(name)}
    </div>
  );
}

export function AppointmentDetailSheet({
  open,
  onOpenChange,
  appointment,
  getStatusColor,
  onStatusUpdate,
  onStatusChange,
  onPaymentStatusChange,
  onPackageStatusChange,
  authNamesMap = {},
  dealContext = null,
  onOpenDealSibling,
  packageAppointments = null,
  startOnPackageOverview = false,
  onPackageVisitSelect,
  catalogProfessionals = [],
}: AppointmentDetailSheetProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { toast } = useToast();
  const { requireBranch } = useRequireBranchAction();
  const { salonReady, salons } = useSalon();
  const scopedSalonId = useScopedSalonId();
  const salonNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const salon of salons || []) {
      if (salon?.id && salon.name) map.set(salon.id, salon.name);
    }
    return map;
  }, [salons]);
  const [professionalsMap, setProfessionalsMap] = useState<Record<string, any>>({});
  const [paymentHistory, setPaymentHistory] = useState<any[]>([]);
  const [paymentHistoryLoading, setPaymentHistoryLoading] = useState(false);
  const [expandedPaymentIds, setExpandedPaymentIds] = useState<Set<string>>(new Set());
  const [linkedAppointment, setLinkedAppointment] = useState<any | null>(null);
  const [linkedAppointmentLoading, setLinkedAppointmentLoading] = useState(false);
  /** Group sibling APT-… ids for Notes (package / multi-day). */
  const [fetchedRelatedRefs, setFetchedRelatedRefs] = useState<string[]>([]);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustMode, setAdjustMode] = useState<'professional' | 'time' | 'both'>('both');
  /** 'overview' = package summary; otherwise appointment id for a visit day */
  const [packageTab, setPackageTab] = useState<'overview' | string>('overview');
  const [statusConfirm, setStatusConfirm] = useState<{
    open: boolean;
    newStatus: string | null;
    isPackage: boolean;
    reason: string;
    requireReason: boolean;
    isOfferPackageAction: boolean;
    /** When set, cancel applies to these visits (offer package siblings) */
    packageVisitsOverride: AppointmentWithDetails[] | null;
  }>({
    open: false,
    newStatus: null,
    isPackage: false,
    reason: '',
    requireReason: false,
    isOfferPackageAction: false,
    packageVisitsOverride: null,
  });

  const emptyStatusConfirm = () => ({
    open: false as const,
    newStatus: null,
    isPackage: false,
    reason: '',
    requireReason: false,
    isOfferPackageAction: false,
    packageVisitsOverride: null,
  });
  const [missedFeePreview, setMissedFeePreview] = useState<{
    feeAmount: number;
    refundAmount: number;
    collectionMode: string;
    feePercentage: number | null;
  } | null>(null);
  const [missedFeePreviewLoading, setMissedFeePreviewLoading] = useState(false);
  const [salonTaxOptions, setSalonTaxOptions] = useState<{
    salonTaxPercent: number | null;
    salonTaxEnabled: boolean;
  }>({ salonTaxPercent: null, salonTaxEnabled: false });

  useEffect(() => {
    if (!open || !salonReady) return;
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
  }, [open, salonReady, scopedSalonId]);

  const packageVisitsAll = packageAppointments?.length
    ? [...packageAppointments].sort((a, b) => {
        const da = `${a.appointment_date || ''}T${(a as any).appointment_time || (a as any).start_time || ''}`;
        const db = `${b.appointment_date || ''}T${(b as any).appointment_time || (b as any).start_time || ''}`;
        return da.localeCompare(db);
      })
    : [];

  // Tabs / visit pickers: one reschedule generation only (never closed + replacement mixed).
  const packageTabAnchor =
    (packageTab !== 'overview' &&
      packageVisitsAll.find((v) => v.id === packageTab)) ||
    appointment ||
    packageVisitsAll.find((v) => !isDealSiblingRescheduleSource(v as any)) ||
    packageVisitsAll[0] ||
    null;
  const packageVisits = getPackageGenerationVisits(
    packageTabAnchor as any,
    packageVisitsAll as any[]
  ) as AppointmentWithDetails[];

  const isPackageSheet = packageVisitsAll.length > 0;

  useEffect(() => {
    if (!open) return;
    if (startOnPackageOverview && isPackageSheet) {
      setPackageTab('overview');
      return;
    }
    if (appointment?.id) {
      setPackageTab(appointment.id);
    } else if (isPackageSheet) {
      setPackageTab('overview');
    }
  }, [open, appointment?.id, startOnPackageOverview, isPackageSheet, packageVisitsAll.map((v) => v.id).join(',')]);

  // If selected tab is outside this generation, snap back to overview or first tab visit.
  useEffect(() => {
    if (!open || !isPackageSheet) return;
    if (packageTab === 'overview') return;
    if (packageVisits.some((v) => v.id === packageTab)) return;
    setPackageTab(packageVisits[0]?.id || 'overview');
  }, [open, isPackageSheet, packageTab, packageVisits.map((v) => v.id).join(',')]);

  const showingPackageOverview = isPackageSheet && packageTab === 'overview';
  const activeDetailAppointment: AppointmentWithDetails | null =
    isPackageSheet && packageTab !== 'overview'
      ? packageVisitsAll.find((v) => v.id === packageTab) ||
        packageVisits.find((v) => v.id === packageTab) ||
        null
      : showingPackageOverview
        ? null
        : appointment;

  // Fetch the linked (source or target) appointment via the notes field
  useEffect(() => {
    if (!activeDetailAppointment) {
      setLinkedAppointment(null);
      return;
    }

    const notes = (activeDetailAppointment as any).notes as string | null;
    const hints = getRescheduleHints(activeDetailAppointment as any);
    const isSource = isRescheduleSourceAppointment(notes, activeDetailAppointment.status, hints);
    const isTarget = isRescheduleTargetAppointment(notes, hints);

    if (!isSource && !isTarget) {
      setLinkedAppointment(null);
      return;
    }

    const fetchLinked = async () => {
      setLinkedAppointmentLoading(true);
      try {
        if (isTarget) {
          const sourceId = getRescheduledFromId(notes, hints);
          if (!sourceId) {
            setLinkedAppointment(null);
            return;
          }
          const data = (await api.appointment(sourceId).catch(() => null)) as any;
          setLinkedAppointment(data || null);
        } else if (isSource) {
          const toId = hints.rescheduled_to_id
            ? String(hints.rescheduled_to_id).trim()
            : '';
          if (toId) {
            const data = (await api.appointment(toId).catch(() => null)) as any;
            setLinkedAppointment(data || null);
          } else {
            const rows = await fetchAllPages<any>((page, pageSize) =>
              api.appointments({
                page,
                pageSize,
                from: format(subDays(new Date(), 365), 'yyyy-MM-dd'),
              })
            );
            const data =
              rows.find((row: any) =>
                String(row.notes || '').includes(
                  `[RESCHEDULED_FROM:${activeDetailAppointment.id}]`
                )
              ) ||
              rows.find(
                (row: any) =>
                  String(row.rescheduled_from_id || '') === activeDetailAppointment.id
              ) ||
              null;
            setLinkedAppointment(data);
          }
        }
      } catch {
        setLinkedAppointment(null);
      } finally {
        setLinkedAppointmentLoading(false);
      }
    };

    fetchLinked();
  }, [activeDetailAppointment?.id]);

  // Resolve sibling APT IDs for Notes ([Day N] / [Visit N]) so we never show a vague package line.
  useEffect(() => {
    if (!open) {
      setFetchedRelatedRefs([]);
      return;
    }
    if (packageVisits.length > 1) {
      setFetchedRelatedRefs([]);
      return;
    }
    const focus = activeDetailAppointment || appointment;
    const groupId = String((focus as any)?.group_booking_id || '').trim();
    const notesRaw = String((focus as any)?.notes || '');
    const needsRelated = /\[(?:Day|Visit)\s+\d+\]/i.test(notesRaw);
    if (!groupId || !needsRelated) {
      setFetchedRelatedRefs([]);
      return;
    }

    // Prefer siblings already in dealContext (no extra request).
    const fromContext = dealContext?.siblingsByGroupId?.[groupId] || [];
    const contextRefs = fromContext
      .map((s) => String(s.reference_id || '').trim())
      .filter(Boolean);
    if (contextRefs.length > 1) {
      setFetchedRelatedRefs(contextRefs);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const rows = await fetchAllPages<any>(
          (page, pageSize) =>
            api.appointments({
              page,
              pageSize,
              groupBookingId: groupId,
            }),
          50
        );
        if (cancelled) return;
        const sorted = [...(rows || [])].sort((a, b) => {
          const da = `${a.appointment_date || ''}T${a.appointment_time || a.start_time || ''}`;
          const db = `${b.appointment_date || ''}T${b.appointment_time || b.start_time || ''}`;
          return da.localeCompare(db);
        });
        setFetchedRelatedRefs(
          sorted.map((r) => String(r.reference_id || '').trim()).filter(Boolean)
        );
      } catch {
        if (!cancelled) setFetchedRelatedRefs([]);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    open,
    activeDetailAppointment?.id,
    (activeDetailAppointment as any)?.group_booking_id,
    (activeDetailAppointment as any)?.notes,
    appointment?.id,
    (appointment as any)?.group_booking_id,
    packageVisits.map((v) => v.id).join(','),
    dealContext?.siblingsByGroupId,
  ]);

  // Fetch payment history when active visit changes.
  useEffect(() => {
    if (!activeDetailAppointment?.id) {
      setPaymentHistory([]);
      return;
    }

    const fetchPaymentHistory = async () => {
      const appointmentId = activeDetailAppointment.id;
      setPaymentHistoryLoading(true);
      try {
        const ownApt = (await api.appointment(appointmentId).catch(() => null)) as any;
        const ownData = ownApt?.payments || ownApt?.appointment_payments || [];
        const ownError = null;

        if (ownError) {
          console.error('Error fetching payment history:', ownError);
          setPaymentHistory([]);
          return;
        }

        const notes = (activeDetailAppointment as any).notes as string | null;
        const hints = getRescheduleHints(activeDetailAppointment as any);
        const isTarget = isRescheduleTargetAppointment(notes, hints);
        const sourceId = isTarget ? getRescheduledFromId(notes, hints) : null;

        if (sourceId) {
          const sourceApt = (await api.appointment(sourceId).catch(() => null)) as any;
          const sourceData = sourceApt?.payments || sourceApt?.appointment_payments || [];
          const sourceError = null;

          if (!sourceError && sourceData && sourceData.length > 0) {
            const taggedSourceData = sourceData.map((p: any) => ({
              ...p,
              _fromLinkedAppointment: true,
            }));
            // Reschedule targets may wrongly get a second booking_charge (same PI)
            // when web cancel+create copies payment. Prefer the original ledger rows.
            const sourceBookingKeys = new Set(
              taggedSourceData
                .filter(
                  (p: any) =>
                    p.payment_type === 'booking_charge' && p.direction === 'charge'
                )
                .map((p: any) => {
                  const pi = String(p.payment_intent_id || '').trim();
                  return pi || `amt:${Number(p.amount_usd || 0).toFixed(2)}`;
                })
            );
            const ownWithoutDupBooking = (ownData || []).filter((p: any) => {
              if (p.payment_type !== 'booking_charge' || p.direction !== 'charge') {
                return true;
              }
              const pi = String(p.payment_intent_id || '').trim();
              const key = pi || `amt:${Number(p.amount_usd || 0).toFixed(2)}`;
              return !sourceBookingKeys.has(key);
            });
            const merged = [...ownWithoutDupBooking, ...taggedSourceData];
            merged.sort(
              (a: any, b: any) =>
                new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );
            setPaymentHistory(merged);
            return;
          }
        }

        setPaymentHistory(ownData || []);
      } catch (error) {
        console.error('Error fetching payment history:', error);
        setPaymentHistory([]);
      } finally {
        setPaymentHistoryLoading(false);
      }
    };

    fetchPaymentHistory();
  }, [activeDetailAppointment?.id]);

  const assignedProfessionalIdsKey = useMemo(() => {
    if (!activeDetailAppointment) return '';
    return getAssignedProfessionalIds(
      activeDetailAppointment,
      getServicesArray((activeDetailAppointment as any).services)
    ).join(',');
  }, [
    activeDetailAppointment?.id,
    (activeDetailAppointment as any)?.updated_at,
    (activeDetailAppointment as any)?.professional_id,
    (activeDetailAppointment as any)?.services,
    (activeDetailAppointment as any)?.appointment_segments,
  ]);

  // Seed from the parent catalog immediately so names match the appointments table.
  useEffect(() => {
    if (!catalogProfessionals.length) return;
    setProfessionalsMap((prev) => {
      const next = { ...prev };
      catalogProfessionals.forEach((pro) => {
        if (!pro?.id) return;
        const key = String(pro.id);
        next[key] = { ...next[key], ...pro, id: key };
      });
      return next;
    });
  }, [catalogProfessionals]);

  // Fetch professionals from database using current assignments
  // IMPORTANT: This hook must be called BEFORE any early returns to follow Rules of Hooks
  useEffect(() => {
    if (!activeDetailAppointment || !assignedProfessionalIdsKey) {
      if (!catalogProfessionals.length) setProfessionalsMap({});
      return;
    }

    const professionalIds = assignedProfessionalIdsKey.split(',').filter(Boolean);
    const wanted = new Set(professionalIds.map(String));
    let cancelled = false;

    const fetchProfessionals = async () => {
      try {
        const data = asList<any>(await api.professionals(undefined, true));
        if (cancelled) return;

        const map: Record<string, any> = {};
        catalogProfessionals.forEach((pro) => {
          if (!pro?.id) return;
          map[String(pro.id)] = { ...pro, id: String(pro.id) };
        });
        (data || []).forEach((prof: any) => {
          const key = String(prof?.id || '');
          if (!key) return;
          map[key] = { ...map[key], ...prof, id: key };
        });
        if (wanted.size > 0) {
          const assigned: Record<string, any> = { ...map };
          wanted.forEach((id) => {
            if (!assigned[id]) assigned[id] = map[id];
          });
          setProfessionalsMap(assigned);
          return;
        }
        setProfessionalsMap(map);
      } catch (error) {
        console.error('Error fetching professionals:', error);
      }
    };

    fetchProfessionals();
    return () => {
      cancelled = true;
    };
  }, [activeDetailAppointment, assignedProfessionalIdsKey, catalogProfessionals]);

  const appt = activeDetailAppointment || packageVisits[0] || appointment;
  const apptId = appt?.id ? String(appt.id) : '';

  // Must run after `appt` is defined (TDZ crash if deps reference appt earlier).
  useEffect(() => {
    if (!statusConfirm.open || statusConfirm.newStatus !== 'no_show' || !apptId) {
      setMissedFeePreview(null);
      setMissedFeePreviewLoading(false);
      return;
    }
    let cancelled = false;
    setMissedFeePreviewLoading(true);
    void (async () => {
      try {
        const preview = (await api.missedPreview(apptId)) as {
          fee?: { feeAmount?: number; refundAmount?: number };
          collectionMode?: string;
          policy?: { fee_percentage?: number | null } | null;
        };
        if (cancelled) return;
        setMissedFeePreview({
          feeAmount: Number(preview?.fee?.feeAmount || 0),
          refundAmount: Number(preview?.fee?.refundAmount || 0),
          collectionMode: String(preview?.collectionMode || 'none'),
          feePercentage:
            preview?.policy?.fee_percentage != null
              ? Number(preview.policy.fee_percentage)
              : null,
        });
      } catch {
        if (!cancelled) setMissedFeePreview(null);
      } finally {
        if (!cancelled) setMissedFeePreviewLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [statusConfirm.open, statusConfirm.newStatus, apptId]);

  const timeRange = appt
    ? getTimeRange(appt)
    : { start: '', end: '', label: '', hasMultipleTimes: false, shortLabel: '' };
  const services = appt ? getServicesArray((appt as any).services) : [];
  const serviceTimeWindows = appt ? getServiceTimeWindows(appt) : [];
  const appointmentSegments = appt ? ((appt as any).appointment_segments || []) : [];
  const profile = appt ? ((appt as any).profiles) : null;
  const walkinContact = appt ? getWalkinContact(appt) : null;
  const contactDetails = appt ? getCustomerContactDetails(appt, authNamesMap) : { phone: null, email: null };
  const customerPhone = contactDetails.phone || '—';
  const customerEmail = contactDetails.email || '—';
  const customerDisplayName = appt ? getCustomerDisplayName(appt, authNamesMap) : 'Customer';
  const appointmentDateLabel = appt ? format(new Date(appt.appointment_date), 'EEEE, MMM d, yyyy') : '';
  const branchName = resolveAppointmentBranchName(appt as any, salonNameById);
  const createdAt = formatApiDateTime((appt as any)?.created_at);
  const updatedAt = formatApiDateTime((appt as any)?.updated_at);
  const appointmentDuration = appt ? getAppointmentDuration(appt, services) : 0;
  const mergedProfessionalsMap = useMemo(() => {
    const map: Record<string, any> = { ...professionalsMap };
    catalogProfessionals.forEach((pro) => {
      if (!pro?.id) return;
      const key = String(pro.id);
      map[key] = { ...map[key], ...pro, id: key };
    });
    return map;
  }, [professionalsMap, catalogProfessionals]);
  const professionalEntries = appt
    ? extractProfessionalEntries(appt, services, mergedProfessionalsMap)
    : [];
  const totalAmountUSD = appt ? Number((appt as any).total_amount || 0) : 0;
  const totalAmountLabel = appt ? formatCurrency(convertFromUSD(totalAmountUSD)) : '—';
  const dealInfo = appt ? getDealVisitInfo(appt as any, dealContext) : null;
  const packageDealInfo =
    packageVisits[0] ? getDealVisitInfo(packageVisits[0] as any, dealContext) : dealInfo;
  const manageMode = appt ? resolvePackageManageMode(appt as any) : null;
  const perDayGroupId =
    appt && isPerDayGroupBooking(appt as any)
      ? String((appt as any).group_booking_id || '')
      : '';
  const perDaySiblings =
    perDayGroupId && dealContext?.siblingsByGroupId?.[perDayGroupId]
      ? [...dealContext.siblingsByGroupId[perDayGroupId]].sort((a, b) => {
          const da = `${a.appointment_date || ''}T${a.appointment_time || ''}`;
          const db = `${b.appointment_date || ''}T${b.appointment_time || ''}`;
          return da.localeCompare(db);
        })
      : [];
  const showPerDayRelatedVisits =
    !isPackageSheet && manageMode === 'per_day' && perDaySiblings.length > 1;
  /** Per-day multi-visit (not offer package): visit money ≠ shared PI booking_charge. */
  const isPerDayMultiVisit =
    manageMode === 'per_day' &&
    (perDaySiblings.length > 1 ||
      (isPackageSheet && packageVisits.length > 1) ||
      showPerDayRelatedVisits ||
      /\[(?:Day|Visit)\s+\d+/i.test(String((appt as any)?.notes || '')));
  const visitChargeUSD = Number(
    (appt ? Number((appt as any).total_amount || 0) : 0) > 0.009
      ? Number((appt as any).total_amount || 0)
      : appt
        ? getAppointmentVisitAmountBreakdown(appt as any, {
            offerDiscountPercent: dealInfo?.discountPercent ?? null,
          }).totalUSD
        : 0
  );
  /** Ordered sibling pool for per-day multi-day Visit Charge display. */
  const multiDaySiblingCandidates =
    isPerDayMultiVisit
      ? (perDaySiblings.length > 1
          ? perDaySiblings
          : packageVisits.length > 1
            ? packageVisits
            : appt
              ? [appt]
              : [])
      : [];
  const multiDayLiveNumbering = resolveLiveMultiDayVisitNumbering(
    appt as any,
    multiDaySiblingCandidates as any[]
  );
  /** Active / same-generation pool — matches list "Visit X of N" after reschedule. */
  const multiDayVisitPool = multiDayLiveNumbering?.numberingSiblings?.length
    ? multiDayLiveNumbering.numberingSiblings
    : getActivePackageSiblings(multiDaySiblingCandidates as any[]);
  const multiDayCumulativeBookingUSD = multiDayVisitPool.reduce(
    (sum, v) => sum + Number((v as any).total_amount || 0),
    0
  );
  const multiDayVisitNumber =
    multiDayLiveNumbering?.visitNumber ??
    (isPerDayMultiVisit && appt
      ? getGroupVisitDayNumber(appt as any, multiDayVisitPool as any[])
      : 1);
  const displayPaymentHistory =
    isPerDayMultiVisit && appt?.id && !showingPackageOverview
      ? buildPerDayVisitHistoryRows({
          visitId: String(appt.id),
          visitAmountUsd: visitChargeUSD,
          visitPayments: paymentHistory,
          groupBookingChargeUsd: Math.max(
            multiDayCumulativeBookingUSD,
            ...paymentHistory
              .filter(
                (p: any) =>
                  p.direction === 'charge' && p.payment_type === 'booking_charge'
              )
              .map((p: any) => Number(p.amount_usd || 0)),
            0
          ),
        })
      : paymentHistory;
  const multiDayBookingChargeNote =
    isPerDayMultiVisit &&
    !showingPackageOverview &&
    (multiDayLiveNumbering?.totalVisits || multiDayVisitPool.length) > 1
      ? buildMultiDayBookingChargeNote({
          visitNumber: multiDayVisitNumber,
          totalVisits:
            multiDayLiveNumbering?.totalVisits || multiDayVisitPool.length,
          cumulativeBookingChargeUsd: multiDayCumulativeBookingUSD,
          formatMoney: (usd) => formatCurrency(convertFromUSD(usd)),
        })
      : null;
  const paymentAppt =
    (packageDealInfo?.chargedAppointmentId
      ? packageVisitsAll.find((v) => v.id === packageDealInfo.chargedAppointmentId) ||
        packageVisits.find((v) => v.id === packageDealInfo.chargedAppointmentId)
      : null) ||
    appt;
  const paymentInfo = paymentAppt ? getPaymentInfo(paymentAppt) : { method: 'N/A', status: 'N/A' };
  const derivedPaymentState = paymentAppt
    ? derivePaymentState(
        (paymentAppt as any).status,
        paymentInfo.status,
        paymentInfo.method
      )
    : null;
  const paymentMethodLabel = paymentAppt ? getPaymentMethodLabel(paymentInfo.method) : '—';
  const collectCashTarget = appt || paymentAppt;
  const canCollectCash =
    Boolean(onPaymentStatusChange) &&
    Boolean(collectCashTarget?.id) &&
    String((collectCashTarget as any)?.payment_method || '').toLowerCase() === 'cash' &&
    String((collectCashTarget as any)?.payment_status || '').toLowerCase() !== 'paid' &&
    !['cancelled', 'no_show'].includes(
      String((collectCashTarget as any)?.status || '').toLowerCase()
    ) &&
    !isAppointmentBeforeStart(collectCashTarget as AppointmentStartLike);
  const paymentGroupId = String(
    (paymentAppt as any)?.group_booking_id || (appt as any)?.group_booking_id || ''
  );
  const paymentGroupSiblings =
    paymentGroupId && dealContext?.siblingsByGroupId?.[paymentGroupId]
      ? dealContext.siblingsByGroupId[paymentGroupId]
      : [];
  const paymentIdDisplay = resolvePaymentIdDisplay(paymentAppt as any, [
    ...packageVisitsAll,
    ...packageVisits,
    ...paymentGroupSiblings,
    ...(dealInfo?.siblings || []),
    ...(packageDealInfo?.siblings || []),
    paymentAppt,
    appt,
    appointment,
  ].filter(Boolean) as any[]);
  const paymentReferenceId =
    paymentIdDisplay.kind === 'id' ? paymentIdDisplay.value : null;
  const paymentReferenceMessage =
    paymentIdDisplay.kind === 'message' ? paymentIdDisplay.value : null;
  const packageStoredTax = findStoredTaxInfo([
    ...(packageDealInfo?.chargedAppointmentId
      ? packageVisitsAll.filter((visit) => visit.id === packageDealInfo.chargedAppointmentId)
      : []),
    ...packageVisitsAll,
    ...packageVisits,
    appt,
    appointment,
  ]);
  const activeDealForPrice = packageDealInfo || dealInfo;
  const packagePriceBreakdown = activeDealForPrice
    ? buildDealPackagePriceBreakdown(activeDealForPrice, packageStoredTax)
    : null;
  const formatMoney = (usd: number) => formatCurrency(convertFromUSD(usd));
  const visitShareBreakdown = useMemo(() => {
    if (!appt || !dealInfo) return null;
    return getAppointmentVisitAmountBreakdown(appt as any, {
      ...salonTaxOptions,
      offerDiscountPercent: dealInfo.discountPercent ?? null,
    });
  }, [appt, dealInfo, salonTaxOptions]);
  const visitShareUSD = Number(visitShareBreakdown?.totalUSD ?? 0);
  const packagePaidUSD = Number(
    packagePriceBreakdown?.totalUSD ?? dealInfo?.packagePaidUSD ?? 0
  );
  const fallbackServiceDuration = services.length > 0 ? Math.round(appointmentDuration / services.length) : 0;
  const fallbackServicePriceUSD =
    dealInfo || totalAmountUSD <= 0.009
      ? 0
      : services.length > 0
        ? totalAmountUSD / services.length
        : 0;
  const fallbackServicePrice = convertFromUSD(fallbackServicePriceUSD);
  const normalizedFallbackDuration = Number.isFinite(fallbackServiceDuration) ? fallbackServiceDuration : 0;
  const normalizedFallbackPrice = Number.isFinite(fallbackServicePrice) ? fallbackServicePrice : 0;
  const customerAvatarUrl = appt ? getCustomerAvatar(appt, services) : null;
  const appointmentReferenceId = appt ? ((appt as any).reference_id || null) : null;
  
  const professionalSlots = appt ? computeProfessionalSlots(
    appt,
    services,
    professionalEntries,
    normalizedFallbackDuration
  ) : {};
  const visibleProfessionalEntries = professionalEntries.filter((pro) => {
    const hasSlots = (professionalSlots[pro.id]?.length || 0) > 0;
    if (hasSlots) return true;
    return services.some((service) =>
      getServiceProfessionalIdentifiers(service).includes(String(pro.id))
    );
  });

  const requestStatusChange = (newStatus: string) => {
    // Only Cancel is package-wide for offer packages. Missed / Completed are per-visit.
    const forcePackageCancel =
      newStatus === 'cancelled' &&
      Boolean(onPackageStatusChange) &&
      packageVisits.length > 0 &&
      (packageVisits.length > 1 ||
        packageVisits.some((v) => isOfferPackageManageAll(v as any)));

    if (forcePackageCancel && onPackageStatusChange) {
      if (packageStatusLocked) {
        toast({
          title: 'Status Locked',
          description: 'This package has already been finalized and its status can no longer be changed.',
          variant: 'destructive',
        });
        return;
      }
      if (packageIsSource) {
        toast({
          title: 'Status Locked',
          description: 'This package was rescheduled from and its status can no longer be changed.',
          variant: 'destructive',
        });
        return;
      }
      if (packageIsTarget && ['pending', 'confirmed'].includes(newStatus)) {
        toast({
          title: 'Status Not Allowed',
          description: 'Rescheduled packages can only be marked as Completed, Cancelled, or Missed.',
          variant: 'destructive',
        });
        return;
      }
      setStatusConfirm({
        open: true,
        newStatus,
        isPackage: true,
        reason: '',
        requireReason: true,
        isOfferPackageAction: true,
        packageVisitsOverride: null,
      });
      return;
    }

    // Package overview (no active visit): Completed can still apply to the whole package.
    // Missed is per-visit only — pick a visit first.
    if (!appt) {
      if (
        newStatus === 'completed' &&
        onPackageStatusChange &&
        packageVisits.length > 0
      ) {
        if (packageStatusLocked || packageIsSource) {
          toast({
            title: 'Status Locked',
            description: packageIsSource
              ? 'This package was rescheduled from and its status can no longer be changed.'
              : 'This package has already been finalized and its status can no longer be changed.',
            variant: 'destructive',
          });
          return;
        }
        if (isPackageBeforeStart(packageVisits)) {
          toast({
            title: 'Status Not Allowed',
            description: BEFORE_START_STATUS_MESSAGE,
            variant: 'destructive',
          });
          return;
        }
        setStatusConfirm({
          open: true,
          newStatus: 'completed',
          isPackage: true,
          reason: '',
          requireReason: false,
          isOfferPackageAction: false,
          packageVisitsOverride: null,
        });
      }
      return;
    }

    // Single row that is still an offer package (siblings not loaded into sheet) — Cancel only
    if (
      newStatus === 'cancelled' &&
      isOfferPackageManageAll(appt as any) &&
      onPackageStatusChange
    ) {
      const groupId = String((appt as any).group_booking_id || '');
      const fromContext = groupId
        ? (dealContext?.siblingsByGroupId?.[groupId] as AppointmentWithDetails[] | undefined) || []
        : [];
      const offerVisits = (fromContext.length ? fromContext : [appt]).filter((a) => {
        const st = String((a as any).status || '').toLowerCase();
        if (a.id === appt.id) return true;
        return st === 'pending' || st === 'confirmed';
      });
      const visits = offerVisits.length ? offerVisits : [appt];
      setStatusConfirm({
        open: true,
        newStatus,
        isPackage: true,
        reason: '',
        requireReason: newStatus === 'cancelled',
        isOfferPackageAction: true,
        packageVisitsOverride: visits,
      });
      return;
    }

    const notes = (appt as any).notes as string | null;
    const previousStatus = appt.status as string;
    const hints = getRescheduleHints(appt as any);
    const isSource = isRescheduleSourceAppointment(notes, appt.status, hints);
    const isTarget = isRescheduleTargetAppointment(notes, hints);

    if (isSource) {
      toast({
        title: 'Status Locked',
        description: 'This appointment was rescheduled from and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    if (isTarget) {
      const blockedStatuses = ['pending', 'confirmed'];
      if (blockedStatuses.includes(newStatus)) {
        toast({
          title: 'Status Not Allowed',
          description: 'Rescheduled appointments can only be marked as Completed, Cancelled, or Missed.',
          variant: 'destructive',
        });
        return;
      }
    }

    if (
      isAppointmentBeforeStart(appt) &&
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
    if (lockedStatuses.includes(previousStatus) && newStatus !== previousStatus) {
      toast({
        title: 'Status Locked',
        description: 'This appointment has already been finalized and its status can no longer be changed.',
        variant: 'destructive',
      });
      return;
    }

    setStatusConfirm({
      open: true,
      newStatus,
      isPackage: false,
      reason: '',
      requireReason: newStatus === 'cancelled',
      isOfferPackageAction: false,
      packageVisitsOverride: null,
    });
  };

  const sheetIsUpcoming = appt ? isAppointmentBeforeStart(appt) : false;
  const packageIsUpcoming = isPackageBeforeStart(packageVisits);

  const applyStatusChange = async (
    newStatus: string,
    asPackage: boolean,
    reason?: string,
    visitsOverride?: AppointmentWithDetails[] | null
  ) => {
    const visitsForPackage =
      visitsOverride?.length ? visitsOverride : packageVisits;
    if (asPackage && visitsForPackage.length > 0 && onPackageStatusChange) {
      onPackageStatusChange(visitsForPackage, newStatus, reason);
      return;
    }

    if (!appt) return;

    if (onStatusChange) {
      onStatusChange(appt.id, newStatus, reason);
      return;
    }

    try {
      if (newStatus === 'cancelled') {
        await api.cancelAppointment(appt.id, { reason: reason || undefined, applyPolicy: true });
      } else {
        await api.updateAppointmentStatus(appt.id, newStatus, reason ? { reason } : undefined);
      }
      const error = null;

      if (error) throw error;

      toast({
        title: 'Success',
        description: `Appointment status updated to ${newStatus.replace('_', ' ')}`,
      });

      if (onStatusUpdate) {
        onStatusUpdate();
      }
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to update appointment status',
        variant: 'destructive',
      });
    }
  };

  const handleStatusUpdate = (newStatus: string) => {
    requestStatusChange(newStatus);
  };

  // Reschedule UI flags
  const sheetNotes = (appt as any)?.notes as string | null;
  const sheetHints = getRescheduleHints(appt as any);
  const sheetIsSource = isRescheduleSourceAppointment(sheetNotes, appt?.status, sheetHints);
  const cancelOrRescheduleBy = resolveCancelOrRescheduleBy(appt as any, {
    linkedAppointment: linkedAppointment as any,
  });
  const sheetIsTarget = isRescheduleTargetAppointment(sheetNotes, sheetHints);
  const formattedNotes = useMemo(() => {
    const groupId = String((appt as any)?.group_booking_id || '').trim();
    const siblingObjs: any[] = (() => {
      if ((packageVisits || []).length > 1) return [...packageVisits];
      if (perDaySiblings.length > 1) return [...perDaySiblings];
      if (dealInfo?.siblings && dealInfo.siblings.length > 1) {
        return [...dealInfo.siblings];
      }
      if (groupId && dealContext?.siblingsByGroupId?.[groupId]?.length) {
        return [...dealContext.siblingsByGroupId[groupId]];
      }
      return [];
    })();

    const liveNumbering = resolveLiveMultiDayVisitNumbering(
      appt as any,
      siblingObjs as any[]
    );

    const fromNumbering = (liveNumbering?.numberingSiblings || [])
      .map((s) => String((s as any).reference_id || '').trim())
      .filter(Boolean);
    const fromPackage = (packageVisits || [])
      .map((v) => String((v as any).reference_id || '').trim())
      .filter(Boolean);
    const fromDeal = (dealInfo?.siblings || [])
      .map((s) => String(s?.reference_id || '').trim())
      .filter(Boolean);
    const fromContextGroup =
      groupId && dealContext?.siblingsByGroupId?.[groupId]
        ? dealContext.siblingsByGroupId[groupId]
            .map((s) => String(s?.reference_id || '').trim())
            .filter(Boolean)
        : [];
    const pools = [
      fromNumbering,
      fromPackage,
      fromDeal,
      fromContextGroup,
      fetchedRelatedRefs,
    ];
    const relatedReferenceIds =
      pools.find((p) => p.length > 1) ||
      pools.find((p) => p.length > 0) ||
      [];
    const currentReferenceId = String((appt as any)?.reference_id || '').trim() || null;
    return formatAppointmentNotesForDisplay(sheetNotes, {
      relatedReferenceIds,
      currentReferenceId,
      currentVisitNumber: liveNumbering?.visitNumber ?? null,
      totalVisits: liveNumbering?.totalVisits ?? null,
    });
  }, [
    sheetNotes,
    packageVisits,
    perDaySiblings,
    dealInfo?.siblings,
    dealContext?.siblingsByGroupId,
    (appt as any)?.group_booking_id,
    (appt as any)?.reference_id,
    (appt as any)?.id,
    (appt as any)?.notes,
    (appt as any)?.status,
    fetchedRelatedRefs,
  ]);

  // Final-status lock: once completed / cancelled / missed the status cannot be changed
  const isFinalStatus = appt ? ['completed', 'cancelled', 'no_show'].includes(appt.status || '') : false;
  const canAdjustStaff =
    Boolean(activeDetailAppointment) &&
    !showingPackageOverview &&
    !sheetIsSource &&
    !isFinalStatus &&
    ['confirmed', 'pending'].includes(String(appt?.status || '').toLowerCase());

  const adjustOfferValidity = (() => {
    const focus = activeDetailAppointment || appointment;
    const offerId = String((focus as any)?.offer_id || '').trim();
    if (!offerId) return null;
    const offer = dealContext?.offersById?.[offerId];
    if (!offer) return null;
    return {
      startsAt: offer.starts_at || null,
      endsAt: offer.ends_at || null,
      title: offer.title || null,
    };
  })();

  const packageDateRange = getDealDateRangeLabel(packageVisits);
  const packageStatus = getUnifiedPackageStatus(packageVisits);
  const packageStatusLabel = getAppointmentStatusLabel(packageStatus, null);
  const packageIsFinal = isPackageStatusFinal(packageVisits);
  const packageIsSource = packageHasRescheduleSource(packageVisits);
  const packageIsTarget = packageHasRescheduleTarget(packageVisits);
  const packageStatusLocked = packageIsFinal || packageIsSource;
  const packageCancelOrRescheduleBy = (() => {
    if (!isPackageSheet || !packageVisits.length) return null;
    const pkgStatus = String(packageStatus || '').toLowerCase();
    // Only show on cancelled / reschedule-closed packages
    if (pkgStatus !== 'cancelled' && !packageIsSource) return null;
    const sourceVisit =
      packageVisits.find((v) =>
        isRescheduleSourceAppointment(
          (v as any).notes,
          v.status,
          getRescheduleHints(v as any)
        )
      ) || null;
    const cancelledVisit =
      sourceVisit ||
      packageVisits.find((v) => String(v.status || '').toLowerCase() === 'cancelled') ||
      null;
    if (!cancelledVisit) return null;
    return resolveCancelOrRescheduleBy(cancelledVisit as any, {
      linkedAppointment:
        cancelledVisit.id === appt?.id ? (linkedAppointment as any) : null,
    });
  })();

  const selectPackageTab = (tab: 'overview' | string) => {
    setPackageTab(tab);
    if (tab !== 'overview') {
      const visit = packageVisits.find((v) => v.id === tab);
      if (visit) onPackageVisitSelect?.(visit);
    }
  };

  const handlePackageSiblingClick = (appointmentId: string) => {
    if (isPackageSheet && packageVisits.some((v) => v.id === appointmentId)) {
      selectPackageTab(appointmentId);
      return;
    }
    onOpenDealSibling?.(appointmentId);
  };

  return (
    <>
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto p-0 border-[var(--admin-border)]">
        {(appointment || isPackageSheet) && appt ? (
          <>
            <SheetHeader className="space-y-1 px-6 pt-6 pb-4 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white">
              <SheetTitle className="text-slate-900 tracking-tight">
                {showingPackageOverview
                  ? packageDealInfo?.title || 'Deal package'
                  : customerDisplayName}
              </SheetTitle>
              <SheetDescription className="text-slate-600">
                {showingPackageOverview ? (
                  <>
                    {customerDisplayName}
                    {packageDateRange ? ` · ${packageDateRange}` : ''}
                    {packageDealInfo?.packageLabel ? ` · ${packageDealInfo.packageLabel}` : ''}
                  </>
                ) : (
                  <>
                    {isPackageSheet && dealInfo
                      ? `${dealInfo.dayLabel || 'Visit'} · `
                      : ''}
                    {appointmentDateLabel} •{' '}
                    {timeRange.hasMultipleTimes && serviceTimeWindows.length > 0
                      ? serviceTimeWindows
                          .map(
                            (window) =>
                              `${window.startLabel}${window.endLabel ? ` – ${window.endLabel}` : ''}`
                          )
                          .join(' · ')
                      : timeRange.shortLabel ||
                        `${timeRange.start}${timeRange.end ? ` - ${timeRange.end}` : ''}`}
                  </>
                )}
              </SheetDescription>
              {branchName ? (
                <AppointmentBranchLabel name={branchName} density="header" />
              ) : null}
              {!showingPackageOverview && isPerDayMultiVisit ? (
                <Badge
                  variant="outline"
                  className="mt-2 w-fit bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border-[var(--admin-border)] text-[10px] font-medium px-1.5 py-0 h-5"
                >
                  Multi-visit Booking
                </Badge>
              ) : null}
            </SheetHeader>
            <div className="px-6 pb-10 bg-[var(--admin-canvas)]/40">

            {isPackageSheet ? (
              <div className="mt-4 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => selectPackageTab('overview')}
                  className={cn(
                    'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                    packageTab === 'overview'
                      ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white shadow-sm'
                      : 'border-[var(--admin-border)] bg-white text-slate-700 hover:bg-[var(--admin-blue-soft)]'
                  )}
                >
                  Package
                </button>
                {packageVisits.map((visit, index) => {
                  const selected = packageTab === visit.id;
                  const dayInfo = getDealVisitInfo(visit as any, dealContext);
                  return (
                    <button
                      key={visit.id}
                      type="button"
                      onClick={() => selectPackageTab(visit.id)}
                      className={cn(
                        'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                        selected
                          ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white shadow-sm'
                          : 'border-[var(--admin-border)] bg-white text-slate-700 hover:bg-[var(--admin-blue-soft)]'
                      )}
                    >
                      {dayInfo?.dayLabel || `Visit ${index + 1}`}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {showPerDayRelatedVisits ? (
              <div className="mt-4 rounded-xl border border-[var(--admin-border)] bg-white p-3 space-y-2 shadow-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Related days (same booking)
                </p>
                <p className="text-[11px] text-slate-500">
                  Grouped checkout — each day has its own services, total, and status.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {perDaySiblings.map((sibling, index) => {
                    const selected = sibling.id === appt?.id;
                    const siblingNumbering = resolveLiveMultiDayVisitNumbering(
                      sibling as any,
                      perDaySiblings as any[]
                    );
                    const visitNumber =
                      siblingNumbering?.visitNumber ||
                      getGroupVisitDayNumber(
                        sibling as any,
                        getActivePackageSiblings(perDaySiblings as any[])
                      ) ||
                      index + 1;
                    const aptLabel = sibling.reference_id || sibling.id.slice(0, 8);
                    const dateLabel = sibling.appointment_date
                      ? format(new Date(sibling.appointment_date), 'MMM d')
                      : null;
                    const isSource = isDealSiblingRescheduleSource(sibling as any);
                    return (
                      <button
                        key={sibling.id}
                        type="button"
                        disabled={selected || !onOpenDealSibling}
                        onClick={() => {
                          if (selected || !onOpenDealSibling) return;
                          onOpenDealSibling(sibling.id);
                        }}
                        className={cn(
                          'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                          selected
                            ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white shadow-sm'
                            : 'border-[var(--admin-border)] bg-white text-slate-700 hover:bg-[var(--admin-blue-soft)]'
                        )}
                      >
                        <span className="font-semibold">
                          {isSource
                            ? 'Rescheduled'
                            : `Visit ${visitNumber}`}
                        </span>
                        <span className="font-mono font-normal">
                          {' · '}
                          {aptLabel}
                          {dateLabel ? ` · ${dateLabel}` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {!showingPackageOverview && canAdjustStaff ? (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-start sm:w-auto border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
                  onClick={() => {
                    if (!requireBranch('adjust this appointment')) return;
                    setAdjustMode('both');
                    setAdjustOpen(true);
                  }}
                >
                  <UserRoundCog className="mr-2 h-4 w-4" />
                  Adjust time or professional
                </Button>
              </div>
            ) : null}

        {showingPackageOverview ? (
          <div className="mt-6 space-y-5 pb-10">
            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Customer Details
              </h3>
              <div className="flex items-center gap-3">
                <AvatarPreview name={customerDisplayName} imageUrl={customerAvatarUrl} />
                <div>
                  <p className="text-sm font-semibold text-slate-900">{customerDisplayName}</p>
                  <p className="text-xs text-slate-500">
                    {customerPhone !== '—' && customerEmail !== '—'
                      ? `${customerPhone} • ${customerEmail}`
                      : customerPhone !== '—'
                        ? customerPhone
                        : customerEmail !== '—'
                          ? customerEmail
                          : 'No contact info'}
                  </p>
                </div>
              </div>
            </section>

            {packageDealInfo ? (
              <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Deal package
                  </p>
                  <h3 className="text-sm font-semibold text-slate-900 mt-0.5">
                    {packageDealInfo.title}
                  </h3>
                  {packageDealInfo.subtitle ? (
                    <p className="text-xs text-slate-500 mt-0.5">{packageDealInfo.subtitle}</p>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Package</p>
                    <p className="font-medium text-slate-900">{packageDealInfo.packageLabel}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Visits</p>
                    <p className="font-medium text-slate-900">
                      {packageVisits.length}
                      {packageDateRange ? ` · ${packageDateRange}` : ''}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs text-slate-500 mb-1">Package price</p>
                    {packagePriceBreakdown ? (
                      <PackagePriceBreakdownLines
                        breakdown={packagePriceBreakdown}
                        formatMoney={formatMoney}
                      />
                    ) : (
                      <span className="font-semibold text-slate-900">
                        {formatMoney(packageDealInfo.packagePaidUSD)}
                      </span>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Payment method</p>
                    <p className="font-medium text-slate-900">{paymentMethodLabel}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Payment status</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <PaymentStatusBadge
                        paymentState={derivedPaymentState}
                        paymentMethod={paymentInfo.method}
                        className="text-[10px] px-1.5 py-0"
                      />
                      {canCollectCash ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px]"
                          onClick={() => {
                            if (!collectCashTarget?.id || !onPaymentStatusChange) return;
                            void onPaymentStatusChange(String(collectCashTarget.id), 'paid');
                          }}
                        >
                          Collect cash
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs text-slate-500 mb-1">Package status</p>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          className={`h-auto p-0 hover:bg-transparent hover:text-inherit focus-visible:ring-0 focus-visible:ring-offset-0 ${
                            packageStatusLocked ? 'opacity-50 cursor-not-allowed' : ''
                          }`}
                          disabled={packageStatusLocked || !onPackageStatusChange}
                        >
                          <div className="flex items-center gap-1">
                            <Badge
                              className={`${getStatusColor(packageStatus, null)} text-xs`}
                            >
                              {packageStatusLabel}
                            </Badge>
                            {!(packageStatusLocked || !onPackageStatusChange) && (
                              <ChevronDown className="h-3 w-3 text-slate-400" />
                            )}
                          </div>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        {!packageIsTarget && (
                          <DropdownMenuItem
                            disabled={packageStatusLocked}
                            onSelect={() => {
                              if (packageStatusLocked) return;
                              requestStatusChange('confirmed');
                            }}
                            className={packageStatus === 'confirmed' ? 'bg-slate-100' : ''}
                          >
                            Confirmed
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          disabled={packageStatusLocked || packageIsUpcoming}
                          onSelect={() => {
                            if (packageStatusLocked || packageIsUpcoming) return;
                            requestStatusChange('completed');
                          }}
                          className={packageStatus === 'completed' ? 'bg-slate-100' : ''}
                        >
                          Completed
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={packageStatusLocked}
                          onSelect={() => {
                            if (packageStatusLocked) return;
                            requestStatusChange('cancelled');
                          }}
                          className={packageStatus === 'cancelled' ? 'bg-slate-100' : ''}
                        >
                          Cancelled
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  {packageCancelOrRescheduleBy ? (
                    <div className="col-span-2">
                      <CancelOrRescheduleByCallout info={packageCancelOrRescheduleBy} />
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Select a visit
              </h3>
              <p className="text-xs text-slate-500">
                Choose Visit 1, Visit 2, etc. to open that appointment&apos;s details.
              </p>
              <div className="space-y-2">
                {packageVisits.map((visit, index) => {
                  const visitDeal = getDealVisitInfo(visit as any, dealContext);
                  const visitRange = getTimeRange(visit);
                  const visitDate = visit.appointment_date
                    ? format(new Date(visit.appointment_date), 'EEE, MMM d')
                    : '—';
                  const statusLabel = String(visit.status || 'unknown').replace('_', ' ');
                  return (
                    <button
                      key={visit.id}
                      type="button"
                      onClick={() => selectPackageTab(visit.id)}
                      className="w-full rounded-md border border-[var(--admin-border)] bg-white px-3 py-2.5 text-left hover:border-[var(--admin-blue)]/40 hover:bg-[var(--admin-blue-soft)] transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">
                            {visitDeal?.dayLabel || `Visit ${index + 1}`}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {visitDate}
                            {visitRange.start
                              ? ` · ${visitRange.start}${visitRange.end ? ` - ${visitRange.end}` : ''}`
                              : ''}
                          </p>
                          {(visit as any).reference_id ? (
                            <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                              {(visit as any).reference_id}
                            </p>
                          ) : null}
                        </div>
                        <Badge className={`${getStatusColor(visit.status || '', (visit as any).notes)} text-[10px] px-1.5 py-0 capitalize`}>
                          {statusLabel}
                        </Badge>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        ) : (
        <div className="mt-6 space-y-5 pb-10">
          {/* Customer Details Section */}
          <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Customer Details
            </h3>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <AvatarPreview name={customerDisplayName} imageUrl={customerAvatarUrl} />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{customerDisplayName}</p>
                  </div>
                </div>
                <Badge variant={profile ? 'default' : 'secondary'} className="text-[10px] px-1.5 py-0">
                  {getCustomerType(appt!)}
                </Badge>
              </div>
              <div className="space-y-2">
                {customerPhone !== '—' && (
                <div className="flex items-center gap-2 text-sm">
                  <Phone className="h-4 w-4 text-slate-400 flex-shrink-0" />
                  <span className="text-slate-600">{customerPhone}</span>
                </div>
                )}
                {customerEmail !== '—' && (
                <div className="flex items-center gap-2 text-sm">
                  <Mail className="h-4 w-4 text-slate-400 flex-shrink-0" />
                  <span className="text-slate-600">{customerEmail}</span>
                </div>
                )}
                {customerPhone === '—' && customerEmail === '—' && (
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-slate-400">No contact information</span>
                  </div>
                )}
                {/* Removed first/last name rows per request */}
              </div>
            </div>
          </section>

          {/* Appointment Details Section */}
          <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Appointment Details
              </h3>
              {appointmentReferenceId && (
                <Badge variant="outline" className="text-[10px] font-mono">
                  {appointmentReferenceId}
                </Badge>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className={`h-auto p-0 hover:bg-transparent hover:text-inherit focus-visible:ring-0 focus-visible:ring-offset-0 ${
                      (isPackageSheet ? packageStatusLocked : sheetIsSource || isFinalStatus)
                        ? 'opacity-50 cursor-not-allowed'
                        : ''
                    }`}
                    disabled={
                      isPackageSheet
                        ? packageStatusLocked || !onPackageStatusChange
                        : sheetIsSource || isFinalStatus
                    }
                  >
                    <div className="flex items-center gap-1">
                      <Badge
                        className={`${getStatusColor(
                          isPackageSheet ? packageStatus : appt!.status,
                          (appt as any).notes
                        )} text-xs`}
                      >
                        {isPackageSheet
                          ? packageStatusLabel
                          : getAppointmentStatusLabel(
                              appt!.status,
                              (appt as any).notes,
                              getRescheduleHints(appt as any)
                            )}
                      </Badge>
                      {!(isPackageSheet
                        ? packageStatusLocked || !onPackageStatusChange
                        : sheetIsSource || isFinalStatus) && (
                        <ChevronDown className="h-3 w-3 text-slate-400" />
                      )}
                    </div>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    disabled={
                      isPackageSheet
                        ? packageStatusLocked || packageIsTarget
                        : sheetIsSource || sheetIsTarget || isFinalStatus
                    }
                    onSelect={() => {
                      if (isPackageSheet) {
                        if (packageStatusLocked || packageIsTarget) return;
                        handleStatusUpdate('confirmed');
                        return;
                      }
                      if (sheetIsSource || sheetIsTarget || isFinalStatus) return;
                      handleStatusUpdate('confirmed');
                    }}
                    className={
                      (isPackageSheet ? packageStatus : appt!.status) === 'confirmed'
                        ? 'bg-slate-100'
                        : ''
                    }
                  >
                    Confirmed
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={
                      isPackageSheet
                        ? packageStatusLocked || packageIsUpcoming
                        : sheetIsSource || isFinalStatus || sheetIsUpcoming
                    }
                    onSelect={() => {
                      if (isPackageSheet) {
                        if (packageStatusLocked || packageIsUpcoming) return;
                        handleStatusUpdate('completed');
                        return;
                      }
                      if (sheetIsSource || isFinalStatus || sheetIsUpcoming) return;
                      handleStatusUpdate('completed');
                    }}
                    className={
                      (isPackageSheet ? packageStatus : appt!.status) === 'completed'
                        ? 'bg-slate-100'
                        : ''
                    }
                  >
                    Completed
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={
                      isPackageSheet
                        ? packageStatusLocked || packageIsTarget
                        : sheetIsSource || sheetIsTarget || isFinalStatus
                    }
                    onSelect={() => {
                      if (isPackageSheet) {
                        if (packageStatusLocked || packageIsTarget) return;
                        handleStatusUpdate('cancelled');
                        return;
                      }
                      if (sheetIsSource || sheetIsTarget || isFinalStatus) return;
                      handleStatusUpdate('cancelled');
                    }}
                    className={
                      (isPackageSheet ? packageStatus : appt!.status) === 'cancelled'
                        ? 'bg-slate-100'
                        : ''
                    }
                  >
                    Cancelled
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={
                      isPackageSheet
                        ? packageStatusLocked || packageIsUpcoming
                        : sheetIsSource || isFinalStatus || sheetIsUpcoming
                    }
                    onSelect={() => {
                      if (isPackageSheet) {
                        if (packageStatusLocked || packageIsUpcoming) return;
                        handleStatusUpdate('no_show');
                        return;
                      }
                      if (sheetIsSource || isFinalStatus || sheetIsUpcoming) return;
                      handleStatusUpdate('no_show');
                    }}
                    className={
                      (isPackageSheet ? packageStatus : appt!.status) === 'no_show'
                        ? 'bg-slate-100'
                        : ''
                    }
                  >
                    Missed
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {cancelOrRescheduleBy ? (
              <CancelOrRescheduleByCallout info={cancelOrRescheduleBy} />
            ) : null}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-slate-500 mb-1">Date</p>
                  <p className="text-sm font-medium text-slate-900">{appointmentDateLabel}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Time</p>
                  {timeRange.hasMultipleTimes && serviceTimeWindows.length > 0 ? (
                    <div className="flex flex-col gap-1">
                      {serviceTimeWindows.map((window, index) => (
                        <p key={`${window.startRaw}-${index}`} className="text-sm font-medium text-slate-900">
                          {window.startLabel}
                          {window.endLabel ? ` – ${window.endLabel}` : ''}
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm font-medium text-slate-900">
                      {timeRange.shortLabel ||
                        `${timeRange.start}${timeRange.end ? ` - ${timeRange.end}` : ''}`}
                    </p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-slate-500 mb-1">Duration</p>
                  <p className="text-sm font-medium text-slate-900">{appointmentDuration} minutes</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Total Services</p>
                  <p className="text-sm font-medium text-slate-900">
                    {services.length > 0 ? services.length : '—'}
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-xs text-slate-500 mb-1">Professionals</p>
                <div className="flex flex-col gap-2">
                  {visibleProfessionalEntries.map((pro) => (
                    <div
                      key={pro.id}
                      className="flex items-center gap-3 rounded-md border border-[var(--admin-border)] bg-white px-3 py-2"
                    >
                      <AvatarPreview name={pro.name} imageUrl={getProfessionalAvatarImage(pro)} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 truncate">{pro.name}</p>
                        {pro.role && <p className="text-xs text-slate-500 truncate">{pro.role}</p>}
                        {professionalSlots[pro.id] && professionalSlots[pro.id].length > 0 ? (
                          <ul className="mt-2 space-y-1">
                            {professionalSlots[pro.id].map((slot, idx) => (
                              <li key={`${pro.id}-slot-${idx}`} className="text-xs text-slate-500 flex flex-wrap gap-1">
                                <span className="font-medium text-slate-700">{slot.serviceName}</span>
                                <span>•</span>
                                <span>
                                  {formatSlotTime(slot.start)} – {formatSlotTime(slot.end)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 text-xs text-slate-400">No time slots scheduled</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Payment Details Section */}
          <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Payment Details
              </h3>
              <div className="flex items-center gap-2 flex-wrap justify-end">
                {paymentReferenceId ? (
                  <Badge variant="outline" className="text-[10px] font-mono">
                    {paymentReferenceId}
                    {paymentIdDisplay.shared ? ' · shared' : ''}
                  </Badge>
                ) : paymentReferenceMessage ? (
                  <Badge variant="outline" className="text-[10px] font-normal text-slate-500">
                    {paymentReferenceMessage}
                  </Badge>
                ) : null}
                <PaymentStatusBadge
                  paymentState={derivedPaymentState}
                  paymentMethod={paymentInfo.method}
                  className="text-xs"
                />
                {canCollectCash ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px]"
                    onClick={() => {
                      if (!collectCashTarget?.id || !onPaymentStatusChange) return;
                      void onPaymentStatusChange(String(collectCashTarget.id), 'paid');
                    }}
                  >
                    Collect cash
                  </Button>
                ) : null}
              </div>
            </div>
            {dealInfo ? (
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-slate-500 mb-1">Method</p>
                  <p className="font-medium text-slate-900">{paymentMethodLabel}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Part of package</p>
                  <p className="font-medium text-slate-900">
                    {dealInfo.dayLabel || 'Multi-visit package'}
                  </p>
                </div>
                <p className="col-span-2 text-[11px] text-slate-500">
                  Visit and package amounts are in Package payment below.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-slate-500 mb-1">Method</p>
                  <p className="font-medium text-slate-900">{paymentMethodLabel}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Amount</p>
                  <p className="font-medium text-slate-900">{totalAmountLabel}</p>
                </div>
              </div>
            )}
          </section>

          {dealInfo && (
            <DealParentDetailSection
              deal={dealInfo}
              formatMoney={formatMoney}
              currentAppointmentId={appt?.id}
              onSiblingClick={handlePackageSiblingClick}
              storedTax={packageStoredTax}
              visitShareUSD={visitShareUSD}
              visitDayServicesUSD={visitShareBreakdown?.subtotalUSD ?? 0}
              visitTaxAmountUSD={visitShareBreakdown?.taxAmountUSD ?? 0}
              visitTaxPercentage={visitShareBreakdown?.taxPercentage ?? 0}
            />
          )}

          {/* Services Details Section */}
          <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {dealInfo ? 'Services on this visit' : 'Services Details'}
            </h3>
            {services.length > 0 ? (
              <div className="space-y-3">
                {services.map((service, idx) => {
                  const serviceName = service?.service_name || service?.name || 'Service';
                  const resolvedProfessional = resolveServiceProfessionalDisplay(
                    service,
                    idx,
                    appt,
                    appointmentSegments,
                    mergedProfessionalsMap
                  );
                  const serviceProfessional = resolvedProfessional.name;
                  const serviceProfessionalImage = resolvedProfessional.image;
                  const timeWindow = serviceTimeWindows[idx];
                  
                  const servicePriceRawUSD = getServicePrice(service);
                  const serviceDurationRaw = getServiceDuration(service);
                  const serviceDuration =
                    serviceDurationRaw > 0
                      ? serviceDurationRaw
                      : timeWindow?.durationMinutes || normalizedFallbackDuration;
                  const servicePriceUSD =
                    servicePriceRawUSD > 0 ? servicePriceRawUSD : fallbackServicePriceUSD;
                  const servicePrice = convertFromUSD(servicePriceUSD);
                  return (
                    <div
                      key={idx}
                      className="rounded-md border border-[var(--admin-border)] bg-white px-4 py-3 space-y-2"
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex-1 space-y-2">
                          <p className="text-sm font-semibold text-slate-900">{serviceName}</p>
                          <div className="flex items-center gap-2">
                            <AvatarPreview
                              name={serviceProfessional}
                              imageUrl={serviceProfessionalImage}
                              size="sm"
                            />
                            <div>
                              <p className="text-xs text-slate-500">
                                Professional:{' '}
                                <span className="font-medium text-slate-700">{serviceProfessional}</span>
                              </p>
                            </div>
                          </div>
                        </div>
                        <Badge variant="outline" className="text-[10px] px-2 py-0.5 ml-2">
                          #{idx + 1}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                        <div>
                          <p className="text-xs text-slate-500">Time</p>
                          <p className="text-sm font-medium text-slate-900">
                            {timeWindow?.startLabel && timeWindow?.endLabel
                              ? `${timeWindow.startLabel} – ${timeWindow.endLabel}`
                              : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-slate-500">Duration</p>
                          <p className="text-sm font-medium text-slate-900">
                            {serviceDuration > 0 ? `${serviceDuration} mins` : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-slate-500">Price</p>
                          <p className="text-sm font-medium text-slate-900">
                            {servicePrice > 0 ? formatCurrency(servicePrice) : '—'}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="pt-2 border-t border-[var(--admin-border)] space-y-2">
                  {(() => {
                    const isOfferPackage =
                      manageMode === 'all' ||
                      (dealInfo
                        ? dealInfo.siblingCount > 1 || dealInfo.totalDays > 1
                        : Boolean((appt as any)?.offer_id && (appt as any)?.group_booking_id));
                    const isPerDayGroup = manageMode === 'per_day' && perDaySiblings.length > 1;

                    // Offer package money lives in Package payment card only
                    if (isOfferPackage) {
                      return (
                        <p className="text-[11px] text-slate-500">
                          This visit amount ({formatMoney(visitShareUSD)}) and package total (
                          {formatMoney(packagePaidUSD)}) are shown in Package payment above.
                        </p>
                      );
                    }

                    const breakdown = getAppointmentVisitAmountBreakdown(appt as any, salonTaxOptions);
                    const subtotal = breakdown.subtotalUSD;
                    const taxAmount = breakdown.taxAmountUSD;
                    const taxPercentage = breakdown.taxPercentage;
                    const visitTotalUSD =
                      breakdown.totalUSD > 0.009
                        ? breakdown.totalUSD
                        : totalAmountUSD;
                    const showTax = breakdown.taxEnabled && taxAmount > 0.009 && subtotal > 0.009;

                    return (
                      <>
                        {subtotal > 0.009 ? (
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-slate-600">Subtotal</span>
                            <span className="text-sm font-medium text-slate-900">
                              {formatCurrency(convertFromUSD(subtotal))}
                            </span>
                          </div>
                        ) : null}
                        {showTax ? (
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-slate-600">
                              Tax ({formatTaxPercentLabel(taxPercentage)})
                            </span>
                            <span className="text-sm font-medium text-slate-900">
                              {formatCurrency(convertFromUSD(taxAmount))}
                            </span>
                          </div>
                        ) : null}
                        <div className="flex items-center justify-between pt-1 border-t border-[var(--admin-border)]">
                          <span className="text-sm font-semibold text-slate-900">Total</span>
                          <span className="text-sm font-semibold text-slate-900">
                            {formatCurrency(convertFromUSD(visitTotalUSD))}
                          </span>
                        </div>
                        {isPerDayGroup ? (
                          <p className="text-[11px] text-slate-500 pt-0.5">
                            This day&apos;s services, tax, and total. Cancel or reschedule applies to
                            this visit only.
                          </p>
                        ) : null}
                      </>
                    );
                  })()}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">No services assigned.</p>
            )}
          </section>

          {/* Payment History Section */}
          <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Payment History
            </h3>
            {isPerDayMultiVisit && !showingPackageOverview ? (
              <p className="text-xs text-slate-500">
                Amounts below are for this visit. The card was charged once for the full multi-day booking.
              </p>
            ) : null}
            {paymentHistoryLoading ? (
              <p className="text-xs text-slate-500">Loading payment history...</p>
            ) : displayPaymentHistory.length === 0 ? (
              <p className="text-xs text-slate-500">No payment transactions recorded.</p>
            ) : (
              <div className="space-y-2">
                {displayPaymentHistory.map((payment) => {
                  const isExpanded = expandedPaymentIds.has(payment.id);
                  const isLinked = payment._fromLinkedAppointment === true;
                  const rawAmount = Number(payment.amount_usd || 0);
                  const displayAmount = getPerDayHistoryChargeAmount(payment, {
                    isPerDayMultiVisit: isPerDayMultiVisit && !isLinked,
                    visitAmountUsd: visitChargeUSD,
                  });
                  const visitChargeLabel = getPerDayHistoryChargeLabel(payment, {
                    isPerDayMultiVisit: isPerDayMultiVisit && !isLinked,
                    visitAmountUsd: visitChargeUSD,
                  });
                  const collection =
                    payment.payment_type === 'reschedule_fee' ||
                    payment.payment_type === 'cancellation_fee' ||
                    payment.payment_type === 'missed_fee'
                      ? getPolicyFeeCollectionStatus(payment as any)
                      : 'collected';
                  const paymentTypeLabel =
                    visitChargeLabel ||
                    (payment.payment_type === 'reschedule_fee' ||
                    payment.payment_type === 'cancellation_fee' ||
                    payment.payment_type === 'missed_fee'
                      ? policyFeeTypeLabel(payment.payment_type, collection, {
                          paidAsOutstandingDues: wasPaidAsOutstandingDues(
                            payment as any
                          ),
                        })
                      : payment.payment_type === 'refund'
                        ? 'Refund to Customer'
                        : payment.payment_type === 'booking_charge'
                          ? 'Booking Charge'
                          : payment.payment_type);
                  const showSharedBookingHint =
                    Boolean(visitChargeLabel) &&
                    multiDayCumulativeBookingUSD > visitChargeUSD + 0.05;

                  return (
                    <PolicyFeeHistoryRow
                      key={payment.id}
                      payment={{ ...(payment as any), amount_usd: displayAmount }}
                      formatMoney={(usd) => formatCurrency(convertFromUSD(usd))}
                      titleOverride={paymentTypeLabel}
                      linkedHint={isLinked ? 'From original appointment' : null}
                      extraHint={
                        showSharedBookingHint
                          ? `Share of shared booking ${formatCurrency(
                              convertFromUSD(
                                Math.max(multiDayCumulativeBookingUSD, rawAmount)
                              )
                            )}`
                          : null
                      }
                      trailing={
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0"
                          onClick={() => {
                            setExpandedPaymentIds((prev) => {
                              const next = new Set(prev);
                              if (isExpanded) {
                                next.delete(payment.id);
                              } else {
                                next.add(payment.id);
                              }
                              return next;
                            });
                          }}
                        >
                          <ChevronDown
                            className={`h-4 w-4 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                          />
                        </Button>
                      }
                    >
                      {isExpanded ? (
                        <div className="pt-3 border-t border-slate-100 space-y-3 text-xs">

                          {/* ── Transaction identifiers ── */}
                          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                            <div>
                              <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-0.5">Direction</p>
                              <span className={`inline-flex items-center gap-1 font-medium capitalize ${payment.direction === 'charge' ? 'text-green-700' : 'text-red-600'}`}>
                                {payment.direction === 'charge' ? '↑' : '↓'} {payment.direction}
                              </span>
                            </div>
                            <div>
                              <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-0.5">Currency</p>
                              <span className="font-mono font-medium text-slate-700 uppercase">{payment.currency || 'USD'}</span>
                            </div>
                            {payment.payment_intent_id && (
                              <div className="col-span-2">
                                <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-0.5">Payment Intent</p>
                                <p className="font-mono text-[10px] text-slate-600 break-all bg-slate-50 border border-[var(--admin-border)] rounded px-2 py-1">
                                  {payment.payment_intent_id}
                                </p>
                              </div>
                            )}
                            {payment.refund_id && (
                              <div className="col-span-2">
                                <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-0.5">Refund ID</p>
                                <p className="font-mono text-[10px] text-slate-600 break-all bg-slate-50 border border-[var(--admin-border)] rounded px-2 py-1">
                                  {payment.refund_id}
                                </p>
                              </div>
                            )}
                          </div>

                          {/* ── Transaction meta (reason, amounts, etc.) ── */}
                          {payment.meta && typeof payment.meta === 'object' && Object.keys(payment.meta).length > 0 && (() => {
                            const m = payment.meta as any;
                            const rows: { label: string; value: string; highlight?: string }[] = [];
                            if (m.reason)             rows.push({ label: 'Reason', value: String(m.reason).replace(/_/g, ' '), highlight: 'capitalize' });
                            if (m.refund_type)        rows.push({ label: 'Refund Type', value: String(m.refund_type).replace(/_/g, ' '), highlight: 'capitalize' });
                            if (m.cancellation_fee != null) rows.push({ label: 'Cancellation Fee Retained', value: formatCurrency(convertFromUSD(Number(m.cancellation_fee))), highlight: 'text-amber-700' });
                            if (m.charge_amount != null)    rows.push({ label: 'Charged Amount', value: formatCurrency(convertFromUSD(Number(m.charge_amount))), highlight: 'text-green-700' });
                            if (m.refund_amount != null)    rows.push({ label: 'Refunded Amount', value: formatCurrency(convertFromUSD(Number(m.refund_amount))), highlight: 'text-red-600' });
                            if (m.original_amount != null)  rows.push({ label: 'Original Amount', value: formatCurrency(convertFromUSD(Number(m.original_amount))) });
                            if (m.charge_percentage != null) rows.push({ label: 'Charge %', value: `${Number(m.charge_percentage).toFixed(1)}%` });
                            if (m.payment_method)    rows.push({ label: 'Payment Method', value: String(m.payment_method), highlight: 'capitalize' });
                            if (m.policy_applied != null) rows.push({ label: 'Policy Applied', value: m.policy_applied ? 'Yes' : 'No (Override)' });
                            if (m.appointment_date)  rows.push({ label: 'Appointment Date', value: (() => { try { return format(new Date(m.appointment_date), 'MMM d, yyyy'); } catch { return m.appointment_date; } })() });
                            if (m.appointment_time)  rows.push({ label: 'Appointment Time', value: m.appointment_time });
                            if (rows.length === 0) return null;
                            return (
                              <div>
                                <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-1.5">Transaction Details</p>
                                <div className="rounded-md border border-[var(--admin-border)] divide-y divide-slate-100 overflow-hidden">
                                  {rows.map(({ label, value, highlight }) => (
                                    <div key={label} className="flex items-center justify-between px-3 py-1.5 bg-white">
                                      <span className="text-slate-500">{label}</span>
                                      <span className={`font-medium text-slate-900 ${highlight || ''}`}>{value}</span>
                                    </div>
                                  ))}
                                  {(m.admin_comment) && (
                                    <div className="px-3 py-2 bg-slate-50">
                                      <p className="text-slate-500 mb-0.5">Admin Comment</p>
                                      <p className="text-slate-700 italic">{m.admin_comment}</p>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })()}

                          {/* ── Policy Snapshot ── */}
                          {payment.policy_snapshot && typeof payment.policy_snapshot === 'object' && (() => {
                            const ps = payment.policy_snapshot as any;
                            const cp = ps.cancellation_policy || (ps.fee_percentage != null && payment.payment_type === 'cancellation_fee' ? ps : null);
                            const rp = ps.reschedule_policy || (ps.fee_percentage != null && payment.payment_type === 'reschedule_fee' ? ps : null);
                            const mp =
                              ps.missed_policy ||
                              (ps.fee_percentage != null && payment.payment_type === 'missed_fee' ? ps : null);
                            const tp = ps.tax_policy;
                            return (
                              <div>
                                <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-1.5">Applied Policies</p>
                                <div className="space-y-2">
                                  {cp && (
                                    <div className="rounded-md border border-rose-100 bg-rose-50/40 px-3 py-2 space-y-1">
                                      <p className="text-[10px] font-semibold text-rose-700 uppercase tracking-wide">Cancellation Policy</p>
                                      {cp.fee_policy_enabled && <p className="text-slate-600">Fee: <span className="font-medium text-slate-800">{cp.fee_percentage}%</span> within <span className="font-medium text-slate-800">{cp.fee_window_hours}h</span></p>}
                                      {cp.cutoff_policy_enabled && <p className="text-slate-600">Cutoff: <span className="font-medium text-slate-800">{cp.cutoff_hours_before}h</span> before appointment</p>}
                                      {!cp.fee_policy_enabled && !cp.cutoff_policy_enabled && <p className="text-slate-500 italic">No active rules</p>}
                                    </div>
                                  )}
                                  {rp && (
                                    <div className="rounded-md border border-purple-100 bg-purple-50/40 px-3 py-2 space-y-1">
                                      <p className="text-[10px] font-semibold text-purple-700 uppercase tracking-wide">Reschedule Policy</p>
                                      {rp.fee_policy_enabled && <p className="text-slate-600">Fee: <span className="font-medium text-slate-800">{rp.fee_percentage}%</span> within <span className="font-medium text-slate-800">{rp.fee_window_hours}h</span></p>}
                                      {rp.cutoff_policy_enabled && <p className="text-slate-600">Cutoff: <span className="font-medium text-slate-800">{rp.cutoff_hours_before}h</span> before appointment</p>}
                                      {rp.max_reschedules_enabled && <p className="text-slate-600">Max reschedules: <span className="font-medium text-slate-800">{rp.max_reschedules}</span></p>}
                                    </div>
                                  )}
                                  {mp && (
                                    <div className="rounded-md border border-amber-100 bg-amber-50/40 px-3 py-2 space-y-1">
                                      <p className="text-[10px] font-semibold text-amber-700 uppercase tracking-wide">Missed Policy</p>
                                      {mp.fee_policy_enabled
                                        ? <p className="text-slate-600">Fee: <span className="font-medium text-slate-800">{mp.fee_percentage}%</span></p>
                                        : <p className="text-slate-500 italic">Disabled</p>}
                                    </div>
                                  )}
                                  {tp && (
                                    <div className="rounded-md border border-[var(--admin-border)] bg-[var(--admin-blue-soft)]/60 px-3 py-2 space-y-1">
                                      <p className="text-[10px] font-semibold text-[var(--admin-blue-strong)] uppercase tracking-wide">Tax Policy</p>
                                      {tp.tax_enabled
                                        ? <p className="text-slate-600">Enabled: <span className="font-medium text-slate-800">{tp.tax_percentage}%</span></p>
                                        : <p className="text-slate-500 italic">Disabled</p>}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })()}

                        </div>
                      ) : null}
                    </PolicyFeeHistoryRow>
                  );
                })}
              </div>
            )}
            {multiDayBookingChargeNote ? (
              <p className="text-xs border-t border-sky-100 pt-3 mt-1 leading-relaxed text-sky-800 bg-sky-50/80 -mx-4 px-4 py-2.5 rounded-b-lg">
                This is Visit {multiDayBookingChargeNote.visitNumber} of{' '}
                {multiDayBookingChargeNote.totalVisits} in a multi-day booking.{' '}
                <span className="font-bold text-sky-900">
                  Total cumulative Booking Charge ={' '}
                  {multiDayBookingChargeNote.totalFormatted}
                </span>
              </p>
            ) : null}
          </section>

          {/* Linked Rescheduled Appointment Section */}
          {(sheetIsSource || sheetIsTarget) && (
            <section className="rounded-lg border border-purple-200 bg-purple-50 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-purple-700">
                  {sheetIsSource ? 'Rescheduled To' : 'Rescheduled From'}
                </h3>
                <Badge className="bg-purple-100 text-purple-700 text-[10px] px-1.5 py-0 border border-purple-200">
                  Linked Appointment
                </Badge>
              </div>

              {linkedAppointmentLoading ? (
                <div className="text-xs text-purple-500 animate-pulse">Loading linked appointment…</div>
              ) : linkedAppointment ? (
                <div
                  className="rounded-md border border-purple-200 bg-white p-3 space-y-2 cursor-pointer hover:bg-purple-50 transition-colors"
                  onClick={() => onStatusUpdate && onStatusUpdate()}
                  title="This appointment is linked via the reschedule flow"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {linkedAppointment.reference_id && (
                        <span className="font-mono text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                          {linkedAppointment.reference_id}
                        </span>
                      )}
                      <Badge
                        className={`text-[10px] px-1.5 py-0 ${
                          sheetIsSource
                            ? 'bg-blue-100 text-blue-700 border border-blue-200'
                            : 'bg-purple-100 text-purple-700 border border-purple-200'
                        }`}
                      >
                        {getAppointmentStatusLabel(
                          linkedAppointment.status,
                          linkedAppointment.notes,
                          getRescheduleHints(linkedAppointment)
                        )}
                      </Badge>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-600">
                    <span className="font-medium">
                      {format(new Date(linkedAppointment.appointment_date), 'EEE, MMM d, yyyy')}
                    </span>
                    {linkedAppointment.start_time && (
                      <>
                        <span className="text-slate-300">•</span>
                        <span>
                          {format(new Date(`2000-01-01T${linkedAppointment.start_time}`), 'h:mm a')}
                          {linkedAppointment.end_time
                            ? ` – ${format(new Date(`2000-01-01T${linkedAppointment.end_time}`), 'h:mm a')}`
                            : ''}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-[10px] text-purple-500 italic">
                    {sheetIsSource
                      ? 'The customer rescheduled to this appointment.'
                      : 'This was the original appointment before rescheduling.'}
                  </p>
                </div>
              ) : (
                <div className="text-xs text-slate-400">Linked appointment not found.</div>
              )}
            </section>
          )}

          {appointmentNotesAreDescriptive(formattedNotes) ? (
            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Notes
              </h3>
              <ul className="space-y-2">
                {formattedNotes.map((item, index) => (
                  <li
                    key={`${item.kind}-${index}`}
                    className={cn(
                      'rounded-md px-3 py-2.5',
                      item.kind === 'system'
                        ? 'bg-[var(--admin-canvas)] border border-[var(--admin-border)]'
                        : 'bg-white border border-[var(--admin-border)]'
                    )}
                  >
                    <p
                      className={cn(
                        'text-sm leading-snug',
                        item.kind === 'system'
                          ? 'font-medium text-slate-800'
                          : 'text-slate-700 whitespace-pre-wrap'
                      )}
                    >
                      {item.title}
                    </p>
                    {item.detail ? (
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">{item.detail}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-2 shadow-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Metadata
            </h3>
            <div className="grid grid-cols-1 gap-2 text-xs sm:text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Created</span>
                <span className="font-medium text-slate-900">{createdAt}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Updated</span>
                <span className="font-medium text-slate-900">{updatedAt}</span>
              </div>
            </div>
          </section>
        </div>
        )}
            </div>
        </>
        ) : (
          <div className="px-6 py-16 text-center text-sm text-slate-500">
            Select an appointment to view its details.
          </div>
        )}
      </SheetContent>
    </Sheet>

      <AdjustAppointmentDialog
        open={adjustOpen}
        onOpenChange={setAdjustOpen}
        appointment={activeDetailAppointment || appointment}
        packageVisits={
          // Offer packages use package tabs; per-day multi-day uses Related days siblings.
          isPackageSheet && packageVisits.length > 1
            ? packageVisits
            : perDaySiblings.length > 1
              ? (perDaySiblings as AppointmentWithDetails[])
              : null
        }
        offerValidity={adjustOfferValidity}
        initialMode={adjustMode}
        onSuccess={() => {
          onStatusUpdate?.();
        }}
      />

      <AlertDialog
        open={statusConfirm.open}
        onOpenChange={(open) => {
          if (!open) {
            setStatusConfirm(emptyStatusConfirm());
          }
        }}
      >
        <AlertDialogContent
          className={`z-[80] ${
            statusConfirm.isOfferPackageAction ? 'max-w-lg sm:max-w-xl' : 'max-w-sm'
          }`}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">
              {statusConfirm.isOfferPackageAction
                ? statusConfirm.newStatus === 'no_show'
                  ? 'Mark package as missed'
                  : 'Cancel package offer'
                : 'Confirm Status Change'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-slate-600">
                <p>
                  {statusConfirm.isOfferPackageAction ? (
                    <>
                      Confirm to set the whole package to{' '}
                      <span className="font-semibold text-slate-900">
                        {statusConfirm.newStatus === 'no_show' ? 'Missed' : 'Cancelled'}
                      </span>
                      {appt ? (
                        <>
                          {' '}
                          for{' '}
                          <span className="font-semibold text-slate-800">
                            {getCustomerDisplayName(appt, authNamesMap)}
                          </span>
                        </>
                      ) : null}
                      .
                    </>
                  ) : (
                    <>
                      Are you sure you want to change the{' '}
                      {statusConfirm.isPackage ? 'package' : 'appointment'} status to{' '}
                      <span className="font-semibold text-slate-900">
                        {statusConfirm.newStatus === 'no_show'
                          ? 'Missed'
                          : (statusConfirm.newStatus || '')
                              .replace(/_/g, ' ')
                              .replace(/\b\w/g, (l) => l.toUpperCase())}
                      </span>
                      {appt ? (
                        <>
                          {' '}
                          for{' '}
                          <span className="font-semibold text-slate-800">
                            {getCustomerDisplayName(appt, authNamesMap)}
                          </span>
                        </>
                      ) : null}
                      ?
                      {statusConfirm.requireReason
                        ? ' The customer will be notified with your reason.'
                        : null}
                    </>
                  )}
                </p>
                {statusConfirm.isOfferPackageAction ? (
                  <OfferPackageCancelNotice
                    visits={
                      statusConfirm.packageVisitsOverride?.length
                        ? statusConfirm.packageVisitsOverride
                        : packageVisits
                    }
                    actionLabel={
                      statusConfirm.newStatus === 'no_show' ? 'Missed' : 'Cancelled'
                    }
                  />
                ) : null}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {statusConfirm.requireReason || statusConfirm.newStatus === 'no_show' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="sheet-cancel-reason" className="text-sm text-slate-700">
                  {statusConfirm.newStatus === 'no_show' ? (
                    'Reason / Note (optional)'
                  ) : (
                    <>
                      Reason for cancellation <span className="text-red-500">*</span>
                    </>
                  )}
                </Label>
                <CharCount
                  length={statusConfirm.reason.length}
                  max={
                    statusConfirm.newStatus === 'no_show'
                      ? FORM_LIMITS.missedNote.max
                      : FORM_LIMITS.cancelReason.max
                  }
                />
              </div>
              <Textarea
                id="sheet-cancel-reason"
                value={statusConfirm.reason}
                maxLength={
                  statusConfirm.newStatus === 'no_show'
                    ? FORM_LIMITS.missedNote.max
                    : FORM_LIMITS.cancelReason.max
                }
                onChange={(e) => {
                  const maxLen =
                    statusConfirm.newStatus === 'no_show'
                      ? FORM_LIMITS.missedNote.max
                      : FORM_LIMITS.cancelReason.max;
                  setStatusConfirm((prev) => ({ ...prev, reason: clampText(e.target.value, maxLen) }));
                }}
                placeholder={
                  statusConfirm.newStatus === 'no_show'
                    ? 'Optional note (e.g. client did not arrive, unreachable by phone)'
                    : 'Enter the reason (visible to the customer)'
                }
                className="min-h-[80px] resize-y text-sm"
              />
              {statusConfirm.newStatus === 'no_show' ? (
                <div className="space-y-1.5">
                  <p className="text-xs text-slate-500">
                    Optional. Customer will receive a notification that their appointment was marked
                    as missed.
                  </p>
                  {missedFeePreviewLoading ? (
                    <p className="text-xs text-slate-500">Loading missed fee…</p>
                  ) : missedFeePreview && missedFeePreview.feeAmount > 0.009 ? (
                    <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-md px-2.5 py-2">
                      Missed fee{missedFeePreview.feePercentage != null ? ` (${missedFeePreview.feePercentage}%)` : ''}:{' '}
                      <span className="font-semibold">
                        {formatCurrency(convertFromUSD(missedFeePreview.feeAmount))}
                      </span>
                      {missedFeePreview.collectionMode === 'card_retention'
                        ? ` — card keeps this amount and refunds ${formatCurrency(convertFromUSD(missedFeePreview.refundAmount))}.`
                        : ' — recorded as outstanding due for cash / unpaid.'}
                    </p>
                  ) : missedFeePreview ? (
                    <p className="text-xs text-slate-500">
                      No missed fee will be charged under the current policy.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-8 px-4 text-xs">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="h-8 px-4 text-xs"
              onClick={(event) => {
                event.preventDefault();
                if (statusConfirm.requireReason && !statusConfirm.reason.trim()) {
                  toast({
                    title: 'Reason required',
                    description: 'Please provide a reason for cancellation.',
                    variant: 'destructive',
                  });
                  return;
                }
                const next = statusConfirm.newStatus;
                const asPackage = statusConfirm.isPackage;
                const reason =
                  statusConfirm.reason.trim() ||
                  (next === 'no_show' ? 'Marked as missed' : undefined);
                const visitsOverride = statusConfirm.packageVisitsOverride;
                setStatusConfirm(emptyStatusConfirm());
                if (next) void applyStatusChange(next, asPackage, reason, visitsOverride);
              }}
            >
              {statusConfirm.isOfferPackageAction
                ? statusConfirm.newStatus === 'no_show'
                  ? 'Mark package missed'
                  : 'Cancel whole package'
                : 'Confirm'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}




