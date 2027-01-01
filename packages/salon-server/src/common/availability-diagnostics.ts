/**
 * Personalized availability diagnostics (free windows, empty reasons, max bookable).
 *
 * Overlap rule (half-open [start, end) in minutes):
 *   A overlaps B iff aStart < bEnd && bStart < aEnd
 * Equal endpoints do NOT overlap — a service ending at 13:30 may start a visit
 * that begins at 13:30. Must stay aligned with slot generation / booking create.
 */

export type AvailabilityEmptyReason =
  | "NONE"
  | "SALON_CLOSED"
  | "PRO_OFF"
  | "PRO_INACTIVE"
  | "FULLY_BOOKED"
  | "DURATION_EXCEEDS_SHIFT"
  | "INSUFFICIENT_REMAINING_DURATION"
  | "USER_OVERLAP_ONLY"
  | "LEAD_TIME";

export type MinuteInterval = { start: number; end: number };

export type ClockInterval = { start: string; end: string };

export type UserBusyInterval = {
  start: string;
  end: string;
  appointmentId?: string | null;
  referenceId?: string | null;
  professionalId?: string | null;
  professionalName?: string | null;
  /** Legacy snake_case (backward compatible). */
  appointment_id?: string | null;
  start_time?: string;
  end_time?: string;
  salon_id?: string | null;
};

export type ProfessionalDiagnostics = {
  professionalId: string;
  professionalName: string | null;
  open: boolean;
  shiftStart: string | null;
  shiftEnd: string | null;
  effectiveStart: string | null;
  effectiveEnd: string | null;
  slotsCount: number;
  emptyReason: AvailabilityEmptyReason;
  freeWindows: ClockInterval[];
  maxBookableMinutes: number;
  maxBookableBeforeUserBusyMinutes: number;
  maxBookableAfterUserBusyMinutes: number;
  canFitRequestedDuration: boolean | null;
};

export type AvailabilityDiagnosticsSummary = {
  emptyReason: AvailabilityEmptyReason;
  blockingUserBusy: ClockInterval | null;
  selectedProfessionalMaxBookableMinutes: number;
  bestAlternative: {
    professionalId: string;
    professionalName: string | null;
    shiftEnd: string | null;
    effectiveEnd: string | null;
    maxBookableMinutes: number;
    maxBookableAfterUserBusyMinutes: number;
  } | null;
  hints: {
    withSelectedProfessionalMaxMinutes: number;
    withSalonCloseMaxMinutes: number;
    suggestChangeProfessional: boolean;
  };
};

export type AvailabilityDiagnostics = {
  date: string;
  requestedDurationMinutes: number | null;
  salonOpen: string | null;
  salonClose: string | null;
  userBusy: Array<{
    start: string;
    end: string;
    appointmentId?: string | null;
    referenceId?: string | null;
    professionalId?: string | null;
    professionalName?: string | null;
  }>;
  selectedProfessionalId: string | null;
  professionals: ProfessionalDiagnostics[];
  summary: AvailabilityDiagnosticsSummary;
};

/** Minutes → HH:MM:00 */
export function minutesToClock(totalMinutes: number): string {
  const wrapped = ((Math.floor(totalMinutes) % (24 * 60)) + 24 * 60) % (24 * 60);
  const hh = String(Math.floor(wrapped / 60)).padStart(2, "0");
  const mm = String(wrapped % 60).padStart(2, "0");
  return `${hh}:${mm}:00`;
}

/** HH:MM or HH:MM:SS → minutes from midnight */
export function clockToMinutes(value: string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const raw = String(value).trim();
  const m = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
  return h * 60 + min;
}

/** Half-open overlap: [aStart,aEnd) ∩ [bStart,bEnd) nonempty. */
export function intervalsOverlapHalfOpen(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function mergeIntervals(intervals: MinuteInterval[]): MinuteInterval[] {
  const sorted = intervals
    .filter((i) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (!sorted.length) return [];
  const out: MinuteInterval[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = out[out.length - 1];
    if (cur.start <= last.end) {
      last.end = Math.max(last.end, cur.end);
    } else {
      out.push({ ...cur });
    }
  }
  return out;
}

/** Subtract blockers from a base window; returns contiguous free intervals. */
export function subtractIntervals(
  base: MinuteInterval,
  blockers: MinuteInterval[],
): MinuteInterval[] {
  if (!(base.end > base.start)) return [];
  let free: MinuteInterval[] = [{ ...base }];
  const merged = mergeIntervals(blockers);
  for (const block of merged) {
    const next: MinuteInterval[] = [];
    for (const seg of free) {
      if (!intervalsOverlapHalfOpen(seg.start, seg.end, block.start, block.end)) {
        next.push(seg);
        continue;
      }
      if (block.start > seg.start) {
        next.push({ start: seg.start, end: Math.min(block.start, seg.end) });
      }
      if (block.end < seg.end) {
        next.push({ start: Math.max(block.end, seg.start), end: seg.end });
      }
    }
    free = next.filter((s) => s.end > s.start);
  }
  return free;
}

/**
 * Intersect professional shift with salon open hours.
 * If salon hours unavailable / not provided, effective = shift.
 * If salon closed → null effective (caller sets SALON_CLOSED).
 */
export function intersectShiftWithSalon(input: {
  shiftStartMin: number | null;
  shiftEndMin: number | null;
  salonOpenMin: number | null;
  salonCloseMin: number | null;
  salonClosed: boolean;
}): {
  effectiveStartMin: number | null;
  effectiveEndMin: number | null;
  salonClosed: boolean;
} {
  if (input.salonClosed) {
    return { effectiveStartMin: null, effectiveEndMin: null, salonClosed: true };
  }
  if (input.shiftStartMin == null || input.shiftEndMin == null) {
    return { effectiveStartMin: null, effectiveEndMin: null, salonClosed: false };
  }
  if (
    input.salonOpenMin == null ||
    input.salonCloseMin == null ||
    !(input.salonCloseMin > input.salonOpenMin)
  ) {
    return {
      effectiveStartMin: input.shiftStartMin,
      effectiveEndMin: input.shiftEndMin,
      salonClosed: false,
    };
  }
  const start = Math.max(input.shiftStartMin, input.salonOpenMin);
  const end = Math.min(input.shiftEndMin, input.salonCloseMin);
  if (!(end > start)) {
    return { effectiveStartMin: null, effectiveEndMin: null, salonClosed: false };
  }
  return { effectiveStartMin: start, effectiveEndMin: end, salonClosed: false };
}

export function computeFreeWindows(input: {
  effectiveStartMin: number;
  effectiveEndMin: number;
  /** Same-day lead: no booking may *start* before this (minutes). */
  leadCutoffMin: number;
  breaks: MinuteInterval[];
  proBusy: MinuteInterval[];
  userBusy: MinuteInterval[];
}): MinuteInterval[] {
  const bookableStart = Math.max(input.effectiveStartMin, input.leadCutoffMin);
  if (!(input.effectiveEndMin > bookableStart)) return [];
  const base: MinuteInterval = { start: bookableStart, end: input.effectiveEndMin };
  return subtractIntervals(base, [...input.breaks, ...input.proBusy, ...input.userBusy]);
}

export function longestWindowMinutes(windows: MinuteInterval[]): number {
  let max = 0;
  for (const w of windows) max = Math.max(max, w.end - w.start);
  return max;
}

/**
 * Split max bookable relative to the first user-busy interval that intersects
 * the effective bookable span (after lead). Before = windows ending at/before
 * that busy start; after = windows starting at/after that busy end.
 */
export function maxBookableAroundUserBusy(
  freeWindows: MinuteInterval[],
  userBusy: MinuteInterval[],
  effectiveStartMin: number,
  effectiveEndMin: number,
  leadCutoffMin: number,
): { before: number; after: number; blocking: MinuteInterval | null } {
  const bookableStart = Math.max(effectiveStartMin, leadCutoffMin);
  const relevant = mergeIntervals(userBusy).filter((b) =>
    intervalsOverlapHalfOpen(bookableStart, effectiveEndMin, b.start, b.end),
  );
  if (!relevant.length) {
    const max = longestWindowMinutes(freeWindows);
    return { before: max, after: max, blocking: null };
  }
  // Prefer the busy block that leaves the smallest leftover after it (explains empty UI).
  let bestBlocking = relevant[0];
  let bestAfter = -1;
  for (const b of relevant) {
    const afterLen = Math.max(0, effectiveEndMin - Math.max(b.end, bookableStart));
    if (bestAfter < 0 || afterLen < bestAfter) {
      bestAfter = afterLen;
      bestBlocking = b;
    }
  }
  let before = 0;
  let after = 0;
  for (const w of freeWindows) {
    if (w.end <= bestBlocking.start) before = Math.max(before, w.end - w.start);
    if (w.start >= bestBlocking.end) after = Math.max(after, w.end - w.start);
    // Window entirely on one side already covered; partial straddles shouldn't exist
    // after subtract, but clamp anyway.
  }
  return { before, after, blocking: bestBlocking };
}

export function classifyEmptyReason(input: {
  salonClosed: boolean;
  proInactive: boolean;
  proOpen: boolean;
  effectiveStartMin: number | null;
  effectiveEndMin: number | null;
  requestedDurationMinutes: number | null;
  freeWindows: MinuteInterval[];
  slotsCount: number;
  /** Free windows if user busy were ignored (same other blockers). */
  freeWindowsIgnoringUserBusy: MinuteInterval[];
  leadCutoffMin: number;
}): AvailabilityEmptyReason {
  if (input.salonClosed) return "SALON_CLOSED";
  if (input.proInactive) return "PRO_INACTIVE";
  if (!input.proOpen || input.effectiveStartMin == null || input.effectiveEndMin == null) {
    return "PRO_OFF";
  }
  const span = input.effectiveEndMin - input.effectiveStartMin;
  const duration =
    input.requestedDurationMinutes != null && Number.isFinite(input.requestedDurationMinutes)
      ? Number(input.requestedDurationMinutes)
      : null;

  if (duration != null && duration > span) return "DURATION_EXCEEDS_SHIFT";

  if (input.slotsCount > 0) return "NONE";

  const maxFree = longestWindowMinutes(input.freeWindows);
  const maxIgnoringUser = longestWindowMinutes(input.freeWindowsIgnoringUserBusy);

  if (duration != null) {
    if (maxFree >= duration) return "NONE";
    if (maxIgnoringUser >= duration && maxFree < duration) {
      // Had a fit without user busy — leftover too short or fully covered by user busy.
      if (maxFree > 0) return "INSUFFICIENT_REMAINING_DURATION";
      return "USER_OVERLAP_ONLY";
    }
    if (maxFree > 0 && maxFree < duration) return "INSUFFICIENT_REMAINING_DURATION";
  } else if (maxFree > 0) {
    return "NONE";
  }

  // No free window at all after lead + blockers
  const bookableStart = Math.max(input.effectiveStartMin, input.leadCutoffMin);
  if (
    input.leadCutoffMin > input.effectiveStartMin &&
    longestWindowMinutes(
      subtractIntervals(
        { start: input.effectiveStartMin, end: input.effectiveEndMin },
        [],
      ),
    ) > 0 &&
    bookableStart >= input.effectiveEndMin
  ) {
    return "LEAD_TIME";
  }
  if (
    input.leadCutoffMin > input.effectiveStartMin &&
    maxIgnoringUser === 0 &&
    maxFree === 0 &&
    span > 0
  ) {
    // Entire remaining day after lead is empty — could be lead eating the morning
    // with afternoon blocked; prefer FULLY_BOOKED if pro busy filled the day.
  }

  if (maxFree === 0 && maxIgnoringUser === 0) return "FULLY_BOOKED";
  if (maxFree === 0 && maxIgnoringUser > 0) return "USER_OVERLAP_ONLY";
  if (duration != null && maxFree < duration) return "INSUFFICIENT_REMAINING_DURATION";
  return "FULLY_BOOKED";
}

export function buildProfessionalDiagnostics(input: {
  professionalId: string;
  professionalName: string | null;
  proInactive: boolean;
  proOpen: boolean;
  shiftStartMin: number | null;
  shiftEndMin: number | null;
  effectiveStartMin: number | null;
  effectiveEndMin: number | null;
  salonClosed: boolean;
  breaks: MinuteInterval[];
  proBusy: MinuteInterval[];
  userBusy: MinuteInterval[];
  leadCutoffMin: number;
  requestedDurationMinutes: number | null;
  slotsCount: number;
}): ProfessionalDiagnostics {
  const shiftStart =
    input.shiftStartMin != null ? minutesToClock(input.shiftStartMin) : null;
  const shiftEnd = input.shiftEndMin != null ? minutesToClock(input.shiftEndMin) : null;
  const effectiveStart =
    input.effectiveStartMin != null ? minutesToClock(input.effectiveStartMin) : null;
  const effectiveEnd =
    input.effectiveEndMin != null ? minutesToClock(input.effectiveEndMin) : null;

  let freeWindows: MinuteInterval[] = [];
  let freeIgnoringUser: MinuteInterval[] = [];
  let before = 0;
  let after = 0;

  if (
    !input.salonClosed &&
    input.proOpen &&
    !input.proInactive &&
    input.effectiveStartMin != null &&
    input.effectiveEndMin != null
  ) {
    freeWindows = computeFreeWindows({
      effectiveStartMin: input.effectiveStartMin,
      effectiveEndMin: input.effectiveEndMin,
      leadCutoffMin: input.leadCutoffMin,
      breaks: input.breaks,
      proBusy: input.proBusy,
      userBusy: input.userBusy,
    });
    freeIgnoringUser = computeFreeWindows({
      effectiveStartMin: input.effectiveStartMin,
      effectiveEndMin: input.effectiveEndMin,
      leadCutoffMin: input.leadCutoffMin,
      breaks: input.breaks,
      proBusy: input.proBusy,
      userBusy: [],
    });
    const around = maxBookableAroundUserBusy(
      freeWindows,
      input.userBusy,
      input.effectiveStartMin,
      input.effectiveEndMin,
      input.leadCutoffMin,
    );
    before = around.before;
    after = around.after;
  }

  const maxBookable = longestWindowMinutes(freeWindows);
  const duration = input.requestedDurationMinutes;
  const canFit =
    duration == null || !Number.isFinite(duration)
      ? null
      : freeWindows.some((w) => w.end - w.start >= duration);

  const emptyReason = classifyEmptyReason({
    salonClosed: input.salonClosed,
    proInactive: input.proInactive,
    proOpen: input.proOpen,
    effectiveStartMin: input.effectiveStartMin,
    effectiveEndMin: input.effectiveEndMin,
    requestedDurationMinutes: duration,
    freeWindows,
    slotsCount: input.slotsCount,
    freeWindowsIgnoringUserBusy: freeIgnoringUser,
    leadCutoffMin: input.leadCutoffMin,
  });

  return {
    professionalId: input.professionalId,
    professionalName: input.professionalName,
    open: input.proOpen && !input.proInactive && !input.salonClosed,
    shiftStart,
    shiftEnd,
    effectiveStart,
    effectiveEnd,
    slotsCount: input.slotsCount,
    emptyReason: canFit === true ? "NONE" : emptyReason,
    freeWindows: freeWindows.map((w) => ({
      start: minutesToClock(w.start),
      end: minutesToClock(w.end),
    })),
    maxBookableMinutes: maxBookable,
    maxBookableBeforeUserBusyMinutes: before,
    maxBookableAfterUserBusyMinutes: after,
    canFitRequestedDuration: canFit,
  };
}

export function pickBestAlternative(
  selectedId: string | null,
  pros: ProfessionalDiagnostics[],
  requestedDurationMinutes: number | null,
): AvailabilityDiagnosticsSummary["bestAlternative"] {
  const candidates = pros.filter((p) => p.professionalId !== selectedId && p.open);
  if (!candidates.length) return null;
  const duration =
    requestedDurationMinutes != null && Number.isFinite(requestedDurationMinutes)
      ? Number(requestedDurationMinutes)
      : null;

  const ranked = [...candidates].sort((a, b) => {
    // Prefer those that can fit requested duration
    if (duration != null) {
      const aFit = a.canFitRequestedDuration ? 1 : 0;
      const bFit = b.canFitRequestedDuration ? 1 : 0;
      if (bFit !== aFit) return bFit - aFit;
    }
    if (b.maxBookableAfterUserBusyMinutes !== a.maxBookableAfterUserBusyMinutes) {
      return b.maxBookableAfterUserBusyMinutes - a.maxBookableAfterUserBusyMinutes;
    }
    if (b.maxBookableMinutes !== a.maxBookableMinutes) {
      return b.maxBookableMinutes - a.maxBookableMinutes;
    }
    const aEnd = clockToMinutes(a.effectiveEnd) ?? 0;
    const bEnd = clockToMinutes(b.effectiveEnd) ?? 0;
    return bEnd - aEnd;
  });

  const best = ranked[0];
  if (!best) return null;
  // Only suggest if strictly better remaining after user busy than selected
  const selected = pros.find((p) => p.professionalId === selectedId);
  if (
    selected &&
    best.maxBookableAfterUserBusyMinutes <= selected.maxBookableAfterUserBusyMinutes &&
    !(duration != null && best.canFitRequestedDuration && !selected.canFitRequestedDuration)
  ) {
    return null;
  }

  return {
    professionalId: best.professionalId,
    professionalName: best.professionalName,
    shiftEnd: best.shiftEnd,
    effectiveEnd: best.effectiveEnd,
    maxBookableMinutes: best.maxBookableMinutes,
    maxBookableAfterUserBusyMinutes: best.maxBookableAfterUserBusyMinutes,
  };
}

export function buildDiagnosticsSummary(input: {
  selected: ProfessionalDiagnostics | null;
  allPros: ProfessionalDiagnostics[];
  userBusy: MinuteInterval[];
  salonCloseMin: number | null;
  leadCutoffMin: number;
  requestedDurationMinutes: number | null;
}): AvailabilityDiagnosticsSummary {
  const selected = input.selected;
  const emptyReason = selected?.emptyReason ?? "PRO_OFF";
  const selectedMax = selected?.maxBookableMinutes ?? 0;

  let blockingUserBusy: ClockInterval | null = null;
  if (selected && input.userBusy.length && selected.effectiveStart && selected.effectiveEnd) {
    const effStart = clockToMinutes(selected.effectiveStart)!;
    const effEnd = clockToMinutes(selected.effectiveEnd)!;
    const around = maxBookableAroundUserBusy(
      selected.freeWindows.map((w) => ({
        start: clockToMinutes(w.start)!,
        end: clockToMinutes(w.end)!,
      })),
      input.userBusy,
      effStart,
      effEnd,
      input.leadCutoffMin,
    );
    if (around.blocking) {
      blockingUserBusy = {
        start: minutesToClock(around.blocking.start),
        end: minutesToClock(around.blocking.end),
      };
    }
  }

  const bestAlternative = pickBestAlternative(
    selected?.professionalId ?? null,
    input.allPros,
    input.requestedDurationMinutes,
  );

  const afterBusy = selected?.maxBookableAfterUserBusyMinutes ?? 0;
  let withSalonCloseMax = afterBusy;
  if (blockingUserBusy && input.salonCloseMin != null) {
    const busyEnd = clockToMinutes(blockingUserBusy.end) ?? 0;
    withSalonCloseMax = Math.max(0, input.salonCloseMin - Math.max(busyEnd, input.leadCutoffMin));
  } else if (input.salonCloseMin != null && selected?.effectiveStart) {
    // No user busy — salon close span from lead
    withSalonCloseMax = Math.max(
      0,
      input.salonCloseMin - Math.max(clockToMinutes(selected.effectiveStart) ?? 0, input.leadCutoffMin),
    );
  }

  const suggestChangeProfessional = Boolean(
    bestAlternative &&
      (bestAlternative.maxBookableAfterUserBusyMinutes > afterBusy ||
        (input.requestedDurationMinutes != null &&
          selected &&
          selected.canFitRequestedDuration === false &&
          input.allPros.some(
            (p) =>
              p.professionalId === bestAlternative.professionalId &&
              p.canFitRequestedDuration === true,
          ))),
  );

  return {
    emptyReason,
    blockingUserBusy,
    selectedProfessionalMaxBookableMinutes: selectedMax,
    bestAlternative,
    hints: {
      withSelectedProfessionalMaxMinutes: selected?.maxBookableAfterUserBusyMinutes ?? selectedMax,
      withSalonCloseMaxMinutes: withSalonCloseMax,
      suggestChangeProfessional,
    },
  };
}

/** Generate available slot start labels (HH:MM) inside free windows. */
export function generateSlotsFromFreeWindows(
  freeWindows: MinuteInterval[],
  durationMinutes: number,
  stepMinutes: number,
): string[] {
  const duration = Math.max(1, durationMinutes);
  const step = Math.max(1, stepMinutes);
  const slots: string[] = [];
  for (const w of freeWindows) {
    for (let t = w.start; t + duration <= w.end; t += step) {
      const hh = String(Math.floor(t / 60)).padStart(2, "0");
      const mm = String(t % 60).padStart(2, "0");
      slots.push(`${hh}:${mm}`);
    }
  }
  return slots;
}
