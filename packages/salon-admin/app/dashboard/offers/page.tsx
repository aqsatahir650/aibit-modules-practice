'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode, useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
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
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api, asList } from '@/lib/api-client';
import { resolvePublicAssetUrl } from '@/lib/public-asset-url';
import { FORM_LIMITS } from '@/lib/form-limits';
import { historyStartDate, readStoredHistoryMonths } from '@/lib/history-range';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Plus, Edit2, Trash2, Upload, Search, Tag, ArrowLeft, ArrowRight, Layers, ImagePlus, X, Check, ChevronLeft, ChevronRight, MapPin, CalendarDays, Play, Pause, Clock3, LayoutGrid } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useRequireBranchAction } from '@/hooks/useRequireBranchAction';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { OfferDetailSheet } from '@/components/offers/OfferDetailSheet';
import {
  buildOfferVisitBudgets,
  clampOfferEndDate,
  endOfLocalDayIso,
  formatMinutesAsDuration,
  formatOfferDateLabel,
  getOfferVisibilityBadge,
  getOfferVisibilityStatus,
  isOfferEndDatePassed,
  longestOpenDayMinutes,
  maxEndDateFromStart,
  minEndDateFromStart,
  normalizePaymentMethods,
  parseBusinessHoursPayload,
  startOfLocalDayIso,
  toDateInputValue,
  todayDateInput,
  type BusinessHoursByWeekday,
  type PaymentMethodOption,
} from '@/lib/offer-booking-rules';

type OfferService = {
  id: string;
  name: string;
  price_from: number | string | null;
  duration_minutes: number | null;
  category_id?: string | null;
  category_name?: string | null;
  /** CRM active flag — inactive services are shown but not selectable. */
  is_active?: boolean;
  /** At least one active pro at the scoped salon can perform this service. */
  has_pro?: boolean;
};

function parseExcludedServiceIds(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function isServiceActiveFlag(value: unknown): boolean {
  return !(value === false || value === 0 || value === '0');
}

function isOfferServiceSelectable(service: Pick<OfferService, 'is_active' | 'has_pro'>): boolean {
  return service.is_active !== false && service.has_pro !== false;
}

type HeroOffer = {
  id: string;
  salon_id: string;
  title: string;
  subtitle: string | null;
  cta_label: string;
  image_url: string;
  discount_percent: number;
  sort_order: number;
  is_active: boolean;
  parent_id: string | null;
  services: (OfferService & { day_number?: number })[];
  total_days?: number;
  starts_at?: string | null;
  ends_at?: string | null;
  allowed_payment_methods?: PaymentMethodOption[];
  reschedule_allowed?: boolean;
  cancel_allowed?: boolean;
  reschedule_policy_override?: boolean;
  cancel_policy_override?: boolean;
};

const emptyForm = {
  title: '',
  subtitle: '',
  cta_label: 'View Offers',
  discount_percent: 0,
  is_active: true,
  image_url: '',
  serviceIds: [] as string[],
  total_days: 1,
  serviceDayMap: {} as { [serviceId: string]: number[] },
  starts_on: '',
  ends_on: '',
  allow_cash: true,
  allow_card: true,
  reschedule_allowed: true,
  cancel_allowed: true,
  reschedule_policy_override: false,
  cancel_policy_override: false,
};

type OfferFormState = typeof emptyForm;

/** Sentinel for category tabs — show every catalog service (not a real category name). */
const ALL_CATEGORY_FILTER = 'all';

type OfferCreateDraft = {
  form: OfferFormState;
  formSalonId: string | null;
  imageDataUrl: string | null;
  imageName: string | null;
  activeServiceDay: number;
  serviceSearch: string;
  categoryFilter: string;
  categorySortDirection: 'asc' | 'desc';
  savedAt: string;
};

function offerDraftStorageKey(parentId: string | null) {
  return parentId
    ? `salon-admin:offer-child-draft:${parentId}`
    : 'salon-admin:offer-campaign-draft';
}

function loadOfferCreateDraft(parentId: string | null): OfferCreateDraft | null {
  try {
    const raw = localStorage.getItem(offerDraftStorageKey(parentId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfferCreateDraft;
    if (!parsed?.form) return null;
    return {
      form: {
        ...emptyForm,
        ...parsed.form,
        serviceIds: Array.isArray(parsed.form.serviceIds) ? parsed.form.serviceIds : [],
        serviceDayMap:
          parsed.form.serviceDayMap && typeof parsed.form.serviceDayMap === 'object'
            ? parsed.form.serviceDayMap
            : {},
      },
      formSalonId: parsed.formSalonId || null,
      imageDataUrl: parsed.imageDataUrl || null,
      imageName: parsed.imageName || null,
      activeServiceDay: Math.max(1, Number(parsed.activeServiceDay) || 1),
      serviceSearch: parsed.serviceSearch || '',
      categoryFilter: parsed.categoryFilter || ALL_CATEGORY_FILTER,
      categorySortDirection: parsed.categorySortDirection === 'desc' ? 'desc' : 'asc',
      savedAt: parsed.savedAt || '',
    };
  } catch {
    return null;
  }
}

function saveOfferCreateDraft(
  parentId: string | null,
  draft: Omit<OfferCreateDraft, 'savedAt'>
) {
  try {
    localStorage.setItem(
      offerDraftStorageKey(parentId),
      JSON.stringify({ ...draft, savedAt: new Date().toISOString() })
    );
  } catch {
    // ignore quota / private mode
  }
}

function clearOfferCreateDraft(parentId: string | null) {
  try {
    localStorage.removeItem(offerDraftStorageKey(parentId));
  } catch {
    // ignore
  }
}

function offerCreateDraftHasContent(
  draft: Pick<OfferCreateDraft, 'form' | 'formSalonId' | 'imageDataUrl'>,
  isChild: boolean
) {
  const f = draft.form;
  const defaultCta = isChild ? 'Book Now' : 'View Offers';
  return Boolean(
    f.title.trim() ||
      f.subtitle.trim() ||
      (f.cta_label.trim() && f.cta_label.trim() !== defaultCta) ||
      (isChild && (Number(f.discount_percent) || 0) > 0) ||
      (isChild && (Number(f.total_days) || 1) > 1) ||
      (isChild && Boolean(f.starts_on || f.ends_on)) ||
      (isChild && (!f.allow_cash || !f.allow_card)) ||
      (isChild && (f.reschedule_allowed === false || f.cancel_allowed === false)) ||
      f.serviceIds.length > 0 ||
      draft.formSalonId ||
      draft.imageDataUrl ||
      f.image_url
  );
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });
}

async function dataUrlToFile(dataUrl: string, name: string): Promise<File | null> {
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const ext = name.includes('.') ? name.split('.').pop() : blob.type.split('/')[1] || 'jpg';
    return new File([blob], name || `banner.${ext}`, { type: blob.type || 'image/jpeg' });
  } catch {
    return null;
  }
}

function slugify(text: string) {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w\-]+/g, '')
    .replace(/\-\-+/g, '-');
}

function formatServiceDuration(minutes: number | null | undefined) {
  const mins = Math.round(Number(minutes) || 0);
  if (!mins || mins <= 0) return null;
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (m === 0) return h === 1 ? '1 hr' : `${h} hr`;
  return `${h}h ${m}m`;
}

const DISCOUNT_PRESETS = [10, 20, 30, 40, 50];
const DURATION_PRESETS = [1, 2, 3, 5, 7];

/** Character caps for homepage carousel / offer cards come from FORM_LIMITS (campaign* / offer*). */

function OfferField({
  label,
  hint,
  required,
  maxLength,
  currentLength,
  error,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  maxLength?: number;
  currentLength?: number;
  error?: string;
  children: ReactNode;
}) {
  const length = currentLength ?? 0;
  const overLimit = maxLength != null && length > maxLength;
  return (
    <div className="flex h-full min-w-0 flex-col gap-1.5">
      <div className="flex shrink-0 items-baseline justify-between gap-2">
        <Label className="text-sm font-medium text-slate-800">{label}</Label>
        <div className="flex items-center gap-2 shrink-0">
          {maxLength != null && (
            <span
              className={`text-[10px] font-medium tabular-nums ${
                overLimit ? 'text-red-600' : length >= maxLength ? 'text-amber-600' : 'text-slate-400'
              }`}
            >
              {length}/{maxLength}
            </span>
          )}
          <span className="text-[10px] font-medium text-slate-400">
            {required ? 'Required' : 'Optional'}
          </span>
        </div>
      </div>
      <p className="min-h-[2.5rem] shrink-0 text-[11px] leading-snug text-slate-500">
        {hint || '\u00a0'}
      </p>
      <div className="min-w-0">{children}</div>
      {error ? (
        <p className="text-[11px] leading-tight text-red-600">{error}</p>
      ) : maxLength != null ? (
        <p className="text-[11px] leading-tight text-slate-400">Max {maxLength} characters</p>
      ) : null}
    </div>
  );
}

function OfferBannerImage({ src, alt }: { src?: string | null; alt: string }) {
  const [error, setError] = useState(false);
  const resolvedSrc = useMemo(() => resolvePublicAssetUrl(src), [src]);

  useEffect(() => {
    setError(false);
  }, [resolvedSrc]);

  if (!resolvedSrc || error) {
    return (
      <div className="h-full w-full flex items-center justify-center text-slate-400 bg-slate-100">
        <Tag className="h-8 w-8 text-slate-300" />
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolvedSrc}
      alt={alt}
      className="absolute inset-0 h-full w-full object-cover"
      onError={() => setError(true)}
    />
  );
}

export default function OffersPage() {
  const { formatCurrency, convertFromUSD } = useCurrency();
  const { salonId, salonReady, viewingAll, salons } = useSalon();
  const { requireBranch } = useRequireBranchAction();
  const { toast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [offers, setOffers] = useState<HeroOffer[]>([]);
  const [catalogServices, setCatalogServices] = useState<OfferService[]>([]);
  const [loading, setLoading] = useState(true);
  useSignalPageReady(salonReady && !loading);
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingOffer, setEditingOffer] = useState<HeroOffer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HeroOffer | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<HeroOffer | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formTextErrors, setFormTextErrors] = useState<{
    title?: string;
    subtitle?: string;
    cta_label?: string;
  }>({});
  /** Target branch for create/edit — required when viewing All branches */
  const [formSalonId, setFormSalonId] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');
  const [serviceSearch, setServiceSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState(ALL_CATEGORY_FILTER);
  const [categorySortDirection, setCategorySortDirection] = useState<'asc' | 'desc'>('asc');
  const [activeServiceDay, setActiveServiceDay] = useState(1);
  const [canScrollCategoriesLeft, setCanScrollCategoriesLeft] = useState(false);
  const [canScrollCategoriesRight, setCanScrollCategoriesRight] = useState(false);
  
  // Parent-child navigation state
  const [selectedParent, setSelectedParent] = useState<HeroOffer | null>(null);
  const [bookedCounts, setBookedCounts] = useState<{ [offerId: string]: number }>({});
  const [detailOffer, setDetailOffer] = useState<HeroOffer | null>(null);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const [listStatusFilter, setListStatusFilter] = useState<'all' | 'live' | 'expired' | 'hidden'>('all');
  const [listSearch, setListSearch] = useState('');
  const [businessHoursBySalon, setBusinessHoursBySalon] = useState<
    Record<string, BusinessHoursByWeekday>
  >({});
  const fetchGen = useRef(0);
  const selectedParentRef = useRef<HeroOffer | null>(null);
  const categoryTabsRef = useRef<HTMLDivElement | null>(null);
  const imageDraftDataUrlRef = useRef<string | null>(null);
  const skipDraftPersistRef = useRef(false);
  const dialogOpenRef = useRef(false);
  selectedParentRef.current = selectedParent;

  const writeCampaignQuery = useCallback(
    (campaignId: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (campaignId) params.set('campaign', campaignId);
      else params.delete('campaign');
      const qs = params.toString();
      const nextUrl = qs ? `${pathname}?${qs}` : pathname;
      router.replace(nextUrl, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const navigateToCampaign = useCallback(
    (parent: HeroOffer | null) => {
      setSelectedParent(parent);
      setListStatusFilter('all');
      setListSearch('');
      writeCampaignQuery(parent?.id ?? null);
    },
    [writeCampaignQuery]
  );

  // Restore manage-offer view after reload via ?campaign=<id>
  useEffect(() => {
    if (loading) return;
    const campaignId = searchParams.get('campaign');
    if (!campaignId) {
      if (selectedParentRef.current) setSelectedParent(null);
      return;
    }
    const parent = offers.find((o) => o.id === campaignId && !o.parent_id) || null;
    if (parent) {
      setSelectedParent((prev) => (prev?.id === parent.id ? prev : parent));
      return;
    }
    if (offers.length > 0) {
      writeCampaignQuery(null);
    }
  }, [loading, offers, searchParams, writeCampaignQuery]);

  useEffect(() => {
    // Soft SPA use keeps the draft; a full page reload clears it.
    try {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      if (nav?.type === 'reload') {
        clearOfferCreateDraft(null);
        // Child drafts are keyed by parent id — clear known ones from offers after load,
        // and also sweep any leftover child keys when we can.
        try {
          const toRemove: string[] = [];
          for (let i = 0; i < localStorage.length; i += 1) {
            const key = localStorage.key(i);
            if (key?.startsWith('salon-admin:offer-child-draft:')) toRemove.push(key);
          }
          toRemove.forEach((key) => localStorage.removeItem(key));
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const salonNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const salon of salons) {
      map.set(salon.id, salon.name);
    }
    return map;
  }, [salons]);

  const branchOptions = useMemo(() => {
    return [...salons].sort((a, b) => a.name.localeCompare(b.name));
  }, [salons]);

  const needsBranchPick = viewingAll && !selectedParent && !editingOffer;
  const effectiveSalonId =
    editingOffer?.salon_id ||
    selectedParent?.salon_id ||
    formSalonId ||
    (!viewingAll ? salonId : null);

  // Filter offers into parents and children in memory
  const parentOffers = useMemo(() => {
    return offers.filter((o) => !o.parent_id);
  }, [offers]);

  const childOffers = useMemo(() => {
    if (!selectedParent) return [];
    return offers.filter((o) => o.parent_id === selectedParent.id);
  }, [offers, selectedParent]);

  const listSource = selectedParent ? childOffers : parentOffers;

  const listStats = useMemo(() => {
    let live = 0;
    let expired = 0;
    let hidden = 0;
    for (const offer of listSource) {
      const status = getOfferVisibilityStatus(offer);
      if (status === 'live') live += 1;
      else if (status === 'expired') expired += 1;
      else hidden += 1;
    }
    return { total: listSource.length, live, expired, hidden };
  }, [listSource]);

  const filteredList = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return listSource.filter((offer) => {
      const status = getOfferVisibilityStatus(offer);
      if (listStatusFilter !== 'all' && status !== listStatusFilter) return false;
      if (!q) return true;
      const hay = `${offer.title} ${offer.subtitle || ''} ${offer.cta_label || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [listSource, listStatusFilter, listSearch]);

  const getChildCount = (parentId: string) => {
    return offers.filter((o) => o.parent_id === parentId).length;
  };

  function getSalonLabel(id: string | null | undefined) {
    if (!id) return 'Unknown branch';
    return salonNameById.get(id) || 'Branch';
  }

  function openOfferDetail(offer: HeroOffer) {
    setDetailOffer(offer);
    setDetailSheetOpen(true);
  }

  function handleDetailSheetOpenChange(open: boolean) {
    setDetailSheetOpen(open);
    if (!open) setDetailOffer(null);
  }

  const detailChildOffers = useMemo(() => {
    if (!detailOffer || detailOffer.parent_id) return [];
    return offers.filter((o) => o.parent_id === detailOffer.id);
  }, [offers, detailOffer]);

  const detailChildBookedTotal = useMemo(() => {
    return detailChildOffers.reduce((sum, child) => sum + (bookedCounts[child.id] || 0), 0);
  }, [detailChildOffers, bookedCounts]);

  // Keep detail panel in sync after edits / toggles / deletes
  useEffect(() => {
    if (!detailOffer?.id) return;
    const updated = offers.find((o) => o.id === detailOffer.id);
    if (!updated) {
      setDetailSheetOpen(false);
      setDetailOffer(null);
      return;
    }
    setDetailOffer(updated);
  }, [offers, detailOffer?.id]);

  const catalogCategories = useMemo(() => {
    const byId = new Map<string, string>();
    for (const service of catalogServices) {
      if (service.category_id && service.category_name) {
        byId.set(service.category_id, service.category_name);
      }
    }
    return Array.from(byId.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => {
        const comparison = a.name.localeCompare(b.name);
        return categorySortDirection === 'asc' ? comparison : -comparison;
      });
  }, [catalogServices, categorySortDirection]);

  const searchTerm = serviceSearch.trim().toLowerCase();

  const matchingSearchServices = useMemo(() => {
    if (!searchTerm) return catalogServices;
    return catalogServices.filter((service) => {
      const category = (service.category_name || '').toLowerCase();
      return service.name.toLowerCase().includes(searchTerm) || category.includes(searchTerm);
    });
  }, [catalogServices, searchTerm]);

  const visibleCategories = useMemo(() => {
    if (!searchTerm) return catalogCategories;
    const matchedIds = new Set<string>();
    for (const service of matchingSearchServices) {
      if (service.category_id && service.category_name) matchedIds.add(service.category_id);
    }
    return catalogCategories.filter((category) => matchedIds.has(category.id));
  }, [catalogCategories, matchingSearchServices, searchTerm]);

  const filteredCatalog = useMemo(() => {
    if (categoryFilter === ALL_CATEGORY_FILTER) return matchingSearchServices;
    return matchingSearchServices.filter((service) => service.category_id === categoryFilter);
  }, [matchingSearchServices, categoryFilter]);

  function updateCategoryScrollButtons() {
    const el = categoryTabsRef.current;
    if (!el) {
      setCanScrollCategoriesLeft(false);
      setCanScrollCategoriesRight(false);
      return;
    }
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollCategoriesLeft(el.scrollLeft > 2);
    setCanScrollCategoriesRight(maxScroll > 2 && el.scrollLeft < maxScroll - 2);
  }

  function scrollCategoryTabs(direction: 'left' | 'right') {
    const el = categoryTabsRef.current;
    if (!el) return;
    el.scrollBy({ left: direction === 'left' ? -200 : 200, behavior: 'smooth' });
  }

  useEffect(() => {
    if (categoryFilter === ALL_CATEGORY_FILTER) return;
    if (!visibleCategories.some((category) => category.id === categoryFilter)) {
      setCategoryFilter(ALL_CATEGORY_FILTER);
    }
  }, [visibleCategories, categoryFilter]);

  useEffect(() => {
    const el = categoryTabsRef.current;
    if (!el) return;
    updateCategoryScrollButtons();
    const onScroll = () => updateCategoryScrollButtons();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', updateCategoryScrollButtons);
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', updateCategoryScrollButtons);
    };
  }, [visibleCategories, dialogOpen, categorySortDirection, searchTerm]);

  useEffect(() => {
    if (!salonReady) return;
    void fetchData();
  }, [salonReady, salonId, viewingAll]);

  // Drop inactive / unassigned services from the draft selection once catalog flags load
  useEffect(() => {
    if (!catalogServices.length) return;
    const selectable = new Set(
      catalogServices.filter((s) => isOfferServiceSelectable(s)).map((s) => s.id)
    );
    setForm((prev) => {
      if (!prev.serviceIds.length) return prev;
      const nextIds = prev.serviceIds.filter((id) => selectable.has(id));
      if (nextIds.length === prev.serviceIds.length) return prev;
      const nextDayMap: { [serviceId: string]: number[] } = {};
      for (const id of nextIds) {
        if (prev.serviceDayMap[id]?.length) nextDayMap[id] = prev.serviceDayMap[id];
      }
      return { ...prev, serviceIds: nextIds, serviceDayMap: nextDayMap };
    });
  }, [catalogServices]);

  // Keep parent selection valid when switching branch context
  useEffect(() => {
    if (!selectedParent) return;
    const stillVisible = offers.some((o) => o.id === selectedParent.id);
    if (!stillVisible) navigateToCampaign(null);
  }, [offers, selectedParent, navigateToCampaign]);

  async function fetchData(silent = false) {
    const gen = ++fetchGen.current;
    try {
      if (!silent && offers.length === 0) setLoading(true);
      const scopedSalonId = viewingAll ? undefined : salonId || undefined;
      const [offerRowsRaw, serviceRowsRaw, categoryRowsRaw, professionalsRaw] = await Promise.all([
        api.offers(scopedSalonId),
        // includeInactive so offer picker can show Inactive (disabled) cards
        api.services(scopedSalonId, true),
        api.categories(scopedSalonId),
        api.professionals(scopedSalonId, false).catch(() => []),
      ]);
      const offerRows = asList<any>(offerRowsRaw);
      const serviceRows = asList<any>(serviceRowsRaw);
      const categoryNameById = new Map<string, string>();
      for (const category of asList<{ id: string; name: string }>(categoryRowsRaw)) {
        if (category?.id && category?.name) categoryNameById.set(category.id, category.name);
      }
      if (gen !== fetchGen.current) return;

      const byCategoryId = new Map<string, string[]>();
      for (const row of serviceRows) {
        const catId = row.category_id ? String(row.category_id) : '';
        if (!catId || !row.id) continue;
        const list = byCategoryId.get(catId);
        if (list) list.push(String(row.id));
        else byCategoryId.set(catId, [String(row.id)]);
      }
      const assignedServiceIds = new Set<string>();
      for (const pro of asList<any>(professionalsRaw)) {
        if (!isServiceActiveFlag(pro.is_active)) continue;
        const specs = asList<any>(pro.specializations || pro.professional_specializations);
        for (const spec of specs) {
          const catId = spec.category_id ? String(spec.category_id) : '';
          if (!catId) continue;
          const excluded = new Set(parseExcludedServiceIds(spec.excluded_service_ids));
          for (const serviceId of byCategoryId.get(catId) || []) {
            if (!excluded.has(serviceId)) assignedServiceIds.add(serviceId);
          }
        }
      }

      const mapped: HeroOffer[] = (offerRows || []).map((row: any) => {
        const links = [...(row.hero_offer_services || row.services || [])].sort(
          (a: any, b: any) => (a.sort_order || 0) - (b.sort_order || 0)
        );
        return {
          id: row.id,
          salon_id: row.salon_id,
          title: row.title,
          subtitle: row.subtitle,
          cta_label: row.cta_label,
          image_url: row.image_url,
          discount_percent: Number(row.discount_percent) || 0,
          sort_order: row.sort_order || 0,
          is_active: row.is_active !== false && row.is_active !== 0 && row.is_active !== "0",
          parent_id: row.parent_id || null,
          total_days: Number(row.total_days) || 1,
          starts_at: row.starts_at || null,
          ends_at: row.ends_at || null,
          allowed_payment_methods: normalizePaymentMethods(row.allowed_payment_methods),
          reschedule_allowed: row.reschedule_allowed !== false,
          cancel_allowed: row.cancel_allowed !== false,
          reschedule_policy_override: row.reschedule_policy_override === true,
          cancel_policy_override: row.cancel_policy_override === true,
          services: links.map((link: any) => {
            const serviceId = link.service_id || link.serviceId || link.services?.id;
            const catalog = (serviceRows || []).find((s: any) => s.id === serviceId) || link.services || {};
            return {
              ...catalog,
              id: serviceId || catalog.id,
              day_number: link.day_number || link.dayNumber || 1,
            };
          }).filter((s: any) => s.id),
        };
      });

      setOffers(mapped);

      const salonIds = Array.from(new Set(mapped.map((o) => o.salon_id).filter(Boolean)));
      if (salonIds.length > 0) {
        const salonHourRows = (await Promise.all(salonIds.map((id) => api.salon(id).catch(() => null)))).filter(Boolean) as any[];
        if (gen === fetchGen.current && salonHourRows) {
          const hoursMap: Record<string, BusinessHoursByWeekday> = {};
          for (const salon of salonHourRows) {
            hoursMap[salon.id] = parseBusinessHoursPayload(salon.business_hours);
          }
          setBusinessHoursBySalon((prev) => ({ ...prev, ...hoursMap }));
        }
      }
      
      // SQL aggregates for booked counts — never download appointment ledger for badges
      const countFrom = historyStartDate(readStoredHistoryMonths());
      try {
        const bookedRes = (await api.offerBookedCounts(
          { from: countFrom },
          viewingAll ? undefined : salonId || undefined
        )) as { counts?: Record<string, number> };
        if (gen !== fetchGen.current) return;
        setBookedCounts(bookedRes?.counts || {});
      } catch {
        if (gen === fetchGen.current) setBookedCounts({});
      }

      const currentParent = selectedParentRef.current;
      if (currentParent) {
        const updatedParent = mapped.find(p => p.id === currentParent.id);
        if (updatedParent) {
          setSelectedParent(updatedParent);
        }
      }

      setCatalogServices(
        (serviceRows || []).map((row: any) => {
          const categoryId = row.category_id ? String(row.category_id) : null;
          const id = String(row.id);
          return {
            id,
            name: row.name,
            price_from: row.price_from,
            duration_minutes: row.duration_minutes,
            category_id: categoryId,
            category_name: categoryId ? categoryNameById.get(categoryId) || null : null,
            is_active: isServiceActiveFlag(row.is_active),
            has_pro: assignedServiceIds.has(id),
          };
        })
      );
    } catch (error: any) {
      if (gen !== fetchGen.current) return;
      toast({
        title: 'Error',
        description: error.message || 'Failed to load offers.',
        variant: 'destructive',
      });
    } finally {
      if (gen === fetchGen.current && !silent) setLoading(false);
    }
  }

  function servicesFromForm(): HeroOffer['services'] {
    const list: HeroOffer['services'] = [];
    for (const id of form.serviceIds) {
      const service = catalogServices.find((item) => item.id === id);
      if (!service) continue;
      const days = form.serviceDayMap[id]?.length ? form.serviceDayMap[id] : [1];
      for (const day of days) {
        list.push({ ...service, day_number: day });
      }
    }
    return list;
  }

  function buildTextFieldErrors(
    next: Pick<OfferFormState, 'title' | 'subtitle' | 'cta_label'>,
    isChildOffer: boolean
  ) {
    const titleMax = isChildOffer ? FORM_LIMITS.offerTitle.max : FORM_LIMITS.campaignTitle.max;
    const subtitleMax = isChildOffer ? FORM_LIMITS.offerSubtitle.max : FORM_LIMITS.campaignSubtitle.max;
    const errors: { title?: string; subtitle?: string; cta_label?: string } = {};
    if (next.title.length > titleMax) {
      errors.title = `Must be ${titleMax} characters or fewer`;
    }
    if (next.subtitle.length > subtitleMax) {
      errors.subtitle = `Must be ${subtitleMax} characters or fewer`;
    }
    if (!isChildOffer && next.cta_label.length > FORM_LIMITS.campaignCta.max) {
      errors.cta_label = `Must be ${FORM_LIMITS.campaignCta.max} characters or fewer`;
    }
    return errors;
  }

  function resetOfferDialogState() {
    setEditingOffer(null);
    setForm(emptyForm);
    setFormTextErrors({});
    setFormSalonId(null);
    setImageFile(null);
    setImagePreview('');
    imageDraftDataUrlRef.current = null;
    setServiceSearch('');
    setCategoryFilter(ALL_CATEGORY_FILTER);
    setCategorySortDirection('asc');
    setActiveServiceDay(1);
  }

  function persistCreateDraftFromState() {
    if (editingOffer) return;
    const parentId = selectedParent?.id || null;
    const isChild = Boolean(selectedParent);
    const draftPayload = {
      form: { ...form },
      formSalonId,
      imageDataUrl: imageDraftDataUrlRef.current || (form.image_url ? form.image_url : null),
      imageName: imageFile?.name || null,
      activeServiceDay,
      serviceSearch,
      categoryFilter,
      categorySortDirection,
    };
    if (offerCreateDraftHasContent(draftPayload, isChild)) {
      saveOfferCreateDraft(parentId, draftPayload);
    } else {
      clearOfferCreateDraft(parentId);
    }
  }

  function handleOfferDialogOpenChange(open: boolean) {
    if (open) {
      dialogOpenRef.current = true;
      setDialogOpen(true);
      return;
    }
    // Guard against Cancel + Radix both firing close
    if (!dialogOpenRef.current) return;
    dialogOpenRef.current = false;

    if (!editingOffer && !skipDraftPersistRef.current) {
      persistCreateDraftFromState();
    }
    skipDraftPersistRef.current = false;
    resetOfferDialogState();
    setDialogOpen(false);
  }

  async function applyCreateDraft(draft: OfferCreateDraft, fallbackSalonId: string | null) {
    const isChild = Boolean(selectedParent);
    const titleMax = isChild ? FORM_LIMITS.offerTitle.max : FORM_LIMITS.campaignTitle.max;
    const subtitleMax = isChild ? FORM_LIMITS.offerSubtitle.max : FORM_LIMITS.campaignSubtitle.max;
    const nextForm = {
      ...emptyForm,
      ...draft.form,
      title: String(draft.form.title || '').slice(0, titleMax),
      subtitle: String(draft.form.subtitle || '').slice(0, subtitleMax),
      cta_label: String(draft.form.cta_label || '').slice(
        0,
        isChild ? 100 : FORM_LIMITS.campaignCta.max
      ),
      serviceIds: draft.form.serviceIds || [],
      serviceDayMap: draft.form.serviceDayMap || {},
    };
    setForm(nextForm);
    setFormTextErrors(buildTextFieldErrors(nextForm, isChild));
    setFormSalonId(draft.formSalonId || fallbackSalonId);
    setServiceSearch(draft.serviceSearch || '');
    setCategoryFilter(draft.categoryFilter || ALL_CATEGORY_FILTER);
    setCategorySortDirection(draft.categorySortDirection || 'asc');
    setActiveServiceDay(
      Math.min(
        Math.max(1, draft.activeServiceDay || 1),
        Math.max(1, Number(draft.form.total_days) || 1)
      )
    );

    const imageData = draft.imageDataUrl;
    if (imageData?.startsWith('data:')) {
      const file = await dataUrlToFile(imageData, draft.imageName || 'banner.jpg');
      if (file) {
        setImageFile(file);
        setImagePreview(imageData);
        imageDraftDataUrlRef.current = imageData;
        setForm((prev) => ({ ...prev, image_url: '' }));
        return;
      }
    }
    if (imageData && /^https?:\/\//i.test(imageData)) {
      setImageFile(null);
      setImagePreview(imageData);
      imageDraftDataUrlRef.current = imageData;
      setForm((prev) => ({ ...prev, image_url: imageData }));
      return;
    }
    setImageFile(null);
    setImagePreview('');
    imageDraftDataUrlRef.current = null;
  }

  function openCreate() {
    if (!requireBranch(selectedParent ? 'create an offer' : 'create a campaign')) return;
    setEditingOffer(null);
    const defaultSalonId = selectedParent?.salon_id || (!viewingAll ? salonId : null);
    const parentId = selectedParent?.id || null;
    const isChild = Boolean(selectedParent);
    const draft = loadOfferCreateDraft(parentId);

    if (draft && offerCreateDraftHasContent(draft, isChild)) {
      dialogOpenRef.current = true;
      setDialogOpen(true);
      void applyCreateDraft(draft, defaultSalonId);
      return;
    }

    setFormSalonId(defaultSalonId);
    setForm({
      ...emptyForm,
      cta_label: selectedParent ? 'Book Now' : 'View Offers',
    });
    setFormTextErrors({});
    setImageFile(null);
    setImagePreview('');
    imageDraftDataUrlRef.current = null;
    setServiceSearch('');
    setCategoryFilter(ALL_CATEGORY_FILTER);
    setCategorySortDirection('asc');
    setActiveServiceDay(1);
    dialogOpenRef.current = true;
    setDialogOpen(true);
  }

  function openEdit(offer: HeroOffer) {
    if (!requireBranch('edit this offer')) return;
    // Persist any in-progress create draft before switching into edit
    if (!editingOffer && dialogOpen) {
      persistCreateDraftFromState();
    }
    setEditingOffer(offer);
    setFormSalonId(offer.salon_id);
    const isChildOffer = Boolean(selectedParent);
    const titleMax = isChildOffer ? FORM_LIMITS.offerTitle.max : FORM_LIMITS.campaignTitle.max;
    const subtitleMax = isChildOffer ? FORM_LIMITS.offerSubtitle.max : FORM_LIMITS.campaignSubtitle.max;
    const nextForm = {
      title: (offer.title || '').slice(0, titleMax),
      subtitle: (offer.subtitle || '').slice(0, subtitleMax),
      cta_label: (offer.cta_label || (selectedParent ? 'Book Now' : 'View Offers')).slice(
        0,
        isChildOffer ? 100 : FORM_LIMITS.campaignCta.max
      ),
      discount_percent: offer.discount_percent || 0,
      is_active: offer.is_active,
      image_url: offer.image_url,
      serviceIds: Array.from(new Set(offer.services.map((service) => service.id))),
      total_days: offer.total_days || 1,
      serviceDayMap: offer.services.reduce((acc, s) => {
        const day = s.day_number || 1;
        const days = acc[s.id] || [];
        if (!days.includes(day)) days.push(day);
        days.sort((a, b) => a - b);
        acc[s.id] = days;
        return acc;
      }, {} as { [id: string]: number[] }),
      starts_on: (() => {
        const raw = toDateInputValue(offer.starts_at);
        return raw || '';
      })(),
      ends_on: (() => {
        const startRaw = toDateInputValue(offer.starts_at);
        const endRaw = toDateInputValue(offer.ends_at);
        if (!endRaw && !startRaw) return '';
        const today = todayDateInput();
        const start = startRaw || today;
        return endRaw || minEndDateFromStart(start, offer.total_days || 1);
      })(),
      allow_cash: normalizePaymentMethods(offer.allowed_payment_methods).includes('cash'),
      allow_card: normalizePaymentMethods(offer.allowed_payment_methods).includes('card'),
      reschedule_allowed: offer.reschedule_allowed !== false,
      cancel_allowed: offer.cancel_allowed !== false,
      reschedule_policy_override: offer.reschedule_policy_override === true,
      cancel_policy_override: offer.cancel_policy_override === true,
    };
    setForm(nextForm);
    setFormTextErrors({});
    if (
      (offer.title || '').length > titleMax ||
      (offer.subtitle || '').length > subtitleMax ||
      (!isChildOffer && (offer.cta_label || '').length > FORM_LIMITS.campaignCta.max)
    ) {
      toast({
        title: 'Text trimmed to fit',
        description: 'Some fields were longer than the new character limits and were shortened for the homepage layout.',
      });
    }
    setImageFile(null);
    setImagePreview(resolvePublicAssetUrl(offer.image_url) || offer.image_url || '');
    imageDraftDataUrlRef.current = offer.image_url || null;
    setServiceSearch('');
    setCategoryFilter(ALL_CATEGORY_FILTER);
    setCategorySortDirection('asc');
    setActiveServiceDay(1);
    dialogOpenRef.current = true;
    setDialogOpen(true);
  }

  function toggleService(id: string) {
    const service = catalogServices.find((item) => item.id === id);
    const serviceMins = Number(service?.duration_minutes) || 0;
    const hours =
      (effectiveSalonId && businessHoursBySalon[effectiveSalonId]) ||
      parseBusinessHoursPayload(null);
    // Hard cap = longest open day (must fit at least one open day).
    const capacity = longestOpenDayMinutes(hours);

    setForm((prev) => {
      const targetDay = Math.min(Math.max(1, activeServiceDay), prev.total_days);
      const days = prev.serviceDayMap[id] || [];
      const onThisDay = days.includes(targetDay);
      const nextDayMap = { ...prev.serviceDayMap };

      // Allow removing a blocked service; block only new selections
      if (
        service &&
        !isOfferServiceSelectable(service) &&
        !onThisDay
      ) {
        toast({
          title: service.is_active === false ? 'Inactive service' : 'No professional assigned',
          description:
            service.is_active === false
              ? 'Activate this service on the Services page before adding it to an offer.'
              : 'Assign an active professional who can perform this service first.',
          variant: 'destructive',
        });
        return prev;
      }

      if (onThisDay) {
        const nextDays = days.filter((day) => day !== targetDay);
        if (nextDays.length === 0) {
          delete nextDayMap[id];
          return {
            ...prev,
            serviceIds: prev.serviceIds.filter((serviceId) => serviceId !== id),
            serviceDayMap: nextDayMap,
          };
        }
        nextDayMap[id] = nextDays;
        return { ...prev, serviceDayMap: nextDayMap };
      }

      if (capacity > 0) {
        const usedOnVisit = prev.serviceIds.reduce((sum, sid) => {
          if (!(prev.serviceDayMap[sid] || []).includes(targetDay)) return sum;
          const svc = catalogServices.find((item) => item.id === sid);
          return sum + (Number(svc?.duration_minutes) || 0);
        }, 0);
        if (usedOnVisit + serviceMins > capacity) {
          toast({
            title: 'Visit duration limit',
            description: `Visit ${targetDay} can have at most ${formatMinutesAsDuration(capacity)} (longest open business day). Remove a service or pick a shorter one.`,
            variant: 'destructive',
          });
          return prev;
        }
      }

      nextDayMap[id] = [...days, targetDay].sort((a, b) => a - b);
      return {
        ...prev,
        serviceIds: prev.serviceIds.includes(id) ? prev.serviceIds : [...prev.serviceIds, id],
        serviceDayMap: nextDayMap,
      };
    });
  }

  function removeService(id: string) {
    toggleService(id);
  }

  function setOfferDuration(days: number) {
    const val = Math.min(30, Math.max(1, days));
    setForm((prev) => {
      const nextDayMap: { [serviceId: string]: number[] } = {};
      const nextIds: string[] = [];
      for (const id of prev.serviceIds) {
        const kept = (prev.serviceDayMap[id] || []).filter((day) => day <= val);
        if (kept.length > 0) {
          nextDayMap[id] = kept;
          nextIds.push(id);
        }
      }
      const ends_on =
        prev.starts_on && prev.ends_on
          ? clampOfferEndDate(prev.starts_on, prev.ends_on, val)
          : prev.ends_on;
      return {
        ...prev,
        total_days: val,
        serviceIds: nextIds,
        serviceDayMap: nextDayMap,
        ends_on,
      };
    });
    setActiveServiceDay((prev) => Math.min(prev, val));
  }

  async function uploadImage(file: File, targetSalonId: string) {
    const maxSize = 1.5 * 1024 * 1024;
    if (file.size > maxSize) {
      throw new Error('Image must be smaller than 1.5MB');
    }
    const uploaded = (await api.upload(file, 'salon-images', targetSalonId)) as any;
    return uploaded.publicUrl || uploaded.public_url || uploaded.url;
  }

  async function handleSave() {
    const targetSalonId =
      editingOffer?.salon_id ||
      selectedParent?.salon_id ||
      formSalonId ||
      (!viewingAll ? salonId : null);

    if (!targetSalonId) {
      toast({
        title: 'Choose a branch',
        description: 'Select which branch this campaign belongs to before saving.',
        variant: 'destructive',
      });
      return;
    }

    if (!form.title.trim()) {
      setFormTextErrors((prev) => ({
        ...prev,
        title: selectedParent ? 'Offer name is required' : 'Campaign name is required',
      }));
      toast({ title: 'Title required', description: 'Give this offer a name customers will see.', variant: 'destructive' });
      return;
    }

    const titleMax = selectedParent ? FORM_LIMITS.offerTitle.max : FORM_LIMITS.campaignTitle.max;
    const subtitleMax = selectedParent ? FORM_LIMITS.offerSubtitle.max : FORM_LIMITS.campaignSubtitle.max;
    const textErrors: { title?: string; subtitle?: string; cta_label?: string } = {};
    if (form.title.trim().length > titleMax) {
      textErrors.title = `Must be ${titleMax} characters or fewer`;
    }
    if (form.subtitle.trim().length > subtitleMax) {
      textErrors.subtitle = `Must be ${subtitleMax} characters or fewer`;
    }
    if (!selectedParent && form.cta_label.trim().length > FORM_LIMITS.campaignCta.max) {
      textErrors.cta_label = `Must be ${FORM_LIMITS.campaignCta.max} characters or fewer`;
    }
    if (Object.keys(textErrors).length > 0) {
      setFormTextErrors(textErrors);
      toast({
        title: 'Text too long',
        description: 'Shorten the highlighted fields so the homepage layout does not break.',
        variant: 'destructive',
      });
      return;
    }
    setFormTextErrors({});

    // Validate campaign title uniqueness for parent banners (per branch)
    if (!selectedParent) {
      const currentSlug = slugify(form.title);
      const isDuplicate = offers.some(
        (o) =>
          !o.parent_id &&
          o.salon_id === targetSalonId &&
          o.id !== editingOffer?.id &&
          slugify(o.title) === currentSlug
      );
      if (isDuplicate) {
        toast({
          title: 'Duplicate Campaign Name',
          description: 'A campaign with this name already exists for this branch. Please choose a unique title.',
          variant: 'destructive',
        });
        return;
      }
    }
    
    // Services checklist is required ONLY for Child Offers
    if (selectedParent) {
      const blockedSelected = form.serviceIds
        .map((id) => catalogServices.find((s) => s.id === id))
        .filter((s): s is OfferService => {
          if (!s) return false;
          return !isOfferServiceSelectable(s);
        });
      if (blockedSelected.length > 0) {
        toast({
          title: 'Unbookable services selected',
          description:
            'Remove inactive or unassigned services from this offer before saving.',
          variant: 'destructive',
        });
        return;
      }

      const totalDays = Math.max(1, Number(form.total_days) || 1);
      const emptyDays: number[] = [];
      for (let day = 1; day <= totalDays; day += 1) {
        const hasService = form.serviceIds.some((id) =>
          (form.serviceDayMap[id] || []).includes(day)
        );
        if (!hasService) emptyDays.push(day);
      }

      if (form.serviceIds.length === 0 || emptyDays.length === totalDays) {
        toast({
          title: 'Select services',
          description: 'Add at least one service to this offer.',
          variant: 'destructive',
        });
        return;
      }

      if (emptyDays.length > 0) {
        const dayList =
          emptyDays.length === 1
            ? `Visit ${emptyDays[0]}`
            : emptyDays.length === 2
              ? `Visit ${emptyDays[0]} and Visit ${emptyDays[1]}`
              : `Visits ${emptyDays.join(', ')}`;
        toast({
          title: 'Every visit needs a service',
          description: `${dayList} still empty. Add at least one service to each visit before saving.`,
          variant: 'destructive',
        });
        if (totalDays > 1) setActiveServiceDay(emptyDays[0]);
        return;
      }
    }
    if (selectedParent) {
      const pct = Number(form.discount_percent) || 0;
      if (pct < 0 || pct > 100) {
        toast({
          title: 'Invalid discount',
          description: 'Discount percent must be between 0 and 100.',
          variant: 'destructive',
        });
        return;
      }

      // Offer window / visit-budget rules are enforced by saveOffer on the API
    }
    if (!editingOffer && !imageFile && !form.image_url) {
      toast({ title: 'Photo required', description: 'Upload a banner image customers will see.', variant: 'destructive' });
      return;
    }

    try {
      setSaving(true);
      const imageUrl = imageFile ? await uploadImage(imageFile, targetSalonId) : form.image_url;
      const childPaymentMethods: PaymentMethodOption[] = [];
      if (form.allow_cash) childPaymentMethods.push('cash');
      if (form.allow_card) childPaymentMethods.push('card');
      const payload = {
        salon_id: targetSalonId,
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        cta_label: selectedParent ? 'Book Now' : (form.cta_label.trim() || 'View Offers'),
        image_url: imageUrl,
        discount_percent: selectedParent
          ? Math.min(100, Math.max(0, Number(form.discount_percent) || 0))
          : 0,
        is_active: form.is_active,
        parent_id: selectedParent ? selectedParent.id : null,
        total_days: selectedParent ? (Number(form.total_days) || 1) : 1,
        starts_at: selectedParent && form.starts_on ? startOfLocalDayIso(form.starts_on) : null,
        ends_at: selectedParent && form.ends_on ? endOfLocalDayIso(form.ends_on) : null,
        allowed_payment_methods: selectedParent
          ? normalizePaymentMethods(childPaymentMethods)
          : ['cash', 'card'],
        payment_methods: selectedParent
          ? (form.allow_cash && form.allow_card
              ? 'both'
              : form.allow_card
                ? 'card'
                : form.allow_cash
                  ? 'cash'
                  : 'both')
          : 'both',
        reschedule_allowed: selectedParent ? form.reschedule_allowed !== false : true,
        cancel_allowed: selectedParent ? form.cancel_allowed !== false : true,
        reschedule_policy_override: selectedParent
          ? form.reschedule_allowed === true && form.reschedule_policy_override === true
          : false,
        cancel_policy_override: selectedParent
          ? form.cancel_allowed === true && form.cancel_policy_override === true
          : false,
        updated_at: new Date().toISOString(),
      };

      const siblingCount = offers.filter((o) => {
        if (o.salon_id !== targetSalonId) return false;
        if (selectedParent) return o.parent_id === selectedParent.id;
        return !o.parent_id;
      }).length;

      let offerId = editingOffer?.id;
      const serviceLinks: { serviceId: string; dayNumber?: number }[] = [];
      if (selectedParent && form.serviceIds.length > 0) {
        for (const serviceId of form.serviceIds) {
          const days = form.serviceDayMap[serviceId]?.length ? form.serviceDayMap[serviceId] : [1];
          for (const day of days) {
            serviceLinks.push({ serviceId, dayNumber: day });
          }
        }
      }
      const saved = editingOffer
        ? ((await api.updateOffer(editingOffer.id, { ...payload, services: serviceLinks })) as any)
        : ((await api.createOffer({ ...payload, sort_order: siblingCount, services: serviceLinks }, targetSalonId)) as any);
      offerId = saved?.id || offerId;
      if (!offerId) {
        throw new Error('Offer could not be saved.');
      }

      const nextOffer: HeroOffer = {
        id: offerId,
        salon_id: targetSalonId,
        title: payload.title,
        subtitle: payload.subtitle,
        cta_label: payload.cta_label,
        image_url: payload.image_url,
        discount_percent: payload.discount_percent,
        sort_order: editingOffer?.sort_order ?? siblingCount,
        is_active: payload.is_active,
        parent_id: payload.parent_id,
        total_days: payload.total_days,
        starts_at: payload.starts_at,
        ends_at: payload.ends_at,
        allowed_payment_methods: normalizePaymentMethods(payload.allowed_payment_methods),
        reschedule_allowed: payload.reschedule_allowed,
        cancel_allowed: payload.cancel_allowed,
        reschedule_policy_override: payload.reschedule_policy_override,
        cancel_policy_override: payload.cancel_policy_override,
        services: selectedParent ? servicesFromForm() : [],
      };

      setOffers((prev) => {
        const exists = prev.some((item) => item.id === offerId);
        if (exists) {
          return prev.map((item) => (item.id === offerId ? { ...item, ...nextOffer } : item));
        }
        return [...prev, nextOffer];
      });
      toast({ title: editingOffer ? 'Offer updated' : 'Offer created' });
      if (!editingOffer) {
        clearOfferCreateDraft(selectedParent?.id || null);
      }
      skipDraftPersistRef.current = true;
      dialogOpenRef.current = false;
      resetOfferDialogState();
      setDialogOpen(false);
      void fetchData(true);
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to save offer.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const removing = deleteTarget;
    const snapshot = offers;
    setDeleteTarget(null);
    setOffers((prev) =>
      prev.filter((item) => item.id !== removing.id && item.parent_id !== removing.id)
    );
    setBookedCounts((prev) => {
      const next = { ...prev };
      delete next[removing.id];
      return next;
    });
    if (selectedParent && removing.id === selectedParent.id) {
      navigateToCampaign(null);
    }
    try {
      await api.deleteOffer(removing.id);
      toast({ title: 'Offer deleted' });
      void fetchData(true);
    } catch (error: any) {
      setOffers(snapshot);
      toast({
        title: 'Error',
        description: error.message || 'Failed to delete offer.',
        variant: 'destructive',
      });
    }
  }

  async function toggleActive(offer: HeroOffer) {
    try {
      await api.updateOffer(offer.id, {
        is_active: !offer.is_active,
        salon_id: offer.salon_id,
      });
      setOffers((prev) =>
        prev.map((item) => (item.id === offer.id ? { ...item, is_active: !item.is_active } : item))
      );
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to update offer.',
        variant: 'destructive',
      });
    }
  }

  function requestToggleActive(offer: HeroOffer) {
    if (
      !requireBranch(
        offer.is_active ? 'deactivate this offer' : 'activate this offer',
      )
    ) {
      return;
    }
    if (offer.is_active) {
      setDeactivateTarget(offer);
      return;
    }
    void toggleActive(offer);
  }

  function confirmDeactivate() {
    if (!deactivateTarget) return;
    const offer = deactivateTarget;
    setDeactivateTarget(null);
    void toggleActive(offer);
  }

  const selectedServices = form.serviceIds
    .map((id) => catalogServices.find((item) => item.id === id))
    .filter((service): service is OfferService => Boolean(service));
  const selectedAssignmentCount = form.serviceIds.reduce(
    (sum, id) => sum + (form.serviceDayMap[id]?.length || 0),
    0
  );
  const selectedServiceTotal = form.serviceIds.reduce((sum, id) => {
    const service = catalogServices.find((item) => item.id === id);
    const times = form.serviceDayMap[id]?.length || 0;
    return sum + (Number(service?.price_from) || 0) * times;
  }, 0);
  const discountedTotal = selectedServiceTotal - selectedServiceTotal * ((Number(form.discount_percent) || 0) / 100);
  const activeDayNumber = form.total_days > 1 ? activeServiceDay : 1;
  const activeDayServices = selectedServices.filter((service) =>
    (form.serviceDayMap[service.id] || []).includes(activeDayNumber)
  );

  const offerTotalDays = Math.max(1, Number(form.total_days) || 1);
  const daysMissingServices = selectedParent
    ? Array.from({ length: offerTotalDays }, (_, i) => i + 1).filter(
        (day) =>
          !form.serviceIds.some((id) => (form.serviceDayMap[id] || []).includes(day))
      )
    : [];
  const allDaysHaveServices = daysMissingServices.length === 0;

  const minutesByVisit = useMemo(() => {
    const map: Record<number, number> = {};
    for (let day = 1; day <= offerTotalDays; day += 1) {
      map[day] = form.serviceIds.reduce((sum, id) => {
        if (!(form.serviceDayMap[id] || []).includes(day)) return sum;
        const service = catalogServices.find((item) => item.id === id);
        return sum + (Number(service?.duration_minutes) || 0);
      }, 0);
    }
    return map;
  }, [catalogServices, form.serviceDayMap, form.serviceIds, offerTotalDays]);

  const activeSalonHours =
    (effectiveSalonId && businessHoursBySalon[effectiveSalonId]) ||
    parseBusinessHoursPayload(null);

  const visitBudget = useMemo(() => {
    if (!selectedParent) {
      return {
        capacityMinutes: 0,
        shortestMinutes: 0,
        longestMinutes: 0,
        visits: [] as ReturnType<typeof buildOfferVisitBudgets>['visits'],
      };
    }
    return buildOfferVisitBudgets({
      totalVisits: offerTotalDays,
      minutesByVisit,
      businessHours: activeSalonHours,
    });
  }, [selectedParent, offerTotalDays, minutesByVisit, activeSalonHours]);

  const visitsOverHardBudget = useMemo(
    () => visitBudget.visits.filter((row) => row.overBudget).map((row) => row.visitNumber),
    [visitBudget.visits]
  );

  const visitBudgetByNumber = useMemo(() => {
    const map = new Map<number, (typeof visitBudget.visits)[number]>();
    for (const row of visitBudget.visits) map.set(row.visitNumber, row);
    return map;
  }, [visitBudget.visits]);

  const todayStr = todayDateInput();
  const startDateMin =
    editingOffer && form.starts_on && form.starts_on < todayStr ? form.starts_on : todayStr;
  // Create: end cannot be before today. Edit: allow past end (expired offers stay editable);
  // still enforce the visit-window floor from start + visit count.
  const endDateMin = form.starts_on
    ? (() => {
        const afterStart = minEndDateFromStart(form.starts_on, form.total_days);
        if (editingOffer) {
          // Keep an existing past end date selectable in the picker
          if (form.ends_on && form.ends_on < afterStart) return form.ends_on;
          return afterStart;
        }
        return afterStart > todayStr ? afterStart : todayStr;
      })()
    : todayStr;
  const endDateMax = form.starts_on ? maxEndDateFromStart(form.starts_on) : undefined;
  const minEndForVisits = form.starts_on
    ? minEndDateFromStart(form.starts_on, form.total_days)
    : '';

  const paymentMethodsValid = !selectedParent || form.allow_cash || form.allow_card;
  const datesValid =
    !selectedParent ||
    (Boolean(form.starts_on) &&
      Boolean(form.ends_on) &&
      (editingOffer || form.starts_on >= todayStr) &&
      // New offers must end today or later; edits may keep an expired window
      (editingOffer || form.ends_on >= todayStr) &&
      (!minEndForVisits || form.ends_on >= minEndForVisits) &&
      (!endDateMax || form.ends_on <= endDateMax));
  const budgetsOk =
    !selectedParent ||
    (visitBudget.capacityMinutes > 0 &&
      visitBudget.visits.every((row) => !row.overBudget));

  const hasRequiredOfferBasics =
    form.title.trim().length > 0 &&
    (editingOffer || Boolean(imageFile || form.image_url)) &&
    Boolean(effectiveSalonId) &&
    (!selectedParent ||
      ((Number(form.discount_percent) || 0) >= 0 &&
        (Number(form.discount_percent) || 0) <= 100 &&
        allDaysHaveServices &&
        paymentMethodsValid &&
        datesValid &&
        budgetsOk));
  const canSaveOffer = hasRequiredOfferBasics;

  // Ensure hours exist for the branch we're creating under
  useEffect(() => {
    if (!effectiveSalonId || businessHoursBySalon[effectiveSalonId]) return;
    let cancelled = false;
    void (async () => {
      const data = (await api.salon(effectiveSalonId).catch(() => null)) as any;
      if (cancelled || !data) return;
      setBusinessHoursBySalon((prev) => ({
        ...prev,
        [data.id]: parseBusinessHoursPayload(data.business_hours),
      }));
    })();
    return () => {
      cancelled = true;
    };
  }, [effectiveSalonId, businessHoursBySalon]);

  function handleImagePick(file: File | undefined) {
    if (!file) return;
    const maxSizeMB = 1.5;
    const maxSize = maxSizeMB * 1024 * 1024;
    if (file.size > maxSize) {
      toast({
        title: 'Image too large',
        description: `Please choose an image smaller than ${maxSizeMB}MB.`,
        variant: 'destructive',
      });
      return;
    }
    setImageFile(file);
    const objectUrl = URL.createObjectURL(file);
    setImagePreview(objectUrl);
    void fileToDataUrl(file)
      .then((dataUrl) => {
        imageDraftDataUrlRef.current = dataUrl;
      })
      .catch(() => {
        imageDraftDataUrlRef.current = null;
      });
  }

  const itemNoun = selectedParent ? 'offer' : 'banner';
  const statusTabs: Array<{
    key: typeof listStatusFilter;
    label: string;
    count: number;
  }> = [
    { key: 'all', label: selectedParent ? 'All Offers' : 'All Banners', count: listStats.total },
    { key: 'live', label: 'Live', count: listStats.live },
    { key: 'expired', label: 'Expired', count: listStats.expired },
    { key: 'hidden', label: 'Inactive', count: listStats.hidden },
  ];

  const kpiCards = [
    {
      key: 'total',
      label: selectedParent ? 'Total Offers' : 'Total Banners',
      value: listStats.total,
      icon: LayoutGrid,
      tone: 'bg-[var(--admin-blue-soft)] text-[var(--admin-blue)]',
      valueClass: 'text-[var(--admin-blue-strong)]',
    },
    {
      key: 'live',
      label: selectedParent ? 'Live Offers' : 'Live Banners',
      value: listStats.live,
      icon: Play,
      tone: 'bg-emerald-50 text-emerald-600',
      valueClass: 'text-emerald-700',
    },
    {
      key: 'expired',
      label: 'Expired',
      value: listStats.expired,
      icon: Clock3,
      tone: 'bg-amber-50 text-amber-600',
      valueClass: 'text-amber-700',
    },
    {
      key: 'hidden',
      label: 'Inactive',
      value: listStats.hidden,
      icon: Pause,
      tone: 'bg-slate-100 text-slate-500',
      valueClass: 'text-slate-700',
    },
  ] as const;

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              {selectedParent && (
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 shrink-0 rounded-lg border-[var(--admin-border)] bg-white text-slate-600 shadow-sm hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/30"
                  onClick={() => navigateToCampaign(null)}
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              )}
              <div className="min-w-0">
                <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight truncate">
                  {selectedParent ? selectedParent.title : 'Campaign Banners'}
                </h1>
                <p className="text-sm text-slate-500 mt-1">
                  {selectedParent
                    ? 'Offers that appear when visitors tap this campaign banner.'
                    : viewingAll
                      ? 'Campaign banners across all branches. Create a banner for a specific branch anytime.'
                      : 'Create high-level campaign banners that appear in the hero section carousel on website and app.'}
                </p>
              </div>
            </div>
          </div>
          <Button
            onClick={openCreate}
            size="sm"
            className="h-9 sm:h-10 shrink-0 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white shadow-sm"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            <span>Add {selectedParent ? 'Offer' : 'Banner'}</span>
          </Button>
        </div>

        {/* KPI strip */}
        {!loading || listSource.length > 0 ? (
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
        ) : null}

        {loading && offers.length === 0 ? (
          <div className="rounded-xl border border-[var(--admin-border)] bg-white py-16 flex items-center justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--admin-blue)]" />
          </div>
        ) : listSource.length === 0 ? (
          <Card className="border-[var(--admin-border)] shadow-sm">
            <CardContent className="py-12 text-center">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)]">
                {selectedParent ? <Tag className="h-5 w-5" /> : <ImagePlus className="h-5 w-5" />}
              </div>
              <p className="text-sm font-semibold text-slate-800 mb-1">
                {selectedParent ? 'No offers yet for this campaign' : 'No campaign banners yet'}
              </p>
              <p className="text-sm text-slate-500 mb-4 max-w-md mx-auto">
                {selectedParent
                  ? 'Create one to display it on the website and app.'
                  : viewingAll
                    ? 'Create one and assign it to a branch.'
                    : 'Create your first campaign banner for the homepage carousel.'}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={openCreate}
                className="border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
              >
                <Plus className="h-4 w-4 mr-2" />
                {selectedParent ? 'Add Your First Offer' : 'Add Banner'}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3 sm:space-y-4">
            {/* Status tabs + search */}
            <div className="rounded-xl border border-[var(--admin-border)] bg-white shadow-sm overflow-hidden">
              <div className="flex flex-wrap items-center gap-1 px-2 sm:px-3 pt-2 border-b border-[var(--admin-border)]">
                {statusTabs.map((tab) => {
                  const active = listStatusFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setListStatusFilter(tab.key)}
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
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 px-3 py-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <Input
                    value={listSearch}
                    onChange={(e) => setListSearch(e.target.value)}
                    placeholder={`Search ${itemNoun}s…`}
                    className="h-9 pl-9 border-[var(--admin-border)] bg-[var(--admin-canvas)]/40 focus-visible:ring-[var(--admin-blue)]/30"
                  />
                </div>
                <p className="text-xs text-slate-500 shrink-0 sm:pr-1">
                  Showing{' '}
                  <span className="font-semibold text-slate-700 tabular-nums">
                    {filteredList.length}
                  </span>{' '}
                  of {listStats.total}
                  {viewingAll && !selectedParent ? ' · all branches' : ''}
                </p>
              </div>
            </div>

            {filteredList.length === 0 ? (
              <Card className="border-[var(--admin-border)] shadow-sm">
                <CardContent className="py-10 text-center">
                  <p className="text-sm text-slate-600 mb-3">
                    No {itemNoun}s match this filter
                    {listSearch.trim() ? ` for “${listSearch.trim()}”` : ''}.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setListStatusFilter('all');
                      setListSearch('');
                    }}
                    className="border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
                  >
                    Clear filters
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                {filteredList.map((offer) => {
                  const visibility = getOfferVisibilityStatus(offer);
                  const visibilityBadge = getOfferVisibilityBadge(visibility);
                  const windowExpired = isOfferEndDatePassed(offer.ends_at);
                  const childCount = getChildCount(offer.id);
                  const isParent = !offer.parent_id;
                  const originalPrice = offer.services.reduce(
                    (sum, s) => sum + (Number(s.price_from) || 0),
                    0
                  );
                  const dealPrice = Math.max(
                    originalPrice - originalPrice * ((offer.discount_percent || 0) / 100),
                    0
                  );

                  return (
                    <Card
                      key={offer.id}
                      className="relative overflow-hidden h-full flex flex-col cursor-pointer border-[var(--admin-border)] bg-white shadow-sm transition-all duration-200 hover:shadow-md hover:border-[var(--admin-blue)]/35"
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('[data-card-action="true"]')) return;
                        openOfferDetail(offer);
                      }}
                    >
                      <div className="shrink-0">
                        <div className="relative h-40 sm:h-44 overflow-hidden rounded-t-lg bg-[var(--admin-canvas)] border-b border-[var(--admin-border)]">
                          <OfferBannerImage src={offer.image_url} alt={offer.title} />
                          <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                            {viewingAll && (
                              <Badge
                                variant="secondary"
                                className="text-[10px] bg-white/95 text-slate-700 font-medium shadow-sm border border-[var(--admin-border)]"
                              >
                                {getSalonLabel(offer.salon_id)}
                              </Badge>
                            )}
                            {isParent ? (
                              <Badge
                                variant="secondary"
                                className="text-[10px] bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] font-semibold shadow-sm flex items-center gap-1 border border-[var(--admin-border)]"
                              >
                                <Layers className="h-3 w-3" />
                                {childCount} offer{childCount === 1 ? '' : 's'}
                              </Badge>
                            ) : (
                              <Badge
                                variant="secondary"
                                className="text-[10px] bg-white/95 text-slate-800 font-semibold shadow-sm border border-[var(--admin-border)]"
                              >
                                {offer.discount_percent > 0
                                  ? `${offer.discount_percent}% off`
                                  : 'No discount'}
                              </Badge>
                            )}
                          </div>
                        </div>

                        <CardHeader className="px-4 sm:px-5 pt-4 pb-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <CardTitle className="text-base font-bold truncate text-slate-900 leading-snug">
                                {offer.title}
                              </CardTitle>
                              <p className="text-xs sm:text-sm text-slate-500 mt-1 line-clamp-2 min-h-[2.5rem]">
                                {offer.subtitle || '\u00A0'}
                              </p>
                            </div>
                            <div
                              className="flex items-center gap-2 shrink-0 pt-0.5"
                              data-card-action="true"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Switch
                                checked={Boolean(offer.is_active)}
                                onCheckedChange={() => requestToggleActive(offer)}
                                aria-label={offer.is_active ? 'Deactivate' : 'Activate'}
                                className="data-[state=checked]:bg-[var(--admin-blue)]"
                              />
                            </div>
                          </div>
                        </CardHeader>
                      </div>

                      <CardContent className="px-4 sm:px-5 pb-4 pt-1 flex-1 flex flex-col gap-3 min-h-0">
                        {offer.parent_id && (
                          <div className="flex-1 flex flex-col gap-2.5 min-h-0">
                            <div className="flex items-center justify-between gap-2 shrink-0">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 truncate">
                                {(offer.total_days || 1) > 1
                                  ? `Multi-visit · ${offer.total_days} visits`
                                  : 'Single-visit offer'}
                              </span>
                              <Badge
                                variant="outline"
                                className="shrink-0 text-[10px] border-[var(--admin-border)] bg-[var(--admin-blue-soft)]/60 text-[var(--admin-blue-strong)] font-semibold py-0.5 px-2"
                              >
                                Availed {bookedCounts[offer.id] || 0}
                              </Badge>
                            </div>

                            <div
                              className={`shrink-0 rounded-md border px-2.5 py-2 ${
                                windowExpired
                                  ? 'border-amber-200 bg-amber-50/70'
                                  : 'border-[var(--admin-border)] bg-[var(--admin-canvas)]/50'
                              }`}
                            >
                              <div
                                className={`flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide mb-1.5 ${
                                  windowExpired ? 'text-amber-800' : 'text-slate-500'
                                }`}
                              >
                                <CalendarDays
                                  className={`h-3 w-3 ${
                                    windowExpired ? 'text-amber-600' : 'text-slate-400'
                                  }`}
                                />
                                {windowExpired ? 'Bookable window ended' : 'Bookable window'}
                              </div>
                              <div className="grid grid-cols-3 gap-2">
                                <div>
                                  <p className="text-[10px] text-slate-400 leading-none mb-0.5">
                                    Starts
                                  </p>
                                  <p
                                    className={`text-xs font-semibold tabular-nums ${
                                      windowExpired ? 'text-amber-900/80' : 'text-slate-800'
                                    }`}
                                  >
                                    {formatOfferDateLabel(offer.starts_at) || '—'}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] text-slate-400 leading-none mb-0.5">
                                    Ends
                                  </p>
                                  <p
                                    className={`text-xs font-semibold tabular-nums ${
                                      windowExpired ? 'text-amber-900' : 'text-slate-800'
                                    }`}
                                  >
                                    {formatOfferDateLabel(offer.ends_at) || '—'}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] text-slate-400 leading-none mb-0.5">
                                    Visits
                                  </p>
                                  <p
                                    className={`text-xs font-semibold tabular-nums ${
                                      windowExpired ? 'text-amber-900/80' : 'text-slate-800'
                                    }`}
                                  >
                                    {offer.total_days || 1}
                                  </p>
                                </div>
                              </div>
                            </div>

                            <div className="shrink-0 flex items-center gap-2 text-xs">
                              {offer.services.length > 0 ? (
                                <>
                                  <span className="font-semibold text-slate-500">Deal Price:</span>
                                  {offer.discount_percent > 0 && (
                                    <span className="text-slate-400 line-through tabular-nums">
                                      {formatCurrency(convertFromUSD(originalPrice))}
                                    </span>
                                  )}
                                  <span className="font-bold text-[var(--admin-blue-strong)] text-sm tabular-nums">
                                    {formatCurrency(convertFromUSD(dealPrice))}
                                  </span>
                                </>
                              ) : (
                                <span className="text-slate-400">Deal Price: —</span>
                              )}
                            </div>
                          </div>
                        )}

                        {isParent && (
                          <div className="flex-1 flex flex-col justify-end">
                            <Button
                              variant="outline"
                              size="sm"
                              data-card-action="true"
                              className="w-full h-9 text-xs font-semibold justify-between rounded-lg border-[var(--admin-border)] hover:border-[var(--admin-blue)]/40 hover:bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)]"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigateToCampaign(offer);
                              }}
                            >
                              <span className="flex items-center gap-1.5">
                                <Layers className="h-3.5 w-3.5" />
                                Manage Offers ({childCount})
                              </span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        )}

                        <div className="mt-auto flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 shrink-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <Badge
                              variant="secondary"
                              className={`text-[10px] px-1.5 py-0 select-none ${visibilityBadge.className}`}
                            >
                              {visibilityBadge.label}
                            </Badge>
                            {isParent && (
                              <span className="text-[11px] text-slate-500 font-medium truncate select-none">
                                {offer.cta_label || 'View Offers'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0" data-card-action="true">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEdit(offer);
                              }}
                              title="Edit"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!requireBranch('delete this offer')) return;
                                setDeleteTarget(offer);
                              }}
                              title="Delete"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create / Edit Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={handleOfferDialogOpenChange}
      >
        <DialogContent className="max-w-3xl max-h-[92vh] min-h-0 w-[calc(100vw-2rem)] sm:w-full flex flex-col gap-0 overflow-hidden p-0 border-[var(--admin-border)] shadow-xl">
          <div className="shrink-0 px-4 sm:px-5 pt-4 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white">
            <DialogHeader className="space-y-1">
              <DialogTitle className="text-lg font-semibold tracking-tight break-words pr-8 text-slate-900">
                {selectedParent
                  ? editingOffer
                    ? 'Edit offer'
                    : 'Add offer'
                  : editingOffer
                    ? 'Edit campaign'
                    : 'Add campaign'}
              </DialogTitle>
              <DialogDescription className="text-[13px] text-slate-500 leading-snug">
                {selectedParent
                  ? `Name the offer, set the discount, then tap services to add them. Saves under ${getSalonLabel(selectedParent.salon_id)}.`
                  : 'This is the homepage banner. Customers tap it to see the offers inside.'}
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-5 py-4 space-y-4 bg-[var(--admin-canvas)]/40">
            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-3 sm:p-4 space-y-3.5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                {selectedParent ? '1. Offer details' : '1. Campaign details'}
              </p>

              {needsBranchPick ? (
                <OfferField
                  label="Branch"
                  hint="This banner will appear on that branch’s website and app homepage."
                  required
                >
                  <Select
                    value={formSalonId || undefined}
                    onValueChange={(value) => setFormSalonId(value)}
                  >
                    <SelectTrigger className="h-10 text-sm">
                      <SelectValue placeholder="Select a branch…" />
                    </SelectTrigger>
                    <SelectContent>
                      {branchOptions.length === 0 ? (
                        <SelectItem value="__none" disabled>
                          No branches available
                        </SelectItem>
                      ) : (
                        branchOptions.map((salon) => (
                          <SelectItem key={salon.id} value={salon.id}>
                            {salon.name}
                            {salon.city ? ` · ${salon.city}` : ''}
                            {salon.is_active === false ? ' (hidden)' : ''}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                </OfferField>
              ) : effectiveSalonId ? (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-2">
                  <MapPin className="h-3.5 w-3.5 text-[var(--admin-blue)] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                      {editingOffer ? 'Branch' : selectedParent ? 'Campaign branch' : 'Branch'}
                    </p>
                    <p className="text-sm font-medium text-slate-800 truncate">
                      {getSalonLabel(effectiveSalonId)}
                    </p>
                  </div>
                </div>
              ) : null}

              <OfferField
                label={selectedParent ? 'Offer name' : 'Campaign name'}
                hint={
                  selectedParent
                    ? 'Shown to customers. Example: Summer Special — 30% off Balayage'
                    : 'Shown on the homepage carousel. Example: Summer Blowout Deals'
                }
                required
                maxLength={selectedParent ? FORM_LIMITS.offerTitle.max : FORM_LIMITS.campaignTitle.max}
                currentLength={form.title.length}
                error={formTextErrors.title}
              >
                <Input
                  value={form.title}
                  maxLength={selectedParent ? FORM_LIMITS.offerTitle.max : FORM_LIMITS.campaignTitle.max}
                  onChange={(event) => {
                    const title = event.target.value.slice(
                      0,
                      selectedParent ? FORM_LIMITS.offerTitle.max : FORM_LIMITS.campaignTitle.max
                    );
                    setForm((prev) => ({ ...prev, title }));
                    setFormTextErrors((prev) => ({ ...prev, title: undefined }));
                  }}
                  placeholder={selectedParent ? 'Summer Special — 30% off Balayage' : 'Summer Blowout Deals'}
                  className={`text-sm h-10 ${formTextErrors.title ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                  autoComplete="off"
                  aria-invalid={Boolean(formTextErrors.title)}
                />
              </OfferField>

              <OfferField
                label="Short description"
                hint="One or two lines under the name. Skip if the name is enough."
                maxLength={selectedParent ? FORM_LIMITS.offerSubtitle.max : FORM_LIMITS.campaignSubtitle.max}
                currentLength={form.subtitle.length}
                error={formTextErrors.subtitle}
              >
                <Textarea
                  value={form.subtitle}
                  maxLength={selectedParent ? FORM_LIMITS.offerSubtitle.max : FORM_LIMITS.campaignSubtitle.max}
                  onChange={(event) => {
                    const subtitle = event.target.value.slice(
                      0,
                      selectedParent ? FORM_LIMITS.offerSubtitle.max : FORM_LIMITS.campaignSubtitle.max
                    );
                    setForm((prev) => ({ ...prev, subtitle }));
                    setFormTextErrors((prev) => ({ ...prev, subtitle: undefined }));
                  }}
                  placeholder={
                    selectedParent
                      ? 'Refresh your look with our stylists. Wash & blowout included.'
                      : 'Packages up to 40% off this season'
                  }
                  rows={2}
                  className={`text-sm min-h-[64px] py-2 ${formTextErrors.subtitle ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                  aria-invalid={Boolean(formTextErrors.subtitle)}
                />
              </OfferField>

              {!selectedParent ? (
                <OfferField
                  label="Button label"
                  hint="Text on the banner button. Default is View Offers."
                  maxLength={FORM_LIMITS.campaignCta.max}
                  currentLength={form.cta_label.length}
                  error={formTextErrors.cta_label}
                >
                  <Input
                    value={form.cta_label}
                    maxLength={FORM_LIMITS.campaignCta.max}
                    onChange={(event) => {
                      const cta_label = event.target.value.slice(0, FORM_LIMITS.campaignCta.max);
                      setForm((prev) => ({ ...prev, cta_label }));
                      setFormTextErrors((prev) => ({ ...prev, cta_label: undefined }));
                    }}
                    placeholder="View Offers"
                    className={`text-sm h-10 ${formTextErrors.cta_label ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                    autoComplete="off"
                    aria-invalid={Boolean(formTextErrors.cta_label)}
                  />
                </OfferField>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                  <OfferField
                    label="Discount"
                    hint="How much off the selected services. 0% means full price. Max 100%."
                    required
                  >
                    <div className="relative">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={form.discount_percent}
                        onChange={(event) => {
                          const raw = event.target.value;
                          if (raw === '') {
                            setForm((prev) => ({ ...prev, discount_percent: 0 }));
                            return;
                          }
                          const num = Number(raw);
                          if (Number.isNaN(num)) return;
                          setForm((prev) => ({
                            ...prev,
                            discount_percent: Math.min(100, Math.max(0, num)),
                          }));
                        }}
                        className="text-sm h-10 pr-8"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">
                        %
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {DISCOUNT_PRESETS.map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, discount_percent: pct }))}
                          className={`h-7 rounded-full px-2.5 text-[11px] font-medium border transition-colors ${
                            form.discount_percent === pct
                              ? 'bg-[var(--admin-blue)] text-white border-[var(--admin-blue)]'
                              : 'bg-white text-slate-600 border-[var(--admin-border)] hover:border-[var(--admin-blue)]/40 hover:bg-[var(--admin-blue-soft)]'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </OfferField>

                  <OfferField
                    label="Number of visits"
                    hint="1 visit = one appointment. 2+ visits split services across bookings. Max 30 visits."
                    required
                  >
                    <div className="relative">
                      <Input
                        type="number"
                        min={1}
                        max={30}
                        value={form.total_days}
                        onChange={(event) => setOfferDuration(Number(event.target.value) || 1)}
                        className="text-sm h-10 pr-14"
                        aria-label="Number of visits"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">
                        visits
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {DURATION_PRESETS.map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setOfferDuration(days)}
                          className={`h-7 rounded-full px-2.5 text-[11px] font-medium border transition-colors ${
                            form.total_days === days
                              ? 'bg-[var(--admin-blue)] text-white border-[var(--admin-blue)]'
                              : 'bg-white text-slate-600 border-[var(--admin-border)] hover:border-[var(--admin-blue)]/40 hover:bg-[var(--admin-blue-soft)]'
                          }`}
                        >
                          {days} {days === 1 ? 'visit' : 'visits'}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400 pt-0.5">
                      {form.total_days === 1
                        ? 'All services happen on the same visit. Customers pick any available date in the offer window.'
                        : `Customers book this as a ${form.total_days}-visit package. Each visit can be on any available date within the offer window.`}
                    </p>
                  </OfferField>
                </div>
              )}
            </section>

            {selectedParent && (
              <section className="rounded-xl border border-[var(--admin-border)] bg-white p-3 sm:p-4 space-y-3.5 shadow-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  2. Booking rules
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                  <OfferField
                    label="Start date"
                    hint={
                      editingOffer
                        ? 'First day customers can book this offer. Past start dates are kept when editing.'
                        : 'First day customers can book this offer. Cannot be before today.'
                    }
                    required
                  >
                    <Input
                      type="date"
                      value={form.starts_on}
                      min={startDateMin}
                      max={undefined}
                      onChange={(event) => {
                        const starts_on = event.target.value;
                        setForm((prev) => ({
                          ...prev,
                          starts_on,
                          ends_on: starts_on
                            ? clampOfferEndDate(starts_on, prev.ends_on, prev.total_days)
                            : prev.ends_on,
                        }));
                      }}
                      className="text-sm h-10"
                    />
                  </OfferField>
                  <OfferField
                    label="End date"
                    hint={
                      editingOffer
                        ? `Must cover at least ${Math.max(2, Number(form.total_days) || 1)} days for ${form.total_days || 1} visit${(form.total_days || 1) === 1 ? '' : 's'} (max 31 from start). Expired offers can be saved as-is or extended.`
                        : `Must cover at least ${Math.max(2, Number(form.total_days) || 1)} days for ${form.total_days || 1} visit${(form.total_days || 1) === 1 ? '' : 's'} (max 31 from start).`
                    }
                    required
                  >
                    <Input
                      type="date"
                      value={form.ends_on}
                      min={endDateMin}
                      max={endDateMax}
                      onChange={(event) => {
                        const ends_on = event.target.value;
                        setForm((prev) => ({ ...prev, ends_on }));
                      }}
                      className="text-sm h-10"
                    />
                  </OfferField>
                </div>

                <div className="rounded-lg border border-slate-300 bg-white p-3 space-y-2.5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Visit duration limit
                    </p>
                    {visitBudget.capacityMinutes > 0 ? (
                      <p className="rounded-md bg-[var(--admin-blue)] px-2.5 py-1 text-[12px] font-semibold text-white tabular-nums">
                        Max per visit:{' '}
                        {formatMinutesAsDuration(visitBudget.capacityMinutes)}
                      </p>
                    ) : (
                      <p className="rounded-md bg-rose-100 px-2.5 py-1 text-[12px] font-semibold text-rose-800">
                        No open hours set
                      </p>
                    )}
                  </div>
                  <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2.5 space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-800">
                      Note
                    </p>
                    <p className="text-[12px] font-semibold text-sky-950 leading-snug">
                      Each visit can include services up to this branch&apos;s longest open
                      business day
                      {visitBudget.capacityMinutes > 0
                        ? ` (${formatMinutesAsDuration(visitBudget.capacityMinutes)})`
                        : ''}
                      . That is the hard max when adding services.
                    </p>
                    <p className="text-[11px] text-sky-900/80 leading-snug">
                      If a visit is longer than the shortest open day
                      {visitBudget.shortestMinutes > 0
                        ? ` (${formatMinutesAsDuration(visitBudget.shortestMinutes)})`
                        : ''}
                      , you will see a warning. Customers can still book it on longer days.
                      Booking always checks the real schedule for the date they pick.
                    </p>
                  </div>
                  {visitBudget.visits.length > 0 ? (
                    <div className="space-y-1.5">
                      {visitBudget.visits.map((row) => (
                        <div
                          key={row.visitNumber}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11px] ${
                            row.overBudget
                              ? 'border-rose-200 bg-rose-50 text-rose-900'
                              : row.constrained
                                ? 'border-amber-200 bg-amber-50 text-amber-900'
                                : 'border-[var(--admin-border)] bg-[var(--admin-canvas)] text-slate-700'
                          }`}
                        >
                          <span className="font-medium">Visit {row.visitNumber}</span>
                          <span>
                            {formatMinutesAsDuration(row.usedMinutes)} /{' '}
                            {formatMinutesAsDuration(row.capacityMinutes)} salon max
                            {row.overBudget
                              ? ' · over longest open day'
                              : row.constrained
                                ? ` · won't fit short days (${formatMinutesAsDuration(row.shortestMinutes)})`
                                : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                <OfferField
                  label="Payment methods"
                  hint="What customers can choose at checkout for this offer."
                  required
                >
                  <div className="flex flex-wrap gap-3">
                    <label className="inline-flex items-center gap-2 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-2 text-sm text-slate-800 cursor-pointer">
                      <Checkbox
                        checked={form.allow_cash}
                        onCheckedChange={(checked) =>
                          setForm((prev) => ({ ...prev, allow_cash: checked === true }))
                        }
                      />
                      Cash
                    </label>
                    <label className="inline-flex items-center gap-2 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-2 text-sm text-slate-800 cursor-pointer">
                      <Checkbox
                        checked={form.allow_card}
                        onCheckedChange={(checked) =>
                          setForm((prev) => ({ ...prev, allow_card: checked === true }))
                        }
                      />
                      Card
                    </label>
                  </div>
                  {!form.allow_cash && !form.allow_card ? (
                    <p className="text-[11px] text-rose-600 pt-1">
                      Select at least one payment method.
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-400 pt-1">
                      {form.allow_cash && form.allow_card
                        ? 'Customers can pay with cash or card.'
                        : form.allow_cash
                          ? 'Cash only — card will be hidden at booking.'
                          : 'Card only — cash will be hidden at booking.'}
                    </p>
                  )}
                </OfferField>

                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800">Allow reschedule</p>
                        <p className="text-[11px] text-slate-500 leading-snug">
                          Let customers reschedule this offer.
                        </p>
                      </div>
                      <Switch
                        checked={form.reschedule_allowed}
                        onCheckedChange={(checked) =>
                          setForm((prev) => ({
                            ...prev,
                            reschedule_allowed: checked,
                            reschedule_policy_override: checked
                              ? prev.reschedule_policy_override
                              : false,
                          }))
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800">Allow cancel</p>
                        <p className="text-[11px] text-slate-500 leading-snug">
                          Let customers cancel this offer.
                        </p>
                      </div>
                      <Switch
                        checked={form.cancel_allowed}
                        onCheckedChange={(checked) =>
                          setForm((prev) => ({
                            ...prev,
                            cancel_allowed: checked,
                            cancel_policy_override: checked ? prev.cancel_policy_override : false,
                          }))
                        }
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div
                      className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                        form.reschedule_allowed
                          ? 'border-slate-200 bg-white'
                          : 'border-slate-100 bg-slate-50/60 opacity-60'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800">Override reschedule policy</p>
                        <p className="text-[11px] text-slate-500 leading-snug">
                          Skip salon cutoff, max reschedules, and fees for this offer.
                        </p>
                      </div>
                      <Switch
                        checked={form.reschedule_allowed && form.reschedule_policy_override}
                        disabled={!form.reschedule_allowed}
                        onCheckedChange={(checked) =>
                          setForm((prev) => ({ ...prev, reschedule_policy_override: checked }))
                        }
                      />
                    </div>
                    <div
                      className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                        form.cancel_allowed
                          ? 'border-slate-200 bg-white'
                          : 'border-slate-100 bg-slate-50/60 opacity-60'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800">Override cancel policy</p>
                        <p className="text-[11px] text-slate-500 leading-snug">
                          Skip salon cancel cutoff and fees for this offer.
                        </p>
                      </div>
                      <Switch
                        checked={form.cancel_allowed && form.cancel_policy_override}
                        disabled={!form.cancel_allowed}
                        onCheckedChange={(checked) =>
                          setForm((prev) => ({ ...prev, cancel_policy_override: checked }))
                        }
                      />
                    </div>
                  </div>
                </div>
              </section>
            )}

            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-3 sm:p-4 space-y-3 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                {selectedParent ? '3. Banner photo' : '2. Banner photo'}
              </p>
              <OfferField
                label="Photo"
                hint="Shown on the website and app. JPG or PNG, up to 1.5MB."
                required={!editingOffer}
              >
                <div
                  className="rounded-lg border border-dashed border-slate-300 bg-slate-50/80 p-3 sm:p-4"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    handleImagePick(event.dataTransfer.files?.[0]);
                  }}
                >
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => document.getElementById('offer-image')?.click()}
                      className="relative h-20 w-28 rounded-md overflow-hidden bg-white border border-[var(--admin-border)] shrink-0"
                    >
                      {imagePreview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={imagePreview} alt="Preview" className="h-full w-full object-cover" />
                      ) : (
                        <span className="h-full w-full flex flex-col items-center justify-center gap-1 text-slate-400">
                          <ImagePlus className="h-5 w-5" />
                          <span className="text-[10px]">Preview</span>
                        </span>
                      )}
                    </button>
                    <div className="min-w-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-xs h-8"
                        onClick={() => document.getElementById('offer-image')?.click()}
                      >
                        <Upload className="h-3.5 w-3.5 mr-1.5" />
                        {imagePreview ? 'Replace photo' : 'Choose photo'}
                      </Button>
                      <p className="text-[11px] text-slate-500 mt-1.5">
                        Click or drop an image here.
                      </p>
                    </div>
                    <input
                      id="offer-image"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(event) => {
                        handleImagePick(event.target.files?.[0]);
                        event.target.value = '';
                      }}
                    />
                  </div>
                </div>
              </OfferField>
            </section>

            {selectedParent && (
              <section className="rounded-xl border border-[var(--admin-border)] bg-white p-3 sm:p-4 space-y-3 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      4. Services in this offer
                    </p>
                    <p className="text-[12px] text-slate-500 mt-1 leading-snug">
                      {form.total_days > 1
                        ? `Select a visit, then tap services. Hard max per visit: ${
                            visitBudget.capacityMinutes > 0
                              ? formatMinutesAsDuration(visitBudget.capacityMinutes)
                              : 'set branch open hours first'
                          } (this salon’s longest open day).`
                        : `Tap a service to add it. Tap again to remove it. Hard max for this visit: ${
                            visitBudget.capacityMinutes > 0
                              ? formatMinutesAsDuration(visitBudget.capacityMinutes)
                              : 'set branch open hours first'
                          } (this salon’s longest open day).`}
                    </p>
                  </div>
                  <span className="text-[10px] font-medium text-slate-400 shrink-0 pt-0.5">Required</span>
                </div>

                {form.total_days > 1 && (
                  <div className="flex gap-1 overflow-x-auto pb-0.5">
                    {Array.from({ length: form.total_days }).map((_, index) => {
                      const dayNum = index + 1;
                      const count = selectedServices.filter((service) =>
                        (form.serviceDayMap[service.id] || []).includes(dayNum)
                      ).length;
                      const active = activeServiceDay === dayNum;
                      const isEmpty = count === 0;
                      const budget = visitBudgetByNumber.get(dayNum);
                      const budgetBad = Boolean(budget?.overBudget);
                      const budgetWarn = Boolean(budget?.constrained);
                      return (
                        <button
                          key={dayNum}
                          type="button"
                          onClick={() => setActiveServiceDay(dayNum)}
                          className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium border transition-colors ${
                            active
                              ? 'bg-[var(--admin-blue)] text-white border-[var(--admin-blue)]'
                              : budgetBad
                                ? 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                                : isEmpty || budgetWarn
                                  ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                  : 'bg-white text-slate-600 border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)]'
                          }`}
                          title={
                            budgetBad
                              ? `Visit ${dayNum} cannot fit any open business day`
                              : budgetWarn
                                ? `Visit ${dayNum} won't fit short open days`
                                : isEmpty
                                  ? `Visit ${dayNum} needs at least one service`
                                  : undefined
                          }
                        >
                          Visit {dayNum}
                          <span
                            className={`ml-1.5 ${
                              active
                                ? 'text-white/70'
                                : budgetBad
                                  ? 'text-rose-600'
                                  : isEmpty || budgetWarn
                                    ? 'text-amber-600'
                                    : 'text-slate-400'
                            }`}
                          >
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {(() => {
                  const activeBudget = visitBudgetByNumber.get(activeDayNumber);
                  if (!activeBudget) return null;
                  return (
                    <p
                      className={`text-[11px] rounded-md px-2.5 py-1.5 border ${
                        activeBudget.overBudget
                          ? 'text-rose-800 bg-rose-50 border-rose-100'
                          : activeBudget.constrained
                            ? 'text-amber-800 bg-amber-50 border-amber-100'
                            : 'text-slate-600 bg-slate-50 border-slate-100'
                      }`}
                    >
                      Visit {activeBudget.visitNumber} ·{' '}
                      {formatMinutesAsDuration(activeBudget.usedMinutes)} /{' '}
                      {formatMinutesAsDuration(activeBudget.capacityMinutes)} salon max
                      {activeBudget.overBudget
                        ? ' · over longest open day'
                        : activeBudget.constrained
                          ? ` · won't fit short days (${formatMinutesAsDuration(activeBudget.shortestMinutes)})`
                          : ''}
                    </p>
                  );
                })()}

                {form.total_days > 1 && daysMissingServices.length > 0 && (
                  <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-md px-2.5 py-1.5">
                    Every visit needs at least one service. Still empty:{' '}
                    {daysMissingServices.map((d) => `Visit ${d}`).join(', ')}.
                  </p>
                )}

                <div className="rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-2.5 min-h-[52px]">
                  {activeDayServices.length === 0 ? (
                    <p className="text-[12px] text-slate-400 py-1">
                      {form.total_days > 1
                        ? `Nothing on Visit ${activeDayNumber} yet — tap services below.`
                        : 'Nothing selected yet — tap services below.'}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {activeDayServices.map((service) => {
                        const durationLabel = formatServiceDuration(service.duration_minutes);
                        return (
                        <span
                          key={service.id}
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--admin-blue)] text-white pl-2.5 pr-1 py-1 text-[11px] font-medium"
                        >
                          <span className="truncate max-w-[160px]">
                            {service.name}
                            {durationLabel ? (
                              <span className="font-normal text-white/70"> · {durationLabel}</span>
                            ) : null}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeService(service.id)}
                            className="h-5 w-5 inline-flex items-center justify-center rounded-full hover:bg-white/15"
                            aria-label={`Remove ${service.name}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="relative">
                  <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={serviceSearch}
                    onChange={(event) => setServiceSearch(event.target.value)}
                    placeholder="Search services or categories…"
                    className="pl-10 text-sm h-10"
                    autoComplete="off"
                  />
                </div>

                {(!searchTerm && catalogServices.length > 0) || matchingSearchServices.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-medium text-slate-500">
                        Categories
                        {searchTerm ? (
                          <span className="ml-1.5 font-normal text-slate-400">
                            · {visibleCategories.length} matching
                          </span>
                        ) : null}
                      </p>
                      {visibleCategories.length > 1 && (
                        <div className="inline-flex gap-0.5 bg-slate-50 rounded-md p-0.5 border border-[var(--admin-border)] shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setCategorySortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                            }
                            className="px-2 py-0.5 text-[10px] font-medium rounded transition bg-white text-slate-800 border border-[var(--admin-border)] hover:bg-slate-100"
                            aria-label={`Category sort: ${categorySortDirection === 'asc' ? 'A to Z' : 'Z to A'}`}
                          >
                            {categorySortDirection === 'asc' ? 'A→Z' : 'Z→A'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setCategorySortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                            }
                            className="px-1.5 py-0.5 text-[10px] font-medium rounded transition bg-white text-slate-800 border border-[var(--admin-border)] hover:bg-slate-100"
                            title="Toggle sort direction"
                            aria-hidden="true"
                          >
                            {categorySortDirection === 'asc' ? '↑' : '↓'}
                          </button>
                        </div>
                      )}
                    </div>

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
                        className="flex-1 min-w-0 overflow-x-auto scroll-smooth [&::-webkit-scrollbar]:hidden"
                        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                        onScroll={updateCategoryScrollButtons}
                      >
                        <div className="flex gap-1.5 min-w-max px-0.5 py-0.5">
                          <button
                            type="button"
                            onClick={() => setCategoryFilter(ALL_CATEGORY_FILTER)}
                            className={`shrink-0 rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-wide transition-colors ${
                              categoryFilter === ALL_CATEGORY_FILTER
                                ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white'
                                : 'border-[var(--admin-border)] bg-white text-slate-600 hover:border-[var(--admin-blue)]/40 hover:bg-[var(--admin-blue-soft)]'
                            }`}
                          >
                            All
                          </button>
                          {visibleCategories.map((category) => {
                            const active = categoryFilter === category.id;
                            return (
                              <button
                                key={category.id}
                                type="button"
                                onClick={() => setCategoryFilter(category.id)}
                                className={`shrink-0 rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-wide transition-colors ${
                                  active
                                    ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white'
                                    : 'border-[var(--admin-border)] bg-white text-slate-600 hover:border-[var(--admin-blue)]/40 hover:bg-[var(--admin-blue-soft)]'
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
                        onClick={() => scrollCategoryTabs('right')}
                        disabled={!canScrollCategoriesRight}
                        aria-label="Scroll categories right"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ) : searchTerm ? (
                  <p className="text-[12px] text-slate-500 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-2">
                    No categories have services matching &quot;{serviceSearch.trim()}&quot;.
                  </p>
                ) : null}

                <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--admin-border)] p-2">
                  {filteredCatalog.length === 0 ? (
                    <p className="px-2 py-8 text-center text-sm text-slate-500">
                      No services match that search.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {filteredCatalog.map((service, index) => {
                        const assignedDays = form.serviceDayMap[service.id] || [];
                        const onThisDay = assignedDays.includes(activeDayNumber);
                        const onOtherDays = assignedDays.filter((day) => day !== activeDayNumber);
                        const spanLast =
                          filteredCatalog.length % 2 === 1 && index === filteredCatalog.length - 1;
                        const durationLabel = formatServiceDuration(service.duration_minutes);
                        const inactive = service.is_active === false;
                        const noPro = service.has_pro === false;
                        const blocked = (inactive || noPro) && !onThisDay;
                        return (
                          <button
                            key={service.id}
                            type="button"
                            disabled={blocked}
                            aria-disabled={blocked}
                            title={
                              blocked
                                ? inactive
                                  ? 'Inactive service — enable it on Services to add to an offer'
                                  : 'No professional assigned — assign a pro before adding to an offer'
                                : undefined
                            }
                            onClick={() => toggleService(service.id)}
                            className={`rounded-xl border p-2.5 text-left transition-colors min-w-0 ${
                              spanLast ? 'col-span-2' : ''
                            } ${
                              blocked
                                ? 'bg-slate-100 border-[var(--admin-border)] opacity-60 cursor-not-allowed grayscale-[0.25]'
                                : onThisDay
                                  ? 'bg-[var(--admin-blue)] text-white border-[var(--admin-blue)]'
                                  : assignedDays.length > 0
                                    ? 'bg-[var(--admin-canvas)] border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)]'
                                    : 'bg-white border-[var(--admin-border)] hover:border-[var(--admin-blue)]/40 hover:bg-[var(--admin-blue-soft)]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <span
                                className={`text-[13px] font-medium leading-snug line-clamp-2 ${
                                  blocked
                                    ? 'text-slate-500'
                                    : onThisDay
                                      ? 'text-white'
                                      : 'text-slate-800'
                                }`}
                              >
                                {service.name}
                              </span>
                              <span
                                className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 mt-0.5 ${
                                  blocked
                                    ? 'border-slate-300 bg-slate-200'
                                    : onThisDay
                                      ? 'bg-white border-white'
                                      : 'border-slate-300 bg-white'
                                }`}
                              >
                                {onThisDay && !blocked ? (
                                  <Check className="h-3 w-3 text-slate-900" />
                                ) : null}
                              </span>
                            </div>
                            {(inactive || noPro) && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {inactive ? (
                                  <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-rose-700">
                                    Inactive
                                  </span>
                                ) : null}
                                {noPro ? (
                                  <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800">
                                    No Pro Assigned
                                  </span>
                                ) : null}
                              </div>
                            )}
                            <div className="mt-1.5 flex items-center justify-between gap-1">
                              <span
                                className={`text-xs font-medium ${
                                  blocked
                                    ? 'text-slate-400'
                                    : onThisDay
                                      ? 'text-white/80'
                                      : 'text-slate-500'
                                }`}
                              >
                                {formatCurrency(
                                  convertFromUSD(Number(service.price_from) || 0)
                                )}
                                {durationLabel ? (
                                  <span
                                    className={
                                      blocked
                                        ? 'text-slate-400'
                                        : onThisDay
                                          ? 'text-white/65'
                                          : 'text-slate-400'
                                    }
                                  >
                                    {' '}
                                    · {durationLabel}
                                  </span>
                                ) : null}
                              </span>
                              {form.total_days > 1 && assignedDays.length > 0 && !blocked ? (
                                <span
                                  className={`text-[10px] font-medium ${
                                    onThisDay ? 'text-white/70' : 'text-slate-500'
                                  }`}
                                >
                                  {onThisDay && onOtherDays.length > 0
                                    ? `Visit ${assignedDays.join(', ')}`
                                    : onThisDay
                                      ? `Visit ${activeDayNumber}`
                                      : `Visit ${onOtherDays.join(', ')}`}
                                </span>
                              ) : null}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-[12px] text-slate-600">
                  {selectedAssignmentCount === 0 ? (
                    'Select at least one service. Catalog prices stay the same — only this offer is discounted.'
                  ) : (
                    <>
                      <span className="font-medium text-slate-800">
                        {selectedAssignmentCount} service{selectedAssignmentCount === 1 ? '' : 's'}
                      </span>
                      {' · original '}
                      {formatCurrency(convertFromUSD(selectedServiceTotal))}
                      {form.discount_percent > 0 ? (
                        <>
                          {' · customers pay '}
                          <span className="font-medium text-slate-800">
                            {formatCurrency(convertFromUSD(discountedTotal))}
                          </span>
                          {` after ${form.discount_percent}% off`}
                        </>
                      ) : (
                        ' · no discount applied'
                      )}
                    </>
                  )}
                </div>
              </section>
            )}

            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-3 sm:p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-3">
                {selectedParent ? '5. Visibility' : '3. Visibility'}
              </p>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800">Show to customers</p>
                  <p className="text-[12px] text-slate-500 mt-0.5 leading-snug">
                    {form.is_active
                      ? 'Visible on the website and app.'
                      : 'Saved here, but hidden from customers until you turn this on.'}
                  </p>
                </div>
                <Switch
                  checked={form.is_active}
                  onCheckedChange={(checked) => setForm((prev) => ({ ...prev, is_active: checked }))}
                />
              </div>
            </section>
          </div>

          <div className="shrink-0 border-t border-[var(--admin-border)] bg-white px-4 sm:px-5 py-3">
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOfferDialogOpenChange(false)}
                className="w-full sm:w-auto text-xs h-9 border-[var(--admin-border)]"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleSave}
                disabled={saving || !canSaveOffer}
                title={
                  !canSaveOffer
                    ? selectedParent && visitsOverHardBudget.length > 0
                      ? `Visit ${visitsOverHardBudget.join(', ')} cannot fit any open business day`
                      : selectedParent && daysMissingServices.length > 0
                        ? `Add services to ${daysMissingServices.map((d) => `Visit ${d}`).join(', ')}`
                        : 'Fill all required fields first'
                    : undefined
                }
                className="w-full sm:w-auto text-xs h-9 bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
              >
                {saving
                  ? 'Saving…'
                  : editingOffer
                    ? 'Save changes'
                    : selectedParent
                      ? 'Create offer'
                      : 'Create campaign'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>


      <OfferDetailSheet
        open={detailSheetOpen}
        onOpenChange={handleDetailSheetOpenChange}
        offer={detailOffer}
        salonLabel={getSalonLabel(detailOffer?.salon_id)}
        parentTitle={
          detailOffer?.parent_id
            ? offers.find((o) => o.id === detailOffer.parent_id)?.title || selectedParent?.title || null
            : null
        }
        childOffers={detailChildOffers}
        bookedCount={detailOffer ? bookedCounts[detailOffer.id] || 0 : 0}
        childBookedTotal={detailChildBookedTotal}
        bookedCountsById={bookedCounts}
        formatMoney={formatCurrency}
        onEdit={(offer) => {
          handleDetailSheetOpenChange(false);
          openEdit(offer as HeroOffer);
        }}
        onToggleActive={(offer) => requestToggleActive(offer as HeroOffer)}
        onManageOffers={(offer) => {
          handleDetailSheetOpenChange(false);
          navigateToCampaign(offer as HeroOffer);
        }}
        onOpenChild={(child) => {
          openOfferDetail(child as HeroOffer);
        }}
      />

      <AlertDialog open={!!deactivateTarget} onOpenChange={(open) => !open && setDeactivateTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-slate-800">
              {deactivateTarget?.parent_id ? 'Deactivate offer' : 'Deactivate campaign'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deactivateTarget?.parent_id
                ? `Are you sure you want to deactivate "${deactivateTarget.title}"? It will be hidden from booking until you activate it again.`
                : `Are you sure you want to deactivate "${deactivateTarget?.title}"? This campaign will be hidden from the website and app until you activate it again.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeactivate}
              className="bg-orange-600 hover:bg-orange-700 text-white focus:ring-orange-600"
            >
              Deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation Alert */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-slate-800">Delete Offer</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.parent_id 
                ? `Are you sure you want to delete "${deleteTarget?.title}"? This sub-deal will be removed from the parent page. Catalog service prices are not affected.`
                : `Are you sure you want to delete "${deleteTarget?.title}"? IMPORTANT: This is a parent banner. Deleting it will also delete all of its child sub-deals from the website and app.`
              }
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 hover:bg-red-700 text-white focus:ring-red-600"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}

