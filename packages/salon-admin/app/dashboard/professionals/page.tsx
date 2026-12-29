'use client';

import { useEffect, useMemo, useState, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CharCount } from '@/components/ui/char-count';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { api, asList, fetchAllPages, invalidateApiGetCache, peekApiGet } from '@/lib/api-client';
import { adminCancelAppointments } from '@/lib/admin-cancel-appointments';
import { FORM_LIMITS, clampText, textLengthError, lettersNameError } from '@/lib/form-limits';
import { Plus, Edit2, Trash2, Star, Upload, User, Clock, Calendar, ChevronLeft, ChevronRight, CheckCircle, Loader2, AlertCircle, Power, UserX, UserCheck, Search, X, ArrowUp, ArrowDown, LayoutGrid, Users, CalendarDays } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useRequireBranchAction } from '@/hooks/useRequireBranchAction';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { format } from 'date-fns';
import { useSalon } from '@/lib/salon-context';
import { ProfessionalDetailsSheet } from '@/components/professionals/ProfessionalDetailsSheet';
import { 
  Database, 
  Professional, 
  ProfessionalInsert, 
  ProfessionalUpdate,
  ServiceCategory,
  ProfessionalSpecialization,
  WorkSchedule 
} from '@/lib/database.types';

type BusinessHourRange = { open: string; close: string; enabled: boolean };

/** API returns salon_id; generated DB types omit it on Professional. */
type ProfessionalRow = Professional & { salon_id?: string | null; salonId?: string | null };

function getProfessionalSalonId(pro: ProfessionalRow | null | undefined): string | null {
  if (!pro) return null;
  const id = pro.salon_id || pro.salonId || null;
  return id ? String(id) : null;
}

const WEEK_DAYS = [
  { day: 1, key: 'monday', label: 'Monday' },
  { day: 2, key: 'tuesday', label: 'Tuesday' },
  { day: 3, key: 'wednesday', label: 'Wednesday' },
  { day: 4, key: 'thursday', label: 'Thursday' },
  { day: 5, key: 'friday', label: 'Friday' },
  { day: 6, key: 'saturday', label: 'Saturday' },
  { day: 0, key: 'sunday', label: 'Sunday' },
] as const;

const DEFAULT_BUSINESS_HOURS: Record<number, BusinessHourRange> = WEEK_DAYS.reduce((acc, { day }) => {
  acc[day] = { open: '09:00', close: '17:00', enabled: true };
  return acc;
}, {} as Record<number, BusinessHourRange>);

function convertTo24Hour(time12h: string): string {
  const str = (time12h || '').trim().toUpperCase();
  const match = str.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (!match) return '';
  let hour = parseInt(match[1], 10);
  const minute = match[2];
  const ampm = match[3];
  if (ampm === 'AM') {
    if (hour === 12) hour = 0;
  } else if (hour !== 12) {
    hour += 12;
  }
  return `${String(hour).padStart(2, '0')}:${minute}`;
}

function format24hTo12h(time24h: string): string {
  if (!time24h) return '—';
  const [hStr = '0', mStr = '00'] = time24h.split(':');
  let h = Number(hStr);
  const ampm = h >= 12 ? 'PM' : 'AM';
  if (h === 0) h = 12;
  else if (h > 12) h -= 12;
  return `${h}:${mStr} ${ampm}`;
}

function compareTimes(a: string, b: string): number {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  return a.localeCompare(b);
}

function timeToMinutes(time: string): number {
  const normalized = String(time || '').slice(0, 8);
  const [hours, minutes] = normalized.split(':').map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return NaN;
  return hours * 60 + minutes;
}

function minutesToTime24(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getWeekdayFromDateKey(dateKey: string): number {
  const key = String(dateKey || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return NaN;
  return new Date(`${key}T12:00:00`).getDay();
}

function parseServicesArray(rawServices: unknown): any[] {
  if (Array.isArray(rawServices)) return rawServices;
  if (typeof rawServices === 'string' && rawServices.trim()) {
    try {
      const parsed = JSON.parse(rawServices);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function appointmentIncludesProfessional(appt: any, professionalId: string): boolean {
  const target = String(professionalId || '');
  if (!target) return false;
  if (String(appt.professional_id || appt.professionalId || '') === target) return true;

  const services = parseServicesArray(appt.services);
  if (services.some((s: any) => String(s.professional_id || s.professionalId || '') === target)) {
    return true;
  }

  const segments = appt.segments || appt.appointment_segments || [];
  if (
    Array.isArray(segments) &&
    segments.some((seg: any) => String(seg.professional_id || seg.professionalId || '') === target)
  ) {
    return true;
  }

  const rawProData = appt.professional_data || appt.professionalData;
  const proData =
    typeof rawProData === 'string'
      ? (() => {
          try {
            return JSON.parse(rawProData);
          } catch {
            return null;
          }
        })()
      : rawProData;
  if (proData && typeof proData === 'object') {
    if (String(proData.primary?.id || '') === target) return true;
    if (
      Array.isArray(proData.professionals) &&
      proData.professionals.some((p: any) => String(p?.id || '') === target)
    ) {
      return true;
    }
  }
  return false;
}

function getProfessionalTimeWindowsOnAppointment(
  appt: any,
  professionalId: string,
): Array<{ start: number; end: number }> {
  const segments = (appt.segments || appt.appointment_segments || []).filter(
    (seg: any) => String(seg.professional_id || seg.professionalId) === professionalId,
  );
  if (segments.length > 0) {
    return segments.map((seg: any) => {
      const start = timeToMinutes(String(seg.start_time || '').slice(0, 8));
      const end =
        timeToMinutes(String(seg.end_time || '').slice(0, 8)) ||
        start + Number(seg.duration_minutes || 0);
      return { start, end };
    });
  }
  if ((appt.professional_id || appt.professionalId) === professionalId) {
    const start = timeToMinutes(String(appt.start_time || appt.appointment_time || '').slice(0, 8));
    const end =
      timeToMinutes(String(appt.end_time || '').slice(0, 8)) ||
      start + Number(appt.duration_minutes || 0);
    return [{ start, end }];
  }
  return [];
}

function windowsFitWithinHours(
  windows: Array<{ start: number; end: number }>,
  startTime: string,
  endTime: string,
): boolean {
  const workStart = timeToMinutes(String(startTime || '').slice(0, 8));
  const workEnd = timeToMinutes(String(endTime || '').slice(0, 8));
  if (Number.isNaN(workStart) || Number.isNaN(workEnd)) return true;
  return windows.every(
    (w) =>
      !Number.isNaN(w.start) &&
      !Number.isNaN(w.end) &&
      w.start >= workStart &&
      w.end <= workEnd,
  );
}

function resolveApptCustomerName(appt: any): string {
  if (appt.profiles) {
    const name = `${appt.profiles.first_name || ''} ${appt.profiles.last_name || ''}`.trim();
    if (name) return name;
  }
  return appt.customer_name || appt.customerName || 'Customer';
}

function clampTime(value: string, min: string, max: string): string {
  if (!value) return min;
  if (compareTimes(value, min) < 0) return min;
  if (compareTimes(value, max) > 0) return max;
  return value;
}

function parseBusinessHoursPayload(payload: any): Record<number, BusinessHourRange> {
  const parsed: Record<number, BusinessHourRange> = {};
  WEEK_DAYS.forEach(({ day }) => {
    parsed[day] = { ...DEFAULT_BUSINESS_HOURS[day] };
  });

  if (!payload) return parsed;
  
  let jsonPayload = payload;
  if (typeof payload === 'string') {
    try {
      jsonPayload = JSON.parse(payload);
    } catch {
      return parsed;
    }
  }

  if (typeof jsonPayload !== 'object') {
    return parsed;
  }

  WEEK_DAYS.forEach(({ key, day }) => {
    const raw = jsonPayload[key];
    if (!raw || typeof raw !== 'string' || raw.trim().toUpperCase() === 'OFF') {
      parsed[day] = { ...parsed[day], enabled: false };
      return;
    }

    const [startRaw = '', endRaw = ''] = raw.split('-');
    const open = convertTo24Hour(startRaw.trim()) || parsed[day].open;
    const close = convertTo24Hour(endRaw.trim()) || parsed[day].close;
    parsed[day] = {
      open,
      close: compareTimes(close, open) > 0 ? close : '23:59',
      enabled: true,
    };
  });

  return parsed;
}

export default function ProfessionalsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { salonId, salonReady, isHQ, assignedSalonId, viewingAll } = useSalon();
  const { requireBranch } = useRequireBranchAction();
  const branchSalonId = isHQ ? salonId : assignedSalonId || salonId;
  /**
   * Sidebar branch when one is selected; otherwise the salon of the pro being
   * edited / scheduled / toggled (All branches HQ mode).
   */
  const actionSalonIdRef = useRef<string | null>(null);
  const resolveScopedSalonId = (entitySalonId?: string | null): string | undefined =>
    branchSalonId || entitySalonId || actionSalonIdRef.current || undefined;
  /** Deep-link seed from Services → Assign Pro → Add new professional. */
  const pendingAddSeedRef = useRef<{ categoryId: string | null; serviceId: string | null } | null>(null);
  const addDeepLinkHandledKeyRef = useRef<string | null>(null);
  const cachedProfessionals = asList<Professional>(
    peekApiGet(`/api/v1/professionals?includeInactive=true`, branchSalonId || undefined)
  );
  const [professionals, setProfessionals] = useState<Professional[]>(cachedProfessionals);
  const [serviceCategories, setServiceCategories] = useState<ServiceCategory[]>([]);
  const [allServices, setAllServices] = useState<
    Array<{ id: string; name: string; category_id: string | null; is_active?: boolean | number | string | null }>
  >([]);
  const [professionalSpecializations, setProfessionalSpecializations] = useState<{ [key: string]: string[] }>({});
  const [workSchedules, setWorkSchedules] = useState<{ [key: string]: WorkSchedule[] }>({});
  const [reviewsByProfessional, setReviewsByProfessional] = useState<{
    [professionalId: string]: {
      average: number;
      count: number;
      recent: Array<{ id: string; rating: number; review_text: string | null; reviewer_name: string | null; reviewer_avatar: string | null; created_at: string; reference_id: string | null; is_hidden: boolean | null }>;
      all?: Array<{ id: string; rating: number; review_text: string | null; reviewer_name: string | null; reviewer_avatar: string | null; created_at: string; reference_id: string | null; is_hidden: boolean | null }>;
    };
  }>({});
  const [sortBy, setSortBy] = useState<'name' | 'rating' | 'reviews'>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [loading, setLoading] = useState(cachedProfessionals.length === 0);
  /** True after the first professionals/catalog fetch finishes (success or failure). */
  const [hasFetchedCatalog, setHasFetchedCatalog] = useState(false);
  useSignalPageReady(salonReady && !loading);
  const [togglingProfessionalId, setTogglingProfessionalId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const [selectedProfessional, setSelectedProfessional] = useState<Professional | null>(null);
  const [toggleDialogOpen, setToggleDialogOpen] = useState(false);
  const [professionalToToggle, setProfessionalToToggle] = useState<{
    professional: Professional;
    upcomingAppointments: any[];
    action: 'disable' | 'enable';
  } | null>(null);
  const [disableAction, setDisableAction] = useState<'keep' | 'reassign' | 'cancel'>('keep');
  const [selectedReassignProfessional, setSelectedReassignProfessional] = useState<string>('');
  const [reassignmentReason, setReassignmentReason] = useState('');
  const [availableProfessionals, setAvailableProfessionals] = useState<Array<{
    professionalId: string;
    professionalName: string;
    professionalRole: string;
    professionalImage: string | null;
    appointmentIds: string[];
    reason: string;
  }>>([]);
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [scheduleConflictOpen, setScheduleConflictOpen] = useState(false);
  const [scheduleConflict, setScheduleConflict] = useState<{
    professionalId: string;
    professionalName: string;
    day: number;
    appointments: any[];
    intent: 'remove_day' | 'hours';
    queue: Array<{ day: number; appointments: any[]; intent: 'remove_day' | 'hours' }>;
  } | null>(null);
  const [scheduleConflictAction, setScheduleConflictAction] = useState<'reassign' | 'cancel'>('reassign');
  const [scheduleConflictReassignPro, setScheduleConflictReassignPro] = useState('');
  const [scheduleConflictReason, setScheduleConflictReason] = useState('');
  const [scheduleConflictAvailablePros, setScheduleConflictAvailablePros] = useState<
    Array<{
      professionalId: string;
      professionalName: string;
      professionalRole: string;
      professionalImage: string | null;
      appointmentIds: string[];
      reason: string;
    }>
  >([]);
  const [scheduleConflictLoadingPros, setScheduleConflictLoadingPros] = useState(false);
  const [scheduleConflictProcessing, setScheduleConflictProcessing] = useState(false);
  const upcomingApptsForScheduleRef = useRef<any[]>([]);
  const scheduleApptsLoadedForRef = useRef<string | null>(null);
  const scheduleApptsLoadingRef = useRef<{ professionalId: string; promise: Promise<void> } | null>(null);
  const scheduleApptsLoadGenRef = useRef(0);
  const scheduleConflictOpenRef = useRef(false);
  const scheduleBaselineRef = useRef<{
    selectedDays: number[];
    daySchedules: Record<number, { start_time: string; end_time: string }>;
    start_time: string;
    end_time: string;
  } | null>(null);
  /** Top work-schedule times were used to push onto selected days (unsaved UI). */
  const [scheduleApplyAllTouched, setScheduleApplyAllTouched] = useState(false);
  const scheduleSaveAfterConflictsRef = useRef(false);
  const [editingProfessional, setEditingProfessional] = useState<Professional | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<{ bio?: string; specialization?: string; name?: string; role?: string }>({});
  const { toast } = useToast();
  const bioTextareaRef = useRef<HTMLTextAreaElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const roleInputRef = useRef<HTMLInputElement>(null);
  const [bioLength, setBioLength] = useState(0);

  const [formData, setFormData] = useState<ProfessionalInsert>({
    name: '',
    role: '',
    bio: '',
    is_active: true,
  });

  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [categorySortDirection, setCategorySortDirection] = useState<'asc' | 'desc'>('asc');
  const categoryScrollRef = useRef<HTMLDivElement>(null);
  const [scheduleData, setScheduleData] = useState({
    professional_id: '',
    selectedDays: [] as number[],
    start_time: '09:00',
    end_time: '17:00',
    is_active: true,
  });

  const [daySchedules, setDaySchedules] = useState<{ [key: number]: { start_time: string; end_time: string } }>({});
  const [salonBusinessHours, setSalonBusinessHours] = useState<Record<number, BusinessHourRange>>(parseBusinessHoursPayload(null));
  const [salonDefaultSchedule, setSalonDefaultSchedule] = useState<{ startTime: string; endTime: string; days: number[] } | null>(null);
  /** Branch-scoped catalog while edit dialog is open under All branches. */
  const [dialogCatalog, setDialogCatalog] = useState<{
    categories: ServiceCategory[];
    services: Array<{ id: string; name: string; category_id: string | null; is_active?: boolean | number | string | null }>;
  } | null>(null);

  // Per-category excluded services for the form:
  // key = category_id, value = array of service_ids that this professional does NOT perform.
  const [excludedServicesByCategory, setExcludedServicesByCategory] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!salonReady) return;
    fetchData();
  }, [salonReady, salonId, viewingAll]);

  // Keep detail sheet professional in sync after list refreshes (e.g. activate/deactivate)
  useEffect(() => {
    if (!selectedProfessional?.id) return;
    const updated = professionals.find((p) => p.id === selectedProfessional.id) || null;
    if (updated) setSelectedProfessional(updated);
  }, [professionals, selectedProfessional?.id]);

  function applyAddProfessionalSeed(seed: { categoryId: string | null; serviceId: string | null } | null) {
    if (!seed?.categoryId) return;
    const categoryExists = serviceCategories.some((c) => c.id === seed.categoryId);
    if (!categoryExists) return;
    setSelectedCategories([seed.categoryId]);
    setActiveCategoryId(seed.categoryId);
    // Default: all services in the category stay checked (empty exclusions).
    // If a specific service was passed from Services, keep it included (no-op with empty exclusions).
    if (seed.serviceId) {
      setExcludedServicesByCategory((prev) => {
        const current = prev[seed.categoryId!] || [];
        if (!current.includes(seed.serviceId!)) return prev;
        return {
          ...prev,
          [seed.categoryId!]: current.filter((id) => id !== seed.serviceId),
        };
      });
    }
  }

  // Services page deep-link: /dashboard/professionals?add=1&categoryId=…&serviceId=…
  useEffect(() => {
    if (!salonReady || !hasFetchedCatalog) return;

    const addParam = searchParams.get('add');
    const wantAdd = addParam === '1' || addParam === 'true';
    if (!wantAdd) {
      addDeepLinkHandledKeyRef.current = null;
      return;
    }

    const categoryId = searchParams.get('categoryId') || searchParams.get('category') || '';
    const serviceId = searchParams.get('serviceId') || searchParams.get('service') || '';
    const handleKey = `${addParam}|${categoryId}|${serviceId}`;
    if (addDeepLinkHandledKeyRef.current === handleKey) return;
    addDeepLinkHandledKeyRef.current = handleKey;

    const cleanParams = new URLSearchParams(searchParams.toString());
    ['add', 'categoryId', 'category', 'serviceId', 'service'].forEach((key) => {
      cleanParams.delete(key);
    });
    const qs = cleanParams.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });

    if (!requireBranch('add a professional')) return;

    const seed = {
      categoryId: categoryId || null,
      serviceId: serviceId || null,
    };
    pendingAddSeedRef.current = seed;
    setEditingProfessional(null);
    resetForm();
    applyAddProfessionalSeed(seed);
    pendingAddSeedRef.current = null;
    setDialogOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- consume once per query key; resetForm/apply are stable enough for this deep-link
  }, [salonReady, hasFetchedCatalog, searchParams, serviceCategories, pathname, router]);

  function openProfessionalDetails(professional: Professional) {
    setSelectedProfessional(professional);
    setDetailSheetOpen(true);
  }

  async function ensureBusinessHoursForSalon(targetSalonId: string) {
    try {
      const salonData = (await api.salon(targetSalonId)) as any;
      setSalonBusinessHours(parseBusinessHoursPayload(salonData?.business_hours || null));
      const raw = salonData?.default_professional_schedule;
      if (raw && typeof raw === 'object' && Array.isArray(raw.days)) {
        const start = typeof raw.startTime === 'string' ? raw.startTime : '09:00';
        const end = typeof raw.endTime === 'string' ? raw.endTime : '17:00';
        setSalonDefaultSchedule({ startTime: start, endTime: end, days: raw.days });
      } else {
        setSalonDefaultSchedule(null);
      }
    } catch (err) {
      console.warn('Failed to load branch business hours for professional action:', err);
    }
  }

  async function loadDialogCatalogForSalon(targetSalonId: string) {
    try {
      const [cats, svcs] = await Promise.all([
        api.categories(targetSalonId),
        api.services(targetSalonId, true),
      ]);
      setDialogCatalog({
        categories: asList<ServiceCategory>(cats),
        services: asList(svcs),
      });
    } catch (err) {
      console.warn('Failed to load branch catalog for professional edit:', err);
      setDialogCatalog(null);
    }
  }

  function beginProfessionalAction(pro: ProfessionalRow | null | undefined) {
    const proSalonId = getProfessionalSalonId(pro);
    actionSalonIdRef.current = proSalonId;
    return proSalonId;
  }

  function endProfessionalAction() {
    actionSalonIdRef.current = null;
  }

  const activeBusinessDays = Object.values(salonBusinessHours).filter((day) => day.enabled);
  const hasActiveBusinessHours = activeBusinessDays.length > 0;
  const earliestBusinessOpen = activeBusinessDays.reduce(
    (min, cur) => (compareTimes(cur.open, min) < 0 ? cur.open : min),
    activeBusinessDays[0]?.open || '00:00'
  );
  const latestBusinessClose = activeBusinessDays.reduce(
    (max, cur) => (compareTimes(cur.close, max) > 0 ? cur.close : max),
    activeBusinessDays[0]?.close || '23:59'
  );

  function enforceWithinBusinessHours(day: number, start: string, end: string): { start_time: string; end_time: string } {
    const limits = salonBusinessHours[day];
    if (!limits || !limits.enabled) {
      return { start_time: start, end_time: end };
    }

    let safeStart = clampTime(start, limits.open, limits.close);
    let safeEnd = clampTime(end, limits.open, limits.close);

    if (compareTimes(safeEnd, safeStart) <= 0) {
      safeStart = limits.open;
      safeEnd = compareTimes(limits.close, limits.open) > 0 ? limits.close : '23:59';
    }

    return { start_time: safeStart, end_time: safeEnd };
  }

  function handleDefaultTimeChange(field: 'start_time' | 'end_time', value: string) {
    const min = earliestBusinessOpen || '00:00';
    const max = latestBusinessClose || '23:59';
    const clamped = clampTime(value, min, max);
    if (clamped !== value && hasActiveBusinessHours) {
      toast({
        title: 'Time adjusted',
        description: `Must be within salon hours: ${format24hTo12h(earliestBusinessOpen)} - ${format24hTo12h(latestBusinessClose)}`,
        variant: 'destructive',
      });
    }

    setScheduleData((prev) => {
      const next = { ...prev, [field]: clamped };
      if (compareTimes(next.end_time, next.start_time) <= 0) {
        if (field === 'start_time') {
          next.end_time = clampTime(latestBusinessClose, clamped, max);
        } else {
          next.start_time = clampTime(earliestBusinessOpen, min, next.end_time);
        }
        if (compareTimes(next.end_time, next.start_time) <= 0) {
          next.start_time = min;
          next.end_time = max;
        }
      }
      // Same action as salon profile "Apply to all days": push onto every selected day.
      // Does not change day selection — All / Clear / Apply Default stay unchanged.
      if (next.selectedDays.length > 0) {
        setScheduleApplyAllTouched(true);
        setDaySchedules((prevDays) => {
          const updated = { ...prevDays };
          next.selectedDays.forEach((day) => {
            updated[day] = enforceWithinBusinessHours(day, next.start_time, next.end_time);
          });
          return updated;
        });
      }
      return next;
    });
  }

  async function fetchData() {
    try {
      const [professionalsRes, serviceCategoriesRes, servicesRes, salonRows] = await Promise.all([
        api.professionals(branchSalonId || undefined, true),
        api.categories(branchSalonId || undefined),
        api.services(branchSalonId || undefined, true),
        branchSalonId ? api.salon(branchSalonId) : api.salons(),
      ]);

      const pros = asList<any>(professionalsRes);
      setProfessionals(pros);
      setServiceCategories(asList(serviceCategoriesRes));
      setAllServices(asList(servicesRes));

      const salonRow = Array.isArray(salonRows) ? salonRows[0] : salonRows;
      const businessHoursPayload = salonRow?.business_hours || null;
      setSalonBusinessHours(parseBusinessHoursPayload(businessHoursPayload));
      const raw = salonRow?.default_professional_schedule;
      if (raw && typeof raw === 'object' && Array.isArray(raw.days)) {
        const start = typeof raw.startTime === 'string' ? raw.startTime : '09:00';
        const end = typeof raw.endTime === 'string' ? raw.endTime : '17:00';
        setSalonDefaultSchedule({ startTime: start, endTime: end, days: raw.days });
      } else {
        setSalonDefaultSchedule(null);
      }

      // Group specializations by professional (for listing cards)
      const specializationMapping: { [key: string]: string[] } = {};
      const specializationsRes = {
        data: pros.flatMap((pro: any) =>
          (pro.specializations || []).map((spec: any) => ({
            ...spec,
            professional_id: pro.id,
          }))
        ),
      };
      (specializationsRes.data || []).forEach((spec: any) => {
        if (!specializationMapping[spec.professional_id]) {
          specializationMapping[spec.professional_id] = [];
        }
        specializationMapping[spec.professional_id].push(spec.category_id);
      });
      setProfessionalSpecializations(specializationMapping);
      setLoading(false);

      // Try JSON-based schedules first; fall back to row-per-day if not present
      try {
        const jsonSchedules = (
          await Promise.all(
            pros.map(async (pro: any) => {
              try {
                const row = (await api.schedule(pro.id)) as any;
                return row ? { professional_id: pro.id, schedule: typeof row.schedule === 'string' ? JSON.parse(row.schedule) : row.schedule } : null;
              } catch {
                return null;
              }
            })
          )
        ).filter(Boolean);
        const jsonErr = null;
        if (jsonErr) throw jsonErr;
        const mapFromJson: { [key: string]: WorkSchedule[] } = {} as any;
        (jsonSchedules || []).forEach((row: any) => {
          const days = row.schedule?.days || {};
          const items: any[] = Object.keys(days).map((k) => {
            const d = Number(k);
            return {
              id: `${row.professional_id}-${d}`,
              professional_id: row.professional_id,
              day_of_week: d,
              start_time: days[k]?.start_time || '09:00',
              end_time: days[k]?.end_time || '17:00',
              is_active: !!row.schedule?.is_active,
            } as any;
          });
          mapFromJson[row.professional_id] = items;
        });
        setWorkSchedules(mapFromJson);
      } catch (_ignoredJson) {
        // Fallback to row-per-day table if exists
        try {
          const wsData: any[] = [];
          const wsError = null;
          if (wsError) throw wsError;
          const wsMap: { [key: string]: WorkSchedule[] } = {} as any;
          (wsData || []).forEach((ws: any) => {
            if (!wsMap[ws.professional_id]) wsMap[ws.professional_id] = [] as any;
            wsMap[ws.professional_id].push(ws);
          });
          setWorkSchedules(wsMap);
        } catch (_ignoredRows) {
          setWorkSchedules({});
        }
      }

      // Fetch reviews per professional (average, count, recent)
      if (pros.length > 0) {
        const proIds = pros.map((p: any) => p.id);
        const reviewsData = asList<any>(await api.reviews(branchSalonId || undefined)).filter((row) =>
          proIds.includes(row.professional_id)
        );
        const reviewsError = null;
        if (reviewsError) throw reviewsError;

        const map: {
          [pid: string]: { ratings: number[]; recent: Array<{ id: string; rating: number; review_text: string | null; reviewer_name: string | null; reviewer_avatar: string | null; created_at: string; reference_id: string | null; is_hidden: boolean | null }>; };
        } = {} as any;
        (reviewsData || []).forEach((r: any) => {
          if (!map[r.professional_id]) {
            map[r.professional_id] = { ratings: [], recent: [] };
          }
          // Only count non-hidden reviews for average and count
          if (!r.is_hidden) {
            map[r.professional_id].ratings.push(Number(r.rating));
          }
          map[r.professional_id].recent.push({
            id: r.id,
            rating: Number(r.rating),
            review_text: r.review_text,
            reviewer_name: r.reviewer_name,
            reviewer_avatar: r.reviewer_avatar,
            created_at: r.created_at,
            reference_id: r.reference_id || null,
            is_hidden: r.is_hidden || false,
          });
        });

        const finalMap: any = {};
        Object.keys(map).forEach((pid) => {
          const ratings = map[pid].ratings;
          const avg = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : 0;
          const allSorted = map[pid].recent
            .sort((a, b) => (new Date(b.created_at).getTime() - new Date(a.created_at).getTime()));
          const recent = allSorted.slice(0, 3);
          finalMap[pid] = { average: avg, count: ratings.length, recent, all: allSorted };
        });
        setReviewsByProfessional(finalMap);
      } else {
        setReviewsByProfessional({});
      }
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
      setHasFetchedCatalog(true);
    }
  }

  async function toggleReviewVisibility(reviewId: string, professionalId: string, currentHiddenStatus: boolean) {
    try {
      const newHiddenStatus = !currentHiddenStatus;
      
      // Update database first
      const data = [await api.setReviewHidden(reviewId, newHiddenStatus)];
      const error = null;
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('No review was updated. Please check if the review exists and you have permission.');
      }

      // Update local state optimistically
      setReviewsByProfessional((prev) => {
        const profReviews = prev[professionalId];
        if (!profReviews) return prev;

        const updatedRecent = profReviews.recent.map((r) =>
          r.id === reviewId ? { ...r, is_hidden: newHiddenStatus } : r
        );
        const updatedAll = (profReviews.all || profReviews.recent).map((r) =>
          r.id === reviewId ? { ...r, is_hidden: newHiddenStatus } : r
        );

        // Recalculate average and count (only non-hidden reviews from all)
        const visibleRatings = updatedAll
          .filter((r) => !r.is_hidden)
          .map((r) => r.rating);
        const avg = visibleRatings.length
          ? visibleRatings.reduce((a, b) => a + b, 0) / visibleRatings.length
          : 0;

        return {
          ...prev,
          [professionalId]: {
            average: avg,
            count: visibleRatings.length,
            recent: updatedRecent,
            all: updatedAll,
          },
        };
      });

      toast({
        title: 'Success',
        description: `Review ${newHiddenStatus ? 'hidden' : 'unhidden'} successfully`,
      });

      // Refetch data after a short delay to ensure database consistency
      setTimeout(async () => {
        await fetchData();
      }, 500);
    } catch (error: any) {
      console.error('Failed to toggle review visibility:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to update review visibility. Please try again.',
        variant: 'destructive',
      });
    }
  }

  async function syncProfessionalSpecializations(professionalId: string) {
    // Persist selected categories + per-category unchecked (excluded) services.
    const exclusions: Record<string, string[]> = {};
    for (const categoryId of selectedCategories) {
      const excluded = excludedServicesByCategory[categoryId];
      if (Array.isArray(excluded) && excluded.length > 0) {
        exclusions[categoryId] = excluded;
      }
    }
    await api.setSpecializations(professionalId, selectedCategories, exclusions);
  }

  async function createDefaultScheduleForNewProfessional(professionalId: string): Promise<{ scheduleApplied: boolean; activeDays: string[]; noBusinessHours: boolean }> {
    const salonData = branchSalonId
      ? ((await api.salon(branchSalonId)) as any)
      : asList<any>(await api.salons())[0];
    const salonFetchError = null;
    if (salonFetchError) console.error('Failed to fetch business hours:', salonFetchError);
    const currentBusinessHours = salonData?.business_hours ? parseBusinessHoursPayload(salonData.business_hours) : salonBusinessHours;
    const scheduleDays: Record<number, { start_time: string; end_time: string }> = {};
    WEEK_DAYS.forEach(({ day }) => {
      const dayHours = currentBusinessHours[day];
      if (dayHours?.enabled) scheduleDays[day] = { start_time: dayHours.open, end_time: dayHours.close };
    });
    const activeDays = Object.keys(scheduleDays)
      .map((d) => WEEK_DAYS.find((wd) => wd.day === Number(d))?.label || '')
      .filter(Boolean);
    if (Object.keys(scheduleDays).length === 0) return { scheduleApplied: false, activeDays: [], noBusinessHours: true };
    let scheduleError = null;
    try {
      await api.saveSchedule(professionalId, { is_active: true, days: scheduleDays });
    } catch (err: any) {
      scheduleError = err;
    }
    if (scheduleError) {
      console.error('Failed to create default schedule:', scheduleError);
      return { scheduleApplied: false, activeDays: [], noBusinessHours: false };
    }
    return { scheduleApplied: true, activeDays, noBusinessHours: false };
  }

  async function handleSubmit(e: React.FormEvent) {
    const editSalonId = getProfessionalSalonId(editingProfessional as ProfessionalRow | null);
    if (
      !requireBranch(editingProfessional ? 'edit this professional' : 'add a professional', {
        entitySalonId: editingProfessional ? editSalonId : null,
      })
    ) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    if (imageFile) {
      const maxSizeMB = 1.5;
      const maxSize = maxSizeMB * 1024 * 1024;
      if (imageFile.size > maxSize) {
        setImageError(`Image must be smaller than ${maxSizeMB}MB`);
        toast({ title: 'Image too large', description: `Please choose an image smaller than ${maxSizeMB}MB.`, variant: 'destructive' });
        return;
      }
    }
    const name = (nameInputRef.current?.value ?? '').trim();
    const role = (roleInputRef.current?.value ?? '').trim();
    const bio = (bioTextareaRef.current?.value ?? '').trim();
    const nextFormErrors: typeof formErrors = {};
    if (!bio) nextFormErrors.bio = 'Bio is required';
    else {
      const bioErr = textLengthError(bio, { required: true, ...FORM_LIMITS.bio, label: 'Bio' });
      if (bioErr) nextFormErrors.bio = bioErr;
    }
    if (selectedCategories.length === 0) nextFormErrors.specialization = 'Select at least one specialization';
    if (/[0-9]/.test(name)) nextFormErrors.name = 'Please enter letters only (no numbers or special characters)';
    if (/[0-9]/.test(role)) nextFormErrors.role = 'Please enter letters only (no numbers or special characters)';
    if (!name) nextFormErrors.name = nextFormErrors.name || 'Full name is required';
    if (!role) nextFormErrors.role = nextFormErrors.role || 'Role is required';
    if (name && !nextFormErrors.name) {
      const nameErr = lettersNameError(name, { required: true, ...FORM_LIMITS.professionalName, label: 'Full name' });
      if (nameErr) nextFormErrors.name = nameErr;
    }
    if (role && !nextFormErrors.role) {
      const roleErr = lettersNameError(role, { required: true, ...FORM_LIMITS.role, label: 'Role' });
      if (roleErr) nextFormErrors.role = roleErr;
    }
    if (Object.keys(nextFormErrors).length) {
      setFormErrors(nextFormErrors);
      return;
    }
    setFormErrors({});
    setIsSubmitting(true);
    setImageError(null);
    try {
      let uploadedImageUrl: string | null = null;
      if (imageFile) {
        try {
          uploadedImageUrl = await handleImageUpload(imageFile);
          if (!uploadedImageUrl) {
            setIsSubmitting(false);
            return;
          }
        } catch {
          setIsSubmitting(false);
          toast({ title: 'Error', description: 'Failed to upload image. Please try again.', variant: 'destructive' });
          return;
        }
      }
      // Edit form does not control activation — that is a separate Activate/Deactivate action.
      // Never send is_active on update or inactive pros get flipped active by Save Changes.
      const basePayload: any = { name, role, bio };
      if (editingProfessional) {
        const updateData: any = { ...basePayload };
        if (uploadedImageUrl) updateData.image_url = uploadedImageUrl;
        else if (!imagePreview && editingProfessional.image_url) updateData.image_url = null;
        await api.updateProfessional(editingProfessional.id, updateData);
        await syncProfessionalSpecializations(editingProfessional.id);
        toast({ title: 'Success', description: 'Professional updated successfully' });
      } else {
        const locationId = branchSalonId;
        if (!locationId) {
          toast({
            title: isHQ ? 'Select a branch' : 'Branch not assigned',
            description: isHQ
              ? 'Choose a branch in the sidebar before adding a professional. Staff belong to one branch.'
              : 'This login is not linked to a branch, so a professional cannot be added.',
            variant: 'destructive',
          });
          setIsSubmitting(false);
          return;
        }
        const professionalData = (await api.createProfessional(
          {
            ...basePayload,
            is_active: formData.is_active !== false,
            image_url: uploadedImageUrl,
            salon_id: locationId,
          },
          locationId
        )) as any;
        if (!professionalData?.id) {
          throw new Error('The professional was not created. Please try again.');
        }
        await syncProfessionalSpecializations(professionalData.id);
        const scheduleResult = await createDefaultScheduleForNewProfessional(professionalData.id);
        if (scheduleResult.scheduleApplied) {
          toast({
            title: 'Professional Created Successfully',
            description: <p className="text-sm">Schedule applied from salon business hours: {scheduleResult.activeDays.join(', ')}</p>,
          });
        } else if (scheduleResult.noBusinessHours) {
          toast({
            title: 'Professional Created',
            description: 'No active business hours found. Please set schedule manually.',
            action: (
              <button
                onClick={async () => {
                  await fetchData();
                  openScheduleDialog(professionalData.id);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
              >
                <Clock className="h-3.5 w-3.5" />
                Set Schedule
              </button>
            ),
          });
        } else {
          toast({ title: 'Warning', description: 'Professional created but failed to set default schedule. Please set it manually.', variant: 'destructive' });
        }
        setScheduleData((prev) => ({ ...prev, professional_id: professionalData.id }));
      }
      setDialogOpen(false);
      resetForm();
      fetchData();
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setIsSubmitting(false);
    }
  }

  // Function to find available professionals for reassignment
  async function findAvailableProfessionals(
    appointments: any[],
    excludeProfessionalId: string,
    salonScope?: string | null,
  ) {
    const scopedSalon = resolveScopedSalonId(salonScope);
    setLoadingAvailability(true);
    try {
      // Get detailed appointment info with services from JSONB
      const appointmentIds = appointments.map(a => a.id);
      const detailedAppts = (await Promise.all(appointmentIds.map((id: string) => api.appointment(id).catch(() => null)))).filter(Boolean) as any[];
      const detailError = null;
      if (detailError) {
        return [];
      }

      // Extract all service IDs from JSONB and fetch service details
      const allServiceIds = new Set<string>();
      (detailedAppts || []).forEach((appt: any) => {
        const servicesArray = Array.isArray(appt.services) ? appt.services : [];
        servicesArray.forEach((service: any) => {
          // Services JSONB might have different structures, check multiple possibilities
          const serviceId = service.id || service.service_id || service.serviceId;
          if (serviceId) {
            allServiceIds.add(serviceId);
          }
        });
      });

      // Fetch service details including category_id
      const servicesData = asList<any>(await api.services(scopedSalon, true)).filter((s: any) =>
        allServiceIds.has(s.id)
      );
      const servicesError = null;
      if (servicesError) {
        return [];
      }

      // Create a map of service_id -> service details
      const servicesMap = new Map();
      (servicesData || []).forEach((service: any) => {
        servicesMap.set(service.id, service);
      });

      // Get all active professionals except the one being disabled
      const candidatePros = asList<any>(await api.professionals(scopedSalon, false)).filter(
        (p: any) => p.id !== excludeProfessionalId && p.is_active !== false
      );
      const prosError = null;
      if (prosError) {
        return [];
      }

      const specializationsData = (candidatePros || []).flatMap((p: any) =>
        (p.specializations || p.professional_specializations || []).map((s: any) => ({
          professional_id: p.id,
          category_id: s.category_id || s.categoryId || s,
        }))
      );
      const unwrapSchedulePayload = (payload: any): any => {
        if (!payload) return null;
        let s = payload;
        if (typeof s === 'string') {
          try {
            s = JSON.parse(s);
          } catch {
            return null;
          }
        }
        // GET /professionals/:id/schedule returns { professional_id, schedule: { days, is_active }, ... }
        if (s && typeof s === 'object' && s.schedule != null && s.days == null) {
          s = s.schedule;
          if (typeof s === 'string') {
            try {
              s = JSON.parse(s);
            } catch {
              return null;
            }
          }
        }
        return s && typeof s === 'object' ? s : null;
      };

      const schedulesData = await Promise.all(
        (candidatePros || []).map(async (p: any) => ({
          professional_id: p.id,
          schedule: unwrapSchedulePayload(await api.schedule(p.id).catch(() => null)),
        }))
      );

      // Map specializations and schedules to professionals
      (candidatePros || []).forEach((pro: any) => {
        pro.professional_specializations = (specializationsData || [])
          .filter((s: any) => s.professional_id === pro.id);
        
        const scheduleRecord = (schedulesData || []).find((s: any) => s.professional_id === pro.id);
        pro.schedule_jsonb = scheduleRecord?.schedule || null;
      });

      // Pre-fetch busy intervals from today forward only (past history is irrelevant for reassignment)
      const busyFrom = format(new Date(), 'yyyy-MM-dd');
      const allAppointments = await fetchAllPages<any>((page, pageSize) =>
        api.appointments(
          { page, pageSize, from: busyFrom, status: 'confirmed,pending' },
          scopedSalon
        )
      );
      const allConflictsQuery = {
        data: allAppointments.flatMap((apt: any) =>
          (apt.segments || apt.appointment_segments || []).map((segment: any) => ({
            ...segment,
            professional_id: segment.professional_id || segment.professionalId,
            appointment_id: apt.id,
            appointments: { appointment_date: apt.appointment_date || apt.appointmentDate, status: apt.status },
          }))
        ),
      };

      const conflictsByProfessional = new Map<string, any[]>();
      (allConflictsQuery.data || []).forEach((segment: any) => {
        const status = String(segment.appointments?.status || '').toLowerCase();
        if (!['confirmed', 'pending'].includes(status)) return;
        const row = {
          professional_id: segment.professional_id,
          appointment_date: segment.appointments?.appointment_date,
          start_time: segment.start_time,
          end_time: segment.end_time,
          duration_minutes: segment.duration_minutes,
          appointment_id: segment.appointment_id,
        };
        if (!conflictsByProfessional.has(segment.professional_id)) {
          conflictsByProfessional.set(segment.professional_id, []);
        }
        conflictsByProfessional.get(segment.professional_id)!.push(row);
      });

      // For each professional, check which appointments they can handle
      const professionalCapability = new Map<string, { 
        name: string; 
        role: string;
        image: string | null;
        canHandleAppointments: string[];
        reason: string;
      }>();

      for (const pro of (candidatePros || [])) {
        const specializations = new Set((pro.professional_specializations || []).map((s: any) => s.category_id));
        const scheduleJsonb = pro.schedule_jsonb || {};
        
        const canHandleAppointments: string[] = [];

        for (const appt of (detailedAppts || [])) {
          // Step 1: Check CATEGORIES from JSONB services
          const requiredCategories = new Set<string>();
          const servicesArray = Array.isArray(appt.services) ? appt.services : [];
          
          servicesArray.forEach((service: any) => {
            const serviceId = service.id || service.service_id || service.serviceId;
            const serviceDetails = servicesMap.get(serviceId);
            if (serviceDetails?.category_id) {
              requiredCategories.add(serviceDetails.category_id);
            }
          });

          const hasAllCategories = Array.from(requiredCategories).every(cat => specializations.has(cat));
          
          if (!hasAllCategories) {
            continue;
          }

          // Step 2: Check if professional works on this day (parse JSONB schedule)
          // Use noon local to avoid UTC date-string shifting the weekday.
          const dateStr = String(appt.appointment_date || '').slice(0, 10);
          const apptDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
            ? new Date(`${dateStr}T12:00:00`)
            : new Date(appt.appointment_date);
          const rawDay = apptDate.getDay(); // 0 is Sunday, 1 is Monday
          if (Number.isNaN(rawDay)) {
            continue;
          }

          if (scheduleJsonb?.is_active === false) {
            continue;
          }

          // Parse JSONB schedule - check multiple possible day key formats
          const scheduleDays = scheduleJsonb?.days || {};
          
          const dayMap: Record<number, string> = { 0: 'sun', 1: 'mon', 2: 'tue', 3: 'wed', 4: 'thu', 5: 'fri', 6: 'sat' };
          const dayStr = dayMap[rawDay];
          const altDay = rawDay === 0 ? 7 : rawDay;
          
          // Try multiple possible day key formats (0-6, 1-7, and short string names)
          const daySchedule = scheduleDays[rawDay.toString()] || scheduleDays[rawDay] || 
                              scheduleDays[altDay.toString()] || scheduleDays[altDay] || 
                              scheduleDays[dayStr];
          
          if (!daySchedule) {
            continue;
          }

          if (
            daySchedule.enabled === false ||
            daySchedule.is_off === true ||
            daySchedule.isOff === true
          ) {
            continue;
          }

          // Get times - check multiple possible field names
          const startTime = daySchedule.start_time || daySchedule.start || daySchedule.open;
          const endTime = daySchedule.end_time || daySchedule.end || daySchedule.close;
          
          if (!startTime || !endTime) {
            continue;
          }

          // Step 3: Check if appointment TIME is within work hours
          // Normalize time format (ensure HH:MM:SS format)
          const normalizeTime = (time: string) => {
            if (!time) return null;
            const parts = time.split(':');
            if (parts.length === 2) return `${time}:00`;
            return time;
          };

          const normalizedStartTime = normalizeTime(startTime);
          const normalizedEndTime = normalizeTime(endTime);
          if (!normalizedStartTime || !normalizedEndTime) {
            continue;
          }

          const workEndMinutes = timeToMinutes(normalizedEndTime);
          const workStartMinutes = timeToMinutes(normalizedStartTime);

          // Only the deactivated pro's segments are being moved (multi-pro bookings
          // keep other staff). Fall back to parent window if segments missing.
          const apptDateKey = String(appt.appointment_date || '').slice(0, 10);
          const allApptSegments = Array.isArray(appt.appointment_segments)
            ? appt.appointment_segments
            : Array.isArray(appt.segments)
              ? appt.segments
              : [];
          const apptSegments = allApptSegments.filter(
            (seg: any) =>
              String(seg.professional_id || seg.professionalId || '') ===
              String(excludeProfessionalId)
          );
          const windows =
            apptSegments.length > 0
              ? apptSegments.map((seg: any) => ({
                  start: timeToMinutes(seg.start_time),
                  end:
                    timeToMinutes(seg.end_time) ||
                    timeToMinutes(seg.start_time) + Number(seg.duration_minutes || 0),
                }))
              : [
                  {
                    start: timeToMinutes(appt.start_time || appt.appointment_time),
                    end:
                      timeToMinutes(appt.end_time) ||
                      timeToMinutes(appt.start_time || appt.appointment_time) +
                        Number(appt.duration_minutes || 0),
                  },
                ];

          const invalidWindow = windows.some(
            (w: { start: number; end: number }) =>
              Number.isNaN(w.start) ||
              Number.isNaN(w.end) ||
              w.start < workStartMinutes ||
              w.end > workEndMinutes
          );
          if (invalidWindow) {
            continue;
          }

          const professionalConflicts = conflictsByProfessional.get(pro.id) || [];
          const conflictsOnSameDay = professionalConflicts.filter(
            (c: any) =>
              String(c.appointment_date || '').slice(0, 10) === apptDateKey &&
              // Same booking's other-pro segments are not a conflict for the replacement.
              String(c.appointment_id || '') !== String(appt.id)
          );

          let hasConflict = false;
          for (const window of windows) {
            for (const conflict of conflictsOnSameDay) {
              const conflictStartMinutes = timeToMinutes(conflict.start_time);
              const conflictEndMinutes =
                timeToMinutes(conflict.end_time) ||
                conflictStartMinutes + Number(conflict.duration_minutes || 0);
              if (
                window.start < conflictEndMinutes &&
                window.end > conflictStartMinutes
              ) {
                hasConflict = true;
                break;
              }
            }
            if (hasConflict) break;
          }

          if (!hasConflict) {
            canHandleAppointments.push(appt.id);
          }
        }

        if (canHandleAppointments.length > 0) {
          const reason = canHandleAppointments.length === detailedAppts.length
            ? 'Available for all appointments'
            : `Available for ${canHandleAppointments.length} of ${detailedAppts.length} appointments`;

          professionalCapability.set(pro.id, {
            name: pro.name,
            role: pro.role,
            image: pro.image_url || null,
            canHandleAppointments,
            reason
          });
        }
      }

      // Convert to array and sort by number of appointments they can handle
      const available = Array.from(professionalCapability.entries())
        .map(([id, data]) => ({
          professionalId: id,
          professionalName: data.name,
          professionalRole: data.role,
          professionalImage: data.image,
          appointmentIds: data.canHandleAppointments,
          reason: data.reason
        }))
        .sort((a, b) => b.appointmentIds.length - a.appointmentIds.length);

      return available;
    } catch (error) {
      return [];
    } finally {
      setLoadingAvailability(false);
    }
  }

  async function loadUpcomingAppointmentsForSchedule(professionalId: string, salonScope?: string | null) {
    if (!professionalId) {
      upcomingApptsForScheduleRef.current = [];
      scheduleApptsLoadedForRef.current = null;
      return;
    }
    const scopedSalon = resolveScopedSalonId(salonScope);
    const loadGen = ++scheduleApptsLoadGenRef.current;
    const promise = (async () => {
      invalidateApiGetCache('/api/v1/appointments');
      const today = format(new Date(), 'yyyy-MM-dd');
      const rows = await fetchAllPages<any>((page, pageSize) =>
        api.appointments(
          { page, pageSize, from: today, status: 'confirmed,pending', professionalId },
          scopedSalon,
        ),
      );
      if (loadGen !== scheduleApptsLoadGenRef.current) return;
      upcomingApptsForScheduleRef.current = rows.filter((appt) => {
        if (!appointmentIncludesProfessional(appt, professionalId)) return false;
        const dateKey = String(appt.appointment_date || appt.appointmentDate || '').slice(0, 10);
        return /^\d{4}-\d{2}-\d{2}$/.test(dateKey) && dateKey >= today;
      });
      scheduleApptsLoadedForRef.current = professionalId;
    })();
    scheduleApptsLoadingRef.current = { professionalId, promise };
    try {
      await promise;
    } catch (err) {
      console.warn('Failed to load upcoming appointments for schedule conflicts:', err);
      if (loadGen === scheduleApptsLoadGenRef.current) {
        upcomingApptsForScheduleRef.current = [];
        scheduleApptsLoadedForRef.current = null;
      }
    } finally {
      if (scheduleApptsLoadingRef.current?.promise === promise) {
        scheduleApptsLoadingRef.current = null;
      }
    }
  }

  async function ensureUpcomingAppointmentsForSchedule(
    professionalId: string,
    salonScope?: string | null,
    opts?: { force?: boolean },
  ) {
    if (!professionalId) return;
    const inflight = scheduleApptsLoadingRef.current;
    if (inflight?.professionalId === professionalId) {
      await inflight.promise;
      if (!opts?.force && scheduleApptsLoadedForRef.current === professionalId) return;
    }
    if (!opts?.force && scheduleApptsLoadedForRef.current === professionalId && !scheduleApptsLoadingRef.current) {
      return;
    }
    await loadUpcomingAppointmentsForSchedule(professionalId, salonScope);
  }

  function getAppointmentsOnWeekday(_professionalId: string, dayOfWeek: number) {
    return upcomingApptsForScheduleRef.current.filter((appt) => {
      const dateKey = String(appt.appointment_date || appt.appointmentDate || '').slice(0, 10);
      return getWeekdayFromDateKey(dateKey) === dayOfWeek;
    });
  }

  function buildScheduleConflictQueue(
    professionalId: string,
    baseline: { selectedDays: number[]; daySchedules: Record<number, { start_time: string; end_time: string }> },
  ): Array<{ day: number; appointments: any[]; intent: 'remove_day' | 'hours' }> {
    const queue: Array<{ day: number; appointments: any[]; intent: 'remove_day' | 'hours' }> = [];
    const seenApptIds = new Set<string>();

    const effectiveHours = (
      day: number,
      schedules: Record<number, { start_time: string; end_time: string }>,
      fallbackStart: string,
      fallbackEnd: string,
    ) => {
      const perDay = schedules[day] || { start_time: fallbackStart, end_time: fallbackEnd };
      return enforceWithinBusinessHours(day, perDay.start_time, perDay.end_time);
    };

    for (const { day } of WEEK_DAYS) {
      const wasSelected = baseline.selectedDays.includes(day);
      const isSelected = scheduleData.selectedDays.includes(day);
      const apptsOnDay = getAppointmentsOnWeekday(professionalId, day);

      if (wasSelected && !isSelected && apptsOnDay.length > 0) {
        const unique = apptsOnDay.filter((a) => {
          if (seenApptIds.has(a.id)) return false;
          seenApptIds.add(a.id);
          return true;
        });
        if (unique.length) queue.push({ day, appointments: unique, intent: 'remove_day' });
        continue;
      }

      if (!isSelected || apptsOnDay.length === 0) continue;

      const sanitized = effectiveHours(
        day,
        daySchedules,
        scheduleData.start_time,
        scheduleData.end_time,
      );

      // Only flag hours conflicts for days whose hours actually changed (or were newly selected).
      if (wasSelected) {
        const baselineDay = baseline.daySchedules[day];
        if (baselineDay) {
          const previous = enforceWithinBusinessHours(
            day,
            baselineDay.start_time,
            baselineDay.end_time,
          );
          if (
            previous.start_time === sanitized.start_time &&
            previous.end_time === sanitized.end_time
          ) {
            continue;
          }
        }
      }

      const outside = apptsOnDay.filter((appt) => {
        const windows = getProfessionalTimeWindowsOnAppointment(appt, professionalId);
        if (!windows.length) return false;
        return !windowsFitWithinHours(windows, sanitized.start_time, sanitized.end_time);
      });
      const unique = outside.filter((a) => {
        if (seenApptIds.has(a.id)) return false;
        seenApptIds.add(a.id);
        return true;
      });
      if (unique.length) queue.push({ day, appointments: unique, intent: 'hours' });
    }

    return queue;
  }

  async function openScheduleConflictModal(
    professionalId: string,
    queue: Array<{ day: number; appointments: any[]; intent: 'remove_day' | 'hours' }>,
    saveAfterResolve: boolean,
  ) {
    if (!queue.length) return;
    scheduleSaveAfterConflictsRef.current = saveAfterResolve;
    const pro = professionals.find((p) => p.id === professionalId);
    const first = queue[0];
    setScheduleConflict({
      professionalId,
      professionalName: pro?.name || 'Professional',
      day: first.day,
      appointments: first.appointments,
      intent: first.intent,
      queue,
    });
    setScheduleConflictAction('reassign');
    setScheduleConflictReassignPro('');
    setScheduleConflictReason('');
    setScheduleConflictAvailablePros([]);
    scheduleConflictOpenRef.current = true;
    // Defer so the checkbox click cannot race the panel open.
    window.setTimeout(() => {
      scheduleConflictOpenRef.current = true;
      setScheduleConflictOpen(true);
    }, 0);
    setScheduleConflictLoadingPros(true);
    try {
      const proSalonId = getProfessionalSalonId(
        professionals.find((p) => p.id === professionalId) as ProfessionalRow | undefined,
      );
      const available = await findAvailableProfessionals(first.appointments, professionalId, proSalonId);
      setScheduleConflictAvailablePros(available);
    } finally {
      setScheduleConflictLoadingPros(false);
    }
  }

  function resetScheduleConflictState() {
    scheduleConflictOpenRef.current = false;
    setScheduleConflictOpen(false);
    setScheduleConflict(null);
    setScheduleConflictAction('reassign');
    setScheduleConflictReassignPro('');
    setScheduleConflictReason('');
    setScheduleConflictAvailablePros([]);
    setScheduleConflictProcessing(false);
    scheduleSaveAfterConflictsRef.current = false;
  }

  function applyDayUncheck(day: number) {
    setScheduleData((prev) => ({
      ...prev,
      selectedDays: prev.selectedDays.filter((d) => d !== day),
    }));
    setDaySchedules((prev) => {
      const { [day]: _removed, ...rest } = prev;
      return rest;
    });
    if (scheduleBaselineRef.current) {
      const { [day]: _removed, ...restDays } = scheduleBaselineRef.current.daySchedules;
      scheduleBaselineRef.current = {
        ...scheduleBaselineRef.current,
        selectedDays: scheduleBaselineRef.current.selectedDays.filter((d) => d !== day),
        daySchedules: restDays,
      };
    }
  }

  async function persistWorkScheduleJson() {
    const professionalId = scheduleData.professional_id;
    if (!professionalId) throw new Error('Missing professional id');
    const newDays: any = {};
    scheduleData.selectedDays.forEach((day) => {
      const limits = salonBusinessHours[day];
      if (!limits || !limits.enabled) {
        throw new Error(`${getDayName(day)} is closed. Update salon hours or deselect the day.`);
      }
      const perDay = daySchedules[day] || {
        start_time: scheduleData.start_time,
        end_time: scheduleData.end_time,
      };
      const sanitized = enforceWithinBusinessHours(day, perDay.start_time, perDay.end_time);
      if (
        compareTimes(sanitized.start_time, limits.open) < 0 ||
        compareTimes(sanitized.end_time, limits.close) > 0 ||
        compareTimes(sanitized.end_time, sanitized.start_time) <= 0
      ) {
        throw new Error(
          `${getDayName(day)}: times must stay within business hours (${format24hTo12h(limits.open)} – ${format24hTo12h(limits.close)}).`
        );
      }
      newDays[day] = sanitized;
    });
    const scheduleJson: any = {
      is_active: scheduleData.is_active,
      days: newDays,
    };
    await api.saveSchedule(professionalId, scheduleJson);
    scheduleBaselineRef.current = {
      selectedDays: [...scheduleData.selectedDays],
      daySchedules: { ...daySchedules },
      start_time: scheduleData.start_time,
      end_time: scheduleData.end_time,
    };
    setScheduleApplyAllTouched(false);
  }

  async function handleScheduleConflictConfirm() {
    if (!scheduleConflict) return;
    const {
      professionalId,
      professionalName,
      day,
      appointments,
      intent,
      queue,
    } = scheduleConflict;

    if (scheduleConflictAction === 'reassign') {
      if (!scheduleConflictReassignPro) {
        toast({ title: 'Select a professional', description: 'Choose who should take these appointments.', variant: 'destructive' });
        return;
      }
      if (!scheduleConflictReason.trim()) {
        toast({
          title: 'Reason required',
          description: 'Enter a reason for customers. It will be included in their notification.',
          variant: 'destructive',
        });
        return;
      }
    }

    if (scheduleConflictAction === 'cancel' && !scheduleConflictReason.trim()) {
      toast({
        title: 'Reason required',
        description: 'Enter a cancellation reason. Paid card bookings are fully refunded.',
        variant: 'destructive',
      });
      return;
    }

    setScheduleConflictProcessing(true);
    try {
      const newPro = professionals.find((p) => p.id === scheduleConflictReassignPro);
      const reasonText = scheduleConflictReason.trim();
      const note = `[${format(new Date(), 'yyyy-MM-dd HH:mm')}] Schedule change: reassigned from ${professionalName} to ${newPro?.name || 'another professional'}. Reason: ${reasonText}`;

      if (scheduleConflictAction === 'cancel') {
        const { errors } = await adminCancelAppointments(
          appointments,
          reasonText || 'Professional schedule changed'
        );
        if (errors.length) {
          throw new Error(errors.slice(0, 3).join('; '));
        }
      } else {
        for (const appt of appointments) {
          await api.adminAdjustAppointment(appt.id, {
            replaceProfessionalId: professionalId,
            professionalId: scheduleConflictReassignPro,
            notesAppend: note,
          });
          const userId = appt.user_id || appt.profile_id;
          if (userId) {
            const apptDate = String(appt.appointment_date || '').slice(0, 10);
            const apptTime = String(appt.start_time || appt.appointment_time || '').slice(0, 5);
            await api.notifyAppointmentAdminChange(String(appt.id), {
              title: 'Booking updated by salon',
              message: [
                `Professional changed: ${professionalName} → ${newPro?.name || 'another professional'}`,
                apptDate ? `Date: ${apptDate}${apptTime ? ` at ${apptTime}` : ''}` : null,
                '',
                `Salon message: ${reasonText}`,
              ]
                .filter(Boolean)
                .join('\n'),
            });
          }
        }
      }

      await loadUpcomingAppointmentsForSchedule(
        professionalId,
        getProfessionalSalonId(
          professionals.find((p) => p.id === professionalId) as ProfessionalRow | undefined,
        ) || actionSalonIdRef.current,
      );

      if (intent === 'remove_day') {
        applyDayUncheck(day);
      }

      const remaining = queue.slice(1);
      if (remaining.length > 0) {
        await openScheduleConflictModal(professionalId, remaining, scheduleSaveAfterConflictsRef.current);
        return;
      }

      if (scheduleSaveAfterConflictsRef.current) {
        await persistWorkScheduleJson();
        toast({ title: 'Success', description: 'Work schedule saved' });
        setScheduleDialogOpen(false);
        fetchData();
      } else {
        toast({
          title: 'Appointments updated',
          description:
            scheduleConflictAction === 'cancel'
              ? 'Appointments cancelled. You can adjust the schedule and save when ready.'
              : 'Appointments reassigned. You can adjust the schedule and save when ready.',
        });
      }
      resetScheduleConflictState();
    } catch (err: any) {
      toast({
        title: 'Could not update appointments',
        description: err?.message || 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setScheduleConflictProcessing(false);
    }
  }

  async function deactivateWorkSchedules(professionalId: string) {
    try {
      // Try to update professional_schedules (JSONB format)
      const jsonSchedule = await api.schedule(professionalId).catch(() => null);
      const current = (jsonSchedule as any)?.schedule || jsonSchedule;
      if (current) {
        await api.saveSchedule(professionalId, { ...current, is_active: false });
      }

    } catch (error) {
      // Silent fail - schedules might not exist or table might not exist
      console.warn('Could not deactivate work schedules:', error);
    }
  }

  async function activateWorkSchedules(professionalId: string) {
    try {
      // Try to update professional_schedules (JSONB format)
      const jsonSchedule = await api.schedule(professionalId).catch(() => null);
      const current = (jsonSchedule as any)?.schedule || jsonSchedule;
      if (current) {
        await api.saveSchedule(professionalId, { ...current, is_active: true });
      }

    } catch (error) {
      // Silent fail - schedules might not exist or table might not exist
      console.warn('Could not activate work schedules:', error);
    }
  }

  async function handleToggleActiveClick(professional: Professional) {
    const proSalonId = beginProfessionalAction(professional as ProfessionalRow);
    if (
      !requireBranch(
        professional.is_active ? 'deactivate this professional' : 'activate this professional',
        { entitySalonId: proSalonId },
      )
    ) {
      endProfessionalAction();
      return;
    }
    // Set loading state
    setTogglingProfessionalId(professional.id);
    
    try {
      if (professional.is_active) {
        // Trying to disable - check for upcoming appointments
        const today = new Date().toISOString().split('T')[0];
        const scopedSalon = resolveScopedSalonId(proSalonId);
        
        const upcomingAppts = (await fetchAllPages<any>((page, pageSize) =>
          api.appointments({ page, pageSize, from: today, status: 'confirmed,pending', professionalId: professional.id }, scopedSalon)
        )).filter((a: any) => {
          const primaryId = a.professional_id || a.professionalId;
          if (primaryId === professional.id) return true;
          const services = Array.isArray(a.services)
            ? a.services
            : typeof a.services === 'string'
              ? (() => { try { return JSON.parse(a.services); } catch { return []; } })()
              : [];
          if (services.some((s: any) => (s.professional_id || s.professionalId) === professional.id)) {
            return true;
          }
          const segments = a.segments || a.appointment_segments || [];
          return Array.isArray(segments) && segments.some(
            (seg: any) => (seg.professional_id || seg.professionalId) === professional.id
          );
        });
        const error = null;
        void error;

        setProfessionalToToggle({
          professional,
          upcomingAppointments: upcomingAppts || [],
          action: 'disable'
        });

        // If there are upcoming appointments, find available professionals
        if (upcomingAppts && upcomingAppts.length > 0) {
          const available = await findAvailableProfessionals(upcomingAppts, professional.id, proSalonId);
          setAvailableProfessionals(available);
          if (available.length > 0) {
            setSelectedReassignProfessional(available[0].professionalId);
          }
        }
      } else {
        // Re-enabling - simple
        setProfessionalToToggle({
          professional,
          upcomingAppointments: [],
          action: 'enable'
        });
      }
      
      setDisableAction('keep');
      setToggleDialogOpen(true);
    } finally {
      // Clear loading state when dialog opens
      setTogglingProfessionalId(null);
    }
  }

  async function handleToggleActiveConfirm() {
    if (!professionalToToggle) return;
    const proSalonId =
      getProfessionalSalonId(professionalToToggle.professional as ProfessionalRow) ||
      actionSalonIdRef.current;
    if (
      !requireBranch(
        professionalToToggle.action === 'enable'
          ? 'activate this professional'
          : 'deactivate this professional',
        { entitySalonId: proSalonId },
      )
    ) {
      return;
    }

    try {
      const { professional, upcomingAppointments, action } = professionalToToggle;

      if (action === 'enable') {
        // Simple enable
        await api.updateProfessional(professional.id, { is_active: true });

        // Reactivate all work schedules
        await activateWorkSchedules(professional.id);

        toast({ title: 'Success', description: 'Professional and their work schedules activated successfully' });
      } else {
        // Disabling - handle based on selected action
        if (disableAction === 'keep') {
          // Just disable, keep appointments
          await api.updateProfessional(professional.id, { is_active: false });

          // Deactivate all work schedules
          await deactivateWorkSchedules(professional.id);

          toast({ 
            title: 'Success', 
            description: `Professional deactivated. ${upcomingAppointments.length} appointment(s) remain active.` 
          });
        } else if (disableAction === 'reassign') {
          // Reassign appointments
          if (!selectedReassignProfessional) {
            toast({ 
              title: 'Error', 
              description: 'Please select a professional to reassign appointments to',
              variant: 'destructive' 
            });
            return;
          }
          if (!reassignmentReason.trim()) {
            toast({
              title: 'Reason required',
              description: 'Enter a reason for customers. It will be included in their notification.',
              variant: 'destructive',
            });
            return;
          }

          // Find which appointments can be reassigned to this professional
          const selectedProData = availableProfessionals.find(p => p.professionalId === selectedReassignProfessional);

          if (!selectedProData) {
            toast({
              title: 'Error',
              description: 'Selected professional data not found. Please try again.',
              variant: 'destructive'
            });
            return;
          }

          // Get all upcoming appointment IDs
          const allUpcomingIds = upcomingAppointments.map((a: any) => a.id);
          
          // Use the smart-checked appointments if available, otherwise use all
          const appointmentIdsToReassign = selectedProData.appointmentIds && selectedProData.appointmentIds.length > 0 
            ? selectedProData.appointmentIds 
            : allUpcomingIds;

          if (appointmentIdsToReassign.length === 0) {
            toast({ 
              title: 'Error', 
              description: 'No appointments to reassign',
              variant: 'destructive' 
            });
            return;
          }

          // Get today's date for all safety filters
          const todayDate = format(new Date(), 'yyyy-MM-dd');

          // Verify appointments still exist and include this professional (primary or segment)
          type ReassignAppointment = {
            id: string;
            user_id?: string | null;
            profile_id?: string | null;
            appointment_date?: string | null;
            appointmentDate?: string | null;
            start_time?: string | null;
            appointment_time?: string | null;
            status?: string | null;
            professional_id?: string | null;
            professionalId?: string | null;
            services?: Array<{ professional_id?: string | null; professionalId?: string | null }>;
            segments?: Array<{ professional_id?: string | null; professionalId?: string | null }>;
            appointment_segments?: Array<{ professional_id?: string | null; professionalId?: string | null }>;
          };
          const verifyAppts = (await Promise.all(
            appointmentIdsToReassign.map((id: string) =>
              api.appointment<ReassignAppointment>(id).catch(() => null)
            )
          )).filter((a): a is ReassignAppointment => {
            if (!a) return false;
            const dateKey = String(a.appointment_date || a.appointmentDate || '').slice(0, 10);
            if (dateKey < todayDate) return false;
            if (!['confirmed', 'pending'].includes(String(a.status || '').toLowerCase())) return false;
            const primaryId = a.professional_id || a.professionalId;
            if (primaryId === professional.id) return true;
            const services = Array.isArray(a.services) ? a.services : [];
            if (services.some((s) => (s.professional_id || s.professionalId) === professional.id)) {
              return true;
            }
            const segments = a.segments || a.appointment_segments || [];
            return Array.isArray(segments) && segments.some(
              (seg) => (seg.professional_id || seg.professionalId) === professional.id
            );
          });

          if (!verifyAppts || verifyAppts.length === 0) {
            toast({
              title: 'Error',
              description: 'No valid appointments found to reassign. Only today and future confirmed/pending appointments can be reassigned.',
              variant: 'destructive'
            });
            return;
          }

          // Get the new professional's full data from the database
          const newProfessional = asList<any>(
            await api.professionals(resolveScopedSalonId(proSalonId), true),
          ).find((p: any) => p.id === selectedReassignProfessional);

          if (!newProfessional) {
            toast({
              title: 'Error',
              description: 'Could not fetch new professional details. Please try again.',
              variant: 'destructive'
            });
            return;
          }

          const newProfessionalName = newProfessional.name;
          const reasonText = reassignmentReason.trim();
          const reassignmentNote = `[${format(new Date(), 'yyyy-MM-dd HH:mm')}] Reassigned from ${professional.name} to ${newProfessionalName}. Reason: ${reasonText}`;

          // In-place admin adjust (same appointment id) — sequential to avoid race conflicts
          const updatedAppointments: any[] = [];
          const failed: Array<{ id: string; error: string }> = [];

          for (const apptId of verifyAppts.map((a: any) => a.id)) {
            try {
              const row = await api.adminAdjustAppointment(apptId, {
                replaceProfessionalId: professional.id,
                professionalId: selectedReassignProfessional,
                notesAppend: reassignmentNote,
              });
              updatedAppointments.push(row);

              const appt = verifyAppts.find((a) => a.id === apptId);
              const userId = appt?.user_id || appt?.profile_id;
              if (userId) {
                try {
                  const apptDate = String(appt?.appointment_date || '').slice(0, 10);
                  const apptTime = String(appt?.start_time || appt?.appointment_time || '').slice(0, 5);
                  await api.notifyAppointmentAdminChange(String(apptId), {
                    title: 'Booking updated by salon',
                    message: [
                      `Professional changed: ${professional.name} → ${newProfessionalName}`,
                      apptDate ? `Date: ${apptDate}${apptTime ? ` at ${apptTime}` : ''}` : null,
                      '',
                      `Salon message: ${reasonText}`,
                    ]
                      .filter(Boolean)
                      .join('\n'),
                  });
                } catch (notifyErr) {
                  console.warn('Reassign notify failed for', apptId, notifyErr);
                }
              }
            } catch (err: any) {
              failed.push({ id: apptId, error: err?.message || 'Update failed' });
            }
          }

          if (updatedAppointments.length === 0) {
            toast({
              title: 'Reassignment Failed',
              description: failed[0]?.error || 'Could not update appointments.',
              variant: 'destructive'
            });
            return;
          }

          if (failed.length > 0) {
            toast({
              title: 'Partial Reassignment',
              description: `${updatedAppointments.length} updated, ${failed.length} failed. ${failed[0]?.error || ''}`,
              variant: 'destructive'
            });
          }

          // Now disable professional
          let disableError: any = null;
          try {
            await api.updateProfessional(professional.id, { is_active: false });
          } catch (err: any) {
            disableError = err;
          }

          if (disableError) {
            toast({
              title: 'Warning',
              description: `Appointments reassigned but failed to deactivate professional: ${disableError.message}`,
              variant: 'destructive'
            });
            // Still refresh data to show the reassignment worked
            await fetchData();
            setToggleDialogOpen(false);
            setProfessionalToToggle(null);
            setDisableAction('keep');
            setSelectedReassignProfessional('');
            setReassignmentReason('');
            setAvailableProfessionals([]);
            setTogglingProfessionalId(null);
            endProfessionalAction();
            return;
          }

          // Deactivate all work schedules
          await deactivateWorkSchedules(professional.id);

          const actualReassignedCount = updatedAppointments.length;
          const notReassigned = verifyAppts.length - actualReassignedCount;

          if (notReassigned > 0) {
            toast({
              title: 'Partial Success',
              description: `Professional deactivated. ${actualReassignedCount} of ${verifyAppts.length} appointment(s) reassigned to ${newProfessionalName}. Customers notified with Keep / Cancel.`,
              variant: 'default'
            });
          } else {
            toast({
              title: 'Success',
              description: `${professional.name} is now inactive. All ${actualReassignedCount} appointment(s) reassigned to ${newProfessionalName}. Customers notified with Keep / Cancel.`
            });
          }
        } else if (disableAction === 'cancel') {
          const cancelReason = reassignmentReason.trim();
          if (!cancelReason) {
            toast({
              title: 'Reason required',
              description: 'Enter a cancellation reason. Paid card bookings are fully refunded.',
              variant: 'destructive',
            });
            setTogglingProfessionalId(null);
            return;
          }

          // Cancel all appointments where this pro is primary or on a service/segment
          const todayDate = format(new Date(), 'yyyy-MM-dd');
          const includesPro = (a: any) => {
            const primaryId = a.professional_id || a.professionalId;
            if (primaryId === professional.id) return true;
            const services = Array.isArray(a.services)
              ? a.services
              : typeof a.services === 'string'
                ? (() => { try { return JSON.parse(a.services); } catch { return []; } })()
                : [];
            if (services.some((s: any) => (s.professional_id || s.professionalId) === professional.id)) {
              return true;
            }
            const segments = a.segments || a.appointment_segments || [];
            return Array.isArray(segments) && segments.some(
              (seg: any) => (seg.professional_id || seg.professionalId) === professional.id
            );
          };
          const toCancel = (await fetchAllPages<any>((page, pageSize) =>
            api.appointments(
              { page, pageSize, from: todayDate, status: 'confirmed,pending' },
              resolveScopedSalonId(proSalonId),
            )
          )).filter(includesPro);

          const { cancelled, errors } = await adminCancelAppointments(toCancel, cancelReason);
          if (errors.length && cancelled === 0) {
            toast({
              title: 'Cancel failed',
              description: errors.slice(0, 3).join('; '),
              variant: 'destructive',
            });
            setTogglingProfessionalId(null);
            return;
          }

          await api.updateProfessional(professional.id, { is_active: false });

          // Deactivate all work schedules
          await deactivateWorkSchedules(professional.id);
          
          toast({ 
            title: 'Success', 
            description: errors.length
              ? `Professional deactivated. ${cancelled} cancelled; ${errors.length} failed.`
              : `Professional deactivated and ${cancelled || upcomingAppointments.length} appointment(s) cancelled. Paid card bookings were fully refunded.`,
            variant: errors.length ? 'destructive' : 'default',
          });
        }
      }

      setToggleDialogOpen(false);
      setProfessionalToToggle(null);
      setDisableAction('keep');
      setSelectedReassignProfessional('');
      setReassignmentReason('');
      setAvailableProfessionals([]);
      setTogglingProfessionalId(null);
      endProfessionalAction();
      fetchData();
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive',
      });
    }
  }

  function resetForm() {
    setFormData({
      name: '',
      role: '',
      bio: '',
      is_active: true,
    });
    setBioLength(0);
    setSelectedCategories([]);
    setActiveCategoryId(null);
    setCategorySortDirection('asc');
    setExcludedServicesByCategory({});
    setEditingProfessional(null);
    setImageFile(null);
    setImagePreview(null);
    setImageError(null);
    setFormErrors({});
    setDialogCatalog(null);
    endProfessionalAction();
  }

  async function handleImageUpload(file: File) {
    try {
      const maxSizeMB = 1.5;
      const maxSize = maxSizeMB * 1024 * 1024;
      if (file.size > maxSize) {
        throw new Error(`Image must be smaller than ${maxSizeMB}MB`);
      }

      const uploadSalonId = resolveScopedSalonId(
        getProfessionalSalonId(editingProfessional as ProfessionalRow | null),
      );
      const uploaded = (await api.upload(file, 'professional-images', uploadSalonId)) as any;
      return uploaded.publicUrl || uploaded.public_url || uploaded.url;
    } catch (error: any) {
      console.error('Image upload error:', error);
      toast({
        title: 'Error',
        description: 'Failed to upload image: ' + error.message,
        variant: 'destructive',
      });
      return null;
    }
  }

  function handleEdit(professional: Professional) {
    const proSalonId = beginProfessionalAction(professional as ProfessionalRow);
    if (!requireBranch('edit this professional', { entitySalonId: proSalonId })) {
      endProfessionalAction();
      return;
    }
    setEditingProfessional(professional);
    const nextBio = professional.bio || '';
    setFormData({
      name: professional.name,
      role: professional.role,
      bio: nextBio,
      // Preserve status: `false || true` / `0 || true` wrongly forced Active (BUG-003).
      is_active: isProfessionalActive(professional.is_active),
    });
    setBioLength(nextBio.length);
    // Restore categories from mapping used for list display
    const cats = professionalSpecializations[professional.id] || [];
    setSelectedCategories(cats);
    setActiveCategoryId(cats[0] || null);
    setCategorySortDirection('asc');

    const scopedSalon = resolveScopedSalonId(proSalonId);
    if (viewingAll && proSalonId) {
      void loadDialogCatalogForSalon(proSalonId);
    } else {
      setDialogCatalog(null);
    }

    (async () => {
      try {
        const pro = asList<any>(await api.professionals(scopedSalon, true)).find(
          (p: any) => p.id === professional.id,
        );
        const data = (pro?.specializations || pro?.professional_specializations || []).map((row: any) => ({
          category_id: row.category_id || row.categoryId,
          excluded_service_ids: row.excluded_service_ids || row.excludedServiceIds || [],
        }));

        const map: Record<string, string[]> = {};
        (data || []).forEach((row: any) => {
          let excluded: string[] = [];
          const raw = row.excluded_service_ids;
          if (Array.isArray(raw)) excluded = raw.map(String);
          else if (typeof raw === 'string' && raw.trim()) {
            try {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) excluded = parsed.map(String);
            } catch {
              excluded = [];
            }
          }
          if (row.category_id) map[row.category_id] = excluded;
        });
        setExcludedServicesByCategory(map);
      } catch {
        setExcludedServicesByCategory({});
      }
    })();
    setImagePreview(professional.image_url || null);
    setImageFile(null); // Reset file input when editing
    setImageError(null);
    setDialogOpen(true);
  }

  // Work Schedule Management
  async function handleScheduleSubmit(e: React.FormEvent) {
    const schedulePro = professionals.find((p) => p.id === scheduleData.professional_id) as
      | ProfessionalRow
      | undefined;
    const scheduleSalonId = getProfessionalSalonId(schedulePro) || actionSalonIdRef.current;
    if (!requireBranch("save this professional's schedule", { entitySalonId: scheduleSalonId })) {
      e.preventDefault();
      return;
    }
    e.preventDefault();

    try {
      const professionalId = scheduleData.professional_id;
      if (!professionalId) throw new Error('Missing professional id');
      await ensureUpcomingAppointmentsForSchedule(professionalId, scheduleSalonId, { force: true });
      const baseline = scheduleBaselineRef.current || {
        selectedDays: [...scheduleData.selectedDays],
        daySchedules: { ...daySchedules },
        start_time: scheduleData.start_time,
        end_time: scheduleData.end_time,
      };
      const queue = buildScheduleConflictQueue(professionalId, baseline);
      if (queue.length > 0) {
        await openScheduleConflictModal(professionalId, queue, true);
        return;
      }

      await persistWorkScheduleJson();
      toast({ title: 'Success', description: 'Work schedule saved' });
      setScheduleDialogOpen(false);
      endProfessionalAction();
      fetchData();
    } catch (err: any) {
      toast({ title: 'Error', description: err.message || 'Failed to save schedule', variant: 'destructive' });
    }
  }

  function openScheduleDialog(professionalId: string) {
    const schedulePro = professionals.find((p) => p.id === professionalId) as ProfessionalRow | undefined;
    const proSalonId = beginProfessionalAction(schedulePro);
    if (!requireBranch("edit this professional's schedule", { entitySalonId: proSalonId })) {
      endProfessionalAction();
      return;
    }
    if (proSalonId) {
      void ensureBusinessHoursForSalon(proSalonId);
    }
    // Prefill from current schedule if available
    const existing = workSchedules[professionalId] || [];
    const selectedDays = existing.map((ws: any) => Number(ws.day_of_week));
    const prefilledDaySchedules: { [key: number]: { start_time: string; end_time: string } } = {};
    existing.forEach((ws: any) => {
      prefilledDaySchedules[Number(ws.day_of_week)] = { start_time: String(ws.start_time), end_time: String(ws.end_time) };
    });

    const defaultStart = existing[0]?.start_time ? String(existing[0].start_time) : '09:00';
    const defaultEnd = existing[0]?.end_time ? String(existing[0].end_time) : '17:00';

    scheduleApptsLoadedForRef.current = null;
    upcomingApptsForScheduleRef.current = [];
    setScheduleData({
      professional_id: professionalId,
      selectedDays,
      start_time: defaultStart,
      end_time: defaultEnd,
      is_active: (existing[0]?.is_active ?? true) as boolean,
    });
    setDaySchedules(prefilledDaySchedules);
    scheduleBaselineRef.current = {
      selectedDays: [...selectedDays],
      daySchedules: { ...prefilledDaySchedules },
      start_time: defaultStart,
      end_time: defaultEnd,
    };
    setScheduleApplyAllTouched(false);
    setScheduleDialogOpen(true);
    void loadUpcomingAppointmentsForSchedule(professionalId, proSalonId);
  }

  function getDayName(dayOfWeek: number): string {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[dayOfWeek];
  }

  function formatTime(time: string): string {
    const [hours, minutes] = time.split(':');
    const hour = parseInt(hours);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour % 12 || 12;
    return `${displayHour}:${minutes} ${ampm}`;
  }

  function toggleDaySelection(day: number) {
    const isSelected = scheduleData.selectedDays.includes(day);
    const isDayOpen = salonBusinessHours[day]?.enabled;

    if (!isDayOpen && !isSelected) {
      toast({
        title: 'Closed day',
        description: `${getDayName(day)} is marked as closed in salon hours.`,
        variant: 'destructive',
      });
      return;
    }

    // Uncheck: wait for upcoming appts, then open conflict panel or uncheck.
    if (isSelected) {
      const proId = scheduleData.professional_id;
      if (proId) {
        void (async () => {
          await ensureUpcomingAppointmentsForSchedule(proId, actionSalonIdRef.current, { force: true });
          const apptsOnDay = getAppointmentsOnWeekday(proId, day);
          if (apptsOnDay.length > 0) {
            await openScheduleConflictModal(
              proId,
              [{ day, appointments: apptsOnDay, intent: 'remove_day' }],
              false,
            );
            return;
          }
          setScheduleData((current) => {
            if (current.professional_id !== proId || !current.selectedDays.includes(day)) return current;
            return { ...current, selectedDays: current.selectedDays.filter((d) => d !== day) };
          });
          setDaySchedules((prevSchedules) => {
            const { [day]: _removed, ...rest } = prevSchedules;
            return rest;
          });
        })();
        return;
      }
    }

    setScheduleData((prev) => ({
      ...prev,
      selectedDays: isSelected
        ? prev.selectedDays.filter((d) => d !== day)
        : [...prev.selectedDays, day],
    }));
    setDaySchedules((prevSchedules) => {
      if (isSelected) {
        const { [day]: _removed, ...rest } = prevSchedules;
        return rest;
      }
      return {
        ...prevSchedules,
        [day]: enforceWithinBusinessHours(day, scheduleData.start_time, scheduleData.end_time),
      };
    });
  }

  function selectAllDays() {
    const openDays = WEEK_DAYS.filter(({ day }) => salonBusinessHours[day]?.enabled).map(({ day }) => day);
    if (openDays.length === 0) {
      toast({
        title: 'No open days',
        description: 'Update salon business hours before assigning schedules.',
        variant: 'destructive',
      });
      return;
    }
    setScheduleData((prev) => ({ ...prev, selectedDays: openDays }));
    setDaySchedules((prev) => {
      const next = { ...prev };
      openDays.forEach((day) => {
        next[day] = enforceWithinBusinessHours(day, scheduleData.start_time, scheduleData.end_time);
      });
      return next;
    });
  }

  function clearAllDays() {
    setScheduleData((prev) => ({ ...prev, selectedDays: [] }));
    setDaySchedules({});
  }

  function updateDaySchedule(day: number, startTime: string, endTime: string) {
    const limits = salonBusinessHours[day];
    if (!limits?.enabled) {
      toast({
        title: 'Closed day',
        description: `${getDayName(day)} is closed in salon business hours.`,
        variant: 'destructive',
      });
      return;
    }
    if (!startTime || !endTime) return;

    const open = limits.open;
    const close = limits.close;
    const outsideBusinessHours =
      compareTimes(startTime, open) < 0 ||
      compareTimes(startTime, close) > 0 ||
      compareTimes(endTime, open) < 0 ||
      compareTimes(endTime, close) > 0;

    if (outsideBusinessHours) {
      toast({
        title: 'Outside business hours',
        description: `${getDayName(day)}: choose times within ${format24hTo12h(open)} – ${format24hTo12h(close)}.`,
        variant: 'destructive',
      });
      return;
    }

    if (compareTimes(endTime, startTime) <= 0) {
      toast({
        title: 'Invalid time range',
        description: 'End time must be after start time.',
        variant: 'destructive',
      });
      return;
    }

    // Allow any in-range hours; appointment conflicts are handled on Save via the conflict modal.
    setDaySchedules((prev) => ({
      ...prev,
      [day]: { start_time: startTime, end_time: endTime },
    }));
  }

  function getDaySchedule(day: number) {
    const base = daySchedules[day] || {
      start_time: scheduleData.start_time,
      end_time: scheduleData.end_time,
    };
    return enforceWithinBusinessHours(day, base.start_time, base.end_time);
  }

  function applyDefaultTimes() {
    const newDaySchedules: { [key: number]: { start_time: string; end_time: string } } = {};
    scheduleData.selectedDays.forEach((day) => {
      newDaySchedules[day] = enforceWithinBusinessHours(day, scheduleData.start_time, scheduleData.end_time);
    });
    setDaySchedules((prev) => ({ ...prev, ...newDaySchedules }));
  }

  function applySalonDefault() {
    if (!salonDefaultSchedule) {
      toast({ title: 'No default', description: 'Salon has no default schedule set.', variant: 'destructive' });
      return;
    }
    const openDays = salonDefaultSchedule.days.filter((d) => salonBusinessHours[d]?.enabled);
    if (openDays.length === 0) {
      toast({ title: 'No open days', description: 'Default schedule days are closed in salon hours.', variant: 'destructive' });
      return;
    }
    const start = clampTime(salonDefaultSchedule.startTime, earliestBusinessOpen, latestBusinessClose);
    const end = clampTime(salonDefaultSchedule.endTime, earliestBusinessOpen, latestBusinessClose);
    const safeStart = compareTimes(end, start) <= 0 ? earliestBusinessOpen : start;
    const safeEnd = compareTimes(end, start) <= 0 ? latestBusinessClose : end;
    setScheduleData((prev) => ({ ...prev, selectedDays: openDays, start_time: safeStart, end_time: safeEnd }));
    const newDaySchedules: { [key: number]: { start_time: string; end_time: string } } = {};
    openDays.forEach((day) => {
      newDaySchedules[day] = enforceWithinBusinessHours(day, safeStart, safeEnd);
    });
    setDaySchedules((prev) => ({ ...prev, ...newDaySchedules }));
  }

  useEffect(() => {
    setDaySchedules((prev) => {
      const next: typeof prev = {};
      Object.keys(prev).forEach((dayKey) => {
        const day = Number(dayKey);
        next[day] = enforceWithinBusinessHours(day, prev[day].start_time, prev[day].end_time);
      });
      return next;
    });
  }, [salonBusinessHours]);

  /** MySQL tinyint / string / boolean — treat only explicit falsey flags as inactive. */
  const isProfessionalActive = (value: unknown) =>
    !(value === false || value === 0 || value === '0');

  const sortedProfessionals = useMemo(() => {
    const normalized = searchTerm.trim().toLowerCase();
    let filtered = normalized
      ? professionals.filter((p) => {
          const name = (p.name || '').toLowerCase();
          const role = (p.role || '').toLowerCase();
          const bio = (p.bio || '').toLowerCase();
          return (
            name.includes(normalized) ||
            role.includes(normalized) ||
            bio.includes(normalized)
          );
        })
      : professionals;

    if (activeFilter === 'active') {
      filtered = filtered.filter((p) => isProfessionalActive(p.is_active));
    } else if (activeFilter === 'inactive') {
      filtered = filtered.filter((p) => !isProfessionalActive(p.is_active));
    }

    return [...filtered].sort((a, b) => {
      let comparison = 0;

      switch (sortBy) {
        case 'name':
          comparison = a.name.localeCompare(b.name);
          break;
        case 'rating': {
          const ratingA = reviewsByProfessional[a.id]?.average || 0;
          const ratingB = reviewsByProfessional[b.id]?.average || 0;
          comparison = ratingA - ratingB;
          break;
        }
        case 'reviews': {
          const reviewsA = reviewsByProfessional[a.id]?.count || 0;
          const reviewsB = reviewsByProfessional[b.id]?.count || 0;
          comparison = reviewsA - reviewsB;
          break;
        }
      }

      // Stable secondary key so tied ratings/reviews still reorder visibly by name
      if (comparison === 0 && sortBy !== 'name') {
        comparison = a.name.localeCompare(b.name);
      }

      return sortOrder === 'asc' ? comparison : -comparison;
    });
  }, [
    professionals,
    searchTerm,
    activeFilter,
    sortBy,
    sortOrder,
    reviewsByProfessional,
  ]);

  const professionalListStats = useMemo(() => {
    const total = professionals.length;
    let active = 0;
    let availableToday = 0;
    let ratingSum = 0;
    let ratingCount = 0;
    const today = new Date().getDay();

    for (const pro of professionals) {
      const isActive = isProfessionalActive(pro.is_active);
      if (isActive) active += 1;

      const review = reviewsByProfessional[pro.id];
      if (review && review.count > 0) {
        ratingSum += review.average;
        ratingCount += 1;
      }

      const todayRow = (workSchedules[pro.id] || []).find(
        (row) => Number(row.day_of_week) === today
      );
      const onDuty =
        isActive &&
        !!todayRow &&
        !!(todayRow.start_time && todayRow.end_time);
      if (onDuty) availableToday += 1;
    }

    return {
      total,
      active,
      availableToday,
      avgRating: ratingCount > 0 ? ratingSum / ratingCount : 0,
    };
  }, [professionals, reviewsByProfessional, workSchedules]);

  const getTodayScheduleLabel = (professionalId: string) => {
    const today = new Date().getDay();
    const todayRow = (workSchedules[professionalId] || []).find(
      (row) => Number(row.day_of_week) === today
    );
    if (!todayRow?.start_time || !todayRow?.end_time) {
      return { onDuty: false, label: 'Off Duty Today' };
    }
    const start = format24hTo12h(String(todayRow.start_time).slice(0, 5));
    const end = format24hTo12h(String(todayRow.end_time).slice(0, 5));
    return { onDuty: true, label: `Today: ${start} – ${end}` };
  };

  const canSubmit = selectedCategories.length > 0 && !isSubmitting;
  const formCategories = dialogCatalog?.categories ?? serviceCategories;
  const formServices = dialogCatalog?.services ?? allServices;

  /** Unsaved schedule edits vs dialog-open / last-saved baseline (selection + times). */
  const scheduleDirtyState = useMemo(() => {
    const baseline = scheduleBaselineRef.current;
    const empty = {
      any: false,
      applyAll: false,
      days: {} as Record<number, boolean>,
      openDirty: {} as Record<number, boolean>,
      closeDirty: {} as Record<number, boolean>,
    };
    if (!scheduleDialogOpen || !baseline) return empty;

    const effective = (
      day: number,
      selected: number[],
      schedules: Record<number, { start_time: string; end_time: string }>,
      fallbackStart: string,
      fallbackEnd: string,
    ) => {
      if (!selected.includes(day)) return null;
      const raw = schedules[day] || { start_time: fallbackStart, end_time: fallbackEnd };
      return enforceWithinBusinessHours(day, raw.start_time, raw.end_time);
    };

    const days: Record<number, boolean> = {};
    const openDirty: Record<number, boolean> = {};
    const closeDirty: Record<number, boolean> = {};
    let any = false;
    const dayIds = [0, 1, 2, 3, 4, 5, 6];
    for (const day of dayIds) {
      const was = baseline.selectedDays.includes(day);
      const now = scheduleData.selectedDays.includes(day);
      if (was !== now) {
        days[day] = true;
        any = true;
        continue;
      }
      if (!now) continue;
      const prevT = effective(
        day,
        baseline.selectedDays,
        baseline.daySchedules,
        baseline.start_time,
        baseline.end_time,
      );
      const nextT = effective(
        day,
        scheduleData.selectedDays,
        daySchedules,
        scheduleData.start_time,
        scheduleData.end_time,
      );
      const startChanged = String(prevT?.start_time || '') !== String(nextT?.start_time || '');
      const endChanged = String(prevT?.end_time || '') !== String(nextT?.end_time || '');
      openDirty[day] = startChanged;
      closeDirty[day] = endChanged;
      if (startChanged || endChanged) {
        days[day] = true;
        any = true;
      }
    }

    return {
      any,
      applyAll: scheduleApplyAllTouched && any,
      days,
      openDirty,
      closeDirty,
    };
  }, [
    scheduleDialogOpen,
    scheduleData.selectedDays,
    scheduleData.start_time,
    scheduleData.end_time,
    daySchedules,
    scheduleApplyAllTouched,
    salonBusinessHours,
  ]);

  const statusFilterTabs: Array<{ key: typeof activeFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: professionalListStats.total },
    {
      key: 'active',
      label: 'Active',
      count: professionals.filter((p) => isProfessionalActive(p.is_active)).length,
    },
    {
      key: 'inactive',
      label: 'Inactive',
      count: professionals.filter((p) => !isProfessionalActive(p.is_active)).length,
    },
  ];

  const kpiCards = [
    {
      key: 'total',
      label: 'Total Professionals',
      value: String(professionalListStats.total),
      icon: LayoutGrid,
      tone: 'bg-[var(--admin-blue-soft)] text-[var(--admin-blue)]',
      valueClass: 'text-[var(--admin-blue-strong)]',
    },
    {
      key: 'active',
      label: 'Active Professionals',
      value: String(professionalListStats.active),
      icon: Users,
      tone: 'bg-emerald-50 text-emerald-600',
      valueClass: 'text-emerald-700',
    },
    {
      key: 'available',
      label: 'Available Today',
      value: String(professionalListStats.availableToday),
      icon: CalendarDays,
      tone: 'bg-sky-50 text-sky-600',
      valueClass: 'text-sky-700',
    },
    {
      key: 'rating',
      label: 'Avg. Rating',
      value:
        professionalListStats.avgRating > 0
          ? professionalListStats.avgRating.toFixed(1)
          : '—',
      icon: Star,
      tone: 'bg-amber-50 text-amber-600',
      valueClass: 'text-amber-700',
    },
  ] as const;

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
              Professionals
            </h1>
            <p className="text-sm text-slate-500 mt-1">Manage your team members</p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Dialog
              open={dialogOpen}
              onOpenChange={(open) => {
                if (open && !editingProfessional && !requireBranch('add a professional')) {
                  return;
                }
                setDialogOpen(open);
                if (open && !editingProfessional) {
                  const seed = pendingAddSeedRef.current;
                  resetForm();
                  if (seed) {
                    applyAddProfessionalSeed(seed);
                    pendingAddSeedRef.current = null;
                  }
                }
                if (!open) {
                  pendingAddSeedRef.current = null;
                  resetForm();
                  setIsSubmitting(false);
                }
              }}
            >
              <DialogTrigger asChild>
                <Button
                  size="sm"
                  className="w-full sm:w-auto h-9 sm:h-10 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white shadow-sm"
                >
                  <Plus className="h-4 w-4 mr-1.5" />
                  <span className="hidden sm:inline">Add Professional</span>
                  <span className="sm:hidden">Add</span>
                </Button>
              </DialogTrigger>
            <DialogContent className="max-w-3xl max-h-[92vh] min-h-0 w-[calc(100vw-2rem)] sm:w-full overflow-hidden p-0 flex flex-col border-[var(--admin-border)] shadow-xl">
              <div className="shrink-0 px-4 sm:px-5 pt-4 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white">
                <DialogHeader className="space-y-1">
                  <DialogTitle className="text-lg font-semibold tracking-tight break-words pr-8 text-slate-900">
                    {editingProfessional ? 'Edit Professional' : 'Add New Professional'}
                  </DialogTitle>
                  <p className="text-xs text-slate-500">
                    {editingProfessional
                      ? 'Update profile, role, and service specializations.'
                      : 'Create a team member and assign the services they offer.'}
                  </p>
                </DialogHeader>
              </div>
              <form
                key={`${editingProfessional?.id ?? 'new'}-${dialogOpen}`}
                onSubmit={handleSubmit}
                className="flex flex-col min-h-0 flex-1 overflow-hidden"
              >
              <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 sm:px-5 py-4 space-y-4 min-w-0 max-w-full">
                {/* Profile Image + Full Name + Role Row */}
                <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                  {/* Clickable Profile Circle */}
                  <div className="flex-shrink-0">
                    <Input
                      id="image"
                      type="file"
                      accept="image/*"
                      disabled={isSubmitting}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        setImageError(null);
                        if (file) {
                          const maxSizeMB = 1.5;
                          const maxSize = maxSizeMB * 1024 * 1024;
                          if (file.size > maxSize) {
                            const fileSizeMB = (file.size / (1024 * 1024)).toFixed(2);
                            setImageError(`Image is ${fileSizeMB}MB. Maximum size is ${maxSizeMB}MB.`);
                            toast({
                              title: 'Image too large',
                              description: `Please choose an image smaller than ${maxSizeMB}MB. Current size: ${fileSizeMB}MB`,
                              variant: 'destructive',
                            });
                            e.target.value = '';
                            setImageFile(null);
                            setImagePreview(editingProfessional?.image_url || null);
                            return;
                          }
                          const url = URL.createObjectURL(file);
                          setImageFile(file);
                          setImagePreview(url);
                        } else {
                          setImageFile(null);
                          setImagePreview(editingProfessional?.image_url || null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => document.getElementById('image')?.click()}
                      disabled={isSubmitting}
                      className="relative group"
                    >
                      <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-full bg-[var(--admin-blue-soft)] flex items-center justify-center overflow-hidden border border-[var(--admin-border)] transition-all hover:border-[var(--admin-blue)]/40 hover:shadow-sm cursor-pointer ring-1 ring-[var(--admin-blue)]/10">
                        {imagePreview ? (
                          <img src={imagePreview} alt="Preview" className="h-14 w-14 sm:h-16 sm:w-16 object-cover" />
                        ) : (
                          <User className="h-7 w-7 sm:h-8 sm:w-8 text-[var(--admin-blue)]" />
                        )}
                      </div>
                      <div className="absolute inset-0 rounded-full bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                        <Upload className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                      </div>
                    </button>
                    {imageError && (
                      <p className="text-[10px] sm:text-xs text-red-600 mt-1 text-center">{imageError}</p>
                    )}
                  </div>

                  {/* Full Name and Role - Side by Side */}
                  <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs font-medium">Full Name</Label>
                        <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                      </div>
                      <Input
                        ref={nameInputRef}
                        id="name"
                        defaultValue={formData.name || ''}
                        maxLength={FORM_LIMITS.professionalName.max}
                        onChange={(e) => {
                          if (!/[^a-zA-Z\s\-']/.test(e.target.value) && formErrors.name) {
                            setFormErrors((prev) => ({ ...prev, name: undefined }));
                          }
                        }}
                        onBlur={(e) => {
                          const raw = e.target.value;
                          const cleaned = raw.replace(/[^a-zA-Z\s\-']/g, '');
                          if (cleaned !== raw) {
                            e.target.value = cleaned;
                            setFormData((prev) => ({ ...prev, name: cleaned }));
                            setFormErrors((prev) => ({ ...prev, name: 'Please enter letters only (no numbers or special characters)' }));
                          } else {
                            const value = cleaned.trim();
                            const hasNumbers = /[0-9]/.test(value);
                            if (hasNumbers) {
                              setFormErrors((prev) => ({ ...prev, name: 'Please enter letters only (no numbers or special characters)' }));
                            } else if (formErrors.name) {
                              setFormErrors((prev) => ({ ...prev, name: undefined }));
                            }
                          }
                        }}
                        required
                        disabled={isSubmitting}
                        className={`text-sm h-9 ${formErrors.name ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                        aria-invalid={!!formErrors.name}
                      />
                      {formErrors.name && <p className="text-[11px] leading-tight text-red-600">{formErrors.name}</p>}
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs font-medium">Role</Label>
                        <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                      </div>
                      <Input
                        ref={roleInputRef}
                        id="role"
                        defaultValue={formData.role || ''}
                        maxLength={FORM_LIMITS.role.max}
                        onChange={(e) => {
                          if (!/[^a-zA-Z\s\-']/.test(e.target.value) && formErrors.role) {
                            setFormErrors((prev) => ({ ...prev, role: undefined }));
                          }
                        }}
                        onBlur={(e) => {
                          const raw = e.target.value;
                          const cleaned = raw.replace(/[^a-zA-Z\s\-']/g, '');
                          if (cleaned !== raw) {
                            e.target.value = cleaned;
                            setFormData((prev) => ({ ...prev, role: cleaned }));
                            setFormErrors((prev) => ({ ...prev, role: 'Please enter letters only (no numbers or special characters)' }));
                          } else {
                            const value = cleaned.trim();
                            const hasNumbers = /[0-9]/.test(value);
                            if (hasNumbers) {
                              setFormErrors((prev) => ({ ...prev, role: 'Please enter letters only (no numbers or special characters)' }));
                            } else if (formErrors.role) {
                              setFormErrors((prev) => ({ ...prev, role: undefined }));
                            }
                          }
                        }}
                        placeholder="e.g., Senior Stylist"
                        required
                        disabled={isSubmitting}
                        className={`text-sm h-9 ${formErrors.role ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                        aria-invalid={!!formErrors.role}
                      />
                      {formErrors.role && <p className="text-[11px] leading-tight text-red-600">{formErrors.role}</p>}
                    </div>
                  </div>
                </div>

                {/* Bio - Full Width */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-medium">Bio</Label>
                    <div className="flex items-center gap-2 shrink-0">
                      <CharCount length={bioLength} max={FORM_LIMITS.bio.max} />
                      <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                    </div>
                  </div>
                  <Textarea
                    ref={bioTextareaRef}
                    id="bio"
                    defaultValue={formData.bio ?? ''}
                    maxLength={FORM_LIMITS.bio.max}
                    onChange={(e) => {
                      setBioLength(e.target.value.length);
                      if (formErrors.bio) setFormErrors((prev) => ({ ...prev, bio: undefined }));
                    }}
                    rows={2}
                    placeholder="Background & experience…"
                    disabled={isSubmitting}
                    className={`text-sm min-h-[72px] py-2 ${formErrors.bio ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                  />
                  {formErrors.bio && <p className="text-[11px] leading-tight text-red-600">{formErrors.bio}</p>}
                </div>

                {/* Specialization */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Label className="text-xs font-semibold">Specialization</Label>
                      <span className="text-[10px] text-slate-400">Required</span>
                    </div>
                    <div className="inline-flex gap-0.5 bg-slate-50 rounded-md p-0.5 border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setCategorySortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                        disabled={isSubmitting}
                        className="px-2 py-0.5 text-[10px] font-medium rounded transition bg-white text-slate-800 border border-slate-200 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {categorySortDirection === 'asc' ? 'A→Z' : 'Z→A'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategorySortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                        disabled={isSubmitting}
                        className="px-1.5 py-0.5 text-[10px] font-medium rounded transition bg-white text-slate-800 border border-slate-200 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Toggle sort direction"
                      >
                        {categorySortDirection === 'asc' ? '↑' : '↓'}
                      </button>
                    </div>
                  </div>
                  
                  {/* Assign categories (top) → browse assigned (tabs) → edit services */}
                  <div className={`border rounded-xl p-2.5 sm:p-3.5 space-y-2.5 min-w-0 bg-white ${formErrors.specialization ? 'border-red-500' : 'border-[var(--admin-border)]'}`}>
                    <div className="space-y-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Assign specializations
                      </p>
                      <p className="text-[10px] text-slate-400 leading-tight">
                        Tap a category to assign or remove it. Use the tabs below to edit services.
                      </p>
                      <div className="relative flex items-center gap-1.5 min-w-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7 flex-shrink-0"
                          disabled={isSubmitting || formCategories.length === 0}
                          onClick={() => {
                            categoryScrollRef.current?.scrollBy({ left: -200, behavior: 'smooth' });
                          }}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </Button>

                        <div
                          ref={categoryScrollRef}
                          className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden scroll-smooth [&::-webkit-scrollbar]:hidden"
                          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                        >
                          <div className="flex gap-1.5 min-w-max">
                            {[...formCategories]
                              .sort((a, b) => {
                                const comparison = a.name.localeCompare(b.name);
                                return categorySortDirection === 'asc' ? comparison : -comparison;
                              })
                              .map((category) => {
                                const isAssigned = selectedCategories.includes(category.id);
                                return (
                                  <button
                                    key={category.id}
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => {
                                      if (isAssigned) {
                                        const nextCategories = selectedCategories.filter(
                                          (id) => id !== category.id
                                        );
                                        setSelectedCategories(nextCategories);
                                        // Keep exclusions in memory so re-assigning restores unchecked services.
                                        setActiveCategoryId((prev) =>
                                          prev === category.id
                                            ? nextCategories[0] || null
                                            : prev && nextCategories.includes(prev)
                                              ? prev
                                              : nextCategories[0] || null
                                        );
                                      } else {
                                        const nextCategories = [...selectedCategories, category.id];
                                        setSelectedCategories(nextCategories);
                                        setActiveCategoryId(category.id);
                                      }
                                      if (formErrors.specialization) {
                                        setFormErrors((prev) => ({
                                          ...prev,
                                          specialization: undefined,
                                        }));
                                      }
                                    }}
                                    className={`px-2.5 py-1 rounded-full border text-[11px] sm:text-xs font-medium transition-all whitespace-nowrap ${
                                      isAssigned
                                        ? 'bg-[var(--admin-blue)] text-white border-[var(--admin-blue)] shadow-sm'
                                        : 'bg-white text-slate-700 border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:border-[var(--admin-blue)]/35 hover:text-[var(--admin-blue-strong)]'
                                    }`}
                                  >
                                    {category.name}
                                  </button>
                                );
                              })}
                          </div>
                        </div>

                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7 flex-shrink-0"
                          disabled={isSubmitting || formCategories.length === 0}
                          onClick={() => {
                            categoryScrollRef.current?.scrollBy({ left: 200, behavior: 'smooth' });
                          }}
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    {selectedCategories.length > 0 ? (
                      <div className="pt-2 border-t border-[var(--admin-border)] space-y-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Assigned specializations
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedCategories.map((categoryId) => {
                            const category = formCategories.find((c) => c.id === categoryId);
                            if (!category) return null;
                            const isActive = activeCategoryId === categoryId;
                            return (
                              <div
                                key={categoryId}
                                className={`inline-flex items-center gap-0.5 rounded-full border text-[11px] sm:text-xs font-medium transition-all ${
                                  isActive
                                    ? 'bg-[var(--admin-blue)] text-white border-[var(--admin-blue)] shadow-sm'
                                    : 'bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border-[var(--admin-border)]'
                                }`}
                              >
                                <button
                                  type="button"
                                  disabled={isSubmitting}
                                  onClick={() => setActiveCategoryId(categoryId)}
                                  className="pl-2.5 pr-1.5 py-1 whitespace-nowrap"
                                >
                                  {category.name}
                                </button>
                                <button
                                  type="button"
                                  title={`Remove ${category.name}`}
                                  disabled={isSubmitting}
                                  onClick={() => {
                                    const nextCategories = selectedCategories.filter(
                                      (id) => id !== categoryId
                                    );
                                    setSelectedCategories(nextCategories);
                                    setActiveCategoryId((prev) =>
                                      prev === categoryId
                                        ? nextCategories[0] || null
                                        : prev
                                    );
                                  }}
                                  className={`mr-1 h-5 w-5 rounded-full inline-flex items-center justify-center ${
                                    isActive
                                      ? 'hover:bg-[var(--admin-blue-strong)] text-white'
                                      : 'hover:bg-white text-[var(--admin-blue-strong)]'
                                  }`}
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>

                        {activeCategoryId &&
                          selectedCategories.includes(activeCategoryId) &&
                          (() => {
                            const category = formCategories.find(
                              (c) => c.id === activeCategoryId
                            );
                            if (!category) return null;

                            const servicesInCategory = formServices
                              .filter((s) => s.category_id === activeCategoryId)
                              .slice()
                              .sort((a, b) => {
                                const aInactive =
                                  a.is_active === false ||
                                  a.is_active === 0 ||
                                  a.is_active === '0';
                                const bInactive =
                                  b.is_active === false ||
                                  b.is_active === 0 ||
                                  b.is_active === '0';
                                if (aInactive !== bInactive) return aInactive ? 1 : -1;
                                return String(a.name || '').localeCompare(String(b.name || ''));
                              });
                            const excluded =
                              excludedServicesByCategory[activeCategoryId] || [];

                            if (servicesInCategory.length === 0) {
                              return (
                                <div className="pt-1 text-center">
                                  <p className="text-xs text-slate-500">
                                    No services in this category.
                                  </p>
                                </div>
                              );
                            }

                            return (
                              <div className="rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)]/50 p-2.5 space-y-1.5">
                                <div>
                                  <h4 className="text-xs font-semibold text-slate-800">
                                    {category.name}
                                  </h4>
                                  <p className="text-[10px] text-slate-500 leading-tight">
                                    Uncheck services they don&apos;t offer. Deactivated services stay listed for reference.
                                  </p>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 sm:max-h-56 overflow-y-auto">
                                  {servicesInCategory.map((service) => {
                                    const isExcluded = excluded.includes(service.id);
                                    const isChecked = !isExcluded;
                                    const isDeactivated =
                                      service.is_active === false ||
                                      service.is_active === 0 ||
                                      service.is_active === '0';

                                    return (
                                      <label
                                        key={service.id}
                                        className={`flex items-center gap-2 p-1.5 rounded-md border cursor-pointer transition-colors min-w-0 ${
                                          isDeactivated
                                            ? 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                                            : isChecked
                                              ? 'bg-white border-[var(--admin-blue)]/30 hover:bg-[var(--admin-blue-soft)]/40'
                                              : 'bg-white border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)]/30'
                                        }`}
                                      >
                                        <Checkbox
                                          checked={isChecked}
                                          disabled={isSubmitting}
                                          onCheckedChange={(checked) => {
                                            setExcludedServicesByCategory((prev) => {
                                              const current =
                                                prev[activeCategoryId] || [];
                                              if (checked) {
                                                return {
                                                  ...prev,
                                                  [activeCategoryId]: current.filter(
                                                    (id) => id !== service.id
                                                  ),
                                                };
                                              }
                                              if (current.includes(service.id)) return prev;
                                              return {
                                                ...prev,
                                                [activeCategoryId]: [
                                                  ...current,
                                                  service.id,
                                                ],
                                              };
                                            });
                                          }}
                                          className="h-3.5 w-3.5 shrink-0"
                                        />
                                        <span
                                          className={`text-[11px] sm:text-xs flex-1 min-w-0 break-words leading-snug ${
                                            isDeactivated ? 'text-slate-500' : 'text-slate-700'
                                          }`}
                                        >
                                          {service.name}
                                        </span>
                                        {isDeactivated ? (
                                          <Badge
                                            variant="secondary"
                                            className="text-[9px] px-1.5 py-0 h-4 shrink-0 bg-slate-200 text-slate-600 hover:bg-slate-200"
                                          >
                                            Deactivated
                                          </Badge>
                                        ) : null}
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-slate-200">
                        <p className="text-[11px] text-slate-500 text-center py-2">
                          Select at least one specialization above to assign services.
                        </p>
                      </div>
                    )}
                  </div>
                  {formErrors.specialization && <p className="text-[11px] leading-tight text-red-600">{formErrors.specialization}</p>}
                </div>

{/* --------------------------- */}

{/* <div className="space-y-1.5 sm:space-y-2">
                <Label className="text-xs sm:text-sm md:text-base">Service Status</Label>
                <div className="flex items-center justify-between p-3 sm:p-4 border rounded-lg bg-slate-50">
                  <div className="flex items-center space-x-2 sm:space-x-3">
                <input
                  type="checkbox"
                    id="is_active"
                    checked={formData.is_active !== false}
                    disabled={isSubmitting}
                  onChange={(checked) => setFormData({ ...formData, is_active: !!checked })}
                      className="rounded h-4 w-4 sm:h-5 sm:w-5 cursor-pointer"
                />
                    <Label htmlFor="is_active" className="text-xs sm:text-sm md:text-base cursor-pointer">
                      // {formData.is_active !== false ? 'Active' : 'Inactive'} 
                      Active Professional
                    </Label>
                  </div>
                  <Badge 
                    variant={formData.is_active !== false ? "default" : "destructive"} 
                    className="text-[10px] sm:text-xs"
                  >
                    {formData.is_active !== false ? 'Available to book' : 'Hidden from booking'}
                  </Badge>
                </div>
                <p className="text-[10px] sm:text-xs text-slate-500">
                  Inactive services won&apos;t be available for booking but will remain in your service list.
                </p>
              </div> */}

{/* -------------------------- */}
{/* 
                <div className="flex items-center space-x-2 sm:space-x-3">
                  <Checkbox
                    id="is_active"
                    checked={formData.is_active !== false}
                    disabled={isSubmitting}
                    className="h-4 w-4 sm:h-5 sm:w-5"
                    onCheckedChange={(checked) => setFormData({ ...formData, is_active: !!checked })}
                  />
                  <Label htmlFor="is_active" className="text-xs sm:text-sm md:text-base cursor-pointer">Active Professional</Label>
                </div> */}

              </div>
                <div className="shrink-0 flex flex-col-reverse sm:flex-row justify-end gap-2 px-4 sm:px-5 py-3 border-t border-[var(--admin-border)] bg-[var(--admin-canvas)]/40">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setDialogOpen(false);
                      resetForm();
                    }}
                    disabled={isSubmitting}
                    className="w-full sm:w-auto text-xs h-9 rounded-lg border-[var(--admin-border)] hover:bg-white"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={!canSubmit}
                    className="w-full sm:w-auto text-xs h-9 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                        {editingProfessional ? 'Saving…' : 'Creating…'}
                      </>
                    ) : (
                      editingProfessional ? 'Save' : 'Create'
                    )}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
          </div>
        </div>

        {/* KPI strip */}
        {(!loading || professionals.length > 0) && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            {kpiCards.map((stat) => {
              const Icon = stat.icon;
              return (
                <Card
                  key={stat.key}
                  className="border-[var(--admin-border)] shadow-sm bg-white overflow-hidden"
                >
                  <CardContent className="p-3 sm:p-3.5 flex items-center gap-3">
                    <div
                      className={`h-9 w-9 sm:h-10 sm:w-10 rounded-full flex items-center justify-center flex-shrink-0 ${stat.tone}`}
                    >
                      <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`text-xl sm:text-2xl font-bold leading-none tabular-nums ${stat.valueClass}`}
                      >
                        {stat.value}
                      </p>
                      <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
                        {stat.label}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* Search + Sort + Status */}
        <div className="rounded-xl border border-[var(--admin-border)] bg-white shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center gap-1 px-2 sm:px-3 pt-2 border-b border-[var(--admin-border)]">
            {statusFilterTabs.map((tab) => {
              const active = activeFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveFilter(tab.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors ${
                    active
                      ? 'border-[var(--admin-blue)] text-[var(--admin-blue-strong)]'
                      : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {tab.label}
                  <span
                    className={`tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active
                        ? 'bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)]'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 px-3 py-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Search professionals..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-9 pl-9 border-[var(--admin-border)] bg-[var(--admin-canvas)]/40 focus-visible:ring-[var(--admin-blue)]/30"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 px-0.5">
                Sort
              </span>
              <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)]/40 p-1">
                {([
                  { label: 'Name', value: 'name' as const },
                  { label: 'Rating', value: 'rating' as const },
                  { label: 'Reviews', value: 'reviews' as const },
                ]).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      setSortBy(option.value);
                      if (option.value === 'name') setSortOrder('asc');
                      else setSortOrder('desc');
                    }}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition ${
                      sortBy === option.value
                        ? 'bg-white text-[var(--admin-blue-strong)] shadow-sm border border-[var(--admin-border)]'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
                  className="inline-flex items-center justify-center h-7 w-7 rounded-md bg-white text-slate-700 border border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
                  title={sortOrder === 'asc' ? 'Ascending' : 'Descending'}
                >
                  {sortOrder === 'asc' ? (
                    <ArrowUp className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <p className="text-xs text-slate-500 lg:ml-1">
                Showing{' '}
                <span className="font-semibold text-slate-700 tabular-nums">
                  {sortedProfessionals.length}
                </span>{' '}
                of {professionalListStats.total}
              </p>
            </div>
          </div>
        </div>

        {loading && professionals.length === 0 ? (
          <div className="rounded-xl border border-[var(--admin-border)] bg-white py-16 flex items-center justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--admin-blue)]" />
          </div>
        ) : professionals.length === 0 ? (
          <Card className="border-[var(--admin-border)] shadow-sm">
            <CardContent className="text-center py-12 px-4">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)]">
                <Users className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-slate-800 mb-1">No professionals yet</p>
              <p className="text-sm text-slate-500 mb-4">
                Add your first team member to start scheduling and bookings.
              </p>
            </CardContent>
          </Card>
        ) : sortedProfessionals.length === 0 ? (
          <Card className="border-[var(--admin-border)] shadow-sm">
            <CardContent className="text-center py-10 px-4">
              <p className="text-sm text-slate-600 mb-3">
                No professionals match your current filters
                {searchTerm.trim() ? ` for “${searchTerm.trim()}”` : ''}.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setActiveFilter('all');
                  setSearchTerm('');
                }}
                className="border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
              >
                Clear filters
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
            {sortedProfessionals.map((professional) => {
              const isActive = isProfessionalActive(professional.is_active);
              const review = reviewsByProfessional[professional.id];
              const todaySchedule = getTodayScheduleLabel(professional.id);
              const specializationCount =
                professionalSpecializations[professional.id]?.length || 0;
              const scheduleDayCount = (workSchedules[professional.id] || []).length;
              const referenceId = (professional as any).reference_id as string | undefined;

              return (
                <Card
                  key={professional.id}
                  className="group cursor-pointer overflow-hidden border-[var(--admin-border)] bg-white shadow-sm transition-all duration-200 hover:shadow-md hover:border-[var(--admin-blue)]/35 focus-within:ring-2 focus-within:ring-[var(--admin-blue)]/25 flex flex-col h-full"
                  onClick={() => openProfessionalDetails(professional)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openProfessionalDetails(professional);
                    }
                  }}
                >
                  <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3">
                    <div className="flex items-start gap-3">
                      <div className="h-11 w-11 sm:h-12 sm:w-12 rounded-full bg-[var(--admin-blue-soft)] overflow-hidden flex items-center justify-center flex-shrink-0 ring-1 ring-[var(--admin-blue)]/10">
                        {professional.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={professional.image_url}
                            alt={professional.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="text-base font-semibold text-[var(--admin-blue-strong)]">
                            {(professional.name || '?').charAt(0).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <CardTitle className="text-[15px] sm:text-base font-bold text-slate-900 truncate leading-snug">
                            {professional.name}
                          </CardTitle>
                          <Badge
                            variant="secondary"
                            className={`shrink-0 text-[10px] px-1.5 py-0 font-semibold ${
                              isActive
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            {isActive ? 'Active' : 'Inactive'}
                          </Badge>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {referenceId ? (
                            <Badge
                              variant="outline"
                              className="rounded-md text-[9px] font-mono font-normal px-1.5 py-0 border-[var(--admin-border)] text-slate-500"
                            >
                              {referenceId}
                            </Badge>
                          ) : null}
                          {professional.role ? (
                            <Badge
                              variant="secondary"
                              className="rounded-md text-[10px] font-medium px-1.5 py-0 bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border border-[var(--admin-border)]"
                            >
                              {professional.role}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="px-4 sm:px-5 pb-4 flex-1 flex flex-col gap-3">
                    <p className="text-xs sm:text-sm text-slate-500 line-clamp-2 min-h-[2.5rem]">
                      {professional.bio || 'No bio added yet.'}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                        <Star className="h-3.5 w-3.5 text-amber-500" />
                        {review?.average ? review.average.toFixed(1) : '—'}
                        <span className="font-normal text-slate-400">
                          ({review?.count || 0} reviews)
                        </span>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          todaySchedule.onDuty ? 'text-slate-600' : 'text-rose-600'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        {todaySchedule.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)]/50 px-2.5 py-2">
                      <div className="min-w-0 text-center">
                        <p className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                          Reviews
                        </p>
                        <p className="text-sm font-bold text-slate-800 tabular-nums mt-0.5">
                          {review?.count || 0}
                        </p>
                      </div>
                      <div className="min-w-0 text-center border-x border-[var(--admin-border)]">
                        <p className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                          Services
                        </p>
                        <p className="text-sm font-bold text-slate-800 tabular-nums mt-0.5">
                          {specializationCount}
                        </p>
                      </div>
                      <div className="min-w-0 text-center">
                        <p className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">
                          Days on
                        </p>
                        <p className="text-sm font-bold text-slate-800 tabular-nums mt-0.5">
                          {scheduleDayCount}
                        </p>
                      </div>
                    </div>

                    <div
                      className="mt-auto flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 flex-1 min-w-[4.5rem] text-[11px] font-semibold rounded-lg border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/35"
                        onClick={() => openProfessionalDetails(professional)}
                      >
                        Manage
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 flex-1 min-w-[4.5rem] text-[11px] font-semibold rounded-lg border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/35"
                        onClick={() => openScheduleDialog(professional.id)}
                      >
                        Schedule
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 flex-1 min-w-[4.5rem] text-[11px] font-semibold rounded-lg border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/35"
                        onClick={() => handleEdit(professional)}
                      >
                        Edit
                      </Button>
                      <div className="ml-auto flex items-center pl-1">
                        {togglingProfessionalId === professional.id ? (
                          <Loader2 className="h-4 w-4 animate-spin text-[var(--admin-blue)]" />
                        ) : (
                          <Switch
                            checked={isActive}
                            onCheckedChange={() => handleToggleActiveClick(professional)}
                            aria-label={isActive ? 'Deactivate professional' : 'Activate professional'}
                            className="data-[state=checked]:bg-[var(--admin-blue)]"
                          />
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Work Schedule Dialog */}
      <Dialog
        open={scheduleDialogOpen}
        onOpenChange={(open) => {
          // Keep schedule dialog mounted while the in-dialog conflict panel is open.
          if (!open && scheduleConflictOpenRef.current) return;
          setScheduleDialogOpen(open);
          if (!open) {
            endProfessionalAction();
            upcomingApptsForScheduleRef.current = [];
            scheduleApptsLoadedForRef.current = null;
            scheduleApptsLoadingRef.current = null;
            scheduleApptsLoadGenRef.current += 1;
            setScheduleApplyAllTouched(false);
            resetScheduleConflictState();
          }
        }}
      >
        <DialogContent
          className={`sm:max-w-3xl w-[calc(100%-2rem)] sm:w-full max-h-[90vh] overflow-hidden p-0 flex flex-col border-[var(--admin-border)] shadow-xl ${
            scheduleConflictOpen ? '[&>button]:pointer-events-none [&>button]:opacity-0' : ''
          }`}
        >
          <DialogHeader className="px-4 sm:px-6 pt-4 sm:pt-5 pb-3 sm:pb-4 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white flex-shrink-0">
            <div className="flex items-center justify-between gap-2 pr-6">
              <div className="min-w-0">
                <DialogTitle className="text-base sm:text-lg font-semibold text-slate-900">
                  Manage Work Schedule
                </DialogTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  Set working days and hours for this professional.
                </p>
              </div>
              {scheduleDirtyState.any ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] sm:text-[11px] font-medium text-amber-800 shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" aria-hidden />
                  Unsaved changes
                </span>
              ) : null}
            </div>
          </DialogHeader>
          <div className="overflow-y-auto flex-1 min-h-0 px-4 sm:px-6 py-3 sm:py-4">
            <form onSubmit={handleScheduleSubmit} className="space-y-3">
            <div
              className={`rounded-lg border px-3 py-2.5 space-y-2 transition-colors ${
                scheduleDirtyState.applyAll
                  ? 'border-amber-300 bg-amber-50/70'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Label className="text-xs sm:text-sm font-semibold text-slate-900">Apply to all days</Label>
                    {scheduleDirtyState.applyAll ? (
                      <span className="inline-flex items-center rounded-full border border-amber-200 bg-white px-1.5 py-0.5 text-[9px] sm:text-[10px] font-medium text-amber-800">
                        Unsaved
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[10px] sm:text-[11px] text-slate-500 leading-snug">
                    Changing start/end updates every selected day below. Use All / Clear / Apply Default as before.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" variant="outline" size="sm" onClick={selectAllDays} className="text-[10px] sm:text-xs h-7 px-2 sm:px-3">All</Button>
                  <Button type="button" variant="outline" size="sm" onClick={clearAllDays} className="text-[10px] sm:text-xs h-7 px-2 sm:px-3">Clear</Button>
                  <Button type="button" variant="outline" size="sm" onClick={applySalonDefault} disabled={!salonDefaultSchedule} className="text-[10px] sm:text-xs h-7 px-2 sm:px-3">Apply Default</Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <Input
                  id="start_time"
                  type="time"
                  value={scheduleData.start_time}
                  min={earliestBusinessOpen}
                  max={latestBusinessClose}
                  onChange={(e) => handleDefaultTimeChange('start_time', e.target.value)}
                  required
                  className={`w-[95px] sm:w-[100px] text-xs h-8 bg-white ${
                    scheduleDirtyState.applyAll ? 'border-amber-300' : ''
                  }`}
                  aria-label="Apply start time to all selected days"
                />
                <span className="text-slate-500 text-xs">to</span>
                <Input
                  id="end_time"
                  type="time"
                  value={scheduleData.end_time}
                  min={earliestBusinessOpen}
                  max={latestBusinessClose}
                  onChange={(e) => handleDefaultTimeChange('end_time', e.target.value)}
                  required
                  className={`w-[95px] sm:w-[100px] text-xs h-8 bg-white ${
                    scheduleDirtyState.applyAll ? 'border-amber-300' : ''
                  }`}
                  aria-label="Apply end time to all selected days"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium text-slate-600">Per day (optional override)</Label>
              <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
                {WEEK_DAYS.map(({ day, label }) => {
                  const isSelected = scheduleData.selectedDays.includes(day);
                  const daySchedule = getDaySchedule(day);
                  const limits = salonBusinessHours[day];
                  const isClosed = !limits?.enabled;
                  const disabled = !isSelected || isClosed;
                  const openLabel = limits?.open ? format24hTo12h(limits.open) : '—';
                  const closeLabel = limits?.close ? format24hTo12h(limits.close) : '—';
                  const isDayDirty = Boolean(scheduleDirtyState.days[day]);
                  const startDirty = Boolean(scheduleDirtyState.openDirty[day]);
                  const endDirty = Boolean(scheduleDirtyState.closeDirty[day]);

                  return (
                    <div
                      key={day}
                      className={`border rounded-md p-2 text-sm transition-colors ${
                        isDayDirty
                          ? 'border-amber-300 bg-amber-50/50'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <Checkbox
                            id={`day-${day}`}
                            checked={isSelected}
                            disabled={isClosed && !isSelected}
                            onCheckedChange={() => toggleDaySelection(day)}
                            className="h-4 w-4 flex-shrink-0"
                          />
                          <Label htmlFor={`day-${day}`} className="font-medium text-xs min-w-[60px]">
                            {label}
                          </Label>
                          {isDayDirty ? (
                            <span className="inline-flex items-center rounded-full border border-amber-200 bg-white px-1.5 py-0.5 text-[9px] font-medium text-amber-800">
                              Changed
                            </span>
                          ) : null}
                          <div className="flex items-center gap-1.5">
                            <Input
                              id={`start-${day}`}
                              type="time"
                              value={daySchedule.start_time}
                              min={limits?.open}
                              max={
                                limits?.enabled &&
                                compareTimes(daySchedule.end_time, limits.close) <= 0
                                  ? daySchedule.end_time
                                  : limits?.close
                              }
                              onChange={(e) => updateDaySchedule(day, e.target.value, daySchedule.end_time)}
                              className={`w-[95px] text-[11px] h-7 ${
                                startDirty ? 'border-amber-400 ring-1 ring-amber-200' : ''
                              }`}
                              disabled={disabled}
                              title={
                                limits?.enabled
                                  ? `Within ${format24hTo12h(limits.open)} – ${format24hTo12h(limits.close)}`
                                  : undefined
                              }
                            />
                            <span className="text-slate-500 text-[10px]">-</span>
                            <Input
                              id={`end-${day}`}
                              type="time"
                              value={daySchedule.end_time}
                              min={
                                limits?.enabled &&
                                compareTimes(daySchedule.start_time, limits.open) >= 0
                                  ? daySchedule.start_time
                                  : limits?.open
                              }
                              max={limits?.close}
                              onChange={(e) => updateDaySchedule(day, daySchedule.start_time, e.target.value)}
                              className={`w-[95px] text-[11px] h-7 ${
                                endDirty ? 'border-amber-400 ring-1 ring-amber-200' : ''
                              }`}
                              disabled={disabled}
                              title={
                                limits?.enabled
                                  ? `Within ${format24hTo12h(limits.open)} – ${format24hTo12h(limits.close)}`
                                  : undefined
                              }
                            />
                          </div>
                        </div>
                        {!isClosed && (
                          <Badge variant="secondary" className="text-[10px] font-normal py-0.5 px-2 flex-shrink-0">
                            Business hours: {openLabel} – {closeLabel}
                          </Badge>
                        )}
                        {isClosed && (
                          <span className="text-[9px] text-slate-400 flex-shrink-0">Closed</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            </form>
            </div>
            
            {/* Action Buttons */}
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 px-4 sm:px-6 py-3 border-t border-[var(--admin-border)] bg-[var(--admin-canvas)]/40 flex-shrink-0">
              <Button 
                type="button" 
                variant="outline" 
                size="sm" 
                onClick={() => setScheduleDialogOpen(false)}
                className="w-full sm:w-auto text-xs h-9 rounded-lg border-[var(--admin-border)] hover:bg-white"
              >
                Cancel
              </Button>
              <Button 
                type="button"
                size="sm" 
                className={`w-full sm:w-auto text-xs h-9 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white ${
                  scheduleDirtyState.any ? 'ring-2 ring-amber-300 ring-offset-1' : ''
                }`}
                onClick={handleScheduleSubmit as any}
              >
                Save ({scheduleData.selectedDays.length} days)
              </Button>
            </div>
        </DialogContent>
      </Dialog>

      {/* Sibling Dialog restores original modal size + working close (own Radix portal). */}
      <Dialog
        open={scheduleConflictOpen}
        onOpenChange={(open) => {
          if (!open) resetScheduleConflictState();
          else {
            scheduleConflictOpenRef.current = true;
            setScheduleConflictOpen(true);
          }
        }}
      >
        <DialogContent className="sm:max-w-[600px] w-[calc(100%-2rem)] max-h-[90vh] overflow-y-auto gap-4 p-6">
          {scheduleConflict ? (
            <>
              <DialogHeader className="pr-6 text-left space-y-2">
                <DialogTitle className="text-lg sm:text-xl">
                  {`${getDayName(scheduleConflict.day)} has appointments`}
                </DialogTitle>
                <p className="text-sm sm:text-base text-slate-600">
                  <span className="font-semibold text-slate-900">{scheduleConflict.professionalName}</span> has{' '}
                  <span className="font-bold text-orange-600">{scheduleConflict.appointments.length}</span>{' '}
                  upcoming appointment(s) on this day.{' '}
                  {scheduleConflict.intent === 'remove_day'
                    ? 'Reassign them or cancel them before this day is removed.'
                    : 'Reassign them or cancel them before these hours are saved.'}
                </p>
              </DialogHeader>

              <div className="space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 max-h-40 overflow-y-auto">
                  <div className="space-y-2">
                    {scheduleConflict.appointments.map((appt: any) => {
                      const dateKey = String(appt.appointment_date || appt.appointmentDate || '').slice(0, 10);
                      const time = String(appt.start_time || appt.appointment_time || '').slice(0, 8);
                      return (
                        <div key={appt.id} className="text-xs text-slate-700 flex justify-between gap-2">
                          <span>
                            {dateKey} · {time}
                          </span>
                          <span className="font-medium truncate">{resolveApptCustomerName(appt)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <RadioGroup
                  value={scheduleConflictAction}
                  onValueChange={(value: 'reassign' | 'cancel') => setScheduleConflictAction(value)}
                >
                  <div className="flex items-start space-x-2 p-3 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <RadioGroupItem value="reassign" id="schedule-reassign" className="mt-0.5" />
                    <Label htmlFor="schedule-reassign" className="flex-1 cursor-pointer">
                      <div className="font-medium text-sm">Reassign to another professional</div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        Only people at this branch who can perform these services at that time.
                      </div>
                    </Label>
                  </div>

                  {scheduleConflictAction === 'reassign' && (
                    <div className="ml-6 mt-2 space-y-3">
                      {scheduleConflictLoadingPros ? (
                        <div className="flex items-center gap-2 text-xs text-slate-500 p-2">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Checking availability...</span>
                        </div>
                      ) : scheduleConflictAvailablePros.length === 0 ? (
                        <div className="text-xs text-amber-600 bg-amber-50 p-3 rounded border border-amber-200">
                          <AlertCircle className="h-4 w-4 inline mr-1" />
                          No professionals available that match all requirements.
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-3">
                          {scheduleConflictAvailablePros.map((p, index) => (
                            <div
                              key={p.professionalId}
                              onClick={() => setScheduleConflictReassignPro(p.professionalId)}
                              className={`relative flex items-center gap-3 p-3 border-2 rounded-lg cursor-pointer transition-all ${
                                scheduleConflictReassignPro === p.professionalId
                                  ? 'border-emerald-500 bg-emerald-50'
                                  : 'border-slate-200 hover:border-emerald-300 hover:bg-slate-50'
                              } ${
                                scheduleConflictAvailablePros.length % 2 !== 0 &&
                                index === scheduleConflictAvailablePros.length - 1
                                  ? 'col-span-2'
                                  : ''
                              }`}
                            >
                              <div className="flex-shrink-0">
                                <div className="h-12 w-12 rounded-full bg-slate-200 overflow-hidden flex items-center justify-center">
                                  {p.professionalImage ? (
                                    <img src={p.professionalImage} alt={p.professionalName} className="h-12 w-12 object-cover" />
                                  ) : (
                                    <span className="text-lg font-medium text-slate-600">
                                      {p.professionalName.charAt(0).toUpperCase()}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="font-semibold text-sm text-slate-900 truncate">{p.professionalName}</div>
                                <div className="text-xs text-slate-600 truncate">{p.professionalRole}</div>
                                <div className="text-[10px] text-emerald-600 mt-0.5 truncate">✓ {p.reason}</div>
                              </div>
                              {scheduleConflictReassignPro === p.professionalId && (
                                <div className="absolute top-2 right-2">
                                  <CheckCircle className="h-5 w-5 text-emerald-600 fill-emerald-50" />
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <Label className="text-xs">Reason for customers</Label>
                          <CharCount
                            length={scheduleConflictReason.length}
                            max={FORM_LIMITS.scheduleReason.max}
                          />
                        </div>
                        <Textarea
                          value={scheduleConflictReason}
                          maxLength={FORM_LIMITS.scheduleReason.max}
                          onChange={(event) => setScheduleConflictReason(clampText(event.target.value, FORM_LIMITS.scheduleReason.max))}
                          rows={3}
                          placeholder="e.g. This stylist is unavailable today. Your appointment was moved to another qualified professional."
                          className="resize-none text-sm"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex items-start space-x-2 p-3 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer mt-2">
                    <RadioGroupItem value="cancel" id="schedule-cancel-appts" className="mt-0.5" />
                    <Label htmlFor="schedule-cancel-appts" className="flex-1 cursor-pointer">
                      <div className="font-medium text-sm text-red-600">Cancel these appointments</div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        Customers are notified with your reason. Paid card bookings receive a full refund.
                      </div>
                    </Label>
                  </div>

                  {scheduleConflictAction === 'cancel' && (
                    <div className="ml-6 mt-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs">
                          Reason for cancellation <span className="text-red-500">*</span>
                        </Label>
                        <CharCount
                          length={scheduleConflictReason.length}
                          max={FORM_LIMITS.scheduleReason.max}
                        />
                      </div>
                      <Textarea
                        value={scheduleConflictReason}
                        maxLength={FORM_LIMITS.scheduleReason.max}
                        onChange={(event) => setScheduleConflictReason(clampText(event.target.value, FORM_LIMITS.scheduleReason.max))}
                        rows={3}
                        placeholder="Enter the reason (visible to the customer)"
                        className="resize-none text-sm"
                      />
                    </div>
                  )}
                </RadioGroup>
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto text-sm"
                  onClick={() => resetScheduleConflictState()}
                >
                  {scheduleConflict.intent === 'hours' ? 'Keep current hours' : 'Keep this day'}
                </Button>
                <Button
                  type="button"
                  disabled={
                    scheduleConflictProcessing ||
                    (scheduleConflictAction === 'reassign' &&
                      (scheduleConflictLoadingPros ||
                        !scheduleConflictReassignPro ||
                        !scheduleConflictReason.trim() ||
                        scheduleConflictAvailablePros.length === 0)) ||
                    (scheduleConflictAction === 'cancel' && !scheduleConflictReason.trim())
                  }
                  className="w-full sm:w-auto text-sm bg-orange-600 hover:bg-orange-700 disabled:opacity-50"
                  onClick={() => {
                    void handleScheduleConflictConfirm();
                  }}
                >
                  {scheduleConflictProcessing ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Working…
                    </>
                  ) : scheduleConflictAction === 'cancel' ? (
                    'Cancel appointments'
                  ) : (
                    'Reassign appointments'
                  )}
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Toggle Active/Inactive Confirmation Dialog */}
      <AlertDialog 
        open={toggleDialogOpen} 
        onOpenChange={(open) => {
          setToggleDialogOpen(open);
          if (!open) {
            // Clear loading state when dialog closes
            setTogglingProfessionalId(null);
            setProfessionalToToggle(null);
            endProfessionalAction();
          }
        }}
      >
        <AlertDialogContent className="sm:max-w-[600px] mx-4 sm:mx-auto max-h-[90vh] overflow-y-auto">
          <AlertDialogHeader>
            <div className="flex items-center gap-2 sm:gap-3">
              <div className={`p-1.5 sm:p-2 rounded-full flex-shrink-0 ${professionalToToggle?.action === 'enable' ? 'bg-green-100' : 'bg-orange-100'}`}>
                {professionalToToggle?.action === 'enable' ? (
                  <UserCheck className="h-4 w-4 sm:h-5 sm:w-5 text-green-600" />
                ) : (
                  <UserX className="h-4 w-4 sm:h-5 sm:w-5 text-orange-600" />
                )}
              </div>
              <AlertDialogTitle className="text-lg sm:text-xl">
                {professionalToToggle?.action === 'enable' ? 'Activate Professional' : 'Deactivate Professional'}
              </AlertDialogTitle>
            </div>
            
            {professionalToToggle?.action === 'enable' ? (
            <AlertDialogDescription className="text-sm sm:text-base pt-2">
                Are you sure you want to activate <span className="font-semibold text-slate-900">{professionalToToggle?.professional.name}</span>? 
                They will be available for new appointments.
            </AlertDialogDescription>
            ) : (
              <div className="space-y-4 pt-2">
                <AlertDialogDescription className="text-sm sm:text-base">
                  {professionalToToggle && professionalToToggle.upcomingAppointments.length > 0 ? (
                    <>
                      <span className="font-semibold text-slate-900">{professionalToToggle.professional.name}</span> has{' '}
                      <span className="font-bold text-orange-600">{professionalToToggle.upcomingAppointments.length}</span> upcoming appointment(s).
                    </>
                  ) : (
                    <>
                      Are you sure you want to deactivate <span className="font-semibold text-slate-900">{professionalToToggle?.professional.name}</span>?
                      They will not be available for new appointments.
                    </>
                  )}
                </AlertDialogDescription>

                {professionalToToggle && professionalToToggle.upcomingAppointments.length > 0 && (
                  <>
                    {/* Upcoming Appointments List */}
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 max-h-48 overflow-y-auto">
                      <h4 className="text-xs font-semibold text-slate-700 mb-2">Upcoming Appointments:</h4>
                      <div className="space-y-2">
                        {professionalToToggle.upcomingAppointments.slice(0, 5).map((appt: any) => {
                          const customerName = appt.profiles 
                            ? `${appt.profiles.first_name} ${appt.profiles.last_name}`
                            : appt.walkin_contact?.name || 'Walk-in';
                          return (
                            <div key={appt.id} className="text-xs bg-white p-2 rounded border border-slate-200">
                              <div className="flex justify-between">
                                <span className="font-medium">{new Date(appt.appointment_date).toLocaleDateString()}</span>
                                <span className="text-slate-600">{appt.appointment_time}</span>
                              </div>
                              <div className="text-slate-600 mt-0.5">{customerName}</div>
                            </div>
                          );
                        })}
                        {professionalToToggle.upcomingAppointments.length > 5 && (
                          <p className="text-xs text-slate-500 text-center">
                            +{professionalToToggle.upcomingAppointments.length - 5} more appointment(s)
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Action Selection */}
                    <div className="space-y-3">
                      <Label className="text-sm font-semibold text-slate-900">Choose how to handle upcoming appointments:</Label>
                      <RadioGroup value={disableAction} onValueChange={(value: any) => setDisableAction(value)}>
                        <div className="flex items-start space-x-2 p-3 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                          <RadioGroupItem value="keep" id="keep" className="mt-0.5" />
                          <Label htmlFor="keep" className="flex-1 cursor-pointer">
                            <div className="font-medium text-sm">Keep appointments active</div>
                            <div className="text-xs text-slate-600 mt-0.5">Professional unavailable for NEW bookings only. Existing appointments remain unchanged.</div>
                          </Label>
                        </div>

                        <div className="flex items-start space-x-2 p-3 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                          <RadioGroupItem value="reassign" id="reassign" className="mt-0.5" />
                          <Label htmlFor="reassign" className="flex-1 cursor-pointer">
                            <div className="font-medium text-sm">Reassign to another professional</div>
                            <div className="text-xs text-slate-600 mt-0.5">Transfer all upcoming appointments to a different professional.</div>
                          </Label>
                        </div>

                        {disableAction === 'reassign' && (
                          <div className="ml-6 mt-2 space-y-3">
                            <Label className="text-xs mb-1.5 block">Select Professional:</Label>
                            {loadingAvailability ? (
                              <div className="flex items-center gap-2 text-xs text-slate-500 p-2">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                <span>Checking availability...</span>
                              </div>
                            ) : availableProfessionals.length === 0 ? (
                              <div className="text-xs text-amber-600 bg-amber-50 p-3 rounded border border-amber-200">
                                <AlertCircle className="h-4 w-4 inline mr-1" />
                                No professionals available that match all requirements (specialization, schedule, and no conflicts).
                              </div>
                            ) : (
                              <div className="grid grid-cols-2 gap-3">
                                {availableProfessionals.map((p, index) => (
                                  <div
                                    key={p.professionalId}
                                    onClick={() => setSelectedReassignProfessional(p.professionalId)}
                                    className={`relative flex items-center gap-3 p-3 border-2 rounded-lg cursor-pointer transition-all ${
                                      selectedReassignProfessional === p.professionalId
                                        ? 'border-emerald-500 bg-emerald-50'
                                        : 'border-slate-200 hover:border-emerald-300 hover:bg-slate-50'
                                    } ${
                                      availableProfessionals.length % 2 !== 0 && index === availableProfessionals.length - 1
                                        ? 'col-span-2'
                                        : ''
                                    }`}
                                  >
                                    {/* Professional Image */}
                                    <div className="flex-shrink-0">
                                      <div className="h-12 w-12 rounded-full bg-slate-200 overflow-hidden flex items-center justify-center">
                                        {p.professionalImage ? (
                                          <img 
                                            src={p.professionalImage} 
                                            alt={p.professionalName} 
                                            className="h-12 w-12 object-cover"
                                          />
                                        ) : (
                                          <span className="text-lg font-medium text-slate-600">
                                            {p.professionalName.charAt(0).toUpperCase()}
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    {/* Professional Info */}
                                    <div className="flex-1 min-w-0">
                                      <div className="font-semibold text-sm text-slate-900 truncate">
                                        {p.professionalName}
                                      </div>
                                      <div className="text-xs text-slate-600 truncate">
                                        {p.professionalRole}
                                      </div>
                                      <div className="text-[10px] text-emerald-600 mt-0.5 truncate">
                                        ✓ {p.reason}
                                      </div>
                                    </div>

                                    {/* Checkmark */}
                                    {selectedReassignProfessional === p.professionalId && (
                                      <div className="absolute top-2 right-2">
                                        <CheckCircle className="h-5 w-5 text-emerald-600 fill-emerald-50" />
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="space-y-1.5 pt-1">
                              <div className="flex items-center justify-between gap-2">
                                <Label className="text-xs">Reason for customers</Label>
                                <CharCount
                                  length={reassignmentReason.length}
                                  max={FORM_LIMITS.scheduleReason.max}
                                />
                              </div>
                              <Textarea
                                value={reassignmentReason}
                                maxLength={FORM_LIMITS.scheduleReason.max}
                                onChange={(event) => setReassignmentReason(clampText(event.target.value, FORM_LIMITS.scheduleReason.max))}
                                rows={3}
                                placeholder="e.g. This stylist is unavailable today. Your appointment was moved to another qualified professional."
                                className="resize-none text-sm"
                              />
                              <p className="text-[11px] text-slate-500">
                                This reason is included in each customer notification.
                              </p>
                            </div>
                          </div>
                        )}

                        <div className="flex items-start space-x-2 p-3 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                          <RadioGroupItem value="cancel" id="cancel" className="mt-0.5" />
                          <Label htmlFor="cancel" className="flex-1 cursor-pointer">
                            <div className="font-medium text-sm text-red-600">Cancel all appointments</div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              Customers are notified with your reason. Paid card bookings receive a full refund.
                            </div>
                          </Label>
                        </div>

                        {disableAction === 'cancel' && (
                          <div className="ml-6 mt-2 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <Label className="text-xs">
                                Reason for cancellation <span className="text-red-500">*</span>
                              </Label>
                              <CharCount
                                length={reassignmentReason.length}
                                max={FORM_LIMITS.scheduleReason.max}
                              />
                            </div>
                            <Textarea
                              value={reassignmentReason}
                              maxLength={FORM_LIMITS.scheduleReason.max}
                              onChange={(event) => setReassignmentReason(clampText(event.target.value, FORM_LIMITS.scheduleReason.max))}
                              rows={3}
                              placeholder="Enter the reason (visible to the customer)"
                              className="resize-none text-sm"
                            />
                          </div>
                        )}
                      </RadioGroup>
                    </div>
                  </>
                )}
              </div>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col-reverse sm:flex-row gap-2 sm:gap-0">
            <AlertDialogCancel 
              onClick={() => {
                setProfessionalToToggle(null);
                setDisableAction('keep');
                setSelectedReassignProfessional('');
                setReassignmentReason('');
                setAvailableProfessionals([]);
                setTogglingProfessionalId(null);
                endProfessionalAction();
              }}
              className="w-full sm:w-auto text-sm"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                const toggleSalonId = getProfessionalSalonId(
                  professionalToToggle?.professional as ProfessionalRow | undefined,
                );
                const branchGateOk = requireBranch(
                  professionalToToggle?.action === 'enable'
                    ? 'activate this professional'
                    : 'deactivate this professional',
                  { entitySalonId: toggleSalonId },
                );
                const reassignBlocked =
                  professionalToToggle?.action !== 'enable' &&
                  disableAction === 'reassign' &&
                  (!selectedReassignProfessional || !reassignmentReason.trim());
                const cancelBlocked =
                  professionalToToggle?.action !== 'enable' &&
                  disableAction === 'cancel' &&
                  (professionalToToggle?.upcomingAppointments.length ?? 0) > 0 &&
                  !reassignmentReason.trim();
                if (!branchGateOk || reassignBlocked || cancelBlocked) {
                  e.preventDefault();
                  if (cancelBlocked) {
                    toast({
                      title: 'Reason required',
                      description: 'Enter a cancellation reason before deactivating.',
                      variant: 'destructive',
                    });
                  }
                  return;
                }
                void handleToggleActiveConfirm();
              }}
              disabled={
                (viewingAll &&
                  !getProfessionalSalonId(
                    professionalToToggle?.professional as ProfessionalRow | undefined,
                  )) ||
                (professionalToToggle?.action !== 'enable' &&
                  disableAction === 'reassign' &&
                  (loadingAvailability ||
                    !selectedReassignProfessional ||
                    !reassignmentReason.trim() ||
                    availableProfessionals.length === 0)) ||
                (professionalToToggle?.action !== 'enable' &&
                  disableAction === 'cancel' &&
                  (professionalToToggle?.upcomingAppointments.length || 0) > 0 &&
                  !reassignmentReason.trim())
              }
              className={`w-full sm:w-auto text-sm disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed ${
                professionalToToggle?.action === 'enable'
                  ? 'bg-green-600 hover:bg-green-700 focus:ring-green-600'
                  : 'bg-orange-600 hover:bg-orange-700 focus:ring-orange-600'
              }`}
            >
              {professionalToToggle?.action === 'enable' ? (
                <>
                  <UserCheck className="mr-2 h-3 w-3 sm:h-4 sm:w-4" />
                  Activate Professional
                </>
              ) : (
                <>
                  <Power className="mr-2 h-3 w-3 sm:h-4 sm:w-4" />
                  {professionalToToggle && professionalToToggle.upcomingAppointments.length > 0
                    ? `Deactivate & ${disableAction === 'keep' ? 'Keep' : disableAction === 'reassign' ? 'Reassign' : 'Cancel'} Appointments`
                    : 'Deactivate Professional'
                  }
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ProfessionalDetailsSheet
        open={detailSheetOpen}
        onOpenChange={(open) => {
          setDetailSheetOpen(open);
          if (!open) setSelectedProfessional(null);
        }}
        professional={selectedProfessional}
        specializationNames={
          selectedProfessional
            ? (professionalSpecializations[selectedProfessional.id] || [])
                .map((categoryId) => serviceCategories.find((c) => c.id === categoryId)?.name)
                .filter((name): name is string => Boolean(name))
            : []
        }
        schedules={
          selectedProfessional ? workSchedules[selectedProfessional.id] || [] : []
        }
        ratingAverage={
          selectedProfessional
            ? reviewsByProfessional[selectedProfessional.id]?.average ?? null
            : null
        }
        ratingCount={
          selectedProfessional
            ? reviewsByProfessional[selectedProfessional.id]?.count || 0
            : 0
        }
        reviews={
          selectedProfessional
            ? reviewsByProfessional[selectedProfessional.id]?.all || []
            : []
        }
        toggling={
          !!selectedProfessional &&
          togglingProfessionalId === selectedProfessional.id
        }
        onEdit={(pro) => {
          handleEdit(pro);
        }}
        onManageSchedule={(professionalId) => {
          openScheduleDialog(professionalId);
        }}
        onToggleActive={(pro) => {
          handleToggleActiveClick(pro);
        }}
        onToggleReviewVisibility={(reviewId, currentlyHidden) => {
          if (!selectedProfessional) return;
          void toggleReviewVisibility(reviewId, selectedProfessional.id, currentlyHidden);
        }}
      />

    </DashboardLayout>
  );
}

