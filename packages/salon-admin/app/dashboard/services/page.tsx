'use client';

import { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { api, asList, peekApiGet } from '@/lib/api-client';
import {
  FORM_LIMITS,
  textLengthError,
  numberRangeError,
  clampText,
  parseServiceDescriptionPoints,
  serializeServiceDescriptionPoints,
  serviceDescriptionPointsError,
} from '@/lib/form-limits';
import { CharCount } from '@/components/ui/char-count';
import { Plus, Edit2, Trash2, Clock, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Search, SlidersHorizontal, CheckCircle2, XCircle, Check, Sparkles, Loader2, UserPlus } from 'lucide-react';
import { ServicesStatsRow } from '@/components/services/ServicesStatsRow';
import { ServiceCard } from '@/components/services/ServiceCard';
import { ServiceDetailsSheet } from '@/components/services/ServiceDetailsSheet';
import { ProfessionalDetailsSheet } from '@/components/professionals/ProfessionalDetailsSheet';
import { useToast } from '@/hooks/use-toast';
import { useRequireBranchAction } from '@/hooks/useRequireBranchAction';
import { useCurrency } from '@/lib/currency-context';
import { useSalon, useScopedSalonId } from '@/lib/salon-context';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { 
  Database, 
  Service, 
  ServiceInsert, 
  ServiceUpdate,
  ServiceCategory,
  Professional,
} from '@/lib/database.types';

function normalizeCatalogName(name: string) {
  return name.trim().replace(/\s+/g, ' ');
}

function isSameSalonScope(
  itemSalonId: string | null | undefined,
  targetSalonId: string | null
) {
  if (!targetSalonId) return !itemSalonId;
  return String(itemSalonId) === String(targetSalonId);
}

/** Case-insensitive duplicate name within HQ (null) or one branch salon. */
function findDuplicateCatalogName<
  T extends { id: string; name?: string | null; salon_id?: string | null },
>(
  items: T[],
  name: string,
  targetSalonId: string | null,
  excludeId?: string | null
): T | null {
  const needle = normalizeCatalogName(name).toLowerCase();
  if (!needle) return null;
  return (
    items.find((item) => {
      if (excludeId && item.id === excludeId) return false;
      if (!isSameSalonScope(item.salon_id, targetSalonId)) return false;
      return normalizeCatalogName(String(item.name || '')).toLowerCase() === needle;
    }) || null
  );
}

export default function ServicesPage() {
  const router = useRouter();
  const {
    selectedCurrency,
    ledgerCurrency,
    formatCurrency,
    convertAmount,
    loading: currencyLoading,
  } = useCurrency();
  const { salonId, salonReady, isHQ, assignedSalonId, viewingAll, salons, selectedSalon } = useSalon();
  const { requireBranch } = useRequireBranchAction();
  const scopedSalonId = useScopedSalonId();

  const hqLocationId = salons.find((s) => Boolean(s.is_hq))?.id || salons[0]?.id || null;
  const catalogSalonId = isHQ
    ? viewingAll || !salonId || salonId === hqLocationId
      ? null
      : salonId
    : assignedSalonId || salonId;

  const currentBranch = salons.find((s) => s.id === catalogSalonId) || selectedSalon || null;
  const branchName = currentBranch?.name || 'Branch';
  const cachedServices = asList<Service>(peekApiGet(`/api/v1/services?includeInactive=true`, scopedSalonId));
  const cachedCategories = asList<ServiceCategory>(peekApiGet('/api/v1/categories', scopedSalonId));
  const canManageCatalog = (itemSalonId?: string | null) =>
    isHQ || Boolean(itemSalonId && catalogSalonId && itemSalonId === catalogSalonId);
  const [services, setServices] = useState<Service[]>(cachedServices);
  const [serviceCategories, setServiceCategories] = useState<ServiceCategory[]>(cachedCategories);
  const [loading, setLoading] = useState(cachedServices.length === 0);
  useSignalPageReady(salonReady && !loading);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  /** Service chosen for the Assign Pro chooser (unassigned services only). */
  const [assignProService, setAssignProService] = useState<Service | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [assignmentFilter, setAssignmentFilter] = useState<'all' | 'assigned' | 'unassigned'>('all');
  const [sortMode, setSortMode] = useState<'name-asc' | 'name-desc' | 'price-asc' | 'price-desc' | 'duration-asc'>('name-asc');
  const [catalogTab, setCatalogTab] = useState<'branch' | 'hq'>('branch');
  /** Professionals for the scoped salon — assignment filters + service/pro detail drawers. */
  const [professionals, setProfessionals] = useState<
    Array<
      Professional & {
        specializations?: Array<{
          category_id?: string | null;
          excluded_service_ids?: unknown;
        }>;
        reference_id?: string | null;
      }
    >
  >([]);
  const [serviceDetailOpen, setServiceDetailOpen] = useState(false);
  const [selectedServiceDetail, setSelectedServiceDetail] = useState<Service | null>(null);
  const [proDetailOpen, setProDetailOpen] = useState(false);
  const [selectedProfessionalDetail, setSelectedProfessionalDetail] = useState<
    (Professional & {
      specializations?: Array<{
        category_id?: string | null;
        excluded_service_ids?: unknown;
      }>;
      reference_id?: string | null;
    }) | null
  >(null);
  const { toast } = useToast();
  const [serviceFormCategorySortDirection, setServiceFormCategorySortDirection] = useState<'asc' | 'desc'>('asc');
  const serviceFormCategoryScrollRef = useRef<HTMLDivElement>(null);

  const [formData, setFormData] = useState<ServiceInsert>({
    name: '',
    duration_minutes: 30,
    price_from: 0,
    category_id: '',
    description: '',
    is_active: true,
  });
  const [formErrors, setFormErrors] = useState<Partial<Record<'name' | 'category' | 'price' | 'duration', string>>>({});
  const [savingService, setSavingService] = useState(false);
  const errorInputClass = 'border-red-500 focus-visible:ring-red-500';

  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryDescription, setNewCategoryDescription] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ServiceCategory | null>(null);
  
  // Category tabs scroll refs and state
  const categoryTabsRef = useRef<HTMLDivElement>(null);
  const categoryNameRef = useRef<HTMLInputElement>(null);
  const categoryDescRef = useRef<HTMLTextAreaElement>(null);
  const serviceNameRef = useRef<HTMLInputElement>(null);
  const serviceDurationRef = useRef<HTMLInputElement>(null);
  const servicePriceRef = useRef<HTMLInputElement>(null);
  const [serviceDescPoints, setServiceDescPoints] = useState<[string, string, string]>(['', '', '']);
  const [categoryDescLength, setCategoryDescLength] = useState(0);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);

  const isHqCatalogItem = (itemSalonId?: string | null) => !itemSalonId;

  const [enabledBranchServiceIds, setEnabledBranchServiceIds] = useState<Set<string>>(new Set());
  const [togglingServiceId, setTogglingServiceId] = useState<string | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [togglingActiveId, setTogglingActiveId] = useState<string | null>(null);
  const [modalSearch, setModalSearch] = useState('');
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<Set<string>>(new Set());

  const toggleExpandCategory = (categoryId: string) => {
    setExpandedCategoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  async function handleToggleServiceActive(service: Service, active: boolean) {
    if (!requireBranch(active ? 'activate this service' : 'deactivate this service')) return;
    if (!canManageCatalog((service as any).salon_id)) {
      toast({
        title: 'HQ service',
        description: 'HQ services cannot be deactivated directly from branch. Use the Offering switch.',
        variant: 'destructive',
      });
      return;
    }
    setTogglingActiveId(service.id);
    try {
      await api.updateService(service.id, { is_active: active ? 1 : 0 });
      setServices((prev) =>
        prev.map((s) => (s.id === service.id ? { ...s, is_active: active } : s))
      );
      toast({
        title: active ? 'Service Activated' : 'Service Deactivated',
        description: `"${service.name}" is now ${active ? 'active and available for booking' : 'inactive'}.`,
      });
    } catch (error: any) {
      toast({
        title: 'Error updating service status',
        description: error.message || 'Failed to update service.',
        variant: 'destructive',
      });
    } finally {
      setTogglingActiveId(null);
    }
  }

  const fetchBranchEnabled = useCallback(async () => {
    if (!catalogSalonId) return;
    try {
      const ids = await api.branchServices(catalogSalonId);
      setEnabledBranchServiceIds(new Set(ids || []));
    } catch (err) {
      console.error('Failed to load branch enabled services:', err);
    }
  }, [catalogSalonId]);

  async function handleToggleBranchService(service: Service, enabled: boolean) {
    if (!requireBranch('update branch services')) return;
    if (!catalogSalonId) return;
    setTogglingServiceId(service.id);
    try {
      await api.toggleBranchService(catalogSalonId, service.id, enabled);
      setEnabledBranchServiceIds((prev) => {
        const next = new Set(prev);
        if (enabled) next.add(service.id);
        else next.delete(service.id);
        return next;
      });
      toast({
        title: enabled ? 'Service Added to Branch' : 'Service Removed from Branch',
        description: `"${service.name}" is ${enabled ? 'now offered at' : 'no longer offered at'} ${branchName}.`,
      });
    } catch (error: any) {
      toast({
        title: 'Error updating service',
        description: error.message || 'Failed to update branch service.',
        variant: 'destructive',
      });
    } finally {
      setTogglingServiceId(null);
    }
  }

  async function handleBatchToggleCategory(categoryId: string, enable: boolean) {
    if (!requireBranch('update branch services')) return;
    if (!catalogSalonId) return;
    setBulkLoading(true);
    try {
      await api.batchBranchServices(catalogSalonId, { categoryId, enabled: enable });
      const categoryServices = services.filter(
        (s) => isHqCatalogItem((s as any).salon_id) && s.category_id === categoryId
      );
      setEnabledBranchServiceIds((prev) => {
        const next = new Set(prev);
        categoryServices.forEach((s) => {
          if (enable) next.add(s.id);
          else next.delete(s.id);
        });
        return next;
      });
      const catName = categoryNameById[categoryId] || 'Category';
      toast({
        title: enable ? 'Category Services Enabled' : 'Category Services Disabled',
        description: `All HQ services under "${catName}" are ${enable ? 'now offered at' : 'disabled for'} ${branchName}.`,
      });
    } catch (error: any) {
      toast({
        title: 'Error updating category services',
        description: error.message || 'Failed to update branch category services.',
        variant: 'destructive',
      });
    } finally {
      setBulkLoading(false);
    }
  }

  async function handleBatchToggleAll(enable: boolean) {
    if (!requireBranch('update branch services')) return;
    if (!catalogSalonId) return;
    setBulkLoading(true);
    try {
      await api.batchBranchServices(catalogSalonId, { enableAll: enable, disableAll: !enable, enabled: enable });
      const hqServices = services.filter((s) => isHqCatalogItem((s as any).salon_id));
      setEnabledBranchServiceIds((prev) => {
        const next = new Set(prev);
        hqServices.forEach((s) => {
          if (enable) next.add(s.id);
          else next.delete(s.id);
        });
        return next;
      });
      toast({
        title: enable ? 'All HQ Services Enabled' : 'All HQ Services Disabled',
        description: `All HQ services are ${enable ? 'now offered at' : 'disabled for'} ${branchName}.`,
      });
    } catch (error: any) {
      toast({
        title: 'Error updating services',
        description: error.message || 'Failed to update branch services.',
        variant: 'destructive',
      });
    } finally {
      setBulkLoading(false);
    }
  }

  const visibleServices = useMemo(() => {
    if (!catalogSalonId) return services;
    return services.filter((service) => {
      if (catalogTab === 'hq') {
        return isHqCatalogItem((service as any).salon_id);
      } else {
        const isBranchCustom = (service as any).salon_id === catalogSalonId;
        const isEnabledHq = isHqCatalogItem((service as any).salon_id) && enabledBranchServiceIds.has(service.id);
        return isBranchCustom || isEnabledHq;
      }
    });
  }, [catalogSalonId, catalogTab, services, enabledBranchServiceIds]);

  const visibleCategories = useMemo(() => {
    if (!catalogSalonId) return serviceCategories;
    if (catalogTab === 'hq') {
      return serviceCategories.filter((category) => isHqCatalogItem((category as any).salon_id));
    }
    // In Branch services tab: ONLY show categories that actually have active services offered in this branch!
    const offeredCategoryIds = new Set(
      visibleServices.map((s) => s.category_id).filter(Boolean)
    );
    return serviceCategories.filter((category) => offeredCategoryIds.has(category.id));
  }, [catalogSalonId, catalogTab, serviceCategories, visibleServices]);

  const hqServices = useMemo(
    () => services.filter((s) => isHqCatalogItem((s as any).salon_id)),
    [services]
  );
  const totalHqCount = hqServices.length;
  const offeredHqCount = useMemo(
    () => hqServices.filter((s) => enabledBranchServiceIds.has(s.id)).length,
    [hqServices, enabledBranchServiceIds]
  );
  const offeredPercentage = totalHqCount > 0 ? Math.round((offeredHqCount / totalHqCount) * 100) : 0;

  const filteredModalCategories = useMemo(() => {
    const hqCats = serviceCategories.filter((cat) => isHqCatalogItem((cat as any).salon_id));
    const query = modalSearch.trim().toLowerCase();
    if (!query) return hqCats;

    return hqCats.filter((cat) => {
      const matchCat =
        cat.name.toLowerCase().includes(query) ||
        (cat.description && cat.description.toLowerCase().includes(query));
      if (matchCat) return true;
      return services.some(
        (s) =>
          isHqCatalogItem((s as any).salon_id) &&
          s.category_id === cat.id &&
          s.name.toLowerCase().includes(query)
      );
    });
  }, [serviceCategories, modalSearch, services]);

  const selectedCategory: ServiceCategory | null = useMemo(() => {
    if (selectedCategoryId === 'all') return null;
    return visibleCategories.find((c) => c.id === selectedCategoryId) || null;
  }, [selectedCategoryId, visibleCategories]);

  async function handleDeleteSelectedCategory() {
    if (!requireBranch('delete this category')) return;
    if (!selectedCategory) return;
    if (!canManageCatalog((selectedCategory as any).salon_id)) {
      toast({ title: 'HQ category', description: 'This category is managed by HQ and cannot be edited here.', variant: 'destructive' });
      return;
    }
    try {
      await api.deleteCategory(selectedCategory.id);

      // Refresh lists
      await fetchData();
      setSelectedCategoryId('all');
      toast({ title: 'Category deleted', description: 'The category was removed successfully.' });
    } catch (e: any) {
      toast({ title: 'Error', description: e.message || 'Failed to delete category', variant: 'destructive' });
    }
  }

  useEffect(() => {
    if (!salonReady) return;
    fetchData();
  }, [salonReady, salonId, viewingAll, catalogSalonId]);

  useEffect(() => {
    setCatalogTab('branch');
    setSelectedCategoryId('all');
    setStatusFilter('all');
    setAssignmentFilter('all');
  }, [salonId, viewingAll]);

  /** Service IDs at least one active pro can perform (category specialization − exclusions). */
  const assignedServiceIds = useMemo(() => {
    const byCategory = new Map<string, string[]>();
    for (const service of services) {
      const catId = service.category_id ? String(service.category_id) : '';
      if (!catId) continue;
      const list = byCategory.get(catId);
      if (list) list.push(service.id);
      else byCategory.set(catId, [service.id]);
    }

    const assigned = new Set<string>();
    for (const pro of professionals) {
      if (pro.is_active === false || pro.is_active === 0) continue;
      for (const spec of pro.specializations || []) {
        const catId = spec.category_id ? String(spec.category_id) : '';
        if (!catId) continue;
        const excludedRaw = spec.excluded_service_ids;
        const excluded = new Set<string>(
          Array.isArray(excludedRaw)
            ? excludedRaw.map(String)
            : typeof excludedRaw === 'string'
              ? (() => {
                  try {
                    const parsed = JSON.parse(excludedRaw);
                    return Array.isArray(parsed) ? parsed.map(String) : [];
                  } catch {
                    return [];
                  }
                })()
              : []
        );
        for (const serviceId of byCategory.get(catId) || []) {
          if (!excluded.has(serviceId)) assigned.add(serviceId);
        }
      }
    }
    return assigned;
  }, [professionals, services]);

  const professionalsByServiceId = useMemo(() => {
    const byCategory = new Map<string, string[]>();
    for (const service of services) {
      const catId = service.category_id ? String(service.category_id) : '';
      if (!catId) continue;
      const list = byCategory.get(catId);
      if (list) list.push(service.id);
      else byCategory.set(catId, [service.id]);
    }

    const map = new Map<string, typeof professionals>();
    for (const pro of professionals) {
      if (pro.is_active === false || pro.is_active === 0) continue;
      const covered = new Set<string>();
      for (const spec of pro.specializations || []) {
        const catId = spec.category_id ? String(spec.category_id) : '';
        if (!catId) continue;
        const excludedRaw = spec.excluded_service_ids;
        const excluded = new Set<string>(
          Array.isArray(excludedRaw)
            ? excludedRaw.map(String)
            : typeof excludedRaw === 'string'
              ? (() => {
                  try {
                    const parsed = JSON.parse(excludedRaw);
                    return Array.isArray(parsed) ? parsed.map(String) : [];
                  } catch {
                    return [];
                  }
                })()
              : []
        );
        for (const serviceId of byCategory.get(catId) || []) {
          if (excluded.has(serviceId)) continue;
          covered.add(serviceId);
        }
      }
      for (const serviceId of covered) {
        const list = map.get(serviceId);
        if (list) list.push(pro);
        else map.set(serviceId, [pro]);
      }
    }
    return map;
  }, [professionals, services]);

  const proCountByServiceId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const [serviceId, pros] of professionalsByServiceId) {
      counts.set(serviceId, pros.length);
    }
    return counts;
  }, [professionalsByServiceId]);

  const serviceStats = useMemo(() => {
    const total = visibleServices.length;
    const active = visibleServices.filter((s) => Boolean(s.is_active)).length;
    const categories = visibleCategories.length;
    const unassigned = visibleServices.filter((s) => !assignedServiceIds.has(s.id)).length;
    return { total, active, categories, unassigned };
  }, [visibleServices, visibleCategories, assignedServiceIds]);

  useEffect(() => {
    if (selectedCategoryId !== 'all') {
      const exists = visibleCategories.some((c) => c.id === selectedCategoryId);
      if (!exists) {
        setSelectedCategoryId('all');
      }
    }
  }, [visibleCategories, selectedCategoryId]);

  // Check scroll position and update arrow visibility
  const checkScrollPosition = () => {
    if (!categoryTabsRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = categoryTabsRef.current;
    setCanScrollLeft(scrollLeft > 0);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 1);
  };

  useEffect(() => {
    checkScrollPosition();
    const scrollContainer = categoryTabsRef.current;
    if (scrollContainer) {
      scrollContainer.addEventListener('scroll', checkScrollPosition);
      window.addEventListener('resize', checkScrollPosition);
      return () => {
        scrollContainer.removeEventListener('scroll', checkScrollPosition);
        window.removeEventListener('resize', checkScrollPosition);
      };
    }
  }, [serviceCategories]);

  // Scroll functions
  const scrollLeft = () => {
    if (categoryTabsRef.current) {
      const amount = Math.max(categoryTabsRef.current.clientWidth * 0.6, 160);
      categoryTabsRef.current.scrollBy({ left: -amount, behavior: 'smooth' });
    }
  };

  const scrollRight = () => {
    if (categoryTabsRef.current) {
      const amount = Math.max(categoryTabsRef.current.clientWidth * 0.6, 160);
      categoryTabsRef.current.scrollBy({ left: amount, behavior: 'smooth' });
    }
  };

  // Touch/swipe handlers
  const minSwipeDistance = 50;

  const onTouchStart = (e: React.TouchEvent) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd || !categoryTabsRef.current) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;

    if (isLeftSwipe) {
      categoryTabsRef.current.scrollBy({ left: 200, behavior: 'smooth' });
    }
    if (isRightSwipe) {
      categoryTabsRef.current.scrollBy({ left: -200, behavior: 'smooth' });
    }
  };

  const categoryNameById = useMemo(() => {
    const map: Record<string, string> = {};
    serviceCategories.forEach((c) => {
      map[c.id] = c.name;
    });
    return map;
  }, [serviceCategories]);

  // Filter services: search, category, active status, professional assignment
  const filteredServices = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = visibleServices.filter((service) => {
      if (q) {
        const hay = `${service.name} ${service.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (selectedCategoryId !== 'all' && service.category_id !== selectedCategoryId) return false;

      const isActive = Boolean(service.is_active);
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'inactive' && isActive) return false;

      const hasPro = assignedServiceIds.has(service.id);
      if (assignmentFilter === 'assigned' && !hasPro) return false;
      if (assignmentFilter === 'unassigned' && hasPro) return false;

      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortMode === 'name-desc') {
        return String(b.name || '').localeCompare(String(a.name || ''), undefined, { sensitivity: 'base' });
      }
      if (sortMode === 'price-asc') {
        return Number(a.price_from || 0) - Number(b.price_from || 0);
      }
      if (sortMode === 'price-desc') {
        return Number(b.price_from || 0) - Number(a.price_from || 0);
      }
      if (sortMode === 'duration-asc') {
        return Number(a.duration_minutes || 0) - Number(b.duration_minutes || 0);
      }
      return String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
    });
    return sorted;
  }, [
    visibleServices,
    searchTerm,
    selectedCategoryId,
    statusFilter,
    assignmentFilter,
    assignedServiceIds,
    sortMode,
  ]);

  async function fetchData() {
    try {
      const proSalonId = catalogSalonId || scopedSalonId || undefined;
      const [servicesData, categoriesData, professionalsData] = await Promise.all([
        api.services(scopedSalonId, true, true),
        api.categories(scopedSalonId, true),
        api.professionals(proSalonId, false).catch(() => []),
      ]);

      setServices(asList(servicesData));
      setServiceCategories(asList(categoriesData));
      setProfessionals(asList(professionalsData));
      if (catalogSalonId) {
        void fetchBranchEnabled();
      }
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (savingService) return;
    if (!requireBranch(editingService ? 'edit this service' : 'add a service')) return;
    const name = (serviceNameRef.current?.value ?? '').trim();
    const description = serializeServiceDescriptionPoints(serviceDescPoints);
    const durationMinutes = parseInt(serviceDurationRef.current?.value ?? '30', 10) || 30;
    const priceDisplay = parseFloat(servicePriceRef.current?.value ?? '0') || 0;

    const nextErrors: typeof formErrors = {};
    if (!name) nextErrors.name = 'Service name is required';
    else {
      const nameErr = textLengthError(name, { required: true, ...FORM_LIMITS.serviceName, label: 'Service name' });
      if (nameErr) nextErrors.name = nameErr;
    }
    if (!formData.category_id) nextErrors.category = 'Select a category';
    if (!(priceDisplay > 0)) nextErrors.price = 'Price must be greater than zero';
    else {
      const priceErr = numberRangeError(priceDisplay, { required: true, ...FORM_LIMITS.price, label: 'Price' });
      if (priceErr) nextErrors.price = priceErr;
    }
    if (durationMinutes < 30) nextErrors.duration = 'Duration must be at least 30 minutes';
    else {
      const durationErr = numberRangeError(durationMinutes, { required: true, ...FORM_LIMITS.durationMinutes, label: 'Duration', integer: true });
      if (durationErr) nextErrors.duration = durationErr;
    }
    const descErr = serviceDescriptionPointsError(serviceDescPoints);
    if (descErr) {
      toast({ title: 'Error', description: descErr, variant: 'destructive' });
      return;
    }
    if (Object.keys(nextErrors).length) {
      setFormErrors(nextErrors);
      return;
    }

    const serviceSalonScope = editingService
      ? ((editingService as any).salon_id as string | null) ?? null
      : catalogTab === 'hq'
        ? null
        : catalogSalonId;
    const duplicateService = findDuplicateCatalogName(
      services as Array<{ id: string; name?: string | null; salon_id?: string | null }>,
      name,
      serviceSalonScope,
      editingService?.id
    );
    if (duplicateService) {
      setFormErrors({ name: `A service named "${normalizeCatalogName(name)}" already exists` });
      toast({
        title: 'Duplicate service',
        description: `A service named "${normalizeCatalogName(name)}" already exists.`,
        variant: 'destructive',
      });
      return;
    }

    setFormErrors({});
    setSavingService(true);

    try {
      const dataToSave: any = {
        name: normalizeCatalogName(name),
        description,
        duration_minutes: durationMinutes,
        price_from: priceDisplay,
        // Keep stored denomination stable; UI converts ledger/base → display currency.
        base_currency: editingService
          ? String((editingService as any).base_currency || ledgerCurrency)
          : ledgerCurrency,
        category_id: formData.category_id,
        is_active: formData.is_active,
      };
      if (!editingService) {
        if (!isHQ && !catalogSalonId) {
          toast({
            title: 'Error',
            description: 'This account is not assigned to a branch, so a service cannot be added.',
            variant: 'destructive',
          });
          return;
        }
        dataToSave.salon_id = catalogTab === 'hq' ? null : catalogSalonId;
      }

      if (editingService) {
        if (!canManageCatalog((editingService as any).salon_id)) {
          toast({
            title: 'HQ service',
            description: 'This service is managed by HQ. You can assign it to professionals, but you cannot edit it.',
            variant: 'destructive',
          });
          return;
        }
        await api.updateService(editingService.id, dataToSave);
        toast({ title: 'Success', description: 'Service updated successfully' });
      } else {
        await api.createService(dataToSave, scopedSalonId);
        toast({ title: 'Success', description: 'Service created successfully' });
      }

      setDialogOpen(false);
      resetForm();
      fetchData();
    } catch (error: any) {
      console.error('Currency conversion or save failed:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to save service. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setSavingService(false);
    }
  }

  async function handleDelete(id: string) {
    if (!requireBranch('delete this service')) return;
    const service = services.find((row) => row.id === id);
    if (service && !canManageCatalog((service as any).salon_id)) {
      toast({
        title: 'HQ service',
        description: 'This service is managed by HQ and cannot be deleted here.',
        variant: 'destructive',
      });
      return;
    }
    try {
      await api.deleteService(id);
      setServices((prev) => prev.filter((s) => s.id !== id));
      toast({ title: 'Success', description: 'Service deleted successfully' });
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
      duration_minutes: 30,
      price_from: 0,
      category_id: '',
      description: '',
      is_active: true,
    });
    setServiceDescPoints(['', '', '']);
    setEditingService(null);
  }

  function handleEdit(service: Service) {
    if (!requireBranch('edit this service')) return;
    if (!canManageCatalog((service as any).salon_id)) {
      toast({
        title: 'HQ service',
        description: 'This service is managed by HQ. Assign it to professionals from the Professionals page.',
      });
      return;
    }
    setEditingService(service);
    const nextDesc = service.description || '';
    setFormData({
      name: service.name,
      duration_minutes: service.duration_minutes,
      price_from: Number(service.price_from) || 0,
      category_id: service.category_id || '',
      description: nextDesc,
      // Prefer explicit inactive (false/0) over `|| true`, which forced Active on edit.
      is_active: Boolean(service.is_active),
    });
    setServiceDescPoints(parseServiceDescriptionPoints(nextDesc));
    setDialogOpen(true);
  }

  function formatPrice(priceFrom: number, baseCurrency?: string | null): string {
    const from = String(baseCurrency || ledgerCurrency || selectedCurrency).toUpperCase();
    const converted = convertAmount(Number(priceFrom) || 0, from, selectedCurrency);
    return formatCurrency(converted);
  }

  const canSubmit = Boolean(formData.category_id) && !savingService;

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">Services</h1>
            <p className="text-sm text-slate-600 mt-1">
              {catalogSalonId
                ? catalogTab === 'hq'
                  ? isHQ
                    ? 'Shared HQ catalog for this branch. New items here apply to every location.'
                    : 'HQ services are view-only. Assign them to professionals from the Professionals page.'
                  : `Add and edit services for ${branchName}.`
                : 'Manage your salon services'}
            </p>
          </div>
          {(isHQ || catalogTab === 'branch') && (
          <div className="flex gap-2 flex-shrink-0">
            <Button 
              variant="outline" 
              onClick={() => {
                if (!requireBranch('add a category')) return;
                setCategoryDialogOpen(true);
              }}
              size="sm"
              className="text-xs sm:text-sm border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
            >
              <Plus className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2" />
              <span className="hidden sm:inline">Add Category</span>
              <span className="sm:hidden">Category</span>
            </Button>
            <Button 
              onClick={() => {
                if (!requireBranch('add a service')) return;
                setDialogOpen(true);
              }}
              size="sm"
              className="text-xs sm:text-sm bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
            >
              <Plus className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2" />
              <span className="hidden sm:inline">Add Service</span>
              <span className="sm:hidden">Service</span>
          </Button>
          </div>
          )}
        </div>

        <ServicesStatsRow
          total={serviceStats.total}
          active={serviceStats.active}
          categories={serviceStats.categories}
          unassigned={serviceStats.unassigned}
        />

        {Boolean(catalogSalonId) && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-1 p-1 bg-white rounded-xl border border-[var(--admin-border)] shadow-sm w-full sm:w-fit">
              <button
                type="button"
                onClick={() => {
                  setCatalogTab('branch');
                  setSelectedCategoryId('all');
                }}
                className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  catalogTab === 'branch'
                    ? 'bg-[var(--admin-blue)] text-white shadow-sm'
                    : 'text-slate-600 hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]'
                }`}
              >
                {branchName} Services ({services.filter((s) => (s as any).salon_id === catalogSalonId || (isHqCatalogItem((s as any).salon_id) && enabledBranchServiceIds.has(s.id))).length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setCatalogTab('hq');
                  setSelectedCategoryId('all');
                }}
                className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  catalogTab === 'hq'
                    ? 'bg-[var(--admin-blue)] text-white shadow-sm'
                    : 'text-slate-600 hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]'
                }`}
              >
                HQ Services ({services.filter((s) => isHqCatalogItem((s as any).salon_id)).length})
              </button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setBulkModalOpen(true)}
              className="h-9 gap-1.5 text-xs sm:text-sm font-medium border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] text-slate-800"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-slate-600" />
              <span>Category Offering Settings</span>
            </Button>
          </div>
        )}

        {/* Filters — search + status/assignment chips + sort */}
        <div className="rounded-xl border border-[var(--admin-border)] bg-white p-3 sm:p-3.5 shadow-sm space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
            <div className="w-full sm:max-w-sm">
              <div className="relative">
                <Search className="h-4 w-4 absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Search services..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10 h-9 text-sm border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <div
                className="inline-flex flex-wrap gap-1 bg-[var(--admin-canvas)] rounded-full p-1 border border-[var(--admin-border)]"
                role="group"
                aria-label="Filter by status"
              >
                {(
                  [
                    { label: 'All', value: 'all' as const },
                    { label: 'Active', value: 'active' as const },
                    { label: 'Inactive', value: 'inactive' as const },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setStatusFilter(option.value)}
                    className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition ${
                      statusFilter === option.value
                        ? 'bg-[var(--admin-blue)] text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-900 hover:bg-white'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div
                className="inline-flex flex-wrap gap-1 bg-[var(--admin-canvas)] rounded-full p-1 border border-[var(--admin-border)]"
                role="group"
                aria-label="Filter by professional assignment"
              >
                {(
                  [
                    { label: 'All pros', value: 'all' as const },
                    { label: 'Pro assigned', value: 'assigned' as const },
                    { label: 'No pro', value: 'unassigned' as const },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setAssignmentFilter(option.value)}
                    className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition ${
                      assignmentFilter === option.value
                        ? 'bg-[var(--admin-blue)] text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-900 hover:bg-white'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Sort services"
                value={sortMode}
                onChange={(e) =>
                  setSortMode(
                    e.target.value as
                      | 'name-asc'
                      | 'name-desc'
                      | 'price-asc'
                      | 'price-desc'
                      | 'duration-asc'
                  )
                }
                className="h-9 rounded-lg border border-[var(--admin-border)] bg-white px-2.5 text-xs sm:text-sm text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-[var(--admin-blue)]"
              >
                <option value="name-asc">Sort: A–Z</option>
                <option value="name-desc">Sort: Z–A</option>
                <option value="price-asc">Price: Low–High</option>
                <option value="price-desc">Price: High–Low</option>
                <option value="duration-asc">Duration: Short–Long</option>
              </select>
            </div>
          </div>
        </div>

        {loading && services.length === 0 ? (
          <div className="text-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--admin-blue)] mx-auto" />
          </div>
        ) : (
          <div className="space-y-3 sm:space-y-4">
            <div className="flex justify-between items-center">
              <p className="text-xs sm:text-sm text-slate-600">
                Showing {filteredServices.length} of {visibleServices.length} services
              </p>
            </div>

            {/* Category Filter as Tabs with arrow navigation */}
            <div className="w-full flex items-center gap-1 sm:gap-2">
              {/* Left Arrow */}
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7 sm:h-8 sm:w-8 flex-shrink-0"
                onClick={scrollLeft}
                disabled={!canScrollLeft}
              >
                <ChevronLeft className="h-3 w-3 sm:h-4 sm:w-4" />
              </Button>

              {/* Scrollable Tabs Container */}
              <div 
                ref={categoryTabsRef}
                className="flex-1 min-w-0 overflow-x-auto scroll-smooth scrollbar-hide [&::-webkit-scrollbar]:hidden"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none', WebkitOverflowScrolling: 'touch' }}
                onTouchStart={onTouchStart}
                onTouchMove={onTouchMove}
                onTouchEnd={onTouchEnd}
              >
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-max px-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('all')}
                    className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-full text-xs sm:text-sm border whitespace-nowrap ${
                    selectedCategoryId === 'all'
                      ? 'bg-[var(--admin-blue)] text-white border-[var(--admin-blue)] shadow-sm'
                      : 'bg-white text-slate-700 border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)]'
                  }`}
                >
                  All
                </button>
                  {visibleCategories.map((category) => {
                    return (
                      <button
                        key={category.id}
                        type="button"
                        onClick={() => setSelectedCategoryId(category.id)}
                        className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-full text-xs sm:text-sm border whitespace-nowrap ${
                          selectedCategoryId === category.id
                            ? 'bg-[var(--admin-blue)] text-white border-[var(--admin-blue)] shadow-sm'
                            : 'bg-white text-slate-700 border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)]'
                        }`}
                        title={category.description || category.name}
                      >
                        {category.name}
                        {catalogSalonId && catalogTab === 'branch' && !(category as any).salon_id ? (
                          <span className="ml-1 text-[10px] opacity-70">HQ</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Arrow */}
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7 sm:h-8 sm:w-8 flex-shrink-0"
                onClick={scrollRight}
                disabled={!canScrollRight}
              >
                <ChevronRight className="h-3 w-3 sm:h-4 sm:w-4" />
              </Button>

              {/* Fixed controls for selected category */}
              {(isHQ || catalogTab === 'branch') && (
              <div className="hidden sm:flex items-center gap-2 flex-shrink-0 ml-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!selectedCategory || !canManageCatalog((selectedCategory as any).salon_id)}
                  onClick={() => {
                    if (!selectedCategory) return;
                    if (!canManageCatalog((selectedCategory as any).salon_id)) return;
                    setEditingCategory(selectedCategory);
                    setNewCategoryName(selectedCategory.name);
                    const nextCatDesc = selectedCategory.description || '';
                    setNewCategoryDescription(nextCatDesc);
                    setCategoryDescLength(nextCatDesc.length);
                    setCategoryDialogOpen(true);
                  }}
                >
                  <Edit2 className="h-3 w-3 mr-1" /> Edit
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={!selectedCategory || !canManageCatalog((selectedCategory as any).salon_id)}
                    >
                      <Trash2 className="h-3 w-3 mr-1" /> Delete
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete category</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will remove the category
                        {selectedCategory ? ` "${selectedCategory.name}" ` : ' '}
                        and any services will become uncategorized. This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => handleDeleteSelectedCategory()}
                        disabled={!selectedCategory}
                        className="bg-red-600 hover:bg-red-700 text-white focus:ring-red-600"
                      >
                        Delete
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              )}
            </div>


            {filteredServices.length === 0 ? (
              <Card className="border-[var(--admin-border)] shadow-sm">
                <CardContent className="text-center py-8 sm:py-12 px-4">
                  <p className="text-xs sm:text-sm text-slate-500">
                    {services.length === 0 && visibleServices.length === 0
                      ? "No services yet. Create your first service to get started."
                      : visibleServices.length === 0
                        ? catalogTab === 'hq'
                          ? 'No HQ services to show.'
                          : 'No branch services yet. Add a category or service for this location.'
                      : statusFilter !== 'all' || assignmentFilter !== 'all' || searchTerm.trim() || selectedCategoryId !== 'all'
                        ? 'No services match your current filters. Try adjusting status, assignment, category, or search.'
                        : `No services found in "${serviceCategories.find(c => c.id === selectedCategoryId)?.name || 'this category'}". Try selecting a different category or create services for this category.`
                    }
                  </p>
                </CardContent>
              </Card>
            ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 items-stretch">
              {filteredServices.map((service) => {
                const canManage = canManageCatalog((service as any).salon_id);
                const isHqItem = isHqCatalogItem((service as any).salon_id);
                return (
                  <ServiceCard
                    key={service.id}
                    name={service.name}
                    referenceId={(service as any).reference_id}
                    categoryName={
                      service.category_id
                        ? categoryNameById[service.category_id] || 'Uncategorized'
                        : null
                    }
                    isHqItem={Boolean(isHqItem && catalogSalonId)}
                    descriptionPoints={parseServiceDescriptionPoints(service.description).filter(Boolean)}
                    priceLabel={formatPrice(
                      service.price_from,
                      (service as any).base_currency
                    )}
                    durationMinutes={Number(service.duration_minutes || 0)}
                    proCount={proCountByServiceId.get(service.id) || 0}
                    hasProAssigned={assignedServiceIds.has(service.id)}
                    isActive={Boolean(service.is_active)}
                    canManage={canManage}
                    isHqOfferMode={Boolean(catalogSalonId && isHqItem)}
                    offeredInBranch={enabledBranchServiceIds.has(service.id)}
                    branchName={branchName}
                    togglingActive={togglingActiveId === service.id}
                    togglingOffer={togglingServiceId === service.id}
                    onOpen={() => {
                      setSelectedServiceDetail(service);
                      setServiceDetailOpen(true);
                    }}
                    onAssignPro={() => setAssignProService(service)}
                    onEdit={() => handleEdit(service)}
                    onDelete={() => handleDelete(service.id)}
                    onToggleActive={(checked) => handleToggleServiceActive(service, checked)}
                    onToggleOffer={(checked) => handleToggleBranchService(service, checked)}
                  />
                );
              })}
            </div>
            )}
          </div>
        )}

        {/* Service Dialog */}
        <Dialog
          open={dialogOpen}
          onOpenChange={(open) => {
            if (savingService) return;
            setDialogOpen(open);
            if (open && !editingService) resetForm();
            if (!open) {
              resetForm();
              setSavingService(false);
            }
          }}
        >
          <DialogContent className="max-w-3xl max-h-[92vh] min-h-0 w-[calc(100vw-2rem)] sm:w-full flex flex-col gap-0 overflow-hidden p-0 border-[var(--admin-border)] shadow-xl">
            <div className="shrink-0 px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white">
              <DialogHeader className="space-y-0">
                <DialogTitle className="text-lg sm:text-xl font-semibold tracking-tight break-words pr-8 text-slate-900">
                  {editingService ? 'Edit Service' : 'Add New Service'}
                </DialogTitle>
              </DialogHeader>
            </div>
            <form
              key={`service-form-${editingService?.id ?? 'new'}-${dialogOpen}`}
              onSubmit={handleSubmit}
              className="flex min-h-0 flex-1 flex-col min-w-0 overflow-hidden"
            >
              <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-5 pb-3 space-y-3 sm:space-y-4">
              <div className="space-y-2 min-w-0">
                {serviceCategories.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-300 p-3 text-center">
                    <p className="text-[11px] text-slate-500 mb-2 leading-tight">
                      No categories yet. Add one to continue.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setCategoryDialogOpen(true)}
                      className="mx-auto text-xs h-8"
                    >
                      <Plus className="h-3 w-3 mr-1.5" />
                      Add Category
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label className="text-xs font-semibold">Category</Label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="inline-flex gap-0.5 bg-slate-50 rounded-md p-0.5 border border-slate-200">
                          <button
                            type="button"
                            onClick={() =>
                              setServiceFormCategorySortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                            }
                            className="px-2 py-0.5 text-[10px] font-medium rounded transition bg-white text-slate-800 border border-slate-200 hover:bg-slate-100"
                          >
                            {serviceFormCategorySortDirection === 'asc' ? 'A→Z' : 'Z→A'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setServiceFormCategorySortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                            }
                            className="px-1.5 py-0.5 text-[10px] font-medium rounded transition bg-white text-slate-800 border border-slate-200 hover:bg-slate-100"
                            title="Toggle sort direction"
                          >
                            {serviceFormCategorySortDirection === 'asc' ? '↑' : '↓'}
                          </button>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="text-[10px] h-7 px-2"
                          onClick={() => setCategoryDialogOpen(true)}
                        >
                          <Plus className="h-3 w-3 mr-1" />
                          Add Category
                        </Button>
                      </div>
                    </div>

                    {/* Selectable category carousel */}
                    <div className={`border rounded-md p-2 sm:p-3 min-w-0 ${formErrors.category ? 'border-red-500' : 'border-slate-200'}`}>
                      <div className="relative flex items-center gap-1.5 min-w-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7 flex-shrink-0"
                          onClick={() => {
                            if (serviceFormCategoryScrollRef.current) {
                              serviceFormCategoryScrollRef.current.scrollBy({ left: -200, behavior: 'smooth' });
                            }
                          }}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </Button>

                        <div
                          ref={serviceFormCategoryScrollRef}
                          className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden scroll-smooth [&::-webkit-scrollbar]:hidden"
                          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                        >
                          <div className="flex gap-1.5 min-w-max">
                            {[...serviceCategories]
                              .sort((a, b) => {
                                const comparison = a.name.localeCompare(b.name);
                                return serviceFormCategorySortDirection === 'asc' ? comparison : -comparison;
                              })
                              .map((category) => {
                                const isSelected = formData.category_id === category.id;
                                return (
                                  <button
                                    key={category.id}
                                    type="button"
                                    onClick={() => {
                                      setFormData({ ...formData, category_id: category.id });
                                      if (formErrors.category) {
                                        setFormErrors((prev) => ({ ...prev, category: undefined }));
                                      }
                                    }}
                                    className={`px-2.5 py-1 rounded-full border text-[11px] sm:text-xs font-medium transition-all whitespace-nowrap ${
                                      isSelected
                                        ? 'bg-[var(--admin-blue)] text-white border-[var(--admin-blue)] ring-1 ring-[var(--admin-blue)]/30'
                                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hover:border-slate-400'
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
                          onClick={() => {
                            if (serviceFormCategoryScrollRef.current) {
                              serviceFormCategoryScrollRef.current.scrollBy({ left: 200, behavior: 'smooth' });
                            }
                          }}
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
                {formErrors.category && (
                  <p className="text-[11px] leading-tight text-red-600">{formErrors.category}</p>
                )}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                  <Label className="text-xs font-medium">Service name</Label>
                  <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                </div>
                <Input
                  ref={serviceNameRef}
                  id="name"
                  defaultValue={formData.name}
                  maxLength={FORM_LIMITS.serviceName.max}
                  required
                  className="text-sm h-9"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                  <Label className="text-xs font-medium">Description</Label>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    Optional · max 3 bullets · {FORM_LIMITS.serviceDescriptionPoint.max} chars each
                  </span>
                </div>
                <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50/50 p-2.5">
                  {serviceDescPoints.map((point, index) => (
                    <div key={index} className="flex items-center gap-2 min-w-0">
                      <span className="text-slate-400 text-sm leading-none select-none shrink-0" aria-hidden>
                        •
                      </span>
                      <Input
                        id={index === 0 ? 'description' : `description-${index + 1}`}
                        value={point}
                        maxLength={FORM_LIMITS.serviceDescriptionPoint.max}
                        onChange={(e) => {
                          const next = clampText(e.target.value, FORM_LIMITS.serviceDescriptionPoint.max);
                          setServiceDescPoints((prev) => {
                            const copy: [string, string, string] = [...prev];
                            copy[index] = next;
                            return copy;
                          });
                        }}
                        placeholder={`Bullet point ${index + 1}`}
                        className="text-sm h-9 bg-white"
                      />
                      <CharCount
                        length={point.length}
                        max={FORM_LIMITS.serviceDescriptionPoint.max}
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 min-w-0">
                <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                  <Label className="text-xs font-medium">Duration (min)</Label>
                  <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                </div>
                  <Input
                    ref={serviceDurationRef}
                    id="duration_minutes"
                    type="number"
                    min={FORM_LIMITS.durationMinutes.min}
                    max={FORM_LIMITS.durationMinutes.max}
                    defaultValue={formData.duration_minutes}
                    onWheel={(e) => {
                      const input = e.currentTarget;
                      const currentValue = parseInt(input.value || '1', 10) || 1;
                      if (e.deltaY < 0) {
                        input.value = String(currentValue + 1);
                      } else if (e.deltaY > 0 && currentValue > 1) {
                        input.value = String(currentValue - 1);
                      }
                      e.preventDefault();
                    }}
                    required
                    className={`text-sm h-9 ${formErrors.duration ? errorInputClass : ''}`}
                  />
                {formErrors.duration && <p className="text-[11px] leading-tight text-red-600">{formErrors.duration}</p>}
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                  <Label className="text-xs font-medium">
                    Price (stored {ledgerCurrency}
                    {ledgerCurrency !== selectedCurrency
                      ? ` · shows as ${selectedCurrency}`
                      : ''}
                    )
                  </Label>
                  <span className="text-[10px] text-slate-400 shrink-0">Required</span>
                </div>
                  <Input
                    ref={servicePriceRef}
                    id="price_from"
                    type="number"
                    step="0.01"
                    min={FORM_LIMITS.price.min}
                    max={FORM_LIMITS.price.max}
                    defaultValue={formData.price_from}
                    onWheel={(e) => {
                      const input = e.currentTarget;
                      const currentValue = parseFloat(input.value || '0') || 0;
                      if (e.deltaY < 0) {
                        input.value = String(Math.round((currentValue + 0.01) * 100) / 100);
                      } else if (e.deltaY > 0 && currentValue > 0) {
                        input.value = String(Math.max(0, Math.round((currentValue - 0.01) * 100) / 100));
                      }
                      e.preventDefault();
                    }}
                    required
                    disabled={currencyLoading}
                    className={`text-sm h-9 ${formErrors.price ? errorInputClass : ''}`}
                  />
                {formErrors.price && <p className="text-[11px] leading-tight text-red-600">{formErrors.price}</p>}
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">Status</Label>
                <div className="flex flex-wrap items-center justify-between gap-2 p-2 border rounded-md bg-slate-50 min-w-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                <input
                  type="checkbox"
                  id="is_active"
                      checked={Boolean(formData.is_active)}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                      className="rounded h-3.5 w-3.5 cursor-pointer shrink-0"
                />
                    <Label htmlFor="is_active" className="text-xs cursor-pointer font-medium leading-tight">
                      Active (bookable)
                    </Label>
                  </div>
                  <Badge 
                    variant={Boolean(formData.is_active) ? "default" : "destructive"} 
                    className="text-[10px] px-1.5 py-0 shrink-0"
                  >
                    {Boolean(formData.is_active) ? 'Listed' : 'Hidden'}
                  </Badge>
                </div>
                <p className="text-[10px] text-slate-500 leading-tight">
                  Inactive stays in your list but won&apos;t be bookable.
                </p>
              </div>
              </div>

          <div className="shrink-0 border-t border-[var(--admin-border)] bg-white px-4 sm:px-5 py-3">
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={savingService}
                  onClick={() => {
                    if (savingService) return;
                    setDialogOpen(false);
                    resetForm();
                  }}
                  className="w-full sm:w-auto text-xs h-8 border-[var(--admin-border)]"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={!canSubmit}
                  className="w-full sm:w-auto text-xs h-8 disabled:opacity-50 disabled:cursor-not-allowed bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                >
                  {savingService ? (
                    <>
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      {editingService ? 'Saving…' : 'Creating…'}
                    </>
                  ) : editingService ? (
                    'Save'
                  ) : (
                    'Create'
                  )}
                </Button>
            </div>
          </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Add/Edit Category Dialog */}
        <Dialog open={categoryDialogOpen} onOpenChange={(open) => {
          setCategoryDialogOpen(open);
          if (open && !editingCategory) {
            setNewCategoryName('');
            setNewCategoryDescription('');
            setCategoryDescLength(0);
          }
          if (!open) {
            setEditingCategory(null);
            setNewCategoryName('');
            setNewCategoryDescription('');
            setCategoryDescLength(0);
          }
        }}>
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto p-0 border-[var(--admin-border)] shadow-xl">
            <DialogHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white">
              <div className="flex items-center justify-between">
                <DialogTitle className="text-base sm:text-lg md:text-xl">{editingCategory ? 'Edit Category' : 'Add New Category'}</DialogTitle>
                {editingCategory && (editingCategory as any).reference_id && (
                  <Badge variant="outline" className="text-[9px] font-mono">
                    {(editingCategory as any).reference_id}
                  </Badge>
                )}
              </div>
            </DialogHeader>
            <div key={`category-form-${editingCategory?.id ?? 'new'}-${categoryDialogOpen}`} className="space-y-3 sm:space-y-4 px-4 sm:px-5 py-4">
              <div className="space-y-1.5 sm:space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label className="text-xs sm:text-sm md:text-base">Category Name</Label>
                  <span className="text-[10px] text-slate-400">Required</span>
                </div>
                <Input
                  ref={categoryNameRef}
                  id="cat_name"
                  defaultValue={newCategoryName}
                  maxLength={FORM_LIMITS.categoryName.max}
                  placeholder="e.g. Hair Care"
                  className="text-sm sm:text-base h-9 sm:h-10"
                />
              </div>

              <div className="space-y-1.5 sm:space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                  <Label className="text-xs sm:text-sm md:text-base">Description</Label>
                  <div className="flex items-center gap-2 shrink-0">
                    <CharCount length={categoryDescLength} max={FORM_LIMITS.categoryDescription.max} />
                    <span className="text-[10px] text-slate-400">Optional</span>
                  </div>
                </div>
                <Textarea
                  ref={categoryDescRef}
                  id="cat_desc"
                  defaultValue={newCategoryDescription}
                  maxLength={FORM_LIMITS.categoryDescription.max}
                  onChange={(e) => setCategoryDescLength(e.target.value.length)}
                  rows={3}
                  placeholder="Optional description"
                  className="text-sm sm:text-base min-h-[80px] sm:min-h-[100px]"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCategoryDialogOpen(false)}
                  className="w-full sm:w-auto text-xs sm:text-sm h-9 sm:h-10"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={addingCategory}
                  className="w-full sm:w-auto text-xs sm:text-sm h-9 sm:h-10 bg-[var(--admin-blue)] text-white hover:bg-[var(--admin-blue-strong)]"
                  onClick={async () => {
                    if (!requireBranch(editingCategory ? 'edit this category' : 'add a category')) return;
                    const name = (categoryNameRef.current?.value ?? '').trim();
                    if (!name) {
                      toast({ title: 'Error', description: 'Category name is required', variant: 'destructive' });
                      return;
                    }
                    const catNameErr = textLengthError(name, { required: true, ...FORM_LIMITS.categoryName, label: 'Category name' });
                    if (catNameErr) {
                      toast({ title: 'Error', description: catNameErr, variant: 'destructive' });
                      return;
                    }
                    const catDescErr = textLengthError(categoryDescRef.current?.value ?? '', { ...FORM_LIMITS.categoryDescription, label: 'Description' });
                    if (catDescErr) {
                      toast({ title: 'Error', description: catDescErr, variant: 'destructive' });
                      return;
                    }
                    const categorySalonScope = editingCategory
                      ? ((editingCategory as any).salon_id as string | null) ?? null
                      : catalogTab === 'hq'
                        ? null
                        : catalogSalonId;
                    const duplicateCategory = findDuplicateCatalogName(
                      serviceCategories as Array<{
                        id: string;
                        name?: string | null;
                        salon_id?: string | null;
                      }>,
                      name,
                      categorySalonScope,
                      editingCategory?.id
                    );
                    if (duplicateCategory) {
                      toast({
                        title: 'Duplicate category',
                        description: `A category named "${normalizeCatalogName(name)}" already exists.`,
                        variant: 'destructive',
                      });
                      return;
                    }
                    try {
                      setAddingCategory(true);
                      const description = (categoryDescRef.current?.value ?? '').trim() || null;
                      const payload: any = { name: normalizeCatalogName(name), description };
                      if (!editingCategory) {
                        if (!isHQ && !catalogSalonId) {
                          toast({
                            title: 'Error',
                            description: 'This account is not assigned to a branch, so a category cannot be added.',
                            variant: 'destructive',
                          });
                          return;
                        }
                        payload.salon_id = catalogTab === 'hq' ? null : catalogSalonId;
                      }

                      let data: any, error: any;
                      if (editingCategory) {
                        if (!canManageCatalog((editingCategory as any).salon_id)) {
                          toast({
                            title: 'HQ category',
                            description: 'This category is managed by HQ and cannot be edited here.',
                            variant: 'destructive',
                          });
                          return;
                        }
                        data = await api.updateCategory(editingCategory.id, payload);
                        error = null;
                      } else {
                        data = await api.createCategory(payload, scopedSalonId);
                        error = null;
                      }
                      
                      if (error) throw error;

                      await fetchData();

                      if (!editingCategory) {
                        setFormData((prev) => ({ ...prev, category_id: data.id }));
                      }
                      
                      setEditingCategory(null);
                      setNewCategoryName('');
                      setNewCategoryDescription('');
                      setCategoryDialogOpen(false);
                      toast({ 
                        title: editingCategory ? 'Category updated' : 'Category created', 
                        description: editingCategory ? 'Category updated successfully' : 'New category added successfully' 
                      });
                    } catch (e: any) {
                      toast({ title: 'Error', description: e.message || `Failed to ${editingCategory ? 'update' : 'add'} category`, variant: 'destructive' });
                    } finally {
                      setAddingCategory(false);
                    }
                  }}
                >
                  {addingCategory ? 'Saving...' : editingCategory ? 'Update Category' : 'Save Category'}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Category Offering Settings Dialog */}
        <Dialog open={bulkModalOpen} onOpenChange={setBulkModalOpen}>
          <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden rounded-2xl border border-[var(--admin-border)] shadow-2xl bg-white">
            {/* Modal Header */}
            <div className="px-6 pt-6 pb-4 border-b border-slate-100 bg-gradient-to-b from-slate-50/80 to-white">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-xl bg-[var(--admin-blue)] text-white flex items-center justify-center shrink-0 shadow-sm">
                    <SlidersHorizontal className="h-5 w-5" />
                  </div>
                  <div>
                    <DialogTitle className="text-lg sm:text-xl font-bold text-slate-900">
                      Configure HQ Services for {branchName}
                    </DialogTitle>
                    <DialogDescription className="text-xs sm:text-sm text-slate-500 mt-1">
                      Choose which HQ catalog services or categories are offered at {branchName}. Enabled services become bookable immediately.
                    </DialogDescription>
                  </div>
                </div>
              </div>

              {/* Progress & Quick Actions Card */}
              <div className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
                      <span>HQ Catalog Offered at {branchName}:</span>
                      <span className="font-bold text-slate-900 text-sm">{offeredHqCount} / {totalHqCount}</span>
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-emerald-300 bg-emerald-50 text-emerald-700 font-semibold">
                        {offeredPercentage}%
                      </Badge>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={bulkLoading || offeredHqCount === totalHqCount}
                      onClick={() => handleBatchToggleAll(true)}
                      className="text-xs h-8 px-3 font-semibold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border-emerald-300"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                      Enable All ({totalHqCount})
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={bulkLoading || offeredHqCount === 0}
                      onClick={() => handleBatchToggleAll(false)}
                      className="text-xs h-8 px-3 font-semibold text-slate-600 hover:text-red-700 hover:bg-red-50 hover:border-red-200"
                    >
                      <XCircle className="h-3.5 w-3.5 mr-1 text-slate-400" />
                      Disable All
                    </Button>
                  </div>
                </div>

                {/* Visual Progress Bar */}
                <div className="h-2 w-full bg-slate-200/70 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${offeredPercentage}%` }}
                  />
                </div>
              </div>

              {/* In-Modal Search Input */}
              <div className="relative mt-3">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Filter categories or services..."
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  className="pl-9 h-9 text-xs sm:text-sm bg-white border-slate-200 focus:border-slate-400"
                />
              </div>
            </div>

            {/* Categories and Accordion Services List */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3 min-h-[220px] max-h-[50vh]">
              {filteredModalCategories.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-xs sm:text-sm">
                  No HQ categories or services found matching &quot;{modalSearch}&quot;.
                </div>
              ) : (
                filteredModalCategories.map((category) => {
                  const catHqServices = services.filter(
                    (s) => isHqCatalogItem((s as any).salon_id) && s.category_id === category.id
                  );
                  const enabledCount = catHqServices.filter((s) => enabledBranchServiceIds.has(s.id)).length;
                  const allInCatEnabled = catHqServices.length > 0 && enabledCount === catHqServices.length;
                  const hasPartial = enabledCount > 0 && !allInCatEnabled;
                  const isExpanded = expandedCategoryIds.has(category.id) || modalSearch.trim().length > 0;
                  const catPercentage = catHqServices.length > 0 ? Math.round((enabledCount / catHqServices.length) * 100) : 0;

                  return (
                    <div
                      key={category.id}
                      className="rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-all overflow-hidden shadow-xs"
                    >
                      {/* Category Header Row */}
                      <div className="p-3.5 flex items-center justify-between gap-3 bg-white">
                        <div
                          className="min-w-0 flex-1 cursor-pointer select-none"
                          onClick={() => toggleExpandCategory(category.id)}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm text-slate-900">
                              {category.name}
                            </span>
                            <Badge
                              variant="outline"
                              className={
                                allInCatEnabled
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-semibold'
                                  : hasPartial
                                  ? 'bg-amber-50 text-amber-700 border-amber-200 text-[10px] font-semibold'
                                  : 'text-slate-400 border-slate-200 text-[10px]'
                              }
                            >
                              {allInCatEnabled ? <Check className="h-2.5 w-2.5 mr-1" /> : null}
                              {enabledCount} of {catHqServices.length} offered
                            </Badge>
                          </div>
                          {category.description && (
                            <p className="text-xs text-slate-500 mt-0.5 truncate">
                              {category.description}
                            </p>
                          )}
                          {/* Mini progress line for this category */}
                          <div className="h-1 w-28 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                allInCatEnabled ? 'bg-emerald-500' : hasPartial ? 'bg-amber-500' : 'bg-slate-300'
                              }`}
                              style={{ width: `${catPercentage}%` }}
                            />
                          </div>
                        </div>

                        {/* Action Buttons on Right */}
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            variant={allInCatEnabled ? 'outline' : 'default'}
                            size="sm"
                            disabled={bulkLoading || catHqServices.length === 0}
                            onClick={() => handleBatchToggleCategory(category.id, !allInCatEnabled)}
                            className={`text-xs h-8 font-medium ${
                              allInCatEnabled
                                ? 'text-slate-600 hover:text-red-700 hover:bg-red-50 hover:border-red-200 border-slate-200'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            }`}
                          >
                            {allInCatEnabled ? 'Disable Category' : `Enable Category (${catHqServices.length})`}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                            onClick={() => toggleExpandCategory(category.id)}
                            title={isExpanded ? 'Collapse services' : 'Expand services'}
                          >
                            {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </Button>
                        </div>
                      </div>

                      {/* Expandable Accordion Services List */}
                      {isExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50/60 p-3 space-y-2">
                          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-1">
                            Services in {category.name}
                          </div>
                          {catHqServices.length === 0 ? (
                            <p className="text-xs text-slate-400 px-1 py-1">No HQ services in this category.</p>
                          ) : (
                            catHqServices.map((service) => {
                              const isOffered = enabledBranchServiceIds.has(service.id);
                              return (
                                <div
                                  key={service.id}
                                  className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-white border border-slate-200/80 hover:border-slate-300 transition-all text-xs shadow-2xs"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-semibold text-slate-900 truncate">
                                        {service.name}
                                      </span>
                                      {(service as any).reference_id && (
                                        <Badge
                                          variant="outline"
                                          className="text-[8px] font-mono px-1 py-0 text-slate-400 shrink-0"
                                        >
                                          {(service as any).reference_id}
                                        </Badge>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 text-slate-500 mt-0.5 text-[11px]">
                                      <span className="font-medium text-slate-700">
                                        {formatPrice(
                                          service.price_from,
                                          (service as any).base_currency
                                        )}
                                      </span>
                                      <span>•</span>
                                      <span>{service.duration_minutes} min</span>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className={`text-[11px] font-semibold select-none ${isOffered ? 'text-emerald-700' : 'text-slate-400'}`}>
                                      {isOffered ? 'Offered' : 'Not Offered'}
                                    </span>
                                    <Switch
                                      checked={isOffered}
                                      disabled={togglingServiceId === service.id}
                                      onCheckedChange={(checked) => handleToggleBranchService(service, checked)}
                                      title={isOffered ? `Remove from ${branchName}` : `Add to ${branchName}`}
                                    />
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-slate-600 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>
                  <strong>{offeredHqCount} of {totalHqCount}</strong> HQ services active at <strong>{branchName}</strong>.
                </span>
              </div>
              <Button
                variant="default"
                size="sm"
                onClick={() => setBulkModalOpen(false)}
                className="w-full sm:w-auto px-6 h-9 bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white font-semibold text-xs sm:text-sm"
              >
                Done
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Assign Pro chooser — only opened from unassigned service cards */}
        <Dialog
          open={Boolean(assignProService)}
          onOpenChange={(open) => {
            if (!open) setAssignProService(null);
          }}
        >
          <DialogContent className="max-w-md w-[calc(100vw-2rem)] sm:w-full p-4 sm:p-5">
            <DialogHeader className="space-y-1.5 pr-6">
              <DialogTitle className="text-lg font-semibold">Assign professional</DialogTitle>
              <DialogDescription className="text-sm text-slate-600">
                {assignProService
                  ? `Choose how to assign a professional for “${assignProService.name}”.`
                  : 'Choose how to assign a professional.'}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2.5 pt-1">
              <Button
                type="button"
                variant="outline"
                className="h-auto w-full justify-start px-3 py-3 text-left"
                onClick={() => {
                  setAssignProService(null);
                  router.push('/dashboard/professionals');
                }}
              >
                <span className="flex flex-col items-start gap-0.5 min-w-0">
                  <span className="text-sm font-semibold text-slate-900">Assign present professional</span>
                  <span className="text-[11px] font-normal text-slate-500 leading-snug">
                    Open the Professionals page to manage an existing team member.
                  </span>
                </span>
              </Button>
              <Button
                type="button"
                className="h-auto w-full justify-start px-3 py-3 text-left bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                onClick={() => {
                  const service = assignProService;
                  setAssignProService(null);
                  const params = new URLSearchParams({ add: '1' });
                  if (service?.category_id) {
                    params.set('categoryId', String(service.category_id));
                  }
                  if (service?.id) {
                    params.set('serviceId', String(service.id));
                  }
                  router.push(`/dashboard/professionals?${params.toString()}`);
                }}
              >
                <span className="flex flex-col items-start gap-0.5 min-w-0">
                  <span className="text-sm font-semibold">Add new professional</span>
                  <span className="text-[11px] font-normal text-slate-300 leading-snug">
                    Open Add New Professional
                    {assignProService?.category_id && categoryNameById[assignProService.category_id]
                      ? ` with “${categoryNameById[assignProService.category_id]}” selected.`
                      : '.'}
                  </span>
                </span>
              </Button>
            </div>
            <DialogFooter className="sm:justify-start pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-slate-500"
                onClick={() => setAssignProService(null)}
              >
                Cancel
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <ServiceDetailsSheet
          open={serviceDetailOpen}
          onOpenChange={(open) => {
            setServiceDetailOpen(open);
            if (!open) setSelectedServiceDetail(null);
          }}
          serviceName={selectedServiceDetail?.name || ''}
          referenceId={(selectedServiceDetail as any)?.reference_id}
          categoryName={
            selectedServiceDetail?.category_id
              ? categoryNameById[selectedServiceDetail.category_id] || 'Uncategorized'
              : null
          }
          isHqItem={Boolean(
            selectedServiceDetail &&
              catalogSalonId &&
              isHqCatalogItem((selectedServiceDetail as any).salon_id)
          )}
          isActive={Boolean(selectedServiceDetail?.is_active)}
          descriptionPoints={
            selectedServiceDetail
              ? parseServiceDescriptionPoints(selectedServiceDetail.description).filter(Boolean)
              : []
          }
          priceLabel={
            selectedServiceDetail
              ? formatPrice(
                  selectedServiceDetail.price_from,
                  (selectedServiceDetail as any).base_currency
                )
              : '—'
          }
          durationMinutes={Number(selectedServiceDetail?.duration_minutes || 0)}
          branchName={branchName}
          offeredInBranch={
            selectedServiceDetail &&
            catalogSalonId &&
            isHqCatalogItem((selectedServiceDetail as any).salon_id)
              ? enabledBranchServiceIds.has(selectedServiceDetail.id)
              : null
          }
          professionals={
            selectedServiceDetail
              ? professionalsByServiceId.get(selectedServiceDetail.id) || []
              : []
          }
          canManage={
            selectedServiceDetail
              ? canManageCatalog((selectedServiceDetail as any).salon_id)
              : false
          }
          onEdit={() => {
            if (!selectedServiceDetail) return;
            setServiceDetailOpen(false);
            handleEdit(selectedServiceDetail);
          }}
          onAssignPro={() => {
            if (!selectedServiceDetail) return;
            setServiceDetailOpen(false);
            setAssignProService(selectedServiceDetail);
          }}
          onSelectProfessional={(professionalId) => {
            const pro = professionals.find((p) => p.id === professionalId) || null;
            if (!pro) return;
            setSelectedProfessionalDetail(pro);
            setProDetailOpen(true);
          }}
        />

        <ProfessionalDetailsSheet
          open={proDetailOpen}
          onOpenChange={(open) => {
            setProDetailOpen(open);
            if (!open) setSelectedProfessionalDetail(null);
          }}
          professional={selectedProfessionalDetail}
          specializationNames={
            selectedProfessionalDetail
              ? Array.from(
                  new Set(
                    (selectedProfessionalDetail.specializations || [])
                      .map((spec) => {
                        const catId = spec.category_id ? String(spec.category_id) : '';
                        return catId ? categoryNameById[catId] : null;
                      })
                      .filter((name): name is string => Boolean(name))
                  )
                )
              : []
          }
          schedules={[]}
          ratingAverage={
            selectedProfessionalDetail?.rating != null
              ? Number(selectedProfessionalDetail.rating)
              : null
          }
          ratingCount={0}
          reviews={[]}
          onEdit={() => {
            setProDetailOpen(false);
            setServiceDetailOpen(false);
            router.push('/dashboard/professionals');
          }}
          onManageSchedule={() => {
            setProDetailOpen(false);
            setServiceDetailOpen(false);
            router.push('/dashboard/professionals');
          }}
          onToggleActive={() => {
            setProDetailOpen(false);
            setServiceDetailOpen(false);
            router.push('/dashboard/professionals');
          }}
        />

      </div>
    </DashboardLayout>
  );
}