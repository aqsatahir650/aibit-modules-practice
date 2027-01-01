import { CHANGE_POLICY, POS_DATA, formatPosMoney } from './data';
import { isDateWithinOfferWindow, toDateInputValue } from '@/lib/offer-booking-rules';
import type {
  ChangeFinancials,
  ExistingOrder,
  OrderLine,
  PosOffer,
  PosOrderState,
  PosPackageVisit,
  ServiceSchedulingMode,
  SettlementMethod,
  SettlementPreview,
} from './types';

export function fmt(n: number) {
  return formatPosMoney(n);
}

export function mins(t: string) {
  const [h, m] = String(t || '00:00').split(':').map(Number);
  return h * 60 + m;
}

export function clock(m: number) {
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}

/** Match backend SAME_DAY_LEAD_MINUTES — same-day starts must be this far ahead. */
export const POS_SAME_DAY_LEAD_MINUTES = 30;

function localNowMinutes(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

/**
 * True when a start time on dateIso is still bookable (future dates always ok;
 * today requires start >= now + lead).
 */
export function isStartTimeStillBookable(
  dateIso: string | null | undefined,
  time: string | null | undefined,
  leadMinutes = POS_SAME_DAY_LEAD_MINUTES
): boolean {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso) || !time) return false;
  const today = todayIsoLocalNow();
  if (dateIso < today) return false;
  if (dateIso > today) return true;
  return mins(time) >= localNowMinutes() + leadMinutes;
}

export function clone<T>(o: T): T {
  return JSON.parse(JSON.stringify(o));
}

export function createDefaultState(branch = ''): PosOrderState {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const iso = `${yyyy}-${mm}-${dd}`;
  return {
    orderId: 'DRAFT-' + Math.floor(1000 + Math.random() * 9000),
    branch,
    step: 0,
    source: null,
    client: null,
    guest: false,
    guestProfile: null,
    category: 'All',
    catalogMode: 'services',
    lines: [],
    date: 'Today',
    dateValue: iso,
    packageVisits: [],
    activePackageDay: 1,
    packageVisitDates: {},
    isDurationSplit: false,
    time: null,
    scheduleMode: 'sequential',
    serviceSchedulingMode: 'continuous',
    offer: 'none',
    voucher: 0,
    tip: 0,
    referral: '',
    notes: '',
    manualDiscountMode: 'percent',
    manualDiscountValue: 0,
    payment: 'Cash',
    paymentTreatment: 'Pay after service',
    status: 'Draft',
    changeMode: false, // POS is create-only; modify lives in Appointments
    originalOrder: null,
    originalPaidAmount: 0,
    changeReason: '',
    settlementMethod: null,
    settlementRefund: 0,
    settlementCredit: 0,
    settlementFutureDeposit: 0,
    settlementProcessed: false,
    settlementReference: null,
    settlementProcessedAt: null,
  };
}

export function selectedDate(state: PosOrderState) {
  return state.dateValue || state.date || 'Not set';
}

export function lineWindow(state: PosOrderState, i: number) {
  const s = POS_DATA.services.find((x) => x.id === state.lines[i].serviceId)!;
  if (isPosPerServiceMode(state) && state.lines[i]?.scheduledTime) {
    const start = mins(state.lines[i].scheduledTime!);
    return { start, end: start + s.duration };
  }
  let start = mins(state.time || '09:00');
  if (state.scheduleMode === 'sequential') {
    for (let n = 0; n < i; n++) {
      start += POS_DATA.services.find((x) => x.id === state.lines[n].serviceId)!.duration;
    }
  }
  return { start, end: start + s.duration };
}

export function busyWindows(proId: string): [number, number][] {
  if (Object.keys(liveBusyWindows).length) {
    return liveBusyWindows[proId] || [];
  }
  return (
    (
      {
        maya: [
          [600, 660],
          [780, 825],
        ],
        sarah: [
          [570, 615],
          [720, 780],
        ],
        aisha: [
          [660, 735],
          [840, 900],
        ],
        hina: [
          [615, 690],
          [750, 810],
        ],
      } as Record<string, [number, number][]>
    )[proId] || []
  );
}

/** Inject real busy intervals from /appointments/availability */
const liveBusyWindows: Record<string, [number, number][]> = {};
export function setBusyWindows(map: Record<string, [number, number][]>) {
  Object.keys(liveBusyWindows).forEach((k) => delete liveBusyWindows[k]);
  Object.assign(liveBusyWindows, map);
}

/**
 * Authoritative free starts from /appointments/availability, keyed by
 * duration minutes → professionalId → HH:mm starts.
 * When present, isAvailable matches ensurePosVisitAvailability (slot membership).
 */
const liveStartSlotsByDuration: Record<string, Record<string, Set<string>>> = {};

export function setLiveStartSlotsForDuration(
  durationMinutes: number,
  byPro: Record<string, string[]>
) {
  const key = String(Math.max(15, Math.round(durationMinutes) || 30));
  const next: Record<string, Set<string>> = {};
  Object.entries(byPro || {}).forEach(([proId, slots]) => {
    next[proId] = new Set((slots || []).map((s) => String(s).slice(0, 5)));
  });
  liveStartSlotsByDuration[key] = next;
}

export function clearLiveStartSlots() {
  Object.keys(liveStartSlotsByDuration).forEach((k) => delete liveStartSlotsByDuration[k]);
}

function proHasLiveStartSlot(proId: string, durationMinutes: number, startHm: string): boolean | null {
  const key = String(Math.max(15, Math.round(durationMinutes) || 30));
  const byPro = liveStartSlotsByDuration[key];
  if (!byPro) return null; // not loaded — caller falls back to busy windows
  const slots = byPro[proId];
  if (!slots) return false;
  return slots.has(String(startHm).slice(0, 5));
}

/**
 * Salon open window for the active visit date (minutes from midnight).
 * Used so Pros UI matches submit: a segment past close is not "Available".
 */
let liveDayOpenMins: number | null = null;
let liveDayCloseMins: number | null = null;
export function setDayOpenBounds(bounds: { openMins: number; closeMins: number } | null) {
  if (!bounds || !(bounds.closeMins > bounds.openMins)) {
    liveDayOpenMins = null;
    liveDayCloseMins = null;
    return;
  }
  liveDayOpenMins = bounds.openMins;
  liveDayCloseMins = bounds.closeMins;
}

function fitsDayOpenWindow(startMins: number, endMins: number): boolean {
  if (liveDayOpenMins == null || liveDayCloseMins == null) return true;
  return startMins >= liveDayOpenMins && endMins <= liveDayCloseMins;
}

export function eligiblePros(state: PosOrderState, serviceId: string) {
  const service = POS_DATA.services.find((s) => s.id === serviceId)!;
  return POS_DATA.staff.filter(
    (p) => p.branch.includes(state.branch) && service.skills.some((sk) => p.skills.includes(sk))
  );
}

export function isAvailable(state: PosOrderState, pId: string, i: number) {
  if (isPosPerServiceMode(state)) {
    if (!state.lines[i]?.scheduledTime) return false;
  } else if (!state.time) {
    return false;
  }
  const line = state.lines[i];
  if (!line) return false;
  const svc = POS_DATA.services.find((s) => s.id === line.serviceId);
  if (!svc) return false;
  const w = lineWindow(state, i);
  // Must finish inside salon open hours (submit uses server slots that enforce this)
  if (!fitsDayOpenWindow(w.start, w.end)) return false;

  // Prefer server slot membership (same rule as ensurePosVisitAvailability / Save).
  const slotOk = proHasLiveStartSlot(pId, svc.duration, clock(w.start));
  if (slotOk != null) return slotOk;

  // Fallback before slots load: local busy windows only
  return !busyWindows(pId).some(([a, b]) => w.start < b && w.end > a);
}

/** Whole visit (all sequential services) must finish before salon close. */
export function visitFitsDayOpenWindow(state: PosOrderState): boolean {
  if (!state.lines.length) return true;
  if (liveDayOpenMins == null || liveDayCloseMins == null) return true;
  if (isPosPerServiceMode(state)) {
    return state.lines.every((l, i) => {
      if (!l.scheduledTime) return false;
      const w = lineWindow(state, i);
      return fitsDayOpenWindow(w.start, w.end);
    });
  }
  if (!state.time) return true;
  const start = mins(state.time);
  if (start < liveDayOpenMins) return false;
  const total = state.lines.reduce(
    (a, l) => a + (POS_DATA.services.find((s) => s.id === l.serviceId)?.duration || 0),
    0
  );
  return start + total <= liveDayCloseMins;
}

export function nextAvailableMins(state: PosOrderState, pId: string, i: number, after: number | null = null) {
  const svc = POS_DATA.services.find((x) => x.id === state.lines[i].serviceId)!;
  const base = after ?? lineWindow(state, i).start;
  for (let t = Math.ceil(base / 15) * 15; t <= 1080; t += 15) {
    if (!busyWindows(pId).some(([a, b]) => t < b && t + svc.duration > a)) return t;
  }
  return null;
}

export function nextAvailableChoices(state: PosOrderState, pId: string, i: number, count = 3) {
  const out: number[] = [];
  let after = lineWindow(state, i).start;
  while (out.length < count) {
    const t = nextAvailableMins(state, pId, i, after);
    if (t === null) break;
    out.push(t);
    after = t + 15;
  }
  return out;
}

export function lineOffset(state: PosOrderState, i: number) {
  if (state.scheduleMode !== 'sequential') return 0;
  let n = 0;
  for (let x = 0; x < i; x++) {
    n += POS_DATA.services.find((s) => s.id === state.lines[x].serviceId)!.duration;
  }
  return n;
}

export function preferredRecoveryPreview(
  state: PosOrderState,
  lineIndex: number,
  proId: string,
  serviceStart: number
) {
  const p = POS_DATA.staff.find((x) => x.id === proId)!;
  const svc = POS_DATA.services.find((x) => x.id === state.lines[lineIndex].serviceId)!;
  const offset = lineOffset(state, lineIndex);
  let visitStart = serviceStart - offset;
  if (visitStart < 540) visitStart = 540;
  const oldTime = state.time;
  const oldAssigned = state.lines.map((l) => l.proId);
  const probe: PosOrderState = { ...state, time: clock(visitStart) };
  const targetWindow = lineWindow(probe, lineIndex);
  const invalid: number[] = [];
  probe.lines.forEach((l, idx) => {
    const pid = idx === lineIndex ? proId : oldAssigned[idx];
    if (pid) {
      const pro = POS_DATA.staff.find((x) => x.id === pid);
      if (!pro || !isAvailable(probe, pid, idx)) invalid.push(idx);
    }
  });
  return { p, svc, visitStart, targetWindow, invalid, oldTime };
}

export function slotFeasible(state: PosOrderState, t: string) {
  if (!state.lines.length) return true;
  const dateIso =
    state.dateValue || (state.date.match(/^\d{4}-\d{2}-\d{2}$/) ? state.date : '') || '';
  if (dateIso && !isStartTimeStillBookable(dateIso, t)) return false;
  const probe = { ...state, time: t };
  if (!visitFitsDayOpenWindow(probe)) return false;
  return state.lines.every((l, i) =>
    eligiblePros(probe, l.serviceId).some((p) => isAvailable(probe, p.id, i))
  );
}

function activeDateIso(state: PosOrderState): string {
  return (
    state.dateValue || (state.date.match(/^\d{4}-\d{2}-\d{2}$/) ? state.date : '') || ''
  );
}

/**
 * Why no candidate start time is bookable — single pass, priority-ordered copy.
 * Returns null when at least one slot is feasible (caller should not show empty-state).
 */
export function explainNoFeasibleStartTimes(
  state: PosOrderState,
  candidateSlots: string[],
  opts?: { visitLabel?: string }
): string | null {
  if (candidateSlots.some((t) => slotFeasible(state, t))) return null;

  const prefix = opts?.visitLabel ? `${opts.visitLabel}: ` : '';
  if (!state.lines.length) {
    return `${prefix}Add services first to see available start times.`;
  }

  // Skills / branch coverage — independent of clock slots
  for (const line of state.lines) {
    const svc = POS_DATA.services.find((s) => s.id === line.serviceId);
    if (!svc) {
      return `${prefix}A selected service is not in this branch catalog. Re-select services.`;
    }
    if (!eligiblePros(state, line.serviceId).length) {
      return `${prefix}No professional at this branch can do ${svc.name}. Change services or branch.`;
    }
  }

  const dateIso = activeDateIso(state);
  const today = todayIsoLocalNow();

  if (!candidateSlots.length) {
    if (dateIso && dateIso < today) {
      return `${prefix}That date has already passed. Choose another date.`;
    }
    if (dateIso === today) {
      return `${prefix}All start times for today have already passed. Choose another date.`;
    }
    return `${prefix}No start times available for this date. Try another date or fewer services.`;
  }

  // One pass: count slots that survive past-cutoff, then close-window
  let futureCount = 0;
  let fitsCloseCount = 0;
  for (const t of candidateSlots) {
    if (dateIso && !isStartTimeStillBookable(dateIso, t)) continue;
    futureCount++;
    const probe = { ...state, time: t };
    if (!visitFitsDayOpenWindow(probe)) continue;
    fitsCloseCount++;
  }

  if (futureCount === 0) {
    if (dateIso && dateIso < today) {
      return `${prefix}That date has already passed. Choose another date.`;
    }
    if (!dateIso || dateIso === today) {
      return `${prefix}All start times for today have already passed. Choose another date.`;
    }
    return `${prefix}No start times left for this date. Choose another date.`;
  }

  if (fitsCloseCount === 0) {
    return `${prefix}No start time finishes before closing. Choose fewer/shorter services or another day.`;
  }

  return `${prefix}No shared free staff for these services at any start time. Try another date or fewer services.`;
}

export function selectedPosOffer(state: Pick<PosOrderState, 'offer'>) {
  return POS_DATA.offers.find((x) => x.id === state.offer) || POS_DATA.offers[0];
}

/** Package offer visits or free-form duration-split visits. */
export function usesMultiVisitSchedule(state: PosOrderState): boolean {
  if (state.isDurationSplit && (state.packageVisits?.length || 0) > 0) return true;
  return state.catalogMode === 'packages' && Boolean(selectedPosOffer(state)?.isPackage);
}

/**
 * Free-form carts with 2+ services (not packages / Multi-visit splits)
 * may use Together vs By service — website canUsePerServiceScheduling parity.
 */
export function canUsePosPerServiceScheduling(state: PosOrderState): boolean {
  if (usesMultiVisitSchedule(state)) return false;
  if (state.catalogMode === 'packages') return false;
  const offer = selectedPosOffer(state);
  if (offer?.isPackage) return false;
  return state.lines.length >= 2;
}

export function isPosPerServiceMode(state: PosOrderState): boolean {
  return state.serviceSchedulingMode === 'per_service' && canUsePosPerServiceScheduling(state);
}

/** Free-form carts that can open voluntary Multi-visit (different days). */
export function canUsePosMultiVisit(state: PosOrderState): boolean {
  if (usesMultiVisitSchedule(state)) return false;
  if (state.catalogMode === 'packages') return false;
  const offer = selectedPosOffer(state);
  if (offer?.isPackage) return false;
  return state.lines.length >= 2;
}

export function earliestPerServiceTime(state: PosOrderState): string | null {
  const times = state.lines
    .map((l) => (l.scheduledTime ? String(l.scheduledTime).slice(0, 5) : ''))
    .filter(Boolean);
  if (!times.length) return null;
  return times.slice().sort()[0] || null;
}

export function perServiceWindowsOverlap(state: PosOrderState): boolean {
  const windows: { start: number; end: number }[] = [];
  for (let i = 0; i < state.lines.length; i++) {
    const t = state.lines[i]?.scheduledTime;
    if (!t) continue;
    windows.push(lineWindow(state, i));
  }
  for (let i = 0; i < windows.length; i++) {
    for (let j = i + 1; j < windows.length; j++) {
      if (windows[i].start < windows[j].end && windows[i].end > windows[j].start) return true;
    }
  }
  return false;
}

export function validatePerServiceSchedule(
  state: PosOrderState
): { ok: true } | { ok: false; message: string } {
  if (!state.dateValue || !/^\d{4}-\d{2}-\d{2}$/.test(state.dateValue)) {
    return { ok: false, message: 'Choose a date' };
  }
  if (!state.lines.length) return { ok: false, message: 'Add services first' };
  for (let i = 0; i < state.lines.length; i++) {
    const line = state.lines[i];
    const svc = POS_DATA.services.find((s) => s.id === line.serviceId);
    const name = svc?.name || 'each service';
    if (!line.scheduledTime) {
      return { ok: false, message: `Choose a start time for ${name}` };
    }
    if (!isStartTimeStillBookable(state.dateValue, line.scheduledTime)) {
      return { ok: false, message: `${line.scheduledTime} is no longer bookable for ${name}` };
    }
    const w = lineWindow(state, i);
    if (!fitsDayOpenWindow(w.start, w.end)) {
      return { ok: false, message: `${name} must finish before closing` };
    }
  }
  if (perServiceWindowsOverlap(state)) {
    return { ok: false, message: 'Service times overlap — pick non-overlapping times' };
  }
  return { ok: true };
}

/**
 * Candidate start for one service in By-service mode (gaps allowed;
 * overlapping sibling times are blocked).
 */
export function slotFeasibleForService(
  state: PosOrderState,
  lineIndex: number,
  t: string
): boolean {
  if (lineIndex < 0 || lineIndex >= state.lines.length) return false;
  const dateIso = activeDateIso(state);
  if (dateIso && !isStartTimeStillBookable(dateIso, t)) return false;
  const svc = POS_DATA.services.find((s) => s.id === state.lines[lineIndex].serviceId);
  if (!svc) return false;
  const start = mins(t);
  const end = start + svc.duration;
  if (!fitsDayOpenWindow(start, end)) return false;

  for (let j = 0; j < state.lines.length; j++) {
    if (j === lineIndex || !state.lines[j]?.scheduledTime) continue;
    const other = lineWindow(state, j);
    if (start < other.end && end > other.start) return false;
  }

  const probe: PosOrderState = {
    ...state,
    serviceSchedulingMode: 'per_service',
    lines: state.lines.map((l, i) => (i === lineIndex ? { ...l, scheduledTime: t } : l)),
    time: t,
  };
  return eligiblePros(probe, state.lines[lineIndex].serviceId).some((p) =>
    isAvailable(probe, p.id, lineIndex)
  );
}

export function setServiceSchedulingMode(
  state: PosOrderState,
  mode: ServiceSchedulingMode
): PosOrderState {
  if (mode === state.serviceSchedulingMode) return state;
  if (mode === 'per_service' && !canUsePosPerServiceScheduling(state)) {
    return { ...state, serviceSchedulingMode: 'continuous' };
  }
  if (mode === 'continuous') {
    return {
      ...state,
      serviceSchedulingMode: 'continuous',
      time: null,
      lines: state.lines.map((l) => ({
        ...l,
        scheduledTime: null,
        proId: null,
        preferredProId: null,
        preferenceMode: null,
      })),
    };
  }
  return {
    ...state,
    serviceSchedulingMode: 'per_service',
    time: null,
    lines: state.lines.map((l) => ({
      ...l,
      scheduledTime: null,
      proId: null,
      preferredProId: null,
      preferenceMode: null,
    })),
  };
}

export function setLineScheduledTime(
  state: PosOrderState,
  lineIndex: number,
  time: string
): PosOrderState {
  if (lineIndex < 0 || lineIndex >= state.lines.length) return state;
  const lines = state.lines.map((l, i) =>
    i === lineIndex
      ? { ...l, scheduledTime: time, proId: null, preferredProId: null, preferenceMode: null }
      : l
  );
  const next: PosOrderState = {
    ...state,
    serviceSchedulingMode: 'per_service',
    lines,
  };
  return { ...next, time: earliestPerServiceTime(next) };
}

export function todayIsoLocalNow(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * POS may book a package only before its first day starts (website offer starts_at).
 * On/after the start calendar day the package is no longer selectable on POS.
 */
export function isPosPackageBookable(offer: PosOffer | null | undefined, todayIso?: string): boolean {
  if (!offer?.isPackage || offer.id === 'none' || !offer.services?.length) return false;
  const today = todayIso || todayIsoLocalNow();
  const start = offer.startsAt ? toDateInputValue(offer.startsAt) : '';
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return false;
  // Must still be before the package first day (day before visit-1 window opens, or earlier)
  if (today >= start) return false;
  if (offer.endsAt) {
    const end = toDateInputValue(offer.endsAt);
    if (end && /^\d{4}-\d{2}-\d{2}$/.test(end) && end < start) return false;
  }
  return true;
}

/** Packages POS can offer now (linked services, first day not started yet). */
export function listPosPackages(todayIso?: string) {
  const today = todayIso || todayIsoLocalNow();
  return POS_DATA.offers.filter((o) => isPosPackageBookable(o, today));
}

/** Non-package percent/fixed promos usable on free-form service bookings. */
export function listPosPromoOffers() {
  return POS_DATA.offers.filter(
    (o) =>
      o.id !== 'none' &&
      !o.isPackage &&
      (o.type === 'percent' || o.type === 'fixed') &&
      Number(o.value) > 0
  );
}

function emptyOrderLine(serviceId: string): OrderLine {
  return {
    serviceId,
    proId: null,
    preferenceMode: null,
    preferredProId: null,
  };
}

/** Services linked to a specific package visit day (website day_number filter). */
export function packageDayLines(offerId: string, dayNumber: number): OrderLine[] {
  const offer = POS_DATA.offers.find((o) => o.id === offerId);
  if (!offer?.services?.length) return [];
  const day = Math.max(1, dayNumber || 1);
  let links = offer.services.filter((s) => (s.dayNumber || 1) === day);
  // Single-day packages sometimes store all links as day 1 only
  if (!links.length && day === 1) links = offer.services;
  const seen = new Set<string>();
  const lines: OrderLine[] = [];
  for (const link of links) {
    if (!link.serviceId || seen.has(link.serviceId)) continue;
    if (!POS_DATA.services.some((s) => s.id === link.serviceId)) continue;
    seen.add(link.serviceId);
    lines.push(emptyOrderLine(link.serviceId));
  }
  return lines;
}

export function packageDay1Lines(offerId: string): OrderLine[] {
  return packageDayLines(offerId, 1);
}

function shiftIsoDate(iso: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const cursor = new Date(y, m - 1, d, 12, 0, 0, 0);
  cursor.setDate(cursor.getDate() + days);
  const yy = cursor.getFullYear();
  const mm = String(cursor.getMonth() + 1).padStart(2, '0');
  const dd = String(cursor.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function todayIsoLocal(): string {
  return todayIsoLocalNow();
}

/** Website getDealSequenceMinDate — visit N must be after visit N-1 and ≥ max(today, offer start). */
export function packageVisitMinDate(
  visits: PosPackageVisit[],
  dayNumber: number,
  offer?: PosOffer | null
): string {
  const today = todayIsoLocal();
  const offerStart = offer?.startsAt ? toDateInputValue(offer.startsAt) : '';
  let min = offerStart && offerStart > today ? offerStart : today;
  const prev = visits.find((v) => v.dayNumber === dayNumber - 1)?.date;
  if (prev && /^\d{4}-\d{2}-\d{2}$/.test(prev)) {
    const afterPrev = shiftIsoDate(prev, 1);
    if (afterPrev > min) min = afterPrev;
  }
  return min;
}

/**
 * Soft upper bound for a visit date (offer end only).
 * Do NOT cap visit N by visit N+1 — that locked Visit 1 to "Today" after consecutive seeding.
 * Sequence is enforced by packageVisitMinDate (later visits) + setPackageVisitDate clearing
 * later visits when an earlier date moves forward + validatePackageSchedule.
 */
export function packageVisitMaxDate(
  _visits: PosPackageVisit[],
  _dayNumber: number,
  offer?: PosOffer | null
): string | null {
  const offerEnd = offer?.endsAt ? toDateInputValue(offer.endsAt) : '';
  return offerEnd && /^\d{4}-\d{2}-\d{2}$/.test(offerEnd) ? offerEnd : null;
}

/** Total service minutes for a visit's lines (open-hours capacity checks). */
export function linesDurationMinutes(lines: { serviceId: string }[] | null | undefined): number {
  if (!lines?.length) return 0;
  return lines.reduce(
    (a, l) => a + (POS_DATA.services.find((s) => s.id === l.serviceId)?.duration || 0),
    0
  );
}

export function seedPackageVisitDates(
  day1Iso: string,
  totalDays: number
): Record<number, string> {
  const days = Math.max(1, Math.min(30, Math.round(totalDays) || 1));
  const out: Record<number, string> = { 1: day1Iso };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day1Iso) || days <= 1) return out;
  for (let n = 2; n <= days; n++) {
    out[n] = shiftIsoDate(out[n - 1], 1);
  }
  return out;
}

export function datesFromPackageVisits(visits: PosPackageVisit[]): Record<number, string> {
  const out: Record<number, string> = {};
  visits.forEach((v) => {
    if (v.date) out[v.dayNumber] = v.date;
  });
  return out;
}

/** Build full package visit plan (website daySelections). Visit 1 defaults to offer start (not before). */
export function buildPackageVisits(offerId: string, day1Iso?: string): PosPackageVisit[] {
  const offer = POS_DATA.offers.find((o) => o.id === offerId);
  const totalDays = Math.max(1, Math.min(30, Number(offer?.totalDays) || 1));
  const offerStart = offer?.startsAt ? toDateInputValue(offer.startsAt) : '';
  const today = todayIsoLocalNow();
  let startIso = day1Iso && /^\d{4}-\d{2}-\d{2}$/.test(day1Iso) ? day1Iso : today;
  if (offerStart && offerStart > startIso) startIso = offerStart;
  if (startIso < today) startIso = today;
  const dates = seedPackageVisitDates(startIso, totalDays);
  const visits: PosPackageVisit[] = [];
  for (let d = 1; d <= totalDays; d++) {
    visits.push({
      dayNumber: d,
      date: dates[d] || startIso,
      time: null,
      lines: clearProAssignments(packageDayLines(offerId, d)),
    });
  }
  return visits;
}

/**
 * Build free-form multi-day visits from packed lines (website duration split).
 * `packed` should already have day_number assignments from packLinesIntoDays / planner.
 */
export function buildDurationSplitVisits(
  packed: Array<OrderLine & { day_number?: number }>,
  totalDays: number,
  day1Iso?: string
): PosPackageVisit[] {
  const days = Math.max(2, Math.min(7, Math.round(totalDays) || 2));
  const today = todayIsoLocalNow();
  let startIso = day1Iso && /^\d{4}-\d{2}-\d{2}$/.test(day1Iso) ? day1Iso : today;
  if (startIso < today) startIso = today;
  const dates = seedPackageVisitDates(startIso, days);
  const visits: PosPackageVisit[] = [];
  for (let d = 1; d <= days; d++) {
    const dayLines = packed
      .filter((l) => Math.max(1, Number(l.day_number) || 1) === d)
      .map((l) => ({
        serviceId: l.serviceId,
        proId: null as string | null,
        preferenceMode: null as OrderLine['preferenceMode'],
        preferredProId: null as string | null,
      }));
    visits.push({
      dayNumber: d,
      date: dates[d] || startIso,
      time: null,
      lines: dayLines,
    });
  }
  return visits;
}

/** Apply a confirmed duration-split plan onto order state. */
export function applyDurationSplitPlan(
  state: PosOrderState,
  packed: Array<OrderLine & { day_number?: number }>,
  totalDays: number,
  day1Iso?: string
): PosOrderState {
  const visits = buildDurationSplitVisits(packed, totalDays, day1Iso || state.dateValue);
  const visit1 = visits.find((v) => v.dayNumber === 1) || visits[0];
  return {
    ...state,
    catalogMode: 'services',
    offer: 'none',
    isDurationSplit: true,
    serviceSchedulingMode: 'continuous',
    packageVisits: visits,
    activePackageDay: 1,
    packageVisitDates: datesFromPackageVisits(visits),
    lines: (visit1?.lines || []).map((l) => ({
      ...l,
      scheduledTime: null,
    })),
    dateValue: visit1?.date || state.dateValue,
    date: visit1?.date || state.date,
    time: null,
  };
}

/** Clear duration-split multi-visit plan (e.g. when re-editing services). */
export function clearDurationSplit(state: PosOrderState): PosOrderState {
  if (!state.isDurationSplit && !(state.packageVisits?.length && state.catalogMode === 'services')) {
    return state;
  }
  const allLines =
    state.packageVisits?.length > 0
      ? state.packageVisits.flatMap((v) =>
          v.lines.map((l) => ({
            ...l,
            proId: null,
            preferredProId: null,
            preferenceMode: null,
            scheduledTime: null,
          }))
        )
      : state.lines.map((l) => ({
          ...l,
          proId: null,
          preferredProId: null,
          preferenceMode: null,
          scheduledTime: null,
        }));
  return {
    ...state,
    isDurationSplit: false,
    serviceSchedulingMode: 'continuous',
    packageVisits: [],
    activePackageDay: 1,
    packageVisitDates: {},
    lines: allLines,
    time: null,
  };
}

/** Persist desk lines/time/date into the active package / duration-split visit. */
export function persistActivePackageVisit(state: PosOrderState): PosOrderState {
  if (!usesMultiVisitSchedule(state) || !state.packageVisits?.length) return state;
  const day = Math.max(1, state.activePackageDay || 1);
  const packageVisits = state.packageVisits.map((v) =>
    v.dayNumber === day
      ? {
          ...v,
          date: state.dateValue || v.date,
          time: state.time,
          lines: state.lines.map((l) => ({ ...l })),
        }
      : v
  );
  return {
    ...state,
    packageVisits,
    packageVisitDates: datesFromPackageVisits(packageVisits),
  };
}

/** Switch active package / duration-split visit (website activeSchedulingDay). */
export function switchActivePackageDay(state: PosOrderState, dayNumber: number): PosOrderState {
  if (!usesMultiVisitSchedule(state) || !state.packageVisits?.length) {
    return { ...state, activePackageDay: dayNumber };
  }
  const persisted = persistActivePackageVisit(state);
  const visit = persisted.packageVisits.find((v) => v.dayNumber === dayNumber);
  if (!visit) return { ...persisted, activePackageDay: dayNumber };
  return {
    ...persisted,
    activePackageDay: dayNumber,
    lines: visit.lines.map((l) => ({ ...l })),
    time: visit.time,
    dateValue: visit.date,
    date: visit.date,
  };
}

function visitNeedsProfessionals(visit: { lines: OrderLine[] } | undefined): boolean {
  return Boolean(visit?.lines?.length && visit.lines.some((l) => !l.proId));
}

/** First visit (by day number) that still needs a professional assignment. */
export function firstIncompleteProfessionalVisitDay(state: PosOrderState): number | null {
  if (!usesMultiVisitSchedule(state) || !state.packageVisits?.length) return null;
  const ordered = [...state.packageVisits].sort((a, b) => a.dayNumber - b.dayNumber);
  const hit = ordered.find((v) => visitNeedsProfessionals(v));
  return hit ? hit.dayNumber : null;
}

/** Next incomplete visit after `afterDay` (exclusive), for auto-advance on Pros step. */
export function nextIncompleteProfessionalVisitDay(
  state: PosOrderState,
  afterDay: number
): number | null {
  if (!usesMultiVisitSchedule(state) || !state.packageVisits?.length) return null;
  const ordered = [...state.packageVisits].sort((a, b) => a.dayNumber - b.dayNumber);
  const hit = ordered.find((v) => v.dayNumber > afterDay && visitNeedsProfessionals(v));
  return hit ? hit.dayNumber : null;
}

/** Focus Pros step on the earliest incomplete visit (defaults to visit 1). */
export function focusProfessionalsOnFirstIncompleteVisit(state: PosOrderState): PosOrderState {
  if (!usesMultiVisitSchedule(state) || (state.packageVisits?.length || 0) < 2) return state;
  const target = firstIncompleteProfessionalVisitDay(state) ?? 1;
  if ((state.activePackageDay || 1) === target) return state;
  return switchActivePackageDay(state, target);
}

/**
 * Set date for a package visit; clears invalid later visits (website clearInvalidLaterDealDays)
 * and clears that visit's time + pro assignments.
 */
export function setPackageVisitDate(
  state: PosOrderState,
  dayNumber: number,
  dateIso: string
): PosOrderState {
  const offer = selectedPosOffer(state);
  let base = persistActivePackageVisit(state);
  let visits = (base.packageVisits || []).map((v) => {
    if (v.dayNumber !== dayNumber) return v;
    return {
      ...v,
      date: dateIso,
      time: null,
      lines: clearProAssignments(v.lines),
    };
  });
  // Clear later visits that are no longer strictly after this date
  visits = visits.map((v) => {
    if (v.dayNumber <= dayNumber) return v;
    if (v.date && v.date <= dateIso) {
      return {
        ...v,
        date: '',
        time: null,
        lines: clearProAssignments(v.lines),
      };
    }
    return v;
  });
  // Re-seed empty later dates as consecutive after previous (desk convenience; still editable)
  for (let i = 0; i < visits.length; i++) {
    const v = visits[i];
    if (v.dayNumber <= dayNumber) continue;
    if (v.date) continue;
    const prev = visits[i - 1]?.date;
    if (!prev) continue;
    let next = shiftIsoDate(prev, 1);
    const max = offer?.endsAt ? toDateInputValue(offer.endsAt) : '';
    if (max && next > max) next = '';
    visits[i] = {
      ...v,
      date: next,
      time: null,
      lines: clearProAssignments(v.lines),
    };
  }

  base = {
    ...base,
    packageVisits: visits,
    packageVisitDates: datesFromPackageVisits(visits),
  };
  const active = visits.find((v) => v.dayNumber === (base.activePackageDay || 1));
  if (active && (base.activePackageDay || 1) === dayNumber) {
    return {
      ...base,
      dateValue: active.date,
      date: active.date,
      time: null,
      lines: active.lines.map((l) => ({ ...l })),
    };
  }
  if (active) {
    return {
      ...base,
      dateValue: active.date || base.dateValue,
      date: active.date || base.date,
      time: active.time,
      lines: active.lines.map((l) => ({ ...l })),
    };
  }
  return base;
}

export function setPackageVisitTime(
  state: PosOrderState,
  dayNumber: number,
  time: string | null
): PosOrderState {
  let base = persistActivePackageVisit(state);
  const visits = base.packageVisits.map((v) =>
    v.dayNumber === dayNumber
      ? { ...v, time, lines: clearProAssignments(v.lines) }
      : v
  );
  base = {
    ...base,
    packageVisits: visits,
    packageVisitDates: datesFromPackageVisits(visits),
  };
  if ((base.activePackageDay || 1) === dayNumber) {
    return { ...base, time, lines: clearProAssignments(base.lines) };
  }
  return base;
}

/** Website-aligned package / duration-split schedule rules. */
export function validatePackageSchedule(state: PosOrderState): { ok: true } | { ok: false; message: string } {
  const offer = selectedPosOffer(state);
  const isSplit = Boolean(state.isDurationSplit && state.packageVisits?.length);
  const isPackage = Boolean(offer?.isPackage);
  if (!isSplit && !isPackage) return { ok: true };
  const visits = state.packageVisits?.length
    ? persistActivePackageVisit(state).packageVisits
    : [];
  if (!visits.length) {
    return { ok: false, message: isSplit ? 'Split services across days first' : 'Select a package first' };
  }
  for (let i = 0; i < visits.length; i++) {
    const v = visits[i];
    if (!v.date || !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) {
      return { ok: false, message: `Set a date for visit ${v.dayNumber}` };
    }
    if (isPackage && !isSplit && !isDateWithinOfferWindow(v.date, offer.startsAt, offer.endsAt)) {
      return {
        ok: false,
        message: `Visit ${v.dayNumber} must fall within the package validity window`,
      };
    }
    if (v.date < todayIsoLocal()) {
      return { ok: false, message: `Visit ${v.dayNumber} cannot be in the past` };
    }
    if (i > 0) {
      const prev = visits[i - 1];
      if (!prev.date || v.date <= prev.date) {
        return {
          ok: false,
          message: `Visit ${v.dayNumber} must be after visit ${prev.dayNumber} (same as website package booking)`,
        };
      }
    }
    if (!v.time) {
      return { ok: false, message: `Choose a start time for visit ${v.dayNumber}` };
    }
    if (!isStartTimeStillBookable(v.date, v.time)) {
      return {
        ok: false,
        message: `Visit ${v.dayNumber} start time has passed — pick a later time or another date`,
      };
    }
    if (!v.lines.length) {
      return { ok: false, message: `Visit ${v.dayNumber} has no bookable services` };
    }
  }
  return { ok: true };
}

export function validatePackagePros(state: PosOrderState): { ok: true } | { ok: false; message: string } {
  const offer = selectedPosOffer(state);
  const isSplit = Boolean(state.isDurationSplit && state.packageVisits?.length);
  if (!isSplit && !offer?.isPackage) return { ok: true };
  const visits = persistActivePackageVisit(state).packageVisits || [];
  for (const v of visits) {
    if (!v.lines.length) {
      return { ok: false, message: `Visit ${v.dayNumber} has no services` };
    }
    if (v.lines.some((l) => !l.proId)) {
      return {
        ok: false,
        message: `Assign an available professional for every service on visit ${v.dayNumber}`,
      };
    }
  }
  return { ok: true };
}

/** Manual desk discount amount, capped so total never goes below $0. */
export function manualDiscountAmount(
  base: number,
  mode: 'percent' | 'fixed' | string | null | undefined,
  value: number | null | undefined
): number {
  const baseN = Math.max(0, Number(base) || 0);
  const raw = Math.max(0, Number(value) || 0);
  if (baseN <= 0.009 || raw <= 0) return 0;
  if (mode === 'fixed') return Math.min(baseN, Number(raw.toFixed(2)));
  const pct = Math.min(100, raw);
  return Math.min(baseN, Number(((baseN * pct) / 100).toFixed(2)));
}

export type DurationSplitVisitPayment = {
  dayNumber: number;
  date: string;
  time: string | null;
  /** Visit amount before manual discount */
  subtotal: number;
  /** Share of manual discount on this visit */
  discount: number;
  /** Visit amount after discount */
  total: number;
};

/**
 * Per-visit payment breakdown for duration-split multi-day POS bookings.
 * Manual discount is split across visits by each visit's share of the combined subtotal
 * (same remainder-on-last-visit rule as submitPosBooking).
 * Pass `visitSubtotals` (e.g. per-day quote totals) to match what gets saved.
 */
export function durationSplitPaymentBreakdown(
  state: PosOrderState,
  visitSubtotals?: number[] | null
): {
  visits: DurationSplitVisitPayment[];
  subtotal: number;
  discount: number;
  total: number;
} | null {
  if (!state.isDurationSplit || !(state.packageVisits?.length > 1)) return null;
  const snap = persistActivePackageVisit(state);
  const ordered = [...(snap.packageVisits || [])].sort((a, b) => a.dayNumber - b.dayNumber);
  const visitsRaw = ordered.map((v, i) => {
    const catalogSum = v.lines.reduce(
      (sum, l) => sum + (Number(POS_DATA.services.find((s) => s.id === l.serviceId)?.price) || 0),
      0
    );
    const quoted =
      visitSubtotals && Number.isFinite(Number(visitSubtotals[i]))
        ? Number(visitSubtotals[i])
        : catalogSum;
    return {
      dayNumber: v.dayNumber,
      date: v.date || '',
      time: v.time,
      subtotal: Math.max(0, Number(quoted.toFixed(2))),
    };
  });
  const subtotal = Number(visitsRaw.reduce((a, v) => a + v.subtotal, 0).toFixed(2));
  const discount = manualDiscountAmount(
    subtotal,
    state.manualDiscountMode,
    state.manualDiscountValue
  );

  let allocated = 0;
  const visits: DurationSplitVisitPayment[] = visitsRaw.map((v, i) => {
    let visitDisc = 0;
    if (discount > 0.009 && subtotal > 0.009) {
      if (i === visitsRaw.length - 1) {
        visitDisc = Math.max(0, Number((discount - allocated).toFixed(2)));
      } else {
        visitDisc = Number(((v.subtotal / subtotal) * discount).toFixed(2));
        allocated += visitDisc;
      }
    }
    visitDisc = Math.min(v.subtotal, visitDisc);
    return {
      ...v,
      discount: visitDisc,
      total: Math.max(0, Number((v.subtotal - visitDisc).toFixed(2))),
    };
  });

  return {
    visits,
    subtotal,
    discount,
    total: Math.max(0, Number((subtotal - discount).toFixed(2))),
  };
}

export function totals(state: PosOrderState) {
  const o = selectedPosOffer(state);
  const tip = Number(state.tip) || 0;
  const voucher = Number(state.voucher) || 0;

  // Package quote from catalog (authoritative for Live order until submit re-quotes)
  if (o?.isPackage && o.pricing && !state.isDurationSplit) {
    const subtotal = Number(o.pricing.original ?? o.pricing.total ?? 0);
    const packageTotal = Number(o.pricing.total ?? o.pricing.discounted ?? subtotal);
    const disc = Math.max(0, subtotal - packageTotal) + voucher;
    return {
      subtotal,
      disc: Math.min(subtotal, disc),
      total: Math.max(0, packageTotal - voucher) + tip,
    };
  }

  // Duration-split: sum every visit's services (active day alone undercounts)
  const pricedLines =
    state.isDurationSplit && state.packageVisits?.length
      ? persistActivePackageVisit(state).packageVisits.flatMap((v) => v.lines)
      : state.lines;

  const subtotal = pricedLines.reduce(
    (a, l) => a + (POS_DATA.services.find((s) => s.id === l.serviceId)?.price || 0),
    0
  );
  let disc = o.type === 'percent' ? (subtotal * o.value) / 100 : o.type === 'fixed' ? o.value : 0;
  disc = Math.min(subtotal, disc + voucher);
  return { subtotal, disc, total: subtotal - disc + tip };
}

export function orderBaseTotal(o: Pick<ExistingOrder, 'lines' | 'offer' | 'voucher' | 'tip'> | PosOrderState) {
  const subtotal = (o.lines || []).reduce((a, l) => {
    const price = POS_DATA.services.find((s) => s.id === l.serviceId)?.price;
    return a + (Number(price) || 0);
  }, 0);
  const off = POS_DATA.offers.find((x) => x.id === o.offer) || POS_DATA.offers[0];
  let disc = off?.type === 'percent' ? (subtotal * off.value) / 100 : off?.type === 'fixed' ? off.value : 0;
  disc = Math.min(subtotal, disc + (Number(o.voucher) || 0));
  return subtotal - disc + (Number(o.tip) || 0);
}

/** Existing Orders list: prefer stored appointment total; catalog reprice only as last resort. */
export function existingOrderDisplayTotal(
  o: Pick<ExistingOrder, 'totalAmount' | 'lines' | 'offer' | 'voucher' | 'tip'>
) {
  const stored = Number(o.totalAmount);
  // Treat explicit $0 as empty when the visit still has priced lines (legacy
  // duration-split siblings were saved with total_amount=0).
  if (Number.isFinite(stored) && stored > 0.009) return stored;
  const fromLines = orderBaseTotal(o);
  if (fromLines > 0.009) return fromLines;
  if (Number.isFinite(stored) && stored >= 0 && o.totalAmount != null) return stored;
  return fromLines;
}

export function stepValid(state: PosOrderState, i: number) {
  if (i === 0) return !!state.source;
  if (i === 1) {
    if (state.client) {
      return Boolean(String(state.client.name || '').trim() && String(state.client.phone || '').trim());
    }
    if (state.guest && state.guestProfile) {
      return Boolean(
        String(state.guestProfile.name || '').trim() &&
          String(state.guestProfile.phone || '').trim() &&
          String(state.guestProfile.email || '').trim()
      );
    }
    return false;
  }
  if (i === 2) {
    if (state.catalogMode === 'packages') {
      const offer = selectedPosOffer(state);
      return (
        !!state.offer &&
        state.offer !== 'none' &&
        state.lines.length > 0 &&
        Boolean(offer?.isPackage) &&
        isPosPackageBookable(offer)
      );
    }
    return state.lines.length > 0 && (state.offer === 'none' || !selectedPosOffer(state)?.isPackage);
  }
  if (i === 3) {
    if (usesMultiVisitSchedule(state)) {
      return validatePackageSchedule(state).ok;
    }
    if (isPosPerServiceMode(state)) {
      return validatePerServiceSchedule(state).ok;
    }
    // Active-day bounds: start + sequential duration must finish before close;
    // same-day starts must still be in the future (with lead time).
    return (
      !!state.time &&
      !!state.dateValue &&
      visitFitsDayOpenWindow(state) &&
      isStartTimeStillBookable(state.dateValue, state.time)
    );
  }
  if (i === 4) {
    if (usesMultiVisitSchedule(state)) {
      return validatePackagePros(state).ok;
    }
    return state.lines.length > 0 && state.lines.every((l) => !!l.proId);
  }
  // Benefits step removed — index 5 is Payment (was 6)
  if (i === 5) {
    const method = String(state.payment || '').toLowerCase();
    const treatment = String(state.paymentTreatment || '');
    if (!(treatment === 'Pay now' || treatment === 'Pay after service')) return false;
    if (!(method === 'cash' || method === 'card')) return false;
    const offer = selectedPosOffer(state);
    if (offer?.isPackage && offer.paymentMethods && offer.paymentMethods !== 'both') {
      return method === offer.paymentMethods;
    }
    return true;
  }
  return true;
}

/** All required steps for create/complete (source through pros + payment). */
export function canCompletePosOrder(state: PosOrderState) {
  return [0, 1, 2, 3, 4, 5].every((i) => stepValid(state, i));
}

export function changeFinancials(state: PosOrderState): ChangeFinancials | null {
  if (!state.changeMode || !state.originalOrder) return null;
  const originalTotal = orderBaseTotal(state.originalOrder);
  const revisedTotal = totals(state).total;
  const delta = revisedTotal - originalTotal;
  const paid = Number(state.originalPaidAmount || 0);
  const result: ChangeFinancials = {
    originalTotal,
    revisedTotal,
    delta,
    paid,
    reduction: Math.max(0, -delta),
    cancellationFee: 0,
    settlementBalance: 0,
    remainingDue: 0,
    policyBand: null,
    gatewayFeePercent: CHANGE_POLICY.gatewayFeePercent,
    action: 'No financial change',
  };
  if (delta > 0) {
    result.remainingDue = Math.max(0, revisedTotal - paid);
    result.action =
      result.remainingDue > 0
        ? 'Collect additional amount / update balance'
        : 'Booking value increased but existing payment still covers it';
  } else if (delta < 0) {
    const hours = Number(state.originalOrder.appointmentHoursAway ?? 48);
    const band =
      CHANGE_POLICY.bands.find((b) => hours >= b.minHours) ||
      CHANGE_POLICY.bands[CHANGE_POLICY.bands.length - 1];
    result.policyBand = band;
    result.cancellationFee = result.reduction * (band.feePercent / 100);
    const adjustedBookingValue = revisedTotal + result.cancellationFee;
    const accountDifference = paid - adjustedBookingValue;
    result.settlementBalance = Math.max(0, accountDifference);
    result.remainingDue = Math.max(0, -accountDifference);
    result.action =
      result.settlementBalance > 0
        ? 'Settlement required'
        : result.remainingDue > 0
          ? 'Booking reduced, but paid amount does not yet exceed the adjusted amount due'
          : 'Price reduction fully absorbed by policy / existing balance';
  }
  return result;
}

export function settlementPreview(state: PosOrderState): SettlementPreview {
  const f = changeFinancials(state);
  if (!f || f.settlementBalance <= 0) {
    return {
      refundGross: 0,
      gatewayFee: 0,
      refundNet: 0,
      credit: 0,
      futureDeposit: 0,
      resolved: 0,
      unallocated: 0,
    };
  }
  const balance = f.settlementBalance;
  let refundGross = 0;
  let credit = 0;
  let futureDeposit = 0;
  if (state.settlementMethod === 'refund') refundGross = balance;
  if (state.settlementMethod === 'credit') credit = balance;
  if (state.settlementMethod === 'future') futureDeposit = balance;
  if (state.settlementMethod === 'split') {
    refundGross = Math.max(0, Math.min(balance, Number(state.settlementRefund) || 0));
    credit = Math.max(0, balance - refundGross);
  }
  const gatewayApplies = ['Card', 'Online'].includes(state.originalOrder?.payment || '');
  const gatewayFee = gatewayApplies ? refundGross * (CHANGE_POLICY.gatewayFeePercent / 100) : 0;
  const refundNet = Math.max(0, refundGross - gatewayFee);
  const resolved = refundGross + credit + futureDeposit;
  const unallocated = Math.max(0, balance - resolved);
  return { refundGross, gatewayFee, refundNet, credit, futureDeposit, resolved, unallocated };
}

export function settlementIsReady(state: PosOrderState) {
  const f = changeFinancials(state);
  if (!f || f.settlementBalance <= 0) return true;
  const p = settlementPreview(state);
  return !!state.settlementMethod && p.unallocated < 0.01 && p.resolved > 0;
}

export function settlementMethodLabel(method: SettlementMethod) {
  return (
    (
      {
        refund: 'Refund to original payment method',
        credit: 'Customer Credit Wallet',
        future: 'Future Booking Deposit',
        split: 'Split Refund + Customer Credit',
      } as Record<string, string>
    )[method || ''] || 'Settlement'
  );
}

export function settlementCanUndo(state: PosOrderState) {
  if (!state.settlementProcessed || !state.settlementReference) return false;
  return settlementPreview(state).refundGross <= 0;
}

export function clearProAssignments(lines: OrderLine[]): OrderLine[] {
  return lines.map((l) => ({ ...l, proId: null }));
}

/** Drop per-service start times (Together mode / cart edits). */
export function clearLineScheduledTimes(lines: OrderLine[]): OrderLine[] {
  return lines.map((l) => ({ ...l, scheduledTime: null }));
}

export function applyPreferredRecovery(
  state: PosOrderState,
  lineIndex: number,
  proId: string,
  serviceStart: number,
  mode: 'required' | 'preferred'
) {
  const r = preferredRecoveryPreview(state, lineIndex, proId, serviceStart);
  const lines = state.lines.map((l, i) => {
    if (i === lineIndex) {
      return { ...l, proId, preferredProId: proId, preferenceMode: mode };
    }
    if (!l.proId) return l;
    const probe = { ...state, time: clock(r.visitStart), lines: state.lines.map((x, idx) => (idx === lineIndex ? { ...x, proId } : x)) };
    if (!isAvailable(probe, l.proId, i)) return { ...l, proId: null };
    return l;
  });
  let cleared = 0;
  lines.forEach((l, i) => {
    if (i !== lineIndex && state.lines[i].proId && !l.proId) cleared++;
  });
  return {
    next: { ...state, time: clock(r.visitStart), lines } as PosOrderState,
    cleared,
    name: r.p.name,
    at: clock(serviceStart),
  };
}
