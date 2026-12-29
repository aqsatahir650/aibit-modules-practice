'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Calendar } from '@/components/ui/calendar';
import { api, asList } from '@/lib/api-client';
import { FORM_LIMITS, clampText, lettersNameError, emailError as emailLimitError, isValidEmailAddress, textLengthError } from '@/lib/form-limits';
import { CharCount } from '@/components/ui/char-count';

import { Plus, Clock, Search, X, ChevronLeft, ChevronRight, AlertCircle, MapPin } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { 
  Service, 
  Professional,
  AppointmentServices 
} from '@/lib/database.types';
import { format, addMinutes } from 'date-fns';
import { groupSlotsByTimeOfDay } from '@/lib/slot-intersection';
import {
  fetchServerAvailability,
  groupSlotsByPeriod,
  intersectSlotLists,
  slotsByProfessionalId,
} from '@/lib/server-availability';
import type { TaxCalculation } from '@/lib/tax-calculator';
import { useSalon } from '@/lib/salon-context';
import { useCurrency } from '@/lib/currency-context';
import { notifySalonDataChanged } from '@/hooks/useSalonLiveSync';
import PhoneInput from 'react-phone-number-input';
import type { CountryCode } from 'libphonenumber-js';
import { clampE164ToMaxNationalDigits, validateNationalPhoneLength } from '@/lib/phone-utils';
import { useDefaultPhoneCountry } from '@/hooks/useDefaultPhoneCountry';
import { LimitedPhoneInputField } from '@/components/phone/LimitedPhoneInputField';
import { CurrencyPhoneMismatchNotice } from '@/components/phone/CurrencyPhoneMismatchNotice';
import {
  parseBusinessHoursPayload,
  formatMinutesAsDuration,
  getDayOpenCapacity,
  parseLocalDate,
  formatLocalDate,
  type BusinessHoursByWeekday,
} from '@/lib/offer-booking-rules';
import 'react-phone-number-input/style.css';

function validateWalkinPhone(value: string): string | null {
  return validateNationalPhoneLength(value, { required: true });
}

type SegmentPlan = {
  service: Service;
  professional: Professional;
  professionalId: string;
  professionalName: string;
  startTime: string;
  endTime: string;
  duration: number;
  orderIndex: number;
  servicePrice: number;
};

function timeStringToMinutes(value: string): number {
  if (!value) return NaN;
  const [hour = '0', minute = '0'] = value.split(':');
  return Number(hour) * 60 + Number(minute);
}

function formatDisplayTime(time: string): string {
  try {
    return format(new Date(`2000-01-01T${time}`), 'h:mm a');
  } catch {
    return time;
  }
}

function normalizeCatalogSearch(value: string): string {
  return value.trim().toLowerCase();
}

function professionalMatchesQuery(professional: Professional, query: string): boolean {
  if (!query) return true;
  const role = String((professional as any).role || '').toLowerCase();
  return (
    professional.name.toLowerCase().includes(query) ||
    role.includes(query)
  );
}

function getServiceDurationMinutes(service: Service | undefined | null): number {
  return Math.max(1, Number((service as any)?.duration_minutes || 45));
}

function serviceMatchesQuery(service: Service, query: string): boolean {
  if (!query) return true;
  const description = String((service as any).description || '').toLowerCase();
  return (
    service.name.toLowerCase().includes(query) ||
    description.includes(query)
  );
}

const NEXT_AVAILABLE_COUNT = 4;
const NEXT_AVAILABLE_LOOKAHEAD_DAYS = 28;
const WEEKDAY_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

type SlotOption = { start: string; end: string; display: string };
type SlotGroups = {
  morning: SlotOption[];
  afternoon: SlotOption[];
  evening: SlotOption[];
};
type NextAvailableDateChip = {
  iso: string;
  day: number;
  weekday: string;
};

function addDaysIso(dateIso: string, days: number): string {
  const date = parseLocalDate(dateIso);
  if (!date) return dateIso;
  date.setDate(date.getDate() + days);
  return formatLocalDate(date);
}

function weekdayFromIso(dateIso: string): number {
  const date = parseLocalDate(dateIso);
  return date ? date.getDay() : new Date(`${dateIso}T12:00:00`).getDay();
}

function rangesOverlapMinutes(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  if ([aStart, aEnd, bStart, bEnd].some((n) => Number.isNaN(n))) return false;
  return aStart < bEnd && aEnd > bStart;
}

function getSelectedServiceBusyRanges(
  selectedServiceIds: string[],
  serviceStartTimeMap: Record<string, string>,
  servicesCatalog: Service[],
  excludeServiceId?: string | null
): Array<{ serviceId: string; start: number; end: number }> {
  return selectedServiceIds
    .filter((id) => id !== excludeServiceId)
    .map((id) => {
      const start = serviceStartTimeMap[id];
      if (!start) return null;
      const startMins = timeStringToMinutes(start);
      if (Number.isNaN(startMins)) return null;
      const duration = getServiceDurationMinutes(servicesCatalog.find((row) => row.id === id));
      return { serviceId: id, start: startMins, end: startMins + Math.max(duration, 1) };
    })
    .filter(Boolean) as Array<{ serviceId: string; start: number; end: number }>;
}

function intersectSlotStarts(sets: string[][]): string[] {
  if (sets.length === 0) return [];
  return sets.reduce((acc, next) => {
    const nextSet = new Set(next);
    return acc.filter((start) => nextSet.has(start));
  });
}

interface CreateAppointmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  services: Service[];
  serviceCategories: any[];
  professionals: Professional[];
  professionalSpecializations: any[];
  onSuccess?: () => void;
  preFilledData?: {
    appointment_date?: string;
    appointment_time?: string;
  };
}

export function CreateAppointmentDialog({
  open,
  onOpenChange,
  services: allServices,
  serviceCategories,
  professionals: allProfessionals,
  professionalSpecializations,
  onSuccess,
  preFilledData,
}: CreateAppointmentDialogProps) {
  const { toast } = useToast();
  const {
    salonId: selectedSalonId,
    viewingAll,
    isHQ,
    assignedSalonId,
    salons,
    selectedSalon,
  } = useSalon();
  const { convertFromUSD, formatCurrency } = useCurrency();
  const defaultPhoneCountry = useDefaultPhoneCountry();
  const hqSalonId = salons.find((s) => Boolean(s.is_hq))?.id || salons[0]?.id || null;
  const defaultBookingSalonId = selectedSalonId || assignedSalonId || hqSalonId || null;

  const [formData, setFormData] = useState({
    walkin_first_name: '',
    walkin_last_name: '',
    walkin_email: '',
    walkin_phone: '',
    selected_service_ids: [] as string[],
    serviceProfessionalMap: {} as { [serviceId: string]: string },
    /** Per-service starts when schedulingMode is per_service (By service). */
    serviceStartTimeMap: {} as { [serviceId: string]: string },
    appointment_date: format(new Date(), 'yyyy-MM-dd'),
    appointment_time: format(new Date(), 'HH:mm'),
    notes: '',
  });
  /** Together = continuous chain; By service = independent starts (gaps allowed). Offers stay Together. */
  const [schedulingMode, setSchedulingMode] = useState<'continuous' | 'per_service'>('continuous');
  /** Which selected service is being timed in By service mode. */
  const [slotFocusServiceId, setSlotFocusServiceId] = useState<string | null>(null);

  // Store individual professional slots for intersection calculation
  const [individualProfessionalSlots, setIndividualProfessionalSlots] = useState<{
    [professionalId: string]: Array<{ start: string; end: string; display: string }>;
  }>({});
  /** By-service mode: slots keyed by service id using that service's own duration. */
  const [perServiceSlotsByServiceId, setPerServiceSlotsByServiceId] = useState<{
    [serviceId: string]: SlotOption[];
  }>({});
  
  // Store intersected slots (common slots across all selected professionals)
  const [intersectedSlots, setIntersectedSlots] = useState<{
    morning: Array<{ start: string; end: string; display: string }>;
    afternoon: Array<{ start: string; end: string; display: string }>;
    evening: Array<{ start: string; end: string; display: string }>;
  }>({
    morning: [],
    afternoon: [],
    evening: [],
  });
  const [professionalSearch, setProfessionalSearch] = useState<{ [serviceId: string]: string }>({});
  const [focusedServiceId, setFocusedServiceId] = useState<string | null>(null);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [categorySortDirection, setCategorySortDirection] = useState<'asc' | 'desc'>('asc');
  const [catalogSearchQuery, setCatalogSearchQuery] = useState('');
  // Maps professionalId -> { nextSlot: 'HH:mm' | null, loading: bool }
  const [proAvailabilityMap, setProAvailabilityMap] = useState<{
    [proId: string]: { nextSlot: string | null; loading: boolean; offDay?: boolean; slotStarts?: string[] };
  }>({});
  const slotRefs = useRef<{ [key: string]: HTMLButtonElement | null }>({});
  const categoryTabsRef = useRef<HTMLDivElement>(null);
  const [canScrollCategoriesLeft, setCanScrollCategoriesLeft] = useState(false);
  const [canScrollCategoriesRight, setCanScrollCategoriesRight] = useState(false);
  const [salonId, setSalonId] = useState<string | null>(defaultBookingSalonId);
  const [salonBusinessHours, setSalonBusinessHours] = useState<BusinessHoursByWeekday>(() =>
    parseBusinessHoursPayload(null)
  );
  const [submitting, setSubmitting] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [walkinPhoneCountry, setWalkinPhoneCountry] = useState<CountryCode>('US');
  useEffect(() => {
    if (formData.walkin_phone.trim()) return;
    setWalkinPhoneCountry((prev) =>
      prev === defaultPhoneCountry ? prev : defaultPhoneCountry
    );
  }, [defaultPhoneCountry, formData.walkin_phone]);
  const [firstNameError, setFirstNameError] = useState<string | null>(null);
  const [lastNameError, setLastNameError] = useState<string | null>(null);
  const [nextAvailableDates, setNextAvailableDates] = useState<NextAvailableDateChip[]>([]);
  const [availableDateIsos, setAvailableDateIsos] = useState<string[]>([]);
  const [nextDatesLoading, setNextDatesLoading] = useState(false);
  const todayIso = format(new Date(), 'yyyy-MM-dd');
  const bookingSalonId = salonId || defaultBookingSalonId;
  const bookingSalon = salons.find((row) => row.id === bookingSalonId) || selectedSalon || null;
  const canChooseBookingBranch = Boolean(viewingAll && isHQ && salons.length > 1);
  const services = useMemo(() => {
    if (!bookingSalonId) return allServices;
    return allServices.filter((service: any) => !service.salon_id || service.salon_id === bookingSalonId);
  }, [allServices, bookingSalonId]);
  const professionals = useMemo(() => {
    if (!bookingSalonId) return allProfessionals;
    return allProfessionals.filter(
      (professional: any) => !professional.salon_id || professional.salon_id === bookingSalonId
    );
  }, [allProfessionals, bookingSalonId]);

  const categoryGroups = useMemo(() => {
    const groups = serviceCategories
      .map((cat: any) => ({
        id: cat.id as string,
        name: cat.name as string,
        services: services.filter((s: any) => s.category_id === cat.id),
      }))
      .filter((g) => g.services.length > 0);
    const uncategorized = services.filter((s: any) => !s.category_id);
    if (uncategorized.length > 0) {
      groups.push({ id: '__other__', name: 'Other', services: uncategorized });
    }
    return groups;
  }, [serviceCategories, services]);

  const proToCategoryMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    professionalSpecializations.forEach((row: any) => {
      if (!map.has(row.professional_id)) map.set(row.professional_id, new Set());
      if (row.category_id) map.get(row.professional_id)!.add(row.category_id);
    });
    return map;
  }, [professionalSpecializations]);

  const normalizedCatalogSearch = normalizeCatalogSearch(catalogSearchQuery);

  const catalogSearchState = useMemo(() => {
    if (!normalizedCatalogSearch) {
      return {
        isActive: false,
        matchingProIds: new Set<string>(),
        matchingServiceIds: new Set<string>(),
        proCategoryIds: new Set<string>(),
      };
    }

    const matchingProIds = new Set<string>();
    const matchingServiceIds = new Set<string>();
    const proCategoryIds = new Set<string>();

    professionals.forEach((professional) => {
      if (professionalMatchesQuery(professional, normalizedCatalogSearch)) {
        matchingProIds.add(professional.id);
      }
    });

    services.forEach((service) => {
      if (serviceMatchesQuery(service, normalizedCatalogSearch)) {
        matchingServiceIds.add(service.id);
      }
    });

    matchingProIds.forEach((professionalId) => {
      proToCategoryMap.get(professionalId)?.forEach((categoryId) => {
        proCategoryIds.add(categoryId);
      });
    });

    return {
      isActive: true,
      matchingProIds,
      matchingServiceIds,
      proCategoryIds,
    };
  }, [normalizedCatalogSearch, professionals, services, proToCategoryMap]);

  const filteredCategoryGroups = useMemo(() => {
    if (!catalogSearchState.isActive) return categoryGroups;

    return categoryGroups
      .map((group) => {
        const visibleServices = group.services.filter((service) => {
          if (catalogSearchState.matchingServiceIds.has(service.id)) return true;
          if (catalogSearchState.proCategoryIds.has(group.id)) return true;
          return false;
        });
        return { ...group, services: visibleServices };
      })
      .filter((group) => group.services.length > 0);
  }, [categoryGroups, catalogSearchState]);

  const sortedCategoryGroups = useMemo(() => {
    return [...filteredCategoryGroups].sort((a, b) => {
      const comparison = a.name.localeCompare(b.name);
      return categorySortDirection === 'asc' ? comparison : -comparison;
    });
  }, [filteredCategoryGroups, categorySortDirection]);

  const visibleActiveCategoryServices = useMemo(() => {
    if (!activeCategoryId) return [];
    return filteredCategoryGroups.find((g) => g.id === activeCategoryId)?.services ?? [];
  }, [filteredCategoryGroups, activeCategoryId]);

  const catalogMatchedProfessionals = useMemo(() => {
    if (!catalogSearchState.isActive || catalogSearchState.matchingProIds.size === 0) {
      return [];
    }
    return professionals.filter((professional) =>
      catalogSearchState.matchingProIds.has(professional.id)
    );
  }, [catalogSearchState, professionals]);

  function getProfessionalsForService(service: Service): Professional[] {
    const serviceCategoryId = (service as any).category_id;
    if (!serviceCategoryId) return professionals;
    return professionals.filter((p) => {
      const cats = proToCategoryMap.get(p.id);
      return cats && cats.has(serviceCategoryId);
    });
  }

  function getProfessionalsForFocusedService(
    service: Service,
    basePros: Professional[]
  ): Professional[] {
    let pros = basePros;
    const localQuery = normalizeCatalogSearch(professionalSearch[service.id] || '');

    if (catalogSearchState.isActive) {
      const serviceMatches = serviceMatchesQuery(service, normalizedCatalogSearch);
      const matchingProsInList = pros.filter((professional) =>
        catalogSearchState.matchingProIds.has(professional.id)
      );

      if (catalogSearchState.matchingProIds.size > 0) {
        if (serviceMatches) {
          pros =
            matchingProsInList.length > 0
              ? matchingProsInList
              : pros.filter((professional) =>
                  professionalMatchesQuery(professional, normalizedCatalogSearch)
                );
        } else {
          pros = matchingProsInList;
        }
      } else if (!serviceMatches) {
        pros = [];
      }
    }

    if (localQuery) {
      pros = pros.filter((professional) => professionalMatchesQuery(professional, localQuery));
    }

    return pros;
  }

  useEffect(() => {
    if (!open) {
      setCatalogSearchQuery('');
      return;
    }
    const groups = filteredCategoryGroups;
    if (groups.length === 0) {
      setActiveCategoryId(null);
      return;
    }
    setActiveCategoryId((prev) => {
      if (prev && groups.some((group) => group.id === prev)) return prev;
      return groups[0].id;
    });
  }, [open, filteredCategoryGroups]);

  useEffect(() => {
    if (!catalogSearchState.isActive) return;

    const visibleServices = filteredCategoryGroups.flatMap((group) => group.services);
    if (visibleServices.length === 0) {
      if (focusedServiceId) setFocusedServiceId(null);
      return;
    }

    const visibleServiceIds = new Set(visibleServices.map((service) => service.id));
    if (focusedServiceId && visibleServiceIds.has(focusedServiceId)) return;

    setFocusedServiceId(
      visibleActiveCategoryServices[0]?.id ?? visibleServices[0]?.id ?? null
    );
  }, [
    catalogSearchState.isActive,
    filteredCategoryGroups,
    visibleActiveCategoryServices,
    focusedServiceId,
  ]);

  function findFirstVisibleServiceForProfessional(professionalId: string): Service | null {
    const visibleServices = filteredCategoryGroups.flatMap((group) => group.services);
    return (
      visibleServices.find((service) => {
        const categoryId = (service as any).category_id;
        if (!categoryId) return true;
        return proToCategoryMap.get(professionalId)?.has(categoryId);
      }) ?? null
    );
  }

  function focusProfessionalForCatalogSearch(professional: Professional) {
    const targetService = findFirstVisibleServiceForProfessional(professional.id);
    if (!targetService) return;
    setFocusedServiceId(targetService.id);
  }

  const checkCategoryTabsScroll = () => {
    const el = categoryTabsRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollCategoriesLeft(scrollLeft > 1);
    setCanScrollCategoriesRight(scrollLeft < scrollWidth - clientWidth - 1);
  };

  const renderSortToggle = (
    direction: 'asc' | 'desc',
    onToggle: () => void,
    label = 'Sort'
  ) => (
    <div className="inline-flex gap-0.5 bg-slate-50 rounded-md p-0.5 border border-slate-200 shrink-0">
      <button
        type="button"
        onClick={onToggle}
        className="px-2 py-0.5 text-[10px] font-medium rounded transition bg-white text-slate-800 border border-slate-200 hover:bg-slate-100"
        aria-label={`${label}: ${direction === 'asc' ? 'A to Z' : 'Z to A'}`}
      >
        {direction === 'asc' ? 'A→Z' : 'Z→A'}
      </button>
      <button
        type="button"
        onClick={onToggle}
        className="px-1.5 py-0.5 text-[10px] font-medium rounded transition bg-white text-slate-800 border border-slate-200 hover:bg-slate-100"
        title="Toggle sort direction"
        aria-hidden="true"
      >
        {direction === 'asc' ? '↑' : '↓'}
      </button>
    </div>
  );

  useEffect(() => {
    checkCategoryTabsScroll();
    const el = categoryTabsRef.current;
    if (!el) return;
    el.addEventListener('scroll', checkCategoryTabsScroll, { passive: true });
    window.addEventListener('resize', checkCategoryTabsScroll);
    return () => {
      el.removeEventListener('scroll', checkCategoryTabsScroll);
      window.removeEventListener('resize', checkCategoryTabsScroll);
    };
  }, [open, sortedCategoryGroups, categorySortDirection]);

  const scrollCategoryTabs = (direction: 'left' | 'right') => {
    const el = categoryTabsRef.current;
    if (!el) return;
    const amount = Math.max(el.clientWidth * 0.6, 160);
    el.scrollBy({ left: direction === 'left' ? -amount : amount, behavior: 'smooth' });
  };

  useEffect(() => {
    if (open && preFilledData) {
      setFormData((prev) => ({
        ...prev,
        ...(preFilledData.appointment_date ? { appointment_date: preFilledData.appointment_date } : {}),
        ...(preFilledData.appointment_time && preFilledData.appointment_time !== '00:00'
          ? { appointment_time: preFilledData.appointment_time }
          : { appointment_time: '' }),
      }));
    }
  }, [open, preFilledData]);

  useEffect(() => {
    const hasProfessional = Object.values(formData.serviceProfessionalMap).length > 0;
    if (hasProfessional && formData.selected_service_ids.length > 0 && formData.appointment_date) {
      const cap = getDayOpenCapacity(salonBusinessHours, formData.appointment_date);
      const duration = formData.selected_service_ids.reduce((sum, id) => {
        return sum + getServiceDurationMinutes(services.find((row) => row.id === id));
      }, 0);
      if (cap.isClosed || duration > cap.availableMinutes) {
        setIndividualProfessionalSlots({});
        setPerServiceSlotsByServiceId({});
        setIntersectedSlots({ morning: [], afternoon: [], evening: [] });
        return;
      }
      generateAvailableSlots();
    }
  }, [formData.serviceProfessionalMap, formData.selected_service_ids, formData.appointment_date, salonBusinessHours, services]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const selectedServiceIds = formData.selected_service_ids;
    const professionalIds = Array.from(
      new Set(selectedServiceIds.map((id) => formData.serviceProfessionalMap[id]).filter(Boolean))
    );
    const allStaffAssigned =
      selectedServiceIds.length > 0 &&
      selectedServiceIds.every((id) => Boolean(formData.serviceProfessionalMap[id]));

    if (!allStaffAssigned || professionalIds.length === 0) {
      setNextAvailableDates([]);
      setAvailableDateIsos([]);
      setNextDatesLoading(false);
      return;
    }

    const totalDuration = selectedServiceIds.reduce((sum, id) => {
      return sum + getServiceDurationMinutes(services.find((row) => row.id === id));
    }, 0);

    let cancelled = false;

    async function loadNextAvailableDates() {
      setNextDatesLoading(true);
      try {
        const found: NextAvailableDateChip[] = [];
        const availableIsos: string[] = [];
        for (let i = 0; i < NEXT_AVAILABLE_LOOKAHEAD_DAYS; i++) {
          const dateIso = addDaysIso(todayIso, i);
          const cap = getDayOpenCapacity(salonBusinessHours, dateIso);
          if (cap.isClosed || totalDuration > cap.availableMinutes) continue;

          const rows = await fetchServerAvailability({
            date: dateIso,
            professionalIds,
            durationMinutes: totalDuration,
            salonId: bookingSalonId || selectedSalonId,
          });
          const byPro = slotsByProfessionalId(rows);
          const lists = professionalIds.map((id) => byPro[id] || []);
          const shared = intersectSlotLists(lists);
          if (shared.length === 0) continue;

          availableIsos.push(dateIso);
          if (found.length < NEXT_AVAILABLE_COUNT) {
            const date = parseLocalDate(dateIso);
            found.push({
              iso: dateIso,
              day: date ? date.getDate() : Number(dateIso.slice(8, 10)),
              weekday: WEEKDAY_SHORT[weekdayFromIso(dateIso)],
            });
          }
        }

        if (!cancelled) {
          setNextAvailableDates(found);
          setAvailableDateIsos(availableIsos);
        }
      } catch (error) {
        console.error('Error finding next available dates:', error);
        if (!cancelled) {
          setNextAvailableDates([]);
          setAvailableDateIsos([]);
        }
      } finally {
        if (!cancelled) setNextDatesLoading(false);
      }
    }

    loadNextAvailableDates();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    formData.selected_service_ids,
    formData.serviceProfessionalMap,
    services,
    salonBusinessHours,
    todayIso,
  ]);

  useEffect(() => {
    if (selectedSalonId) {
      setSalonId(selectedSalonId);
      return;
    }
    if (assignedSalonId) {
      setSalonId(assignedSalonId);
      return;
    }
    setSalonId((prev) => prev || defaultBookingSalonId);
  }, [selectedSalonId, assignedSalonId, defaultBookingSalonId]);

  useEffect(() => {
    if (!open) return;
    const id = bookingSalonId || selectedSalonId;
    if (!id) {
      setSalonBusinessHours(parseBusinessHoursPayload(null));
      return;
    }
    let cancelled = false;
    (async () => {
      const data = (await api.salon(id).catch(() => null)) as any;
      if (cancelled) return;
      setSalonBusinessHours(parseBusinessHoursPayload(data?.business_hours));
    })();
    return () => {
      cancelled = true;
    };
  }, [open, bookingSalonId, selectedSalonId]);

  // Fetch the next available slot for every professional that can serve any selected service
  useEffect(() => {
    if (formData.selected_service_ids.length === 0) {
      setProAvailabilityMap({});
      return;
    }

    // Collect all unique professionals that can serve at least one selected service
    const proToCats = new Map<string, Set<string>>();
    professionalSpecializations.forEach((row: any) => {
      if (!proToCats.has(row.professional_id)) proToCats.set(row.professional_id, new Set());
      if (row.category_id) proToCats.get(row.professional_id)!.add(row.category_id);
    });

    const relevantProIds = new Set<string>();
    // Map: proId -> shortest service duration among selected services they can handle
    const proDurationMap: { [proId: string]: number } = {};

    formData.selected_service_ids.forEach((serviceId) => {
      const svc = services.find((s: any) => s.id === serviceId);
      if (!svc) return;
      const catId = (svc as any).category_id;
      const duration = Number((svc as any).duration_minutes || 45);
      const matchingPros = catId
        ? professionals.filter((p) => { const cats = proToCats.get(p.id); return cats && cats.has(catId); })
        : professionals;
      matchingPros.forEach((p) => {
        relevantProIds.add(p.id);
        // Store minimum duration so the slot check is realistic
        if (!proDurationMap[p.id] || duration < proDurationMap[p.id]) {
          proDurationMap[p.id] = duration;
        }
      });
    });

    if (relevantProIds.size === 0) return;

    const proIds = Array.from(relevantProIds);
    const dateStr = formData.appointment_date;
    const selectedDuration = formData.selected_service_ids.reduce((sum, id) => {
      return sum + getServiceDurationMinutes(services.find((row) => row.id === id));
    }, 0);
    // Mark all as loading
    setProAvailabilityMap((prev) => {
      const next = { ...prev };
      proIds.forEach((id) => { next[id] = { nextSlot: null, loading: true }; });
      return next;
    });

    async function fetchAvailability() {
      try {
        const duration =
          selectedDuration > 0
            ? selectedDuration
            : Math.min(...Object.values(proDurationMap).filter((n) => n > 0), 45);
        const rows = await fetchServerAvailability({
          date: dateStr,
          professionalIds: proIds,
          durationMinutes: duration,
          salonId: bookingSalonId || selectedSalonId,
        });
        const byPro = slotsByProfessionalId(rows);
        const result: { [id: string]: { nextSlot: string | null; loading: boolean; offDay?: boolean; slotStarts?: string[] } } = {};
        for (const proId of proIds) {
          const row = rows.find((r) => String(r.professionalId) === String(proId));
          const slotStarts = byPro[proId] || [];
          result[proId] = {
            nextSlot: slotStarts[0] || null,
            loading: false,
            offDay: row ? row.open === false : slotStarts.length === 0,
            slotStarts,
          };
        }
        setProAvailabilityMap(result);
      } catch (err) {
        console.error('Error fetching professional availability:', err);
        const fallback: { [id: string]: { nextSlot: string | null; loading: boolean; offDay?: boolean; slotStarts?: string[] } } = {};
        proIds.forEach((id) => { fallback[id] = { nextSlot: null, loading: false, slotStarts: [] }; });
        setProAvailabilityMap(fallback);
      }
    }

    fetchAvailability();
  }, [formData.selected_service_ids, formData.appointment_date, professionalSpecializations, professionals, services]);

  const assignedProfessionalIds = useMemo(
    () =>
      Array.from(
        new Set(
          formData.selected_service_ids
            .map((id) => formData.serviceProfessionalMap[id])
            .filter(Boolean)
        )
      ),
    [formData.selected_service_ids, formData.serviceProfessionalMap]
  );

  const getProfessionalSlotStarts = (professionalId: string): string[] => {
    const generated = individualProfessionalSlots[professionalId];
    if (generated?.length) return generated.map((slot) => slot.start);
    return proAvailabilityMap[professionalId]?.slotStarts || [];
  };

  const blockingProfessionalIds = useMemo(() => {
    if (assignedProfessionalIds.length < 2) return [];
    const allStarts = assignedProfessionalIds.map(getProfessionalSlotStarts);
    if (intersectSlotStarts(allStarts).length > 0) return [];
    return assignedProfessionalIds.filter((id) => {
      const without = assignedProfessionalIds
        .filter((other) => other !== id)
        .map(getProfessionalSlotStarts);
      return intersectSlotStarts(without).length > 0;
    });
  }, [assignedProfessionalIds, individualProfessionalSlots, proAvailabilityMap]);

  const wouldShareTimeWithAssigned = (professionalId: string): boolean => {
    const others = assignedProfessionalIds.filter((id) => id !== professionalId);
    const mine = getProfessionalSlotStarts(professionalId);
    if (mine.length === 0) return false;
    if (others.length === 0) return true;
    const otherStarts = intersectSlotStarts(others.map(getProfessionalSlotStarts));
    if (otherStarts.length === 0) {
      return others.some((id) => {
        const pair = intersectSlotStarts([getProfessionalSlotStarts(id), mine]);
        return pair.length > 0;
      });
    }
    const mineSet = new Set(mine);
    return otherStarts.some((start) => mineSet.has(start));
  };

  const assignedOffStaff = useMemo(() => {
    const ids = Array.from(
      new Set(
        formData.selected_service_ids
          .map((id) => formData.serviceProfessionalMap[id])
          .filter(Boolean)
      )
    );
    return ids
      .filter((id) => {
        const avail = proAvailabilityMap[id];
        return Boolean(avail && !avail.loading && avail.offDay);
      })
      .map((id) => professionals.find((professional) => professional.id === id)?.name || 'A selected professional');
  }, [
    formData.selected_service_ids,
    formData.serviceProfessionalMap,
    proAvailabilityMap,
    professionals,
  ]);

  const availableSlotOptions = useMemo(() => {
    if (assignedOffStaff.length > 0) return [];
    return [...intersectedSlots.morning, ...intersectedSlots.afternoon, ...intersectedSlots.evening];
  }, [intersectedSlots, assignedOffStaff]);

  useEffect(() => {
    if (schedulingMode === 'per_service') return;
    if (!availableSlotOptions.length) {
      if (formData.appointment_time) {
        setFormData((prev) => ({ ...prev, appointment_time: '' }));
      }
      return;
    }

    // Only replace an invalid selection — do not auto-fill after intentional deselect
    if (
      formData.appointment_time &&
      !availableSlotOptions.some((slot) => slot.start === formData.appointment_time)
    ) {
      setFormData((prev) => ({
        ...prev,
        appointment_time: availableSlotOptions[0].start,
      }));
    }
  }, [availableSlotOptions, formData.appointment_time, schedulingMode]);

  useEffect(() => {
    if (schedulingMode !== 'per_service') return;
    const ids = formData.selected_service_ids;
    if (ids.length === 0) {
      setSlotFocusServiceId(null);
      return;
    }
    if (!slotFocusServiceId || !ids.includes(slotFocusServiceId)) {
      setSlotFocusServiceId(ids[0]);
    }
  }, [schedulingMode, formData.selected_service_ids, slotFocusServiceId]);

  const perServiceFocusSlots = useMemo(() => {
    if (schedulingMode !== 'per_service' || !slotFocusServiceId) {
      return { morning: [] as SlotOption[], afternoon: [] as SlotOption[], evening: [] as SlotOption[] };
    }
    const focusDuration = getServiceDurationMinutes(
      services.find((row) => row.id === slotFocusServiceId)
    );
    const raw = perServiceSlotsByServiceId[slotFocusServiceId] || [];

    // Customer cannot take two services at once — hide overlaps with ANY other timed service
    const blockedRanges = getSelectedServiceBusyRanges(
      formData.selected_service_ids,
      formData.serviceStartTimeMap,
      services,
      slotFocusServiceId
    );

    const filteredRaw = raw.filter((slot) => {
      const startMins = timeStringToMinutes(slot.start);
      if (Number.isNaN(startMins)) return false;
      const endMins = startMins + Math.max(focusDuration, 1);
      return !blockedRanges.some((range) =>
        rangesOverlapMinutes(startMins, endMins, range.start, range.end)
      );
    });

    return filterSlotsByCurrentTime(
      groupSlotsByTimeOfDay(filteredRaw),
      formData.appointment_date
    );
  }, [
    schedulingMode,
    slotFocusServiceId,
    formData.serviceStartTimeMap,
    formData.selected_service_ids,
    formData.appointment_date,
    perServiceSlotsByServiceId,
    services,
  ]);

  // Clear By-service picks that overlap each other (first selected service wins)
  useEffect(() => {
    if (schedulingMode !== 'per_service') return;
    setFormData((prev) => {
      const nextMap = { ...prev.serviceStartTimeMap };
      let changed = false;
      const kept: Array<{ start: number; end: number }> = [];

      prev.selected_service_ids.forEach((id) => {
        const start = nextMap[id];
        if (!start) return;
        const startMins = timeStringToMinutes(start);
        const duration = getServiceDurationMinutes(services.find((row) => row.id === id));
        if (Number.isNaN(startMins)) {
          delete nextMap[id];
          changed = true;
          return;
        }
        const endMins = startMins + Math.max(duration, 1);
        if (kept.some((row) => rangesOverlapMinutes(startMins, endMins, row.start, row.end))) {
          delete nextMap[id];
          changed = true;
          return;
        }
        kept.push({ start: startMins, end: endMins });
      });

      if (!changed) return prev;
      const earliest =
        prev.selected_service_ids.map((id) => nextMap[id]).filter(Boolean).sort()[0] || '';
      return {
        ...prev,
        serviceStartTimeMap: nextMap,
        appointment_time: earliest,
      };
    });
  }, [schedulingMode, formData.selected_service_ids, formData.serviceStartTimeMap, services]);

  const hasSelectedServices = formData.selected_service_ids.length > 0;
  const selectedServicesDuration = useMemo(
    () =>
      formData.selected_service_ids.reduce((sum, id) => {
        const service = services.find((row) => row.id === id);
        return sum + getServiceDurationMinutes(service);
      }, 0),
    [formData.selected_service_ids, services]
  );
  const dayCapacity = useMemo(
    () => getDayOpenCapacity(salonBusinessHours, formData.appointment_date),
    [salonBusinessHours, formData.appointment_date]
  );
  const exceedsDayHours =
    hasSelectedServices && (dayCapacity.isClosed || selectedServicesDuration > dayCapacity.availableMinutes);
  const overflowMinutes = Math.max(0, selectedServicesDuration - dayCapacity.availableMinutes);

  function serviceExceedsDayHours(serviceId: string): boolean {
    if (formData.selected_service_ids.includes(serviceId)) return false;
    if (dayCapacity.isClosed) return true;
    return selectedServicesDuration + getServiceDurationMinutes(services.find((row) => row.id === serviceId)) >
      dayCapacity.availableMinutes;
  }

  function explainDayHoursBlock(service?: Service | null): { title: string; description: string } {
    if (dayCapacity.isClosed) {
      return {
        title: `${dayCapacity.label} is closed`,
        description: 'Pick a day the salon is open before adding services.',
      };
    }
    const extra = getServiceDurationMinutes(service);
    const overBy = Math.max(0, selectedServicesDuration + extra - dayCapacity.availableMinutes);
    return {
      title: `Only ${formatMinutesAsDuration(dayCapacity.availableMinutes)} on ${dayCapacity.label}`,
      description: `${dayCapacity.label} is open ${dayCapacity.rangeLabel} (${formatMinutesAsDuration(dayCapacity.availableMinutes)}). This service needs ${formatMinutesAsDuration(extra)} more. Remove ${formatMinutesAsDuration(overBy)} to add it.`,
    };
  }

  const hasAllProfessionals =
    hasSelectedServices && formData.selected_service_ids.every((id) => Boolean(formData.serviceProfessionalMap[id]));
  const hasRequiredContact =
    Boolean(formData.walkin_first_name.trim()) &&
    Boolean(formData.walkin_last_name.trim());
  
  // Validate email and phone for walk-in appointments
  const walkinEmail = formData.walkin_email.trim();
  const walkinPhone = formData.walkin_phone.trim();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const hasValidEmail = Boolean(walkinEmail) && emailRegex.test(walkinEmail);
  const hasValidPhone = !validateWalkinPhone(walkinPhone);
  const hasValidContactInfo = hasValidEmail && hasValidPhone;
  
  const hasAvailableSlots = availableSlotOptions.length > 0;
  const isPerServiceMode =
    schedulingMode === 'per_service' && formData.selected_service_ids.length > 1;
  const hasAllPerServiceTimes =
    !isPerServiceMode ||
    formData.selected_service_ids.every((id) => Boolean(formData.serviceStartTimeMap[id]));
  const isTimeSelectionValid = isPerServiceMode
    ? hasAllPerServiceTimes
    : Boolean(formData.appointment_time) &&
      availableSlotOptions.some((slot) => slot.start === formData.appointment_time);
  const primaryTimeForFutureCheck = isPerServiceMode
    ? formData.selected_service_ids
        .map((id) => formData.serviceStartTimeMap[id])
        .filter(Boolean)
        .sort()[0] || ''
    : formData.appointment_time;
  const isFutureDateTimeSelected =
    Boolean(primaryTimeForFutureCheck) &&
    isDateTimeInFuture(formData.appointment_date, primaryTimeForFutureCheck);
  const canSubmit =
    hasSelectedServices &&
    hasAllProfessionals &&
    hasRequiredContact &&
    hasValidContactInfo &&
    isTimeSelectionValid &&
    isFutureDateTimeSelected &&
    (isPerServiceMode || hasAvailableSlots) &&
    !exceedsDayHours;

  useEffect(() => {
    if (formData.appointment_date !== todayIso) {
      return;
    }
    const interval = setInterval(() => {
      setIntersectedSlots((prev) => filterSlotsByCurrentTime(prev, formData.appointment_date));
    }, 60000);
    return () => clearInterval(interval);
  }, [formData.appointment_date, todayIso]);

  const onDateChange = (value: string) => {
    if (!value) return;
    if (value < todayIso) {
      toast({
        title: 'Invalid date',
        description: 'Please choose today or a future date.',
        variant: 'destructive',
      });
      setFormData((prev) => ({
        ...prev,
        appointment_date: todayIso,
        appointment_time: '',
      }));
      return;
    }

    const nextCapacity = getDayOpenCapacity(salonBusinessHours, value);
    const selectedMins = formData.selected_service_ids.reduce((sum, id) => {
      return sum + getServiceDurationMinutes(services.find((row) => row.id === id));
    }, 0);

    if (nextCapacity.isClosed) {
      toast({
        title: `${nextCapacity.label} is closed`,
        description: 'Choose a day the salon is open. Selected services stay until you change the date.',
        variant: 'destructive',
      });
    } else if (selectedMins > nextCapacity.availableMinutes) {
      toast({
        title: `${nextCapacity.label} is only open ${formatMinutesAsDuration(nextCapacity.availableMinutes)}`,
        description: `Your services total ${formatMinutesAsDuration(selectedMins)}. Remove at least ${formatMinutesAsDuration(selectedMins - nextCapacity.availableMinutes)} to book this day.`,
        variant: 'destructive',
      });
    }

    setFormData((prev) => ({
      ...prev,
      appointment_date: value,
      appointment_time: '',
    }));
  };

  function handleBookingSalonChange(nextId: string) {
    if (!nextId || nextId === salonId) return;
    const nextServiceIds = formData.selected_service_ids.filter((id) => {
      const service = allServices.find((row: any) => row.id === id) as any;
      return service && (!service.salon_id || service.salon_id === nextId);
    });
    const nextMap: { [serviceId: string]: string } = {};
    nextServiceIds.forEach((serviceId) => {
      const professionalId = formData.serviceProfessionalMap[serviceId];
      if (!professionalId) return;
      const professional = allProfessionals.find((row: any) => row.id === professionalId) as any;
      if (!professional || (professional.salon_id && professional.salon_id !== nextId)) return;
      nextMap[serviceId] = professionalId;
    });
    const droppedCount = formData.selected_service_ids.length - nextServiceIds.length;
    setSalonId(nextId);
    setFormData((prev) => ({
      ...prev,
      selected_service_ids: nextServiceIds,
      serviceProfessionalMap: nextMap,
      appointment_time: '',
    }));
    if (droppedCount > 0) {
      toast({
        title: 'Branch changed',
        description: `${droppedCount} service${droppedCount === 1 ? '' : 's'} from the previous branch were removed.`,
      });
    }
  }

  function removeSelectedService(serviceId: string) {
    setFormData((prev) => {
      const nextMap = { ...prev.serviceProfessionalMap };
      delete nextMap[serviceId];
      const nextStarts = { ...prev.serviceStartTimeMap };
      delete nextStarts[serviceId];
      const remainingIds = prev.selected_service_ids.filter((id) => id !== serviceId);
      const earliest =
        remainingIds.map((id) => nextStarts[id]).filter(Boolean).sort()[0] || '';
      return {
        ...prev,
        selected_service_ids: remainingIds,
        serviceProfessionalMap: nextMap,
        serviceStartTimeMap: nextStarts,
        appointment_time: schedulingMode === 'per_service' ? earliest : '',
      };
    });
    setFocusedServiceId((prev) => (prev === serviceId ? null : prev));
    setSlotFocusServiceId((prev) => (prev === serviceId ? null : prev));
    setProfessionalSearch((prev) => {
      if (!(serviceId in prev)) return prev;
      const next = { ...prev };
      delete next[serviceId];
      return next;
    });
  }

  function buildSegmentPlans(orderedServices: Service[]): SegmentPlan[] {
    const plans: SegmentPlan[] = [];
    const isPerService =
      schedulingMode === 'per_service' && orderedServices.length > 1;

    if (isPerService) {
      orderedServices.forEach((service, index) => {
        const professionalId = formData.serviceProfessionalMap[service.id];
        if (!professionalId) {
          throw new Error('Select a professional for each service.');
        }
        const professional = professionals.find((p) => p.id === professionalId);
        if (!professional) {
          throw new Error('Selected professional could not be found.');
        }
        const startHm = formData.serviceStartTimeMap[service.id];
        if (!startHm) {
          throw new Error(`Select a start time for ${service.name}.`);
        }
        const duration = Number((service as any).duration_minutes || 45);
        const segmentStart = new Date(`${formData.appointment_date}T${startHm}`);
        const segmentEnd = addMinutes(segmentStart, duration);
        plans.push({
          service,
          professional,
          professionalId,
          professionalName: professional.name,
          startTime: format(segmentStart, 'HH:mm:ss'),
          endTime: format(segmentEnd, 'HH:mm:ss'),
          duration,
          orderIndex: index,
          servicePrice: Number((service as any).price_from || 0),
        });
      });

      // Customer cannot have overlapping service windows
      for (let i = 0; i < plans.length; i++) {
        for (let j = i + 1; j < plans.length; j++) {
          const aStart = timeStringToMinutes(plans[i].startTime);
          const aEnd = timeStringToMinutes(plans[i].endTime);
          const bStart = timeStringToMinutes(plans[j].startTime);
          const bEnd = timeStringToMinutes(plans[j].endTime);
          if (rangesOverlapMinutes(aStart, aEnd, bStart, bEnd)) {
            throw new Error(
              `"${plans[i].service.name}" (${formatDisplayTime(plans[i].startTime)}–${formatDisplayTime(plans[i].endTime)}) overlaps "${plans[j].service.name}" (${formatDisplayTime(plans[j].startTime)}–${formatDisplayTime(plans[j].endTime)}). Pick non-overlapping times.`
            );
          }
        }
      }

      // Same professional cannot have overlapping segments either (extra safety)
      for (let i = 0; i < plans.length; i++) {
        for (let j = i + 1; j < plans.length; j++) {
          if (plans[i].professionalId !== plans[j].professionalId) continue;
          const aStart = timeStringToMinutes(plans[i].startTime);
          const aEnd = timeStringToMinutes(plans[i].endTime);
          const bStart = timeStringToMinutes(plans[j].startTime);
          const bEnd = timeStringToMinutes(plans[j].endTime);
          if (rangesOverlapMinutes(aStart, aEnd, bStart, bEnd)) {
            throw new Error(
              `${plans[i].professionalName} is already booked for overlapping services. Adjust the times.`
            );
          }
        }
      }

      return plans;
    }

    let cursor = new Date(`${formData.appointment_date}T${formData.appointment_time}`);

    orderedServices.forEach((service, index) => {
      const professionalId = formData.serviceProfessionalMap[service.id];
      if (!professionalId) {
        throw new Error('Select a professional for each service.');
      }
      const professional = professionals.find((p) => p.id === professionalId);
      if (!professional) {
        throw new Error('Selected professional could not be found.');
      }

      const duration = Number((service as any).duration_minutes || 45);
      const segmentStart = new Date(cursor);
      const segmentEnd = addMinutes(cursor, duration);

      plans.push({
        service,
        professional,
        professionalId,
        professionalName: professional.name,
        startTime: format(segmentStart, 'HH:mm:ss'),
        endTime: format(segmentEnd, 'HH:mm:ss'),
        duration,
        orderIndex: index,
        servicePrice: Number((service as any).price_from || 0),
      });

      cursor = segmentEnd;
    });

    return plans;
  }

  async function ensureSegmentsAvailability(plans: SegmentPlan[], appointmentDate: string) {
    if (plans.length === 0) return;

    // Authoritative check: each segment start must appear in server availability for that pro/duration
    for (const plan of plans) {
      const rows = await fetchServerAvailability({
        date: appointmentDate,
        professionalIds: [plan.professionalId],
        durationMinutes: plan.duration,
        salonId: bookingSalonId || selectedSalonId,
      });
      const starts = slotsByProfessionalId(rows)[plan.professionalId] || [];
      const want = String(plan.startTime || '').slice(0, 5);
      const open = rows.find((r) => String(r.professionalId) === String(plan.professionalId));
      if (open && open.open === false) {
        throw new Error(`${plan.professionalName} is not available on the selected day.`);
      }
      if (!starts.includes(want)) {
        throw new Error(
          `${plan.professionalName} is not free at ${formatDisplayTime(plan.startTime)} for this service.`
        );
      }
    }
  }

  async function generateAvailableSlots() {
    const selectedServices = services.filter((s: any) => formData.selected_service_ids.includes(s.id));
    if (selectedServices.length === 0) {
      setIndividualProfessionalSlots({});
      setPerServiceSlotsByServiceId({});
      setIntersectedSlots({ morning: [], afternoon: [], evening: [] });
      return;
    }

    try {
      const allProfessionalIds = Array.from(
        new Set(
          formData.selected_service_ids
            .map((id) => formData.serviceProfessionalMap[id])
            .filter(Boolean)
        )
      );
      if (allProfessionalIds.length === 0) {
        setIndividualProfessionalSlots({});
        setPerServiceSlotsByServiceId({});
        setIntersectedSlots({ morning: [], afternoon: [], evening: [] });
        return;
      }

      const selectedDateStr = formData.appointment_date;
      const totalDuration = selectedServices.reduce(
        (sum, service) => sum + getServiceDurationMinutes(service),
        0
      );

      const rows = await fetchServerAvailability({
        date: selectedDateStr,
        professionalIds: allProfessionalIds,
        durationMinutes: totalDuration,
        salonId: bookingSalonId || selectedSalonId,
      });
      const byPro = slotsByProfessionalId(rows);

      const individualSlots: { [proId: string]: SlotOption[] } = {};
      allProfessionalIds.forEach((proId) => {
        const starts = byPro[proId] || [];
        individualSlots[proId] = starts.map((start) => {
          const endMin = timeStringToMinutes(start) + totalDuration;
          const end = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
          return { start, end, display: formatDisplayTime(start) };
        });
      });

      const lists = allProfessionalIds.map((id) => (byPro[id] || []).slice());
      const shared = intersectSlotLists(lists);
      const grouped = groupSlotsByPeriod(shared);
      const toOptions = (starts: string[]): SlotOption[] =>
        starts.map((start) => {
          const endMin = timeStringToMinutes(start) + totalDuration;
          const end = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
          return { start, end, display: formatDisplayTime(start) };
        });

      setIndividualProfessionalSlots(individualSlots);
      setIntersectedSlots({
        morning: toOptions(grouped.morning),
        afternoon: toOptions(grouped.afternoon),
        evening: toOptions(grouped.evening),
      });

      const byService: Record<string, SlotOption[]> = {};
      await Promise.all(
        formData.selected_service_ids.map(async (serviceId) => {
          const service = services.find((row) => row.id === serviceId);
          const professionalId = formData.serviceProfessionalMap[serviceId];
          if (!service || !professionalId) {
            byService[serviceId] = [];
            return;
          }
          const duration = getServiceDurationMinutes(service);
          const serviceRows = await fetchServerAvailability({
            date: selectedDateStr,
            professionalIds: [professionalId],
            durationMinutes: duration,
            salonId: bookingSalonId || selectedSalonId,
          });
          const starts = slotsByProfessionalId(serviceRows)[professionalId] || [];
          byService[serviceId] = starts.map((start) => {
            const endMin = timeStringToMinutes(start) + duration;
            const end = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
            return { start, end, display: formatDisplayTime(start) };
          });
        })
      );
      setPerServiceSlotsByServiceId(byService);
    } catch (error: any) {
      console.error('Error generating slots:', error);
      setIndividualProfessionalSlots({});
      setPerServiceSlotsByServiceId({});
      setIntersectedSlots({ morning: [], afternoon: [], evening: [] });
    }
  }


async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const createSalonId = bookingSalonId;
    if (!createSalonId) {
      toast({
        title: 'No branch available',
        description: 'This admin account has no salon location to book against.',
        variant: 'destructive',
      });
      return;
    }

    if (dayCapacity.isClosed) {
      toast({
        title: `${dayCapacity.label} is closed`,
        description: 'Choose a day the salon is open.',
        variant: 'destructive',
      });
      return;
    }

    if (selectedServicesDuration > dayCapacity.availableMinutes) {
      toast({
        title: `Services exceed ${dayCapacity.label} hours`,
        description: `Remove at least ${formatMinutesAsDuration(overflowMinutes)} so the visit fits ${formatMinutesAsDuration(dayCapacity.availableMinutes)}.`,
        variant: 'destructive',
      });
      return;
    }

    try {
      setSubmitting(true);
      const walkinFirstName = formData.walkin_first_name.trim();
      const walkinLastName = formData.walkin_last_name.trim();
      const walkinEmail = formData.walkin_email.trim();
      const walkinPhone = formData.walkin_phone.trim();

      if (!walkinFirstName || !walkinLastName) {
        throw new Error('Provide walk-in customer first name and last name.');
      }

      // Validate first name doesn't contain numbers
      if (/[0-9]/.test(walkinFirstName)) {
        setFirstNameError('Please enter letters only (no numbers or special characters)');
        throw new Error('First name cannot contain numbers.');
      } else {
        setFirstNameError(null);
      }
      const firstNameLimitErr = lettersNameError(walkinFirstName, { required: true, ...FORM_LIMITS.personName, label: 'First name' });
      if (firstNameLimitErr) {
        setFirstNameError(firstNameLimitErr);
        throw new Error(firstNameLimitErr);
      }

      // Validate last name doesn't contain numbers
      if (/[0-9]/.test(walkinLastName)) {
        setLastNameError('Please enter letters only (no numbers or special characters)');
        throw new Error('Last name cannot contain numbers.');
      } else {
        setLastNameError(null);
      }
      const lastNameLimitErr = lettersNameError(walkinLastName, { required: true, ...FORM_LIMITS.personName, label: 'Last name' });
      if (lastNameLimitErr) {
        setLastNameError(lastNameLimitErr);
        throw new Error(lastNameLimitErr);
      }
      const notesLimitErr = textLengthError(formData.notes, { ...FORM_LIMITS.appointmentNotes, label: 'Notes' });
      if (notesLimitErr) {
        throw new Error(notesLimitErr);
      }

      // Require both email and phone
      if (!walkinEmail) {
        setEmailError('Email is required');
        throw new Error('Email is required.');
      }

      if (!walkinPhone) {
        setPhoneError('Phone number is required');
        throw new Error('Phone number is required.');
      }

      // Email validation
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(walkinEmail) || !isValidEmailAddress(walkinEmail)) {
        setEmailError(emailLimitError(walkinEmail, { required: true }) ?? 'Please enter a valid email address');
        throw new Error('Please enter a valid email address.');
      } else {
        setEmailError(null);
      }

      // Phone validation
      const nextPhoneError = validateWalkinPhone(walkinPhone);
      if (nextPhoneError) {
        setPhoneError(nextPhoneError);
        throw new Error(nextPhoneError);
      }
      setPhoneError(null);

    if (!hasSelectedServices) {
      throw new Error('Select at least one service.');
    }
    if (!hasAllProfessionals) {
      throw new Error('Assign a professional to every selected service.');
    }
    if (!hasAvailableSlots) {
      throw new Error('No available time slots for the selected date and professionals.');
    }
    if (!isTimeSelectionValid) {
      throw new Error('Please choose a valid available time slot.');
    }
    if (!isFutureDateTimeSelected) {
      throw new Error('Please choose a future time.');
    }

      const orderedServices = formData.selected_service_ids
        .map((serviceId) => services.find((s: any) => s.id === serviceId))
        .filter((s): s is Service => Boolean(s));

      if (orderedServices.length !== formData.selected_service_ids.length) {
        throw new Error('One or more selected services could not be found. Please refresh and try again.');
      }

      const segmentPlans = buildSegmentPlans(orderedServices);
      await ensureSegmentsAvailability(segmentPlans, formData.appointment_date);

      const subtotal = segmentPlans.reduce((sum, plan) => sum + plan.servicePrice, 0);
      const totalDuration = segmentPlans.reduce((sum, plan) => sum + plan.duration, 0);
      if (!createSalonId) {
        throw new Error('Salon information missing. Please configure your salon profile first.');
      }

      // Server quote is authoritative for tax/total (do not invent tax locally)
      const serviceIds = orderedServices.map((s) => s.id).filter(Boolean);
      const quote = (await api.quoteBooking({
        salonId: createSalonId,
        serviceIds,
      })) as {
        subtotal?: number;
        taxAmount?: number;
        taxPercent?: number;
        total?: number;
      };
      const taxCalculation: TaxCalculation = {
        subtotal: Number(quote?.subtotal ?? subtotal) || 0,
        taxAmount: Number(quote?.taxAmount) || 0,
        taxPercentage: Number(quote?.taxPercent) || 0,
        total: Number(quote?.total ?? subtotal) || 0,
        taxEnabled: Number(quote?.taxAmount) > 0.009,
      };
      const totalAmount = taxCalculation.total;
      
      const firstPlan = segmentPlans[0];
      if (!firstPlan) {
        throw new Error('Unable to determine primary professional.');
      }
      const firstProfessional = firstPlan.professional;

      const servicesPayload: AppointmentServices[] = segmentPlans.map((plan) => ({
        service_id: plan.service.id,
        service_name: plan.service.name,
        price: plan.servicePrice,
        duration_minutes: plan.duration,
        professional_id: plan.professionalId,
        professional_name: plan.professionalName,
        scheduled_start_time: plan.startTime.slice(0, 5),
        scheduled_end_time: plan.endTime.slice(0, 5),
        scheduled_date: formData.appointment_date,
        selectedProfessional: {
          id: plan.professionalId,
          name: plan.professionalName,
          role: (plan.professional as any).role || 'Professional',
          image: (plan.professional as any).image_url || null,
          rating: (plan.professional as any).rating || 0,
          specializations: [],
        },
      }));

      // Prepare appointment data according to actual schema
      const professionalData = {
        primary: {
          id: firstPlan.professionalId,
          name: firstPlan.professionalName,
          role: (firstPlan.professional as any).role || 'Professional',
          image: (firstPlan.professional as any).image_url || null,
          rating: (firstPlan.professional as any).rating || null,
          specializations: [],
        },
        original: {
          id: firstPlan.professionalId,
          name: firstPlan.professionalName,
          role: (firstPlan.professional as any).role || 'Professional',
          image: (firstPlan.professional as any).image_url || null,
          rating: (firstPlan.professional as any).rating || null,
          specializations: [],
        },
        professionals: segmentPlans.map((plan) => ({
          id: plan.professionalId,
          name: plan.professionalName,
          role: (plan.professional as any).role || 'Professional',
          image: (plan.professional as any).image_url || null,
          rating: (plan.professional as any).rating || null,
          specializations: [],
        })),
        professionalIds: segmentPlans.map((plan) => plan.professionalId),
        // Store tax information in professional_data metadata
        tax_info: taxCalculation.taxEnabled
          ? {
              subtotal: subtotal,
              tax_percentage: taxCalculation.taxPercentage,
              tax_amount: taxCalculation.taxAmount,
              total: totalAmount,
            }
          : null,
      };

      const earliestStart = segmentPlans.reduce((min, plan) => {
        const mins = timeStringToMinutes(plan.startTime);
        return Number.isNaN(mins) ? min : Math.min(min, mins);
      }, timeStringToMinutes(segmentPlans[0].startTime));
      const latestEnd = segmentPlans.reduce((max, plan) => {
        const mins = timeStringToMinutes(plan.endTime);
        return Number.isNaN(mins) ? max : Math.max(max, mins);
      }, timeStringToMinutes(segmentPlans[0].endTime));
      const parentStart =
        Number.isNaN(earliestStart)
          ? formData.appointment_time
          : `${String(Math.floor(earliestStart / 60)).padStart(2, '0')}:${String(earliestStart % 60).padStart(2, '0')}`;
      const parentEnd =
        Number.isNaN(latestEnd)
          ? null
          : `${String(Math.floor(latestEnd / 60)).padStart(2, '0')}:${String(latestEnd % 60).padStart(2, '0')}:00`;

      const appointmentData: any = {
        user_id: null,
        profile_id: null,
        professional_id: firstProfessional.id,
        salon_id: createSalonId,
        appointment_date: formData.appointment_date,
        start_time: parentStart,
        appointment_time: parentStart,
        end_time: parentEnd,
        total_amount: totalAmount,
        duration_minutes: totalDuration,
        services: servicesPayload as any,
        professional_data: professionalData,
        status: 'confirmed' as const,
        payment_status: 'unpaid' as const,
        payment_method: 'cash' as const,
      };

      const walkinContact = {
        first_name: walkinFirstName,
        last_name: walkinLastName,
        email: walkinEmail || null,
        phone: walkinPhone || null,
      };
      const contactParts = [
        `Walk-in Customer: ${walkinFirstName} ${walkinLastName}`,
        walkinEmail ? `Email: ${walkinEmail}` : null,
        walkinPhone ? `Phone: ${walkinPhone}` : null,
      ].filter(Boolean);
      const walkinInfo = contactParts.join(' | ');
      appointmentData.walkin_contact = walkinContact;
      appointmentData.notes = formData.notes 
        ? `${walkinInfo} | ${formData.notes}`
        : walkinInfo;

      // Server assigns reference_id / appointment_number on create
      // Insert the appointment
      const insertedAppointment = (await api.createAppointment({
        salonId: createSalonId,
        appointmentDate: formData.appointment_date,
        startTime: parentStart,
        services: (Array.isArray(servicesPayload) ? servicesPayload : []).map((svc: any) => ({
          id: svc.id || svc.service_id,
          name: svc.name || svc.service_name || 'Service',
          duration_minutes: Number(svc.duration_minutes || svc.durationMinutes || 0),
          price: Number(svc.price || svc.price_from || 0),
          professional_id: svc.professional_id || svc.professionalId,
        })),
        professionalId: firstProfessional.id,
        paymentMethod: 'cash',
        notes: appointmentData.notes,
        walkinContact,
        totalAmount,
        bookingSource: 'admin',
      }, createSalonId)) as any;
      const error = insertedAppointment ? null : new Error('Failed to create appointment');
      if (error) throw error;

      const segments = segmentPlans.map((plan) => ({
        appointment_id: insertedAppointment.id,
        professional_id: plan.professionalId,
        start_time: plan.startTime,
        end_time: plan.endTime,
        duration_minutes: plan.duration,
      }));

      if (segments.length > 0) {
        const segmentsError = null;
        if (segmentsError) {
          throw segmentsError;
        }
      }

      toast({ title: 'Success', description: 'Appointment created successfully' });
      resetForm();
      onOpenChange(false);
      notifySalonDataChanged();
      if (onSuccess) onSuccess();
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    setFormData({
      walkin_first_name: '',
      walkin_last_name: '',
      walkin_email: '',
      walkin_phone: '',
      selected_service_ids: [],
      serviceProfessionalMap: {},
      serviceStartTimeMap: {},
      appointment_date: format(new Date(), 'yyyy-MM-dd'),
      appointment_time: format(new Date(), 'HH:mm'),
      notes: '',
    });
    setSchedulingMode('continuous');
    setSlotFocusServiceId(null);
    setIndividualProfessionalSlots({});
    setPerServiceSlotsByServiceId({});
    setIntersectedSlots({ morning: [], afternoon: [], evening: [] });
    setProfessionalSearch({});
    setFocusedServiceId(null);
    setActiveCategoryId(null);
    setCatalogSearchQuery('');
    setEmailError(null);
  setPhoneError(null);
    setWalkinPhoneCountry(defaultPhoneCountry);
    setFirstNameError(null);
    setLastNameError(null);
    setNextAvailableDates([]);
    setAvailableDateIsos([]);
    setNextDatesLoading(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <DialogTrigger asChild>
        <Button size="sm" className="text-xs">
          <Plus className="h-3 w-3 mr-1.5 sm:mr-2" />
          <span className="hidden sm:inline">New Appointment</span>
          <span className="sm:hidden">New</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-5xl max-h-[92vh] min-h-0 w-[calc(100vw-2rem)] sm:w-full flex flex-col gap-0 overflow-hidden p-0">
        <div className="shrink-0 px-4 sm:px-5 pt-4 sm:pt-5 pb-2 sm:pb-3">
          <DialogHeader className="space-y-0">
            <DialogTitle className="text-lg sm:text-xl font-semibold break-words pr-8">
              Create New Appointment
            </DialogTitle>
            <DialogDescription className="text-[10px] sm:text-xs text-slate-500 pt-0.5">
              Walk-in customer details
              {bookingSalon?.name ? ` · ${bookingSalon.name}` : ''}
            </DialogDescription>
          </DialogHeader>
        </div>
        <form
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col min-w-0 overflow-hidden"
        >
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-5 pb-3 space-y-3 sm:space-y-4">
          {canChooseBookingBranch ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                <Label className="text-xs font-medium">Branch</Label>
                <span className="text-[10px] text-slate-400 shrink-0">Required</span>
              </div>
              <Select value={bookingSalonId || undefined} onValueChange={handleBookingSalonChange}>
                <SelectTrigger className="h-9 text-sm">
                  <MapPin className="h-3.5 w-3.5 mr-1.5 text-slate-400" />
                  <SelectValue placeholder="Choose a branch…" />
                </SelectTrigger>
                <SelectContent>
                  {salons.map((salon) => (
                    <SelectItem key={salon.id} value={salon.id} className="text-sm">
                      {salon.name}
                      {Boolean(salon.is_hq || (hqSalonId && salon.id === hqSalonId)) ? ' · HQ' : ''}
                      {salon.city ? ` · ${salon.city}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-slate-500 leading-snug">
                Sidebar is on All branches. This visit will be created at the location above.
              </p>
            </div>
          ) : isHQ && bookingSalon?.name ? (
            <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2">
              <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <p className="text-[11px] text-slate-600">
                Booking at <span className="font-medium text-slate-800">{bookingSalon.name}</span>
                {bookingSalonId === hqSalonId ? ' · HQ' : ''}
              </p>
            </div>
          ) : null}

          {/* Walk-in customer details */}
          <div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-2 sm:gap-x-3 gap-y-1 min-w-0">
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label className="text-xs font-medium">First name</Label>
                  <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                </div>
                <Input
                  placeholder="First name"
                  value={formData.walkin_first_name}
                  maxLength={FORM_LIMITS.personName.max}
                  onChange={(e) => {
                    const raw = e.target.value;
                    // Remove numbers and special characters, allow only letters, spaces, hyphens, and apostrophes
                    const cleaned = clampText(raw.replace(/[^a-zA-Z\s\-']/g, ''), FORM_LIMITS.personName.max);
                    setFormData({ ...formData, walkin_first_name: cleaned });
                    
                    if (raw !== cleaned) {
                      setFirstNameError('Please enter letters only (no numbers or special characters)');
                    } else {
                      setFirstNameError(null);
                    }
                  }}
                  onBlur={() => {
                    const value = formData.walkin_first_name.trim();
                    const hasNumbers = /[0-9]/.test(value);
                    setFirstNameError(hasNumbers ? 'Please enter letters only (no numbers or special characters)' : null);
                  }}
                  required
                  className={
                    firstNameError
                      ? 'text-sm h-9 border-red-500 focus-visible:ring-red-500'
                      : 'text-sm h-9'
                  }
                  aria-invalid={!!firstNameError}
                />
                <p className="text-[11px] leading-tight text-red-600 min-h-[12px]">{firstNameError ?? ''}</p>
              </div>
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label className="text-xs font-medium">Last name</Label>
                  <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                </div>
                <Input
                  placeholder="Last name"
                  value={formData.walkin_last_name}
                  maxLength={FORM_LIMITS.personName.max}
                  onChange={(e) => {
                    const raw = e.target.value;
                    // Remove numbers and special characters, allow only letters, spaces, hyphens, and apostrophes
                    const cleaned = clampText(raw.replace(/[^a-zA-Z\s\-']/g, ''), FORM_LIMITS.personName.max);
                    setFormData({ ...formData, walkin_last_name: cleaned });
                    
                    if (raw !== cleaned) {
                      setLastNameError('Please enter letters only (no numbers or special characters)');
                    } else {
                      setLastNameError(null);
                    }
                  }}
                  onBlur={() => {
                    const value = formData.walkin_last_name.trim();
                    const hasNumbers = /[0-9]/.test(value);
                    setLastNameError(hasNumbers ? 'Please enter letters only (no numbers or special characters)' : null);
                  }}
                  required
                  className={
                    lastNameError
                      ? 'text-sm h-9 border-red-500 focus-visible:ring-red-500'
                      : 'text-sm h-9'
                  }
                  aria-invalid={!!lastNameError}
                />
                <p className="text-[11px] leading-tight text-red-600 min-h-[12px]">{lastNameError ?? ''}</p>
              </div>
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label className="text-xs font-medium">Email</Label>
                  <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                </div>
              <Input
                  placeholder="Email"
                type="email"
                value={formData.walkin_email}
                required
                maxLength={FORM_LIMITS.email.max}
                  onChange={(e) => {
                    const value = clampText(e.target.value, FORM_LIMITS.email.max);
                    setFormData({ ...formData, walkin_email: value });
                    // Clear error if field is filled
                    if (value.trim() && emailError === 'Email is required') {
                      setEmailError(null);
                    }
                    // Validate email format if provided
                    if (value.trim()) {
                      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                      setEmailError(!emailRegex.test(value) ? 'Please enter a valid email address' : null);
                    }
                  }}
                  onBlur={() => {
                    const value = formData.walkin_email.trim();
                    if (!value) {
                      setEmailError('Email is required');
                    } else {
                      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                      setEmailError(!emailRegex.test(value) ? 'Please enter a valid email address' : null);
                    }
                  }}
                  className={
                    emailError
                      ? 'text-sm h-9 border-red-500 focus-visible:ring-red-500'
                      : 'text-sm h-9'
                  }
                  aria-invalid={!!emailError}
                />
                <p className="text-[11px] leading-tight text-red-600 min-h-[12px]">{emailError ?? ''}</p>
              </div>
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label className="text-xs font-medium">Phone</Label>
                  <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                </div>
                <div
                  className={`create-appt-phone h-9 rounded-md border px-2 shadow-sm focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ${
                    phoneError ? 'border-red-500' : 'border-input'
                  }`}
                >
                  <PhoneInput
                    international
                    withCountryCallingCode
                    defaultCountry={walkinPhoneCountry}
                    value={formData.walkin_phone || undefined}
                    onCountryChange={(nextCountry) => {
                      if (!nextCountry) return;
                      setWalkinPhoneCountry(nextCountry);
                    }}
                    onChange={(value) => {
                      const next = clampE164ToMaxNationalDigits(value, walkinPhoneCountry);
                      setFormData({ ...formData, walkin_phone: next });
                      setPhoneError(next ? validateWalkinPhone(next) : null);
                    }}
                    onBlur={() => setPhoneError(validateWalkinPhone(formData.walkin_phone))}
                    inputComponent={LimitedPhoneInputField}
                    countrySelectProps={{
                      className: 'text-xs font-medium text-slate-700',
                    }}
                    numberInputProps={{
                      name: 'walkin_phone',
                      id: 'walkin_phone',
                      className: 'text-sm',
                      required: true,
                    }}
                  />
                </div>
                <p className="text-[11px] leading-tight text-red-600 min-h-[12px]">{phoneError ?? ''}</p>
                <CurrencyPhoneMismatchNotice
                  phone={formData.walkin_phone}
                  phoneCountry={walkinPhoneCountry}
                />
              </div>
            </div>
          </div>

          {/* ── Services + Professionals ── */}
          <div className="space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <Label className="text-xs font-semibold shrink-0">Services &amp; professionals</Label>
              <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
                <div className="relative w-52 sm:w-56 shrink-0">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400 pointer-events-none" />
                  <Input
                    type="text"
                    placeholder="Search service or professional"
                    value={catalogSearchQuery}
                    onChange={(e) => setCatalogSearchQuery(e.target.value)}
                    className="pl-7 pr-7 h-7 text-[10px] placeholder:text-[10px]"
                    aria-label="Search services or professionals"
                  />
                  {catalogSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setCatalogSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label="Clear search"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
                {filteredCategoryGroups.length > 1 &&
                  renderSortToggle(categorySortDirection, () =>
                    setCategorySortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc')),
                    'Category sort'
                  )}
                <span className="text-[10px] text-slate-400 shrink-0">Required</span>
              </div>
            </div>

            {catalogSearchState.isActive && filteredCategoryGroups.length === 0 && (
              <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                No services or professionals match &quot;{catalogSearchQuery.trim()}&quot;.
              </p>
            )}

            {/* Category tabs — chevron navigation, hidden scrollbar */}
            {filteredCategoryGroups.length > 0 && (
              <div className="flex items-center gap-1 min-w-0">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-7 w-7 flex-shrink-0"
                  onClick={() => scrollCategoryTabs('left')}
                  disabled={!canScrollCategoriesLeft}
                  aria-label="Scroll categories left"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>

                <div
                  ref={categoryTabsRef}
                  className="flex-1 min-w-0 overflow-x-auto scroll-smooth scrollbar-hide [&::-webkit-scrollbar]:hidden"
                  style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                >
                  <div className="flex gap-1.5 min-w-max px-0.5 py-0.5">
                    {sortedCategoryGroups.map((cat) => {
                      const isActive = activeCategoryId === cat.id;
                      const selectedInCat = (
                        categoryGroups.find((group) => group.id === cat.id)?.services ?? []
                      ).filter((service) => formData.selected_service_ids.includes(service.id)).length;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setActiveCategoryId(cat.id)}
                          className={`shrink-0 rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-wide transition-colors ${
                            isActive
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {cat.name}
                          {selectedInCat > 0 && (
                            <span
                              className={`ml-1.5 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full px-1 text-[9px] ${
                                isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {selectedInCat}
                            </span>
                          )}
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
                  onClick={() => scrollCategoryTabs('right')}
                  disabled={!canScrollCategoriesRight}
                  aria-label="Scroll categories right"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}

            {filteredCategoryGroups.length > 0 && (
            <div className="grid grid-cols-2 gap-0 rounded-md border border-slate-200 overflow-hidden min-h-[240px] min-w-0 max-w-full">
              {/* Services — single column for active category */}
              <div className="border-r border-slate-200 flex flex-col min-w-0">
                <div className="px-2 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Services</p>
                  {formData.selected_service_ids.length > 0 && (
                    <p className="text-[9px] font-normal normal-case tracking-normal text-slate-400">
                      × removes a service
                    </p>
                  )}
                </div>
                <div
                  className={`flex-1 overflow-y-auto overflow-x-hidden p-2 ${
                    visibleActiveCategoryServices.length > 1
                      ? 'grid grid-cols-2 gap-1.5 content-start auto-rows-min'
                      : 'space-y-1.5'
                  }`}
                >
                  {visibleActiveCategoryServices.length === 0 ? (
                    <p className="text-[11px] text-slate-400 text-center py-6 col-span-2">
                      {catalogSearchState.isActive
                        ? 'No matching services in this category'
                        : 'No services in this category'}
                    </p>
                  ) : (
                    visibleActiveCategoryServices.map((s, index) => {
                      const selected = formData.selected_service_ids.includes(s.id);
                      const isFocused = focusedServiceId === s.id;
                      const hasPro = Boolean(formData.serviceProfessionalMap[s.id]);
                      const wouldExceed = serviceExceedsDayHours(s.id);
                      const serviceCount = visibleActiveCategoryServices.length;
                      const isLastOddFullWidth =
                        serviceCount > 1 && serviceCount % 2 === 1 && index === serviceCount - 1;
                      return (
                        <div
                          key={s.id}
                          role="button"
                          tabIndex={0}
                          title={
                            wouldExceed
                              ? `${s.name} needs ${formatMinutesAsDuration(getServiceDurationMinutes(s))}, which would exceed ${dayCapacity.label} hours.`
                              : selected
                              ? 'Click to pick staff. Use × to remove.'
                              : undefined
                          }
                          className={`w-full text-left p-2.5 rounded-lg border text-[10px] flex flex-col gap-1 transition-all duration-150 cursor-pointer ${
                            isLastOddFullWidth ? 'col-span-2' : ''
                          } ${
                            selected && isFocused
                              ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white shadow-sm'
                              : selected
                              ? 'border-slate-800 bg-slate-800 text-white shadow-sm'
                              : wouldExceed
                              ? 'border-amber-200 bg-amber-50/70 text-slate-500'
                              : isFocused
                              ? 'border-[var(--admin-blue)]/40 bg-[var(--admin-blue-soft)] text-slate-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              event.currentTarget.click();
                            }
                          }}
                          onClick={() => {
                            if (!selected && wouldExceed) {
                              const copy = explainDayHoursBlock(s);
                              toast({ title: copy.title, description: copy.description, variant: 'destructive' });
                            }
                            setFocusedServiceId(s.id);
                          }}
                        >
                          <div className="min-w-0 w-full flex items-start justify-between gap-1.5">
                            <p
                              className={`font-semibold text-[11px] leading-tight line-clamp-2 ${
                                selected ? 'text-white' : 'text-slate-900'
                              }`}
                            >
                              {s.name}
                            </p>
                            <div className="flex items-center gap-1 shrink-0">
                              {hasPro ? (
                                <span
                                  className={`text-[10px] font-bold ${
                                    selected ? 'text-emerald-300' : 'text-emerald-600'
                                  }`}
                                >
                                  ✓
                                </span>
                              ) : selected ? (
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                              ) : null}
                              {selected && (
                                <button
                                  type="button"
                                  aria-label={`Remove ${s.name}`}
                                  title="Remove service"
                                  className={`h-4 w-4 rounded-full flex items-center justify-center ${
                                    selected && isFocused
                                      ? 'bg-white/20 text-white hover:bg-white/30'
                                      : 'bg-white/15 text-white hover:bg-white/25'
                                  }`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    removeSelectedService(s.id);
                                  }}
                                >
                                  <X className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-1.5 w-full">
                            <p
                              className={`text-[9px] ${
                                selected ? 'text-[var(--admin-blue-soft)]' : wouldExceed ? 'text-amber-700' : 'text-slate-400'
                              }`}
                            >
                              {s.duration_minutes || 45} mins
                              {wouldExceed ? ' · over day hours' : ''}
                            </p>
                            <span
                              className={`font-bold text-[10px] ${
                                selected ? 'text-white' : 'text-slate-600'
                              }`}
                            >
                              {formatCurrency(convertFromUSD(Number(s.price_from || 0)))}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Professionals — for focused / active service */}
              <div className="flex flex-col min-w-0">
                <div className="px-2 py-1.5 bg-slate-50 border-b border-slate-200">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Professionals
                  </p>
                </div>
                <div className="flex-1 overflow-y-auto overflow-x-hidden min-w-0">
                  {!focusedServiceId ? (
                    catalogMatchedProfessionals.length > 0 ? (
                      <div className="p-2 space-y-2">
                        <p className="text-[10px] text-slate-500">
                          Matching professionals — select one, then choose a service
                        </p>
                        <div className="space-y-1.5">
                          {catalogMatchedProfessionals.map((professional) => (
                            <button
                              key={professional.id}
                              type="button"
                              className="w-full rounded-lg border border-slate-200 bg-white p-2 text-left transition-all hover:border-slate-300 hover:shadow-sm flex items-center gap-2"
                              onClick={() => focusProfessionalForCatalogSearch(professional)}
                            >
                              <div className="h-8 w-8 rounded-full flex-shrink-0 overflow-hidden border bg-slate-100 border-slate-200">
                                {(professional as any).image_url ? (
                                  <img
                                    src={(professional as any).image_url}
                                    alt={professional.name}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <div className="h-full w-full flex items-center justify-center font-bold text-[11px] text-slate-600">
                                    {professional.name.charAt(0).toUpperCase()}
                                  </div>
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="font-semibold truncate text-[10.5px] text-slate-800">
                                  {professional.name}
                                </p>
                                <p className="text-[8.5px] truncate mt-0.5 text-slate-400">
                                  {(professional as any).role || 'Professional'}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="h-full flex items-center justify-center p-4">
                        <p className="text-[11px] text-slate-400 text-center leading-relaxed">
                          Select a service to choose a professional
                        </p>
                      </div>
                    )
                  ) : (() => {
                    const focusedService = services.find((s) => s.id === focusedServiceId);
                    if (!focusedService) return null;
                    const pros = getProfessionalsForService(focusedService);
                    const selectedProfessionalId = formData.serviceProfessionalMap[focusedServiceId];
                    const isServiceSelected = formData.selected_service_ids.includes(focusedServiceId);
                    const searchQuery = professionalSearch[focusedServiceId] || '';

                    const sortedPros = [...pros].sort((a, b) => {
                      if (a.id === selectedProfessionalId) return -1;
                      if (b.id === selectedProfessionalId) return 1;
                      const aSlot = proAvailabilityMap[a.id]?.nextSlot;
                      const bSlot = proAvailabilityMap[b.id]?.nextSlot;
                      if (aSlot && bSlot) return aSlot.localeCompare(bSlot);
                      if (aSlot) return -1;
                      if (bSlot) return 1;
                      return 0;
                    });

                    const filteredPros = getProfessionalsForFocusedService(focusedService, sortedPros);

                    return (
                      <div className="p-2 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[10px] font-semibold text-slate-700 truncate">
                            {focusedService.name}
                          </p>
                          <div className="flex items-center gap-2 shrink-0">
                            {selectedProfessionalId ? (
                              <span className="text-[9px] text-green-600 font-medium">
                                ✓ {pros.find((p) => p.id === selectedProfessionalId)?.name}
                              </span>
                            ) : isServiceSelected ? (
                              <span className="text-[9px] text-amber-500">Pick one</span>
                            ) : (
                              <span className="text-[9px] text-slate-400">Select below</span>
                            )}
                            {isServiceSelected && (
                              <button
                                type="button"
                                onClick={() => removeSelectedService(focusedServiceId)}
                                className="text-[9px] font-medium text-red-600 hover:text-red-700 hover:underline"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                        {serviceExceedsDayHours(focusedServiceId) && (
                          <p className="text-[9px] text-amber-800 leading-snug">
                            Adding this {formatMinutesAsDuration(getServiceDurationMinutes(focusedService))} service
                            would exceed {dayCapacity.label}’s {formatMinutesAsDuration(dayCapacity.availableMinutes)} window.
                          </p>
                        )}

                        <div className="relative">
                          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400" />
                          <Input
                            type="text"
                            placeholder="Search professionals..."
                            value={searchQuery}
                            onChange={(e) =>
                              setProfessionalSearch({
                                ...professionalSearch,
                                [focusedServiceId]: e.target.value,
                              })
                            }
                            className="pl-6 pr-6 h-7 text-[10px]"
                          />
                          {searchQuery && (
                            <button
                              type="button"
                              onClick={() =>
                                setProfessionalSearch({ ...professionalSearch, [focusedServiceId]: '' })
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>

                        {filteredPros.length === 0 ? (
                          <p className="text-[10px] text-slate-400 text-center py-4">
                            {catalogSearchState.isActive || searchQuery
                              ? 'No professionals match your search'
                              : 'No professionals for this service'}
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {filteredPros.map((p) => {
                              const isSelected = p.id === selectedProfessionalId;
                              const avail = proAvailabilityMap[p.id];
                              const isLoading = avail?.loading ?? true;
                              const nextSlot = avail?.nextSlot ?? null;
                              const cannotAddForHours =
                                !isSelected &&
                                !isServiceSelected &&
                                serviceExceedsDayHours(focusedServiceId);
                              const isOffDay = Boolean(avail && !isLoading && avail.offDay);
                              const isNoSharedTime =
                                !isSelected &&
                                !isLoading &&
                                !isOffDay &&
                                Boolean(nextSlot) &&
                                assignedProfessionalIds.length > 0 &&
                                !wouldShareTimeWithAssigned(p.id);
                              const isUnavailable =
                                cannotAddForHours ||
                                (!isLoading && !nextSlot && !isSelected) ||
                                (!isSelected && isOffDay) ||
                                isNoSharedTime;
                              let nextSlotDisplay = '';
                              if (nextSlot) {
                                try {
                                  nextSlotDisplay = format(
                                    new Date(`2000-01-01T${nextSlot}`),
                                    'h:mm a'
                                  );
                                } catch {
                                  nextSlotDisplay = nextSlot;
                                }
                              }
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  disabled={isUnavailable}
                                  className={`w-full rounded-lg border p-2 text-left transition-all flex items-center gap-2 ${
                                    isSelected
                                      ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white shadow-sm'
                                      : isUnavailable
                                      ? 'border-slate-100 bg-slate-50 opacity-50 cursor-not-allowed'
                                      : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm'
                                  }`}
                                  onClick={() => {
                                    if (isUnavailable) return;
                                    const alreadySelected = formData.selected_service_ids.includes(
                                      focusedServiceId
                                    );
                                    if (!isSelected && !alreadySelected && serviceExceedsDayHours(focusedServiceId)) {
                                      const copy = explainDayHoursBlock(focusedService);
                                      toast({
                                        title: copy.title,
                                        description: copy.description,
                                        variant: 'destructive',
                                      });
                                      return;
                                    }
                                    const nextIds = alreadySelected
                                      ? formData.selected_service_ids
                                      : [...formData.selected_service_ids, focusedServiceId];
                                    const nextMap = { ...formData.serviceProfessionalMap };
                                    if (isSelected) {
                                      delete nextMap[focusedServiceId];
                                    } else {
                                      nextMap[focusedServiceId] = p.id;
                                    }
                                    setFormData({
                                      ...formData,
                                      selected_service_ids: nextIds,
                                      serviceProfessionalMap: nextMap,
                                    });
                                  }}
                                >
                                  <div
                                    className={`h-8 w-8 rounded-full flex-shrink-0 overflow-hidden border ${
                                      isSelected
                                        ? 'bg-[var(--admin-blue-strong)] border-[var(--admin-blue)]'
                                        : 'bg-slate-100 border-slate-200'
                                    }`}
                                  >
                                    {(p as any).image_url ? (
                                      <img
                                        src={(p as any).image_url}
                                        alt={p.name}
                                        className="h-full w-full object-cover"
                                      />
                                    ) : (
                                      <div
                                        className={`h-full w-full flex items-center justify-center font-bold text-[11px] ${
                                          isSelected ? 'text-white' : 'text-slate-600'
                                        }`}
                                      >
                                        {p.name.charAt(0).toUpperCase()}
                                      </div>
                                    )}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <p
                                      className={`font-semibold truncate text-[10.5px] ${
                                        isSelected ? 'text-white' : 'text-slate-800'
                                      }`}
                                    >
                                      {p.name}
                                    </p>
                                    <p
                                      className={`text-[8.5px] truncate mt-0.5 ${
                                        isSelected ? 'text-[var(--admin-blue-soft)]' : 'text-slate-400'
                                      }`}
                                    >
                                      {(p as any).role || 'Professional'}
                                    </p>
                                  </div>
                                  <div className="flex-shrink-0 text-right">
                                    {isOffDay ? (
                                      <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-medium border ${
                                        isSelected
                                          ? 'bg-red-50 text-red-700 border-red-200'
                                          : 'bg-slate-50 text-slate-400 border-slate-100'
                                      }`}>
                                        Off this day
                                      </span>
                                    ) : isNoSharedTime ? (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded-md font-medium bg-amber-50 text-amber-800 border border-amber-200">
                                        No shared time
                                      </span>
                                    ) : isSelected ? (
                                      <span className="text-emerald-300 text-[11px] font-bold">✓</span>
                                    ) : cannotAddForHours ? (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded-md font-medium bg-amber-50 text-amber-700 border border-amber-100">
                                        Over hours
                                      </span>
                                    ) : isLoading ? (
                                      <span className="text-[9px] text-slate-300 animate-pulse">...</span>
                                    ) : nextSlot ? (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded-md font-semibold bg-emerald-50 text-emerald-700 border border-emerald-100">
                                        {nextSlotDisplay}
                                      </span>
                                    ) : (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded-md font-medium bg-slate-50 text-slate-400 border border-slate-100">
                                        Unavailable
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
            )}

            {/* Selection summary chips */}
            {formData.selected_service_ids.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {formData.selected_service_ids.map((sid) => {
                  const svc = services.find((s: any) => s.id === sid);
                  const proId = formData.serviceProfessionalMap[sid];
                  const pro = proId ? professionals.find((p) => p.id === proId) : null;
                  const proOffDay = Boolean(proId && proAvailabilityMap[proId]?.offDay);
                  const noSharedTime = Boolean(proId && blockingProfessionalIds.includes(proId));
                  return (
                    <div
                      key={sid}
                      className={`inline-flex items-center gap-1 text-[10px] pl-2 pr-1 py-0.5 rounded-full border ${
                        proOffDay || noSharedTime
                          ? 'bg-red-50 border-red-200 text-red-800'
                          : pro
                          ? 'bg-green-50 border-green-200 text-green-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 min-w-0 text-left"
                        onClick={() => {
                          setFocusedServiceId(sid);
                          const svcCat = (svc as any)?.category_id;
                          if (svcCat) {
                            const catId = categoryGroups.find((g) =>
                              g.services.some((s) => s.id === sid)
                            )?.id;
                            if (catId) setActiveCategoryId(catId);
                          } else if (categoryGroups.some((g) => g.id === '__other__')) {
                            setActiveCategoryId('__other__');
                          }
                        }}
                      >
                        {proOffDay || noSharedTime ? '!' : pro ? '✓' : '!'} {svc?.name}
                        {pro && (
                          <span className={proOffDay || noSharedTime ? 'text-red-700' : 'text-green-600'}>
                            — {pro.name}
                            {proOffDay ? ' · off' : noSharedTime ? ' · no shared time' : ''}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${svc?.name || 'service'}`}
                        title="Remove service"
                        className={`h-4 w-4 rounded-full flex items-center justify-center ${
                          proOffDay || noSharedTime
                            ? 'text-red-700 hover:bg-red-100'
                            : pro
                            ? 'text-green-700 hover:bg-green-100'
                            : 'text-amber-700 hover:bg-amber-100'
                        }`}
                        onClick={() => removeSelectedService(sid)}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div
              className={`flex items-start gap-2 rounded-md border px-2.5 py-2 ${
                exceedsDayHours
                  ? 'border-red-200 bg-red-50'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              <Clock
                className={`h-3.5 w-3.5 mt-0.5 shrink-0 ${
                  exceedsDayHours ? 'text-red-600' : 'text-slate-500'
                }`}
              />
              <div className="min-w-0 text-[10px] leading-relaxed">
                {dayCapacity.isClosed ? (
                  <p className="text-red-800 font-medium">
                    {dayCapacity.label} is closed. Choose another date before adding services.
                  </p>
                ) : (
                  <p className={exceedsDayHours ? 'text-red-800' : 'text-slate-600'}>
                    <span className="font-medium">{dayCapacity.label}</span>
                    {' · '}
                    {dayCapacity.rangeLabel}
                    {' · '}
                    {formatMinutesAsDuration(dayCapacity.availableMinutes)} open
                    {hasSelectedServices
                      ? ` · ${formatMinutesAsDuration(selectedServicesDuration)} selected`
                      : ''}
                  </p>
                )}
                {exceedsDayHours && !dayCapacity.isClosed && (
                  <p className="text-red-700 mt-0.5">
                    Remove at least {formatMinutesAsDuration(overflowMinutes)} so this visit fits the day.
                    Time slots stay locked until then.
                  </p>
                )}
              </div>
            </div>
          </div>


          {/* Date & Time */}
          <div className="space-y-2 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-600">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <Label className="text-xs font-medium">Date & time</Label>
                <span className="text-[10px] text-slate-400 shrink-0 sm:hidden">Required</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap justify-between sm:justify-end">
                <span className="text-[10px] text-slate-400 shrink-0 hidden sm:inline">Required</span>
                {formData.selected_service_ids.length > 1 && (
                  <div className="inline-flex rounded-full bg-slate-100 p-0.5 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => {
                        setSchedulingMode('continuous');
                        setFormData((prev) => ({ ...prev, serviceStartTimeMap: {} }));
                      }}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-full transition ${
                        schedulingMode === 'continuous'
                          ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Together
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSchedulingMode('per_service');
                        setFormData((prev) => ({ ...prev, appointment_time: '' }));
                        setSlotFocusServiceId(formData.selected_service_ids[0] || null);
                      }}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-full transition ${
                        schedulingMode === 'per_service'
                          ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      By service
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(260px,auto)_1fr] gap-3 items-start">
              <div className="rounded-md border border-slate-200 bg-white p-2 min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 px-1 pb-1">
                  Available dates
                </p>
                <Calendar
                  mode="single"
                  selected={parseLocalDate(formData.appointment_date) || undefined}
                  onSelect={(day) => {
                    if (!day) return;
                    onDateChange(formatLocalDate(day));
                  }}
                  disabled={(date) => {
                    const iso = formatLocalDate(date);
                    if (iso < todayIso) return true;
                    return getDayOpenCapacity(salonBusinessHours, iso).isClosed;
                  }}
                  modifiers={{
                    available: availableDateIsos
                      .map((iso) => parseLocalDate(iso))
                      .filter((date): date is Date => Boolean(date)),
                  }}
                  modifiersClassNames={{
                    available: 'bg-emerald-50 text-emerald-800 font-semibold',
                  }}
                  className="p-1"
                />
                {formData.selected_service_ids.length > 0 &&
                  formData.selected_service_ids.every((id) => formData.serviceProfessionalMap[id]) && (
                    <p className="text-[10px] text-slate-500 px-1 pt-1 leading-snug">
                      {nextDatesLoading
                        ? 'Checking dates with a shared slot…'
                        : availableDateIsos.length > 0
                          ? schedulingMode === 'per_service'
                            ? 'Green days have availability for the selected staff.'
                            : 'Green days have a shared time for the selected staff.'
                          : 'No shared dates in the next 4 weeks. Change staff or remove a service.'}
                    </p>
                  )}
              </div>

              {/* Right column: Together shared slots OR By-service service list + slots */}
              <div className="space-y-2 min-w-0">
                {schedulingMode === 'per_service' && formData.selected_service_ids.length > 1 ? (
                  <>
                    <div className="space-y-2 rounded-md border border-slate-200 bg-white p-2 sm:p-3 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs font-medium text-slate-700">Services</Label>
                        <span className="text-[10px] text-slate-400">Select one, then pick a time</span>
                      </div>
                      <div className="flex flex-row flex-nowrap items-stretch gap-1.5 overflow-x-auto pb-0.5 min-w-0">
                        {formData.selected_service_ids.map((serviceId) => {
                          const service = services.find((s) => s.id === serviceId);
                          const proId = formData.serviceProfessionalMap[serviceId];
                          const proName =
                            professionals.find((p) => p.id === proId)?.name || 'Staff';
                          const picked = formData.serviceStartTimeMap[serviceId];
                          const isActive = slotFocusServiceId === serviceId;
                          return (
                            <button
                              key={serviceId}
                              type="button"
                              onClick={() => setSlotFocusServiceId(serviceId)}
                              className={`shrink-0 max-w-[11.5rem] text-left rounded-md border px-2.5 py-1.5 transition ${
                                isActive
                                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                                  : 'border-slate-200 bg-white hover:border-slate-300 text-slate-800'
                              }`}
                            >
                              <p className={`text-[11px] font-semibold truncate ${isActive ? 'text-white' : ''}`}>
                                {service?.name || 'Service'}
                              </p>
                              <p
                                className={`text-[9px] truncate ${
                                  isActive ? 'text-slate-300' : 'text-slate-500'
                                }`}
                              >
                                {Number((service as any)?.duration_minutes || 0)} min · {proName}
                              </p>
                              {picked ? (
                                <p
                                  className={`text-[10px] font-medium mt-0.5 truncate ${
                                    isActive ? 'text-[var(--admin-blue-soft)]' : 'text-[var(--admin-blue-strong)]'
                                  }`}
                                >
                                  {formatDisplayTime(picked)}
                                </p>
                              ) : (
                                <p
                                  className={`text-[10px] mt-0.5 ${
                                    isActive ? 'text-slate-300' : 'text-amber-600'
                                  }`}
                                >
                                  Pick time
                                </p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {slotFocusServiceId && hasAllProfessionals ? (
                      (() => {
                        const focusService = services.find((s) => s.id === slotFocusServiceId);
                        const proId = formData.serviceProfessionalMap[slotFocusServiceId];
                        const proName =
                          professionals.find((p) => p.id === proId)?.name || 'Professional';
                        const selectedTime = formData.serviceStartTimeMap[slotFocusServiceId] || '';
                        const hasSlots =
                          perServiceFocusSlots.morning.length > 0 ||
                          perServiceFocusSlots.afternoon.length > 0 ||
                          perServiceFocusSlots.evening.length > 0;
                        const pickSlot = (start: string) => {
                          if (!slotFocusServiceId) return;

                          // Click selected slot again → deselect
                          const current = formData.serviceStartTimeMap[slotFocusServiceId] || '';
                          if (current && current.slice(0, 5) === start.slice(0, 5)) {
                            setFormData((prev) => {
                              const nextMap = { ...prev.serviceStartTimeMap };
                              delete nextMap[slotFocusServiceId];
                              const earliest =
                                prev.selected_service_ids
                                  .map((id) => nextMap[id])
                                  .filter(Boolean)
                                  .sort()[0] || '';
                              return {
                                ...prev,
                                serviceStartTimeMap: nextMap,
                                appointment_time: earliest,
                              };
                            });
                            return;
                          }

                          const focusDuration = getServiceDurationMinutes(focusService);
                          const focusStart = timeStringToMinutes(start);
                          const focusEnd = focusStart + Math.max(focusDuration, 1);
                          if (Number.isNaN(focusStart)) return;

                          const blocked = getSelectedServiceBusyRanges(
                            formData.selected_service_ids,
                            formData.serviceStartTimeMap,
                            services,
                            slotFocusServiceId
                          );
                          const conflict = blocked.find((range) =>
                            rangesOverlapMinutes(focusStart, focusEnd, range.start, range.end)
                          );
                          if (conflict) {
                            const conflictService = services.find((s) => s.id === conflict.serviceId);
                            toast({
                              title: 'Time already used',
                              description: `That window overlaps ${conflictService?.name || 'another service'}. Choose a free time.`,
                              variant: 'destructive',
                            });
                            return;
                          }

                          setFormData((prev) => {
                            const nextMap = {
                              ...prev.serviceStartTimeMap,
                              [slotFocusServiceId]: start,
                            };
                            // Clear any other picks that conflict with this new choice
                            prev.selected_service_ids.forEach((id) => {
                              if (id === slotFocusServiceId) return;
                              const otherStart = nextMap[id];
                              if (!otherStart) return;
                              const otherStartMins = timeStringToMinutes(otherStart);
                              const otherDuration = getServiceDurationMinutes(
                                services.find((row) => row.id === id)
                              );
                              if (
                                rangesOverlapMinutes(
                                  focusStart,
                                  focusEnd,
                                  otherStartMins,
                                  otherStartMins + Math.max(otherDuration, 1)
                                )
                              ) {
                                delete nextMap[id];
                              }
                            });
                            const earliest =
                              prev.selected_service_ids
                                .map((id) => nextMap[id])
                                .filter(Boolean)
                                .sort()[0] || start;
                            return {
                              ...prev,
                              serviceStartTimeMap: nextMap,
                              appointment_time: earliest,
                            };
                          });
                        };
                        const renderGroup = (
                          label: string,
                          slots: Array<{ start: string; end: string; display: string }>
                        ) =>
                          slots.length > 0 ? (
                            <div className="space-y-1.5 min-w-0">
                              <div className="sticky top-0 bg-slate-50 z-10 py-0.5 text-[10px] font-semibold text-slate-600 uppercase tracking-wide border-b border-slate-200">
                                {label} ({slots.length})
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 min-w-0">
                                {slots.map((slot) => {
                                  const selected = selectedTime === slot.start;
                                  const slotKey = `svc-${slotFocusServiceId}-${slot.start}`;
                                  return (
                                    <button
                                      key={slotKey}
                                      ref={(el) => {
                                        slotRefs.current[slotKey] = el;
                                      }}
                                      type="button"
                                      className={`px-2 py-1.5 rounded-md border text-[11px] text-center transition-all min-h-[34px] leading-snug ${
                                        selected
                                          ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                                          : 'border-slate-300 hover:border-slate-400 hover:bg-slate-50 bg-white text-slate-700'
                                      }`}
                                      onClick={() => {
                                        pickSlot(slot.start);
                                        setTimeout(() => {
                                          slotRefs.current[slotKey]?.scrollIntoView({
                                            behavior: 'smooth',
                                            block: 'center',
                                          });
                                        }, 100);
                                      }}
                                    >
                                      {slot.display}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ) : null;

                        return (
                          <div className="space-y-2 rounded-md border border-slate-200 p-2 sm:p-3 bg-slate-50/50 min-w-0">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 min-w-0">
                              <div className="text-xs font-semibold text-slate-700 leading-tight break-words min-w-0">
                                Time for:{' '}
                                <span className="font-normal text-slate-600">
                                  {focusService?.name || 'Service'} · {proName}
                                </span>
                              </div>
                              {selectedTime ? (
                                <Badge
                                  variant="outline"
                                  className="bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border-[var(--admin-border)] text-[10px] px-1.5 py-0 w-fit shrink-0"
                                >
                                  <Clock className="h-3 w-3 mr-1" />
                                  {formatDisplayTime(selectedTime)}
                                </Badge>
                              ) : null}
                            </div>
                            {hasSlots ? (
                              <div className="space-y-3 min-w-0 max-h-[420px] overflow-y-auto pr-0.5">
                                <p className="text-[10px] text-slate-500 leading-snug">
                                  Times overlapping other services on this booking are hidden. Click
                                  a selected slot again to clear it.
                                </p>
                                {renderGroup('Morning', perServiceFocusSlots.morning)}
                                {renderGroup('Afternoon', perServiceFocusSlots.afternoon)}
                                {renderGroup('Evening', perServiceFocusSlots.evening)}
                              </div>
                            ) : (
                              <p className="text-[10px] text-slate-500 leading-tight">
                                No free times for this service — other services already use the available windows, or staff is busy. Pick another time for those services or another date.
                              </p>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      <p className="text-[10px] text-slate-500 leading-tight">
                        Pick services and staff to load time slots.
                      </p>
                    )}
                  </>
                ) : (
                  /* Together — original shared time-slot design */
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:justify-between">
                      <div className="flex items-start sm:items-center justify-between gap-2 text-xs text-slate-600 flex-1 min-w-0">
                        <Label className="text-xs font-medium leading-tight min-w-0">
                          Time slots{' '}
                          <span className="font-normal text-slate-500">(shared by all selected staff)</span>
                        </Label>
                        <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                      </div>
                      {Object.values(formData.serviceProfessionalMap).length > 0 &&
                        formData.selected_service_ids.length > 0 &&
                        availableSlotOptions.length > 0 && (
                          <Select
                            value={formData.appointment_time}
                            onValueChange={(value) => {
                              setFormData({ ...formData, appointment_time: value });
                              const slotKey = `intersected-${value}`;
                              if (slotRefs.current[slotKey]) {
                                slotRefs.current[slotKey]?.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'center',
                                });
                              }
                            }}
                          >
                            <SelectTrigger className="w-full sm:w-[200px] h-8 text-xs">
                              <Clock className="h-3 w-3 mr-1.5" />
                              <SelectValue placeholder="Pick a time..." />
                            </SelectTrigger>
                            <SelectContent className="max-h-60">
                              {availableSlotOptions.map((slot) => (
                                <SelectItem
                                  key={`intersected-${slot.start}`}
                                  value={slot.start}
                                  className="text-xs"
                                >
                                  {slot.display}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                    </div>
                    {Object.values(formData.serviceProfessionalMap).length > 0 &&
                    formData.selected_service_ids.length > 0 ? (
                      (() => {
                        const allSelectedProfessionals = Array.from(
                          new Set(Object.values(formData.serviceProfessionalMap))
                        );
                        const selectedProfessionalNames = allSelectedProfessionals
                          .map((proId) => {
                            const pro = professionals.find((p) => p.id === proId);
                            return pro?.name || 'Professional';
                          })
                          .join(', ');

                        const hasSlots =
                          assignedOffStaff.length === 0 &&
                          (intersectedSlots.morning.length > 0 ||
                            intersectedSlots.afternoon.length > 0 ||
                            intersectedSlots.evening.length > 0);

                        return (
                          <div className="space-y-2 rounded-md border border-slate-200 p-2 sm:p-3 bg-slate-50/50 min-w-0">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 min-w-0">
                              <div className="text-xs font-semibold text-slate-700 leading-tight break-words min-w-0">
                                Slots for:{' '}
                                <span className="font-normal text-slate-600">
                                  {selectedProfessionalNames}
                                </span>
                              </div>
                              {formData.appointment_time &&
                                availableSlotOptions.some(
                                  (s) => s.start === formData.appointment_time
                                ) && (
                                  <Badge
                                    variant="outline"
                                    className="bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border-[var(--admin-border)] text-[10px] px-1.5 py-0 w-fit shrink-0"
                                  >
                                    <Clock className="h-3 w-3 mr-1" />
                                    {
                                      availableSlotOptions.find(
                                        (s) => s.start === formData.appointment_time
                                      )?.display
                                    }
                                  </Badge>
                                )}
                            </div>
                            {hasSlots ? (
                              <div className="space-y-3 min-w-0 max-h-[420px] overflow-y-auto pr-0.5">
                                {intersectedSlots.morning.length > 0 && (
                                  <div className="space-y-1.5 min-w-0">
                                    <div className="sticky top-0 bg-slate-50 z-10 py-0.5 text-[10px] font-semibold text-slate-600 uppercase tracking-wide border-b border-slate-200">
                                      Morning ({intersectedSlots.morning.length})
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 min-w-0">
                                      {intersectedSlots.morning.map((slot) => {
                                        const selected = formData.appointment_time === slot.start;
                                        const slotKey = `intersected-${slot.start}`;
                                        return (
                                          <button
                                            key={slotKey}
                                            ref={(el) => {
                                              slotRefs.current[slotKey] = el;
                                            }}
                                            type="button"
                                            className={`px-2 py-1.5 rounded-md border text-[11px] text-center transition-all min-h-[34px] leading-snug ${
                                              selected
                                                ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                                                : 'border-slate-300 hover:border-slate-400 hover:bg-slate-50 bg-white text-slate-700'
                                            }`}
                                            onClick={() => {
                                              setFormData({
                                                ...formData,
                                                appointment_time:
                                                  formData.appointment_time === slot.start
                                                    ? ''
                                                    : slot.start,
                                              });
                                              setTimeout(() => {
                                                slotRefs.current[slotKey]?.scrollIntoView({
                                                  behavior: 'smooth',
                                                  block: 'center',
                                                });
                                              }, 100);
                                            }}
                                          >
                                            {slot.display}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                                {intersectedSlots.afternoon.length > 0 && (
                                  <div className="space-y-1.5 min-w-0">
                                    <div className="sticky top-0 bg-slate-50 z-10 py-0.5 text-[10px] font-semibold text-slate-600 uppercase tracking-wide border-b border-slate-200">
                                      Afternoon ({intersectedSlots.afternoon.length})
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 min-w-0">
                                      {intersectedSlots.afternoon.map((slot) => {
                                        const selected = formData.appointment_time === slot.start;
                                        const slotKey = `intersected-${slot.start}`;
                                        return (
                                          <button
                                            key={slotKey}
                                            ref={(el) => {
                                              slotRefs.current[slotKey] = el;
                                            }}
                                            type="button"
                                            className={`px-2 py-1.5 rounded-md border text-[11px] text-center transition-all min-h-[34px] leading-snug ${
                                              selected
                                                ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                                                : 'border-slate-300 hover:border-slate-400 hover:bg-slate-50 bg-white text-slate-700'
                                            }`}
                                            onClick={() => {
                                              setFormData({
                                                ...formData,
                                                appointment_time:
                                                  formData.appointment_time === slot.start
                                                    ? ''
                                                    : slot.start,
                                              });
                                              setTimeout(() => {
                                                slotRefs.current[slotKey]?.scrollIntoView({
                                                  behavior: 'smooth',
                                                  block: 'center',
                                                });
                                              }, 100);
                                            }}
                                          >
                                            {slot.display}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                                {intersectedSlots.evening.length > 0 && (
                                  <div className="space-y-1.5 min-w-0">
                                    <div className="sticky top-0 bg-slate-50 z-10 py-0.5 text-[10px] font-semibold text-slate-600 uppercase tracking-wide border-b border-slate-200">
                                      Evening ({intersectedSlots.evening.length})
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 min-w-0">
                                      {intersectedSlots.evening.map((slot) => {
                                        const selected = formData.appointment_time === slot.start;
                                        const slotKey = `intersected-${slot.start}`;
                                        return (
                                          <button
                                            key={slotKey}
                                            ref={(el) => {
                                              slotRefs.current[slotKey] = el;
                                            }}
                                            type="button"
                                            className={`px-2 py-1.5 rounded-md border text-[11px] text-center transition-all min-h-[34px] leading-snug ${
                                              selected
                                                ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                                                : 'border-slate-300 hover:border-slate-400 hover:bg-slate-50 bg-white text-slate-700'
                                            }`}
                                            onClick={() => {
                                              setFormData({
                                                ...formData,
                                                appointment_time:
                                                  formData.appointment_time === slot.start
                                                    ? ''
                                                    : slot.start,
                                              });
                                              setTimeout(() => {
                                                slotRefs.current[slotKey]?.scrollIntoView({
                                                  behavior: 'smooth',
                                                  block: 'center',
                                                });
                                              }, 100);
                                            }}
                                          >
                                            {slot.display}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            ) : assignedOffStaff.length > 0 ? (
                              <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-2">
                                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-red-600" />
                                <div className="min-w-0 space-y-0.5">
                                  <p className="text-[11px] font-semibold text-red-800 leading-tight">
                                    {assignedOffStaff.join(', ')}{' '}
                                    {assignedOffStaff.length === 1 ? 'is' : 'are'} off on{' '}
                                    {dayCapacity.label}
                                  </p>
                                  <p className="text-[10px] text-red-700 leading-snug">
                                    Time slots stay hidden until you remove their service or pick a
                                    date they work.
                                    {availableDateIsos.some(
                                      (iso) => iso !== formData.appointment_date
                                    )
                                      ? ' Green dates on the calendar have a shared slot.'
                                      : ''}
                                  </p>
                                </div>
                              </div>
                            ) : exceedsDayHours ? (
                              <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-2">
                                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-red-600" />
                                <div className="min-w-0 space-y-0.5">
                                  <p className="text-[11px] font-semibold text-red-800 leading-tight">
                                    {dayCapacity.isClosed
                                      ? `${dayCapacity.label} is closed`
                                      : 'Visit is longer than salon hours'}
                                  </p>
                                  <p className="text-[10px] text-red-700 leading-snug">
                                    {dayCapacity.isClosed
                                      ? 'Pick another date before choosing a time.'
                                      : `Services total ${formatMinutesAsDuration(selectedServicesDuration)}, but ${dayCapacity.label} is only open ${formatMinutesAsDuration(dayCapacity.availableMinutes)}. Remove a service with × to fit the day.`}
                                  </p>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-2">
                                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-red-600" />
                                <div className="min-w-0 space-y-0.5">
                                  <p className="text-[11px] font-semibold text-red-800 leading-tight">
                                    No shared time on this date
                                  </p>
                                  <p className="text-[10px] text-red-700 leading-snug">
                                    {blockingProfessionalIds.length > 0
                                      ? `${blockingProfessionalIds
                                          .map(
                                            (id) =>
                                              professionals.find((pro) => pro.id === id)?.name ||
                                              'A selected professional'
                                          )
                                          .join(', ')} ${
                                          blockingProfessionalIds.length === 1 ? 'does' : 'do'
                                        } not overlap with the other selected staff. Remove that service or pick another professional.`
                                      : `${selectedProfessionalNames} don’t all have an overlapping free slot. Remove a service with × or choose another available professional.`}
                                    {availableDateIsos.some(
                                      (iso) => iso !== formData.appointment_date
                                    )
                                      ? ' Green dates on the calendar have a shared slot.'
                                      : ''}
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      <p className="text-[10px] text-slate-500 leading-tight">
                        Pick services and staff to load time slots.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
              <Label htmlFor="notes" className="text-xs font-medium">Notes</Label>
              <div className="flex items-center gap-2 shrink-0">
                <CharCount
                  length={formData.notes.length}
                  max={FORM_LIMITS.appointmentNotes.max}
                />
                <span className="text-[10px] text-slate-400 shrink-0">Optional</span>
              </div>
            </div>
            <Input
              id="notes"
              value={formData.notes}
              maxLength={FORM_LIMITS.appointmentNotes.max}
              onChange={(e) => setFormData({ ...formData, notes: clampText(e.target.value, FORM_LIMITS.appointmentNotes.max) })}
              placeholder="Optional notes…"
              className="text-sm h-9"
            />
          </div>
        </div>

          <div className="shrink-0 border-t border-slate-200 bg-background px-4 sm:px-5 py-3">
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="w-full sm:w-auto text-xs h-8"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!canSubmit || submitting}
                className="w-full sm:w-auto text-xs h-8"
              >
                {submitting ? 'Creating…' : 'Create'}
              </Button>
            </div>
          </div>
        </form>
        <style jsx global>{`
          .create-appt-phone .PhoneInput {
            display: flex;
            align-items: center;
            gap: 0.375rem;
            width: 100%;
            height: 100%;
          }
          .create-appt-phone .PhoneInputCountry {
            display: flex;
            align-items: center;
            align-self: stretch;
          }
          .create-appt-phone .PhoneInputCountryIcon {
            width: 1.15rem;
            height: 1.15rem;
            border-radius: 9999px;
            overflow: hidden;
          }
          .create-appt-phone .PhoneInputCountrySelect {
            padding-top: 0;
            padding-bottom: 0;
          }
          .create-appt-phone .PhoneInputCountrySelectArrow {
            margin-left: 0.125rem;
            opacity: 0.55;
          }
          .create-appt-phone .PhoneInputInput,
          .create-appt-phone .PhoneInputInput input {
            border: none !important;
            outline: none !important;
            box-shadow: none !important;
            height: 100% !important;
            min-height: 0 !important;
            padding-top: 0 !important;
            padding-bottom: 0 !important;
            line-height: 1.25rem;
          }
          .create-appt-phone .PhoneInputInternationalIconPhone {
            display: none;
          }
          .create-appt-phone .PhoneInputCountryIcon--international {
            display: none;
          }
        `}</style>
      </DialogContent>
    </Dialog>
  );
}

function filterSlotsByCurrentTime(
  slots: { morning: Array<{ start: string; end: string; display: string }>; afternoon: Array<{ start: string; end: string; display: string }>; evening: Array<{ start: string; end: string; display: string }> },
  appointmentDate: string
) {
  const todayIso = format(new Date(), 'yyyy-MM-dd');
  if (appointmentDate !== todayIso) {
    return slots;
  }
  const now = new Date();
  const cutoffMinutes = now.getHours() * 60 + now.getMinutes();
  const filterList = (list: Array<{ start: string; end: string; display: string }>) =>
    list.filter((slot) => {
      const minutes = timeStringToMinutes(slot.start);
      return Number.isNaN(minutes) ? true : minutes >= cutoffMinutes;
    });

  return {
    morning: filterList(slots.morning),
    afternoon: filterList(slots.afternoon),
    evening: filterList(slots.evening),
  };
}

function isDateTimeInFuture(date: string, time: string) {
  if (!date || !time) return false;
  const normalizedTime = time.length === 5 ? `${time}:00` : time;
  const target = new Date(`${date}T${normalizedTime}`);
  return target.getTime() >= Date.now();
}

