'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EXISTING_ORDERS,
  HELD_KEY,
  LAST_BOOKING_KEY,
  POS_DATA,
  POS_MANAGE_EXISTING_HINT,
  POS_STEPS,
  SOURCES,
  TIME_SLOTS,
  heldOrderBelongsToSalon,
  posOpenDraftKey,
  setExistingOrders,
  setPosMoneyFormatter,
  applyStaticPosCatalog,
  applyStaticExistingOrders,
  isStaticPosCatalog,
} from '@/lib/pos/data';
import {
  applyDurationSplitPlan,
  buildPackageVisits,
  canCompletePosOrder,
  canUsePosMultiVisit,
  canUsePosPerServiceScheduling,
  clearDurationSplit,
  clearLineScheduledTimes,
  clearLiveStartSlots,
  clearProAssignments,
  clock,
  clone,
  createDefaultState,
  datesFromPackageVisits,
  eligiblePros,
  explainNoFeasibleStartTimes,
  fmt,
  isAvailable,
  isPosPerServiceMode,
  isStartTimeStillBookable,
  POS_SAME_DAY_LEAD_MINUTES,
  lineWindow,
  isPosPackageBookable,
  listPosPackages,
  listPosPromoOffers,
  mins,
  existingOrderDisplayTotal,
  linesDurationMinutes,
  durationSplitPaymentBreakdown,
  manualDiscountAmount,
  packageVisitMaxDate,
  packageVisitMinDate,
  persistActivePackageVisit,
  setBusyWindows,
  setLiveStartSlotsForDuration,
  todayIsoLocalNow,
  selectedDate,
  selectedPosOffer,
  setLineScheduledTime,
  setPackageVisitDate,
  setPackageVisitTime,
  setDayOpenBounds,
  setServiceSchedulingMode,
  slotFeasible,
  slotFeasibleForService,
  stepValid,
  switchActivePackageDay,
  focusProfessionalsOnFirstIncompleteVisit,
  nextIncompleteProfessionalVisitDay,
  totals,
  usesMultiVisitSchedule,
  validatePackagePros,
  validatePackageSchedule,
  validatePerServiceSchedule,
  visitFitsDayOpenWindow,
} from '@/lib/pos/engine';
import type { DurationSplitVisitPayment } from '@/lib/pos/engine';
import type { ExistingOrder, OrderLine, PosClient, PosOrderState } from '@/lib/pos/types';
import {
  formatMinutesAsDuration,
  formatOfferDateRangeLabel,
  getDayOpenCapacity,
  isDateWithinOfferWindow,
  parseBusinessHoursPayload,
  timeToMinutes,
  type BusinessHoursByWeekday,
} from '@/lib/offer-booking-rules';
import {
  evaluateDurationOverflow,
  getRepresentativeOpenMinutes,
  type PackedServiceLine,
} from '@/lib/pos/openHoursOverflow';
import { DurationSplitModal } from '@/components/pos/DurationSplitModal';
import {
  buildQuickDates,
  computePosVisitWindow,
  ensurePosCatalogFilled,
  ensurePosVisitAvailability,
  fetchPosCustomerBusyIntervals,
  findPosCustomerBusyOverlap,
  findPosCustomerTimeOverlap,
  formatPosCustomerOverlapMessage,
  hydratePosCatalog,
  resetPosCatalogShell,
  loadExistingOrders,
  loadPosCatalog,
  searchPosClients,
  posQuoteServiceIds,
  posStartOverlapsCustomerBusy,
  quotePosBooking,
  refreshPosAvailability,
  submitPosBooking,
  type PosBookingQuote,
  type PosCustomerBusyInterval,
  type PosCustomerDayConflict,
} from '@/lib/pos/live';
import { api } from '@/lib/api-client';
import { isSalonActive, useSalon } from '@/lib/salon-context';
import { useCurrency } from '@/lib/currency-context';
import { notifySalonDataChanged } from '@/hooks/useSalonLiveSync';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { FORM_LIMITS, clampText, isValidEmailAddress, lettersNameError } from '@/lib/form-limits';
import {
  clampE164ToMaxNationalDigits,
  validateNationalPhoneLength,
} from '@/lib/phone-utils';
import { useDefaultPhoneCountry } from '@/hooks/useDefaultPhoneCountry';
import { LimitedPhoneInputField } from '@/components/phone/LimitedPhoneInputField';
import { CurrencyPhoneMismatchNotice } from '@/components/phone/CurrencyPhoneMismatchNotice';
import PhoneInput from 'react-phone-number-input';
import type { CountryCode } from 'libphonenumber-js';
import 'react-phone-number-input/style.css';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { BookingSourceBadge } from '@/components/appointments/BookingSourceBadge';
import { Lock, ShoppingCart } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import { MdDirectionsWalk, MdMoreHoriz, MdPhone } from 'react-icons/md';
import type { IconType } from 'react-icons';
import './gloobook-pos.css';

const SOURCE_ICONS: Record<string, IconType> = {
  'Walk-in': MdDirectionsWalk,
  Phone: MdPhone,
  WhatsApp: FaWhatsapp,
  // 'Website / App': MdDevices, // removed from POS source tiles
  Other: MdMoreHoriz,
};

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    return JSON.parse(localStorage.getItem(key) || '') as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}

/** Amber conflict callout for customer time-overlap on Date & Time. */
function PosCustomerBusyCallout({
  dateIso,
  intervals,
  variant = 'full',
}: {
  dateIso: string;
  intervals: PosCustomerBusyInterval[];
  variant?: 'full' | 'banner' | 'selected';
}) {
  if (!intervals.length || !dateIso) return null;
  const primary = intervals[0];
  const when =
    primary.start && primary.end
      ? `${String(primary.start).slice(0, 5)}–${String(primary.end).slice(0, 5)}`
      : primary.start
        ? String(primary.start).slice(0, 5)
        : '';
  const title =
    variant === 'selected'
      ? 'Selected time overlaps an existing booking'
      : 'Customer already booked';
  const hint =
    variant === 'banner'
      ? 'Overlapping start times are hidden for this visit.'
      : 'Choose another time or manage that booking in Appointments (check other branches if needed).';

  return (
    <div
      className={`pos-conflict-callout${variant === 'banner' ? ' is-banner' : ''}${
        variant === 'selected' ? ' is-selected' : ''
      }`}
      role="alert"
    >
      <span className="pos-conflict-callout-mark" aria-hidden="true">
        !
      </span>
      <div className="pos-conflict-callout-body">
        <strong>{title}</strong>
        <div className="pos-conflict-callout-meta">
          <span className="pos-conflict-pill">{dateIso}</span>
          {when ? <span className="pos-conflict-pill">{when}</span> : null}
          {primary.salonName ? (
            <span className="pos-conflict-pill">{primary.salonName}</span>
          ) : null}
          {primary.referenceId ? (
            <span className="pos-conflict-ref">{primary.referenceId}</span>
          ) : null}
        </div>
        {intervals.length > 1 ? (
          <p className="pos-conflict-callout-more">
            +{intervals.length - 1} more booking
            {intervals.length - 1 === 1 ? '' : 's'} on this date
          </p>
        ) : null}
        <p className="pos-conflict-callout-hint">{hint}</p>
      </div>
    </div>
  );
}

function readOpenDraft(salonId: string): PosOrderState | null {
  if (!salonId || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(posOpenDraftKey(salonId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PosOrderState;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeOpenDraft(salonId: string, draft: PosOrderState) {
  if (!salonId || typeof window === 'undefined') return;
  try {
    localStorage.setItem(posOpenDraftKey(salonId), JSON.stringify(draft));
  } catch {
    /* quota / private mode */
  }
}

function clearOpenDraft(salonId: string) {
  if (!salonId || typeof window === 'undefined') return;
  try {
    localStorage.removeItem(posOpenDraftKey(salonId));
  } catch {
    /* ignore */
  }
}

function draftIsMeaningful(s: Pick<PosOrderState, 'source' | 'client' | 'guest' | 'lines' | 'offer'>) {
  return !!(
    s.source ||
    s.client ||
    s.guest ||
    (s.lines && s.lines.length) ||
    (s.offer && s.offer !== 'none')
  );
}

/** Unfinished desk work that should be autosaved / confirm-on-leave. */
function deskHasUnsavedWork(s: PosOrderState) {
  if (s.status && s.status !== 'Draft' && s.status !== 'Held') return false;
  return draftIsMeaningful(s);
}

/** leaveHrefRef sentinel: admin confirmed leaving via browser Back. */
const POS_HISTORY_BACK_HREF = '__HISTORY_BACK__';

/** Normalize a held/open draft (old 7-step indexes, package visits). */
function normalizeResumedDraft(o: PosOrderState): PosOrderState {
  let step = Number(o.step) || 0;
  if (step >= 6) step = 5;
  else if (step === 5) step = 5;
  step = Math.max(0, Math.min(POS_STEPS.length - 1, step));
  const resumed = clone(o) as PosOrderState;
  let packageVisits = resumed.packageVisits || [];
  if (
    resumed.catalogMode === 'packages' &&
    resumed.offer &&
    resumed.offer !== 'none' &&
    !packageVisits.length
  ) {
    const day1 = resumed.dateValue || format(new Date(), 'yyyy-MM-dd');
    packageVisits = buildPackageVisits(resumed.offer, day1);
    packageVisits = packageVisits.map((v) => ({
      ...v,
      date: resumed.packageVisitDates?.[v.dayNumber] || v.date,
      time: v.dayNumber === 1 ? resumed.time : v.time,
      lines: v.dayNumber === 1 ? resumed.lines : v.lines,
    }));
  }
  const activeDay = Math.max(1, resumed.activePackageDay || 1);
  const activeVisit = packageVisits.find((v) => v.dayNumber === activeDay);
  const isDurationSplit = Boolean(
    resumed.isDurationSplit && packageVisits.length > 0 && resumed.catalogMode !== 'packages'
  );
  return {
    ...resumed,
    step,
    status: 'Draft',
    changeMode: false,
    originalOrder: null,
    scheduleMode: 'sequential',
    serviceSchedulingMode:
      resumed.serviceSchedulingMode === 'per_service' ? 'per_service' : 'continuous',
    catalogMode: resumed.catalogMode === 'packages' ? 'packages' : 'services',
    isDurationSplit,
    packageVisits: isDurationSplit || resumed.catalogMode === 'packages' ? packageVisits : [],
    activePackageDay: activeDay,
    packageVisitDates: datesFromPackageVisits(packageVisits),
    lines: activeVisit?.lines || resumed.lines || [],
    time: activeVisit?.time ?? resumed.time,
    dateValue: activeVisit?.date || resumed.dateValue,
    date: activeVisit?.date || resumed.date,
    manualDiscountMode:
      resumed.manualDiscountMode === 'fixed' || resumed.manualDiscountMode === 'percent'
        ? resumed.manualDiscountMode
        : 'percent',
    manualDiscountValue: Math.max(0, Number(resumed.manualDiscountValue) || 0),
    // Payment step no longer collects these — keep drafts clean
    tip: 0,
    voucher: 0,
    referral: '',
  };
}

/** Bookable service ids — present, active, and has at least one assigned pro. */
function bookableServiceIds(): Set<string> {
  return new Set(
    POS_DATA.services
      .filter((x) => x.isActive !== false && x.hasPro !== false)
      .map((x) => x.id)
  );
}

/** Drop clients/services/offers that are not in the current branch catalog. */
function pruneOrderToCatalog(s: PosOrderState, salonId: string): PosOrderState {
  const serviceIds = bookableServiceIds();
  const clientIds = new Set(POS_DATA.clients.map((c) => String(c.id)));
  const offerOk = s.offer === 'none' || POS_DATA.offers.some((o) => o.id === s.offer);

  const lines = clearProAssignments(s.lines.filter((l) => serviceIds.has(l.serviceId)));
  const packageVisits = (s.packageVisits || []).map((v) => ({
    ...v,
    lines: clearProAssignments(v.lines.filter((l) => serviceIds.has(l.serviceId))),
    time: v.lines.some((l) => !serviceIds.has(l.serviceId)) ? null : v.time,
  }));

  const client = s.client && clientIds.has(String(s.client.id)) ? s.client : null;
  const droppedServices = lines.length !== s.lines.length;
  const droppedClient = Boolean(s.client && !client);
  const nextOffer = offerOk ? s.offer : 'none';
  const nextIsPackage = Boolean(selectedPosOffer({ offer: nextOffer })?.isPackage);

  const keepDurationSplit =
    Boolean(s.isDurationSplit) && !nextIsPackage && packageVisits.some((v) => v.lines.length > 0);

  return {
    ...s,
    branch: salonId,
    client,
    guest: client ? false : s.guest,
    guestProfile: client ? null : s.guestProfile,
    lines,
    packageVisits: keepDurationSplit || nextIsPackage ? packageVisits : [],
    packageVisitDates: datesFromPackageVisits(packageVisits),
    offer: nextOffer,
    catalogMode: nextIsPackage ? 'packages' : 'services',
    isDurationSplit: keepDurationSplit,
    time: droppedServices ? null : s.time,
    step: droppedClient && s.step > 1 ? 1 : s.step,
  };
}

const POS_FIT_KEY = 'pos-fit-to-screen';
const EXISTING_PAGE_SIZE = 10;

/** Default OFF — stay inside Admin layout; opt into kiosk via the toggle. */
function readFitToScreen(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem(POS_FIT_KEY);
    if (raw === null) return false;
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

function PosAvatar({
  name,
  imageUrl,
  className = 'avatar',
  fallback,
}: {
  name: string;
  imageUrl?: string | null;
  className?: string;
  fallback?: string;
}) {
  const [failed, setFailed] = useState(false);
  const label = fallback || initials(name) || '?';
  const src = String(imageUrl || '').trim();
  if (src && !failed) {
    return (
      <span className={`${className} has-photo`}>
        <img src={src} alt="" onError={() => setFailed(true)} />
      </span>
    );
  }
  return <span className={className}>{label}</span>;
}

function initials(name: string) {
  return name
    .split(' ')
    .map((x) => x[0])
    .join('')
    .slice(0, 2);
}

export function PosWorkspace() {
  const router = useRouter();
  const { salons, selectedSalon, salonId, selectSalon, salonReady, isHQ, viewingAll } = useSalon();
  const { formatCurrency } = useCurrency();
  const defaultPhoneCountry = useDefaultPhoneCountry();
  // Never fall back to another branch while sidebar is on "All branches"
  const activeSalonId = viewingAll
    ? ''
    : salonId || selectedSalon?.id || (!isHQ ? salons[0]?.id : '') || '';

  const [state, setState] = useState<PosOrderState>(() => createDefaultState(activeSalonId || 'pending'));
  const [hydrated, setHydrated] = useState(false);
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalogSwitching, setCatalogSwitching] = useState(false);
  const catalogLoadedOnceRef = useRef(false);
  /** Default off so POS matches Admin chrome; optional kiosk mode still available. */
  const [fitToScreen, setFitToScreen] = useState(false);
  // Only signal dashboard ready on first catalog load — not on branch switches
  useSignalPageReady(hydrated && catalogReady && !catalogSwitching);

  useEffect(() => {
    setFitToScreen(readFitToScreen());
  }, []);

  useEffect(() => {
    if (!fitToScreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [fitToScreen]);

  const toggleFitToScreen = useCallback(() => {
    setFitToScreen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(POS_FIT_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  const [catalogTick, setCatalogTick] = useState(0);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [usingStatic, setUsingStatic] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bookingQuote, setBookingQuote] = useState<PosBookingQuote | null>(null);
  /** Per-visit quote totals for duration-split Payment (aligns with submit). */
  const [durationVisitQuoteTotals, setDurationVisitQuoteTotals] = useState<number[] | null>(
    null
  );
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quickDates, setQuickDates] = useState(() => buildQuickDates());
  const [splitPlanner, setSplitPlanner] = useState<{
    lines: OrderLine[];
    totalDays: number;
    openMinutes: number;
  } | null>(null);
  /** Customer's existing busy windows for the active visit date (CRM = all branches). */
  const [customerBusyIntervals, setCustomerBusyIntervals] = useState<PosCustomerBusyInterval[]>(
    []
  );
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
  } | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [clientQuery, setClientQuery] = useState('');
  const [remoteClients, setRemoteClients] = useState<PosClient[]>([]);
  const [remoteClientsLoading, setRemoteClientsLoading] = useState(false);
  const [serviceQuery, setServiceQuery] = useState('');
  const [showWalkinForm, setShowWalkinForm] = useState(false);
  const [walkinFirstName, setWalkinFirstName] = useState('');
  const [walkinLastName, setWalkinLastName] = useState('');
  const [walkinPhone, setWalkinPhone] = useState('');
  const [walkinEmail, setWalkinEmail] = useState('');
  const [walkinPhoneCountry, setWalkinPhoneCountry] = useState<CountryCode>('US');
  const [walkinPhoneError, setWalkinPhoneError] = useState<string | null>(null);
  const [walkinEmailError, setWalkinEmailError] = useState<string | null>(null);
  const [walkinFirstNameError, setWalkinFirstNameError] = useState<string | null>(null);
  const [walkinLastNameError, setWalkinLastNameError] = useState<string | null>(null);
  const [salonBusinessHours, setSalonBusinessHours] = useState<BusinessHoursByWeekday>(() =>
    parseBusinessHoursPayload(null)
  );
  const [heldOpen, setHeldOpen] = useState(false);
  const [heldOrders, setHeldOrders] = useState<PosOrderState[]>([]);
  const [liveSlots, setLiveSlots] = useState<string[]>(TIME_SLOTS);
  /** Which cart line is being timed in By-service mode. */
  const [slotFocusLineIndex, setSlotFocusLineIndex] = useState(0);
  const [existingOpen, setExistingOpen] = useState(false);
  const [existingQuery, setExistingQuery] = useState('');
  const [existingPage, setExistingPage] = useState(1);
  const [existingOrdersLive, setExistingOrdersLive] = useState<ExistingOrder[]>([]);
  const [existingLoading, setExistingLoading] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  /** Why the leave dialog is open: navigate away from POS vs change branch mid-order. */
  const [leaveMode, setLeaveMode] = useState<'navigate' | 'branch'>('navigate');

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.setTimeout(() => setToastMsg(''), 2200);
  }, []);

  /** Salon id the open draft belongs to — used to hard-reset when branch changes. */
  const draftSalonRef = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  /** Skip debounced writes while switching branch / restoring so we don't wipe storage. */
  const skipAutosaveRef = useRef(false);
  /** After a salon change (or first mount), restore that salon's open draft once catalog is ready. */
  const pendingRestoreRef = useRef(false);
  const leaveHrefRef = useRef<string | null>(null);
  const restoredToastRef = useRef(false);
  /** Show “branch changed” only when the new salon has no open draft to restore. */
  const branchSwitchNotifyRef = useRef(false);
  /** Pending branch target while Hold/Discard/Stay dialog is open. */
  const pendingBranchRef = useRef<{ id: string; name?: string } | null>(null);
  /** When true, activeSalonId effect may leave the current unfinished order. */
  const branchSwitchArmedRef = useRef(false);
  /** After Hold/Discard on branch change, do not re-persist the cleared desk as an open draft. */
  const skipPersistPrevDraftRef = useRef(false);
  const leaveModeRef = useRef<'navigate' | 'branch'>('navigate');
  const leaveOpenRef = useRef(false);
  leaveOpenRef.current = leaveOpen;
  /** True after we push a history sentinel so browser Back can be intercepted. */
  const historyGuardArmedRef = useRef(false);
  /** Next popstate should proceed (after Hold/Discard confirmed for browser Back). */
  const allowHistoryNavRef = useRef(false);

  const beginFreshOrder = useCallback((salonId: string, opts?: { clearDraft?: boolean }) => {
    if (opts?.clearDraft && salonId) clearOpenDraft(salonId);
    setState(createDefaultState(salonId));
    setBookingQuote(null);
    setDurationVisitQuoteTotals(null);
    setClientQuery('');
    setServiceQuery('');
    setShowWalkinForm(false);
    setWalkinFirstName('');
    setWalkinLastName('');
    setWalkinPhone('');
    setWalkinEmail('');
    setWalkinPhoneError(null);
    setWalkinEmailError(null);
    setWalkinFirstNameError(null);
    setWalkinLastNameError(null);
    setWalkinPhoneCountry(defaultPhoneCountry);
  }, [defaultPhoneCountry]);

  useEffect(() => {
    if (walkinPhone.trim() || walkinPhoneCountry === defaultPhoneCountry) return;
    setWalkinPhoneCountry(defaultPhoneCountry);
  }, [defaultPhoneCountry, walkinPhone, walkinPhoneCountry]);

  useEffect(() => {
    setPosMoneyFormatter((n) => formatCurrency(n));
  }, [formatCurrency]);

  useEffect(() => {
    setHeldOrders(readJson<PosOrderState[]>(HELD_KEY, []));
    setHydrated(true);
  }, []);

  // Sidebar or POS chip: after confirm (or when desk is empty), persist/switch branch draft
  useEffect(() => {
    const next = activeSalonId || '';
    if (draftSalonRef.current === next) return;
    const prev = draftSalonRef.current;
    const switchedFromAnotherSalon = prev != null && prev !== '' && next !== prev;
    const hasUnsaved =
      Boolean(prev) &&
      deskHasUnsavedWork(stateRef.current) &&
      stateRef.current.branch === prev;

    // Sidebar / external salon change with unfinished work → revert and prompt
    if (hasUnsaved && !branchSwitchArmedRef.current) {
      pendingBranchRef.current = {
        id: next,
        name: salons.find((s) => s.id === next)?.name,
      };
      leaveModeRef.current = 'branch';
      setLeaveMode('branch');
      if (!leaveOpenRef.current) setLeaveOpen(true);
      if (prev) selectSalon(prev);
      else selectSalon(null);
      return;
    }

    branchSwitchArmedRef.current = false;

    if (
      prev &&
      !skipPersistPrevDraftRef.current &&
      deskHasUnsavedWork(stateRef.current) &&
      stateRef.current.branch === prev
    ) {
      writeOpenDraft(prev, persistActivePackageVisit({ ...stateRef.current, status: 'Draft' }));
    }
    skipPersistPrevDraftRef.current = false;

    skipAutosaveRef.current = true;
    pendingRestoreRef.current = Boolean(next);
    restoredToastRef.current = false;
    branchSwitchNotifyRef.current = switchedFromAnotherSalon;
    draftSalonRef.current = next;
    beginFreshOrder(next);
  }, [activeSalonId, beginFreshOrder, selectSalon, salons]);

  // Load salon catalog + existing appointments from backend (static fallback if empty)
  useEffect(() => {
    let cancelled = false;

    (async () => {
      // Keep the POS shell (and fit-to-screen overlay) mounted while switching branches
      // so the admin sidebar never flashes underneath.
      const softSwitch = catalogLoadedOnceRef.current;
      if (softSwitch) setCatalogSwitching(true);
      else setCatalogReady(false);
      setCatalogError(null);
      // Drop previous branch badge/list immediately so counts never look shared
      setExistingOrders([]);
      setExistingOrdersLive([]);

      const branchList = salons.map((s) => ({ id: s.id, name: s.name }));
      // Clear prior salon clients/services/staff before fetch — prevents HQ bleed into other branches
      resetPosCatalogShell(branchList.length ? branchList : undefined);
      setCatalogTick((n) => n + 1);

      const finishLoad = () => {
        if (cancelled) return;
        catalogLoadedOnceRef.current = true;
        setCatalogReady(true);
        setCatalogSwitching(false);
      };

      // No salon yet — demo catalog UI only; Existing Orders stay empty (not a real branch)
      if (!salonReady || !activeSalonId) {
        applyStaticPosCatalog({
          branches: branchList.length ? branchList : undefined,
          withExistingOrders: false,
        });
        setExistingOrders([]);
        setExistingOrdersLive([]);
        setCatalogTick((n) => n + 1);
        setUsingStatic(true);
        pendingRestoreRef.current = false;
        skipAutosaveRef.current = false;
        finishLoad();
        return;
      }

      try {
        const catalog = await loadPosCatalog(activeSalonId);
        catalog.branches = (isHQ ? salons : salons.filter((s) => s.id === activeSalonId || !viewingAll)).map(
          (s) => ({ id: s.id, name: s.name })
        );
        if (!catalog.branches.length) {
          catalog.branches = branchList.length ? branchList : catalog.branches;
        }
        // Always replace with this salon's live payload (empty lists are valid).
        hydratePosCatalog(catalog);

        let orders: ExistingOrder[] = [];
        try {
          orders = await loadExistingOrders(activeSalonId);
        } catch {
          orders = [];
        }

        if (cancelled) return;

        // Live salon: empty API result means 0 — never inject demo catalog or sample tickets
        setExistingOrders(orders);
        setUsingStatic(false);
        setExistingOrdersLive([...EXISTING_ORDERS]);
        // After catalog hydrate: optionally restore open draft, then prune to this branch
        setState((s) => {
          let base = s;
          if (pendingRestoreRef.current) {
            pendingRestoreRef.current = false;
            const draft = readOpenDraft(activeSalonId);
            if (draft && draftIsMeaningful(draft)) {
              base = normalizeResumedDraft(draft);
              restoredToastRef.current = true;
            } else if (s.branch !== activeSalonId) {
              base = createDefaultState(activeSalonId);
            }
          } else if (s.branch !== activeSalonId) {
            base = createDefaultState(activeSalonId);
          }
          // Keep draft branch id aligned with the scoped salon (chip + sidebar stay in sync)
          if (base.branch !== activeSalonId) {
            base = { ...base, branch: activeSalonId };
          }
          return pruneOrderToCatalog(base, activeSalonId);
        });
        setQuickDates(buildQuickDates());
        setCatalogTick((n) => n + 1);
        finishLoad();
        skipAutosaveRef.current = false;
        if (restoredToastRef.current) {
          restoredToastRef.current = false;
          branchSwitchNotifyRef.current = false;
          toast('Restored unfinished order');
        } else if (branchSwitchNotifyRef.current) {
          branchSwitchNotifyRef.current = false;
          toast('Branch changed · starting a fresh order for this salon…');
        }
      } catch (err: unknown) {
        if (cancelled) return;
        applyStaticPosCatalog({
          salonId: activeSalonId,
          branches: branchList.length ? branchList : undefined,
          withExistingOrders: true,
        });
        ensurePosCatalogFilled({
          salonId: activeSalonId,
          branches: branchList.length ? branchList : undefined,
          allowDemoFill: true,
        });
        setExistingOrdersLive([...EXISTING_ORDERS]);
        setUsingStatic(true);
        let restored = false;
        if (pendingRestoreRef.current) {
          pendingRestoreRef.current = false;
          const draft = readOpenDraft(activeSalonId);
          if (draft && draftIsMeaningful(draft)) {
            setState(pruneOrderToCatalog(normalizeResumedDraft(draft), activeSalonId));
            restored = true;
          } else {
            setState(createDefaultState(activeSalonId));
          }
        } else {
          setState(createDefaultState(activeSalonId));
        }
        setQuickDates(buildQuickDates());
        setCatalogTick((n) => n + 1);
        const message = err instanceof Error ? err.message : 'Failed to load POS catalog';
        setCatalogError(`${message} · using demo data`);
        finishLoad();
        skipAutosaveRef.current = false;
        if (restored) {
          branchSwitchNotifyRef.current = false;
          toast('Restored unfinished order · demo catalog');
        } else if (branchSwitchNotifyRef.current) {
          branchSwitchNotifyRef.current = false;
          toast('Branch changed · starting a fresh order for this salon…');
        } else {
          toast('Using demo POS data');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeSalonId, salonReady, isHQ, salons, viewingAll, toast]);

  // Salon open hours (closed-day / capacity gates — Appointments parity)
  useEffect(() => {
    if (!activeSalonId) {
      setSalonBusinessHours(parseBusinessHoursPayload(null));
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const data = (await api.salon(activeSalonId)) as { business_hours?: unknown };
        if (cancelled) return;
        setSalonBusinessHours(parseBusinessHoursPayload(data?.business_hours ?? null));
      } catch {
        if (!cancelled) setSalonBusinessHours(parseBusinessHoursPayload(null));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSalonId]);

  // Debounced open-draft autosave (per salon). Never clears storage on empty — only explicit reset/hold/discard.
  useEffect(() => {
    if (!hydrated || !catalogReady || !activeSalonId || viewingAll) return;
    if (skipAutosaveRef.current) return;
    if (!deskHasUnsavedWork(state)) return;
    const salonId = activeSalonId;
    const timer = window.setTimeout(() => {
      if (skipAutosaveRef.current) return;
      const s = stateRef.current;
      if (s.branch !== salonId || !deskHasUnsavedWork(s)) return;
      writeOpenDraft(salonId, persistActivePackageVisit({ ...s, status: 'Draft' }));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [state, hydrated, catalogReady, activeSalonId, viewingAll]);

  // Flush draft on tab close / hide so a mid-debounce leave still keeps work
  useEffect(() => {
    const flush = () => {
      const id = draftSalonRef.current;
      const s = stateRef.current;
      if (!id || skipAutosaveRef.current || !deskHasUnsavedWork(s) || s.branch !== id) return;
      writeOpenDraft(id, persistActivePackageVisit({ ...s, status: 'Draft' }));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      flush();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Browser refresh / tab close: native confirm when unfinished work exists
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!deskHasUnsavedWork(stateRef.current)) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Arm a one-entry history sentinel only while the desk has unfinished work,
  // so browser Back can open the same Leave POS dialog (without trapping empty desks).
  useEffect(() => {
    const needsGuard = deskHasUnsavedWork(state);
    if (needsGuard && !historyGuardArmedRef.current) {
      try {
        window.history.pushState({ __posLeaveGuard: true }, '', window.location.href);
        historyGuardArmedRef.current = true;
      } catch {
        /* ignore */
      }
    }
    if (!needsGuard) {
      historyGuardArmedRef.current = false;
    }
  }, [
    state.source,
    state.client,
    state.guest,
    state.lines,
    state.offer,
    state.catalogMode,
    state.packageVisits,
    state.status,
    state.step,
  ]);

  // Browser Back / Forward: intercept when unfinished, reuse Leave POS dialog
  useEffect(() => {
    const onPopState = () => {
      if (allowHistoryNavRef.current) {
        allowHistoryNavRef.current = false;
        historyGuardArmedRef.current = false;
        return;
      }
      if (!deskHasUnsavedWork(stateRef.current)) {
        historyGuardArmedRef.current = false;
        return;
      }
      // Undo the back navigation — stay on POS until the admin confirms.
      try {
        window.history.pushState({ __posLeaveGuard: true }, '', window.location.href);
        historyGuardArmedRef.current = true;
      } catch {
        /* ignore */
      }
      if (leaveOpenRef.current) return;
      leaveHrefRef.current = POS_HISTORY_BACK_HREF;
      pendingBranchRef.current = null;
      leaveModeRef.current = 'navigate';
      setLeaveMode('navigate');
      setLeaveOpen(true);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // In-app navigation away from POS: capture link clicks (Next.js has no useBlocker here)
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!deskHasUnsavedWork(stateRef.current)) return;
      if (leaveOpen) return;
      if (e.defaultPrevented) return;
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const el = e.target;
      if (!(el instanceof Element)) return;
      const a = el.closest('a[href]');
      if (!a || a.getAttribute('target') === '_blank' || a.hasAttribute('download')) return;
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
      let url: URL;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname.startsWith('/dashboard/pos')) return;
      e.preventDefault();
      e.stopPropagation();
      leaveHrefRef.current = `${url.pathname}${url.search}${url.hash}`;
      pendingBranchRef.current = null;
      leaveModeRef.current = 'navigate';
      setLeaveMode('navigate');
      setLeaveOpen(true);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [leaveOpen]);

  // Refresh real availability when date / services / branch change.
  // Load slots per unique line duration so Pros/isAvailable matches Save
  // (ensurePosVisitAvailability checks start ∈ slots for that service duration).
  useEffect(() => {
    if (!catalogReady || !activeSalonId) return;
    const dateIso =
      state.dateValue ||
      (state.date.match(/^\d{4}-\d{2}-\d{2}$/) ? state.date : quickDates[0]?.value || '');
    if (!dateIso) return;
    const proIds = POS_DATA.staff.map((p) => p.id);
    if (!proIds.length) return;
    // Together: longest single duration for candidate starts.
    // By service: focused line duration so shorter services get accurate slots.
    const lineDurations = state.lines.map(
      (l) => POS_DATA.services.find((s) => s.id === l.serviceId)?.duration || 0
    );
    const perService = isPosPerServiceMode(state);
    const focusIdx = Math.min(
      Math.max(0, slotFocusLineIndex),
      Math.max(0, state.lines.length - 1)
    );
    const duration = perService
      ? Math.max(15, lineDurations[focusIdx] || 30)
      : Math.max(30, ...(lineDurations.length ? lineDurations : [30]));
    const uniqueDurations = [
      ...new Set(
        lineDurations
          .map((d) => Math.max(15, Math.round(d) || 30))
          .concat(duration)
      ),
    ];
    const excludeAppointmentId = (state.originalOrder as { _backendId?: string } | null)
      ?._backendId;
    let cancelled = false;
    (async () => {
      try {
        const results = await Promise.all(
          uniqueDurations.map((durationMinutes) =>
            refreshPosAvailability({
              salonId: activeSalonId,
              dateIso,
              professionalIds: proIds,
              durationMinutes,
              excludeAppointmentId,
              applyBusy: false,
            })
          )
        );
        if (cancelled) return;

        clearLiveStartSlots();
        const busyMerged: Record<string, [number, number][]> = {};
        results.forEach((res, idx) => {
          const d = uniqueDurations[idx];
          setLiveStartSlotsForDuration(d, res.byPro);
          Object.entries(res.busy || {}).forEach(([proId, intervals]) => {
            const prev = busyMerged[proId] || [];
            busyMerged[proId] = prev.concat(intervals);
          });
        });
        setBusyWindows(busyMerged);

        const focusIdxInResults = uniqueDurations.indexOf(duration);
        const byProForSlots =
          focusIdxInResults >= 0 ? results[focusIdxInResults].byPro : results[0]?.byPro || {};
        const union = new Set<string>();
        Object.values(byProForSlots).forEach((slots) => slots.forEach((s) => union.add(s)));
        // Keep empty when the API returns none (e.g. all same-day slots past lead cutoff).
        // Do not fall back to static TIME_SLOTS — that reintroduced past times.
        setLiveSlots([...union].sort());
      } catch {
        if (cancelled) return;
        clearLiveStartSlots();
        setLiveSlots(TIME_SLOTS);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    catalogReady,
    activeSalonId,
    state.date,
    state.dateValue,
    state.lines,
    state.activePackageDay,
    state.originalOrder,
    state.serviceSchedulingMode,
    slotFocusLineIndex,
    quickDates,
  ]);

  void catalogTick;

  const t = useMemo(() => totals(state), [state]);

  // Server quote (salon tax) on Payment step — same source as Appointments
  useEffect(() => {
    if (state.step !== 5 || !activeSalonId || usingStatic || viewingAll) {
      if (state.step !== 5) {
        setBookingQuote(null);
        setDurationVisitQuoteTotals(null);
      }
      setQuoteLoading(false);
      return;
    }
    const snap = usesMultiVisitSchedule(state) ? persistActivePackageVisit(state) : state;
    const serviceIds = posQuoteServiceIds(snap, POS_DATA.offers);
    if (!serviceIds.length) {
      setBookingQuote(null);
      setDurationVisitQuoteTotals(null);
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    const offerMeta = selectedPosOffer(snap);
    const offerId =
      !snap.isDurationSplit &&
      snap.offer &&
      snap.offer !== 'none' &&
      offerMeta &&
      (offerMeta.isPackage || offerMeta.type === 'percent' || offerMeta.type === 'fixed')
        ? snap.offer
        : null;
    void (async () => {
      // Duration-split: quote each visit in parallel (same as submitPosBooking).
      if (snap.isDurationSplit && (snap.packageVisits?.length || 0) > 1) {
        const ordered = [...snap.packageVisits].sort((a, b) => a.dayNumber - b.dayNumber);
        const dayQuotes = await Promise.all(
          ordered.map(async (v) => {
            const ids = v.lines.map((l) => l.serviceId).filter(Boolean);
            if (!ids.length) return 0;
            const q = await quotePosBooking({ salonId: activeSalonId, serviceIds: ids });
            if (q?.total != null && Number.isFinite(Number(q.total))) return Number(q.total);
            return v.lines.reduce(
              (sum, l) =>
                sum + (Number(POS_DATA.services.find((s) => s.id === l.serviceId)?.price) || 0),
              0
            );
          })
        );
        if (cancelled) return;
        setDurationVisitQuoteTotals(dayQuotes);
        const sub = dayQuotes.reduce((a, n) => a + n, 0);
        setBookingQuote({
          subtotal: sub,
          discountAmount: 0,
          taxAmount: 0,
          taxPercent: 0,
          total: sub,
        });
        setQuoteLoading(false);
        return;
      }

      setDurationVisitQuoteTotals(null);
      const quote = await quotePosBooking({
        salonId: activeSalonId,
        serviceIds,
        offerId,
      });
      if (cancelled) return;
      setBookingQuote(quote);
      setQuoteLoading(false);
    })();
    return () => {
      cancelled = true;
    };
    // Intentional: quote when payment step / cart identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist snapshot from current state
  }, [
    state.step,
    state.offer,
    state.catalogMode,
    state.isDurationSplit,
    state.lines,
    state.packageVisits,
    activeSalonId,
    usingStatic,
    viewingAll,
    catalogTick,
  ]);

  const displayMoney = useMemo(() => {
    const split = durationSplitPaymentBreakdown(state, durationVisitQuoteTotals);
    if (split) {
      return {
        servicesSubtotal: split.subtotal,
        offerDisc: 0,
        subtotal: split.subtotal,
        disc: split.discount,
        tax: 0,
        taxPercent: 0,
        total: split.total,
        fromQuote: false as boolean,
        visitBreakdown: split.visits,
      };
    }

    const servicesSubtotal = bookingQuote
      ? Number(bookingQuote.subtotal) || 0
      : Number(t.subtotal) || 0;
    const offerDisc = bookingQuote
      ? Number(bookingQuote.discountAmount) || 0
      : Math.max(0, Number(t.disc) || 0);
    // Sub Total = sum of item prices before tax (and before desk/manual discount).
    // Never use quote.total here — that is tax-inclusive and made Sub Total === Total.
    const amountDueBeforeManual = bookingQuote
      ? Number(bookingQuote.total) || 0
      : Math.max(0, Number((servicesSubtotal - offerDisc).toFixed(2)));
    const manualDisc = manualDiscountAmount(
      amountDueBeforeManual,
      state.manualDiscountMode,
      state.manualDiscountValue
    );
    return {
      /** Catalog / quote services sum before offer discount */
      servicesSubtotal,
      offerDisc,
      /** Shown as Sub Total — item sum before tax */
      subtotal: servicesSubtotal,
      /** Manual desk discount only (still computed on tax-inclusive due amount) */
      disc: manualDisc,
      tax: bookingQuote ? Number(bookingQuote.taxAmount) || 0 : 0,
      taxPercent: bookingQuote ? Number(bookingQuote.taxPercent) || 0 : 0,
      total: Math.max(0, Number((amountDueBeforeManual - manualDisc).toFixed(2))),
      fromQuote: Boolean(bookingQuote) as boolean,
      visitBreakdown: null as DurationSplitVisitPayment[] | null,
    };
  }, [
    bookingQuote,
    t,
    state,
    state.manualDiscountMode,
    state.manualDiscountValue,
    state.isDurationSplit,
    state.packageVisits,
    state.lines,
    durationVisitQuoteTotals,
  ]);

  const meaningful = !!(
    state.source ||
    state.client ||
    state.guest ||
    state.lines.length ||
    (state.offer && state.offer !== 'none')
  );

  /** Highest step index unlocked: step 0 always; step k needs all prior steps valid. */
  const highestUnlockedStep = useMemo(() => {
    let unlocked = 0;
    for (let i = 0; i < POS_STEPS.length - 1; i++) {
      if (!stepValid(state, i)) break;
      unlocked = i + 1;
    }
    return unlocked;
  }, [state]);

  const goStep = (i: number) => {
    const target = Math.max(0, Math.min(POS_STEPS.length - 1, i));
    setState((s) => {
      let unlocked = 0;
      for (let n = 0; n < POS_STEPS.length - 1; n++) {
        if (!stepValid(s, n)) break;
        unlocked = n + 1;
      }
      // Never jump past unfinished work; allow going back to any unlocked step
      if (target > unlocked) {
        toast(
          target === s.step + 1
            ? 'Complete this step before continuing'
            : 'Complete earlier steps before opening this one'
        );
        return s;
      }
      return { ...s, step: target };
    });
  };

  /** No auto-advance — admin must use Next / stepper after completing the step. */
  const autoNext = (_i: number, _delay = 180) => {
    /* intentionally disabled: steps must not self-shift */
  };

  const walkinFormReady = useMemo(() => {
    const firstErr = lettersNameError(walkinFirstName.trim(), {
      required: true,
      ...FORM_LIMITS.personName,
      label: 'First name',
    });
    const lastErr = lettersNameError(walkinLastName.trim(), {
      required: true,
      ...FORM_LIMITS.personName,
      label: 'Last name',
    });
    if (firstErr || lastErr) return false;
    const phoneErr = validateNationalPhoneLength(walkinPhone, {
      required: true,
      country: walkinPhoneCountry,
    });
    if (phoneErr) return false;
    if (!walkinEmail.trim() || !isValidEmailAddress(walkinEmail.trim())) return false;
    return true;
  }, [walkinFirstName, walkinLastName, walkinPhone, walkinPhoneCountry, walkinEmail]);

  /** Commit open walk-in form into order state. Returns false if invalid. */
  const commitWalkinFromForm = useCallback(
    (opts?: { advanceToStep?: number }): boolean => {
      const first = walkinFirstName.trim();
      const last = walkinLastName.trim();
      const firstErr = lettersNameError(first, {
        required: true,
        ...FORM_LIMITS.personName,
        label: 'First name',
      });
      const lastErr = lettersNameError(last, {
        required: true,
        ...FORM_LIMITS.personName,
        label: 'Last name',
      });
      setWalkinFirstNameError(firstErr || null);
      setWalkinLastNameError(lastErr || null);
      if (firstErr || lastErr) {
        toast(firstErr || lastErr || 'Enter a valid name');
        return false;
      }
      const phoneErr = validateNationalPhoneLength(walkinPhone, {
        required: true,
        country: walkinPhoneCountry,
      });
      if (phoneErr) {
        setWalkinPhoneError(phoneErr);
        toast(phoneErr);
        return false;
      }
      const email = walkinEmail.trim();
      if (!email || !isValidEmailAddress(email)) {
        setWalkinEmailError('Email is required');
        toast('Email is required');
        return false;
      }
      setWalkinEmailError(null);
      const name = `${first} ${last}`.trim();
      setState((s) => ({
        ...s,
        client: null,
        guest: true,
        guestProfile: {
          id: s.guestProfile?.id || 'W-' + Date.now(),
          type: 'guest',
          name,
          phone: walkinPhone.trim(),
          email,
          createdAt: s.guestProfile?.createdAt || new Date().toISOString(),
        },
        ...(opts?.advanceToStep != null ? { step: opts.advanceToStep } : {}),
      }));
      setShowWalkinForm(false);
      return true;
    },
    [toast, walkinEmail, walkinFirstName, walkinLastName, walkinPhone, walkinPhoneCountry]
  );

  const validateBeforeNext = () => {
    if (stepValid(state, state.step)) return true;
    const scheduleCheck = validatePackageSchedule(state);
    const prosCheck = validatePackagePros(state);
    const perServiceCheck = isPosPerServiceMode(state)
      ? validatePerServiceSchedule(state)
      : null;
    const dateTimeMsg = usesMultiVisitSchedule(state)
      ? scheduleCheck.ok
        ? 'Choose a date and start time'
        : scheduleCheck.message
      : perServiceCheck
        ? perServiceCheck.ok
          ? 'Choose a date and start time'
          : perServiceCheck.message
        : state.time &&
            state.dateValue &&
            !isStartTimeStillBookable(state.dateValue, state.time)
          ? 'That start time has passed — pick a later time or another date'
          : 'Choose a date and start time';
    const msgs = [
      'Choose a booking source',
      'Select a CRM client or add a walk-in (first name, last name, phone, email)',
      state.catalogMode === 'packages'
        ? 'Select a package for this branch'
        : 'Select at least one service',
      dateTimeMsg,
      usesMultiVisitSchedule(state)
        ? prosCheck.ok
          ? 'Assign an available professional to every service'
          : prosCheck.message
        : 'Assign an available professional to every service',
      // 'Review offers (optional)', // Benefits step disabled
      'Choose Cash or Card and Pay now / Pay after service',
    ];
    toast(msgs[state.step] || 'Complete this step first');
    return false;
  };

  /** Full held list in storage; UI shows only the active salon’s tickets. */
  const branchHeldOrders = useMemo(() => {
    if (!activeSalonId) return [];
    return heldOrders.filter((o) => heldOrderBelongsToSalon(o, activeSalonId));
  }, [heldOrders, activeSalonId]);

  const persistHeldOrders = useCallback((arr: PosOrderState[]) => {
    writeJson(HELD_KEY, arr);
    setHeldOrders(arr);
  }, []);

  const resetOrder = (toastMessage = 'Ready for next customer') => {
    const branch = activeSalonId || state.branch;
    draftSalonRef.current = branch;
    beginFreshOrder(branch, { clearDraft: true });
    if (toastMessage) toast(toastMessage);
  };

  /** Save the open draft into Held — stamped to the active salon. */
  const saveCurrentToHeld = (from: PosOrderState = state) => {
    const branch = activeSalonId || from.branch || '';
    const snapshot = clone({
      ...persistActivePackageVisit(from),
      branch,
      heldAt: new Date().toISOString(),
      status: 'Held',
    });
    const arr = [...heldOrders];
    const idx = arr.findIndex((x) => x.orderId === snapshot.orderId);
    if (idx >= 0) arr[idx] = snapshot;
    else arr.unshift(snapshot);
    persistHeldOrders(arr);
    return snapshot;
  };

  const closeLeaveDialog = useCallback(() => {
    setLeaveOpen(false);
    leaveHrefRef.current = null;
    pendingBranchRef.current = null;
    leaveModeRef.current = 'navigate';
    setLeaveMode('navigate');
  }, []);

  /** Prompt (or run immediately) when leaving the 6-step order flow. */
  const requestLeaveProcess = useCallback(
    (opts: {
      mode: 'navigate' | 'branch';
      href?: string | null;
      branch?: { id: string; name?: string } | null;
    }) => {
      if (leaveOpen) return;
      if (!deskHasUnsavedWork(stateRef.current)) {
        if (opts.mode === 'navigate' && opts.href) {
          router.push(opts.href);
          return;
        }
        if (opts.mode === 'branch') {
          branchSwitchArmedRef.current = true;
          skipPersistPrevDraftRef.current = false;
          const target = opts.branch;
          if (!target || !target.id) selectSalon(null);
          else selectSalon(target.id, { name: target.name });
        }
        return;
      }
      leaveHrefRef.current = opts.href ?? null;
      pendingBranchRef.current = opts.branch ?? null;
      leaveModeRef.current = opts.mode;
      setLeaveMode(opts.mode);
      setLeaveOpen(true);
    },
    [leaveOpen, router, selectSalon]
  );

  const requestBranchChange = useCallback(
    (branch: { id: string; name?: string }) => {
      if (!branch.id || branch.id === activeSalonId || catalogSwitching) return;
      requestLeaveProcess({ mode: 'branch', branch });
    },
    [activeSalonId, catalogSwitching, requestLeaveProcess]
  );

  const commitPendingBranchSwitch = useCallback(() => {
    const target = pendingBranchRef.current;
    pendingBranchRef.current = null;
    setLeaveOpen(false);
    leaveHrefRef.current = null;
    leaveModeRef.current = 'navigate';
    setLeaveMode('navigate');
    if (!target) return;
    branchSwitchArmedRef.current = true;
    skipPersistPrevDraftRef.current = true;
    setCatalogSwitching(true);
    if (!target.id) selectSalon(null);
    else selectSalon(target.id, { name: target.name });
  }, [selectSalon]);

  const leaveStay = () => {
    closeLeaveDialog();
  };

  const finishNavigateLeave = (href: string | null) => {
    if (!href) return;
    if (href === POS_HISTORY_BACK_HREF) {
      allowHistoryNavRef.current = true;
      historyGuardArmedRef.current = false;
      window.history.back();
      return;
    }
    router.push(href);
  };

  const leaveDiscard = () => {
    const mode = leaveModeRef.current;
    const branch = draftSalonRef.current || activeSalonId || stateRef.current.branch;
    if (branch) clearOpenDraft(branch);
    if (mode === 'branch') {
      commitPendingBranchSwitch();
      return;
    }
    const href = leaveHrefRef.current;
    draftSalonRef.current = branch;
    beginFreshOrder(branch || '', { clearDraft: true });
    closeLeaveDialog();
    finishNavigateLeave(href);
  };

  const leaveHold = () => {
    const mode = leaveModeRef.current;
    if (deskHasUnsavedWork(stateRef.current)) {
      saveCurrentToHeld(stateRef.current);
    }
    const branch = draftSalonRef.current || activeSalonId || stateRef.current.branch;
    if (branch) clearOpenDraft(branch);
    if (mode === 'branch') {
      commitPendingBranchSwitch();
      return;
    }
    const href = leaveHrefRef.current;
    draftSalonRef.current = branch;
    beginFreshOrder(branch || '', { clearDraft: true });
    closeLeaveDialog();
    finishNavigateLeave(href);
  };

  /** Hold current ticket, then clear the desk for the next walk-up. */
  const holdOrder = () => {
    if (!meaningful) return toast('Nothing to hold yet — select a source, client, or service first');
    const snapshot = saveCurrentToHeld();
    toast(`${snapshot.orderId} held at ${POS_STEPS[snapshot.step]} · starting next customer`);
    window.setTimeout(() => resetOrder(''), 200);
  };

  /** Next customer: auto-hold unfinished work so nothing is lost, then start fresh. */
  const startNextCustomer = () => {
    if (!meaningful) {
      resetOrder('Ready for next customer');
      return;
    }
    const snapshot = saveCurrentToHeld();
    toast(`${snapshot.orderId} moved to Held (step: ${POS_STEPS[snapshot.step]}) · new draft ready`);
    window.setTimeout(() => resetOrder(''), 200);
  };

  const resumeHeld = (orderId: string) => {
    const list = heldOrders.length ? heldOrders : readJson<PosOrderState[]>(HELD_KEY, []);
    const o = list.find((x) => x.orderId === orderId);
    if (!o) return;
    if (activeSalonId && !heldOrderBelongsToSalon(o, activeSalonId)) {
      toast('That held order belongs to another branch');
      return;
    }

    let nextHeld = list.filter((x) => x.orderId !== orderId);

    // If desk already has unfinished work, park it on this salon before restoring.
    if (meaningful && state.orderId !== o.orderId) {
      const parked = clone({
        ...persistActivePackageVisit(state),
        branch: activeSalonId || state.branch || '',
        heldAt: new Date().toISOString(),
        status: 'Held',
      });
      const existing = nextHeld.findIndex((x) => x.orderId === parked.orderId);
      if (existing >= 0) nextHeld[existing] = parked;
      else nextHeld.unshift(parked);
    }

    persistHeldOrders(nextHeld);
    setHeldOpen(false);

    const normalized = normalizeResumedDraft(o);
    const salon = activeSalonId || normalized.branch;
    setState(salon ? pruneOrderToCatalog(normalized, salon) : normalized);
    setClientQuery('');
    setServiceQuery('');
    setShowWalkinForm(false);
    toast(`Resumed ${o.orderId} · back at ${POS_STEPS[normalized.step]}`);
  };

  const deleteHeld = (orderId: string) => {
    persistHeldOrders(heldOrders.filter((x) => x.orderId !== orderId));
  };

  const complete = async () => {
    if (!canCompletePosOrder(state)) {
      toast('Some required steps are incomplete. Use the top steps to review.');
      return;
    }
    if (viewingAll || !activeSalonId) {
      toast('Select a branch first. Choose one branch in the sidebar, then complete this order.');
      return;
    }
    if (usingStatic || isStaticPosCatalog()) {
      toast('Demo catalog cannot create live bookings. Ensure this branch has services and professionals.');
      return;
    }

    const submitState = usesMultiVisitSchedule(state)
      ? persistActivePackageVisit(state)
      : state;

    // Closed day / salon hours gate before network create
    const visitDates =
      usesMultiVisitSchedule(submitState) && submitState.packageVisits?.length
        ? submitState.packageVisits.map((v) => ({
            date: v.date,
            minutes: v.lines.reduce(
              (a, l) => a + (POS_DATA.services.find((s) => s.id === l.serviceId)?.duration || 0),
              0
            ),
            label: `Visit ${v.dayNumber}`,
          }))
        : [
            {
              date: submitState.dateValue || submitState.date,
              minutes: submitState.lines.reduce(
                (a, l) => a + (POS_DATA.services.find((s) => s.id === l.serviceId)?.duration || 0),
                0
              ),
              label: 'Visit',
            },
          ];
    for (const visit of visitDates) {
      if (!visit.date || !/^\d{4}-\d{2}-\d{2}$/.test(visit.date)) continue;
      const cap = getDayOpenCapacity(salonBusinessHours, visit.date);
      if (cap.isClosed) {
        toast(`${visit.label}: salon is closed on ${visit.date} (${cap.label}).`);
        return;
      }
      if (visit.minutes > cap.availableMinutes) {
        toast(
          `${visit.label}: needs ${formatMinutesAsDuration(visit.minutes)} but ${cap.label} is only open ${formatMinutesAsDuration(cap.availableMinutes)} (${cap.rangeLabel}).`
        );
        return;
      }
    }

    // Customer time-overlap (CRM = all branches) — same rule as create, before network
    const excludeId =
      (submitState.originalOrder as { _backendId?: string } | null | undefined)?._backendId ||
      (state.originalOrder as { _backendId?: string } | null)?._backendId ||
      null;
    const overlapVisits =
      usesMultiVisitSchedule(submitState) && submitState.packageVisits?.length
        ? submitState.packageVisits.map((v) => ({
            date: v.date,
            time: v.time,
            lines: v.lines,
            label: `Visit ${v.dayNumber}`,
            perService: false,
          }))
        : [
            {
              date: submitState.dateValue || submitState.date,
              time: submitState.time,
              lines: submitState.lines,
              label: 'Visit',
              perService: isPosPerServiceMode(submitState),
            },
          ];
    for (const visit of overlapVisits) {
      if (!visit.date || !/^\d{4}-\d{2}-\d{2}$/.test(visit.date)) continue;
      const hit = await findPosCustomerTimeOverlap({
        salonId: activeSalonId,
        date: visit.date,
        startTime: visit.time,
        lines: visit.lines,
        services: POS_DATA.services,
        perService: visit.perService,
        client: submitState.client,
        guest: submitState.guest,
        guestProfile: submitState.guestProfile,
        excludeAppointmentId: excludeId,
        professionalIds: POS_DATA.staff.map((p) => p.id),
      });
      if (hit) {
        toast(`${visit.label}: ${hit.message}`);
        return;
      }
    }

    setSaving(true);
    try {
      // Prefer live server quote (includes salon tax); submit re-quotes as final authority
      const preManual = bookingQuote
        ? Number(bookingQuote.total) || 0
        : Math.max(0, Number(totals(submitState).subtotal) - Number(totals(submitState).disc));
      const chargedTotal = Math.max(
        0,
        preManual -
          manualDiscountAmount(
            preManual,
            submitState.manualDiscountMode,
            submitState.manualDiscountValue
          )
      );
      const created = await submitPosBooking({
        salonId: activeSalonId,
        state: {
          ...submitState,
          tip: 0,
          voucher: 0,
          referral: '',
        },
        services: POS_DATA.services,
        offers: POS_DATA.offers,
        total: chargedTotal,
      });
      const dateIso =
        submitState.packageVisits?.[0]?.date ||
        submitState.dateValue ||
        format(new Date(), 'yyyy-MM-dd');
      const todayIso = format(new Date(), 'yyyy-MM-dd');
      const status =
        state.source === 'Walk-in' && dateIso === todayIso ? 'Checked in' : 'Booked';
      const ref = String(
        (created as { reference_id?: string; id?: string })?.reference_id ||
          (created as { id?: string })?.id ||
          state.orderId
      );
      writeJson(LAST_BOOKING_KEY, {
        ...clone(state),
        status,
        completedAt: new Date().toISOString(),
        total: chargedTotal,
        backendId: (created as { id?: string })?.id,
      });
      clearOpenDraft(activeSalonId);
      toast(
        `${status} · ${ref}${
          state.paymentTreatment === 'Pay now' ? ` · Paid (${state.payment})` : ' · Unpaid'
        }`
      );

      notifySalonDataChanged();
      try {
        const orders = await loadExistingOrders(activeSalonId);
        setExistingOrders(orders);
        setExistingOrdersLive(orders);
        setCatalogTick((n) => n + 1);
      } catch {
        /* ignore */
      }

      // Clear desk for next customer — keep confirmation toast only (no modal).
      window.setTimeout(() => resetOrder(''), 200);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to save booking');
    } finally {
      setSaving(false);
    }
  };

  const autoAssign = () => {
    if (isPosPerServiceMode(state)) {
      if (!state.lines.every((l) => l.scheduledTime)) {
        return toast('Choose a start time for every service first');
      }
    } else if (!state.time) {
      return toast('Choose date and time first');
    }
    let skippedRequired = 0;
    const lines = state.lines.map((l, i) => {
      if (l.preferenceMode === 'required' && l.preferredProId) {
        if (isAvailable(state, l.preferredProId, i)) {
          return { ...l, proId: l.preferredProId };
        }
        skippedRequired++;
        return { ...l, proId: null };
      }
      let opts = eligiblePros(state, l.serviceId).filter((p) => isAvailable(state, p.id, i));
      if (l.preferredProId && opts.some((p) => p.id === l.preferredProId)) {
        opts = [opts.find((p) => p.id === l.preferredProId)!, ...opts.filter((p) => p.id !== l.preferredProId)];
      }
      const proId = opts[0]?.id || null;
      return {
        ...l,
        proId,
        preferredProId: proId || l.preferredProId,
        preferenceMode: proId ? l.preferenceMode || 'preferred' : l.preferenceMode,
      };
    });
    const next = persistActivePackageVisit({ ...state, lines });
    setState(next);
    const day = next.activePackageDay || 1;
    const visitLabel =
      usesMultiVisitSchedule(next) && (next.packageVisits?.length || 0) > 1
        ? ` for visit ${day}`
        : '';
    if (skippedRequired) {
      toast(`Required professional(s) busy${visitLabel} — change time or switch to Preferred`);
    } else if (lines.every((l) => l.proId)) {
      toast(`Best available professionals assigned${visitLabel}`);
      if (stepValid(next, 4)) autoNext(4, 500);
      else advanceToNextIncompleteProfessionalVisit(next, day);
    } else toast(`One or more services need a different time${visitLabel}`);
  };

  const clientName =
    state.client?.name || (state.guest ? state.guestProfile?.name || 'Guest client' : 'Not selected');

  // Local filter for short queries; server search covers the full CRM when typing 2+ chars
  useEffect(() => {
    const q = clientQuery.trim();
    if (!activeSalonId || q.length < 2) {
      setRemoteClients([]);
      setRemoteClientsLoading(false);
      return;
    }
    let cancelled = false;
    setRemoteClientsLoading(true);
    const timer = window.setTimeout(() => {
      void searchPosClients(activeSalonId, q)
        .then((rows) => {
          if (!cancelled) setRemoteClients(rows);
        })
        .catch(() => {
          if (!cancelled) setRemoteClients([]);
        })
        .finally(() => {
          if (!cancelled) setRemoteClientsLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [clientQuery, activeSalonId]);

  const filteredClients = (() => {
    const q = clientQuery.trim().toLowerCase();
    if (q.length >= 2 && (remoteClients.length > 0 || remoteClientsLoading)) {
      return remoteClients.slice(0, 8);
    }
    return POS_DATA.clients
      .filter((c) => c.isActive !== false)
      .filter((c) => !q || (c.name + ' ' + c.phone).toLowerCase().includes(q))
      .slice(0, 8);
  })();

  const filteredServices = POS_DATA.services.filter(
    (s) =>
      (state.category === 'All' || s.cat === state.category) &&
      s.name.toLowerCase().includes(serviceQuery.toLowerCase())
  );

  const branchPackages = useMemo(() => {
    void catalogTick;
    const q = serviceQuery.trim().toLowerCase();
    return listPosPackages().filter(
      (o) => !q || o.name.toLowerCase().includes(q) || o.desc.toLowerCase().includes(q)
    );
  }, [catalogTick, serviceQuery]);

  const selectedPackage = useMemo(() => {
    void catalogTick;
    const o = selectedPosOffer(state);
    return o?.isPackage && isPosPackageBookable(o) ? o : null;
  }, [catalogTick, state.offer]);

  const isMultiVisit = usesMultiVisitSchedule(state);
  const isPerService = isPosPerServiceMode(state);
  const showSchedulingModeToggle = canUsePosPerServiceScheduling(state) && !isMultiVisit;
  const showMultiVisitOption = canUsePosMultiVisit(state);
  const packageTotalDays = Math.max(
    1,
    state.packageVisits?.length || Number(selectedPackage?.totalDays) || 1
  );
  /** Lines used for service-card selection (flatten duration-split visits). */
  const selectableServiceLines = useMemo(() => {
    if (state.isDurationSplit && state.packageVisits?.length) {
      return state.packageVisits.flatMap((v) => v.lines);
    }
    return state.lines;
  }, [state.isDurationSplit, state.packageVisits, state.lines]);

  const activeVisitDateIso =
    state.dateValue ||
    (state.date.match(/^\d{4}-\d{2}-\d{2}$/) ? state.date : '') ||
    '';
  const dayCapacity = useMemo(
    () =>
      activeVisitDateIso && /^\d{4}-\d{2}-\d{2}$/.test(activeVisitDateIso)
        ? getDayOpenCapacity(salonBusinessHours, activeVisitDateIso)
        : null,
    [activeVisitDateIso, salonBusinessHours]
  );
  const visitDurationMinutes = useMemo(
    () =>
      state.lines.reduce(
        (a, l) => a + (POS_DATA.services.find((s) => s.id === l.serviceId)?.duration || 0),
        0
      ),
    [state.lines, catalogTick]
  );
  const exceedsDayHours = Boolean(
    dayCapacity && !dayCapacity.isClosed && visitDurationMinutes > dayCapacity.availableMinutes
  );
  const dayIsClosed = Boolean(dayCapacity?.isClosed);
  /** Candidate start times for Date & Time — API union when live; static only offline/demo. */
  const datetimeCandidateSlots = useMemo(() => {
    if (activeSalonId && !usingStatic) return liveSlots;
    return liveSlots.length ? liveSlots : TIME_SLOTS;
  }, [activeSalonId, usingStatic, liveSlots]);
  const activeVisitSpanMinutes = useMemo(() => {
    if (isPerService) {
      const focusIdx = Math.min(
        Math.max(0, slotFocusLineIndex),
        Math.max(0, state.lines.length - 1)
      );
      const svc = POS_DATA.services.find((s) => s.id === state.lines[focusIdx]?.serviceId);
      return Math.max(0, Number(svc?.duration) || 0);
    }
    return visitDurationMinutes;
  }, [isPerService, slotFocusLineIndex, state.lines, visitDurationMinutes, catalogTick]);

  const customerTimeConflict = useMemo((): PosCustomerDayConflict | null => {
    if (!activeVisitDateIso || !customerBusyIntervals.length) return null;
    const window = computePosVisitWindow({
      startTime: state.time,
      lines: state.lines,
      services: POS_DATA.services,
      perService: isPerService,
    });
    return findPosCustomerBusyOverlap(activeVisitDateIso, window, customerBusyIntervals);
  }, [
    activeVisitDateIso,
    customerBusyIntervals,
    state.time,
    state.lines,
    isPerService,
    catalogTick,
  ]);

  const slotBlockedByCustomerBusy = useCallback(
    (slot: string, spanMinutes: number) =>
      posStartOverlapsCustomerBusy(slot, spanMinutes, customerBusyIntervals),
    [customerBusyIntervals]
  );

  const noFeasibleStartMessage = useMemo(() => {
    if (dayIsClosed || exceedsDayHours) return null;
    if (state.step !== 3) return null;
    if (isPerService) {
      const focusIdx = Math.min(
        Math.max(0, slotFocusLineIndex),
        Math.max(0, state.lines.length - 1)
      );
      const span =
        POS_DATA.services.find((s) => s.id === state.lines[focusIdx]?.serviceId)?.duration || 0;
      const any = datetimeCandidateSlots.some(
        (slot) =>
          slotFeasibleForService(state, focusIdx, slot) &&
          !slotBlockedByCustomerBusy(slot, span)
      );
      if (any) return null;
      if (customerBusyIntervals.length && activeVisitDateIso) {
        return formatPosCustomerOverlapMessage(activeVisitDateIso, customerBusyIntervals[0]);
      }
      const svc = POS_DATA.services.find((s) => s.id === state.lines[focusIdx]?.serviceId);
      return `No free start times for ${svc?.name || 'this service'} on this date. Try another time or date.`;
    }
    const feasible = datetimeCandidateSlots.filter(
      (slot) =>
        slotFeasible(state, slot) && !slotBlockedByCustomerBusy(slot, visitDurationMinutes)
    );
    if (feasible.length) return null;
    if (customerBusyIntervals.length && activeVisitDateIso) {
      return formatPosCustomerOverlapMessage(activeVisitDateIso, customerBusyIntervals[0]);
    }
    const visitLabel =
      isMultiVisit && packageTotalDays > 1
        ? `Visit ${state.activePackageDay || 1}`
        : undefined;
    return explainNoFeasibleStartTimes(state, datetimeCandidateSlots, { visitLabel });
  }, [
    dayIsClosed,
    exceedsDayHours,
    state,
    datetimeCandidateSlots,
    isMultiVisit,
    isPerService,
    packageTotalDays,
    slotFocusLineIndex,
    slotBlockedByCustomerBusy,
    customerBusyIntervals,
    activeVisitDateIso,
    visitDurationMinutes,
  ]);

  const noFeasibleFromCustomerBusy = Boolean(
    noFeasibleStartMessage &&
      customerBusyIntervals.length > 0 &&
      String(noFeasibleStartMessage).startsWith('This customer already has')
  );

  /** Custom calendar date is selected (not one of the quick Today/Tomorrow pills). */
  const otherDateActive = Boolean(
    activeVisitDateIso &&
      /^\d{4}-\d{2}-\d{2}$/.test(activeVisitDateIso) &&
      !quickDates.some((d) => d.value === activeVisitDateIso)
  );

  const promoOffers = useMemo(() => {
    void catalogTick;
    return listPosPromoOffers();
  }, [catalogTick]);

  // Keep Pros/slot checks aligned with salon open window for the active visit date
  useEffect(() => {
    if (!dayCapacity || dayCapacity.isClosed) {
      setDayOpenBounds(null);
      return;
    }
    setDayOpenBounds({
      openMins: timeToMinutes(dayCapacity.open),
      closeMins: timeToMinutes(dayCapacity.close),
    });
  }, [dayCapacity]);

  // Drop start time if the selected day is closed, too short, start+duration past close,
  // or the selected window overlaps this customer's existing booking (any branch for CRM).
  useEffect(() => {
    if (isPosPerServiceMode(state)) {
      const fullyTimed = state.lines.length > 0 && state.lines.every((l) => l.scheduledTime);
      const pastClose = fullyTimed && !visitFitsDayOpenWindow(state);
      const overlaps = Boolean(customerTimeConflict);
      if (dayIsClosed || exceedsDayHours || pastClose || overlaps) {
        setState((s) => ({
          ...s,
          time: null,
          lines: clearLineScheduledTimes(clearProAssignments(s.lines)),
        }));
      }
      return;
    }
    if (!state.time) return;
    const pastClose = !visitFitsDayOpenWindow(state);
    if (dayIsClosed || exceedsDayHours || pastClose || customerTimeConflict) {
      setState((s) => (s.time ? { ...s, time: null, lines: clearProAssignments(s.lines) } : s));
    }
  }, [
    dayIsClosed,
    exceedsDayHours,
    state.time,
    state.lines,
    dayCapacity,
    customerTimeConflict,
    state.serviceSchedulingMode,
  ]);

  // Load customer busy windows for the active visit date (CRM = all branches).
  useEffect(() => {
    if (!activeSalonId || usingStatic || viewingAll) {
      setCustomerBusyIntervals([]);
      return;
    }
    const dateIso =
      state.dateValue ||
      (state.date.match(/^\d{4}-\d{2}-\d{2}$/) ? state.date : '');
    if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
      setCustomerBusyIntervals([]);
      return;
    }
    if (!state.client && !(state.guest && state.guestProfile)) {
      setCustomerBusyIntervals([]);
      return;
    }
    let cancelled = false;
    const excludeId =
      (state.originalOrder as { _backendId?: string } | null)?._backendId || null;
    void (async () => {
      const busy = await fetchPosCustomerBusyIntervals({
        salonId: activeSalonId,
        date: dateIso,
        client: state.client,
        guest: state.guest,
        guestProfile: state.guestProfile,
        excludeAppointmentId: excludeId,
        professionalIds: POS_DATA.staff.map((p) => p.id),
      });
      if (!cancelled) setCustomerBusyIntervals(busy);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    activeSalonId,
    usingStatic,
    viewingAll,
    state.dateValue,
    state.date,
    state.client,
    state.guest,
    state.guestProfile,
    state.activePackageDay,
    state.originalOrder,
    catalogTick,
  ]);

  // Authoritative create-parity overlap: clear a selected start that would fail on Save.
  useEffect(() => {
    if (state.step !== 3 || !activeSalonId || usingStatic || viewingAll) return;
    if (!state.time && !(isPosPerServiceMode(state) && state.lines.every((l) => l.scheduledTime))) {
      return;
    }
    if (!state.client && !(state.guest && state.guestProfile)) return;
    const dateIso =
      state.dateValue ||
      (state.date.match(/^\d{4}-\d{2}-\d{2}$/) ? state.date : '');
    if (!dateIso) return;

    let cancelled = false;
    const excludeId =
      (state.originalOrder as { _backendId?: string } | null)?._backendId || null;
    const perService = isPosPerServiceMode(state);
    void (async () => {
      const hit = await findPosCustomerTimeOverlap({
        salonId: activeSalonId,
        date: dateIso,
        startTime: state.time,
        lines: state.lines,
        services: POS_DATA.services,
        perService,
        client: state.client,
        guest: state.guest,
        guestProfile: state.guestProfile,
        excludeAppointmentId: excludeId,
        professionalIds: POS_DATA.staff.map((p) => p.id),
        busy: customerBusyIntervals,
      });
      if (cancelled || !hit) return;
      toast(hit.message);
      setState((s) => {
        if (isPosPerServiceMode(s)) {
          return {
            ...s,
            time: null,
            lines: clearLineScheduledTimes(clearProAssignments(s.lines)),
          };
        }
        if (usesMultiVisitSchedule(s)) {
          const day = s.activePackageDay || 1;
          return setPackageVisitTime(s, day, null);
        }
        return { ...s, time: null, lines: clearProAssignments(s.lines) };
      });
    })();
    return () => {
      cancelled = true;
    };
    // Intentionally omit toast from deps
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clear when schedule/busy changes
  }, [
    state.step,
    state.time,
    state.lines,
    state.dateValue,
    state.date,
    state.client,
    state.guest,
    state.guestProfile,
    state.serviceSchedulingMode,
    state.activePackageDay,
    customerBusyIntervals,
    activeSalonId,
    usingStatic,
    viewingAll,
  ]);

  const setCatalogMode = (mode: 'services' | 'packages') => {
    setState((s) => ({
      ...s,
      catalogMode: mode,
      category: 'All',
      lines: [],
      offer: 'none',
      packageVisits: [],
      activePackageDay: 1,
      packageVisitDates: {},
      isDurationSplit: false,
      time: null,
    }));
    setServiceQuery('');
  };

  const openDurationSplitPlanner = useCallback(
    (lines: OrderLine[], opts?: { date?: string | null; totalDays?: number }) => {
      const overflow = evaluateDurationOverflow(lines, salonBusinessHours, {
        date: opts?.date ?? null,
      });
      const openMinutes =
        overflow?.openMinutes ||
        getRepresentativeOpenMinutes(salonBusinessHours, opts?.date || null) ||
        8 * 60;
      const totalDays = Math.max(
        2,
        opts?.totalDays || overflow?.totalDays || 2
      );
      // Prefer greedy packed lines from overflow; otherwise pass through as-is
      setSplitPlanner({
        lines: (overflow?.lines as OrderLine[]) || lines,
        totalDays,
        openMinutes,
      });
    },
    [salonBusinessHours]
  );

  const confirmDurationSplit = useCallback(
    (result: { lines: PackedServiceLine[]; totalDays: number }) => {
      setSplitPlanner(null);
      setState((s) => {
        const next = applyDurationSplitPlan(s, result.lines, result.totalDays, s.dateValue);
        return { ...next, step: Math.max(next.step, 3) };
      });
      toast('Multi-visit plan ready — pick a date and time for each visit');
    },
    [toast]
  );

  const selectPackage = (offerId: string) => {
    if (state.offer === offerId) {
      setState((s) => ({
        ...s,
        offer: 'none',
        lines: [],
        packageVisits: [],
        activePackageDay: 1,
        packageVisitDates: {},
        isDurationSplit: false,
        serviceSchedulingMode: 'continuous',
        time: null,
      }));
      return;
    }
    const offer = POS_DATA.offers.find((o) => o.id === offerId);
    if (!isPosPackageBookable(offer)) {
      toast(
        'This package’s first day has already started. POS can only book packages before visit 1 / offer start.'
      );
      return;
    }
    const visits = buildPackageVisits(offerId);
    if (!visits.some((v) => v.lines.length)) {
      toast('This package has no bookable services in the current branch catalog');
      return;
    }
    const visit1 = visits.find((v) => v.dayNumber === 1) || visits[0];
    setState((s) => ({
      ...s,
      catalogMode: 'packages',
      offer: offerId,
      isDurationSplit: false,
      serviceSchedulingMode: 'continuous',
      packageVisits: visits,
      activePackageDay: 1,
      packageVisitDates: datesFromPackageVisits(visits),
      lines: visit1.lines.map((l) => ({ ...l, scheduledTime: null })),
      dateValue: visit1.date,
      date: visit1.date,
      time: null,
    }));
  };

  // Clear package selection once its first day has started (no longer POS-bookable)
  useEffect(() => {
    if (state.catalogMode !== 'packages' || !state.offer || state.offer === 'none') return;
    const offer = selectedPosOffer(state);
    if (offer?.isPackage && !isPosPackageBookable(offer)) {
      setState((s) => ({
        ...s,
        offer: 'none',
        lines: [],
        packageVisits: [],
        activePackageDay: 1,
        packageVisitDates: {},
        time: null,
      }));
      toast('That package is no longer available on POS — its first day has already started.');
    }
  }, [catalogTick, state.catalogMode, state.offer]);

  const goPackageDay = (dayNumber: number) => {
    setState((s) => switchActivePackageDay(s, dayNumber));
  };

  /** After current visit is fully assigned, move admin to the next incomplete visit. */
  const advanceToNextIncompleteProfessionalVisit = useCallback(
    (fromState: PosOrderState, completedDay: number) => {
      const nextDay = nextIncompleteProfessionalVisitDay(fromState, completedDay);
      if (!nextDay) return;
      window.setTimeout(() => {
        setState((s) => switchActivePackageDay(s, nextDay));
        toast(`Visit ${completedDay} assigned — select professionals for visit ${nextDay}`);
      }, 220);
    },
    [toast]
  );

  // Pros step: always land on the earliest visit that still needs professionals (Visit 1 first).
  useEffect(() => {
    if (state.step !== 4) return;
    if (!usesMultiVisitSchedule(state) || (state.packageVisits?.length || 0) < 2) return;
    setState((s) => {
      if (s.step !== 4) return s;
      return focusProfessionalsOnFirstIncompleteVisit(s);
    });
    // Only when entering / returning to Pros — not on every day tab click.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: step transition only
  }, [state.step]);

  useEffect(() => {
    const allowed = ['Pay after service', 'Pay now'];
    if (!allowed.includes(state.paymentTreatment)) {
      setState((s) => ({ ...s, paymentTreatment: 'Pay after service' }));
    }
    const method = String(state.payment || '');
    const pkg = selectedPosOffer(state);
    const methods =
      pkg?.isPackage && pkg.paymentMethods && pkg.paymentMethods !== 'both'
        ? [pkg.paymentMethods === 'card' ? 'Card' : 'Cash']
        : (['Cash', 'Card'] as const);
    if (!methods.includes(method as 'Cash' | 'Card')) {
      setState((s) => ({ ...s, payment: methods[0] }));
    }
  }, [state.paymentTreatment, state.payment, state.offer]);

  // POS always schedules services sequentially within Together mode (Appointments parity)
  useEffect(() => {
    if (state.scheduleMode !== 'sequential') {
      setState((s) => ({ ...s, scheduleMode: 'sequential' }));
    }
  }, [state.scheduleMode]);

  // Drop By-service mode when cart no longer qualifies (packages / 1 service / Multi-visit)
  useEffect(() => {
    if (state.serviceSchedulingMode !== 'per_service') return;
    if (canUsePosPerServiceScheduling(state)) return;
    setState((s) => ({
      ...s,
      serviceSchedulingMode: 'continuous',
      lines: clearLineScheduledTimes(s.lines),
      time: s.time && !usesMultiVisitSchedule(s) ? s.time : s.time,
    }));
    setSlotFocusLineIndex(0);
  }, [state.serviceSchedulingMode, state.lines.length, state.catalogMode, state.isDurationSplit, state.offer]);

  useEffect(() => {
    if (state.lines.length <= 0) {
      setSlotFocusLineIndex(0);
      return;
    }
    setSlotFocusLineIndex((i) => Math.min(i, state.lines.length - 1));
  }, [state.lines.length]);

  // Drop assignments that are no longer free at the selected time
  // (re-run when liveSlots refresh so slot-based isAvailable is applied)
  useEffect(() => {
    if (state.step !== 4) return;
    if (isPosPerServiceMode(state)) {
      if (!state.lines.every((l) => l.scheduledTime)) return;
    } else if (!state.time) {
      return;
    }
    setState((s) => {
      let changed = false;
      const lines = s.lines.map((line, i) => {
        if (!line.proId) return line;
        if (isAvailable(s, line.proId, i)) return line;
        changed = true;
        return { ...line, proId: null };
      });
      return changed ? persistActivePackageVisit({ ...s, lines }) : s;
    });
  }, [
    state.step,
    state.time,
    state.dateValue,
    state.activePackageDay,
    state.serviceSchedulingMode,
    state.lines,
    liveSlots,
  ]);

  // Clear same-day start times that have rolled into the past (with lead buffer)
  useEffect(() => {
    if (state.step < 3) return;
    const sweep = () => {
      const s = stateRef.current;
      let cleared = false;
      if (usesMultiVisitSchedule(s) && s.packageVisits?.length) {
        const packageVisits = s.packageVisits.map((v) => {
          if (!v.time || !v.date || isStartTimeStillBookable(v.date, v.time)) return v;
          cleared = true;
          return { ...v, time: null, lines: clearProAssignments(v.lines) };
        });
        if (!cleared) return;
        const activeDay = s.activePackageDay || 1;
        const active = packageVisits.find((v) => v.dayNumber === activeDay);
        setState({
          ...s,
          packageVisits,
          time: active?.time ?? null,
          dateValue: active?.date || s.dateValue,
          lines: active ? [...active.lines] : clearProAssignments(s.lines),
          step: Math.min(s.step, 3),
        });
        toast('That start time has passed — pick a later time or another date');
        return;
      }
      const dateIso =
        s.dateValue || (/^\d{4}-\d{2}-\d{2}$/.test(s.date) ? s.date : '') || '';
      if (isPosPerServiceMode(s)) {
        let clearedPs = false;
        const lines = s.lines.map((l) => {
          if (!l.scheduledTime || !dateIso || isStartTimeStillBookable(dateIso, l.scheduledTime)) {
            return l;
          }
          clearedPs = true;
          return { ...l, scheduledTime: null, proId: null, preferredProId: null, preferenceMode: null };
        });
        if (!clearedPs) return;
        setState({
          ...s,
          lines,
          time: null,
          step: Math.min(s.step, 3),
        });
        toast('A service start time has passed — pick a later time or another date');
        return;
      }
      if (!s.time || !dateIso || isStartTimeStillBookable(dateIso, s.time)) return;
      setState({
        ...s,
        time: null,
        lines: clearProAssignments(s.lines),
        step: Math.min(s.step, 3),
      });
      toast('That start time has passed — pick a later time or another date');
    };
    sweep();
    const id = window.setInterval(sweep, 30_000);
    return () => window.clearInterval(id);
  }, [state.step, state.time, state.dateValue, state.activePackageDay, toast]);

  const paymentTreatments = ['Pay after service', 'Pay now'] as const;

  const openExistingOrders = useCallback(async () => {
    setExistingOpen(true);
    if (!activeSalonId) {
      setExistingOrders([]);
      setExistingOrdersLive([]);
      return;
    }
    if (usingStatic) {
      // Demo catalog only — samples or whatever was set for this demo branch
      setExistingOrdersLive([...EXISTING_ORDERS]);
      return;
    }
    setExistingLoading(true);
    try {
      const orders = await loadExistingOrders(activeSalonId);
      setExistingOrders(orders);
      setExistingOrdersLive(orders);
      setCatalogTick((n) => n + 1);
    } catch {
      toast('Could not refresh bookings — showing last loaded list');
    } finally {
      setExistingLoading(false);
    }
  }, [activeSalonId, toast, usingStatic]);

  const existingList = useMemo(() => {
    const q = existingQuery.trim().toLowerCase();
    if (!q) return existingOrdersLive;
    return existingOrdersLive.filter((o) => {
      const hay = `${o.orderId} ${o.client?.name || ''} ${o.client?.phone || ''} ${o.status} ${o.date} ${o.time}`.toLowerCase();
      return hay.includes(q);
    });
  }, [existingOrdersLive, existingQuery]);

  const existingPageCount = Math.max(1, Math.ceil(existingList.length / EXISTING_PAGE_SIZE));
  const existingPageSafe = Math.min(existingPage, existingPageCount);
  const existingPageItems = useMemo(() => {
    const start = (existingPageSafe - 1) * EXISTING_PAGE_SIZE;
    return existingList.slice(start, start + EXISTING_PAGE_SIZE);
  }, [existingList, existingPageSafe]);

  useEffect(() => {
    setExistingPage(1);
  }, [existingQuery, existingOpen]);

  const branchLabel =
    selectedSalon?.name ||
    salons.find((s) => s.id === activeSalonId)?.name ||
    'Front Desk';

  const showBootLoading = !hydrated || !catalogReady;
  const showBranchLoading = catalogSwitching;
  /** HQ "All branches" has no salon context — POS must not be usable until one branch is picked. */
  const posLockedAllBranches = Boolean(viewingAll || !activeSalonId);
  const posBranchChoices = useMemo(
    () =>
      salons.filter(
        (salon) => salon.id && (Boolean(salon.is_hq) || isSalonActive(salon.is_active))
      ),
    [salons]
  );

  const posBody = (
    <div
      className={`gb-pos flex h-full min-h-0 flex-col ${fitToScreen ? 'gb-pos-fullscreen' : ''} ${
        posLockedAllBranches ? 'gb-pos-locked-all-branches' : ''
      }`}
    >
      <div className={fitToScreen ? 'pos-top-exit' : 'pos-fit-bar'}>
        <button type="button" className="pos-exit-link" onClick={toggleFitToScreen}>
          {fitToScreen ? 'Exit fit to screen' : 'Fit to screen'}
        </button>
        {fitToScreen ? (
          <div className="pos-brand-mini">
            <span className="pos-brand-mark">{initials(branchLabel) || 'P'}</span>
            <span>
              <strong>{branchLabel}</strong>
              <small>POS · Front Desk</small>
            </span>
          </div>
        ) : null}
      </div>
      {(showBootLoading || showBranchLoading) && (
        <div
          className={`pos-branch-loading ${showBootLoading ? 'pos-branch-loading-boot' : ''}`}
          aria-live="polite"
        >
          <div className="pos-branch-loading-card">
            <span className="pos-branch-loading-spinner" aria-hidden />
            <div>
              <b>{showBootLoading ? 'Loading POS…' : 'Switching branch…'}</b>
              <small>
                {showBootLoading
                  ? 'Loading services, professionals & customers'
                  : `Updating catalog for ${branchLabel}`}
              </small>
            </div>
          </div>
        </div>
      )}
      {posLockedAllBranches && !showBootLoading && (
        <div className="pos-all-branches-lock" role="dialog" aria-modal="true" aria-live="polite">
          <div className="pos-all-branches-lock-card">
            <b>Select one salon branch</b>
            <small>
              POS cannot run on “All branches”. Pick a branch below to continue booking.
            </small>
            <div className="pos-all-branches-lock-list" role="list">
              {posBranchChoices.map((salon) => (
                <button
                  key={salon.id}
                  type="button"
                  role="listitem"
                  className="pos-all-branches-lock-option"
                  onClick={() => selectSalon(salon.id, { name: salon.name, city: salon.city })}
                >
                  <span className="pos-all-branches-lock-option-name">{salon.name}</span>
                  {salon.city ? (
                    <span className="pos-all-branches-lock-option-meta">{salon.city}</span>
                  ) : null}
                </button>
              ))}
              {posBranchChoices.length === 0 ? (
                <p className="pos-all-branches-lock-empty">No branches available.</p>
              ) : null}
            </div>
          </div>
        </div>
      )}
      {!showBootLoading && (
      <>
      <div
        className={`pos-shell ${fitToScreen ? 'pos-shell-fullscreen' : ''} ${
          showBranchLoading ? 'pos-shell-switching' : ''
        } ${posLockedAllBranches ? 'pos-shell-locked' : ''}`}
        aria-busy={showBranchLoading || posLockedAllBranches || undefined}
        aria-disabled={posLockedAllBranches || undefined}
      >
        <section className="pos-head">
          <div>
            <div className="eyebrow">
              CURRENT ORDER <span>{state.orderId}</span>
            </div>
            <h1>{POS_STEPS[state.step]}</h1>
            <p>
              {state.step === 0
                ? 'Start the transaction with one tap.'
                : 'You can go Back, Next, or jump to any step above.'}
            </p>
          </div>
          <div className="head-actions">
            <button
              type="button"
              className="held-btn existing-btn"
              title="Browse today’s and upcoming bookings for this branch"
              onClick={() => void openExistingOrders()}
            >
              Existing Orders
              {existingOrdersLive.length ? <span>{existingOrdersLive.length}</span> : null}
            </button>
            <button
              type="button"
              className="held-btn"
              title={POS_MANAGE_EXISTING_HINT}
              onClick={() =>
                requestLeaveProcess({ mode: 'navigate', href: '/dashboard/appointments' })
              }
            >
              Appointments
            </button>
            <button type="button" className="hold-top" disabled={!meaningful} onClick={holdOrder}>
              Hold current
            </button>
            <button
              type="button"
              className={`held-btn ${branchHeldOrders.length ? 'has-held' : ''}`}
              disabled={!activeSalonId}
              title={
                activeSalonId
                  ? 'Held drafts for this branch only'
                  : 'Select a branch to view held orders'
              }
              onClick={() => {
                setHeldOrders(readJson<PosOrderState[]>(HELD_KEY, []));
                setHeldOpen(true);
              }}
            >
              Held <span>{branchHeldOrders.length}</span>
            </button>
            <button type="button" className="start-btn" onClick={startNextCustomer}>
              + Next customer
            </button>
          </div>
        </section>

        <div className="branch-wrap branch-rail">
          <span className="branch-label">SALON BRANCH</span>
          <div className="chip-row">
            {(POS_DATA.branches.length ? POS_DATA.branches : salons.map((s) => ({ id: s.id, name: s.name }))).map(
              (b) => (
              <button
                key={b.id}
                type="button"
                className={`branch-chip ${activeSalonId === b.id ? 'active' : ''}`}
                disabled={catalogSwitching || (!catalogReady && hydrated)}
                onClick={() => {
                  requestBranchChange({ id: b.id, name: b.name });
                }}
              >
                {b.name}
              </button>
            )
            )}
          </div>
          {usingStatic && (
            <span className="demo-pill">Demo data</span>
          )}
          {catalogError && (
            <span className="text-xs text-amber-700 ml-2">{catalogError}</span>
          )}
        </div>

        <nav className="stepper" aria-label="POS workflow">
          {POS_STEPS.map((s, i) => {
            // Only mark Complete after the operator has moved past a valid step.
            const isComplete = i < state.step && stepValid(state, i);
            const isActive = state.step === i;
            const isLocked = i > highestUnlockedStep;
            return (
              <button
                key={s}
                type="button"
                disabled={isLocked}
                aria-disabled={isLocked}
                title={isLocked ? 'Complete earlier steps first' : undefined}
                className={`step-tab ${isActive ? 'active' : ''} ${isComplete ? 'done' : ''} ${
                  isLocked ? 'locked' : ''
                }`}
                onClick={() => {
                  if (isLocked) return;
                  goStep(i);
                }}
              >
                <span>{isLocked ? <Lock className="h-3.5 w-3.5" aria-hidden /> : i + 1}</span>
                <b>{s}</b>
                <small>
                  {isComplete ? 'Complete' : isActive ? 'Working' : isLocked ? 'Locked' : 'Open'}
                </small>
              </button>
            );
          })}
        </nav>

        <div className="pos-layout">
          <section className="slide-stage">
            {/* Step 0 Source */}
            {state.step === 0 && (
              <article className="pos-slide active pos-slide-source">
                <div className="slide-title">
                  <span className="big-step">1</span>
                  <div>
                    <h2>How is this booking coming in?</h2>
                    <p>One tap records the source and moves you forward.</p>
                  </div>
                </div>
                <div className="pos-slide-body">
                  <div className="choice-grid source-grid">
                    {SOURCES.map(([x, d]) => {
                      const Icon = SOURCE_ICONS[x] || MdMoreHoriz;
                      const isWhatsApp = x === 'WhatsApp';
                      return (
                        <button
                          key={x}
                          type="button"
                          className={`large-choice ${state.source === x ? 'active' : ''}`}
                          onClick={() => {
                            setState((s) => ({ ...s, source: x, changeMode: false, originalOrder: null }));
                            autoNext(0);
                          }}
                        >
                          <span
                            className={`source-icon${isWhatsApp ? ' source-icon-whatsapp' : ''}`}
                            aria-hidden
                          >
                            <Icon size={18} />
                          </span>
                          <b>{x}</b>
                          <span>{d}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </article>
            )}

            {/* Step 1 Client */}
            {state.step === 1 && (
              <article className="pos-slide active pos-slide-client">
                <div className="slide-title">
                  <span className="big-step">2</span>
                  <div>
                    <h2>Who is the client?</h2>
                    <p>
                      Search CRM, or add a walk-in (first name, last name, phone, and email — same as
                      Appointments).
                    </p>
                  </div>
                </div>
                <div className="pos-slide-body">
                <div className="client-actions">
                  <input
                    className="text-input grow"
                    placeholder="Search by client name or mobile…"
                    value={clientQuery}
                    onChange={(e) => setClientQuery(e.target.value)}
                  />
                  <button
                    type="button"
                    className={`choice-btn compact ${showWalkinForm ? 'active' : ''}`}
                    onClick={() => {
                      const opening = !showWalkinForm;
                      if (opening) {
                        // Walk-in replaces any CRM selection
                        setState((s) => ({
                          ...s,
                          client: null,
                          guest: false,
                          guestProfile: null,
                        }));
                        setShowWalkinForm(true);
                      } else {
                        setShowWalkinForm(false);
                      }
                    }}
                  >
                    + Walk-in / new customer
                  </button>
                </div>
                <div className="client-results">
                  {filteredClients.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`client-card ${state.client?.id === c.id && !state.guest ? 'active' : ''}`}
                      onClick={() => {
                        setState((s) => ({
                          ...s,
                          client: clone(c),
                          guest: false,
                          guestProfile: null,
                        }));
                        setShowWalkinForm(false);
                        autoNext(1, 260);
                      }}
                    >
                      <PosAvatar name={c.name} imageUrl={c.imageUrl} />
                      <span>
                        <b>{c.name}</b>
                        <small>
                          {c.phone} · {c.visits} visits · {c.membership}
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
                {(state.client || state.guest) && (
                  <div className="selected-client">
                    <PosAvatar
                      name={state.client?.name || state.guestProfile?.name || 'Walk-in'}
                      imageUrl={state.client && !state.guest ? state.client.imageUrl : null}
                      fallback={state.client && !state.guest ? undefined : 'W'}
                    />
                    <div>
                      <b>{state.client?.name || state.guestProfile?.name || 'Walk-in'}</b>
                      <small>
                        {state.guest
                          ? `Walk-in · ${state.guestProfile?.phone || ''}${
                              state.guestProfile?.email ? ` · ${state.guestProfile.email}` : ''
                            }`
                          : `${state.client?.phone} · ${state.client?.membership}`}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() =>
                        setState((s) => ({ ...s, client: null, guest: false, guestProfile: null }))
                      }
                    >
                      ×
                    </button>
                  </div>
                )}
                {showWalkinForm && (
                  <div className="form-card">
                    <h3>Walk-in / new customer</h3>
                    <p>
                      Same rules as Appointments: first name, last name, phone, and email are required.
                    </p>
                    <div className="field-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                      <label>
                        First name
                        <input
                          className={`text-input${walkinFirstNameError ? ' input-invalid' : ''}`}
                          value={walkinFirstName}
                          maxLength={FORM_LIMITS.personName.max}
                          aria-invalid={Boolean(walkinFirstNameError)}
                          onChange={(e) => {
                            const value = clampText(
                              e.target.value.replace(/[^a-zA-Z\s\-']/g, ''),
                              FORM_LIMITS.personName.max
                            );
                            setWalkinFirstName(value);
                            setWalkinFirstNameError(
                              lettersNameError(value.trim(), {
                                required: true,
                                ...FORM_LIMITS.personName,
                                label: 'First name',
                              }) || null
                            );
                          }}
                        />
                        {walkinFirstNameError ? (
                          <span className="field-error" role="alert">
                            {walkinFirstNameError}
                          </span>
                        ) : null}
                      </label>
                      <label>
                        Last name
                        <input
                          className={`text-input${walkinLastNameError ? ' input-invalid' : ''}`}
                          value={walkinLastName}
                          maxLength={FORM_LIMITS.personName.max}
                          aria-invalid={Boolean(walkinLastNameError)}
                          onChange={(e) => {
                            const value = clampText(
                              e.target.value.replace(/[^a-zA-Z\s\-']/g, ''),
                              FORM_LIMITS.personName.max
                            );
                            setWalkinLastName(value);
                            setWalkinLastNameError(
                              lettersNameError(value.trim(), {
                                required: true,
                                ...FORM_LIMITS.personName,
                                label: 'Last name',
                              }) || null
                            );
                          }}
                        />
                        {walkinLastNameError ? (
                          <span className="field-error" role="alert">
                            {walkinLastNameError}
                          </span>
                        ) : null}
                      </label>
                      <label>
                        Email
                        <input
                          className={`text-input${walkinEmailError ? ' input-invalid' : ''}`}
                          value={walkinEmail}
                          maxLength={FORM_LIMITS.email.max}
                          aria-invalid={Boolean(walkinEmailError)}
                          onChange={(e) => {
                            const value = clampText(e.target.value, FORM_LIMITS.email.max);
                            setWalkinEmail(value);
                            setWalkinEmailError(
                              !value.trim()
                                ? 'Email is required'
                                : !isValidEmailAddress(value.trim())
                                  ? 'Enter a valid email'
                                  : null
                            );
                          }}
                        />
                        {walkinEmailError ? (
                          <span className="field-error" role="alert">
                            {walkinEmailError}
                          </span>
                        ) : null}
                      </label>
                      <label>
                        Phone
                        <div
                          className={`create-appt-phone h-11 rounded-md border px-2 mt-1 ${
                            walkinPhoneError ? 'input-invalid' : 'border-slate-200'
                          }`}
                        >
                          <PhoneInput
                            international
                            withCountryCallingCode
                            defaultCountry={walkinPhoneCountry}
                            value={walkinPhone || undefined}
                            onCountryChange={(nextCountry) => {
                              if (!nextCountry) return;
                              setWalkinPhoneCountry(nextCountry);
                            }}
                            onChange={(value) => {
                              const next = clampE164ToMaxNationalDigits(value, walkinPhoneCountry) || '';
                              setWalkinPhone(next);
                              setWalkinPhoneError(
                                next
                                  ? validateNationalPhoneLength(next, {
                                      required: true,
                                      country: walkinPhoneCountry,
                                    })
                                  : null
                              );
                            }}
                            onBlur={() =>
                              setWalkinPhoneError(
                                validateNationalPhoneLength(walkinPhone, {
                                  required: true,
                                  country: walkinPhoneCountry,
                                })
                              )
                            }
                            inputComponent={LimitedPhoneInputField}
                            numberInputProps={{
                              className: 'text-sm',
                              required: true,
                              'data-phone-country': walkinPhoneCountry,
                              'aria-invalid': Boolean(walkinPhoneError),
                            }}
                          />
                        </div>
                        <span className="field-error" role="alert">
                          {walkinPhoneError || ''}
                        </span>
                        <CurrencyPhoneMismatchNotice
                          phone={walkinPhone}
                          phoneCountry={walkinPhoneCountry}
                          className="mt-1"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      className="primary-small"
                      disabled={!walkinFormReady}
                      onClick={() => {
                        if (commitWalkinFromForm({ advanceToStep: 2 })) {
                          /* advanced in commit */
                        }
                      }}
                    >
                      Save walk-in & continue
                    </button>
                  </div>
                )}
                </div>
              </article>
            )}

            {/* Step 2 Services | Packages */}
            {state.step === 2 && (
              <article className="pos-slide active pos-slide-services">
                <div className="slide-title">
                  <span className="big-step">3</span>
                  <div>
                    <h2>
                      {state.catalogMode === 'packages'
                        ? 'Which package is the client booking?'
                        : 'What services does the client want?'}
                    </h2>
                    <p>
                      {state.catalogMode === 'packages'
                        ? 'Only packages whose first day has not started yet. Same visit rules as website booking.'
                        : 'Tap to add or remove. Packages and free-form services cannot be mixed.'}
                    </p>
                  </div>
                </div>
                <div className="pos-slide-body pos-slide-body-services">
                <div className="service-tools">
                  <div className="catalog-mode" role="tablist" aria-label="Catalog mode">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={state.catalogMode !== 'packages'}
                      className={`catalog-mode-btn ${state.catalogMode !== 'packages' ? 'active' : ''}`}
                      onClick={() => setCatalogMode('services')}
                    >
                      Services
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={state.catalogMode === 'packages'}
                      className={`catalog-mode-btn ${state.catalogMode === 'packages' ? 'active' : ''}`}
                      onClick={() => setCatalogMode('packages')}
                    >
                      Packages
                    </button>
                  </div>
                  {state.catalogMode !== 'packages' && (
                    <div className="categories" role="tablist" aria-label="Service categories">
                      {['All', ...new Set(POS_DATA.services.map((s) => s.cat))].map((c) => (
                        <button
                          key={c}
                          type="button"
                          role="tab"
                          aria-selected={state.category === c}
                          className={`category ${state.category === c ? 'active' : ''}`}
                          onClick={() => setState((s) => ({ ...s, category: c }))}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  )}
                  <input
                    className="text-input service-search"
                    placeholder={
                      state.catalogMode === 'packages' ? 'Search packages…' : 'Search services…'
                    }
                    value={serviceQuery}
                    onChange={(e) => setServiceQuery(e.target.value)}
                    aria-label={state.catalogMode === 'packages' ? 'Search packages' : 'Search services'}
                  />
                </div>
                <div className="service-grid-scroll">
                  {state.catalogMode === 'packages' ? (
                    <div className="service-grid package-grid">
                      {!branchPackages.length && (
                        <div className="empty-state" style={{ gridColumn: '1 / -1' }}>
                          {serviceQuery.trim()
                            ? 'No packages match your search.'
                            : 'There is no current package available. POS only lists packages before their first day starts — switch to Services or create an upcoming offer.'}
                        </div>
                      )}
                      {branchPackages.map((pkg) => {
                        const selected = state.offer === pkg.id;
                        const days = Math.max(1, Number(pkg.totalDays) || 1);
                        const range = formatOfferDateRangeLabel(pkg.startsAt, pkg.endsAt);
                        const price =
                          pkg.pricing?.total != null
                            ? fmt(Number(pkg.pricing.total))
                            : pkg.pricing?.discounted != null
                              ? fmt(Number(pkg.pricing.discounted))
                              : null;
                        const svcCount = pkg.services?.length || 0;
                        return (
                          <button
                            key={pkg.id}
                            type="button"
                            className={`service-card package-card ${selected ? 'selected' : ''}`}
                            aria-pressed={selected}
                            onClick={() => selectPackage(pkg.id)}
                          >
                            <div>
                              <b>{pkg.name}</b>
                              <small>
                                {days > 1 ? `${days} visits` : '1 visit'} · {svcCount} service
                                {svcCount === 1 ? '' : 's'}
                                {range ? ` · ${range}` : ''}
                              </small>
                              {pkg.desc ? <small className="package-desc">{pkg.desc}</small> : null}
                            </div>
                            <strong>{price || (pkg.value ? `${pkg.value}% off` : 'Package')}</strong>
                            <span className="service-mark" aria-hidden>
                              {selected ? '✓' : '+'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="service-grid">
                      {!filteredServices.length && (
                        <div className="empty-state" style={{ gridColumn: '1 / -1' }}>
                          No services found. Demo catalog should appear automatically — refresh the page.
                        </div>
                      )}
                      {filteredServices.map((s) => {
                        const selected = selectableServiceLines.some((l) => l.serviceId === s.id);
                        const inactive = s.isActive === false;
                        const noPro = s.hasPro === false;
                        const disabled = inactive || noPro;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            className={`service-card ${selected ? 'selected' : ''} ${
                              disabled ? 'disabled' : ''
                            }`}
                            aria-pressed={selected}
                            aria-disabled={disabled}
                            disabled={disabled}
                            title={
                              inactive
                                ? 'Inactive service — enable it on the Services page to book'
                                : noPro
                                  ? 'No professional assigned — assign this service on Professionals'
                                  : undefined
                            }
                            onClick={() => {
                              if (disabled) return;
                              setState((prev) => {
                                const base = prev.isDurationSplit ? clearDurationSplit(prev) : prev;
                                const i = base.lines.findIndex((l) => l.serviceId === s.id);
                                const lines =
                                  i >= 0
                                    ? base.lines.filter((_, idx) => idx !== i)
                                    : [
                                        ...base.lines,
                                        {
                                          serviceId: s.id,
                                          proId: null,
                                          preferenceMode: null,
                                          preferredProId: null,
                                          scheduledTime: null,
                                        },
                                      ];
                                const nextMode =
                                  lines.length >= 2 && base.serviceSchedulingMode === 'per_service'
                                    ? 'per_service'
                                    : 'continuous';
                                return {
                                  ...base,
                                  catalogMode: 'services',
                                  offer: 'none',
                                  isDurationSplit: false,
                                  serviceSchedulingMode: nextMode,
                                  packageVisits: [],
                                  activePackageDay: 1,
                                  packageVisitDates: {},
                                  lines: clearLineScheduledTimes(clearProAssignments(lines)),
                                  time: null,
                                };
                              });
                              setSlotFocusLineIndex(0);
                            }}
                          >
                            <div>
                              <b>{s.name}</b>
                              <small>
                                {s.cat} · {s.duration} min
                              </small>
                              {disabled ? (
                                <span className="service-tags">
                                  {inactive ? (
                                    <span className="service-tag inactive">Inactive</span>
                                  ) : null}
                                  {noPro ? (
                                    <span className="service-tag no-pro">No Pro Assigned</span>
                                  ) : null}
                                </span>
                              ) : null}
                            </div>
                            <strong>{fmt(s.price)}</strong>
                            <span className="service-mark" aria-hidden>
                              {disabled ? '—' : selected ? '✓' : '+'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                </div>
              </article>
            )}

            {/* Step 3 Date & Time — Together / By service / Multi-visit (website parity) */}
            {state.step === 3 && (
              <article className="pos-slide active pos-slide-datetime">
                <div className="slide-title">
                  <span className="big-step">4</span>
                  <div>
                    <h2>
                      {isMultiVisit && packageTotalDays > 1
                        ? `When should visit ${state.activePackageDay || 1} start?`
                        : isPerService
                          ? 'When should each service start?'
                          : 'When should the visit start?'}
                    </h2>
                    <p>
                      {isMultiVisit && packageTotalDays > 1
                        ? state.isDurationSplit
                          ? 'Multi-visit: services are split across days. Each visit needs its own date and time, later visits after earlier ones.'
                          : 'Multi-visit: each visit needs its own date and time, later visits after earlier ones, all inside the offer window.'
                        : isPerService
                          ? 'By service: pick a start time for each service on this date — gaps allowed, overlaps blocked.'
                          : 'Together: services run one after another from this start time — same as Appointments.'}
                    </p>
                  </div>
                </div>
                <div className="pos-slide-body">
                {(showSchedulingModeToggle || showMultiVisitOption) && (
                  <div className="schedule-mode" role="group" aria-label="Scheduling mode">
                    {showSchedulingModeToggle ? (
                      <>
                        <button
                          type="button"
                          className={`choice-btn compact ${!isPerService ? 'active' : ''}`}
                          onClick={() => {
                            setState((s) => setServiceSchedulingMode(s, 'continuous'));
                            setSlotFocusLineIndex(0);
                          }}
                        >
                          Together
                        </button>
                        <button
                          type="button"
                          className={`choice-btn compact ${isPerService ? 'active' : ''}`}
                          onClick={() => {
                            setState((s) => setServiceSchedulingMode(s, 'per_service'));
                            setSlotFocusLineIndex(0);
                          }}
                        >
                          By service
                        </button>
                      </>
                    ) : null}
                    {showMultiVisitOption ? (
                      <button
                        type="button"
                        className="choice-btn compact"
                        onClick={() => {
                          openDurationSplitPlanner(state.lines, {
                            date: activeVisitDateIso || state.dateValue,
                            totalDays: 2,
                          });
                        }}
                      >
                        Multi-visit
                      </button>
                    ) : null}
                  </div>
                )}
                {isMultiVisit && packageTotalDays > 1 && (
                  <div className="package-day-tabs" role="tablist" aria-label="Visit days">
                    {(state.packageVisits?.length
                      ? state.packageVisits
                      : Array.from({ length: packageTotalDays }, (_, i) => ({
                          dayNumber: i + 1,
                          date: '',
                          time: null as string | null,
                          lines: [],
                        }))
                    ).map((v) => {
                      const done = Boolean(v.date && v.time);
                      const active = (state.activePackageDay || 1) === v.dayNumber;
                      return (
                        <button
                          key={v.dayNumber}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`package-day-tab ${active ? 'active' : ''} ${done ? 'done' : ''}`}
                          onClick={() => goPackageDay(v.dayNumber)}
                        >
                          Visit {v.dayNumber}
                          <small>{done ? `${v.date} · ${v.time}` : 'Date & time'}</small>
                        </button>
                      );
                    })}
                  </div>
                )}
                <h3 className="mini-title">
                  {isMultiVisit && packageTotalDays > 1
                    ? `Visit ${state.activePackageDay || 1} date`
                    : 'Date'}
                </h3>
                <div className="date-row">
                  {quickDates.map((d) => {
                    const activeDay = state.activePackageDay || 1;
                    const multiVisits = isMultiVisit
                      ? persistActivePackageVisit(state).packageVisits || []
                      : [];
                    const visitLines = isMultiVisit
                      ? multiVisits.find((v) => v.dayNumber === activeDay)?.lines || state.lines
                      : state.lines;
                    const visitMins = linesDurationMinutes(visitLines);
                    const minDate = isMultiVisit
                      ? packageVisitMinDate(multiVisits, activeDay, selectedPackage)
                      : todayIsoLocalNow();
                    const maxDate = isMultiVisit
                      ? packageVisitMaxDate(multiVisits, activeDay, selectedPackage)
                      : selectedPackage?.endsAt
                        ? String(selectedPackage.endsAt).slice(0, 10)
                        : null;
                    const dayCap = getDayOpenCapacity(salonBusinessHours, d.value);
                    const closedDay = dayCap.isClosed;
                    const tooShortOpen =
                      !closedDay && visitMins > 0 && dayCap.availableMinutes < visitMins;
                    const beforeMin = Boolean(minDate && d.value < minDate);
                    const afterMax = Boolean(maxDate && d.value > maxDate);
                    const outsideOffer = Boolean(
                      selectedPackage &&
                        !isDateWithinOfferWindow(
                          d.value,
                          selectedPackage.startsAt,
                          selectedPackage.endsAt
                        )
                    );
                    const blocked = Boolean(
                      closedDay || tooShortOpen || beforeMin || afterMax || outsideOffer
                    );
                    const blockTitle = closedDay
                      ? `Salon closed (${dayCap.label})`
                      : tooShortOpen
                        ? `Open hours (${formatMinutesAsDuration(dayCap.availableMinutes)}) are shorter than this visit (${formatMinutesAsDuration(visitMins)})`
                        : beforeMin
                          ? activeDay > 1
                            ? `Visit ${activeDay} must be after the previous visit`
                            : 'Cannot select a past date'
                          : afterMax || outsideOffer
                            ? selectedPackage
                              ? 'Outside package validity window'
                              : 'Date is outside the allowed range'
                            : undefined;
                    return (
                      <button
                        key={d.value}
                        type="button"
                        disabled={blocked}
                        title={blockTitle}
                        className={`date-btn ${
                          (state.dateValue || state.date) === d.value || state.date === d.label
                            ? 'active'
                            : ''
                        }`}
                        onClick={() => {
                          if (isMultiVisit) {
                            setState((s) =>
                              setPackageVisitDate(
                                { ...s, activePackageDay: activeDay },
                                activeDay,
                                d.value
                              )
                            );
                          } else {
                            setState((s) => ({
                              ...s,
                              date: d.label,
                              dateValue: d.value,
                              lines: clearLineScheduledTimes(clearProAssignments(s.lines)),
                              time: null,
                            }));
                            setSlotFocusLineIndex(0);
                          }
                        }}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                  <label
                    className={`custom-date${otherDateActive ? ' active' : ''}`}
                    title={otherDateActive ? `Selected: ${activeVisitDateIso}` : 'Pick another date'}
                  >
                    {otherDateActive ? 'Selected date' : 'Other date'}
                    <input
                      type="date"
                      min={
                        isMultiVisit
                          ? packageVisitMinDate(
                              persistActivePackageVisit(state).packageVisits || [],
                              state.activePackageDay || 1,
                              selectedPackage
                            )
                          : todayIsoLocalNow()
                      }
                      max={
                        isMultiVisit
                          ? packageVisitMaxDate(
                              persistActivePackageVisit(state).packageVisits || [],
                              state.activePackageDay || 1,
                              selectedPackage
                            ) || undefined
                          : selectedPackage?.endsAt
                            ? String(selectedPackage.endsAt).slice(0, 10)
                            : undefined
                      }
                      value={
                        /^\d{4}-\d{2}-\d{2}$/.test(state.dateValue || '')
                          ? state.dateValue
                          : /^\d{4}-\d{2}-\d{2}$/.test(activeVisitDateIso || '')
                            ? activeVisitDateIso
                            : ''
                      }
                      onChange={(e) => {
                        if (!e.target.value) return;
                        const value = e.target.value;
                        const activeDay = state.activePackageDay || 1;
                        const multiVisits = isMultiVisit
                          ? persistActivePackageVisit(state).packageVisits || []
                          : [];
                        const visitLines = isMultiVisit
                          ? multiVisits.find((v) => v.dayNumber === activeDay)?.lines || state.lines
                          : state.lines;
                        const visitMins = linesDurationMinutes(visitLines);
                        const dayCap = getDayOpenCapacity(salonBusinessHours, value);
                        if (dayCap.isClosed) {
                          toast(`Salon is closed on ${value} (${dayCap.label}).`);
                          return;
                        }
                        if (visitMins > 0 && dayCap.availableMinutes < visitMins) {
                          toast(
                            `${value} is only open ${formatMinutesAsDuration(dayCap.availableMinutes)}, but this visit needs ${formatMinutesAsDuration(visitMins)}. Pick another day.`
                          );
                          return;
                        }
                        if (isMultiVisit) {
                          const minDate = packageVisitMinDate(multiVisits, activeDay, selectedPackage);
                          const maxDate = packageVisitMaxDate(multiVisits, activeDay, selectedPackage);
                          if (
                            selectedPackage &&
                            !isDateWithinOfferWindow(
                              value,
                              selectedPackage.startsAt,
                              selectedPackage.endsAt
                            )
                          ) {
                            toast('Date must fall within the package validity window');
                            return;
                          }
                          if (minDate && value < minDate) {
                            toast(
                              activeDay > 1
                                ? `Visit ${activeDay} must be after visit ${activeDay - 1}`
                                : 'Date cannot be in the past'
                            );
                            return;
                          }
                          if (maxDate && value > maxDate) {
                            toast('Date must fall within the package validity window');
                            return;
                          }
                          setState((s) => setPackageVisitDate(s, activeDay, value));
                          return;
                        }
                        if (value < todayIsoLocalNow()) {
                          toast('Date cannot be in the past');
                          return;
                        }
                        setState((s) => ({
                          ...s,
                          dateValue: value,
                          date: value,
                          lines: clearLineScheduledTimes(clearProAssignments(s.lines)),
                          time: null,
                        }));
                        setSlotFocusLineIndex(0);
                      }}
                    />
                  </label>
                </div>
                {dayIsClosed && (
                  <div className="warning" role="alert">
                    Salon is closed on {activeVisitDateIso}
                    {dayCapacity ? ` (${dayCapacity.label})` : ''}. Choose another date.
                  </div>
                )}
                {exceedsDayHours && dayCapacity && (
                  <div className="warning" role="alert">
                    This visit needs {formatMinutesAsDuration(visitDurationMinutes)}, but{' '}
                    {dayCapacity.label} is only open {formatMinutesAsDuration(dayCapacity.availableMinutes)} (
                    {dayCapacity.rangeLabel}).
                    {state.catalogMode === 'services' ? (
                      <div className="split-cta">
                        <button
                          type="button"
                          className="primary-btn"
                          onClick={() => {
                            const persisted = state.isDurationSplit
                              ? persistActivePackageVisit(state)
                              : state;
                            const allLines =
                              persisted.packageVisits?.length > 0
                                ? persisted.packageVisits.flatMap((v) => v.lines)
                                : persisted.lines;
                            openDurationSplitPlanner(allLines, {
                              date: activeVisitDateIso,
                              totalDays: Math.max(
                                2,
                                persisted.packageVisits?.length || 2
                              ),
                            });
                          }}
                        >
                          {state.isDurationSplit ? 'Rebalance days' : 'Split across days'}
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}
                {!isPerService &&
                  !exceedsDayHours &&
                  !dayIsClosed &&
                  state.time &&
                  !visitFitsDayOpenWindow(state) &&
                  dayCapacity && (
                    <div className="warning" role="alert">
                      This start time ({state.time}) plus {formatMinutesAsDuration(visitDurationMinutes)} runs
                      past closing ({dayCapacity.rangeLabel}). Choose an earlier start.
                    </div>
                  )}
                {!isPerService &&
                  !dayIsClosed &&
                  state.time &&
                  activeVisitDateIso &&
                  !isStartTimeStillBookable(activeVisitDateIso, state.time) && (
                    <div className="warning" role="alert">
                      {state.time} has already passed for {activeVisitDateIso}. Choose a later start
                      time (at least {POS_SAME_DAY_LEAD_MINUTES} minutes from now) or another date.
                    </div>
                  )}
                {customerTimeConflict && activeVisitDateIso && (
                  <PosCustomerBusyCallout
                    dateIso={customerTimeConflict.date || activeVisitDateIso}
                    intervals={[
                      {
                        appointmentId: customerTimeConflict.appointmentId,
                        referenceId: customerTimeConflict.referenceId,
                        salonId: null,
                        salonName: customerTimeConflict.salonName || null,
                        start: customerTimeConflict.start || '',
                        end: customerTimeConflict.end || '',
                      },
                    ]}
                    variant="selected"
                  />
                )}
                {!customerTimeConflict &&
                  customerBusyIntervals.length > 0 &&
                  state.step === 3 &&
                  activeVisitDateIso &&
                  !noFeasibleFromCustomerBusy && (
                    <PosCustomerBusyCallout
                      dateIso={activeVisitDateIso}
                      intervals={customerBusyIntervals}
                      variant="banner"
                    />
                  )}
                {isPerService ? (
                  <>
                    <h3 className="mini-title">Services</h3>
                    <div className="package-day-tabs" role="tablist" aria-label="Services to time">
                      {state.lines.map((line, idx) => {
                        const svc = POS_DATA.services.find((x) => x.id === line.serviceId);
                        const active = slotFocusLineIndex === idx;
                        const done = Boolean(line.scheduledTime);
                        return (
                          <button
                            key={`${line.serviceId}-${idx}`}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            className={`package-day-tab ${active ? 'active' : ''} ${done ? 'done' : ''}`}
                            onClick={() => setSlotFocusLineIndex(idx)}
                          >
                            {svc?.name || 'Service'}
                            <small>{done ? line.scheduledTime : 'Pick time'}</small>
                          </button>
                        );
                      })}
                    </div>
                    <h3 className="mini-title">
                      Start time ·{' '}
                      {POS_DATA.services.find(
                        (x) => x.id === state.lines[slotFocusLineIndex]?.serviceId
                      )?.name || 'service'}
                    </h3>
                    <div className="slots">
                      {dayIsClosed || exceedsDayHours ? (
                        <div className="empty-state">No bookable times for this date.</div>
                      ) : (
                        datetimeCandidateSlots
                          .filter(
                            (slot) =>
                              slotFeasibleForService(state, slotFocusLineIndex, slot) &&
                              !slotBlockedByCustomerBusy(slot, activeVisitSpanMinutes)
                          )
                          .map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              className={`slot ${
                                state.lines[slotFocusLineIndex]?.scheduledTime === slot
                                  ? 'active'
                                  : ''
                              }`}
                              onClick={() => {
                                const focusIdx = slotFocusLineIndex;
                                setState((s) => {
                                  const next = setLineScheduledTime(s, focusIdx, slot);
                                  window.setTimeout(() => {
                                    if (validatePerServiceSchedule(next).ok) {
                                      autoNext(3, 260);
                                      return;
                                    }
                                    const nextUnset = next.lines.findIndex(
                                      (l, i) => i !== focusIdx && !l.scheduledTime
                                    );
                                    if (nextUnset >= 0) setSlotFocusLineIndex(nextUnset);
                                  }, 180);
                                  return next;
                                });
                              }}
                            >
                              <b>{slot}</b>
                              <small>Available</small>
                            </button>
                          ))
                      )}
                      {noFeasibleStartMessage &&
                        (noFeasibleFromCustomerBusy && activeVisitDateIso ? (
                          <PosCustomerBusyCallout
                            dateIso={activeVisitDateIso}
                            intervals={customerBusyIntervals}
                            variant="full"
                          />
                        ) : (
                          <div className="empty-state">{noFeasibleStartMessage}</div>
                        ))}
                    </div>
                    <div className="insight-card">
                      {!state.lines.length ? (
                        'Add services first to calculate visit time.'
                      ) : !state.lines.every((l) => l.scheduledTime) ? (
                        <>
                          <b>
                            {state.lines.filter((l) => l.scheduledTime).length}/
                            {state.lines.length} services timed
                          </b>
                          <span>Select each service above, then pick a non-overlapping start.</span>
                        </>
                      ) : (
                        <>
                          <b>
                            {selectedDate(state)} · By service
                          </b>
                          <span>
                            {state.lines
                              .map((l) => {
                                const svc = POS_DATA.services.find((x) => x.id === l.serviceId);
                                return `${svc?.name || 'Service'} ${l.scheduledTime}`;
                              })
                              .join(' · ')}
                          </span>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <h3 className="mini-title">
                      {isMultiVisit && packageTotalDays > 1
                        ? `Visit ${state.activePackageDay || 1} start time`
                        : 'Start time'}
                    </h3>
                    <div className="slots">
                      {dayIsClosed || exceedsDayHours ? (
                        <div className="empty-state">No bookable times for this date.</div>
                      ) : (
                        datetimeCandidateSlots
                          .filter(
                            (slot) =>
                              slotFeasible(state, slot) &&
                              !slotBlockedByCustomerBusy(slot, visitDurationMinutes)
                          )
                          .map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              className={`slot ${state.time === slot ? 'active' : ''}`}
                              onClick={() => {
                                if (isMultiVisit) {
                                  const day = state.activePackageDay || 1;
                                  setState((s) => {
                                    const next = setPackageVisitTime(s, day, slot);
                                    window.setTimeout(() => {
                                      if (validatePackageSchedule(next).ok) autoNext(3, 260);
                                      else if (day < packageTotalDays) goPackageDay(day + 1);
                                    }, 180);
                                    return next;
                                  });
                                } else {
                                  setState((s) => ({
                                    ...s,
                                    time: slot,
                                    lines: clearProAssignments(s.lines),
                                  }));
                                  autoNext(3, 260);
                                }
                              }}
                            >
                              <b>{slot}</b>
                              <small>Available</small>
                            </button>
                          ))
                      )}
                      {noFeasibleStartMessage &&
                        (noFeasibleFromCustomerBusy && activeVisitDateIso ? (
                          <PosCustomerBusyCallout
                            dateIso={activeVisitDateIso}
                            intervals={customerBusyIntervals}
                            variant="full"
                          />
                        ) : (
                          <div className="empty-state">{noFeasibleStartMessage}</div>
                        ))}
                    </div>
                    <div className="insight-card">
                      {!state.lines.length ? (
                        'Add services first to calculate visit time.'
                      ) : !state.time ? (
                        <>
                          <b>{state.lines.length} services selected</b>
                          <span>Choose a start time to check professional availability.</span>
                        </>
                      ) : (
                        <>
                          <b>
                            {selectedDate(state)} · starts {state.time}
                          </b>
                          <span>
                            {`Estimated finish ${clock(
                              mins(state.time!) +
                                state.lines.reduce(
                                  (a, l) =>
                                    a +
                                    (POS_DATA.services.find((s) => s.id === l.serviceId)
                                      ?.duration || 0),
                                  0
                                )
                            )} · services run one after another.`}
                          </span>
                        </>
                      )}
                    </div>
                  </>
                )}
                </div>
              </article>
            )}

            {/* Step 4 Professionals — only pros free at the selected service window */}
            {state.step === 4 && (
              <article className="pos-slide active pos-slide-pros">
                <div className="slide-title">
                  <span className="big-step">5</span>
                  <div>
                    <h2>
                      {isMultiVisit && packageTotalDays > 1
                        ? `Assign professionals · visit ${state.activePackageDay || 1}`
                        : 'Assign professionals'}
                    </h2>
                    <p>
                      {isMultiVisit && packageTotalDays > 1
                        ? 'Same as website: each visit has its own services and available pros for that date/time.'
                        : isPerService
                          ? 'Only professionals free at each service’s own start time are listed.'
                          : 'Only professionals free at this visit time are listed. If someone is missing, go back and pick another start time.'}
                    </p>
                  </div>
                </div>
                <div className="pos-slide-body">
                {isMultiVisit && packageTotalDays > 1 && (
                  <div className="package-day-tabs" role="tablist" aria-label="Visit professionals">
                    {state.packageVisits.map((v) => {
                      const done = v.lines.length > 0 && v.lines.every((l) => !!l.proId);
                      const active = (state.activePackageDay || 1) === v.dayNumber;
                      return (
                        <button
                          key={v.dayNumber}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`package-day-tab ${active ? 'active' : ''} ${done ? 'done' : ''}`}
                          onClick={() => goPackageDay(v.dayNumber)}
                        >
                          Visit {v.dayNumber}
                          <small>
                            {v.date && v.time ? `${v.date} · ${v.time}` : 'Schedule first'}
                            {done ? ' · assigned' : ''}
                          </small>
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="smartbar">
                  <div>
                    <strong>Smart assignment</strong>
                    <span>
                      {(() => {
                        const timed = isPerService
                          ? state.lines.every((l) => l.scheduledTime)
                          : Boolean(state.time);
                        if (!state.lines.length || !timed) return 'Availability will appear here.';
                        let count = 0;
                        state.lines.forEach((l, i) => {
                          count += eligiblePros(state, l.serviceId).filter((p) =>
                            isAvailable(state, p.id, i)
                          ).length;
                        });
                        const visitPrefix =
                          isMultiVisit && packageTotalDays > 1
                            ? `Visit ${state.activePackageDay || 1} · `
                            : '';
                        const timeLabel = isPerService ? 'By service' : state.time;
                        return `${visitPrefix}${selectedDate(state)} · ${timeLabel} · ${count} available for this slot.`;
                      })()}
                    </span>
                  </div>
                  <button type="button" className="primary-small" onClick={autoAssign}>
                    Assign best available
                    {isMultiVisit && packageTotalDays > 1
                      ? ` (visit ${state.activePackageDay || 1})`
                      : ''}
                  </button>
                </div>
                <div className="service-lines">
                  {!state.lines.length ? (
                    <div className="empty-state">Add services first.</div>
                  ) : isPerService && !state.lines.every((l) => l.scheduledTime) ? (
                    <div className="empty-state">Choose a start time for every service first.</div>
                  ) : !isPerService && !state.time ? (
                    <div className="empty-state">Choose date and start time first.</div>
                  ) : (
                    state.lines.map((l, i) => {
                      const svc = POS_DATA.services.find((x) => x.id === l.serviceId);
                      if (!svc) {
                        return (
                          <div key={`${l.serviceId}-${i}`} className="service-line">
                            <div className="warning">
                              A selected service is not in this branch catalog. Change branch again or
                              re-select services.
                            </div>
                          </div>
                        );
                      }
                      const w = lineWindow(state, i);
                      const qualified = eligiblePros(state, l.serviceId);
                      const avail = qualified.filter((p) => isAvailable(state, p.id, i));
                      return (
                        <div key={`${l.serviceId}-${i}`} className="service-line">
                          <div className="line-top">
                            <div>
                              <b>
                                {i + 1}. {svc.name}
                              </b>
                              <small>
                                {clock(w.start)}–{clock(w.end)} · {svc.duration} min
                                {l.preferredProId
                                  ? ` · ★ ${POS_DATA.staff.find((p) => p.id === l.preferredProId)?.name} ${
                                      l.preferenceMode || 'preferred'
                                    }`
                                  : ''}
                              </small>
                            </div>
                            <strong>{fmt(svc.price)}</strong>
                          </div>
                          <div className="pro-row">
                            {qualified.length === 0 && (
                              <span className="warning">No qualified professional at this branch.</span>
                            )}
                            {qualified.length > 0 && avail.length === 0 && (
                              <span className="warning">
                                {dayCapacity &&
                                !dayCapacity.isClosed &&
                                w.end > timeToMinutes(dayCapacity.close)
                                  ? `This service runs ${clock(w.start)}–${clock(w.end)}, past closing (${dayCapacity.rangeLabel}). Choose an earlier visit start.`
                                  : `No one is free for this service at ${clock(w.start)}. Go back and choose another start time.`}
                              </span>
                            )}
                            {avail.map((p) => {
                              const selected = l.proId === p.id;
                              const isPref = l.preferredProId === p.id;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  className={`pro ${selected ? 'active' : ''} ${isPref ? 'preferred-pro' : ''}`}
                                  onClick={() => {
                                    if (
                                      l.preferenceMode === 'required' &&
                                      l.preferredProId &&
                                      l.preferredProId !== p.id
                                    ) {
                                      const locked = POS_DATA.staff.find((x) => x.id === l.preferredProId);
                                      toast(
                                        `${locked?.name || 'That professional'} is Required. Switch to Preferred first, or go back to change the time.`
                                      );
                                      return;
                                    }
                                    setState((s) => {
                                      const lines = s.lines.map((line, idx) => {
                                        if (idx !== i) return line;
                                        const keepPref =
                                          line.preferredProId === p.id && line.preferenceMode
                                            ? line.preferenceMode
                                            : line.preferredProId && line.preferredProId !== p.id
                                              ? null
                                              : line.preferenceMode || 'preferred';
                                        return {
                                          ...line,
                                          proId: p.id,
                                          preferredProId: p.id,
                                          preferenceMode: keepPref || 'preferred',
                                        };
                                      });
                                      const nextState = persistActivePackageVisit({ ...s, lines });
                                      if (stepValid(nextState, 4)) autoNext(4, 320);
                                      else if (
                                        usesMultiVisitSchedule(nextState) &&
                                        (nextState.packageVisits?.length || 0) > 1 &&
                                        lines.every((ln) => ln.proId)
                                      ) {
                                        advanceToNextIncompleteProfessionalVisit(
                                          nextState,
                                          nextState.activePackageDay || 1
                                        );
                                      }
                                      return nextState;
                                    });
                                  }}
                                >
                                  <PosAvatar
                                    name={p.name}
                                    imageUrl={p.imageUrl}
                                    className="avatar mini"
                                    fallback={p.name[0]}
                                  />
                                  <span>
                                    <b>
                                      {isPref ? '★ ' : ''}
                                      {p.name}
                                    </b>
                                    <small>
                                      {selected && l.preferenceMode
                                        ? `${l.preferenceMode === 'required' ? 'Required' : 'Preferred'} · `
                                        : ''}
                                      Available
                                    </small>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          {l.proId && avail.some((p) => p.id === l.proId) && (
                            <div className="preference-mode inline-pref" style={{ marginTop: 8 }}>
                              <span>Client preference for {POS_DATA.staff.find((x) => x.id === l.proId)?.name}</span>
                              <button
                                type="button"
                                className={l.preferenceMode === 'required' ? 'active' : ''}
                                onClick={() =>
                                  setState((s) =>
                                    persistActivePackageVisit({
                                      ...s,
                                      lines: s.lines.map((line, idx) =>
                                        idx === i
                                          ? {
                                              ...line,
                                              preferredProId: line.proId,
                                              preferenceMode: 'required',
                                            }
                                          : line
                                      ),
                                    })
                                  )
                                }
                              >
                                <b>Required</b>
                                <small>Keep this pro — change time, don&apos;t substitute</small>
                              </button>
                              <button
                                type="button"
                                className={
                                  l.preferenceMode === 'preferred' || !l.preferenceMode ? 'active' : ''
                                }
                                onClick={() =>
                                  setState((s) =>
                                    persistActivePackageVisit({
                                      ...s,
                                      lines: s.lines.map((line, idx) =>
                                        idx === i
                                          ? {
                                              ...line,
                                              preferredProId: line.proId,
                                              preferenceMode: 'preferred',
                                            }
                                          : line
                                      ),
                                    })
                                  )
                                }
                              >
                                <b>Preferred</b>
                                <small>Prefer this pro; others OK if needed</small>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
                </div>
              </article>
            )}

            {/* Step 5 Benefits — disabled; Payment is now step 6 (index 5)
            {state.step === 5 && (
              <article className="pos-slide active">
                <div className="slide-title">
                  <span className="big-step">6</span>
                  <div>
                    <h2>Benefits and adjustments</h2>
                    <p>Same offers as Appointments when the branch catalog is live. Voucher and tip are optional.</p>
                  </div>
                </div>
                <div className="benefit-grid">
                  {(POS_DATA.offers.some((o) => o.id === 'none')
                    ? POS_DATA.offers
                    : [{ id: 'none', name: 'No offer', desc: 'Standard pricing', type: 'none' as const, value: 0 }, ...POS_DATA.offers]
                  ).map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      className={`benefit ${state.offer === o.id ? 'active' : ''}`}
                      onClick={() => setState((s) => ({ ...s, offer: o.id }))}
                    >
                      <b>{o.name}</b>
                      <span>{o.desc}</span>
                    </button>
                  ))}
                </div>
                <div className="field-grid checkout-fields">
                  <label>
                    Gift voucher value
                    <input
                      className="text-input"
                      type="number"
                      min={0}
                      value={state.voucher}
                      onChange={(e) =>
                        setState((s) => ({
                          ...s,
                          voucher: Math.max(0, +e.target.value || 0),
                        }))
                      }
                    />
                  </label>
                  <label>
                    Tip
                    <input
                      className="text-input"
                      type="number"
                      min={0}
                      value={state.tip}
                      onChange={(e) =>
                        setState((s) => ({
                          ...s,
                          tip: Math.max(0, +e.target.value || 0),
                        }))
                      }
                    />
                  </label>
                  <label>
                    Referral / campaign
                    <input
                      className="text-input"
                      placeholder="Optional"
                      value={state.referral}
                      onChange={(e) => setState((s) => ({ ...s, referral: e.target.value }))}
                    />
                  </label>
                  <label>
                    Booking notes
                    <input
                      className="text-input"
                      placeholder="Optional"
                      value={state.notes}
                      onChange={(e) => setState((s) => ({ ...s, notes: e.target.value }))}
                    />
                  </label>
                </div>
              </article>
            )}
            */}

            {/* Step 6 Payment (wizard index 5 — Benefits omitted) */}
            {state.step === 5 && (
              <article className="pos-slide active pos-slide-payment">
                <div className="slide-title">
                  <span className="big-step">6</span>
                  <div>
                    <h2>Review and complete</h2>
                    <p>
                      Cash or Card only. Pay now marks the appointment paid (counts in revenue). Pay after leaves it
                      unpaid until collected in Appointments.
                    </p>
                  </div>
                </div>
                <div className="pos-slide-body">
                {!selectedPackage && (
                  <>
                    <h3 className="mini-title">Promo offer</h3>
                    <div className="benefit-grid">
                      <button
                        type="button"
                        className={`benefit ${!state.offer || state.offer === 'none' ? 'active' : ''}`}
                        onClick={() => setState((s) => ({ ...s, offer: 'none' }))}
                      >
                        <b>No offer</b>
                        <span>Standard pricing</span>
                      </button>
                      {promoOffers.map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          className={`benefit ${state.offer === o.id ? 'active' : ''}`}
                          onClick={() => setState((s) => ({ ...s, offer: o.id }))}
                        >
                          <b>{o.name}</b>
                          <span>
                            {o.type === 'percent' ? `${o.value}% off` : o.desc || 'Promo'}
                          </span>
                        </button>
                      ))}
                    </div>
                    {!promoOffers.length && (
                      <p className="text-xs text-slate-500 mt-1 mb-2">
                        No percent promos for this branch (packages are selected on Services).
                      </p>
                    )}
                  </>
                )}

                <div className="pay-tabs">
                  {(selectedPackage?.paymentMethods === 'card'
                    ? (['Card'] as const)
                    : selectedPackage?.paymentMethods === 'cash'
                      ? (['Cash'] as const)
                      : (['Cash', 'Card'] as const)
                  ).map((x) => (
                    <button
                      key={x}
                      type="button"
                      className={`pay-tab ${state.payment === x ? 'active' : ''}`}
                      onClick={() => setState((s) => ({ ...s, payment: x }))}
                    >
                      {x}
                    </button>
                  ))}
                </div>
                {selectedPackage?.paymentMethods && selectedPackage.paymentMethods !== 'both' && (
                  <p className="text-xs text-slate-500 mt-1 mb-2">
                    This package only allows {selectedPackage.paymentMethods === 'card' ? 'Card' : 'Cash'}.
                  </p>
                )}
                <div className="payment-options">
                  {paymentTreatments.map((x) => (
                    <button
                      key={x}
                      type="button"
                      className={`choice-btn ${state.paymentTreatment === x ? 'active' : ''}`}
                      onClick={() => setState((s) => ({ ...s, paymentTreatment: x }))}
                    >
                      {x === 'Pay now' ? 'Pay now (mark paid)' : 'Pay after service (leave unpaid)'}
                    </button>
                  ))}
                </div>

                <div className="field-grid checkout-fields" style={{ gridTemplateColumns: 'auto 1fr' }}>
                  <label>
                    Discount type
                    <div className="pay-tabs" style={{ marginTop: 6 }}>
                      <button
                        type="button"
                        className={`pay-tab ${state.manualDiscountMode === 'percent' ? 'active' : ''}`}
                        onClick={() =>
                          setState((s) => ({ ...s, manualDiscountMode: 'percent' }))
                        }
                      >
                        %
                      </button>
                      <button
                        type="button"
                        className={`pay-tab ${state.manualDiscountMode === 'fixed' ? 'active' : ''}`}
                        onClick={() => setState((s) => ({ ...s, manualDiscountMode: 'fixed' }))}
                      >
                        $
                      </button>
                    </div>
                  </label>
                  <label>
                    Manual discount
                    <input
                      className="text-input"
                      type="number"
                      min={0}
                      max={state.manualDiscountMode === 'percent' ? 100 : undefined}
                      step={state.manualDiscountMode === 'percent' ? 1 : 0.01}
                      placeholder={
                        state.manualDiscountMode === 'percent' ? 'e.g. 5' : 'e.g. 500'
                      }
                      value={state.manualDiscountValue || ''}
                      onChange={(e) =>
                        setState((s) => ({
                          ...s,
                          manualDiscountValue: Math.max(0, +e.target.value || 0),
                        }))
                      }
                    />
                    <small className="text-xs text-slate-500">
                      {state.manualDiscountMode === 'percent'
                        ? 'Percent off the subtotal (0–100).'
                        : 'Fixed amount off the subtotal.'}
                    </small>
                  </label>
                </div>

                <div className="final-review">
                  <div className="review-card">
                    <div>
                      <span>Client</span>
                      <b>{clientName}</b>
                    </div>
                    <div>
                      <span>Visit</span>
                      <b>
                        {isMultiVisit && packageTotalDays > 1
                          ? persistActivePackageVisit(state)
                              .packageVisits.map(
                                (v) =>
                                  `V${v.dayNumber}: ${v.date || '—'} ${v.time || ''}`.trim()
                              )
                              .join(' · ')
                          : isPerService
                            ? `${selectedDate(state)} · ${
                                state.lines.every((l) => l.scheduledTime)
                                  ? state.lines
                                      .map((l) => {
                                        const svc = POS_DATA.services.find(
                                          (x) => x.id === l.serviceId
                                        );
                                        return `${svc?.name || 'Service'} ${l.scheduledTime}`;
                                      })
                                      .join(', ')
                                  : 'By service times pending'
                              }`
                            : `${selectedDate(state)} · ${state.time || 'Time not set'}`}
                      </b>
                    </div>
                    <div>
                      <span>
                        {selectedPackage
                          ? 'Package'
                          : state.isDurationSplit
                            ? 'Multi-day services'
                            : 'Services'}
                      </span>
                      <b>
                        {selectedPackage
                          ? `${selectedPackage.name}${
                              packageTotalDays > 1 ? ` · ${packageTotalDays} visits` : ''
                            }`
                          : state.isDurationSplit
                            ? `${selectableServiceLines.length} services · ${packageTotalDays} visits`
                            : state.lines.length}
                      </b>
                    </div>
                    <div>
                      <span>Payment</span>
                      <b>
                        {state.paymentTreatment} · {state.payment}
                      </b>
                    </div>
                    {displayMoney.visitBreakdown ? (
                      <>
                        {displayMoney.visitBreakdown.map((v) => (
                          <div key={`pay-v${v.dayNumber}`}>
                            <span>Visit {v.dayNumber} total</span>
                            <b>
                              {quoteLoading && !durationVisitQuoteTotals
                                ? '…'
                                : fmt(v.subtotal)}
                            </b>
                          </div>
                        ))}
                        <div>
                          <span>Sub Total</span>
                          <b>
                            {quoteLoading && !durationVisitQuoteTotals
                              ? '…'
                              : fmt(displayMoney.subtotal)}
                          </b>
                        </div>
                        {displayMoney.disc > 0.009 &&
                          displayMoney.visitBreakdown.map((v) =>
                            v.discount > 0.009 ? (
                              <div key={`pay-vd${v.dayNumber}`}>
                                <span>
                                  Visit {v.dayNumber} discount
                                  {state.manualDiscountMode === 'percent' &&
                                  state.manualDiscountValue > 0
                                    ? ` (${state.manualDiscountValue}%)`
                                    : ''}
                                </span>
                                <b>− {fmt(v.discount)}</b>
                              </div>
                            ) : null
                          )}
                        <div className="review-total">
                          <span>Total Price{quoteLoading ? ' …' : ''}</span>
                          <b>{fmt(displayMoney.total)}</b>
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <span>Sub Total</span>
                          <b>
                            {quoteLoading && !bookingQuote ? '…' : fmt(displayMoney.subtotal)}
                          </b>
                        </div>
                        {displayMoney.offerDisc > 0.009 && (
                          <div>
                            <span>Offer discount</span>
                            <b>− {fmt(displayMoney.offerDisc)}</b>
                          </div>
                        )}
                        {displayMoney.disc > 0.009 && (
                          <div>
                            <span>
                              Discount
                              {state.manualDiscountMode === 'percent' &&
                              state.manualDiscountValue > 0
                                ? ` (${state.manualDiscountValue}%)`
                                : ''}
                            </span>
                            <b>− {fmt(displayMoney.disc)}</b>
                          </div>
                        )}
                        {displayMoney.fromQuote && displayMoney.tax > 0.009 && (
                          <div>
                            <span>
                              Tax
                              {displayMoney.taxPercent > 0
                                ? ` (${displayMoney.taxPercent}%)`
                                : ''}
                            </span>
                            <b>{fmt(displayMoney.tax)}</b>
                          </div>
                        )}
                        <div className="review-total">
                          <span>Total{quoteLoading ? ' …' : ''}</span>
                          <b>{fmt(displayMoney.total)}</b>
                        </div>
                      </>
                    )}
                  </div>
                </div>
                </div>
                <div className="pos-payment-actions">
                  <button
                    type="button"
                    className="finish-btn"
                    disabled={
                      saving ||
                      quoteLoading ||
                      !canCompletePosOrder(state) ||
                      viewingAll ||
                      !activeSalonId ||
                      usingStatic
                    }
                    onClick={() => void complete()}
                  >
                    {saving
                      ? 'Saving…'
                      : usingStatic
                        ? 'Demo catalog — cannot save'
                        : state.source === 'Walk-in' &&
                            state.dateValue === format(new Date(), 'yyyy-MM-dd')
                          ? 'Check in / create order'
                          : 'Save booking'}
                  </button>
                </div>
              </article>
            )}

            <div className="slide-nav">
              <button
                type="button"
                id="backBtn"
                className="secondary-btn"
                style={{ visibility: state.step === 0 ? 'hidden' : 'visible' }}
                disabled={state.step === 0}
                aria-hidden={state.step === 0}
                tabIndex={state.step === 0 ? -1 : undefined}
                onClick={() => {
                  if (state.step === 0) return;
                  goStep(state.step - 1);
                }}
              >
                ← Back
              </button>
              <div className="slide-progress">
                Step {state.step + 1} of {POS_STEPS.length}
              </div>
              <button
                type="button"
                className="primary-btn"
                style={{ visibility: state.step === 5 ? 'hidden' : 'visible' }}
                disabled={
                  state.step >= 5 ||
                  (!(state.step === 1 && showWalkinForm && walkinFormReady) &&
                    !stepValid(state, state.step))
                }
                onClick={() => {
                  // Client step: commit valid walk-in form on Next (no separate Save required)
                  if (state.step === 1 && !stepValid(state, 1)) {
                    if (showWalkinForm && walkinFormReady) {
                      commitWalkinFromForm({ advanceToStep: 2 });
                      return;
                    }
                    if (showWalkinForm) {
                      commitWalkinFromForm();
                      return;
                    }
                    validateBeforeNext();
                    return;
                  }
                  // Services → Date: website overflow split when cart exceeds open hours
                  if (
                    state.step === 2 &&
                    state.catalogMode === 'services' &&
                    !state.isDurationSplit &&
                    stepValid(state, 2)
                  ) {
                    const overflow = evaluateDurationOverflow(state.lines, salonBusinessHours, {
                      date: state.dateValue || null,
                    });
                    if (overflow?.needed) {
                      const linesSnapshot = state.lines.map((l) => ({ ...l }));
                      const dateSnapshot = state.dateValue || null;
                      const days = overflow.totalDays;
                      setConfirmDialog({
                        title: 'Book across multiple days?',
                        message: `${overflow.message}\n\nContinue with ${days} days?`,
                        confirmLabel: `Continue with ${days} days`,
                        cancelLabel: 'Edit services',
                        onConfirm: () => {
                          openDurationSplitPlanner(linesSnapshot, {
                            date: dateSnapshot,
                            totalDays: days,
                          });
                        },
                      });
                      return;
                    }
                  }
                  // Date & Time → Pros: block overlapping customer windows (create parity)
                  if (state.step === 3 && validateBeforeNext()) {
                    if (!activeSalonId || usingStatic) {
                      goStep(4);
                      return;
                    }
                    void (async () => {
                      try {
                        const snap = usesMultiVisitSchedule(state)
                          ? persistActivePackageVisit(state)
                          : state;
                        const visits =
                          usesMultiVisitSchedule(snap) && snap.packageVisits?.length
                            ? snap.packageVisits
                            : [
                                {
                                  dayNumber: 1,
                                  date: snap.dateValue || snap.date,
                                  time: snap.time,
                                  lines: snap.lines,
                                },
                              ];
                        const excludeId =
                          (snap.originalOrder as { _backendId?: string } | null | undefined)
                            ?._backendId || null;
                        const perServicePrecheck = isPosPerServiceMode(snap);
                        for (const visit of visits) {
                          if (!visit.date || !visit.time) continue;
                          const hit = await findPosCustomerTimeOverlap({
                            salonId: activeSalonId,
                            date: String(visit.date).slice(0, 10),
                            startTime: visit.time,
                            lines: visit.lines,
                            services: POS_DATA.services,
                            perService: perServicePrecheck && visits.length === 1,
                            client: snap.client,
                            guest: snap.guest,
                            guestProfile: snap.guestProfile,
                            excludeAppointmentId: excludeId,
                            professionalIds: POS_DATA.staff.map((p) => p.id),
                          });
                          if (hit) {
                            throw new Error(
                              visits.length > 1
                                ? `Visit ${visit.dayNumber}: ${hit.message}`
                                : hit.message
                            );
                          }
                        }
                        goStep(4);
                      } catch (err) {
                        toast(
                          err instanceof Error
                            ? err.message
                            : 'This schedule overlaps another booking for this customer'
                        );
                      }
                    })();
                    return;
                  }
                  // Pros → Payment: same server checks as Save booking
                  if (state.step === 4 && validateBeforeNext()) {
                    if (!activeSalonId || usingStatic) {
                      goStep(5);
                      return;
                    }
                    void (async () => {
                      try {
                        const snap = usesMultiVisitSchedule(state)
                          ? persistActivePackageVisit(state)
                          : state;
                        const visits =
                          usesMultiVisitSchedule(snap) && snap.packageVisits?.length
                            ? snap.packageVisits
                            : [
                                {
                                  dayNumber: 1,
                                  date: snap.dateValue || snap.date,
                                  time: snap.time,
                                  lines: snap.lines,
                                },
                              ];
                        const excludeId =
                          (snap.originalOrder as { _backendId?: string } | null | undefined)
                            ?._backendId || null;
                        const perServicePrecheck = isPosPerServiceMode(snap);
                        for (const visit of visits) {
                          if (!visit.date || !visit.time) continue;
                          const hit = await findPosCustomerTimeOverlap({
                            salonId: activeSalonId,
                            date: String(visit.date).slice(0, 10),
                            startTime: visit.time,
                            lines: visit.lines,
                            services: POS_DATA.services,
                            perService: perServicePrecheck && visits.length === 1,
                            client: snap.client,
                            guest: snap.guest,
                            guestProfile: snap.guestProfile,
                            excludeAppointmentId: excludeId,
                            professionalIds: POS_DATA.staff.map((p) => p.id),
                          });
                          if (hit) {
                            throw new Error(
                              visits.length > 1
                                ? `Visit ${visit.dayNumber}: ${hit.message}`
                                : hit.message
                            );
                          }
                        }
                        for (const visit of visits) {
                          if (!visit.time || !visit.date) continue;
                          await ensurePosVisitAvailability({
                            salonId: activeSalonId,
                            date: visit.date,
                            startTime: visit.time,
                            lines: visit.lines,
                            services: POS_DATA.services,
                            visitLabel:
                              visits.length > 1 ? `Visit ${visit.dayNumber}` : undefined,
                            perService: perServicePrecheck,
                          });
                        }
                        goStep(5);
                      } catch (err) {
                        toast(
                          err instanceof Error
                            ? err.message
                            : 'A professional is not free for this schedule'
                        );
                      }
                    })();
                    return;
                  }
                  if (validateBeforeNext()) goStep(state.step + 1);
                }}
              >
                {state.step === 2
                  ? state.catalogMode === 'packages'
                    ? 'Choose visit date →'
                    : state.isDurationSplit
                      ? 'Continue to visit dates →'
                      : 'Choose date & time →'
                  : state.step === 4
                    ? 'Review & payment →'
                    : 'Next →'}
              </button>
            </div>
          </section>

          <aside className="summary">
            <div className="summary-head">
              <div>
                <strong>Live order</strong>
                <small>{state.status || 'Draft'}</small>
              </div>
              <span className="summary-cart" title="Live cart" aria-hidden>
                <ShoppingCart className="h-4 w-4" />
              </span>
            </div>
            <div className="summary-body">
              <div className="sum-row sum-row-client">
                <span>Client</span>
                <strong className="sum-client-name">
                  <PosAvatar
                    name={clientName}
                    imageUrl={state.client && !state.guest ? state.client.imageUrl : null}
                    className="avatar mini"
                    fallback={state.guest ? 'W' : undefined}
                  />
                  {clientName}
                </strong>
              </div>
              <div className="sum-row muted">
                <span>Source</span>
                <span>{state.source || 'Not selected'}</span>
              </div>
              <div className="sum-row muted">
                <span>When</span>
                <span>
                  {isMultiVisit && packageTotalDays > 1
                    ? `${packageTotalDays} visits`
                    : isPerService
                      ? state.lines.every((l) => l.scheduledTime)
                        ? `${selectedDate(state)} · By service`
                        : 'By service · times pending'
                      : state.time
                        ? `${selectedDate(state)} · ${state.time}`
                        : 'Not set'}
                </span>
              </div>
              <div className="micro-card">
                {state.client
                  ? `${state.client.membership} · ${state.client.points} points · ${state.client.notes}`
                  : state.guest
                    ? 'Walk-in contact will be saved with this booking.'
                    : 'Select a CRM client or add a walk-in.'}
              </div>
              {selectedPackage && (
                <div className="micro-card package-sum">
                  Package · {selectedPackage.name}
                  {packageTotalDays > 1 ? ` · ${packageTotalDays} visits` : ''}
                </div>
              )}
              {state.isDurationSplit && packageTotalDays > 1 && (
                <div className="micro-card package-sum">
                  Multi-visit · {packageTotalDays} visits
                </div>
              )}
              {isPerService && !isMultiVisit && (
                <div className="micro-card package-sum">By service · separate start times</div>
              )}
              <div className="sum-lines">
                {isMultiVisit && (state.packageVisits?.length || 0) > 0 ? (
                  persistActivePackageVisit(state).packageVisits.flatMap((visit) =>
                    visit.lines
                      .map((l, i) => {
                        const s = POS_DATA.services.find((x) => x.id === l.serviceId);
                        if (!s) return null;
                        const p = POS_DATA.staff.find((x) => x.id === l.proId);
                        return (
                          <div
                            key={`${visit.dayNumber}-${l.serviceId}-${i}`}
                            className="sum-service"
                          >
                            <b>{s.name}</b>
                            <small>
                              Visit {visit.dayNumber}
                              {visit.date ? ` · ${visit.date}` : ''}
                              {visit.time ? ` · ${visit.time}` : ''}
                              {' · '}
                              {p?.name || 'Professional pending'}
                              {' · '}
                              {fmt(s.price)}
                            </small>
                          </div>
                        );
                      })
                      .filter(Boolean)
                  )
                ) : state.lines.length ? (
                  state.lines
                    .map((l, i) => {
                      const s = POS_DATA.services.find((x) => x.id === l.serviceId);
                      if (!s) return null;
                      const p = POS_DATA.staff.find((x) => x.id === l.proId);
                      const w =
                        (isPerService && l.scheduledTime) || state.time
                          ? lineWindow(state, i)
                          : null;
                      return (
                        <div key={`${l.serviceId}-${i}`} className="sum-service">
                          <b>{s.name}</b>
                          <small>
                            {w ? clock(w.start) + ' · ' : ''}
                            {p?.name || 'Professional pending'} · {fmt(s.price)}
                          </small>
                        </div>
                      );
                    })
                    .filter(Boolean)
                ) : (
                  <div className="empty-mini">
                    {state.catalogMode === 'packages' ? 'No package selected' : 'No services yet'}
                  </div>
                )}
              </div>
              {state.step === 5 && displayMoney.visitBreakdown ? (
                <>
                  {displayMoney.visitBreakdown.map((v) => (
                    <div key={`sum-v${v.dayNumber}`} className="sum-row">
                      <span>Visit {v.dayNumber}</span>
                      <strong>{fmt(v.subtotal)}</strong>
                    </div>
                  ))}
                  <div className="sum-row">
                    <span>Sub Total</span>
                    <strong>{fmt(displayMoney.subtotal)}</strong>
                  </div>
                  {displayMoney.disc > 0.009 &&
                    displayMoney.visitBreakdown.map((v) =>
                      v.discount > 0.009 ? (
                        <div key={`sum-vd${v.dayNumber}`} className="sum-row muted">
                          <span>
                            Visit {v.dayNumber} discount
                            {state.manualDiscountMode === 'percent' &&
                            state.manualDiscountValue > 0
                              ? ` (${state.manualDiscountValue}%)`
                              : ''}
                          </span>
                          <span>− {fmt(v.discount)}</span>
                        </div>
                      ) : null
                    )}
                  <div className="sum-row total">
                    <span>Total Price</span>
                    <span>{fmt(displayMoney.total)}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="sum-row">
                    <span>Sub Total</span>
                    <strong>
                      {state.step === 5 && quoteLoading && !bookingQuote
                        ? '…'
                        : fmt(state.step === 5 ? displayMoney.subtotal : Number(t.subtotal) || 0)}
                    </strong>
                  </div>
                  {state.step === 5 && displayMoney.offerDisc > 0.009 && (
                    <div className="sum-row muted">
                      <span>Offer discount</span>
                      <span>− {fmt(displayMoney.offerDisc)}</span>
                    </div>
                  )}
                  {(state.step === 5 ? displayMoney.disc : Number(t.disc) || 0) > 0.009 && (
                    <div className="sum-row muted">
                      <span>
                        {state.step === 5 ? 'Discount' : 'Offer discount'}
                        {state.step === 5 &&
                        state.manualDiscountMode === 'percent' &&
                        state.manualDiscountValue > 0
                          ? ` (${state.manualDiscountValue}%)`
                          : ''}
                      </span>
                      <span>
                        −{' '}
                        {fmt(state.step === 5 ? displayMoney.disc : Number(t.disc) || 0)}
                      </span>
                    </div>
                  )}
                  {state.step === 5 && displayMoney.tax > 0.009 && (
                    <div className="sum-row muted">
                      <span>
                        Tax
                        {displayMoney.taxPercent > 0 ? ` (${displayMoney.taxPercent}%)` : ''}
                      </span>
                      <span>
                        {quoteLoading && !bookingQuote ? '…' : fmt(displayMoney.tax)}
                      </span>
                    </div>
                  )}
                  <div className="sum-row total">
                    <span>Total</span>
                    <span>
                      {fmt(
                        state.step === 5
                          ? displayMoney.total
                          : Math.max(0, (Number(t.subtotal) || 0) - (Number(t.disc) || 0))
                      )}
                    </span>
                  </div>
                </>
              )}
              <div className="sum-row muted">
                <span>Desk payment</span>
                <span>
                  {state.paymentTreatment} · {state.payment}
                </span>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Held overlay */}
      {heldOpen && (
        <div className="overlay" onClick={(e) => e.target === e.currentTarget && setHeldOpen(false)}>
          <div className="held-panel" role="dialog" aria-modal="true">
            <div className="held-head">
              <div>
                <h2>Held orders</h2>
                <p>
                  Unfinished drafts for this branch only. Resume any customer exactly where the
                  operator left them.
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setHeldOpen(false)}>
                ×
              </button>
            </div>
            <div className="held-list">
              {!activeSalonId ? (
                <div className="empty-state">Select a branch to see held orders.</div>
              ) : branchHeldOrders.length === 0 ? (
                <div className="empty-state">No held orders for this branch.</div>
              ) : (
                branchHeldOrders.map((o) => {
                  const c =
                    o.client?.name || (o.guest ? o.guestProfile?.name || 'Guest client' : 'Client pending');
                  const total = o.lines.reduce(
                    (a, l) => a + (POS_DATA.services.find((s) => s.id === l.serviceId)?.price || 0),
                    0
                  );
                  return (
                    <div key={o.orderId} className="held-order">
                      <div>
                        <span className="held-id">{o.orderId}</span>
                        <b>{c}</b>
                        <small>
                          {o.source || 'Source pending'} · {o.lines.length} service
                          {o.lines.length === 1 ? '' : 's'} · left at step {Number(o.step) + 1}:{' '}
                          <b>{POS_STEPS[o.step] || 'Source'}</b>
                        </small>
                      </div>
                      <strong>{fmt(total)}</strong>
                      <div className="held-actions">
                        <button
                          type="button"
                          className="primary-small"
                          onClick={() => resumeHeld(o.orderId)}
                        >
                          Resume
                        </button>
                        <button
                          type="button"
                          className="danger-small"
                          onClick={() => deleteHeld(o.orderId)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Existing orders — view only; manage/reschedule in Appointments */}
      {existingOpen && (
        <div className="overlay" onClick={(e) => e.target === e.currentTarget && setExistingOpen(false)}>
          <div className="held-panel existing-panel" role="dialog" aria-modal="true" aria-labelledby="existing-orders-title">
            <div className="held-head">
              <div>
                <h2 id="existing-orders-title">Existing orders & bookings</h2>
                <p>
                  Active bookings for this branch. To reschedule, cancel, or collect payment, open the booking in
                  Appointments.
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setExistingOpen(false)} aria-label="Close">
                ×
              </button>
            </div>
            <div className="existing-search-row">
              <input
                className="text-input grow"
                placeholder="Search order ID, client or phone…"
                value={existingQuery}
                onChange={(e) => setExistingQuery(e.target.value)}
              />
              <button
                type="button"
                className="secondary-btn"
                style={{ justifySelf: 'stretch', minHeight: 44 }}
                onClick={() => {
                  setExistingOpen(false);
                  router.push('/dashboard/appointments');
                }}
              >
                Open Appointments
              </button>
            </div>
            <div className="held-list">
              {existingLoading ? (
                <div className="empty-state">Loading bookings…</div>
              ) : existingList.length === 0 ? (
                <div className="empty-state">No matching existing orders.</div>
              ) : (
                existingPageItems.map((o) => {
                  const total = existingOrderDisplayTotal(o);
                  const services = o.lines
                    .map((l) => POS_DATA.services.find((s) => s.id === l.serviceId)?.name || 'Service')
                    .join(', ');
                  const backendId = (o as ExistingOrder & { _backendId?: string })._backendId;
                  const isPaid = o.paymentTreatment === 'Pay now' || o.paidAmount > 0;
                  return (
                    <div key={o.orderId} className="existing-order-card">
                      <div className="order-main">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="held-id">{o.orderId}</span>
                          <BookingSourceBadge source={o.bookingSource} />
                        </div>
                        <b>{o.client?.name || 'Guest client'}</b>
                        <small>
                          {o.client?.phone || 'No phone'} · {o.status} · {o.date} {o.time}
                        </small>
                        <span className="service-list">{services || 'Services pending'}</span>
                        <small>
                          {isPaid
                            ? `Paid ${fmt(o.paidAmount > 0 ? o.paidAmount : total)} · ${o.payment}`
                            : `Unpaid · ${o.payment}`}
                        </small>
                      </div>
                      <div className="order-money">
                        <b>{fmt(total)}</b>
                        <small>{o.status}</small>
                      </div>
                      <button
                        type="button"
                        className="primary-small modify-existing"
                        onClick={() => {
                          setExistingOpen(false);
                          const q = backendId
                            ? `?appointment_id=${encodeURIComponent(backendId)}`
                            : '';
                          router.push(`/dashboard/appointments${q}`);
                        }}
                      >
                        Manage in Appointments
                      </button>
                    </div>
                  );
                })
              )}
            </div>
            {!existingLoading && existingList.length > 0 && (
              <div className="existing-pagination" role="navigation" aria-label="Existing orders pages">
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={existingPageSafe <= 1}
                  onClick={() => setExistingPage((p) => Math.max(1, p - 1))}
                >
                  ← Previous
                </button>
                <span className="existing-page-meta">
                  Page {existingPageSafe} of {existingPageCount}
                  <small>
                    {(existingPageSafe - 1) * EXISTING_PAGE_SIZE + 1}–
                    {Math.min(existingPageSafe * EXISTING_PAGE_SIZE, existingList.length)} of{' '}
                    {existingList.length}
                  </small>
                </span>
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={existingPageSafe >= existingPageCount}
                  onClick={() => setExistingPage((p) => Math.min(existingPageCount, p + 1))}
                >
                  Next →
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {leaveOpen && (
        <div
          className="overlay leave-overlay"
          role="presentation"
          onClick={(e) => e.target === e.currentTarget && leaveStay()}
        >
          <div className="held-panel leave-panel" role="dialog" aria-modal="true" aria-labelledby="pos-leave-title">
            <div className="leave-head">
              <div className="leave-copy">
                <h2 id="pos-leave-title">
                  {leaveMode === 'branch' ? 'Change branch?' : 'Leave POS?'}
                </h2>
                <p>
                  {leaveMode === 'branch'
                    ? 'You have an unfinished order on this branch. Hold it for this branch, discard it, or stay and keep editing.'
                    : 'You have an unfinished order. Stay to keep editing, or hold/discard before leaving (including browser Back).'}
                </p>
              </div>
              <button type="button" className="leave-close" onClick={leaveStay} aria-label="Stay">
                ×
              </button>
            </div>
            <div className="leave-actions">
              <button type="button" className="leave-btn leave-btn-stay" onClick={leaveStay}>
                Stay
              </button>
              <button type="button" className="leave-btn leave-btn-discard" onClick={leaveDiscard}>
                {leaveMode === 'branch' ? 'Discard & switch' : 'Discard & leave'}
              </button>
              <button type="button" className="leave-btn leave-btn-hold" onClick={leaveHold}>
                {leaveMode === 'branch' ? 'Hold & switch' : 'Hold & leave'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDialog && (
        <div
          className="overlay leave-overlay"
          role="presentation"
          onClick={(e) => e.target === e.currentTarget && setConfirmDialog(null)}
        >
          <div
            className="held-panel leave-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pos-confirm-title"
          >
            <div className="leave-head">
              <div className="leave-copy">
                <h2 id="pos-confirm-title">{confirmDialog.title}</h2>
                <p style={{ whiteSpace: 'pre-line' }}>{confirmDialog.message}</p>
              </div>
              <button
                type="button"
                className="leave-close"
                onClick={() => setConfirmDialog(null)}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="leave-actions leave-actions-confirm">
              <button
                type="button"
                className="leave-btn leave-btn-stay"
                onClick={() => setConfirmDialog(null)}
              >
                {confirmDialog.cancelLabel}
              </button>
              <button
                type="button"
                className="leave-btn leave-btn-hold"
                onClick={() => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  action();
                }}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {splitPlanner ? (
        <DurationSplitModal
          key={`split-${splitPlanner.totalDays}-${splitPlanner.lines.map((l) => l.serviceId).join('-')}`}
          isOpen
          onClose={() => setSplitPlanner(null)}
          lines={splitPlanner.lines}
          initialTotalDays={splitPlanner.totalDays}
          openMinutes={splitPlanner.openMinutes}
          onConfirm={confirmDurationSplit}
        />
      ) : null}

      <div className={`toast ${toastMsg ? 'show' : ''}`} aria-live="polite">
        {toastMsg}
      </div>
      </>
      )}
    </div>
  );

  // Always keep a stable outer shell (esp. fit-to-screen) so branch switches never flash the sidebar.
  if (fitToScreen) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-[var(--admin-canvas)]">{posBody}</div>
    );
  }

  return posBody;
}
