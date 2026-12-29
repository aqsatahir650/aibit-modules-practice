'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { AppointmentWithDetails } from '@/lib/database.types';
import { format } from 'date-fns';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { api, fetchAllPages } from '@/lib/api-client';
import { ChevronDown, RefreshCw } from 'lucide-react';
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
import {
  getRescheduleHints,
  isRescheduleSourceAppointment,
  getAppointmentStatusLabel,
  derivePaymentState,
  resolveCancelOrRescheduleBy,
} from '@/lib/payment-status';
import { PaymentStatusBadge } from '@/components/appointments/PaymentColumnBadges';
import {
  getAppointmentVisitAmountBreakdown,
  getDealVisitInfo,
  getGroupVisitDayNumber,
  getPackageGenerationVisits,
  hydratePackageVisitAppointments,
  isDealSiblingRescheduleSource,
  resolveLiveMultiDayVisitNumbering,
  type DealContext,
} from '@/lib/offer-display';
import {
  DealParentDetailSection,
  PackagePriceBreakdownLines,
  buildDealPackagePriceBreakdown,
  getDealDateRangeLabel,
} from '@/components/appointments/DealParentBlock';
import {
  appointmentNotesAreDescriptive,
  formatAppointmentNotesForDisplay,
} from '@/lib/appointment-notes-display';
import { findStoredTaxInfo } from '@/lib/tax-calculator';
import { cn } from '@/lib/utils';
import {
  summarizePaymentLedger,
  summarizeSharedMultiDayVisitPayment,
} from '@/lib/revenue-metrics';
import {
  buildMultiDayBookingChargeNote,
  buildPerDayVisitHistoryRows,
  findSharedBookingCharge,
  getPerDayHistoryChargeAmount,
  getPerDayHistoryChargeLabel,
} from '@/lib/multi-day-payment-display';
import {
  fetchRescheduleChainAppointments,
  mergeChainLedger,
  paymentsFromAppointment,
  type ChainAppointment,
} from '@/lib/payment-chain-fetch';
import { resolvePaymentIdDisplay } from '@/lib/payment-id-display';
import { CancelOrRescheduleByCallout } from '@/components/appointments/CancelOrRescheduleByCallout';

interface PaymentDetailsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment: AppointmentWithDetails | null;
  dealContext?: DealContext | null;
  packageAppointments?: AppointmentWithDetails[] | null;
  startOnPackageOverview?: boolean;
  onPackageVisitSelect?: (appointment: AppointmentWithDetails) => void;
}

type PaymentTransaction = {
  id: string;
  appointment_id: string;
  user_id: string | null;
  payment_type: 'booking_charge' | 'reschedule_fee' | 'cancellation_fee' | 'missed_fee' | 'refund';
  direction: 'charge' | 'refund';
  amount_usd: number;
  currency: string;
  payment_intent_id: string | null;
  refund_id: string | null;
  policy_snapshot: any;
  meta: any;
  created_at: string;
  collection_status?: string | null;
  collected_at?: string | null;
  collected_via?: string | null;
};

function getCustomerName(appointment: AppointmentWithDetails | null): string {
  if (!appointment) return 'Customer';
  if ((appointment as any).profiles) {
    return `${(appointment as any).profiles.first_name || ''} ${(appointment as any).profiles.last_name || ''}`.trim() || 'Customer';
  }
  const walkin = (appointment as any).walkin_contact;
  if (walkin) {
    const parsed = typeof walkin === 'string' ? JSON.parse(walkin) : walkin;
    const name = `${parsed.first_name || ''} ${parsed.last_name || ''}`.trim();
    if (name) return name;
    if (parsed.email) return parsed.email;
    if (parsed.phone) return parsed.phone;
  }
  return 'Customer';
}

function getVisitTimeLabel(visit: AppointmentWithDetails): string {
  const raw = (visit as any).appointment_time || (visit as any).start_time || '';
  return raw ? String(raw).slice(0, 5) : '';
}

export function PaymentDetailsSheet({
  open,
  onOpenChange,
  appointment,
  dealContext = null,
  packageAppointments = null,
  startOnPackageOverview = false,
  onPackageVisitSelect,
}: PaymentDetailsSheetProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { salons } = useSalon();
  const salonNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const salon of salons || []) {
      if (salon?.id && salon.name) map.set(salon.id, salon.name);
    }
    return map;
  }, [salons]);
  const [paymentHistory, setPaymentHistory] = useState<PaymentTransaction[]>([]);
  const [ancestorGroups, setAncestorGroups] = useState<
    Array<{ appointment: ChainAppointment; payments: PaymentTransaction[] }>
  >([]);
  const [chainAllPayments, setChainAllPayments] = useState<PaymentTransaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedPaymentIds, setExpandedPaymentIds] = useState<Set<string>>(new Set());
  /** 'overview' = package summary; otherwise appointment id for a visit */
  const [packageTab, setPackageTab] = useState<'overview' | string>('overview');
  /** Sibling APT refs for Notes when packageAppointments / offer deal context are missing. */
  const [fetchedRelatedRefs, setFetchedRelatedRefs] = useState<string[]>([]);
  /** Self-heal: full package visits when parent passed an incomplete set. */
  const [hydratedPackageVisits, setHydratedPackageVisits] = useState<
    AppointmentWithDetails[] | null
  >(null);

  useEffect(() => {
    if (!open || !appointment?.id) {
      setHydratedPackageVisits(null);
      return;
    }
    const groupId = String((appointment as any).group_booking_id || '').trim();
    const contextCount = groupId
      ? dealContext?.siblingsByGroupId?.[groupId]?.length || 0
      : 0;
    const passedCount = packageAppointments?.length || 0;
    // Hydrate whenever this is (or may be) a multi-visit group
    if (!groupId && passedCount < 2 && contextCount < 2) {
      setHydratedPackageVisits(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const visits = await hydratePackageVisitAppointments({
          appointment,
          packageVisits: packageAppointments,
          catalog: packageAppointments,
          dealContext,
        });
        if (cancelled) return;
        if (visits.length > Math.max(passedCount, 1)) {
          setHydratedPackageVisits(visits);
        } else if (visits.length > 1 && passedCount < 2) {
          setHydratedPackageVisits(visits);
        } else {
          setHydratedPackageVisits(null);
        }
      } catch {
        if (!cancelled) setHydratedPackageVisits(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    appointment?.id,
    (appointment as any)?.group_booking_id,
    packageAppointments?.map((v) => v.id).join(','),
    dealContext,
  ]);

  const packageVisitsAll = (() => {
    const source =
      hydratedPackageVisits && hydratedPackageVisits.length > 1
        ? hydratedPackageVisits
        : packageAppointments;
    if (!source?.length) return [] as AppointmentWithDetails[];
    return [...source].sort((a, b) => {
      const da = `${a.appointment_date || ''}T${(a as any).appointment_time || (a as any).start_time || ''}`;
      const db = `${b.appointment_date || ''}T${(b as any).appointment_time || (b as any).start_time || ''}`;
      return da.localeCompare(db);
    });
  })();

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

  const isPackageSheet = packageVisitsAll.length > 1;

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
  }, [
    open,
    appointment?.id,
    startOnPackageOverview,
    isPackageSheet,
    packageVisitsAll.map((v) => v.id).join(','),
  ]);

  useEffect(() => {
    if (!open || !isPackageSheet) return;
    if (packageTab === 'overview') return;
    if (packageVisits.some((v) => v.id === packageTab)) return;
    setPackageTab(packageVisits[0]?.id || 'overview');
  }, [open, isPackageSheet, packageTab, packageVisits.map((v) => v.id).join(',')]);

  useEffect(() => {
    if (!open) {
      setFetchedRelatedRefs([]);
      return;
    }
    // Prefer package visits already passed into the sheet.
    if (packageVisits.length > 1) {
      setFetchedRelatedRefs([]);
      return;
    }
    const focus =
      (packageTab !== 'overview'
        ? packageVisits.find((v) => v.id === packageTab)
        : null) || appointment;
    const groupId = String((focus as any)?.group_booking_id || '').trim();
    const notesRaw = String((focus as any)?.notes || '');
    const needsRelated = /\[(?:Day|Visit)\s+\d+\]/i.test(notesRaw);
    if (!groupId || !needsRelated) {
      setFetchedRelatedRefs([]);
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
    appointment?.id,
    (appointment as any)?.group_booking_id,
    (appointment as any)?.notes,
    packageTab,
    packageVisits.map((v) => v.id).join(','),
  ]);

  const showingPackageOverview = isPackageSheet && packageTab === 'overview';
  const activeAppointment: AppointmentWithDetails | null =
    isPackageSheet && packageTab !== 'overview'
      ? packageVisitsAll.find((v) => v.id === packageTab) ||
        packageVisits.find((v) => v.id === packageTab) ||
        appointment
      : showingPackageOverview
        ? null
        : appointment;

  const packageDealInfo = packageVisits[0]
    ? getDealVisitInfo(packageVisits[0] as any, dealContext)
    : appointment
      ? getDealVisitInfo(appointment as any, dealContext)
      : null;

  const chargedVisit =
    (packageDealInfo?.chargedAppointmentId
      ? packageVisitsAll.find((v) => v.id === packageDealInfo.chargedAppointmentId) ||
        packageVisits.find((v) => v.id === packageDealInfo.chargedAppointmentId) ||
        (appointment?.id === packageDealInfo.chargedAppointmentId ? appointment : null)
      : null) ||
    packageVisitsAll.find((v) => Boolean(String((v as any).payment_reference_id || '').trim())) ||
    packageVisits.find((v) => Boolean(String((v as any).payment_reference_id || '').trim())) ||
    packageVisits[0] ||
    appointment;

  /** Multi-visit shared PAY: prefer charged visit for overview tip; load ALL visit ledgers. */
  const sharedLedgerAppointmentId = isPackageSheet
    ? chargedVisit?.id || packageVisits[0]?.id || null
    : null;

  const historyAppointmentId = showingPackageOverview
    ? sharedLedgerAppointmentId || chargedVisit?.id || null
    : activeAppointment?.id || sharedLedgerAppointmentId || null;

  const packageVisitIdsKey = packageVisitsAll.map((v) => v.id).join(',');

  function parseTransaction(p: any): PaymentTransaction {
    let policySnapshot = p.policy_snapshot;
    let meta = p.meta;
    if (typeof policySnapshot === 'string') {
      try {
        policySnapshot = JSON.parse(policySnapshot);
      } catch {
        policySnapshot = null;
      }
    }
    if (typeof meta === 'string') {
      try {
        meta = JSON.parse(meta);
      } catch {
        meta = {};
      }
    }
    return { ...p, amount_usd: Number(p.amount_usd), policy_snapshot: policySnapshot, meta };
  }

  useEffect(() => {
    if (!open) {
      setPaymentHistory([]);
      setAncestorGroups([]);
      setChainAllPayments([]);
      return;
    }

    const seedIds =
      isPackageSheet && packageVisitsAll.length > 1
        ? packageVisitsAll.map((v) => v.id)
        : historyAppointmentId
          ? [historyAppointmentId]
          : [];

    if (!seedIds.length) {
      setPaymentHistory([]);
      setAncestorGroups([]);
      setChainAllPayments([]);
      return;
    }

    let cancelled = false;
    const tipId = sharedLedgerAppointmentId || historyAppointmentId || seedIds[0];

    async function fetchPaymentHistory() {
      setLoading(true);
      try {
        const fetchAppt = async (id: string) =>
          (await api.appointment(id).catch(() => null)) as ChainAppointment | null;

        const chains = await Promise.all(
          seedIds.map((id) => fetchRescheduleChainAppointments(id, fetchAppt))
        );
        if (cancelled) return;

        const byId = new Map<string, ChainAppointment>();
        for (const chain of chains) {
          for (const apt of chain) {
            if (apt?.id) byId.set(apt.id, apt);
          }
        }

        const tipChain =
          chains.find((c) => c[0]?.id === tipId) ||
          chains.find((c) => c.some((a) => a.id === tipId)) ||
          chains[0] ||
          [];
        const tipMerged = mergeChainLedger(tipChain);

        const seenPay = new Set<string>();
        const allPayments: PaymentTransaction[] = [];
        for (const apt of byId.values()) {
          for (const raw of paymentsFromAppointment(apt)) {
            const parsed = parseTransaction(raw);
            const key =
              String(parsed.id || '') ||
              `${parsed.appointment_id}|${parsed.payment_type}|${parsed.direction}|${parsed.amount_usd}|${parsed.created_at}`;
            if (seenPay.has(key)) continue;
            seenPay.add(key);
            allPayments.push(parsed);
          }
        }

        const tipParsed = tipMerged.tipPayments.map(parseTransaction);
        const tipPayIds = new Set(tipParsed.map((p) => String(p.id || '')).filter(Boolean));
        const extra = allPayments.filter((p) => !p.id || !tipPayIds.has(String(p.id)));
        const groupsParsed = tipMerged.ancestorGroups.map((g) => ({
          appointment: g.appointment,
          payments: g.payments.map(parseTransaction),
        }));

        setPaymentHistory(tipParsed);
        setAncestorGroups(groupsParsed);
        setChainAllPayments(allPayments.length ? [...tipParsed, ...extra] : tipParsed);
      } catch (error) {
        console.error('Error fetching payment history:', error);
        if (!cancelled) {
          setPaymentHistory([]);
          setAncestorGroups([]);
          setChainAllPayments([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchPaymentHistory();
    return () => {
      cancelled = true;
    };
    // Load once per sheet open / visit set — tab switches only re-scope display.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- packageVisitIdsKey covers visit set
  }, [open, isPackageSheet, packageVisitIdsKey, sharedLedgerAppointmentId, historyAppointmentId]);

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
    }
  };

  const formatMoney = (usd: number) => formatCurrency(convertFromUSD(usd));

  const packageStoredTax = findStoredTaxInfo([
    ...(packageDealInfo?.chargedAppointmentId
      ? packageVisits.filter((visit) => visit.id === packageDealInfo.chargedAppointmentId)
      : []),
    ...packageVisits,
    activeAppointment,
    appointment,
  ].filter(Boolean) as AppointmentWithDetails[]);

  const packagePriceBreakdown = packageDealInfo
    ? buildDealPackagePriceBreakdown(packageDealInfo, packageStoredTax)
    : null;
  const packageDateRange = getDealDateRangeLabel(packageVisits);
  const overviewCustomerName = getCustomerName(
    packageVisits[0] || chargedVisit || appointment
  );

  const visitAppt = activeAppointment || appointment;
  const customerName = getCustomerName(visitAppt);
  const appointmentDate = visitAppt
    ? format(new Date(visitAppt.appointment_date), 'MMM d, yyyy')
    : '';
  const appointmentTime = visitAppt ? getVisitTimeLabel(visitAppt) : '';
  const branchName = resolveAppointmentBranchName(
    (showingPackageOverview
      ? packageVisits[0] || chargedVisit || appointment
      : visitAppt) as any,
    salonNameById
  );
  const totalAmount = Number((visitAppt as any)?.total_amount || 0);
  const dealInfo = visitAppt ? getDealVisitInfo(visitAppt as any, dealContext) : null;
  const visitIncludedInPackage = Boolean(dealInfo?.visitIncluded);
  const visitPackagePriceBreakdown = dealInfo
    ? buildDealPackagePriceBreakdown(dealInfo, packageStoredTax)
    : packagePriceBreakdown;
  const visitShareBreakdown = visitAppt
    ? getAppointmentVisitAmountBreakdown(visitAppt as any, {
        offerDiscountPercent: dealInfo?.discountPercent ?? null,
        salonTaxEnabled: Boolean(visitPackagePriceBreakdown?.taxEnabled),
        salonTaxPercent: visitPackagePriceBreakdown?.taxPercentage ?? null,
      })
    : null;
  const visitShareUSD = Number(visitShareBreakdown?.totalUSD ?? 0);
  const packagePaidForVisit = Number(
    visitPackagePriceBreakdown?.totalUSD ?? dealInfo?.packagePaidUSD ?? 0
  );

  const chargedAppointmentId =
    dealInfo?.chargedAppointmentId || packageDealInfo?.chargedAppointmentId || null;
  const paymentSourceAppt =
    (chargedAppointmentId
      ? packageVisits.find((v) => v.id === chargedAppointmentId) ||
        (appointment?.id === chargedAppointmentId ? appointment : null)
      : null) || visitAppt;

  const paymentMethod =
    (visitAppt as any)?.payment_method ||
    (paymentSourceAppt as any)?.payment_method ||
    'cash';
  // Per-day visit tab: use THIS visit's payment_status (partial/refunded after cancel).
  const paymentStatus =
    (visitAppt as any)?.payment_status ||
    (paymentSourceAppt as any)?.payment_status ||
    'unpaid';
  const groupBookingId = String(
    (visitAppt as any)?.group_booking_id ||
      (appointment as any)?.group_booking_id ||
      ''
  );
  const groupSiblingsFromContext =
    groupBookingId && dealContext?.siblingsByGroupId?.[groupBookingId]
      ? dealContext.siblingsByGroupId[groupBookingId]
      : [];
  const paymentIdPeers: any[] = [
    ...packageVisits,
    ...groupSiblingsFromContext,
    ...(dealInfo?.siblings || []),
    ...(packageDealInfo?.siblings || []),
    paymentSourceAppt,
    visitAppt,
    appointment,
  ].filter(Boolean);
  const visitPaymentIdDisplay = resolvePaymentIdDisplay(visitAppt as any, paymentIdPeers);
  const appointmentReferenceId =
    (visitAppt as any)?.reference_id ||
    (typeof visitAppt?.id === 'string' ? visitAppt.id.slice(0, 8).toUpperCase() : null);
  const adminCancellationReason = (visitAppt as any)?.admin_cancellation_reason;
  const appointmentStatus = (visitAppt as any)?.status;
  const notes = (visitAppt as any)?.notes || '';
  const paymentSourceStatus =
    (visitAppt as any)?.status ||
    (paymentSourceAppt as any)?.status ||
    appointmentStatus;
  const derivedPaymentState = derivePaymentState(
    paymentSourceStatus,
    paymentStatus,
    paymentMethod
  );
  const durationMinutes = Number((visitAppt as any)?.duration_minutes || 0);
  const notesSiblingObjs: any[] = (() => {
    if (packageVisits.length > 1) return [...packageVisits];
    if (groupSiblingsFromContext.length > 1) return [...groupSiblingsFromContext];
    if ((dealInfo?.siblings || []).length > 1) return [...(dealInfo?.siblings || [])];
    return [];
  })();
  const liveNotesNumbering = resolveLiveMultiDayVisitNumbering(
    visitAppt as any,
    notesSiblingObjs as any[]
  );
  const relatedNoteReferenceIds = (() => {
    const fromNumbering = (liveNotesNumbering?.numberingSiblings || [])
      .map((s: any) => String(s?.reference_id || '').trim())
      .filter(Boolean);
    if (fromNumbering.length > 1) return fromNumbering;
    const fromPackage = packageVisits
      .map((v) => String((v as any).reference_id || '').trim())
      .filter(Boolean);
    if (fromPackage.length > 1) return fromPackage;
    const siblings = dealInfo?.siblings || [];
    const fromDeal = siblings
      .map((s: any) => String(s?.reference_id || '').trim())
      .filter(Boolean);
    if (fromDeal.length > 1) return fromDeal;
    const fromContext = groupSiblingsFromContext
      .map((s: any) => String(s?.reference_id || '').trim())
      .filter(Boolean);
    if (fromContext.length > 1) return fromContext;
    if (fetchedRelatedRefs.length > 1) return fetchedRelatedRefs;
    return fromPackage.length
      ? fromPackage
      : fromDeal.length
        ? fromDeal
        : fromContext.length
          ? fromContext
          : fetchedRelatedRefs;
  })();
  const formattedNotes = formatAppointmentNotesForDisplay(notes, {
    relatedReferenceIds: relatedNoteReferenceIds,
    currentReferenceId: String((visitAppt as any)?.reference_id || '').trim() || null,
    currentVisitNumber: liveNotesNumbering?.visitNumber ?? null,
    totalVisits: liveNotesNumbering?.totalVisits ?? null,
  });

  if (!appointment && !isPackageSheet) return null;
  if (!showingPackageOverview && !visitAppt) return null;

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
  const professionalEntries = (() => {
    if (!visitAppt) return [] as Array<{ id: string; name: string; role?: string; services: string[] }>;
    type Entry = { id: string; name: string; role?: string; services: string[] };
    const byId = new Map<string, Entry>();
    const byName = new Map<string, string>();

    const upsert = (pro: any, serviceName?: string) => {
      if (!pro || typeof pro !== 'object') return;
      if ((pro.price != null || pro.duration || pro.duration_minutes) && !pro.role) return;
      const name = String(pro.name || pro.full_name || pro.professional_name || '').trim();
      if (!name || name === 'Unassigned') return;
      const role = pro.role || pro.professional_role || undefined;
      const rawId = pro.id || pro.professional_id || null;
      const nameKey = name.toLowerCase();
      const existingId = (rawId && byId.has(String(rawId)) ? String(rawId) : null) || byName.get(nameKey) || null;
      const id = existingId || String(rawId || nameKey);

      const existing = byId.get(id);
      if (!existing) {
        byId.set(id, { id, name, role, services: serviceName ? [serviceName] : [] });
        byName.set(nameKey, id);
        return;
      }
      if (!existing.role && role) existing.role = role;
      if (serviceName && !existing.services.includes(serviceName)) {
        existing.services.push(serviceName);
      }
    };

    const pickServicePro = (svc: any) =>
      svc?.selectedProfessional ||
      svc?.finalizedProfessional ||
      svc?.professional ||
      (svc?.professional_id || svc?.professional_name
        ? {
            id: svc.professional_id,
            name: svc.professional_name,
            role: svc.professional_role,
          }
        : null);

    const serviceItems = getServicesArray((visitAppt as any).services);
    serviceItems.forEach((svc: any) => {
      const serviceName = svc?.service_name || svc?.name || svc?.title;
      upsert(pickServicePro(svc), serviceName);
    });

    if (byId.size === 0) {
      const professionalData = parseJsonMaybe((visitAppt as any).professional_data);
      upsert(professionalData?.primary);
      upsert((visitAppt as any).professionals);
    }

    return Array.from(byId.values());
  })();

  const servicesList = visitAppt
    ? getServicesArray((visitAppt as any).services).map((item: any) => ({
        name: item?.service_name || item?.name || item?.title || 'Service',
        professional:
          item?.selectedProfessional?.name ||
          item?.finalizedProfessional?.name ||
          item?.professional?.name ||
          item?.professional_name ||
          null,
      }))
    : [];

  const visitRescheduleHints = getRescheduleHints(visitAppt as any);
  const isRescheduledSource = isRescheduleSourceAppointment(
    notes,
    appointmentStatus,
    visitRescheduleHints
  );
  const linkedForActor = (() => {
    const toId = String(visitRescheduleHints.rescheduled_to_id || '').trim();
    const fromId = String(visitRescheduleHints.rescheduled_from_id || '').trim();
    const pool: any[] = [
      ...packageVisits,
      ...ancestorGroups.map((g) => g.appointment),
    ];
    if (toId) {
      const hit = pool.find((a) => String(a?.id || '') === toId);
      if (hit) return hit;
    }
    if (fromId) {
      const hit = pool.find((a) => String(a?.id || '') === fromId);
      if (hit) return hit;
    }
    // Target visit: nearest ancestor is usually the source closed for reschedule
    if (fromId && ancestorGroups[0]?.appointment) return ancestorGroups[0].appointment;
    return null;
  })();
  const cancelOrRescheduleBy = resolveCancelOrRescheduleBy(visitAppt as any, {
    linkedAppointment: linkedForActor,
  });

  const hasRefundInfo =
    paymentStatus === 'refunded' ||
    paymentStatus === 'REFUNDED' ||
    paymentStatus === 'partial' ||
    derivedPaymentState === 'REFUNDED' ||
    derivedPaymentState === 'PARTIALLY_REFUNDED' ||
    appointmentStatus === 'cancelled' ||
    appointmentStatus === 'no_show';

  const paymentTypeLabels: Record<string, string> = {
    booking_charge: 'Booking Charge',
    reschedule_fee: 'Reschedule Fee',
    cancellation_fee: 'Cancellation Fee (Retained)',
    missed_fee: 'Missed Fee (Retained)',
    refund: 'Refund to Customer',
  };

  const groupLedger = summarizePaymentLedger(
    chainAllPayments.length ? chainAllPayments : paymentHistory
  );

  // Per-day multi-day (not offer package): visit tab money = this visit only.
  const isPerDaySharedVisitTab =
    isPackageSheet &&
    !showingPackageOverview &&
    Boolean(visitAppt?.id) &&
    packageVisits.length > 1 &&
    !packageDealInfo &&
    !Boolean((visitAppt as any)?.offer_id || (appointment as any)?.offer_id);

  const visitAmountForScope =
    visitShareUSD > 0.009
      ? visitShareUSD
      : Number((visitAppt as any)?.total_amount || totalAmount || 0);

  // Strict: only ledger rows whose appointment_id is THIS visit (never siblings).
  const visitScopedPayments = visitAppt?.id
    ? (chainAllPayments.length ? chainAllPayments : paymentHistory).filter(
        (p) => String((p as any).appointment_id || '') === String(visitAppt.id)
      )
    : [];

  const groupBookingChargeUSD = Number(
    groupLedger.bookingCharge || groupLedger.totalPaid || 0
  );

  /**
   * Per-day visit history: this visit's rows only.
   * If the shared booking_charge lives on a sibling, synthesize a Visit Charge line
   * for display — never pull sibling refund/fee rows (that was the bug).
   */
  const perDayVisitHistoryRows: PaymentTransaction[] = isPerDaySharedVisitTab && visitAppt?.id
    ? buildPerDayVisitHistoryRows({
        visitId: String(visitAppt.id),
        visitAmountUsd: visitAmountForScope,
        visitPayments: visitScopedPayments,
        groupBookingChargeUsd: groupBookingChargeUSD,
        groupPayments: (chainAllPayments.length
          ? chainAllPayments
          : paymentHistory) as PaymentTransaction[],
        sharedCharge: findSharedBookingCharge(
          (chainAllPayments.length ? chainAllPayments : paymentHistory) as PaymentTransaction[]
        ) as PaymentTransaction | null,
      })
    : [];

  const ledger = isPerDaySharedVisitTab
    ? summarizeSharedMultiDayVisitPayment({
        visitAmountUsd: visitAmountForScope,
        // Money math from real rows only (exclude synthetic display charge).
        visitPayments: visitScopedPayments,
      })
    : groupLedger;
  const totalRefunds = ledger.totalRefunded;
  const totalCustomerPaid = ledger.totalPaid;
  const netAmount = ledger.adminKeeps;

  /** Reschedule fee for source banner — ledger + any charge rows on the chain. */
  const sourceRescheduleFeeUSD = (() => {
    const fromLedger = Number(ledger.rescheduleFee || 0);
    const rows = chainAllPayments.length ? chainAllPayments : paymentHistory;
    const fromRows = rows.reduce((sum, p) => {
      if (p.payment_type === 'reschedule_fee' && p.direction === 'charge') {
        return sum + Number(p.amount_usd || 0);
      }
      return sum;
    }, 0);
    return Math.max(fromLedger, fromRows);
  })();
  const sourceHadRescheduleFee = sourceRescheduleFeeUSD > 0.009;

  /** All unique policy snapshots across the chain (newest first), including reschedule_policy. */
  const policySnapshots = (() => {
    const sourceRows = isPerDaySharedVisitTab
      ? visitScopedPayments
      : chainAllPayments.length
        ? chainAllPayments
        : paymentHistory;
    const rows = sourceRows
      .filter((p) => p.policy_snapshot && typeof p.policy_snapshot === 'object')
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const seen = new Set<string>();
    const out: any[] = [];
    for (const p of rows) {
      const key = JSON.stringify(p.policy_snapshot);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p.policy_snapshot);
    }
    return out;
  })();

  const sortedAncestorGroups = ancestorGroups.map((g) => ({
    ...g,
    payments: [...g.payments].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    ),
  }));

  // Per-day visit tab: NEVER fall back to charged-visit tip history (sibling cancel bleed).
  const sortedHistoryAsc = (
    isPerDaySharedVisitTab ? perDayVisitHistoryRows : [...paymentHistory]
  ).sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) as PaymentTransaction[];

  /**
   * Clear money story for admins (not raw ledger type names).
   * Built from summarized paid / refunded / retained amounts.
   */
  const paymentFlowSteps = (() => {
    const steps: string[] = [];
    const paid = Number(ledger.totalPaid || 0);
    const refunded = Number(ledger.totalRefunded || 0);
    const retained = Number(ledger.cancellationRetained || 0);
    const keeps = Number(ledger.adminKeeps || 0);
    const hasRescheduleFee = Number(ledger.rescheduleFee || 0) > 0.009;
    const hasBookingCharge = Number(ledger.bookingCharge || 0) > 0.009;
    const hasAnyLedger = paid > 0.009 || refunded > 0.009 || retained > 0.009;

    if (!hasAnyLedger) {
      if (isRescheduledSource) {
        return ['Original booking was rescheduled'];
      }
      if (
        paymentStatus === 'refunded' ||
        derivedPaymentState === 'REFUNDED'
      ) {
        return ['Fully refunded'];
      }
      if (paymentStatus === 'paid' || derivedPaymentState === 'COLLECTED') {
        return ['Customer paid in full'];
      }
      if (
        paymentStatus === 'unpaid' ||
        paymentStatus === 'pending' ||
        derivedPaymentState === 'NOT_COLLECTED'
      ) {
        return ['Payment pending'];
      }
      return ['No payment activity yet'];
    }

    // 1) Money collected
    if (paid > 0.009) {
      if (hasRescheduleFee && !hasBookingCharge) {
        steps.push('Customer paid a reschedule fee');
      } else if (hasRescheduleFee && hasBookingCharge) {
        steps.push('Customer paid booking + reschedule fee');
      } else {
        steps.push('Customer paid');
      }
    }

    // 2) Refund outcome
    if (refunded > 0.009) {
      if (keeps <= 0.009) {
        steps.push('Full amount refunded to customer');
      } else {
        steps.push('Partial refund sent to customer');
      }
    }

    // 3) What salon retained
    if (retained > 0.009) {
      steps.push('Cancellation fee kept by salon');
    } else if (refunded > 0.009 && keeps > 0.009) {
      steps.push('Remaining amount kept by salon');
    } else if (refunded <= 0.009 && paid > 0.009 && !isRescheduledSource) {
      steps.push('Salon keeps the full payment');
    }

    if (isRescheduledSource && steps.length > 0) {
      steps.push('Booking was later rescheduled');
    }

    return steps.length ? steps : ['Payment recorded'];
  })();

  const originalChargeDisplayUSD =
    visitIncludedInPackage && packageDealInfo
      ? packageDealInfo.packagePaidUSD
      : dealInfo && visitPackagePriceBreakdown
        ? visitPackagePriceBreakdown.totalUSD
        : totalAmount;

  const isSharedMultiVisit = isPackageSheet && packageVisits.length > 1;
  const sharedBookingChargeUSD =
    groupBookingChargeUSD > 0.009
      ? groupBookingChargeUSD
      : Number(ledger.bookingCharge || ledger.totalPaid || 0);
  const sharedVisitsTotalUSD = packageVisits.reduce(
    (sum, v) => sum + Number((v as any).total_amount || 0),
    0
  );

  const getVisitServicesList = (visit: AppointmentWithDetails) =>
    getServicesArray((visit as any).services).map((item: any) => ({
      name: item?.service_name || item?.name || item?.title || 'Service',
      professional:
        item?.selectedProfessional?.name ||
        item?.finalizedProfessional?.name ||
        item?.professional?.name ||
        item?.professional_name ||
        null,
    }));

  const multiDayVisitNumber =
    isPerDaySharedVisitTab && visitAppt
      ? getGroupVisitDayNumber(visitAppt as any, packageVisits as any[])
      : 1;
  const multiDayBookingChargeNote =
    isPerDaySharedVisitTab
      ? buildMultiDayBookingChargeNote({
          visitNumber: multiDayVisitNumber,
          totalVisits: packageVisits.length,
          cumulativeBookingChargeUsd: Math.max(
            sharedBookingChargeUSD,
            sharedVisitsTotalUSD
          ),
          formatMoney: (usd) => formatCurrency(convertFromUSD(usd)),
        })
      : null;

  /** Per-day visit tab: never flash the full shared PI as this visit's charge. */
  const getHistoryDisplayAmount = (payment: PaymentTransaction): number =>
    getPerDayHistoryChargeAmount(payment, {
      isPerDayMultiVisit: isPerDaySharedVisitTab,
      visitAmountUsd: visitAmountForScope,
    });

  const getHistoryDisplayLabel = (payment: PaymentTransaction): string => {
    const visitLabel = getPerDayHistoryChargeLabel(payment, {
      isPerDayMultiVisit: isPerDaySharedVisitTab,
      visitAmountUsd: visitAmountForScope,
    });
    if (visitLabel) return visitLabel;
    if (
      payment.payment_type === 'reschedule_fee' ||
      payment.payment_type === 'cancellation_fee' ||
      payment.payment_type === 'missed_fee'
    ) {
      return policyFeeTypeLabel(
        payment.payment_type,
        getPolicyFeeCollectionStatus(payment),
        { paidAsOutstandingDues: wasPaidAsOutstandingDues(payment) }
      );
    }
    return paymentTypeLabels[payment.payment_type] || payment.payment_type;
  };

  const renderTransactionHistory = () => (
    <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        Transaction History
      </h3>
      {showingPackageOverview || isSharedMultiVisit ? (
        <p className="text-xs text-slate-500">
          {packageDealInfo
            ? 'Package payment is recorded once on the charged visit.'
            : isPerDaySharedVisitTab
              ? 'Amounts below are for this visit. The card was charged once for the full multi-day booking.'
              : 'Shared multi-visit payment is recorded once for the booking.'}
        </p>
      ) : null}
      {loading ? (
        <p className="text-xs text-slate-500">Loading payment history...</p>
      ) : sortedHistoryAsc.length === 0 &&
        (isPerDaySharedVisitTab ||
          sortedAncestorGroups.every((g) => g.payments.length === 0)) ? (
        <p className="text-xs text-slate-500">No payment transactions recorded.</p>
      ) : (
        <div className="space-y-3">
          {!isPerDaySharedVisitTab
            ? [...sortedAncestorGroups].reverse().map((group, idx) => {
            if (group.payments.length === 0) return null;
            const hopLabel =
              idx === 0
                ? 'From original appointment'
                : `From earlier reschedule (${group.appointment.reference_id || group.appointment.id.slice(0, 8)})`;
            return (
              <div key={group.appointment.id} className="space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1">
                  <span className="inline-block w-2 h-2 rounded-full bg-purple-400"></span>
                  {hopLabel}
                </p>
                {group.payments.map((payment) => (
                  <PolicyFeeHistoryRow
                    key={`src-${payment.id}`}
                    payment={payment}
                    formatMoney={(usd) => formatCurrency(convertFromUSD(usd))}
                    titleOverride={
                      payment.payment_type === 'reschedule_fee' ||
                      payment.payment_type === 'cancellation_fee' ||
                      payment.payment_type === 'missed_fee'
                        ? policyFeeTypeLabel(
                            payment.payment_type,
                            getPolicyFeeCollectionStatus(payment),
                            {
                              paidAsOutstandingDues:
                                wasPaidAsOutstandingDues(payment),
                            }
                          )
                        : paymentTypeLabels[payment.payment_type] || payment.payment_type
                    }
                    linkedHint="From earlier booking in reschedule chain"
                  />
                ))}
              </div>
            );
          })
            : null}

          {!isPerDaySharedVisitTab &&
            sortedAncestorGroups.some((g) => g.payments.length > 0) &&
            sortedHistoryAsc.length > 0 && (
            <div className="flex items-center gap-2">
              <div className="flex-1 h-px bg-slate-200" />
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1">
                <span className="inline-block w-2 h-2 rounded-full bg-slate-400"></span>
                This appointment
              </p>
              <div className="flex-1 h-px bg-slate-200" />
            </div>
          )}

          {sortedHistoryAsc.map((payment) => {
            const isExpanded = expandedPaymentIds.has(payment.id);
            const displayAmount = getHistoryDisplayAmount(payment);
            const paymentTypeLabel = getHistoryDisplayLabel(payment);
            const sharedHint =
              isPerDaySharedVisitTab &&
              payment.payment_type === 'booking_charge' &&
              Math.max(
                Number((payment.meta as any)?.shared_booking_usd || 0),
                groupBookingChargeUSD,
                sharedVisitsTotalUSD
              ) >
                visitAmountForScope + 0.05
                ? `Share of shared booking ${formatCurrency(
                    convertFromUSD(
                      Math.max(
                        Number((payment.meta as any)?.shared_booking_usd || 0),
                        groupBookingChargeUSD,
                        sharedVisitsTotalUSD
                      )
                    )
                  )}`
                : null;

            return (
              <PolicyFeeHistoryRow
                key={payment.id}
                payment={{ ...payment, amount_usd: displayAmount }}
                formatMoney={(usd) => formatCurrency(convertFromUSD(usd))}
                titleOverride={paymentTypeLabel}
                extraHint={sharedHint}
                trailing={
                  <button
                    type="button"
                    className="text-slate-400 hover:text-slate-600 transition-colors"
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
                      className={`h-4 w-4 text-slate-400 transition-transform ${
                        isExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                }
              >
                {isExpanded ? (
                  <div className="pt-2 border-t border-slate-100 space-y-2 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <p className="text-slate-500">Direction</p>
                        <p className="font-medium text-slate-900 capitalize">{payment.direction}</p>
                      </div>
                      <div>
                        <p className="text-slate-500">Currency</p>
                        <p className="font-medium text-slate-900 uppercase">
                          {payment.currency || 'USD'}
                        </p>
                      </div>
                      {payment.payment_intent_id && (
                        <div className="col-span-2">
                          <p className="text-slate-500 mb-1">Payment Intent ID</p>
                          <p className="font-mono text-[10px] text-slate-700 break-all bg-slate-50 p-1.5 rounded border border-[var(--admin-border)]">
                            {payment.payment_intent_id}
                          </p>
                        </div>
                      )}
                      {payment.refund_id && (
                        <div className="col-span-2">
                          <p className="text-slate-500 mb-1">Refund ID</p>
                          <p className="font-mono text-[10px] text-slate-700 break-all bg-slate-50 p-1.5 rounded border border-[var(--admin-border)]">
                            {payment.refund_id}
                          </p>
                        </div>
                      )}
                    </div>

                    {payment.meta &&
                      typeof payment.meta === 'object' &&
                      Object.keys(payment.meta).length > 0 && (
                        <div>
                          <p className="text-slate-500 mb-1 font-medium">Transaction Details</p>
                          <div className="bg-slate-50 p-2 rounded border border-[var(--admin-border)] space-y-1">
                            {payment.meta.reason && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Reason:</span>
                                <span className="font-medium text-slate-900 capitalize">
                                  {payment.meta.reason.replace(/_/g, ' ')}
                                </span>
                              </div>
                            )}
                            {payment.meta.payment_method && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Payment Method:</span>
                                <span className="font-medium text-slate-900 capitalize">
                                  {payment.meta.payment_method}
                                </span>
                              </div>
                            )}
                            {payment.meta.refund_type && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Refund Type:</span>
                                <span className="font-medium text-slate-900 capitalize">
                                  {payment.meta.refund_type}
                                </span>
                              </div>
                            )}
                            {payment.meta.cancellation_fee !== undefined && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Cancellation Fee:</span>
                                <span className="font-medium text-slate-900">
                                  {formatCurrency(convertFromUSD(payment.meta.cancellation_fee))}
                                </span>
                              </div>
                            )}
                            {payment.meta.charge_amount !== undefined && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Charge Amount:</span>
                                <span className="font-medium text-slate-900">
                                  {formatCurrency(convertFromUSD(payment.meta.charge_amount))}
                                </span>
                              </div>
                            )}
                            {payment.meta.charge_percentage !== undefined && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Charge Percentage:</span>
                                <span className="font-medium text-slate-900">
                                  {payment.meta.charge_percentage.toFixed(1)}%
                                </span>
                              </div>
                            )}
                            {payment.meta.original_amount !== undefined && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Original Amount:</span>
                                <span className="font-medium text-slate-900">
                                  {formatCurrency(convertFromUSD(payment.meta.original_amount))}
                                </span>
                              </div>
                            )}
                            {payment.meta.refund_amount !== undefined && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Refund Amount:</span>
                                <span className="font-medium text-slate-900">
                                  {formatCurrency(convertFromUSD(payment.meta.refund_amount))}
                                </span>
                              </div>
                            )}
                            {payment.meta.policy_applied !== undefined && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Policy Applied:</span>
                                <span className="font-medium text-slate-900">
                                  {payment.meta.policy_applied ? 'Yes' : 'No (Override)'}
                                </span>
                              </div>
                            )}
                            {payment.meta.appointment_date && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Appointment Date:</span>
                                <span className="font-medium text-slate-900">
                                  {format(new Date(payment.meta.appointment_date), 'MMM d, yyyy')}
                                </span>
                              </div>
                            )}
                            {payment.meta.appointment_time && (
                              <div className="flex justify-between">
                                <span className="text-slate-600">Appointment Time:</span>
                                <span className="font-medium text-slate-900">
                                  {payment.meta.appointment_time}
                                </span>
                              </div>
                            )}
                            {payment.meta.admin_comment && (
                              <div className="pt-1 border-t border-[var(--admin-border)]">
                                <p className="text-slate-600 mb-1">Admin Comment:</p>
                                <p className="text-slate-700 italic">{payment.meta.admin_comment}</p>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                    {payment.policy_snapshot && typeof payment.policy_snapshot === 'object' && (
                      <div>
                        <p className="text-slate-500 mb-1 font-medium">Policy Snapshot</p>
                        <div className="bg-slate-50 p-2 rounded border border-[var(--admin-border)] space-y-1 text-[10px]">
                          {payment.policy_snapshot.cancellation_policy && (
                            <div>
                              <p className="font-medium text-slate-700 mb-0.5">Cancellation Policy:</p>
                              <div className="pl-2 space-y-0.5 text-slate-600">
                                {payment.policy_snapshot.cancellation_policy.fee_policy_enabled && (
                                  <p>
                                    Fee: {payment.policy_snapshot.cancellation_policy.fee_percentage}%
                                    within {payment.policy_snapshot.cancellation_policy.fee_window_hours}h
                                  </p>
                                )}
                                {payment.policy_snapshot.cancellation_policy.cutoff_policy_enabled && (
                                  <p>
                                    Cutoff:{' '}
                                    {payment.policy_snapshot.cancellation_policy.cutoff_hours_before}h
                                    before
                                  </p>
                                )}
                              </div>
                            </div>
                          )}
                          {payment.policy_snapshot.reschedule_policy && (
                            <div>
                              <p className="font-medium text-slate-700 mb-0.5">Reschedule Policy:</p>
                              <div className="pl-2 space-y-0.5 text-slate-600">
                                {payment.policy_snapshot.reschedule_policy.fee_policy_enabled ? (
                                  <p>
                                    Fee: {payment.policy_snapshot.reschedule_policy.fee_percentage}%
                                    within {payment.policy_snapshot.reschedule_policy.fee_window_hours}h
                                  </p>
                                ) : (
                                  <p>No fee policy</p>
                                )}
                                {payment.policy_snapshot.reschedule_policy.cutoff_policy_enabled && (
                                  <p>
                                    Cutoff:{' '}
                                    {payment.policy_snapshot.reschedule_policy.cutoff_hours_before}h
                                    before
                                  </p>
                                )}
                              </div>
                            </div>
                          )}
                          {payment.policy_snapshot.tax_policy && (
                            <div>
                              <p className="font-medium text-slate-700 mb-0.5">Tax Policy:</p>
                              <div className="pl-2 text-slate-600">
                                <p>
                                  {payment.policy_snapshot.tax_policy.tax_enabled
                                    ? `Enabled: ${payment.policy_snapshot.tax_policy.tax_percentage}%`
                                    : 'Disabled'}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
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
            Total cumulative Booking Charge = {multiDayBookingChargeNote.totalFormatted}
          </span>
        </p>
      ) : null}
    </section>
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto p-0 border-[var(--admin-border)]">
        <SheetHeader className="space-y-1 px-6 pt-6 pb-4 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white">
          <SheetTitle className="text-slate-900 tracking-tight">
            {showingPackageOverview
              ? packageDealInfo?.title || 'Package Payment'
              : 'Payment Details'}
          </SheetTitle>
          <SheetDescription className="text-slate-600">
            {showingPackageOverview ? (
              <>
                {overviewCustomerName}
                {packageDateRange ? ` · ${packageDateRange}` : ''}
                {packageDealInfo?.packageLabel ? ` · ${packageDealInfo.packageLabel}` : ''}
              </>
            ) : (
              <>
                {customerName}
                {isPackageSheet && dealInfo?.dayLabel ? ` · ${dealInfo.dayLabel}` : ''}
                {appointmentDate ? ` • ${appointmentDate}` : ''}
                {appointmentTime ? ` • ${appointmentTime}` : ''}
              </>
            )}
          </SheetDescription>
          {branchName ? (
            <AppointmentBranchLabel name={branchName} density="header" />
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
              {packageDealInfo ? 'Package' : 'Overview'}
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

        {showingPackageOverview ? (
          <div className="mt-6 space-y-5 pb-10">
            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Customer
              </h3>
              <p className="text-sm font-semibold text-slate-900">{overviewCustomerName}</p>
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
                    <p className="font-medium text-slate-900 capitalize">
                      {(chargedVisit as any)?.payment_method || 'cash'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Payment status</p>
                    {isRescheduleSourceAppointment(
                      (chargedVisit as any)?.notes,
                      (chargedVisit as any)?.status,
                      getRescheduleHints(chargedVisit as any)
                    ) ? (
                      <Badge className="text-xs bg-purple-100 text-purple-800 border-purple-200">
                        Rescheduled
                      </Badge>
                    ) : (
                      <PaymentStatusBadge
                        paymentState={derivePaymentState(
                          (chargedVisit as any)?.status,
                          (chargedVisit as any)?.payment_status || 'unpaid',
                          (chargedVisit as any)?.payment_method || 'cash'
                        )}
                        paymentMethod={(chargedVisit as any)?.payment_method || 'cash'}
                        className="text-xs"
                      />
                    )}
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs text-slate-500 mb-1">Payment reference</p>
                    {(() => {
                      const chargedGroupId = String(
                        (chargedVisit as any)?.group_booking_id || groupBookingId || ''
                      );
                      const chargedGroupPeers =
                        chargedGroupId && dealContext?.siblingsByGroupId?.[chargedGroupId]
                          ? dealContext.siblingsByGroupId[chargedGroupId]
                          : [];
                      const chargedPayId = resolvePaymentIdDisplay(chargedVisit as any, [
                        ...packageVisits,
                        ...chargedGroupPeers,
                        ...(packageDealInfo?.siblings || []),
                        chargedVisit,
                      ].filter(Boolean));
                      return (
                        <p
                          className={
                            chargedPayId.kind === 'id'
                              ? 'font-mono text-xs text-slate-700'
                              : 'text-xs text-slate-600'
                          }
                        >
                          {chargedPayId.value}
                          {chargedPayId.shared ? ' · shared' : ''}
                        </p>
                      );
                    })()}
                  </div>
                </div>
              </section>
            ) : (
              <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Multi-visit booking
                  </p>
                  <h3 className="text-sm font-semibold text-slate-900 mt-0.5">
                    {packageVisits.length} visits
                    {packageDateRange ? ` · ${packageDateRange}` : ''}
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Visits total</p>
                    <p className="font-semibold text-slate-900">
                      {formatMoney(sharedVisitsTotalUSD)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Booking charge</p>
                    <p className="font-semibold text-slate-900">
                      {sharedBookingChargeUSD > 0.009
                        ? formatMoney(sharedBookingChargeUSD)
                        : formatMoney(sharedVisitsTotalUSD)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Payment method</p>
                    <p className="font-medium text-slate-900 capitalize">
                      {(chargedVisit as any)?.payment_method || 'cash'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Payment status</p>
                    <PaymentStatusBadge
                      paymentState={derivePaymentState(
                        (chargedVisit as any)?.status,
                        (chargedVisit as any)?.payment_status || 'unpaid',
                        (chargedVisit as any)?.payment_method || 'cash'
                      )}
                      paymentMethod={(chargedVisit as any)?.payment_method || 'cash'}
                      className="text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs text-slate-500 mb-1">Payment reference</p>
                    {(() => {
                      const chargedPayId = resolvePaymentIdDisplay(chargedVisit as any, [
                        ...packageVisits,
                        chargedVisit,
                      ].filter(Boolean));
                      return (
                        <p
                          className={
                            chargedPayId.kind === 'id'
                              ? 'font-mono text-xs text-slate-700'
                              : 'text-xs text-slate-600'
                          }
                        >
                          {chargedPayId.value}
                          {packageVisits.length > 1 ? ' · shared' : ''}
                        </p>
                      );
                    })()}
                  </div>
                </div>
              </section>
            )}

            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Visits
              </h3>
              <p className="text-xs text-slate-500">
                Each visit amount and services. Shared payment is charged once for the booking.
              </p>
              <div className="space-y-2">
                {packageVisits.map((visit, index) => {
                  const visitDeal = getDealVisitInfo(visit as any, dealContext);
                  const visitDate = visit.appointment_date
                    ? format(new Date(visit.appointment_date), 'EEE, MMM d')
                    : '—';
                  const visitTime = getVisitTimeLabel(visit);
                  const statusLabel = getAppointmentStatusLabel(
                    visit.status,
                    (visit as any).notes
                  );
                  // Per-day share (services ± offer% + tax). Never Day-1 package ledger / $0 siblings.
                  const visitShare = getAppointmentVisitAmountBreakdown(visit as any, {
                    offerDiscountPercent:
                      visitDeal?.discountPercent ??
                      packageDealInfo?.discountPercent ??
                      null,
                    salonTaxEnabled: Boolean(
                      packagePriceBreakdown?.taxEnabled || packageStoredTax?.taxEnabled
                    ),
                    salonTaxPercent:
                      packagePriceBreakdown?.taxPercentage ??
                      packageStoredTax?.taxPercentage ??
                      null,
                  });
                  const visitAmount =
                    (visitDeal?.visitAmountUSD && visitDeal.visitAmountUSD > 0.009
                      ? visitDeal.visitAmountUSD
                      : 0) ||
                    (visitShare.totalUSD > 0.009
                      ? visitShare.totalUSD
                      : Number((visit as any).total_amount || 0));
                  const visitServices = getVisitServicesList(visit);
                  return (
                    <button
                      key={visit.id}
                      type="button"
                      onClick={() => selectPackageTab(visit.id)}
                      className="w-full rounded-md border border-[var(--admin-border)] bg-white px-3 py-2.5 text-left hover:border-slate-300 hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">
                            {visitDeal?.dayLabel || `Visit ${index + 1}`}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {visitDate}
                            {visitTime ? ` · ${visitTime}` : ''}
                          </p>
                          {visitServices.length > 0 ? (
                            <ul className="mt-1.5 space-y-0.5">
                              {visitServices.map((svc, svcIdx) => (
                                <li
                                  key={`${visit.id}-${svc.name}-${svcIdx}`}
                                  className="text-xs text-slate-700"
                                >
                                  • {svc.name}
                                  {svc.professional ? (
                                    <span className="text-slate-500"> — {svc.professional}</span>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          {(visit as any).reference_id ? (
                            <p className="text-[10px] font-mono text-slate-400 mt-1">
                              {(visit as any).reference_id}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex flex-col items-end gap-1 flex-shrink-0">
                          <span className="text-sm font-semibold text-slate-900 tabular-nums">
                            {formatMoney(visitAmount)}
                          </span>
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0 capitalize">
                            {statusLabel}
                          </Badge>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {renderTransactionHistory()}
          </div>
        ) : (
          <div className="mt-6 space-y-5 pb-10">
            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Appointment Summary
              </h3>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-slate-500 mb-1">Appointment ID</p>
                  <p className="font-mono text-xs font-semibold text-slate-900">
                    {appointmentReferenceId || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Appointment Status</p>
                  <Badge variant="secondary" className="text-xs capitalize">
                    {getAppointmentStatusLabel(
                      appointmentStatus,
                      notes,
                      visitRescheduleHints
                    )}
                  </Badge>
                </div>
                {cancelOrRescheduleBy ? (
                  <div className="col-span-2">
                    <CancelOrRescheduleByCallout info={cancelOrRescheduleBy} />
                  </div>
                ) : null}
                <div>
                  <p className="text-xs text-slate-500 mb-1">Date & Time</p>
                  <p className="font-medium text-slate-900">
                    {appointmentDate}
                    {appointmentTime ? ` · ${appointmentTime}` : ''}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Duration</p>
                  <p className="font-medium text-slate-900">
                    {durationMinutes > 0 ? `${durationMinutes} min` : '—'}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-slate-500 mb-1.5">Professionals</p>
                  {professionalEntries.length > 0 ? (
                    <div className="space-y-2">
                      {professionalEntries.map((pro) => (
                        <div
                          key={pro.id}
                          className="rounded-md border border-[var(--admin-border)] bg-white px-3 py-2"
                        >
                          <p className="text-sm font-medium text-slate-900">{pro.name}</p>
                          {pro.role ? <p className="text-xs text-slate-500">{pro.role}</p> : null}
                          {pro.services.length > 0 ? (
                            <p className="mt-1 text-xs text-slate-600">
                              {pro.services.join(' · ')}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="font-medium text-slate-900">—</p>
                  )}
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Customer</p>
                  <p className="font-medium text-slate-900">{customerName}</p>
                </div>
                <div className={dealInfo || isSharedMultiVisit ? 'col-span-2' : undefined}>
                  {dealInfo || isSharedMultiVisit ? (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-xs text-slate-500 mb-1">This visit amount</p>
                        <p className="font-semibold text-slate-900">
                          {formatCurrency(
                            convertFromUSD(
                              visitShareUSD > 0.009
                                ? visitShareUSD
                                : dealInfo?.visitAmountUSD && dealInfo.visitAmountUSD > 0.009
                                  ? dealInfo.visitAmountUSD
                                  : totalAmount
                            )
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500 mb-1">
                          {dealInfo ? 'Package total (shared)' : 'Booking total (shared)'}
                        </p>
                        <p className="font-semibold text-slate-900">
                          {formatCurrency(
                            convertFromUSD(
                              dealInfo
                                ? packagePaidForVisit > 0.009
                                  ? packagePaidForVisit
                                  : Number(dealInfo.packagePaidUSD || 0)
                                : sharedBookingChargeUSD > 0.009
                                  ? sharedBookingChargeUSD
                                  : sharedVisitsTotalUSD
                            )
                          )}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-xs text-slate-500 mb-1">Total Amount</p>
                      <p className="font-semibold text-slate-900">
                        {formatCurrency(convertFromUSD(totalAmount))}
                      </p>
                    </>
                  )}
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Payment Method</p>
                  <p className="font-medium text-slate-900 capitalize">{paymentMethod}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Payment Status</p>
                  {isRescheduledSource ? (
                    <Badge className="text-xs bg-purple-100 text-purple-800 border-purple-200">
                      Rescheduled
                    </Badge>
                  ) : (
                    <PaymentStatusBadge
                      paymentState={derivedPaymentState}
                      paymentMethod={paymentMethod}
                      className="text-xs"
                    />
                  )}
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Payment Reference</p>
                  <p
                    className={
                      visitPaymentIdDisplay.kind === 'id'
                        ? 'font-mono text-xs text-slate-700'
                        : 'text-xs text-slate-600'
                    }
                  >
                    {visitPaymentIdDisplay.value}
                    {visitPaymentIdDisplay.shared ? ' · shared' : ''}
                  </p>
                </div>
              </div>

              {dealInfo && (
                <DealParentDetailSection
                  deal={dealInfo}
                  formatMoney={formatMoney}
                  currentAppointmentId={visitAppt?.id}
                  onSiblingClick={handlePackageSiblingClick}
                  storedTax={packageStoredTax}
                  visitShareUSD={visitShareUSD}
                  visitDayServicesUSD={visitShareBreakdown?.subtotalUSD ?? 0}
                  visitTaxAmountUSD={visitShareBreakdown?.taxAmountUSD ?? 0}
                  visitTaxPercentage={visitShareBreakdown?.taxPercentage ?? 0}
                />
              )}

              {servicesList.length > 0 && (
                <div className="pt-2 border-t border-[var(--admin-border)]">
                  <p className="text-xs text-slate-500 mb-1.5">
                    {dealInfo ? 'Services on this visit' : 'Services'}
                  </p>
                  <ul className="space-y-1.5">
                    {servicesList.map(
                      (svc: { name: string; professional: string | null }, idx: number) => (
                        <li key={`${svc.name}-${idx}`} className="text-sm text-slate-800">
                          <span>• {svc.name}</span>
                          {svc.professional ? (
                            <span className="text-xs text-slate-500"> — {svc.professional}</span>
                          ) : null}
                        </li>
                      )
                    )}
                  </ul>
                </div>
              )}

              {isRescheduledSource && (
                <div className="flex items-start gap-2 rounded-md border border-purple-200 bg-purple-50 px-3 py-2">
                  <RefreshCw className="h-3.5 w-3.5 text-purple-500 mt-0.5 flex-shrink-0" />
                  <p className="text-xs text-purple-700">
                    This was the <span className="font-semibold">original appointment</span>. The
                    customer rescheduled to a new slot
                    {sourceHadRescheduleFee ? (
                      <>
                        {' '}
                        — a reschedule fee of{' '}
                        <span className="font-semibold">
                          {formatCurrency(convertFromUSD(sourceRescheduleFeeUSD))}
                        </span>{' '}
                        was charged
                      </>
                    ) : (
                      <> — no reschedule fee was charged</>
                    )}
                    , and the salon retains the full amount collected.
                  </p>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Payment Summary
              </h3>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-slate-500 mb-1">
                      {dealInfo || isSharedMultiVisit ? 'This visit amount' : 'Original Charge'}
                    </p>
                    {dealInfo || isSharedMultiVisit ? (
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {formatCurrency(
                            convertFromUSD(
                              visitShareUSD > 0.009
                                ? visitShareUSD
                                : dealInfo?.visitAmountUSD && dealInfo.visitAmountUSD > 0.009
                                  ? dealInfo.visitAmountUSD
                                  : totalAmount
                            )
                          )}
                        </p>
                        {visitIncludedInPackage ? (
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Included in package
                            {packagePaidForVisit > 0.009
                              ? ` · package ${formatMoney(packagePaidForVisit)}`
                              : packageDealInfo
                                ? ` · package ${formatMoney(packageDealInfo.packagePaidUSD)}`
                                : ''}
                          </p>
                        ) : dealInfo && packagePaidForVisit > 0.009 ? (
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Package total {formatMoney(packagePaidForVisit)}
                          </p>
                        ) : isSharedMultiVisit && sharedBookingChargeUSD > 0.009 ? (
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Shared booking charge {formatMoney(sharedBookingChargeUSD)}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-sm font-semibold text-slate-900">
                        {formatCurrency(convertFromUSD(originalChargeDisplayUSD))}
                      </p>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 mb-1">Payment flow</p>
                    <ol className="space-y-1">
                      {paymentFlowSteps.map((step, index) => (
                        <li
                          key={`${index}-${step}`}
                          className="flex items-start gap-1.5 text-sm text-slate-900 leading-snug"
                        >
                          <span className="mt-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">
                            {index + 1}
                          </span>
                          <span className="font-medium">{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>

                {(paymentHistory.length > 0 ||
                  visitScopedPayments.length > 0 ||
                  totalCustomerPaid > 0.009 ||
                  hasRefundInfo) && (
                  <>
                    {paymentHistory.length > 0 ||
                    visitScopedPayments.length > 0 ||
                    totalCustomerPaid > 0.009 ||
                    ledger.hasRefund ? (
                      <>
                        <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                          <div>
                            <p className="text-xs text-slate-500 mb-1">
                              {isPerDaySharedVisitTab
                                ? 'This visit paid'
                                : 'Total Paid by Customer'}
                            </p>
                            <p className="text-sm font-medium text-slate-900">
                              {formatCurrency(
                                convertFromUSD(
                                  totalCustomerPaid ||
                                    (visitIncludedInPackage ? 0 : totalAmount)
                                )
                              )}
                            </p>
                            {(ledger.bookingCharge > 0.009 ||
                              totalAmount > 0.009 ||
                              ledger.rescheduleFee > 0.009 ||
                              ledger.cancellationRetained > 0.009 ||
                              ledger.outstandingDues > 0.009) && (
                              <div className="mt-1 space-y-0.5 text-[10px] text-slate-500">
                                {ledger.bookingCharge > 0.009 || totalAmount > 0.009 ? (
                                  <p>
                                    {isPerDaySharedVisitTab ? 'Visit' : 'Booking'}{' '}
                                    {formatCurrency(
                                      convertFromUSD(
                                        ledger.bookingCharge > 0.009
                                          ? ledger.bookingCharge
                                          : totalAmount
                                      )
                                    )}
                                    {ledger.bookingCharge <= 0.009 && totalAmount > 0.009
                                      ? ' (unpaid)'
                                      : ''}
                                  </p>
                                ) : null}
                                {ledger.rescheduleFee > 0.009 ? (
                                  <p>
                                    Reschedule fee{' '}
                                    {formatCurrency(convertFromUSD(ledger.rescheduleFee))}
                                  </p>
                                ) : null}
                                {ledger.cancellationRetained > 0.009 ? (
                                  <p>
                                    Cancellation / missed fee{' '}
                                    {formatCurrency(
                                      convertFromUSD(ledger.cancellationRetained)
                                    )}
                                  </p>
                                ) : null}
                                {ledger.outstandingDues > 0.009 ? (
                                  <p>
                                    Outstanding due{' '}
                                    {formatCurrency(convertFromUSD(ledger.outstandingDues))}
                                  </p>
                                ) : null}
                                {isPerDaySharedVisitTab && sharedBookingChargeUSD > 0.009 ? (
                                  <p>
                                    Shared booking{' '}
                                    {formatCurrency(convertFromUSD(sharedBookingChargeUSD))}
                                  </p>
                                ) : null}
                              </div>
                            )}
                          </div>
                          <div>
                            <p className="text-xs text-slate-500 mb-1">
                              {isPerDaySharedVisitTab ? 'Visit refunded' : 'Total Refunded'}
                            </p>
                            <p className="text-sm font-medium text-red-600">
                              {formatCurrency(convertFromUSD(totalRefunds))}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500 mb-1">
                              {isPerDaySharedVisitTab ? 'Salon keeps (visit)' : 'Salon Keeps'}
                            </p>
                            <p className="text-sm font-semibold text-green-700">
                              {formatCurrency(convertFromUSD(netAmount))}
                            </p>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-[var(--admin-border)] text-[11px] text-slate-600 space-y-0.5">
                          <p>
                            {isPerDaySharedVisitTab ? (
                              <>
                                This visit amount{' '}
                                <span className="font-semibold">
                                  {formatCurrency(
                                    convertFromUSD(
                                      totalCustomerPaid ||
                                        (visitIncludedInPackage ? 0 : totalAmount)
                                    )
                                  )}
                                </span>
                                .
                              </>
                            ) : (
                              <>
                                Customer paid{' '}
                                <span className="font-semibold">
                                  {formatCurrency(
                                    convertFromUSD(
                                      totalCustomerPaid ||
                                        (visitIncludedInPackage ? 0 : totalAmount)
                                    )
                                  )}
                                </span>
                                .
                              </>
                            )}
                          </p>
                          {totalRefunds > 0 ? (
                            <p>
                              {formatCurrency(convertFromUSD(totalRefunds))} was refunded to the
                              customer and{' '}
                              <span className="font-semibold">
                                {formatCurrency(convertFromUSD(netAmount))}
                              </span>{' '}
                              {isPerDaySharedVisitTab
                                ? 'from this visit remains with the salon.'
                                : 'remains with the salon.'}
                            </p>
                          ) : (
                            <p>
                              No refunds were issued. The salon keeps{' '}
                              <span className="font-semibold">
                                {formatCurrency(convertFromUSD(netAmount))}
                              </span>
                              {isPerDaySharedVisitTab ? ' for this visit' : ''}.
                            </p>
                          )}
                        </div>
                      </>
                    ) : hasRefundInfo && paymentMethod === 'card' ? (
                      <div className="pt-2 border-t border-slate-100">
                        <div className="bg-yellow-50 border border-yellow-200 rounded p-3 space-y-2">
                          <p className="text-xs font-semibold text-yellow-800">Refund Information</p>
                          <p className="text-xs text-yellow-700">
                            This appointment was refunded. Payment transaction details may not be
                            available in the system.
                          </p>
                          {adminCancellationReason && (
                            <div className="pt-1 border-t border-yellow-200">
                              <p className="text-xs text-yellow-600 font-medium mb-1">
                                Admin Comment:
                              </p>
                              <p className="text-xs text-yellow-700 italic">
                                {adminCancellationReason}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </>
                )}

                {policySnapshots.length > 0 && (
                  <div className="pt-2 border-t border-slate-100">
                    <p className="text-xs text-slate-500 mb-2 font-medium">Applied Policies</p>
                    <div className="space-y-2">
                      {policySnapshots.map((snap, i) => (
                        <div
                          key={i}
                          className="bg-slate-50 p-2 rounded border border-[var(--admin-border)] space-y-1.5 text-xs"
                        >
                          {policySnapshots.length > 1 ? (
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                              Snapshot {i + 1}
                              {i === 0 ? ' (latest)' : ''}
                            </p>
                          ) : null}
                          {snap.cancellation_policy && (
                            <div>
                              <p className="font-medium text-slate-700 mb-0.5">Cancellation Policy:</p>
                              <div className="pl-2 space-y-0.5 text-slate-600">
                                {snap.cancellation_policy.fee_policy_enabled ? (
                                  <p>
                                    Fee: {snap.cancellation_policy.fee_percentage}% within{' '}
                                    {snap.cancellation_policy.fee_window_hours}h
                                  </p>
                                ) : (
                                  <p>No fee policy</p>
                                )}
                                {snap.cancellation_policy.cutoff_policy_enabled ? (
                                  <p>
                                    Cutoff: {snap.cancellation_policy.cutoff_hours_before}h before
                                    appointment
                                  </p>
                                ) : (
                                  <p>No cutoff policy</p>
                                )}
                              </div>
                            </div>
                          )}
                          {snap.reschedule_policy && (
                            <div>
                              <p className="font-medium text-slate-700 mb-0.5">Reschedule Policy:</p>
                              <div className="pl-2 space-y-0.5 text-slate-600">
                                {snap.reschedule_policy.fee_policy_enabled ? (
                                  <p>
                                    Fee: {snap.reschedule_policy.fee_percentage}% within{' '}
                                    {snap.reschedule_policy.fee_window_hours}h
                                  </p>
                                ) : (
                                  <p>No fee policy</p>
                                )}
                                {snap.reschedule_policy.cutoff_policy_enabled ? (
                                  <p>
                                    Cutoff: {snap.reschedule_policy.cutoff_hours_before}h before
                                    appointment
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          )}
                          {snap.tax_policy && (
                            <div>
                              <p className="font-medium text-slate-700 mb-0.5">Tax Policy:</p>
                              <div className="pl-2 text-slate-600">
                                <p>
                                  {snap.tax_policy.tax_enabled
                                    ? `Enabled: ${snap.tax_policy.tax_percentage}%`
                                    : 'Disabled'}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {renderTransactionHistory()}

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
                          ? 'bg-slate-50 border border-slate-100'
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
          </div>
        )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
