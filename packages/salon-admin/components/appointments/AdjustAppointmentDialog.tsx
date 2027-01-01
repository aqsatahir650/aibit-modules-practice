'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { format } from 'date-fns';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useSalon } from '@/lib/salon-context';
import { api, asList } from '@/lib/api-client';
import type { AppointmentWithDetails } from '@/lib/database.types';
import {
  formatLocalDate,
  formatOfferDateRangeLabel,
  isDateWithinOfferWindow,
  parseLocalDate,
  toDateInputValue,
} from '@/lib/offer-booking-rules';
import { cn } from '@/lib/utils';
import { Calendar as CalendarIcon, Loader2 } from 'lucide-react';
import {
  SAME_DAY_LEAD_MINUTES,
  SLOT_GRID_MINUTES,
  isUniqueSlotError,
  minutesToClock,
  minutesToTime,
  rangesOverlap,
  resolveDayHours,
  timeToMinutes,
  type BookableSlot,
} from '@/lib/booking-slots';
import {
  fetchServerAvailabilityWithBusy,
  filterStartsAgainstCustomerBusy,
  slotsByProfessionalId,
  type CustomerBusyInterval,
} from '@/lib/server-availability';
import { segmentsHaveGaps } from '@/lib/appointment-segments-time';
import { notifySalonDataChanged } from '@/hooks/useSalonLiveSync';

type ServiceRow = {
  key: string;
  serviceId: string | null;
  name: string;
  duration: number;
  categoryId: string | null;
  currentProfessionalId: string | null;
  currentProfessionalName: string;
  startOffsetMinutes: number;
};

type ProfessionalOption = {
  id: string;
  name: string;
  role: string | null;
  image_url: string | null;
  rating: number | null;
  categoryIds: string[];
};

type AvailabilityStatus = 'available' | 'off_day' | 'outside_hours' | 'conflict' | 'wrong_skill' | 'unknown';

function getServicesArray(services: unknown): any[] {
  if (Array.isArray(services)) return services;
  if (services && typeof services === 'object' && Array.isArray((services as any).items)) {
    return (services as any).items;
  }
  return [];
}

function formatClock(value: string): string {
  try {
    return format(new Date(`2000-01-01T${value}`), 'h:mm a');
  } catch {
    return value;
  }
}

function todayIso(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

function statusMessage(status: AvailabilityStatus): string | null {
  switch (status) {
    case 'off_day':
      return 'Not working this day';
    case 'outside_hours':
      return 'Outside business hours';
    case 'conflict':
      return 'Already booked at this time';
    case 'wrong_skill':
      return 'Does not offer this service';
    default:
      return null;
  }
}

function RequiredLabel({
  htmlFor,
  children,
}: {
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
      <Label htmlFor={htmlFor} className="text-xs font-medium">
        {children}
      </Label>
      <span className="text-[10px] text-slate-400 shrink-0">Required</span>
    </div>
  );
}

export function AdjustAppointmentDialog({
  open,
  onOpenChange,
  appointment,
  packageVisits = null,
  offerValidity = null,
  initialMode = 'both',
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment: AppointmentWithDetails | null;
  /** Other visits in the same package/multi-day booking (current visit may be included). */
  packageVisits?: AppointmentWithDetails[] | null;
  /** Offer/package bookable window — dates outside cannot be selected. */
  offerValidity?: {
    startsAt?: string | null;
    endsAt?: string | null;
    title?: string | null;
  } | null;
  initialMode?: 'professional' | 'time' | 'both';
  onSuccess?: () => void;
}) {
  const { toast } = useToast();
  const { salonId } = useSalon();

  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [resolvedOfferValidity, setResolvedOfferValidity] = useState<{
    startsAt: string | null;
    endsAt: string | null;
    title: string | null;
  } | null>(null);
  /** Together = contiguous chain; By service = independent starts (gaps allowed). */
  const [schedulingMode, setSchedulingMode] = useState<'continuous' | 'per_service'>('continuous');
  /** Absolute HH:mm starts per service row when schedulingMode is per_service. */
  const [serviceStartTimes, setServiceStartTimes] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [serviceRows, setServiceRows] = useState<ServiceRow[]>([]);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [professionals, setProfessionals] = useState<ProfessionalOption[]>([]);
  const [schedulesByPro, setSchedulesByPro] = useState<Record<string, any>>({});
  const [serverContinuousSlots, setServerContinuousSlots] = useState<string[]>([]);
  const [serverSlotsByServiceKey, setServerSlotsByServiceKey] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [leadTick, setLeadTick] = useState(0);
  const formInitKeyRef = useRef<string | null>(null);
  const initialSnapshotRef = useRef<{
    date: string;
    time: string;
    mode: 'continuous' | 'per_service';
    starts: Record<string, string>;
    assignments: Record<string, string>;
  } | null>(null);

  const appt = appointment as any;
  const currentPrimaryName =
    appt?.professionals?.name ||
    appt?.professional_data?.primary?.name ||
    appt?.professional_name ||
    'Current professional';

  /** Dates already used by other visits in this package/multi-day group — keep current visit's own date selectable. */
  const blockedSiblingDateSet = useMemo(() => {
    const currentId = String(appt?.id || '');
    const currentVisitDate = String(appt?.appointment_date || '').slice(0, 10);
    const blocked = new Set<string>();
    for (const visit of packageVisits || []) {
      if (!visit) continue;
      if (currentId && String(visit.id) === currentId) continue;
      const iso = String((visit as any).appointment_date || '').slice(0, 10);
      if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
      // Same calendar day as this visit stays selectable (time-only adjust / shared day).
      if (iso === currentVisitDate) continue;
      blocked.add(iso);
    }
    return blocked;
  }, [packageVisits, appt?.id, appt?.appointment_date]);

  const blockedSiblingDateList = useMemo(
    () => [...blockedSiblingDateSet].sort(),
    [blockedSiblingDateSet]
  );

  const siblingDateObjects = useMemo(
    () =>
      blockedSiblingDateList
        .map((iso) => parseLocalDate(iso))
        .filter((d): d is Date => Boolean(d)),
    [blockedSiblingDateList]
  );

  const blockedSiblingDateLabels = useMemo(
    () =>
      blockedSiblingDateList.map((iso) => {
        try {
          return format(new Date(`${iso}T12:00:00`), 'MMM d');
        } catch {
          return iso;
        }
      }),
    [blockedSiblingDateList]
  );

  // Resolve offer/package valid date window (prop first, else fetch by offer_id).
  useEffect(() => {
    if (!open) {
      setResolvedOfferValidity(null);
      return;
    }
    const offerId = String(appt?.offer_id || '').trim();
    if (!offerId) {
      setResolvedOfferValidity(null);
      return;
    }

    const fromPropStarts = offerValidity?.startsAt
      ? toDateInputValue(offerValidity.startsAt) || null
      : null;
    const fromPropEnds = offerValidity?.endsAt
      ? toDateInputValue(offerValidity.endsAt) || null
      : null;
    if (fromPropStarts || fromPropEnds) {
      setResolvedOfferValidity({
        startsAt: fromPropStarts,
        endsAt: fromPropEnds,
        title: offerValidity?.title ? String(offerValidity.title) : null,
      });
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const rows = asList<any>(await api.offers(salonId || undefined));
        const row = rows.find((r: any) => String(r?.id) === offerId);
        if (cancelled) return;
        if (!row) {
          setResolvedOfferValidity(null);
          return;
        }
        setResolvedOfferValidity({
          startsAt: row.starts_at ? toDateInputValue(row.starts_at) || null : null,
          endsAt: row.ends_at ? toDateInputValue(row.ends_at) || null : null,
          title: row.title ? String(row.title) : null,
        });
      } catch {
        if (!cancelled) setResolvedOfferValidity(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    open,
    appt?.offer_id,
    offerValidity?.startsAt,
    offerValidity?.endsAt,
    offerValidity?.title,
    salonId,
  ]);

  const offerWindowActive = Boolean(
    resolvedOfferValidity &&
      (resolvedOfferValidity.startsAt || resolvedOfferValidity.endsAt)
  );

  const offerWindowLabel = useMemo(() => {
    if (!offerWindowActive || !resolvedOfferValidity) return null;
    return formatOfferDateRangeLabel(
      resolvedOfferValidity.startsAt,
      resolvedOfferValidity.endsAt
    );
  }, [offerWindowActive, resolvedOfferValidity]);

  const isDateOutsideOfferWindow = useCallback(
    (iso: string) => {
      if (!offerWindowActive || !resolvedOfferValidity) return false;
      // Keep this visit's existing day selectable (time/staff-only adjusts).
      const currentVisitDate = String(appt?.appointment_date || '').slice(0, 10);
      if (currentVisitDate && iso === currentVisitDate) return false;
      return !isDateWithinOfferWindow(
        iso,
        resolvedOfferValidity.startsAt,
        resolvedOfferValidity.endsAt
      );
    },
    [offerWindowActive, resolvedOfferValidity, appt?.appointment_date]
  );

  const loadData = useCallback(async () => {
    if (!appointment) return;
    setLoading(true);
    try {
      let segmentsOnAppt = Array.isArray((appt as any).appointment_segments)
        ? (appt as any).appointment_segments
        : [];
      if (segmentsOnAppt.length === 0 && appt?.id) {
        const detailed = (await api.appointment(appt.id).catch(() => null)) as any;
        segmentsOnAppt = detailed?.segments || detailed?.appointment_segments || [];
      }

      const rawServices = getServicesArray(appt.services);
      const serviceIds = rawServices
        .map((item: any) => item?.id || item?.service_id || item?.serviceId)
        .filter(Boolean);

      const serviceMeta = serviceIds.length
        ? asList<any>(await api.services(salonId || undefined, true)).filter((s: any) => serviceIds.includes(s.id))
        : [];

      type ServiceMeta = {
        id: string;
        name?: string | null;
        duration_minutes?: number | null;
        category_id?: string | null;
      };
      const metaById = new Map<string, ServiceMeta>(
        (serviceMeta || []).map((row: ServiceMeta) => [row.id, row])
      );
      let offset = 0;
      const existingSegments = [...segmentsOnAppt].sort((a: any, b: any) =>
        String(a?.start_time || '').localeCompare(String(b?.start_time || ''))
      );
      const parentStartMinutes = timeToMinutes(
        String(appt.start_time || appt.appointment_time || '00:00:00')
      );
      const earliestSegmentStart =
        existingSegments.length > 0
          ? Math.min(
              ...existingSegments.map((seg: any) => timeToMinutes(seg.start_time)).filter((n) => !Number.isNaN(n))
            )
          : parentStartMinutes;
      const baseStart = Number.isNaN(earliestSegmentStart)
        ? parentStartMinutes
        : earliestSegmentStart;

      const rows: ServiceRow[] = (rawServices.length ? rawServices : [{ name: 'Service' }]).map(
        (item: any, index: number) => {
          const serviceId = item?.id || item?.service_id || item?.serviceId || null;
          const meta = serviceId ? metaById.get(serviceId) ?? null : null;
          const duration = Number(
            item?.duration_minutes || item?.duration || meta?.duration_minutes || 30
          );
          const segment = existingSegments[index];
          // Prefer real segment start so By-service gaps are preserved on save
          const segmentStart = segment
            ? timeToMinutes(segment.start_time)
            : item?.scheduled_start_time
              ? timeToMinutes(item.scheduled_start_time)
              : NaN;
          const startOffsetMinutes = !Number.isNaN(segmentStart) && !Number.isNaN(baseStart)
            ? Math.max(0, segmentStart - baseStart)
            : offset;

          const row: ServiceRow = {
            key: `${serviceId || 'svc'}-${index}`,
            serviceId,
            name: item?.service_name || item?.name || meta?.name || `Service ${index + 1}`,
            duration,
            categoryId: meta?.category_id || item?.category_id || null,
            currentProfessionalId:
              item?.professional_id ||
              item?.selectedProfessional?.id ||
              item?.finalizedProfessional?.id ||
              segment?.professional_id ||
              appt.professional_id ||
              null,
            currentProfessionalName:
              item?.professional_name ||
              item?.selectedProfessional?.name ||
              item?.finalizedProfessional?.name ||
              currentPrimaryName,
            startOffsetMinutes,
          };
          // Continuous fallback only when no segment timing exists
          if (Number.isNaN(segmentStart)) {
            offset += duration;
          }
          return row;
        }
      );

      setServiceRows(rows);
      const nextAssignments = Object.fromEntries(
        rows.map((row) => [row.key, row.currentProfessionalId || ''])
      );
      setAssignments(nextAssignments);

      const gapped =
        rows.length > 1 &&
        (segmentsHaveGaps(existingSegments) ||
          rows.some((row, index) => {
            if (index === 0) return false;
            const expected =
              rows[index - 1].startOffsetMinutes + rows[index - 1].duration;
            return Math.abs(row.startOffsetMinutes - expected) > 1;
          }));
      const nextMode: 'continuous' | 'per_service' =
        rows.length > 1 && gapped ? 'per_service' : 'continuous';
      setSchedulingMode(nextMode);

      const startMap = Object.fromEntries(
        rows.map((row) => [
          row.key,
          minutesToClock(
            (Number.isNaN(baseStart) ? 0 : baseStart) + row.startOffsetMinutes
          ),
        ])
      );
      setServiceStartTimes(startMap);
      const earliestStart =
        rows.length > 0
          ? minutesToClock(
              Math.min(
                ...rows.map(
                  (row) =>
                    (Number.isNaN(baseStart) ? 0 : baseStart) + row.startOffsetMinutes
                )
              )
            )
          : String(appt.start_time || appt.appointment_time || '').slice(0, 5);
      setTime(earliestStart);

      const today = todayIso();
      const apptDate = String(appt.appointment_date || today).slice(0, 10);
      initialSnapshotRef.current = {
        date: apptDate < today ? today : apptDate,
        time: earliestStart,
        mode: nextMode,
        starts: startMap,
        assignments: nextAssignments,
      };

      const pros = asList<any>(await api.professionals(salonId || undefined, false));
      const prosError = null;
      if (prosError) throw prosError;

      const proIds = (pros || []).map((row: any) => row.id);
      const specs = (pros || []).flatMap((p: any) =>
        (p.specializations || p.professional_specializations || []).map((s: any) => ({
          professional_id: p.id,
          category_id: s.category_id || s.categoryId || s,
        }))
      );
      const schedules = await Promise.all(
        proIds.map(async (id: string) => ({
          professional_id: id,
          schedule: await api.schedule(id).then((s: any) => s?.schedule || s).catch(() => ({})),
        }))
      );

      const specsByPro: Record<string, string[]> = {};
      (specs || []).forEach((row: any) => {
        if (!specsByPro[row.professional_id]) specsByPro[row.professional_id] = [];
        if (row.category_id) specsByPro[row.professional_id].push(row.category_id);
      });

      setProfessionals(
        (pros || []).map((row: any) => ({
          id: row.id,
          name: row.name,
          role: row.role,
          image_url: row.image_url,
          rating: row.rating,
          categoryIds: specsByPro[row.id] || [],
        }))
      );

      const scheduleMap: Record<string, any> = {};
      (schedules || []).forEach((row: any) => {
        scheduleMap[row.professional_id] = row.schedule || {};
      });
      setSchedulesByPro(scheduleMap);
    } catch (error) {
      console.error('Failed to load appointment adjust data', error);
      toast({
        title: 'Could not load options',
        description: 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [appointment, appt, currentPrimaryName, toast, salonId]);

  // Initialize form only when the dialog opens for an appointment — not on every parent refresh.
  useEffect(() => {
    if (!open || !appointment) {
      formInitKeyRef.current = null;
      return;
    }

    const initKey = `${appointment.id}:${initialMode}`;
    if (formInitKeyRef.current === initKey) return;
    formInitKeyRef.current = initKey;

    const today = todayIso();
    const apptDate = String(appt.appointment_date || today).slice(0, 10);
    setDate(apptDate < today ? today : apptDate);
    setTime(String(appt.start_time || appt.appointment_time || '').slice(0, 5));
    setReason('');
    setAttempted(false);
    setDatePickerOpen(false);
    setSchedulingMode('continuous');
    setServiceStartTimes({});
    initialSnapshotRef.current = null;
    void loadData();
  }, [open, appointment?.id, initialMode, appointment, appt, loadData]);

  useEffect(() => {
    if (!open || date !== todayIso()) return;
    const timer = window.setInterval(() => setLeadTick((tick) => tick + 1), 60000);
    return () => window.clearInterval(timer);
  }, [open, date]);

  const isPerServiceMode = schedulingMode === 'per_service' && serviceRows.length > 1;

  const resolvedPlan = useMemo(() => {
    if (!isPerServiceMode) {
      let offset = 0;
      const plan = serviceRows.map((row) => {
        const next = { ...row, startOffsetMinutes: offset };
        offset += row.duration;
        return next;
      });
      return {
        baseStart: time.slice(0, 5),
        plan,
      };
    }

    const absoluteStarts = serviceRows.map((row) => ({
      key: row.key,
      start: timeToMinutes(serviceStartTimes[row.key]),
      duration: row.duration,
    }));
    const validStarts = absoluteStarts
      .map((row) => row.start)
      .filter((value) => !Number.isNaN(value));
    const base =
      validStarts.length > 0
        ? Math.min(...validStarts)
        : timeToMinutes(time) || 0;

    return {
      baseStart: minutesToClock(base),
      plan: serviceRows.map((row) => {
        const start = timeToMinutes(serviceStartTimes[row.key]);
        return {
          ...row,
          startOffsetMinutes: Number.isNaN(start) ? 0 : Math.max(0, start - base),
        };
      }),
    };
  }, [isPerServiceMode, serviceRows, serviceStartTimes, time]);

  const segmentNeeds = useMemo(
    () =>
      resolvedPlan.plan.map((row) => ({
        professionalId: assignments[row.key] || row.currentProfessionalId || '',
        duration: row.duration,
        offset: row.startOffsetMinutes,
      })),
    [assignments, resolvedPlan.plan]
  );

  const totalDuration = useMemo(
    () => serviceRows.reduce((sum, row) => sum + row.duration, 0) || Number(appt?.duration_minutes || 0),
    [appt?.duration_minutes, serviceRows]
  );

  const customerUserId = useMemo(() => {
    const id = (appt as any)?.user_id || (appt as any)?.profile_id || null;
    return id ? String(id) : null;
  }, [appt]);

  useEffect(() => {
    if (!open || !date) {
      setServerContinuousSlots([]);
      setServerSlotsByServiceKey({});
      return;
    }
    let cancelled = false;
    const applyCustomerBusy = (starts: string[], userBusy: CustomerBusyInterval[], spanMinutes: number) =>
      filterStartsAgainstCustomerBusy(
        starts,
        userBusy,
        spanMinutes,
        timeToMinutes,
        rangesOverlap
      );

    (async () => {
      try {
        if (!isPerServiceMode) {
          const needs = segmentNeeds.filter((s) => s.professionalId);
          if (!needs.length) {
            if (!cancelled) setServerContinuousSlots([]);
            return;
          }
          // Per-segment duration from server; find parent starts where every offset fits.
          // Include customer busy (all branches) so Adjust never offers a time the
          // customer already holds elsewhere.
          const slotSets = await Promise.all(
            needs.map(async (seg) => {
              const { professionals, userBusy } = await fetchServerAvailabilityWithBusy({
                date,
                professionalIds: [seg.professionalId],
                durationMinutes: Math.max(seg.duration, 15),
                salonId,
                excludeAppointmentId: appt?.id,
                customerUserId,
                includeUserBusy: Boolean(customerUserId),
              });
              return {
                offset: seg.offset || 0,
                duration: seg.duration,
                starts: new Set(slotsByProfessionalId(professionals)[seg.professionalId] || []),
                userBusy,
              };
            })
          );
          if (cancelled) return;
          const primary = slotSets[0];
          const spanMinutes =
            Math.max(
              ...needs.map((seg) => (seg.offset || 0) + seg.duration),
              totalDuration,
              15
            ) || 15;
          // Merge busy windows from all segment fetches (same customer/date).
          const mergedBusy = new Map<string, CustomerBusyInterval>();
          for (const set of slotSets) {
            for (const busy of set.userBusy) {
              const key = `${busy.appointment_id || ''}|${busy.start_time}|${busy.end_time}`;
              mergedBusy.set(key, busy);
            }
          }
          let candidates = [...primary.starts].filter((start) => {
            const base = timeToMinutes(start);
            if (Number.isNaN(base)) return false;
            return slotSets.every((set) => {
              const want = minutesToClock(base + set.offset).slice(0, 5);
              return set.starts.has(want);
            });
          });
          candidates = applyCustomerBusy(candidates, [...mergedBusy.values()], spanMinutes);
          candidates.sort();
          setServerContinuousSlots(candidates);
          setServerSlotsByServiceKey({});
          return;
        }

        const next: Record<string, string[]> = {};
        await Promise.all(
          serviceRows.map(async (row) => {
            const professionalId = assignments[row.key] || row.currentProfessionalId || '';
            if (!professionalId) {
              next[row.key] = [];
              return;
            }
            const { professionals, userBusy } = await fetchServerAvailabilityWithBusy({
              date,
              professionalIds: [professionalId],
              durationMinutes: Math.max(row.duration, 15),
              salonId,
              excludeAppointmentId: appt?.id,
              customerUserId,
              includeUserBusy: Boolean(customerUserId),
            });
            const raw = slotsByProfessionalId(professionals)[professionalId] || [];
            next[row.key] = applyCustomerBusy(raw, userBusy, Math.max(row.duration, 15));
          })
        );
        if (cancelled) return;
        setServerSlotsByServiceKey(next);
        setServerContinuousSlots([]);
      } catch (err) {
        console.error('Failed to load server availability', err);
        if (!cancelled) {
          setServerContinuousSlots([]);
          setServerSlotsByServiceKey({});
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    date,
    isPerServiceMode,
    segmentNeeds,
    totalDuration,
    serviceRows,
    assignments,
    salonId,
    appt?.id,
    customerUserId,
    leadTick,
  ]);

  const toBookable = (starts: string[]): BookableSlot[] =>
    starts.map((start) => ({
      start,
      end: start,
      display: formatClock(start.length === 5 ? `${start}:00` : start),
    }));

  const availableSlots = useMemo(
    () => (isPerServiceMode ? [] : toBookable(serverContinuousSlots)),
    [isPerServiceMode, serverContinuousSlots]
  );

  const slotsByServiceKey = useMemo(() => {
    if (!isPerServiceMode || !date) return {} as Record<string, BookableSlot[]>;

    const map: Record<string, BookableSlot[]> = {};
    serviceRows.forEach((row) => {
      const raw = toBookable(serverSlotsByServiceKey[row.key] || []);
      map[row.key] = raw.filter((slot) => {
        const start = timeToMinutes(slot.start);
        if (Number.isNaN(start)) return false;
        const end = start + row.duration;
        return !serviceRows.some((other) => {
          if (other.key === row.key) return false;
          const otherStart = timeToMinutes(serviceStartTimes[other.key]);
          if (Number.isNaN(otherStart)) return false;
          return rangesOverlap(start, end, otherStart, otherStart + other.duration);
        });
      });
    });
    return map;
  }, [
    isPerServiceMode,
    date,
    serviceRows,
    serverSlotsByServiceKey,
    serviceStartTimes,
  ]);

  useEffect(() => {
    if (isPerServiceMode) return;
    if (!availableSlots.length) return;
    const current = time.slice(0, 5);
    if (availableSlots.some((slot) => slot.start === current)) return;
    setTime(availableSlots[0].start);
  }, [availableSlots, time, isPerServiceMode]);

  useEffect(() => {
    if (!isPerServiceMode || loading) return;
    setServiceStartTimes((prev) => {
      let changed = false;
      const next = { ...prev };
      serviceRows.forEach((row) => {
        const current = (next[row.key] || '').slice(0, 5);
        const slots = slotsByServiceKey[row.key] || [];
        if (current && slots.some((slot) => slot.start === current)) return;
        if (slots[0] && next[row.key] !== slots[0].start) {
          next[row.key] = slots[0].start;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [isPerServiceMode, serviceRows, slotsByServiceKey, loading]);

  useEffect(() => {
    if (!isPerServiceMode) return;
    const earliest =
      serviceRows
        .map((row) => serviceStartTimes[row.key])
        .filter(Boolean)
        .map((value) => value.slice(0, 5))
        .sort()[0] || '';
    if (earliest && earliest !== time.slice(0, 5)) {
      setTime(earliest);
    }
  }, [isPerServiceMode, serviceRows, serviceStartTimes, time]);

  const businessHours = useMemo(() => {
    const assignedIds = (Object.values(assignments).filter(Boolean) as string[]).length
      ? (Object.values(assignments).filter(Boolean) as string[])
      : serviceRows.map((row) => row.currentProfessionalId).filter(Boolean) as string[];

    for (const proId of assignedIds) {
      const hours = resolveDayHours(schedulesByPro[proId], date);
      if (hours.isOff) continue;
      return {
        start: minutesToTime(hours.startMinutes).slice(0, 5),
        end: minutesToTime(hours.endMinutes).slice(0, 5),
        label: `${formatClock(minutesToTime(hours.startMinutes))} – ${formatClock(minutesToTime(hours.endMinutes))}`,
      };
    }
    return null;
  }, [assignments, date, schedulesByPro, serviceRows]);

  const checkAvailability = useCallback(
    (
      professionalId: string,
      categoryId: string | null,
      startMinutes: number,
      duration: number,
      _offset: number,
      serviceKey?: string
    ): AvailabilityStatus => {
      if (!professionalId || !date) return 'unknown';
      const pro = professionals.find((row) => row.id === professionalId);
      if (!pro) return 'unknown';
      if (categoryId && pro.categoryIds.length > 0 && !pro.categoryIds.includes(categoryId)) {
        return 'wrong_skill';
      }

      // Authority: server availability lists (not local schedule/busy inventing)
      const want = minutesToClock(startMinutes).slice(0, 5);
      if (isPerServiceMode && serviceKey) {
        const listed = serverSlotsByServiceKey[serviceKey] || [];
        if (listed.length === 0) return 'unknown';
        return listed.includes(want) ? 'available' : 'conflict';
      }
      if (!isPerServiceMode) {
        if (serverContinuousSlots.length === 0) return 'unknown';
        const parentWant = minutesToClock(startMinutes - (_offset || 0)).slice(0, 5);
        return serverContinuousSlots.includes(parentWant) ? 'available' : 'conflict';
      }
      return 'unknown';
    },
    [
      professionals,
      date,
      isPerServiceMode,
      serverSlotsByServiceKey,
      serverContinuousSlots,
    ]
  );

  const rowStatus = useMemo(() => {
    const baseStart = timeToMinutes(resolvedPlan.baseStart || time);
    const map: Record<string, AvailabilityStatus> = {};
    resolvedPlan.plan.forEach((row) => {
      const proId = assignments[row.key];
      if (!proId) {
        map[row.key] = 'unknown';
        return;
      }
      if (isPerServiceMode) {
        const absStart = timeToMinutes(serviceStartTimes[row.key]);
        if (Number.isNaN(absStart)) {
          map[row.key] = 'unknown';
          return;
        }
        map[row.key] = checkAvailability(
          proId,
          row.categoryId,
          absStart,
          row.duration,
          0,
          row.key
        );
        return;
      }
      map[row.key] = checkAvailability(
        proId,
        row.categoryId,
        baseStart + row.startOffsetMinutes,
        row.duration,
        row.startOffsetMinutes,
        row.key
      );
    });
    return map;
  }, [
    resolvedPlan,
    assignments,
    checkAvailability,
    time,
    isPerServiceMode,
    serviceStartTimes,
  ]);

  function professionalsForService(row: ServiceRow): ProfessionalOption[] {
    return professionals.filter((pro) => {
      if (!row.categoryId) return true;
      if (!pro.categoryIds.length) return true;
      return pro.categoryIds.includes(row.categoryId);
    });
  }

  function switchSchedulingMode(nextMode: 'continuous' | 'per_service') {
    if (nextMode === schedulingMode) return;
    if (nextMode === 'continuous') {
      const earliest =
        serviceRows
          .map((row) => serviceStartTimes[row.key] || time)
          .filter(Boolean)
          .map((value) => value.slice(0, 5))
          .sort()[0] || time.slice(0, 5);
      setTime(earliest);
      setServiceStartTimes({});
      setSchedulingMode('continuous');
      return;
    }

    const base = timeToMinutes(time);
    let offset = 0;
    const nextStarts: Record<string, string> = {};
    serviceRows.forEach((row) => {
      nextStarts[row.key] = minutesToClock(
        (Number.isNaN(base) ? 0 : base) + offset
      );
      offset += row.duration;
    });
    setServiceStartTimes(nextStarts);
    setSchedulingMode('per_service');
  }

  async function handleSubmit() {
    if (!appointment) return;
    setAttempted(true);

    if (!date || date < todayIso()) {
      toast({
        title: 'Invalid date',
        description: 'New date cannot be earlier than today.',
        variant: 'destructive',
      });
      return;
    }
    if (blockedSiblingDateSet.has(date)) {
      toast({
        title: 'Date unavailable',
        description: 'That day is already used by another visit in this package. Choose a different date.',
        variant: 'destructive',
      });
      return;
    }
    if (isDateOutsideOfferWindow(date)) {
      toast({
        title: 'Outside offer dates',
        description: offerWindowLabel
          ? `You cannot select a date outside this package/offer range (${offerWindowLabel}).`
          : 'You cannot select a date outside this package/offer valid date range.',
        variant: 'destructive',
      });
      return;
    }
    if (!isPerServiceMode && !time) {
      toast({
        title: 'Time required',
        description: 'Choose a start time for the appointment.',
        variant: 'destructive',
      });
      return;
    }
    if (isPerServiceMode) {
      const missingTime = serviceRows.find((row) => !serviceStartTimes[row.key]);
      if (missingTime) {
        toast({
          title: 'Time required',
          description: `Choose a time for ${missingTime.name}.`,
          variant: 'destructive',
        });
        return;
      }
      for (let i = 0; i < serviceRows.length; i++) {
        for (let j = i + 1; j < serviceRows.length; j++) {
          const a = serviceRows[i];
          const b = serviceRows[j];
          const aStart = timeToMinutes(serviceStartTimes[a.key]);
          const bStart = timeToMinutes(serviceStartTimes[b.key]);
          if (
            rangesOverlap(aStart, aStart + a.duration, bStart, bStart + b.duration)
          ) {
            toast({
              title: 'Times overlap',
              description: `${a.name} and ${b.name} cannot run at the same time.`,
              variant: 'destructive',
            });
            return;
          }
        }
      }
    }
    const missingStaff = serviceRows.find((row) => !assignments[row.key]);
    if (missingStaff) {
      toast({
        title: 'Staff required',
        description: `Choose staff for ${missingStaff.name}.`,
        variant: 'destructive',
      });
      return;
    }

    if (isPerServiceMode) {
      for (const row of resolvedPlan.plan) {
        const allowed = slotsByServiceKey[row.key] || [];
        if (!allowed.some((slot) => slot.start === serviceStartTimes[row.key]?.slice(0, 5))) {
          toast({
            title: 'Choose a listed slot',
            description: `Pick a valid time for ${row.name}.`,
            variant: 'destructive',
          });
          return;
        }
      }
    } else {
      if (!availableSlots.some((slot) => slot.start === time.slice(0, 5))) {
        toast({
          title: 'Choose a listed slot',
          description: `Start times are every ${SLOT_GRID_MINUTES} minutes for the full ${totalDuration || 'service'} min duration.`,
          variant: 'destructive',
        });
        return;
      }
    }
    if (!reason.trim()) {
      toast({
        title: 'Message required',
        description: 'Add a short message for the customer notification.',
        variant: 'destructive',
      });
      return;
    }

    const snapshot = initialSnapshotRef.current;
    const startTimePreview = (resolvedPlan.baseStart || time).slice(0, 5);
    const willChangeTime =
      date !== String(appt.appointment_date || '').slice(0, 10) ||
      startTimePreview !== String(appt.start_time || appt.appointment_time || '').slice(0, 5) ||
      schedulingMode !== (snapshot?.mode || 'continuous') ||
      (isPerServiceMode &&
        serviceRows.some(
          (row) =>
            (serviceStartTimes[row.key] || '').slice(0, 5) !==
            (snapshot?.starts[row.key] || '').slice(0, 5)
        ));
    const willChangePro = serviceRows.some(
      (row) => assignments[row.key] && assignments[row.key] !== row.currentProfessionalId
    );
    if (!willChangeTime && !willChangePro) {
      toast({
        title: 'No changes detected',
        description: 'Update the date, time, or professional before saving.',
        variant: 'destructive',
      });
      return;
    }

    // Gate on server slot lists only — overlap/cutoff enforced by reschedule API
    const blocked = resolvedPlan.plan.find((row) => {
      const status = rowStatus[row.key];
      return status === 'wrong_skill';
    });
    if (blocked) {
      toast({
        title: 'Not available',
        description: `${blocked.name}: ${statusMessage(rowStatus[blocked.key])}.`,
        variant: 'destructive',
      });
      return;
    }

    setSaving(true);
    try {
      const reasonText = reason.trim();
      const startTime = `${(resolvedPlan.baseStart || time).slice(0, 5)}:00`;
      const computedDuration = totalDuration || Number(appt.duration_minutes || 60);
      const baseStartMinutes = timeToMinutes(startTime);
      const latestEndMinutes = resolvedPlan.plan.reduce((max, row) => {
        const end = baseStartMinutes + row.startOffsetMinutes + row.duration;
        return Math.max(max, end);
      }, baseStartMinutes);
      const endTime = minutesToTime(latestEndMinutes);
      const oldDate = format(new Date(appt.appointment_date), 'MMMM d, yyyy');
      const oldTime = formatClock(String(appt.start_time || appt.appointment_time || '00:00:00'));
      const newDateLabel = format(new Date(`${date}T00:00:00`), 'MMMM d, yyyy');
      const newTimeLabel = isPerServiceMode
        ? resolvedPlan.plan
            .map((row) => {
              const startLabel = formatClock(
                minutesToTime(baseStartMinutes + row.startOffsetMinutes)
              );
              const endLabel = formatClock(
                minutesToTime(baseStartMinutes + row.startOffsetMinutes + row.duration)
              );
              return `${startLabel} – ${endLabel}`;
            })
            .join(', ')
        : formatClock(startTime);

      const proById = new Map(professionals.map((row) => [row.id, row]));
      const changedAssignments = serviceRows.filter(
        (row) => assignments[row.key] && assignments[row.key] !== row.currentProfessionalId
      );
      const timeChanged =
        date !== appt.appointment_date ||
        startTime.slice(0, 5) !== String(appt.start_time || appt.appointment_time || '').slice(0, 5) ||
        (isPerServiceMode &&
          serviceRows.some(
            (row) =>
              (serviceStartTimes[row.key] || '').slice(0, 5) !==
              (snapshot?.starts[row.key] || '').slice(0, 5)
          ));

      const updatedServices = getServicesArray(appt.services).map((item: any, index: number) => {
        const key = resolvedPlan.plan[index]?.key;
        const row = resolvedPlan.plan[index];
        const proId = key ? assignments[key] : null;
        const pro = proId ? proById.get(proId) : null;
        const segStart = row
          ? minutesToTime(baseStartMinutes + row.startOffsetMinutes)
          : null;
        const segEnd = row
          ? minutesToTime(baseStartMinutes + row.startOffsetMinutes + row.duration)
          : null;
        const scheduledFields = segStart
          ? {
              scheduled_start_time: segStart.slice(0, 5),
              scheduled_end_time: segEnd?.slice(0, 5),
              scheduled_date: date,
            }
          : {};
        if (!pro) return { ...item, ...scheduledFields };
        const info = {
          id: pro.id,
          name: pro.name,
          role: pro.role || 'Professional',
          image: pro.image_url || null,
          rating: pro.rating || 0,
        };
        return {
          ...item,
          professional_id: pro.id,
          professional_name: pro.name,
          selectedProfessional: info,
          finalizedProfessional: info,
          ...scheduledFields,
        };
      });

      const primaryProId =
        assignments[resolvedPlan.plan[0]?.key] || appt.professional_id;
      const primaryPro = proById.get(primaryProId);

      const noteBits = [
        timeChanged ? `Time ${oldDate} ${oldTime} → ${newDateLabel} ${newTimeLabel}` : null,
        ...changedAssignments.map((row) => {
          const nextName = proById.get(assignments[row.key])?.name || 'professional';
          return `${row.name}: ${row.currentProfessionalName} → ${nextName}`;
        }),
      ].filter(Boolean);

      const updatePayload: Record<string, any> = {
        appointment_date: date,
        appointment_time: startTime,
        start_time: startTime,
        end_time: endTime,
        duration_minutes: computedDuration,
        services: updatedServices.length ? updatedServices : appt.services,
        notes: `${appt.notes || ''}\n[${format(new Date(), 'yyyy-MM-dd HH:mm')}] Admin adjust: ${noteBits.join('; ')}. Reason: ${reasonText}`,
        updated_at: new Date().toISOString(),
      };

      if (primaryPro) {
        const assignedPros = resolvedPlan.plan
          .map((row) => proById.get(assignments[row.key] || row.currentProfessionalId || ''))
          .filter((pro): pro is NonNullable<typeof pro> => Boolean(pro));
        const uniquePros: typeof assignedPros = [];
        assignedPros.forEach((pro) => {
          if (!uniquePros.some((row) => row.id === pro.id)) uniquePros.push(pro);
        });
        const previousData =
          appt.professional_data && typeof appt.professional_data === 'object'
            ? appt.professional_data
            : {};
        updatePayload.professional_id = primaryPro.id;
        updatePayload.professional_data = {
          ...previousData,
          primary: {
            id: primaryPro.id,
            name: primaryPro.name,
            role: primaryPro.role || 'Professional',
            image: primaryPro.image_url || null,
            rating: primaryPro.rating || 0,
          },
          original:
            previousData.original ||
            previousData.primary || {
              id: appt.professional_id,
              name: currentPrimaryName,
            },
          professionals: uniquePros.map((pro) => ({
            id: pro.id,
            name: pro.name,
            role: pro.role || 'Professional',
            image: pro.image_url || null,
            rating: pro.rating || 0,
          })),
          professionalIds: uniquePros.map((pro) => pro.id),
        };
      }

      const firstProId =
        resolvedPlan.plan.map((row: any) => assignments[row.key] || row.currentProfessionalId).find(Boolean);
      await api.adminAdjustAppointment(appt.id, {
        appointmentDate: String(updatePayload.appointment_date || appt.appointment_date || '').slice(0, 10),
        startTime: String(updatePayload.start_time || updatePayload.appointment_time || time),
        professionalId: firstProId || undefined,
        services: Array.isArray(updatePayload.services) ? updatePayload.services : undefined,
        notesAppend: noteBits.length
          ? `[${format(new Date(), 'yyyy-MM-dd HH:mm')}] Admin adjust: ${noteBits.join('; ')}. Reason: ${reasonText}`
          : `Admin adjust. Reason: ${reasonText}`,
      });

      const userId = appt.user_id || appt.profile_id;
      if (userId) {
        const summary = [
          timeChanged ? `New time: ${newDateLabel} at ${newTimeLabel}` : null,
          changedAssignments.length
            ? `Professional: ${changedAssignments
                .map((row) => `${row.name} → ${proById.get(assignments[row.key])?.name || 'professional'}`)
                .join(', ')}`
            : null,
        ]
          .filter(Boolean)
          .join('\n');

        const message = [
          summary || 'Your booking details were updated.',
          '',
          `Salon message: ${reasonText}`,
        ].join('\n');

        await api.notifyAppointmentAdminChange(String(appt.id), {
          message,
          title: 'Booking updated by salon',
        });
      }

      toast({
        title: 'Appointment updated',
        description: userId
          ? 'Saved and customer notified (Keep / Cancel options sent).'
          : 'Saved. No customer account to notify.',
      });
      notifySalonDataChanged();
      onOpenChange(false);
      onSuccess?.();
    } catch (error: any) {
      console.error('Failed to adjust appointment', error);
      toast({
        title: 'Update failed',
        description: isUniqueSlotError(error)
          ? 'This time slot is already booked for that specialist. Choose another time.'
          : error?.message || 'Could not update the appointment.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  }

  const canSaveTimes = isPerServiceMode
    ? serviceRows.every(
        (row) =>
          Boolean(serviceStartTimes[row.key]) &&
          (slotsByServiceKey[row.key] || []).some(
            (slot) => slot.start === serviceStartTimes[row.key]?.slice(0, 5)
          )
      )
    : availableSlots.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[90vh] w-full max-w-xl flex-col gap-0 overflow-hidden border-slate-200 bg-white p-0 sm:rounded-2xl"
        onInteractOutside={(event) => {
          // Date calendar Popover portals outside DialogContent; don't treat it as dismiss.
          const target = event.target as HTMLElement | null;
          if (target?.closest?.('[data-radix-popper-content-wrapper]')) {
            event.preventDefault();
          }
        }}
        onPointerDownOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (target?.closest?.('[data-radix-popper-content-wrapper]')) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader className="shrink-0 space-y-0.5 border-b border-slate-200 px-4 py-3 pr-12 text-left">
          <DialogTitle className="text-base font-semibold text-slate-900">Adjust appointment</DialogTitle>
          <p className="text-[11px] leading-snug text-slate-500">
            Update time or staff, then notify the customer.
          </p>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {serviceRows.length > 1 ? (
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-600">Scheduling</p>
              <div className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => switchSchedulingMode('continuous')}
                  disabled={saving || loading}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                    !isPerServiceMode
                      ? 'border border-slate-200 bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Together
                </button>
                <button
                  type="button"
                  onClick={() => switchSchedulingMode('per_service')}
                  disabled={saving || loading}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                    isPerServiceMode
                      ? 'border border-slate-200 bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  By service
                </button>
              </div>
            </div>
          ) : null}

          <div className={`grid gap-2.5 ${isPerServiceMode ? 'grid-cols-1' : 'grid-cols-2'}`}>
            <div className="space-y-1">
              <RequiredLabel htmlFor="adjust-date">Date</RequiredLabel>
              <Popover
                open={datePickerOpen}
                onOpenChange={(next) => {
                  if (saving) return;
                  setDatePickerOpen(next);
                }}
              >
                <PopoverTrigger asChild>
                  <Button
                    id="adjust-date"
                    type="button"
                    variant="outline"
                    disabled={saving}
                    className={cn(
                      'h-9 w-full justify-start gap-2 px-3 text-left text-sm font-normal',
                      !date && 'text-muted-foreground',
                      attempted &&
                        (!date ||
                          date < todayIso() ||
                          blockedSiblingDateSet.has(date) ||
                          isDateOutsideOfferWindow(date)) &&
                        'border-red-300'
                    )}
                  >
                    <CalendarIcon className="h-4 w-4 shrink-0 text-slate-500" />
                    <span className="truncate">
                      {date
                        ? format(new Date(`${date}T12:00:00`), 'MMM d, yyyy')
                        : 'Pick a date'}
                    </span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="z-[100] w-auto p-0"
                  align="start"
                  onOpenAutoFocus={(event) => event.preventDefault()}
                >
                  <Calendar
                    mode="single"
                    selected={parseLocalDate(date) || undefined}
                    defaultMonth={parseLocalDate(date) || undefined}
                    onSelect={(day) => {
                      if (!day) return;
                      const iso = formatLocalDate(day);
                      if (
                        iso < todayIso() ||
                        blockedSiblingDateSet.has(iso) ||
                        isDateOutsideOfferWindow(iso)
                      ) {
                        return;
                      }
                      setDate(iso);
                      setDatePickerOpen(false);
                    }}
                    disabled={(day) => {
                      const iso = formatLocalDate(day);
                      if (iso < todayIso()) return true;
                      if (blockedSiblingDateSet.has(iso)) return true;
                      return isDateOutsideOfferWindow(iso);
                    }}
                    modifiers={
                      siblingDateObjects.length
                        ? { packageSibling: siblingDateObjects }
                        : undefined
                    }
                    modifiersClassNames={
                      siblingDateObjects.length
                        ? {
                            packageSibling:
                              'bg-amber-100 text-amber-900 font-semibold line-through opacity-60',
                          }
                        : undefined
                    }
                    classNames={{
                      day_disabled:
                        'text-slate-300 opacity-40 line-through hover:bg-transparent hover:text-slate-300',
                    }}
                    initialFocus
                  />
                  {offerWindowActive && offerWindowLabel ? (
                    <p className="border-t border-sky-100 bg-sky-50 px-3 py-2 text-[10px] leading-snug text-sky-900">
                      Package/offer dates:{' '}
                      <span className="font-semibold">{offerWindowLabel}</span>. Dates outside
                      this range can&apos;t be selected.
                    </p>
                  ) : null}
                  {blockedSiblingDateLabels.length > 0 ? (
                    <p className="border-t border-slate-100 px-3 py-2 text-[10px] leading-snug text-slate-500">
                      Other visit days can&apos;t be selected: {blockedSiblingDateLabels.join(', ')}.
                      Navigate months to see them marked on the calendar.
                    </p>
                  ) : null}
                </PopoverContent>
              </Popover>
              {offerWindowActive && offerWindowLabel ? (
                <p className="rounded-md border border-sky-200 bg-sky-50 px-2 py-1.5 text-[10px] leading-snug text-sky-900">
                  Package/offer range:{' '}
                  <span className="font-semibold">{offerWindowLabel}</span>
                  {' — '}
                  you can&apos;t select a date outside this range.
                </p>
              ) : null}
              {blockedSiblingDateLabels.length > 0 ? (
                <p className="text-[10px] leading-snug text-amber-800">
                  Unavailable (other visits): {blockedSiblingDateLabels.join(', ')}
                </p>
              ) : null}
              {attempted && (!date || date < todayIso()) ? (
                <p className="text-[10px] text-red-600">Choose today or a future date.</p>
              ) : null}
              {attempted && date && blockedSiblingDateSet.has(date) ? (
                <p className="text-[10px] text-red-600">
                  That day is used by another visit in this booking.
                </p>
              ) : null}
              {attempted && date && isDateOutsideOfferWindow(date) ? (
                <p className="text-[10px] text-red-600">
                  That date is outside the package/offer valid range
                  {offerWindowLabel ? ` (${offerWindowLabel})` : ''}.
                </p>
              ) : null}
            </div>
            {!isPerServiceMode ? (
              <div className="space-y-1">
                <RequiredLabel>Start time</RequiredLabel>
                <Select
                  value={time}
                  onValueChange={setTime}
                  disabled={saving || loading || availableSlots.length === 0}
                >
                  <SelectTrigger className={`h-9 text-sm ${attempted && !time ? 'border-red-300' : ''}`}>
                    <SelectValue placeholder={availableSlots.length ? 'Select a start time' : 'No valid times'} />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    {availableSlots.map((slot) => (
                      <SelectItem key={slot.start} value={slot.start}>
                        {slot.display}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {attempted && !time ? (
                  <p className="text-[10px] text-red-600">Choose a start time.</p>
                ) : null}
              </div>
            ) : null}
          </div>
          <p className="text-[11px] leading-snug text-slate-500">
            {businessHours
              ? `Hours ${businessHours.label}`
              : 'Pick staff to see hours for this day'}
            {totalDuration
              ? isPerServiceMode
                ? ` · ${totalDuration} min total · pick a time per service`
                : ` · ${totalDuration} min booking · every ${SLOT_GRID_MINUTES} min`
              : ` · starts every ${SLOT_GRID_MINUTES} min`}
            {date === todayIso()
              ? ` · same-day lead ${SAME_DAY_LEAD_MINUTES} min`
              : ''}
            {!isPerServiceMode && availableSlots.length === 0
              ? ' · no valid times — try another date or professional'
              : ''}
            {isPerServiceMode &&
            serviceRows.some((row) => (slotsByServiceKey[row.key] || []).length === 0)
              ? ' · some services have no free times'
              : ''}
            .
          </p>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <RequiredLabel>
                {isPerServiceMode ? 'Staff & time for each service' : 'Staff for each service'}
              </RequiredLabel>
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" /> : null}
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200">
              {serviceRows.map((row, index) => {
                const options = professionalsForService(row);
                const warning = statusMessage(rowStatus[row.key]);
                const rowSlots = slotsByServiceKey[row.key] || [];
                return (
                  <div
                    key={row.key}
                    className={`px-2.5 py-1.5 ${index > 0 ? 'border-t border-slate-100' : ''}`}
                  >
                    <div className={`flex gap-2 ${isPerServiceMode ? 'flex-col sm:flex-row sm:items-center' : 'items-center'}`}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium leading-tight text-slate-900">
                          {row.name}
                          <span className="ml-1 font-normal text-slate-500">{row.duration} min</span>
                        </p>
                        {warning ? <p className="text-[10px] leading-tight text-rose-600">{warning}</p> : null}
                      </div>
                      <div className={`flex shrink-0 gap-2 ${isPerServiceMode ? 'w-full sm:w-auto' : ''}`}>
                        {isPerServiceMode ? (
                          <Select
                            value={serviceStartTimes[row.key] || ''}
                            onValueChange={(value) =>
                              setServiceStartTimes((prev) => ({ ...prev, [row.key]: value }))
                            }
                            disabled={saving || loading || rowSlots.length === 0}
                          >
                            <SelectTrigger
                              className={`h-8 w-full text-xs sm:w-[9.5rem] ${
                                attempted && !serviceStartTimes[row.key] ? 'border-red-300' : ''
                              }`}
                            >
                              <SelectValue
                                placeholder={rowSlots.length ? 'Select time' : 'No times'}
                              />
                            </SelectTrigger>
                            <SelectContent className="max-h-64">
                              {rowSlots.map((slot) => (
                                <SelectItem key={`${row.key}-${slot.start}`} value={slot.start}>
                                  {slot.display}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : null}
                        <Select
                          value={assignments[row.key] || ''}
                          onValueChange={(value) =>
                            setAssignments((prev) => ({ ...prev, [row.key]: value }))
                          }
                        >
                          <SelectTrigger className={`h-8 text-xs ${
                            isPerServiceMode ? 'w-full sm:w-[10.75rem]' : 'w-[10.75rem]'
                          } ${
                            attempted && !assignments[row.key] ? 'border-red-300' : ''
                          }`}>
                            <SelectValue placeholder="Select staff" />
                          </SelectTrigger>
                          <SelectContent>
                            {options.length === 0 ? (
                              <SelectItem value="__none" disabled>
                                No qualified professionals
                              </SelectItem>
                            ) : (
                              options.map((pro) => (
                                <SelectItem key={pro.id} value={pro.id}>
                                  {pro.name}
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {attempted && serviceRows.some((row) => !assignments[row.key]) ? (
              <p className="text-[10px] text-red-600">Choose staff for every service.</p>
            ) : null}
            {attempted &&
            isPerServiceMode &&
            serviceRows.some((row) => !serviceStartTimes[row.key]) ? (
              <p className="text-[10px] text-red-600">Choose a time for every service.</p>
            ) : null}
          </div>

          <div className="space-y-1">
            <RequiredLabel>Message to customer</RequiredLabel>
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={2}
              placeholder="Short note the customer will see in their notification…"
              className={`min-h-[3.25rem] resize-none text-sm ${
                attempted && !reason.trim() ? 'border-red-300' : ''
              }`}
              disabled={saving}
            />
            {attempted && !reason.trim() ? (
              <p className="text-[10px] text-red-600">Add a short message for the customer notification.</p>
            ) : null}
          </div>
        </div>

        <DialogFooter className="shrink-0 gap-2 border-t border-slate-200 px-4 py-3">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button
            size="sm"
            className="bg-slate-900 text-white hover:bg-slate-800"
            onClick={() => void handleSubmit()}
            disabled={saving || loading || !canSaveTimes}
          >
            {saving ? 'Saving...' : 'Save & Notify'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
