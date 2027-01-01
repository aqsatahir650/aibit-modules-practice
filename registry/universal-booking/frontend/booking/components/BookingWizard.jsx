'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import common from '../styles/common.module.css';
import wizard from '../styles/wizard.module.css';
import { useBookingContext } from '../context/BookingProvider.jsx';
import { useBookingRouter } from '../adapters/RouterAdapterContext.jsx';
import { formatDateTime, formatMoney, statusDisplay } from '../utils/formatters.js';
import { validateCustomerForm } from '../validation/customerFormValidator.js';
import { MediaFrame, EmptyState } from './ui/MediaFrame.jsx';
import {
  ServiceDetailModal,
  ProviderDetailModal,
  ProviderQuickPickerModal,
  resolveProviderServicePrice,
  resolveProviderServiceDuration,
  isProviderEligibleForService,
} from './ServiceProviderModals.jsx';
import { DraftCartDrawer } from './DraftCartDrawer.jsx';
import { CartItemEditorModal } from './CartItemEditorModal.jsx';
import { AvailabilityCalendar } from './AvailabilityCalendar.jsx';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import {
  findDuplicateBookingItem,
  buildReassignmentPromptCopy,
  applyReassignmentToItem,
  dedupeBookingItemsList,
  describeProviderLabel,
} from '../utils/sharedBookingDedupe.js';
import {
  getConfiguredGeocoderUrl,
  requestBrowserCoordinates,
  reverseGeocodeCoordinates,
  evaluateMobileServiceZone,
  formatCompositeServiceAddress,
} from '../utils/locationAdapter.js';

const DRAFT_STORAGE_PREFIX = 'ub_booking_draft_v2_';

function makeUid() {
  return `bi_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function readDraftStorage(presetKey) {
  try {
    const raw = window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}${presetKey}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeDraftStorage(presetKey, data) {
  try {
    window.localStorage.setItem(`${DRAFT_STORAGE_PREFIX}${presetKey}`, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function formatOriginLabel(origin) {
  if (origin === 'provider_first') return 'Provider-first';
  if (origin === 'availability_first') return 'Availability-first';
  return 'Service-first';
}

function computeItemDuration(item) {
  const baseDur = Number(item.durationMinutes || item.service?.duration_minutes || 30);
  const addonExtra = (item.addonIds || []).reduce((sum, id) => {
    const a = (item.service?.addons || []).find((x) => Number(x.id) === Number(id));
    return sum + Number(a?.extra_duration_minutes || 0);
  }, 0);
  // Prevent double counting if durationMinutes already includes addons
  if (item.baseDurationMinutes != null) {
    return Number(item.baseDurationMinutes) + addonExtra;
  }
  return baseDur;
}

function computeItemPrice(item) {
  const basePrice = Number(item.basePriceMinor ?? item.service?.effective_price_minor ?? item.service?.price_minor ?? 0);
  const addonTotal = (item.addonIds || []).reduce((sum, id) => {
    const a = (item.service?.addons || []).find((x) => Number(x.id) === Number(id));
    return sum + Number(a?.price_minor || 0);
  }, 0);
  return basePrice + addonTotal;
}

function formatTimeFromIso(iso, timezone) {
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone || undefined,
    }).format(new Date(iso));
  } catch {
    return String(iso || '').slice(11, 16);
  }
}

function createNormalizedItem({
  service,
  origin = 'service_first',
  staffId = null,
  staffPreferenceMode = 'any',
  staffName = null,
  staffTitle = '',
  autoAssigned = false,
  resourceIds = [],
  branchId = null,
  addonIds = [],
  variantKey = null,
  basePriceMinor = null,
  baseDurationMinutes = null,
  date = null,
  startAt = null,
  endAt = null,
  localTime = null,
}) {
  const resolvedBasePrice = basePriceMinor != null
    ? Number(basePriceMinor)
    : Number(service.effective_price_minor ?? service.price_minor ?? 0);
  const resolvedBaseDur = baseDurationMinutes != null
    ? Number(baseDurationMinutes)
    : Number(service.duration_minutes ?? 30);
  const addonExtraMin = addonIds.reduce((sum, id) => {
    const a = (service.addons || []).find((x) => Number(x.id) === Number(id));
    return sum + Number(a?.extra_duration_minutes || 0);
  }, 0);
  const addonTotalMinor = addonIds.reduce((sum, id) => {
    const a = (service.addons || []).find((x) => Number(x.id) === Number(id));
    return sum + Number(a?.price_minor || 0);
  }, 0);
  return {
    uid: makeUid(),
    service,
    category: service.category_name || '',
    origin,
    staffId: staffId ? Number(staffId) : null,
    staffPreferenceMode: staffId ? staffPreferenceMode : 'any',
    staffName: staffName || null,
    staffTitle: staffTitle || '',
    autoAssigned: Boolean(autoAssigned),
    resourceIds: Array.isArray(resourceIds) ? resourceIds.map(Number).filter(Boolean) : [],
    branchId: branchId ? Number(branchId) : null,
    baseDurationMinutes: resolvedBaseDur,
    durationMinutes: resolvedBaseDur + addonExtraMin,
    basePriceMinor: resolvedBasePrice,
    priceMinor: resolvedBasePrice + addonTotalMinor,
    date: date || null,
    startAt: startAt || null,
    endAt: endAt || null,
    localTime: localTime || null,
    addonIds: Array.isArray(addonIds) ? addonIds : [],
    variantKey: variantKey || null,
    availabilityStatus: startAt ? (autoAssigned ? 'auto_assigned' : 'scheduled') : 'needs_time',
    unavailableReason: null,
  };
}

export function BookingWizard({ preselectedServiceId = null, onBookingComplete = null }) {
  const { api, auth, config, loadingConfig, configError, notify, routes, refreshConfig } = useBookingContext();
  const { navigate } = useBookingRouter();

  const currentUser = auth.getCurrentUser();
  const features = config?.features || {};
  const settings = config?.settings || {};
  const businessProfile = settings.businessProfile && typeof settings.businessProfile === 'object' ? settings.businessProfile : {};
  const terms = settings.terminology || {};
  const branches = config?.branches || [];

  const activePresetKey = config?.activePresetKey || settings.industryPreset || 'multi-domain';
  const caps = config?.capabilities || {};
  const canStaff = caps.supportsStaffSelection !== undefined ? caps.supportsStaffSelection : Boolean(features['staff-scheduling'] && settings?.bookingModels?.staffBased !== false);
  const canResource = caps.supportsResourceSelection !== undefined ? caps.supportsResourceSelection : Boolean(features['resource-management'] && settings?.bookingModels?.resourceBased !== false);
  const canMultiService = caps.supportsMultiService !== undefined ? caps.supportsMultiService : Boolean(features['multi-service-booking'] && settings?.bookingModels?.multiService !== false);
  const canRecurring = caps.supportsRecurring !== undefined ? caps.supportsRecurring : Boolean(features['recurring-bookings'] && settings?.bookingModels?.recurring !== false);
  const canPackages = caps.supportsPackages !== undefined ? caps.supportsPackages : Boolean(features['package-booking'] && settings?.bookingModels?.packageCredits !== false);
  const canOvernight = caps.supportsOvernight !== undefined ? caps.supportsOvernight : Boolean(features['overnight-reservations'] && settings?.bookingModels?.overnight === true);
  const canDeposits = Boolean(caps.supportsDeposits);
  const canCart = caps.supportsCart !== undefined ? Boolean(caps.supportsCart) : true;

  const [selectedBranchId, setSelectedBranchId] = useState(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState(null);
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [branchStaffList, setBranchStaffList] = useState([]);
  const [resources, setResources] = useState([]);

  // Single normalized shared booking state (fed by Service-first, Provider-first & Availability-first)
  const [bookingItems, setBookingItems] = useState([]);
  const [activeScheduleUid, setActiveScheduleUid] = useState(null);
  const [schedulingMode, setSchedulingMode] = useState('together'); // together | independent | multi_day

  // Persistent multi-booking draft cart
  const [draftBookings, setDraftBookings] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [validatingCart, setValidatingCart] = useState(false);
  const [cartSubmitting, setCartSubmitting] = useState(false);
  const [cartValidation, setCartValidation] = useState(null);

  // Modals for unified Service-first & Provider-first discovery + quick provider picker
  const [serviceModalState, setServiceModalState] = useState({ open: false, service: null, editingUid: null });
  const [serviceModalProviders, setServiceModalProviders] = useState([]);
  const [serviceModalResources, setServiceModalResources] = useState([]);
  const [loadingServiceModalProviders, setLoadingServiceModalProviders] = useState(false);
  const [providerModalState, setProviderModalState] = useState({ open: false, provider: null });
  const [providerPickerState, setProviderPickerState] = useState({ open: false, targetType: 'active', draftId: null, itemUid: null, service: null, staffId: null, staffPreferenceMode: 'any' });
  const [cartItemEditor, setCartItemEditor] = useState({ open: false, draftId: null, itemUid: null, focusSection: null });
  // Sequential conflict resolution queue for duplicate service / provider reassignment
  const [conflictQueue, setConflictQueue] = useState({
    open: false,
    sourceModal: null, // 'service' | 'provider' | 'availability'
    conflicts: [], // [{ existingItem, incomingItem, patch }]
    pendingNewItems: [], // non-conflicting items from the same multi-select batch
    reassignedCount: 0,
    skippedCount: 0,
  });

  // Dates, slots & holds
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date(Date.now() + 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const d = new Date(Date.now() + 86400000);
    return d.toISOString().slice(0, 7);
  });
  const selectDateSynced = useCallback((nextDate) => {
    if (!nextDate) return;
    setSelectedDate(nextDate);
    if (/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      setVisibleMonth(nextDate.slice(0, 7));
    }
  }, []);
  const [calendarData, setCalendarData] = useState(null);
  const [loadingCalendar, setLoadingCalendar] = useState(false);
  const [checkinDate, setCheckinDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [checkoutDate, setCheckoutDate] = useState(() => new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
  const [overnightInfo, setOvernightInfo] = useState(null);
  const [hotelAdults, setHotelAdults] = useState(2);
  const [hotelChildren, setHotelChildren] = useState(0);
  const [hotelRoomsCount, setHotelRoomsCount] = useState(1);
  const [pickupTime, setPickupTime] = useState('10:00');
  const [returnTime, setReturnTime] = useState('10:00');
  const [overnightSearch, setOvernightSearch] = useState(null);
  const [loadingOvernightSearch, setLoadingOvernightSearch] = useState(false);
  const [overnightSearchVersion, setOvernightSearchVersion] = useState(0);
  const [hotelInvalidNotice, setHotelInvalidNotice] = useState(null);

  const [slots, setSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedTogetherSlot, setSelectedTogetherSlot] = useState(null);
  const [activeHold, setActiveHold] = useState(null);
  const [holdPending, setHoldPending] = useState(false);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState(null);
  const [availabilityDiagnosis, setAvailabilityDiagnosis] = useState(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  // Group sessions, recurring, customer, quote
  const [groupSessions, setGroupSessions] = useState([]);
  const [selectedGroupSession, setSelectedGroupSession] = useState(null);
  const [participantCount, setParticipantCount] = useState(1);

  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceFreq, setRecurrenceFreq] = useState('weekly');
  const [recurrenceCount, setRecurrenceCount] = useState(4);

  const [customerValues, setCustomerValues] = useState({
    firstName: currentUser?.name?.split(' ')?.[0] || '',
    lastName: currentUser?.name?.split(' ')?.slice(1).join(' ') || '',
    email: currentUser?.email || '',
    phone: '',
    preferredContactMethod: 'Email',
    specialRequests: '',
    notes: '',
    consentAccepted: false,
  });
  const [formErrors, setFormErrors] = useState({});

  const [couponCode, setCouponCode] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [myPackages, setMyPackages] = useState([]);
  const [selectedPackageId, setSelectedPackageId] = useState('');
  const [paymentMode, setPaymentMode] = useState('pay_at_location');
  const [quote, setQuote] = useState(null);

  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [reviewConflicts, setReviewConflicts] = useState({}); // uid -> message

  // Discovery & extensions
  const [discoveryMode, setDiscoveryMode] = useState('service'); // service | staff | availability
  const [discoveredOptions, setDiscoveredOptions] = useState([]);
  const [loadingDiscover, setLoadingDiscover] = useState(false);
  const [serviceSearch, setServiceSearch] = useState('');
  const [variantKey, setVariantKey] = useState('');
  const [serviceMode, setServiceMode] = useState('in_branch');
  const [serviceAddress, setServiceAddress] = useState('');
  const [addressApt, setAddressApt] = useState('');
  const [addressLandmark, setAddressLandmark] = useState('');
  const [addressCity, setAddressCity] = useState('');
  const [addressPostalCode, setAddressPostalCode] = useState('');
  const [locatingAddress, setLocatingAddress] = useState(false);
  const [locationStatus, setLocationStatus] = useState(null);
  const [invoiceModal, setInvoiceModal] = useState(null);
  const [loadingInvoice, setLoadingInvoice] = useState(false);

  const [cartToken] = useState(() => {
    try {
      const existing = window.localStorage.getItem('ub_cart_session_v1');
      if (existing) return existing;
      const created = `cart_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem('ub_cart_session_v1', created);
      return created;
    } catch {
      return `cart_${Date.now()}`;
    }
  });

  const hydratedPresetRef = useRef(null);
  const prevUserIdRef = useRef(currentUser?.id || null);

  // Merge guest backend cart into signed-in customer cart seamlessly
  useEffect(() => {
    const uid = currentUser?.id || null;
    if (uid && uid !== prevUserIdRef.current && typeof api.mergeCart === 'function') {
      api.mergeCart(cartToken).catch(() => {});
    }
    if (uid && (!customerValues.email || !customerValues.firstName)) {
      setCustomerValues((prev) => ({
        ...prev,
        firstName: prev.firstName || currentUser?.name?.split(' ')?.[0] || '',
        lastName: prev.lastName || currentUser?.name?.split(' ')?.slice(1).join(' ') || '',
        email: prev.email || currentUser?.email || '',
      }));
    }
    prevUserIdRef.current = uid;
  }, [currentUser, api, cartToken]);

  // Restore draft state from localStorage whenever activePresetKey changes
  useEffect(() => {
    if (!config) return;
    if (hydratedPresetRef.current === activePresetKey) return;
    hydratedPresetRef.current = activePresetKey;

    const saved = readDraftStorage(activePresetKey);
    const defaultModes = Array.isArray(settings?.serviceModes) && settings.serviceModes.length > 0 ? settings.serviceModes : ['in_branch'];

    if (saved) {
      const restoredItems = dedupeBookingItemsList(Array.isArray(saved.bookingItems) ? saved.bookingItems : []);
      const restoredDrafts = (Array.isArray(saved.draftBookings) ? saved.draftBookings : []).map((d) => ({
        ...d,
        items: dedupeBookingItemsList(d.items || []),
      }));
      setBookingItems(restoredItems);
      setDraftBookings(restoredDrafts);
      setSchedulingMode(saved.schedulingMode === 'independent' || saved.schedulingMode === 'multi_day' ? 'independent' : 'together');
      setSelectedBranchId(saved.selectedBranchId || null);
      setServiceMode(saved.serviceMode && defaultModes.includes(saved.serviceMode) ? saved.serviceMode : defaultModes[0]);
      setServiceAddress(saved.serviceAddress || '');
      setVariantKey(saved.variantKey || '');
      if (saved.customerValues && typeof saved.customerValues === 'object') {
        setCustomerValues((prev) => ({
          ...prev,
          ...saved.customerValues,
          firstName: saved.customerValues.firstName || prev.firstName,
          lastName: saved.customerValues.lastName || prev.lastName,
          email: saved.customerValues.email || prev.email,
        }));
      }
      if (saved.checkinDate && /^\d{4}-\d{2}-\d{2}$/.test(saved.checkinDate)) {
        setCheckinDate(saved.checkinDate);
      }
      if (saved.checkoutDate && /^\d{4}-\d{2}-\d{2}$/.test(saved.checkoutDate)) {
        setCheckoutDate(saved.checkoutDate);
      }
      if (Number(saved.hotelAdults) >= 1) setHotelAdults(Math.min(12, Math.max(1, Number(saved.hotelAdults))));
      if (saved.hotelChildren != null && Number(saved.hotelChildren) >= 0) setHotelChildren(Math.min(10, Math.max(0, Number(saved.hotelChildren))));
      if (Number(saved.hotelRoomsCount) >= 1) setHotelRoomsCount(Math.min(8, Math.max(1, Number(saved.hotelRoomsCount))));
      if (Array.isArray(saved.bookingItems) && saved.bookingItems.length > 0) {
        setActiveScheduleUid(saved.bookingItems[0].uid);
      }
    } else {
      setBookingItems([]);
      setDraftBookings([]);
      setSchedulingMode('together');
      setServiceMode(defaultModes[0]);
      setServiceAddress('');
      setVariantKey('');
      setActiveScheduleUid(null);
    }

    setSelectedCategoryId(null);
    setSelectedTogetherSlot(null);
    setSelectedGroupSession(null);
    setOvernightInfo(null);
    setOvernightSearch(null);
    setHotelInvalidNotice(null);
    setAvailabilityDiagnosis(null);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const twoNightsLater = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    setSelectedDate((prev) => {
      const next = prev && /^\d{4}-\d{2}-\d{2}$/.test(prev) ? prev : tomorrow;
      setVisibleMonth(next.slice(0, 7));
      return next;
    });
    if (!saved?.checkinDate) {
      setCheckinDate((prev) => (prev && /^\d{4}-\d{2}-\d{2}$/.test(prev) ? prev : tomorrow));
    }
    if (!saved?.checkoutDate) {
      setCheckoutDate((prev) => (prev && /^\d{4}-\d{2}-\d{2}$/.test(prev) ? prev : twoNightsLater));
    }
    setServiceSearch('');
    setCartValidation(null);
    setActiveHold(null);
    setInvoiceModal(null);
    setReviewConflicts({});
    setStepIdx(0);
    setDiscoveryMode('service');
  }, [config, activePresetKey, settings?.serviceModes]);

  // Persist draft state to localStorage on every meaningful change
  useEffect(() => {
    if (!config || hydratedPresetRef.current !== activePresetKey) return;
    writeDraftStorage(activePresetKey, {
      bookingItems,
      draftBookings,
      schedulingMode,
      selectedBranchId,
      serviceMode,
      serviceAddress,
      variantKey,
      customerValues,
      checkinDate,
      checkoutDate,
      hotelAdults,
      hotelChildren,
      hotelRoomsCount,
      updatedAt: new Date().toISOString(),
    });
  }, [config, activePresetKey, bookingItems, draftBookings, schedulingMode, selectedBranchId, serviceMode, serviceAddress, variantKey, customerValues, checkinDate, checkoutDate, hotelAdults, hotelChildren, hotelRoomsCount]);

  // Default branch selection
  useEffect(() => {
    if (branches.length > 0 && !selectedBranchId) {
      const def = branches.find((b) => b.is_default) || branches[0];
      setSelectedBranchId(def.id);
    }
  }, [branches, selectedBranchId]);

  // Refresh effective branch branding, profile, tax, deposit and policy settings
  useEffect(() => {
    if (!selectedBranchId || typeof refreshConfig !== 'function') return;
    refreshConfig({ branchId: selectedBranchId, silent: true });
  }, [refreshConfig, selectedBranchId]);

  // Load catalog when branch or preset changes
  useEffect(() => {
    if (!selectedBranchId) return;
    api
      .getCatalog({ branchId: selectedBranchId })
      .then((res) => {
        setCategories(res.categories || []);
        setServices(res.services || []);
        if (preselectedServiceId && bookingItems.length === 0) {
          const found = (res.services || []).find((s) => Number(s.id) === Number(preselectedServiceId));
          if (found) {
            const item = createNormalizedItem({ service: found, origin: 'service_first', branchId: selectedBranchId });
            setBookingItems([item]);
            setActiveScheduleUid(item.uid);
          }
        }
      })
      .catch((err) => notify(err.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, selectedBranchId, activePresetKey, preselectedServiceId, notify]);

  // Load branch staff for provider-first discovery & picker modals
  useEffect(() => {
    if (!selectedBranchId || !canStaff) {
      setBranchStaffList([]);
      return;
    }
    api
      .getStaff({ branchId: selectedBranchId })
      .then((list) => setBranchStaffList(Array.isArray(list) ? list : []))
      .catch(() => setBranchStaffList([]));
  }, [api, selectedBranchId, canStaff]);

  const primaryItem = bookingItems[0] || null;
  const primaryService = primaryItem?.service || null;
  const isGroupFlow = primaryService?.booking_mode === 'group';
  const isOvernightPreset = Boolean(
    canOvernight &&
      settings?.bookingModels?.overnight === true &&
      !settings?.bookingModels?.appointment &&
      !settings?.bookingModels?.staffBased
  );
  const isOvernightFlow = isOvernightPreset || primaryService?.booking_mode === 'overnight';
  const isRentalPreset = activePresetKey === 'car-vehicle-rental' || activePresetKey === 'equipment-rental';
  const isHotelNightPreset = isOvernightPreset && !isRentalPreset;
  const rentalUnitSingular = activePresetKey === 'car-vehicle-rental' ? 'vehicle' : 'item';
  const rentalUnitPlural = activePresetKey === 'car-vehicle-rental' ? 'vehicles' : 'items';
  const rentalSelectLabel = activePresetKey === 'car-vehicle-rental' ? 'Select Vehicle' : 'Select Item';
  const rentalEditLabel = activePresetKey === 'car-vehicle-rental' ? 'Edit vehicle' : 'Edit item';
  const stayNightsCount = useMemo(() => {
    if (!checkinDate || !checkoutDate) return 0;
    const ms = new Date(`${checkoutDate}T00:00:00Z`).getTime() - new Date(`${checkinDate}T00:00:00Z`).getTime();
    return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 86400000) : 0;
  }, [checkinDate, checkoutDate]);

  const activeScheduleItem = useMemo(() => {
    if (bookingItems.length === 0) return null;
    return bookingItems.find((it) => it.uid === activeScheduleUid) || bookingItems[0];
  }, [bookingItems, activeScheduleUid]);

  // Keep activeScheduleUid valid when items change
  useEffect(() => {
    if (bookingItems.length > 0 && !bookingItems.some((it) => it.uid === activeScheduleUid)) {
      setActiveScheduleUid(bookingItems[0].uid);
    }
  }, [bookingItems, activeScheduleUid]);

  const activeBranch = branches.find((b) => Number(b.id) === Number(selectedBranchId));
  const currency = activeBranch?.currency || settings.currency || 'USD';

  const availableVariants = useMemo(() => {
    if (Array.isArray(primaryService?.variants) && primaryService.variants.length > 0) {
      return primaryService.variants;
    }
    if (Array.isArray(settings?.defaultVariants) && settings.defaultVariants.length > 0) {
      return settings.defaultVariants;
    }
    return [];
  }, [primaryService, settings]);

  const serviceModes = useMemo(() => {
    if (Array.isArray(settings?.serviceModes) && settings.serviceModes.length > 0) {
      return settings.serviceModes;
    }
    return ['in_branch'];
  }, [settings]);

  const requiresApprovalFlow = Boolean(
    settings?.approvalRequired || primaryService?.requires_approval || features['approval-bookings']
  );

  // Sync item selection into backend persistent cart (best-effort; backend also deduplicates canonically)
  const syncItemToBackendCart = useCallback(
    (item) => {
      if (typeof api.addCartItem !== 'function' || !selectedBranchId) return;
      api
        .addCartItem(
          {
            serviceId: item.service.id,
            staffId: item.staffId || null,
            resourceId: item.resourceIds?.[0] || null,
            startAt: item.startAt || null,
            quantity: participantCount,
            addonIds: item.addonIds || [],
            variantKey: item.variantKey || variantKey || null,
            replaceExisting: true,
          },
          cartToken,
          selectedBranchId
        )
        .catch(() => {});
    },
    [api, cartToken, selectedBranchId, participantCount, variantKey]
  );

  // Immediately revalidate an existing scheduled item's slot after provider reassignment
  const revalidateReassignedItem = useCallback(
    async (updatedItem) => {
      if (!updatedItem?.startAt || !updatedItem?.date || !selectedBranchId) return;
      const newLabel = describeProviderLabel(updatedItem, terms.staffSingular || 'Provider');
      try {
        const extraDurationMinutes = (updatedItem.addonIds || []).reduce((sum, id) => {
          const a = (updatedItem.service?.addons || []).find((x) => Number(x.id) === Number(id));
          return sum + Number(a?.extra_duration_minutes || 0);
        }, 0);
        const slotsRes = await api.getAvailableSlots({
          branchId: selectedBranchId,
          serviceId: updatedItem.service.id,
          date: updatedItem.date,
          staffId: updatedItem.staffPreferenceMode === 'manual' && updatedItem.staffId ? updatedItem.staffId : '',
          resourceId: updatedItem.resourceIds?.[0] || '',
          extraDurationMinutes,
          partySize: participantCount,
        });
        const list = Array.isArray(slotsRes) ? slotsRes : [];
        const targetMs = new Date(updatedItem.startAt).getTime();
        const stillOpen = list.some((s) => Math.abs(new Date(s.startAt).getTime() - targetMs) < 60000);
        if (stillOpen) {
          setBookingItems((prev) =>
            prev.map((it) =>
              it.uid === updatedItem.uid
                ? { ...it, availabilityStatus: updatedItem.autoAssigned ? 'auto_assigned' : 'scheduled', unavailableReason: null }
                : it
            )
          );
          notify(`Updated ${updatedItem.service.name} to ${newLabel}. Your selected time is still available.`, 'success');
        } else {
          setBookingItems((prev) =>
            prev.map((it) =>
              it.uid === updatedItem.uid
                ? {
                    ...it,
                    startAt: null,
                    endAt: null,
                    localTime: null,
                    availabilityStatus: 'needs_time',
                    unavailableReason: `Changed to ${newLabel}. Your previous time is unavailable — please choose a new time.`,
                  }
                : it
            )
          );
          setSelectedTogetherSlot(null);
          notify(`Changed ${updatedItem.service.name} to ${newLabel}. Please select a new time slot.`, 'error');
        }
      } catch {
        setBookingItems((prev) =>
          prev.map((it) =>
            it.uid === updatedItem.uid
              ? {
                  ...it,
                  startAt: null,
                  endAt: null,
                  localTime: null,
                  availabilityStatus: 'needs_time',
                  unavailableReason: `Changed to ${newLabel}. Please verify and select a time slot.`,
                }
              : it
          )
        );
      }
    },
    [api, selectedBranchId, participantCount, terms.staffSingular, notify]
  );

  // Load resources & group sessions for primary service
  useEffect(() => {
    if (!selectedBranchId || !primaryService) return;
    if (canResource) {
      api
        .getResources({ branchId: selectedBranchId, serviceId: primaryService.id })
        .then(setResources)
        .catch(() => setResources([]));
    } else {
      setResources([]);
    }
    if (isGroupFlow && features['group-bookings']) {
      api
        .listGroupSessions({ branchId: selectedBranchId, serviceId: primaryService.id })
        .then(setGroupSessions)
        .catch(() => setGroupSessions([]));
    }
  }, [api, selectedBranchId, primaryService, features, canResource, isGroupFlow]);

  // Discover availability when in "By Availability" discovery mode
  useEffect(() => {
    if (discoveryMode !== 'availability' || !selectedBranchId) return;
    setLoadingDiscover(true);
    api
      .discoverAvailability({
        branchId: selectedBranchId,
        date: selectedDate,
        partySize: participantCount,
      })
      .then((res) => setDiscoveredOptions(Array.isArray(res) ? res : res?.items || []))
      .catch(() => setDiscoveredOptions([]))
      .finally(() => setLoadingDiscover(false));
  }, [api, discoveryMode, selectedBranchId, selectedDate, participantCount]);

  // Load customer packages
  useEffect(() => {
    if (currentUser && canPackages) {
      api.listMyPackages().then(setMyPackages).catch(() => setMyPackages([]));
    } else {
      setMyPackages([]);
    }
  }, [api, currentUser, canPackages]);

  // Active hold countdown timer
  useEffect(() => {
    if (!activeHold?.expires_at) {
      setHoldSecondsLeft(null);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(activeHold.expires_at).getTime() - Date.now()) / 1000));
      setHoldSecondsLeft(diff);
      if (diff === 0) setActiveHold(null);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [activeHold]);

  // Load slots for the active item OR authoritative sequential Together schedules across multiple items/providers.
  // Dependencies use primitive string keys so selecting a slot does NOT trigger spurious re-fetches / double-click flicker.
  const targetSlotItem = schedulingMode === 'together' ? primaryItem : activeScheduleItem;
  const targetSlotDate = schedulingMode === 'together' ? selectedDate : (activeScheduleItem?.date || selectedDate);
  const targetResourceKey = (targetSlotItem?.resourceIds || []).join(',');
  const targetAddonKey = (targetSlotItem?.addonIds || []).join(',');
  const togetherItemsKey = bookingItems
    .map((it) => `${it.service?.id}:${it.staffPreferenceMode === 'manual' ? it.staffId || '' : ''}:${(it.resourceIds || []).join('-')}:${(it.addonIds || []).join('-')}`)
    .join('|');
  const activeHoldToken = activeHold?.hold_token || '';

  useEffect(() => {
    if (!selectedBranchId || !targetSlotItem?.service) {
      setSlots([]);
      return;
    }
    if (isGroupFlow) return;

    const svc = targetSlotItem.service;
    if (isOvernightFlow && canOvernight) {
      setLoadingSlots(true);
      api
        .checkOvernight({
          branchId: selectedBranchId,
          serviceId: svc.id,
          checkinDate,
          checkoutDate,
          resourceId: targetSlotItem.resourceIds?.[0] || '',
          partySize: isHotelNightPreset ? hotelAdults + hotelChildren : participantCount,
          adults: isHotelNightPreset ? hotelAdults : participantCount,
          children: isHotelNightPreset ? hotelChildren : 0,
          roomsCount: isHotelNightPreset ? hotelRoomsCount : 1,
        })
        .then((res) => setOvernightInfo(res))
        .catch(() => setOvernightInfo(null))
        .finally(() => setLoadingSlots(false));
      return;
    }

    let cancelled = false;
    setLoadingSlots(true);
    setAvailabilityDiagnosis(null);

    if (schedulingMode === 'together' && bookingItems.length > 1 && typeof api.getTogetherSchedules === 'function') {
      const togetherItems = bookingItems.map((it) => {
        const extraDur = (it.addonIds || []).reduce((sum, id) => {
          const a = (it.service?.addons || []).find((x) => Number(x.id) === Number(id));
          return sum + Number(a?.extra_duration_minutes || 0);
        }, 0);
        return {
          serviceId: it.service.id,
          staffId: it.staffPreferenceMode === 'manual' && it.staffId ? it.staffId : null,
          resourceId: it.resourceIds?.[0] || null,
          extraDurationMinutes: extraDur,
        };
      });
      api
        .getTogetherSchedules({
          branchId: selectedBranchId,
          date: selectedDate,
          items: togetherItems,
          partySize: participantCount,
          excludeHoldToken: activeHoldToken || null,
        })
        .then((res) => {
          if (cancelled) return;
          const list = Array.isArray(res) ? res : [];
          setSlots(list);
          if (list.length === 0 && typeof api.diagnoseAvailability === 'function') {
            api
              .diagnoseAvailability({
                branchId: selectedBranchId,
                serviceId: svc.id,
                date: selectedDate,
                staffId: targetSlotItem.staffPreferenceMode === 'manual' && targetSlotItem.staffId ? targetSlotItem.staffId : '',
                partySize: participantCount,
              })
              .then((diag) => { if (!cancelled) setAvailabilityDiagnosis(diag || null); })
              .catch(() => {});
          }
        })
        .catch(() => { if (!cancelled) setSlots([]); })
        .finally(() => { if (!cancelled) setLoadingSlots(false); });
      return () => { cancelled = true; };
    }

    const extraDurationMinutes = (targetSlotItem.addonIds || []).reduce((sum, id) => {
      const a = (svc.addons || []).find((x) => Number(x.id) === Number(id));
      return sum + Number(a?.extra_duration_minutes || 0);
    }, 0);

    const slotQuery = {
      branchId: selectedBranchId,
      serviceId: svc.id,
      date: targetSlotDate,
      staffId: targetSlotItem.staffPreferenceMode === 'manual' && targetSlotItem.staffId ? targetSlotItem.staffId : '',
      resourceId: targetSlotItem.resourceIds?.[0] || '',
      extraDurationMinutes,
      partySize: participantCount,
      excludeHoldToken: activeHoldToken || '',
    };

    api
      .getAvailableSlots(slotQuery)
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res) ? res : [];
        setSlots(list);
        if (list.length === 0 && typeof api.diagnoseAvailability === 'function') {
          api
            .diagnoseAvailability(slotQuery)
            .then((diag) => { if (!cancelled) setAvailabilityDiagnosis(diag || null); })
            .catch(() => { if (!cancelled) setAvailabilityDiagnosis(null); });
        }
      })
      .catch(() => { if (!cancelled) setSlots([]); })
      .finally(() => { if (!cancelled) setLoadingSlots(false); });

    return () => { cancelled = true; };
  }, [
    api,
    selectedBranchId,
    schedulingMode,
    bookingItems.length,
    togetherItemsKey,
    targetSlotItem?.uid,
    targetSlotItem?.service?.id,
    targetSlotItem?.staffId,
    targetSlotItem?.staffPreferenceMode,
    targetResourceKey,
    targetAddonKey,
    targetSlotDate,
    selectedDate,
    isGroupFlow,
    isOvernightFlow,
    canOvernight,
    checkinDate,
    checkoutDate,
    isHotelNightPreset,
    hotelAdults,
    hotelChildren,
    hotelRoomsCount,
    participantCount,
    activeHoldToken,
  ]);

  // Search available room types for overnight/hotel flow without requiring a prior service selection
  useEffect(() => {
    if (!isOvernightFlow || !canOvernight || !selectedBranchId || typeof api.searchOvernightRooms !== 'function') {
      return;
    }
    if (!checkinDate || !checkoutDate || stayNightsCount < 1) {
      setOvernightSearch({
        roomTypes: [],
        nightsCount: 0,
        emptyReasonCode: 'STAY_RESTRICTION',
        emptyMessage: 'Check-out date must be after check-in date.',
        suggestion: 'Select a check-out date at least 1 night after check-in.',
      });
      return;
    }
    let cancelled = false;
    setLoadingOvernightSearch(true);
    api
      .searchOvernightRooms({
        branchId: selectedBranchId,
        checkinDate,
        checkoutDate,
        adults: isHotelNightPreset ? hotelAdults : participantCount,
        children: isHotelNightPreset ? hotelChildren : 0,
        roomsCount: isHotelNightPreset ? hotelRoomsCount : 1,
      })
      .then((res) => {
        if (cancelled) return;
        setOvernightSearch(res || null);
        // Revalidate currently selected room type when stay dates/occupancy/rooms/property change
        if (res && Array.isArray(res.roomTypes)) {
          setBookingItems((prev) => {
            if (!prev.length || !isOvernightPreset) return prev;
            const current = prev[0];
            const match = res.roomTypes.find((rt) => Number(rt.serviceId) === Number(current.service?.id));
            if (!match) {
              setHotelInvalidNotice(
                `"${current.service?.name || 'Your previous room'}" is no longer offered for the updated property or search criteria. Please select an available room type.`
              );
              return [];
            }
            if (!match.available) {
              setHotelInvalidNotice(
                `"${match.name}" is unavailable for your updated stay criteria: ${match.reasonMessage || match.reason || 'Please choose another room type or adjust your dates/occupancy.'}`
              );
              return [];
            }
            setHotelInvalidNotice(null);
            const assignedRoomIds = (match.availableRooms || [])
              .slice(0, isHotelNightPreset ? hotelRoomsCount : 1)
              .map((r) => r.id);
            const nextPriceMinor =
              match.baseNightlyRateMinor ?? match.priceMinor ?? match.nightlyRateMinor ?? current.basePriceMinor;
            return [
              {
                ...current,
                resourceIds: assignedRoomIds,
                basePriceMinor: nextPriceMinor != null ? Number(nextPriceMinor) : current.basePriceMinor,
              },
            ];
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setOvernightSearch({
            roomTypes: [],
            nightsCount: stayNightsCount,
            emptyReasonCode: 'ERROR',
            emptyMessage: err?.message || 'Unable to check room availability.',
            suggestion: 'Try again or choose different dates.',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingOvernightSearch(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    api,
    isOvernightFlow,
    isOvernightPreset,
    canOvernight,
    selectedBranchId,
    checkinDate,
    checkoutDate,
    stayNightsCount,
    isHotelNightPreset,
    hotelAdults,
    hotelChildren,
    hotelRoomsCount,
    participantCount,
    overnightSearchVersion,
  ]);

  // Load month-level availability indicators for the redesigned AvailabilityCalendar
  useEffect(() => {
    if (!selectedBranchId || !targetSlotItem?.service || isGroupFlow || isOvernightFlow) {
      setCalendarData(null);
      return;
    }
    if (typeof api.getAvailabilityCalendar !== 'function') return;
    let cancelled = false;
    setLoadingCalendar(true);
    const items =
      schedulingMode === 'together' && bookingItems.length > 1
        ? bookingItems.map((it) => ({
            serviceId: it.service.id,
            staffId: it.staffPreferenceMode === 'manual' && it.staffId ? it.staffId : null,
            resourceId: it.resourceIds?.[0] || null,
            extraDurationMinutes: (it.addonIds || []).reduce((sum, id) => {
              const a = (it.service?.addons || []).find((x) => Number(x.id) === Number(id));
              return sum + Number(a?.extra_duration_minutes || 0);
            }, 0),
          }))
        : [
            {
              serviceId: targetSlotItem.service.id,
              staffId: targetSlotItem.staffPreferenceMode === 'manual' && targetSlotItem.staffId ? targetSlotItem.staffId : null,
              resourceId: targetSlotItem.resourceIds?.[0] || null,
              extraDurationMinutes: (targetSlotItem.addonIds || []).reduce((sum, id) => {
                const a = (targetSlotItem.service?.addons || []).find((x) => Number(x.id) === Number(id));
                return sum + Number(a?.extra_duration_minutes || 0);
              }, 0),
            },
          ];
    api
      .getAvailabilityCalendar({
        branchId: selectedBranchId,
        month: visibleMonth,
        items,
        partySize: participantCount,
        excludeHoldToken: activeHoldToken || '',
      })
      .then((res) => { if (!cancelled) setCalendarData(res || null); })
      .catch(() => { if (!cancelled) setCalendarData(null); })
      .finally(() => { if (!cancelled) setLoadingCalendar(false); });
    return () => { cancelled = true; };
  }, [
    api,
    selectedBranchId,
    visibleMonth,
    schedulingMode,
    bookingItems.length,
    togetherItemsKey,
    targetSlotItem?.service?.id,
    targetSlotItem?.staffId,
    targetSlotItem?.staffPreferenceMode,
    targetResourceKey,
    targetAddonKey,
    isGroupFlow,
    isOvernightFlow,
    participantCount,
    activeHoldToken,
  ]);

  const formatUnitLabel = (svc) => {
    const unit = svc.reservation_unit || (svc.booking_mode === 'overnight' ? 'night' : 'appointment');
    if (unit === 'night') return 'Per night';
    if (unit === 'day') return 'Per day';
    if (unit === 'ticket') return 'Per ticket';
    if (unit === 'hour') return `${svc.duration_minutes} min / slot`;
    if (unit === 'session') return `${svc.duration_minutes} min session`;
    return `${svc.duration_minutes} min`;
  };

  // Build dynamic workflow steps strictly from active preset bookingSteps & capabilities
  // Note: Provider selection now lives inside the unified Service/Provider modals AND remains editable in Schedule/Summary.
  const steps = useMemo(() => {
    const rawOrder = Array.isArray(settings?.bookingSteps) && settings.bookingSteps.length > 0
      ? settings.bookingSteps
      : ['branch', 'service', 'resource', 'schedule', 'customer', 'review'];

    const normalizeStepId = (id) => {
      if (id === 'datetime') return 'schedule';
      if (id === 'details') return 'customer';
      return id;
    };

    const orderedUnique = [];
    for (const raw of rawOrder) {
      const id = normalizeStepId(raw);
      if (id === 'staff' || id === 'addons') continue; // handled inline inside ServiceDetailModal + Schedule recovery
      if (!orderedUnique.includes(id)) orderedUnique.push(id);
    }

    for (const reqId of ['service', 'schedule', 'customer', 'review']) {
      if (!orderedUnique.includes(reqId)) {
        const revIdx = orderedUnique.indexOf('review');
        if (revIdx >= 0 && reqId !== 'review') orderedUnique.splice(revIdx, 0, reqId);
        else orderedUnique.push(reqId);
      }
    }

    const canMultiBranch = features['multi-branch'] && !config?.singleLocationMode && branches.length > 1;
    const needsResource =
      canResource &&
      !isGroupFlow &&
      !isOvernightPreset &&
      (bookingItems.length === 0 || bookingItems.some((it) => it.service?.requires_resource));
    const hasModeChoice = !isOvernightPreset && (serviceModes.length > 1 || serviceModes.includes('mobile'));
    const hasVariants = !isOvernightPreset && (availableVariants.length > 0 || (Array.isArray(settings?.defaultVariants) && settings.defaultVariants.length > 0));

    const meta = {
      branch: { label: terms.branchSingular || 'Location', show: canMultiBranch },
      mode: { label: serviceModes.includes('mobile') && serviceModes.length === 1 ? 'Address' : 'Service Mode', show: hasModeChoice },
      variant: { label: activePresetKey === 'car-wash-detailing' || activePresetKey === 'auto-workshop' ? 'Vehicle Type' : 'Option', show: hasVariants },
      service: { label: isHotelNightPreset ? 'Room Type & Rate' : (terms.servicePlural || 'Services'), show: true },
      resource: { label: terms.resourceSingular || 'Resource', show: needsResource },
      schedule: {
        label:
          activePresetKey === 'car-vehicle-rental' || activePresetKey === 'equipment-rental'
            ? 'Rental Dates'
            : isOvernightFlow
            ? 'Stay & Dates'
            : 'Date & Time',
        show: true,
      },
      customer: { label: isHotelNightPreset ? 'Guest Details' : 'Your Details', show: true },
      review: { label: 'Review & Confirm', show: true },
    };

    const effectiveOrder = isOvernightPreset
      ? ['branch', 'schedule', 'service', 'customer', 'review']
      : orderedUnique;

    return effectiveOrder
      .filter((id) => meta[id]?.show)
      .map((id) => ({ id, label: meta[id].label }));
  }, [
    settings?.bookingSteps,
    settings?.defaultVariants,
    features,
    config?.singleLocationMode,
    branches.length,
    terms,
    bookingItems,
    isOvernightFlow,
    isOvernightPreset,
    isHotelNightPreset,
    isGroupFlow,
    canResource,
    serviceModes,
    availableVariants.length,
    activePresetKey,
  ]);

  const currentStep = steps[Math.min(stepIdx, steps.length - 1)] || { id: 'service', label: 'Services' };
  const hasDedicatedModeStep = steps.some((s) => s.id === 'mode');
  const hasDedicatedVariantStep = steps.some((s) => s.id === 'variant');

  // Build backend items payload from normalized bookingItems[]
  const buildItemsPayload = useCallback(
    (sourceItems = bookingItems, mode = schedulingMode) => {
      if (isGroupFlow && selectedGroupSession && sourceItems[0]) {
        const it = sourceItems[0];
        return [
          {
            serviceId: it.service.id,
            groupSessionId: selectedGroupSession.id,
            quantity: participantCount,
            addonIds: it.addonIds || [],
            customerPackageId: selectedPackageId ? Number(selectedPackageId) : null,
          },
        ];
      }

      if (isOvernightFlow && sourceItems[0]) {
        const it = sourceItems[0];
        return [
          {
            serviceId: it.service.id,
            resourceIds: it.resourceIds || [],
            quantity: isHotelNightPreset ? hotelRoomsCount : 1,
            roomsCount: isHotelNightPreset ? hotelRoomsCount : 1,
            checkinDate: checkinDate || null,
            checkoutDate: checkoutDate || null,
            adults: isHotelNightPreset ? hotelAdults : participantCount,
            children: isHotelNightPreset ? hotelChildren : 0,
            addonIds: it.addonIds || [],
            variantKey: it.variantKey || variantKey || null,
          },
        ];
      }

      let cursorMs = selectedTogetherSlot ? new Date(selectedTogetherSlot.startAt).getTime() : Date.now() + 86400000;
      return sourceItems.map((it, idx) => {
        const dur = computeItemDuration(it);
        const startAt =
          mode === 'together'
            ? (selectedTogetherSlot ? new Date(cursorMs).toISOString() : it.startAt || new Date(cursorMs).toISOString())
            : it.startAt || new Date(cursorMs).toISOString();
        cursorMs = new Date(startAt).getTime() + dur * 60000;
        return {
          serviceId: it.service.id,
          staffId: it.staffId ? Number(it.staffId) : null,
          resourceIds: Array.isArray(it.resourceIds) ? it.resourceIds : [],
          addonIds: Array.isArray(it.addonIds) ? it.addonIds : [],
          startAt,
          quantity: participantCount,
          variantKey: idx === 0 && (it.variantKey || variantKey) ? (it.variantKey || variantKey) : null,
          customerPackageId: idx === 0 && selectedPackageId ? Number(selectedPackageId) : null,
        };
      });
    },
    [bookingItems, schedulingMode, isGroupFlow, selectedGroupSession, isOvernightFlow, isHotelNightPreset, hotelRoomsCount, hotelAdults, hotelChildren, checkinDate, checkoutDate, participantCount, selectedPackageId, selectedTogetherSlot, variantKey]
  );

  // Refresh live backend pricing quote whenever normalized bookingItems change
  useEffect(() => {
    if (!selectedBranchId || bookingItems.length === 0) {
      setQuote(null);
      return;
    }
    const items = buildItemsPayload(bookingItems, schedulingMode);
    api
      .calculateQuote({
        branchId: selectedBranchId,
        items,
        couponCode: appliedCouponCode || null,
        participantCount: isHotelNightPreset ? hotelAdults + hotelChildren : participantCount,
        adults: isHotelNightPreset ? hotelAdults : null,
        children: isHotelNightPreset ? hotelChildren : null,
        roomsCount: isHotelNightPreset ? hotelRoomsCount : 1,
        checkinDate: isOvernightFlow ? checkinDate : null,
        checkoutDate: isOvernightFlow ? checkoutDate : null,
        nightsCount: isOvernightFlow ? Math.max(1, stayNightsCount || overnightInfo?.nightsCount || 1) : 1,
      })
      .then(setQuote)
      .catch(() => {});
  }, [api, selectedBranchId, bookingItems, schedulingMode, selectedTogetherSlot, selectedGroupSession, appliedCouponCode, selectedPackageId, participantCount, isHotelNightPreset, hotelAdults, hotelChildren, hotelRoomsCount, isOvernightFlow, checkinDate, checkoutDate, stayNightsCount, overnightInfo, variantKey, serviceMode, buildItemsPayload]);

  // Open Service Detail Modal (Service-first entry point)
  const openServiceDetail = async (svc, editingUid = null) => {
    setServiceModalState({ open: true, service: svc, editingUid });
    setServiceModalProviders([]);
    setServiceModalResources([]);
    if (!selectedBranchId) return;
    setLoadingServiceModalProviders(true);
    try {
      const [staffRes, resRes] = await Promise.all([
        canStaff ? api.getStaff({ branchId: selectedBranchId, serviceId: svc.id }).catch(() => []) : Promise.resolve([]),
        canResource ? api.getResources({ branchId: selectedBranchId, serviceId: svc.id }).catch(() => []) : Promise.resolve([]),
      ]);
      const eligible = Array.isArray(staffRes) && staffRes.length > 0
        ? staffRes
        : branchStaffList.filter((p) => isProviderEligibleForService(p, svc.id));
      setServiceModalProviders(eligible);
      setServiceModalResources(Array.isArray(resRes) ? resRes : []);
    } finally {
      setLoadingServiceModalProviders(false);
    }
  };

  // Apply final queue state once all conflict prompts are resolved
  const finalizeConflictQueue = ({ sourceModal, pendingNewItems, reassignedCount, skippedCount }) => {
    if (pendingNewItems.length > 0) {
      setBookingItems((prev) => {
        if (!canMultiService) return pendingNewItems.slice(0, 1);
        const compatible = prev.filter((p) => p.service.booking_mode !== 'group' && p.service.booking_mode !== 'overnight');
        return dedupeBookingItemsList([...compatible, ...pendingNewItems]);
      });
      pendingNewItems.forEach((it) => syncItemToBackendCart(it));
      setSelectedTogetherSlot(null);
      setCartValidation(null);
    }

    setConflictQueue({
      open: false,
      sourceModal: null,
      conflicts: [],
      pendingNewItems: [],
      reassignedCount: 0,
      skippedCount: 0,
    });

    if (sourceModal === 'service') {
      setServiceModalState({ open: false, service: null, editingUid: null });
    } else if (sourceModal === 'provider') {
      // Keep provider modal open when user only kept existing selection so they can pick a different service
      if (pendingNewItems.length > 0 || reassignedCount > 0) {
        setProviderModalState({ open: false, provider: null });
      }
    } else if (sourceModal === 'availability') {
      setDiscoveryMode('service');
    }

    const parts = [];
    if (reassignedCount > 0) parts.push(`updated ${reassignedCount} existing item${reassignedCount > 1 ? 's' : ''}`);
    if (pendingNewItems.length > 0) parts.push(`added ${pendingNewItems.length} new service${pendingNewItems.length > 1 ? 's' : ''}`);
    if (skippedCount > 0 && parts.length === 0) {
      notify('Kept your current selection.', 'success');
    } else if (parts.length > 0) {
      notify(`Shared booking ${parts.join(' and ')}.`, 'success');
    }
  };

  const handleResolveConflict = (action) => {
    // action: 'reassign' | 'keep' | 'cancel'
    if (action === 'cancel') {
      setConflictQueue({
        open: false,
        sourceModal: null,
        conflicts: [],
        pendingNewItems: [],
        reassignedCount: 0,
        skippedCount: 0,
      });
      return;
    }

    const [current, ...restConflicts] = conflictQueue.conflicts;
    let nextReassigned = conflictQueue.reassignedCount;
    let nextSkipped = conflictQueue.skippedCount;

    if (action === 'reassign' && current) {
      const updated = applyReassignmentToItem(current.existingItem, current.patch);
      const providerChanged = Boolean(updated._providerChanged);
      delete updated._providerChanged;

      setBookingItems((prev) => prev.map((it) => (it.uid === current.existingItem.uid ? updated : it)));
      setReviewConflicts((prev) => {
        const next = { ...prev };
        delete next[current.existingItem.uid];
        return next;
      });
      syncItemToBackendCart(updated);
      if (providerChanged && updated.startAt) {
        revalidateReassignedItem(updated);
      } else if (providerChanged) {
        setSelectedTogetherSlot(null);
      }
      nextReassigned += 1;
    } else if (action === 'keep') {
      nextSkipped += 1;
    }

    if (restConflicts.length > 0) {
      setConflictQueue((prev) => ({
        ...prev,
        conflicts: restConflicts,
        reassignedCount: nextReassigned,
        skippedCount: nextSkipped,
      }));
    } else {
      finalizeConflictQueue({
        sourceModal: conflictQueue.sourceModal,
        pendingNewItems: conflictQueue.pendingNewItems,
        reassignedCount: nextReassigned,
        skippedCount: nextSkipped,
      });
    }
  };

  // Add or update item from ServiceDetailModal into SHARED bookingItems state
  const handleConfirmServiceModal = ({ service, staffId, staffPreferenceMode, staffName, staffTitle, resourceIds, addonIds, priceMinor, durationMinutes }) => {
    const editingUid = serviceModalState.editingUid;
    const isSingleOnly = !canMultiService || service.booking_mode === 'group' || service.booking_mode === 'overnight';
    const basePriceMinor = priceMinor - addonIds.reduce((s, id) => s + Number((service.addons || []).find((a) => Number(a.id) === Number(id))?.price_minor || 0), 0);
    const baseDurationMinutes = durationMinutes - addonIds.reduce((s, id) => s + Number((service.addons || []).find((a) => Number(a.id) === Number(id))?.extra_duration_minutes || 0), 0);

    if (editingUid) {
      const existing = bookingItems.find((it) => it.uid === editingUid);
      if (existing) {
        const updated = applyReassignmentToItem(existing, {
          staffId,
          staffPreferenceMode,
          staffName,
          staffTitle,
          resourceIds,
          addonIds,
          preserveAddons: false,
          basePriceMinor,
          baseDurationMinutes,
          origin: existing.origin,
        });
        const providerChanged = Boolean(updated._providerChanged);
        delete updated._providerChanged;
        setBookingItems((prev) => prev.map((it) => (it.uid === editingUid ? updated : it)));
        setReviewConflicts((prev) => {
          const next = { ...prev };
          delete next[editingUid];
          return next;
        });
        syncItemToBackendCart(updated);
        if (providerChanged && updated.startAt) revalidateReassignedItem(updated);
      }
      setServiceModalState({ open: false, service: null, editingUid: null });
      notify(`Updated ${service.name} in your booking.`, 'success');
      return;
    }

    const newItem = createNormalizedItem({
      service,
      origin: 'service_first',
      staffId,
      staffPreferenceMode,
      staffName,
      staffTitle,
      resourceIds,
      branchId: selectedBranchId,
      addonIds,
      basePriceMinor,
      baseDurationMinutes,
    });

    // Centralized duplicate detection: prompt reassignment instead of adding duplicate line
    const duplicate = !isSingleOnly ? findDuplicateBookingItem(bookingItems, newItem) : null;
    if (duplicate) {
      setConflictQueue({
        open: true,
        sourceModal: 'service',
        conflicts: [
          {
            existingItem: duplicate,
            incomingItem: newItem,
            patch: {
              staffId,
              staffPreferenceMode,
              staffName,
              staffTitle,
              resourceIds,
              addonIds,
              basePriceMinor,
              baseDurationMinutes,
              origin: 'service_first',
            },
          },
        ],
        pendingNewItems: [],
        reassignedCount: 0,
        skippedCount: 0,
      });
      return;
    }

    setBookingItems((prev) => {
      if (isSingleOnly) return [newItem];
      return [...prev.filter((p) => p.service.booking_mode !== 'group' && p.service.booking_mode !== 'overnight'), newItem];
    });
    setActiveScheduleUid((prev) => (isSingleOnly || !prev ? newItem.uid : prev));
    syncItemToBackendCart(newItem);
    setSelectedTogetherSlot(null);
    setCartValidation(null);
    setServiceModalState({ open: false, service: null, editingUid: null });
    notify(`Added ${service.name} to your booking.`, 'success');
  };

  // Add multiple services from ProviderDetailModal into SAME SHARED bookingItems state
  // Checks every selected service against centralized duplicate detection first!
  const handleAddServicesFromProvider = (entries) => {
    const conflicts = [];
    const pendingNewItems = [];

    for (const e of entries) {
      const candidate = createNormalizedItem({
        service: e.service,
        origin: 'provider_first',
        staffId: e.staffId,
        staffPreferenceMode: 'manual',
        staffName: e.staffName,
        staffTitle: e.staffTitle,
        branchId: selectedBranchId,
        basePriceMinor: e.priceMinor,
        baseDurationMinutes: e.durationMinutes,
      });

      const duplicate = canMultiService ? findDuplicateBookingItem(bookingItems, candidate) : null;
      if (duplicate) {
        conflicts.push({
          existingItem: duplicate,
          incomingItem: candidate,
          patch: {
            staffId: e.staffId,
            staffPreferenceMode: 'manual',
            staffName: e.staffName,
            staffTitle: e.staffTitle,
            basePriceMinor: e.priceMinor,
            baseDurationMinutes: e.durationMinutes,
            origin: 'provider_first',
            preserveAddons: true,
          },
        });
      } else {
        pendingNewItems.push(candidate);
      }
    }

    if (conflicts.length > 0) {
      setConflictQueue({
        open: true,
        sourceModal: 'provider',
        conflicts,
        pendingNewItems,
        reassignedCount: 0,
        skippedCount: 0,
      });
      return;
    }

    finalizeConflictQueue({
      sourceModal: 'provider',
      pendingNewItems,
      reassignedCount: 0,
      skippedCount: 0,
    });
  };

  // Remove a single item from shared bookingItems without resetting others
  const handleRemoveBookingItem = (uid) => {
    setBookingItems((prev) => {
      const next = prev.filter((it) => it.uid !== uid);
      if (next.length === 0 && activeHold?.hold_token) {
        api.releaseHold(activeHold.hold_token).catch(() => {});
        setActiveHold(null);
      }
      return next;
    });
    setReviewConflicts((prev) => {
      const next = { ...prev };
      delete next[uid];
      return next;
    });
    setSelectedTogetherSlot(null);
  };

  // Assign a slot in Together (authoritative sequential multi-professional chain) OR By Service mode
  const handleSelectSlot = async (slot) => {
    if (!targetSlotItem) return;
    const tz = activeBranch?.timezone;

    if (schedulingMode === 'together') {
      setSelectedTogetherSlot(slot);
      const assignments = Array.isArray(slot.assignments) && slot.assignments.length === bookingItems.length
        ? slot.assignments
        : null;
      let cursorMs = new Date(slot.startAt).getTime();

      setBookingItems((prev) =>
        prev.map((it, idx) => {
          const assigned = assignments ? assignments[idx] : null;
          const dur = assigned?.durationMinutes ?? computeItemDuration(it);
          const itemStartIso = assigned?.startAt || new Date(cursorMs).toISOString();
          const itemEndIso = assigned?.endAt || new Date(cursorMs + dur * 60000).toISOString();
          cursorMs = new Date(itemEndIso).getTime();

          const assignedStaffId = assigned ? assigned.staffId : (idx === 0 ? slot.staffId : null);
          const resolvedStaff = assignedStaffId
            ? branchStaffList.find((p) => Number(p.id) === Number(assignedStaffId))
            : null;
          const isAuto = it.staffPreferenceMode === 'any' && Boolean(assignedStaffId);
          return {
            ...it,
            date: selectedDate,
            startAt: itemStartIso,
            endAt: itemEndIso,
            localTime: assigned?.localTime || formatTimeFromIso(itemStartIso, tz),
            staffId: it.staffPreferenceMode === 'manual' ? it.staffId : (assignedStaffId ? Number(assignedStaffId) : it.staffId),
            staffName: it.staffPreferenceMode === 'manual' ? it.staffName : (assigned?.staffName || resolvedStaff?.display_name || it.staffName),
            staffTitle: it.staffPreferenceMode === 'manual' ? it.staffTitle : (resolvedStaff?.title || it.staffTitle),
            autoAssigned: it.staffPreferenceMode === 'manual' ? false : isAuto,
            resourceIds: it.resourceIds?.length
              ? it.resourceIds
              : assigned?.resourceId
              ? [Number(assigned.resourceId)]
              : idx === 0 && slot.resourceId
              ? [Number(slot.resourceId)]
              : [],
            availabilityStatus: isAuto ? 'auto_assigned' : 'scheduled',
            unavailableReason: null,
          };
        })
      );

      // Safely replace any existing hold so the original hold stays active if the new slot conflicts
      setHoldPending(true);
      try {
        const hold =
          typeof api.replaceHold === 'function'
            ? await api.replaceHold({
                oldHoldToken: activeHold?.hold_token || null,
                branchId: selectedBranchId,
                serviceId: primaryService.id,
                staffId: slot.staffId,
                resourceId: slot.resourceId,
                startAt: slot.startAt,
                quantity: participantCount,
              })
            : await api.createHold({
                branchId: selectedBranchId,
                serviceId: primaryService.id,
                staffId: slot.staffId,
                resourceId: slot.resourceId,
                startAt: slot.startAt,
                quantity: participantCount,
              });
        setActiveHold(hold);
      } catch (err) {
        notify(err.message, 'error');
      } finally {
        setHoldPending(false);
      }
      return;
    }

    // Independent / Multi-day: update ONLY the active item without clearing others!
    const dur = computeItemDuration(targetSlotItem);
    const endIso = new Date(new Date(slot.startAt).getTime() + dur * 60000).toISOString();
    const resolvedStaff = slot.staffId ? branchStaffList.find((p) => Number(p.id) === Number(slot.staffId)) : null;
    const isAuto = targetSlotItem.staffPreferenceMode === 'any' && Boolean(slot.staffId);

    setBookingItems((prev) =>
      prev.map((it) => {
        if (it.uid !== targetSlotItem.uid) return it;
        return {
          ...it,
          date: targetSlotDate,
          startAt: slot.startAt,
          endAt: endIso,
          localTime: slot.localTime || formatTimeFromIso(slot.startAt, tz),
          staffId: it.staffPreferenceMode === 'manual' ? it.staffId : (slot.staffId ? Number(slot.staffId) : null),
          staffName: it.staffPreferenceMode === 'manual' ? it.staffName : (resolvedStaff?.display_name || null),
          staffTitle: it.staffPreferenceMode === 'manual' ? it.staffTitle : (resolvedStaff?.title || ''),
          autoAssigned: isAuto,
          resourceIds: it.resourceIds?.length ? it.resourceIds : (slot.resourceId ? [Number(slot.resourceId)] : []),
          availabilityStatus: isAuto ? 'auto_assigned' : 'scheduled',
          unavailableReason: null,
        };
      })
    );
    setReviewConflicts((prev) => {
      const next = { ...prev };
      delete next[targetSlotItem.uid];
      return next;
    });
  };

  // Switch provider for a specific item (wizard or draft cart) via ProviderQuickPickerModal
  const handleQuickProviderPicked = ({ staffId, staffPreferenceMode, staffName, staffTitle }) => {
    const { targetType, draftId, itemUid } = providerPickerState;
    setProviderPickerState({ open: false, targetType: 'active', draftId: null, itemUid: null, service: null, staffId: null, staffPreferenceMode: 'any' });

    if (targetType === 'draft' && draftId) {
      setDraftBookings((prev) =>
        prev.map((bk) => {
          if (bk.draftId !== draftId) return bk;
          return {
            ...bk,
            items: bk.items.map((it) => {
              if (it.uid !== itemUid) return it;
              const prov = staffId ? branchStaffList.find((p) => Number(p.id) === Number(staffId)) : null;
              const newBasePrice = resolveProviderServicePrice(prov, it.service);
              return {
                ...it,
                staffId,
                staffPreferenceMode,
                staffName,
                staffTitle,
                autoAssigned: false,
                basePriceMinor: newBasePrice,
                priceMinor: computeItemPrice({ ...it, basePriceMinor: newBasePrice }),
                availabilityStatus: it.startAt ? 'scheduled' : 'needs_time',
                unavailableReason: null,
              };
            }),
          };
        })
      );
      notify('Draft item provider updated. Click Check availability to verify.', 'success');
      return;
    }

    setBookingItems((prev) =>
      prev.map((it) => {
        if (it.uid !== itemUid) return it;
        const prov = staffId ? branchStaffList.find((p) => Number(p.id) === Number(staffId)) : null;
        const newBasePrice = resolveProviderServicePrice(prov, it.service);
        return {
          ...it,
          staffId,
          staffPreferenceMode,
          staffName,
          staffTitle,
          autoAssigned: false,
          basePriceMinor: newBasePrice,
          priceMinor: computeItemPrice({ ...it, basePriceMinor: newBasePrice }),
          startAt: null,
          endAt: null,
          localTime: null,
          availabilityStatus: 'needs_time',
          unavailableReason: null,
        };
      })
    );
    setSelectedTogetherSlot(null);
    setReviewConflicts((prev) => {
      const next = { ...prev };
      delete next[itemUid];
      return next;
    });
    notify(`Updated ${terms.staffSingular?.toLowerCase() || 'provider'}. Select an open time slot.`, 'success');
  };

  // Save current multi-service booking as a Draft in the Shared Cart
  const handleSaveToDraftCart = () => {
    if (bookingItems.length === 0) {
      notify('Add at least one item before saving to cart.', 'error');
      return;
    }
    const itemsCopy = dedupeBookingItemsList(bookingItems.map((it) => ({ ...it })));
    const subtotalFallback = itemsCopy.reduce((s, it) => s + computeItemPrice(it), 0);
    const draft = {
      draftId: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      selected: true,
      branchId: selectedBranchId,
      branchName: activeBranch?.name || '',
      schedulingMode: itemsCopy.length > 1 ? schedulingMode : 'together',
      serviceMode,
      serviceAddress: serviceMode === 'mobile' ? serviceAddress.trim() : null,
      variantKey: variantKey || null,
      currency,
      totalMinor: quote?.totalMinor ?? subtotalFallback,
      depositDueMinor: quote?.depositDueMinor ?? 0,
      items: itemsCopy,
      savedAt: new Date().toISOString(),
    };
    setDraftBookings((prev) => [...prev, draft]);
    setBookingItems([]);
    setSelectedTogetherSlot(null);
    setStepIdx(0);
    setCartOpen(true);
    notify('Saved as a draft booking in your cart.', 'success');
  };

  // Revalidate availability & prices across all saved draft bookings
  const handleCheckCartAvailability = async () => {
    setValidatingCart(true);
    try {
      if (typeof api.revalidateCart === 'function') {
        api.revalidateCart(cartToken).then(setCartValidation).catch(() => {});
      }
      const updated = await Promise.all(
        draftBookings.map(async (bk) => {
          const checkedItems = await Promise.all(
            (bk.items || []).map(async (it) => {
              if (!it.startAt || !it.date) {
                return { ...it, availabilityStatus: 'needs_time', unavailableReason: 'Please choose a date and time.' };
              }
              try {
                const slotsRes = await api.getAvailableSlots({
                  branchId: bk.branchId || selectedBranchId,
                  serviceId: it.service.id,
                  date: it.date,
                  staffId: it.staffPreferenceMode === 'manual' && it.staffId ? it.staffId : '',
                  partySize: participantCount,
                });
                const list = Array.isArray(slotsRes) ? slotsRes : [];
                const targetMs = new Date(it.startAt).getTime();
                const stillOpen = list.some((s) => Math.abs(new Date(s.startAt).getTime() - targetMs) < 60000);
                if (stillOpen) {
                  return { ...it, availabilityStatus: it.autoAssigned ? 'auto_assigned' : 'scheduled', unavailableReason: null };
                }
                return {
                  ...it,
                  availabilityStatus: 'unavailable',
                  unavailableReason: it.staffName
                    ? `${it.staffName} is no longer available at ${it.localTime || it.date}.`
                    : `Selected time on ${it.date} is no longer available.`,
                };
              } catch {
                return { ...it, availabilityStatus: 'unavailable', unavailableReason: 'Could not verify availability.' };
              }
            })
          );
          return { ...bk, items: checkedItems };
        })
      );
      setDraftBookings(updated);
      const conflictCount = updated.reduce(
        (sum, bk) => sum + bk.items.filter((i) => i.availabilityStatus === 'unavailable').length,
        0
      );
      if (conflictCount > 0) {
        notify(`${conflictCount} draft item(s) need attention before checkout.`, 'error');
      } else {
        notify('All draft bookings verified available.', 'success');
      }
    } finally {
      setValidatingCart(false);
    }
  };

  // Save an in-place edited item directly back into DraftCartDrawer without restarting the wizard
  const handleSaveCartItemEdit = async (updatedItem, holdMeta = {}) => {
    const { draftId, itemUid } = cartItemEditor;
    const targetDraft = draftBookings.find((b) => b.draftId === draftId);
    if (!targetDraft) {
      setCartItemEditor({ open: false, draftId: null, itemUid: null, focusSection: null });
      return;
    }

    const nextItems = (targetDraft.items || []).map((it) => (it.uid === itemUid ? updatedItem : it));
    let nextTotalMinor = nextItems.reduce((sum, it) => sum + Number(it.priceMinor ?? computeItemPrice(it)), 0);
    let nextDepositMinor = targetDraft.depositDueMinor ?? 0;

    if (api.calculateQuote && (targetDraft.branchId || selectedBranchId)) {
      try {
        const quotePayload = buildItemsPayload(nextItems, targetDraft.schedulingMode || 'together');
        const refreshedQuote = await api.calculateQuote({
          branchId: targetDraft.branchId || selectedBranchId,
          items: quotePayload,
          couponCode: appliedCouponCode || null,
          participantCount,
          nightsCount: overnightInfo?.nightsCount || 1,
        });
        if (refreshedQuote?.totalMinor != null) nextTotalMinor = Number(refreshedQuote.totalMinor);
        if (refreshedQuote?.depositDueMinor != null) nextDepositMinor = Number(refreshedQuote.depositDueMinor);
      } catch {
        // fallback to item sum
      }
    }

    setDraftBookings((prev) =>
      prev.map((bk) =>
        bk.draftId === draftId
          ? {
              ...bk,
              items: nextItems,
              totalMinor: nextTotalMinor,
              depositDueMinor: nextDepositMinor,
              holdToken: holdMeta?.holdToken || bk.holdToken || null,
            }
          : bk
      )
    );

    if (holdMeta?.hold) {
      setActiveHold(holdMeta.hold);
    }
    syncItemToBackendCart(updatedItem);
    setCartItemEditor({ open: false, draftId: null, itemUid: null, focusSection: null });
    notify(`Updated "${updatedItem.service?.name || 'item'}" in your cart.`, 'success');
  };

  // Load a saved draft booking back into the active wizard for editing
  const handleEditDraftBooking = (draftId, targetStep = 'schedule', focusUid = null) => {
    const found = draftBookings.find((b) => b.draftId === draftId);
    if (!found) return;
    setSelectedBranchId(found.branchId || selectedBranchId);
    setBookingItems(found.items || []);
    setSchedulingMode(found.schedulingMode || 'together');
    setServiceMode(found.serviceMode || serviceMode);
    setServiceAddress(found.serviceAddress || '');
    setVariantKey(found.variantKey || '');
    setDraftBookings((prev) => prev.filter((b) => b.draftId !== draftId));
    if (focusUid) {
      setActiveScheduleUid(focusUid);
      const fItem = (found.items || []).find((i) => i.uid === focusUid);
      if (fItem?.date) selectDateSynced(fItem.date);
    }
    const idx = steps.findIndex((s) => s.id === targetStep);
    setStepIdx(idx >= 0 ? idx : 0);
    setCartOpen(false);
  };

  // Confirm all selected bookings inside DraftCartDrawer
  const handleConfirmSelectedCartBookings = async ({ paymentMode: cartPaymentMode, customerPackageId }) => {
    const fields = config?.customerFields || settings.customerFields || [];
    const check = validateCustomerForm(customerValues, fields);
    if (!check.valid) {
      setCartOpen(false);
      const custIdx = steps.findIndex((s) => s.id === 'customer');
      if (custIdx >= 0) setStepIdx(custIdx);
      setFormErrors(check.errors);
      notify('Please complete your contact details before confirming your cart.', 'error');
      return;
    }

    const targets = draftBookings.filter((b) => b.selected !== false);
    if (targets.length === 0) return;

    setCartSubmitting(true);
    const succeededIds = [];
    let lastResult = null;
    try {
      for (const bk of targets) {
        const itemsPayload = buildItemsPayload(bk.items, bk.schedulingMode).map((it, idx) =>
          idx === 0 && customerPackageId ? { ...it, customerPackageId: Number(customerPackageId) } : it
        );
        const idempotencyKey = `cartbk_${bk.draftId}_${Date.now()}`;
        try {
          lastResult = await api.createBooking(
            {
              branchId: bk.branchId || selectedBranchId,
              items: itemsPayload,
              customer: customerValues,
              participantCount,
              paymentMode: cartPaymentMode,
              serviceMode: bk.serviceMode || 'in_branch',
              serviceAddress: bk.serviceAddress || null,
              variantKey: bk.variantKey || null,
              schedulingMode: bk.items.length > 1 ? bk.schedulingMode : 'together',
              requestApproval: requiresApprovalFlow,
            },
            idempotencyKey
          );
          succeededIds.push(bk.draftId);
        } catch (err) {
          setDraftBookings((prev) =>
            prev.map((d) =>
              d.draftId === bk.draftId
                ? {
                    ...d,
                    items: d.items.map((it) => ({
                      ...it,
                      availabilityStatus: 'unavailable',
                      unavailableReason: err.message,
                    })),
                  }
                : d
            )
          );
          notify(`Could not confirm one draft booking: ${err.message}`, 'error');
        }
      }

      if (succeededIds.length > 0) {
        setDraftBookings((prev) => prev.filter((b) => !succeededIds.includes(b.draftId)));
        if (succeededIds.length === targets.length && lastResult) {
          setCartOpen(false);
          setConfirmation(lastResult);
          setCouponCode('');
          setAppliedCouponCode('');
          setSelectedPackageId('');
          setReviewConflicts({});
          setActiveHold(null);
          setHoldSecondsLeft(0);
          if (typeof api.clearCart === 'function') api.clearCart(cartToken).catch(() => {});
        }
        notify(`Confirmed ${succeededIds.length} of ${targets.length} booking(s).`, 'success');
        if (onBookingComplete && lastResult) onBookingComplete(lastResult);
      }
    } finally {
      setCartSubmitting(false);
    }
  };

  // Validate navigation between wizard steps
  const handleNext = () => {
    if (currentStep.id === 'mode' && serviceMode === 'mobile' && !serviceAddress.trim()) {
      notify('Please enter the service address for mobile service.', 'error');
      return;
    }
    if (currentStep.id === 'variant' && availableVariants.length > 0 && !variantKey) {
      const firstKey = availableVariants[0].variantKey || availableVariants[0].variant_key || availableVariants[0].label;
      if (firstKey) setVariantKey(firstKey);
    }
    if (currentStep.id === 'service' && bookingItems.length === 0) {
      notify(`Please select at least one ${terms.serviceSingular || 'service'}.`, 'error');
      return;
    }
    if (currentStep.id === 'schedule') {
      if (isGroupFlow && !selectedGroupSession) {
        notify('Please choose a group session.', 'error');
        return;
      }
      if (isOvernightFlow) {
        if (!checkinDate || !checkoutDate || stayNightsCount < 1) {
          notify('Check-out date must be at least 1 night after check-in.', 'error');
          return;
        }
        if (steps.some((s) => s.id === 'service')) {
          setOvernightSearchVersion((v) => v + 1);
          setStepIdx((i) => Math.min(steps.length - 1, i + 1));
          return;
        }
        if (bookingItems.length === 0) {
          notify(`Please select a ${isHotelNightPreset ? 'room type' : (terms.serviceSingular || 'unit')}.`, 'error');
          return;
        }
        if (!overnightInfo || !overnightInfo.available) {
          notify(overnightInfo?.reason || 'Selected dates are unavailable for this room type.', 'error');
          return;
        }
      }
      if (!isGroupFlow && !isOvernightFlow) {
        if (schedulingMode === 'together' && !selectedTogetherSlot) {
          notify('Please pick an available time slot.', 'error');
          return;
        }
        if (schedulingMode !== 'together') {
          const missing = bookingItems.filter((it) => !it.startAt);
          if (missing.length > 0) {
            setActiveScheduleUid(missing[0].uid);
            notify(`Please select a time for "${missing[0].service.name}".`, 'error');
            return;
          }
        }
      }
      if (serviceMode === 'mobile' && !serviceAddress.trim()) {
        notify('Please enter the service address for mobile service.', 'error');
        return;
      }
    }
    if (currentStep.id === 'customer') {
      const rawFields = config?.customerFields || settings.customerFields || [];
      const fields = isHotelNightPreset
        ? rawFields.filter((f) => !['adultsCount', 'childrenCount', 'participantCount', 'notes'].includes(f.key))
        : rawFields;
      const check = validateCustomerForm(customerValues, fields);
      setFormErrors(check.errors);
      if (!check.valid) {
        notify(`Please complete the required ${isHotelNightPreset ? 'guest' : 'customer'} fields.`, 'error');
        return;
      }
    }
    setStepIdx((i) => Math.min(steps.length - 1, i + 1));
  };

  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) return;
    try {
      const q = await api.calculateQuote({
        branchId: selectedBranchId,
        items: buildItemsPayload(),
        couponCode: couponCode.trim(),
        participantCount: isHotelNightPreset ? hotelAdults + hotelChildren : participantCount,
        adults: isHotelNightPreset ? hotelAdults : null,
        children: isHotelNightPreset ? hotelChildren : null,
        roomsCount: isHotelNightPreset ? hotelRoomsCount : 1,
        checkinDate: isOvernightFlow ? checkinDate : null,
        checkoutDate: isOvernightFlow ? checkoutDate : null,
        nightsCount: isOvernightFlow ? Math.max(1, stayNightsCount || overnightInfo?.nightsCount || 1) : 1,
      });
      setQuote(q);
      setAppliedCouponCode(couponCode.trim().toUpperCase());
      notify('Coupon applied.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleConfirmBooking = async () => {
    setSubmitting(true);
    setReviewConflicts({});
    try {
      // Authoritative client-side pre-check on each item before submit
      if (!isGroupFlow && !isOvernightFlow) {
        const nextConflicts = {};
        for (const it of bookingItems) {
          if (!it.startAt) {
            nextConflicts[it.uid] = 'Time slot required.';
          }
        }
        if (Object.keys(nextConflicts).length > 0) {
          setReviewConflicts(nextConflicts);
          notify('Please schedule all selected items before confirming.', 'error');
          setSubmitting(false);
          return;
        }
      }

      const idempotencyKey = `bk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const basePayload = {
        branchId: selectedBranchId,
        holdToken: activeHold?.hold_token || null,
        items: buildItemsPayload(),
        customer: customerValues,
        couponCode: appliedCouponCode || null,
        participantCount: isHotelNightPreset ? hotelAdults + hotelChildren : participantCount,
        checkinDate: isOvernightFlow ? checkinDate : null,
        checkoutDate: isOvernightFlow ? checkoutDate : null,
        adults: isHotelNightPreset ? hotelAdults : undefined,
        children: isHotelNightPreset ? hotelChildren : undefined,
        roomsCount: isHotelNightPreset ? hotelRoomsCount : undefined,
        paymentMode,
        serviceMode,
        serviceAddress: serviceMode === 'mobile' ? serviceAddress.trim() : null,
        variantKey: variantKey || null,
        schedulingMode: bookingItems.length > 1 ? schedulingMode : 'together',
        requestApproval: requiresApprovalFlow,
      };

      let result;
      if (isRecurring && features['recurring-bookings'] && !isGroupFlow && !isOvernightFlow) {
        const rec = await api.createRecurringSeries({
          ...basePayload,
          serviceId: primaryService.id,
          staffId: primaryItem.staffId || selectedTogetherSlot?.staffId || null,
          startAt: primaryItem.startAt || selectedTogetherSlot?.startAt,
          frequency: recurrenceFreq,
          maxOccurrences: recurrenceCount,
        });
        result = { booking: rec.createdBookings[0], recurringSummary: rec };
      } else {
        result = await api.createBooking(basePayload, idempotencyKey);
      }

      setConfirmation(result);
      setBookingItems([]);
      setSelectedTogetherSlot(null);
      setActiveHold(null);
      setHoldSecondsLeft(null);
      // Always clear completed booking-specific coupon/package/payment state so new bookings start clean
      setCouponCode('');
      setAppliedCouponCode('');
      setSelectedPackageId('');
      setPaymentMode('pay_at_location');
      setReviewConflicts({});
      if (typeof api.clearCart === 'function') api.clearCart(cartToken).catch(() => {});
      const isPendingApproval = result?.booking?.status === 'pending_approval';
      notify(isPendingApproval ? 'Booking request submitted for approval.' : 'Booking confirmed.', 'success');
      if (onBookingComplete) onBookingComplete(result);
    } catch (err) {
      notify(err.message, 'error');
      // Highlight conflicts so customer can fix only the affected item
      if (bookingItems.length > 0 && /unavailable|overlap|conflict|staff/i.test(err.message)) {
        const flagged = {};
        bookingItems.forEach((it) => {
          flagged[it.uid] = err.message;
        });
        setReviewConflicts(flagged);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinWaitlist = async () => {
    if (!customerValues.firstName || !customerValues.email) {
      notify('Enter your name and email to join the waiting list.', 'error');
      return;
    }
    try {
      const target = activeScheduleItem || primaryItem;
      await api.joinWaitlist({
        branch_id: selectedBranchId,
        service_id: target.service.id,
        staff_id: target.staffId || null,
        desired_date: targetSlotDate,
        customer_name: `${customerValues.firstName} ${customerValues.lastName || ''}`.trim(),
        customer_email: customerValues.email,
        party_size: participantCount,
      });
      setWaitlistOpen(false);
      notify('Added to waiting list. You will be notified if a slot opens.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  if (loadingConfig) {
    return (
      <div className={wizard.wizardShell}>
        <div className={common.skeleton} style={{ height: 52, marginBottom: 20 }} />
        <div className={common.skeleton} style={{ height: 360 }} />
      </div>
    );
  }

  if (configError) {
    return (
      <div className={wizard.wizardShell}>
        <EmptyState
          title="Unable to load booking configuration"
          description={configError}
          actionLabel="Retry"
          onAction={() => window.location.reload()}
        />
      </div>
    );
  }

  if (confirmation) {
    const bk = confirmation.booking;
    const st = statusDisplay(bk.status);
    const isPendingApproval = bk.status === 'pending_approval';
    return (
      <div className={wizard.wizardShell}>
        <div className={wizard.mainPane} style={{ maxWidth: 720, margin: '0 auto' }}>
          <div className={common.metaLine} style={{ marginBottom: 8 }}>
            <span className={`${common.statusText} ${isPendingApproval ? common.statusPending : common.statusConfirmed}`}>
              {st.label}
            </span>
            <span aria-hidden="true">·</span>
            <span className={common.mono}>{bk.reference_code}</span>
            {bk.queue_number && (
              <>
                <span aria-hidden="true">·</span>
                <span className={common.mono}>Queue {bk.queue_number}</span>
              </>
            )}
          </div>
          <h2 className={common.title}>
            {isPendingApproval
              ? `Your ${terms.bookingSingular || 'Booking'} Request is Pending Approval`
              : `Your ${terms.bookingSingular || 'Appointment'} is Reserved`}
          </h2>
          <p className={common.subtitle}>
            {isPendingApproval
              ? `We received your request for ${bk.customer_first_name} (${bk.customer_email}). Our team will review and confirm shortly.`
              : `Confirmation details have been prepared for ${bk.customer_first_name} (${bk.customer_email}).`}
          </p>

          {confirmation.recurringSummary && (
            <div style={{ marginTop: 16, padding: 14, background: 'var(--ub-surface-subtle)', borderRadius: 'var(--ub-radius-md)' }}>
              <strong>Recurring Series Created:</strong>{' '}
              {confirmation.recurringSummary.createdBookings.length} scheduled,{' '}
              {confirmation.recurringSummary.conflicts.length} skipped due to conflicts.
            </div>
          )}

          {confirmation.guestAccessToken && (
            <div style={{ marginTop: 16, padding: 14, background: 'var(--ub-surface-subtle)', borderRadius: 'var(--ub-radius-md)' }}>
              <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>Guest Management Access Token</div>
              <p style={{ margin: '4px 0 6px', fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                Save this expiring verification token to reschedule, view invoices, or cancel your guest booking later:
              </p>
              <code className={common.mono} style={{ fontSize: '0.75rem', wordBreak: 'break-all' }}>
                {confirmation.guestAccessToken}
              </code>
            </div>
          )}

          <div style={{ marginTop: 20, borderTop: '1px solid var(--ub-border)', paddingTop: 16 }}>
            {(bk.items || []).map((item) => {
              const isNightItem = item.booking_mode_snapshot === 'overnight' || Boolean(bk.checkin_date && bk.checkout_date);
              return (
                <div key={item.id} className={wizard.summaryRow}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{item.service_name_snapshot}</div>
                    <div className={common.metaLine}>
                      {isNightItem ? (
                        <>
                          <span>{bk.checkin_date || formatDateTime(item.start_at, bk.timezone)} → {bk.checkout_date || formatDateTime(item.end_at, bk.timezone)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.quantity || Math.max(1, Math.round((item.duration_minutes || 1440) / 1440))} {isRentalPreset ? 'day' : 'night'}{(item.quantity || 1) !== 1 ? 's' : ''}</span>
                          {Array.isArray(item.resources) && item.resources.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{item.resources.length} {isRentalPreset ? (item.resources.length !== 1 ? rentalUnitPlural : rentalUnitSingular) : `room${item.resources.length !== 1 ? 's' : ''}`}</span>
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          <span>{formatDateTime(item.start_at, bk.timezone)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.duration_minutes} min</span>
                        </>
                      )}
                      {item.meeting_url && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Online link ready</span>
                        </>
                      )}
                    </div>
                  </div>
                  <span className={common.mono}>{formatMoney(item.line_total_minor, bk.currency)}</span>
                </div>
              );
            })}
            {Number(bk.discount_minor || 0) > 0 && (
              <div className={wizard.summaryRow}>
                <span style={{ color: 'var(--ub-success)' }}>Discount</span>
                <span className={common.mono} style={{ color: 'var(--ub-success)' }}>-{formatMoney(bk.discount_minor, bk.currency)}</span>
              </div>
            )}
            {Number(bk.fee_minor || 0) > 0 && (
              <div className={wizard.summaryRow}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Fees</span>
                <span className={common.mono}>{formatMoney(bk.fee_minor, bk.currency)}</span>
              </div>
            )}
            {Number(bk.tax_minor || 0) > 0 && (
              <div className={wizard.summaryRow}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Tax</span>
                <span className={common.mono}>{formatMoney(bk.tax_minor, bk.currency)}</span>
              </div>
            )}
            <div className={wizard.summaryTotal}>
              <span>Total</span>
              <span className={common.mono}>{formatMoney(bk.total_minor, bk.currency)}</span>
            </div>
            {canDeposits && Number(bk.deposit_due_minor || 0) > 0 && (
              <div className={wizard.summaryRow} style={{ paddingTop: 6 }}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Deposit Due</span>
                <span className={common.mono}>{formatMoney(bk.deposit_due_minor, bk.currency)}</span>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 24 }}>
            <button type="button" className={common.btnPrimary} onClick={() => navigate(routes.myBookings)}>
              Manage My Bookings
            </button>
            <button
              type="button"
              className={common.btnSecondary}
              onClick={async () => {
                try {
                  const icsText = await api.downloadBookingIcs(bk.id, confirmation.guestAccessToken || null);
                  const blob = new Blob([typeof icsText === 'string' ? icsText : ''], { type: 'text/calendar;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `booking-${bk.reference_code || bk.id}.ics`;
                  a.click();
                  URL.revokeObjectURL(url);
                  notify('Calendar invite downloaded.', 'success');
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Download .ics
            </button>
            <button
              type="button"
              className={common.btnSecondary}
              disabled={loadingInvoice}
              onClick={async () => {
                setLoadingInvoice(true);
                try {
                  const inv = await api.getBookingInvoice(bk.id, confirmation.guestAccessToken || null);
                  setInvoiceModal(inv);
                } catch (err) {
                  notify(err.message, 'error');
                } finally {
                  setLoadingInvoice(false);
                }
              }}
            >
              {loadingInvoice ? 'Loading Invoice...' : 'View Invoice'}
            </button>
            <button type="button" className={common.btnSecondary} onClick={() => window.print()}>
              Print Confirmation
            </button>
            <button
              type="button"
              className={common.btnGhost}
              onClick={() => {
                setConfirmation(null);
                setBookingItems([]);
                setSelectedTogetherSlot(null);
                setActiveHold(null);
                setVariantKey('');
                setServiceAddress('');
                setInvoiceModal(null);
                setStepIdx(0);
              }}
            >
              Book Another
            </button>
          </div>
        </div>

        {invoiceModal && (
          <div className={common.modalBackdrop} role="dialog" aria-modal="true">
            <div className={common.modalPanel}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <h3 className={common.title} style={{ fontSize: '1.125rem' }}>Invoice {invoiceModal.invoiceNumber}</h3>
                <button type="button" className={common.btnGhost} onClick={() => setInvoiceModal(null)}>Close</button>
              </div>
              <div className={common.metaLine} style={{ marginBottom: 14 }}>
                <span>{invoiceModal.branch?.name || 'Primary Location'}</span>
                <span aria-hidden="true">·</span>
                <span>{invoiceModal.paymentStatus}</span>
              </div>
              {(invoiceModal.items || []).map((it) => (
                <div key={it.id} className={wizard.summaryRow}>
                  <span>{it.serviceName} × {it.quantity}</span>
                  <span className={common.mono}>{formatMoney(it.lineTotalMinor, invoiceModal.currency)}</span>
                </div>
              ))}
              {invoiceModal.totals.discountMinor > 0 && (
                <div className={wizard.summaryRow}><span>Discount</span><span className={common.mono}>-{formatMoney(invoiceModal.totals.discountMinor, invoiceModal.currency)}</span></div>
              )}
              {invoiceModal.totals.feeMinor > 0 && (
                <div className={wizard.summaryRow}><span>Fees</span><span className={common.mono}>{formatMoney(invoiceModal.totals.feeMinor, invoiceModal.currency)}</span></div>
              )}
              {invoiceModal.totals.taxMinor > 0 && (
                <div className={wizard.summaryRow}><span>Tax</span><span className={common.mono}>{formatMoney(invoiceModal.totals.taxMinor, invoiceModal.currency)}</span></div>
              )}
              <div className={wizard.summaryTotal}>
                <span>Total</span>
                <span className={common.mono}>{formatMoney(invoiceModal.totals.totalMinor, invoiceModal.currency)}</span>
              </div>
              <div className={wizard.summaryRow}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Paid</span>
                <span className={common.mono}>{formatMoney(invoiceModal.totals.paidMinor, invoiceModal.currency)}</span>
              </div>
              <div className={wizard.summaryRow}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Balance Due</span>
                <span className={common.mono}>{formatMoney(invoiceModal.totals.outstandingDueMinor, invoiceModal.currency)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <button type="button" className={common.btnPrimary} onClick={() => window.print()}>Print Invoice</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const filteredServices = services.filter((s) => {
    if (selectedCategoryId && Number(s.category_id) !== Number(selectedCategoryId)) return false;
    if (serviceSearch.trim()) {
      const q = serviceSearch.trim().toLowerCase();
      return `${s.name} ${s.description || ''} ${s.category_name || ''}`.toLowerCase().includes(q);
    }
    return true;
  });

  const uniqueProviderCount = new Set(bookingItems.map((it) => it.staffId).filter(Boolean)).size;
  const uniqueResourceCount = new Set(bookingItems.flatMap((it) => it.resourceIds || []).filter(Boolean)).size;
  const staffSingular = terms.staffSingular || 'Provider';
  const defaultPolicy = config?.policy || config?.policies?.[0] || null;
  const effectivePaymentPolicy = quote?.paymentPolicy || config?.settings?.paymentPolicy || null;
  const depositRequired = Boolean(canDeposits && Number(quote?.depositDueMinor || 0) > 0);
  const allowCashForDeposit = Boolean(effectivePaymentPolicy?.allowCashForDeposit);
  const allowPayAtLocation =
    effectivePaymentPolicy?.allowPayAtLocation !== false && (!depositRequired || allowCashForDeposit);
  const effectivePaymentMode =
    !allowPayAtLocation && paymentMode === 'pay_at_location' ? 'card_online' : paymentMode;
  const amountDueNowMinor = depositRequired
    ? effectivePaymentMode === 'card_online'
      ? Number(quote?.depositDueMinor || 0)
      : allowCashForDeposit
      ? 0
      : Number(quote?.depositDueMinor || 0)
    : effectivePaymentMode === 'card_online'
    ? Number(quote?.totalMinor || 0)
    : 0;
  const outstandingMinor = Math.max(0, Number(quote?.totalMinor || 0) - amountDueNowMinor);

  return (
    <div className={wizard.wizardShell}>
      <div className={common.sectionHeader} style={{ alignItems: 'center', gap: 16 }}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <h1 className={common.title}>
            {activePresetKey !== 'multi-domain'
              ? `${terms.bookingSingular || 'Booking'} — ${terms.servicePlural || 'Services'}`
              : businessProfile.businessName || settings.businessName || 'Book an Appointment'}
          </h1>
          <p className={common.subtitle}>
            {businessProfile.businessName ? `${businessProfile.businessName}. ` : ''}
            Configure your {terms.serviceSingular?.toLowerCase() || 'service'}, choose real-time availability, and confirm instantaneously.
          </p>
          {businessProfile.logoUrl ? (
            <img
              src={businessProfile.logoUrl}
              alt={businessProfile.businessName || 'Business logo'}
              style={{ maxHeight: 42, maxWidth: 160, objectFit: 'contain', marginTop: 8 }}
            />
          ) : null}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {canCart && (
            <button
              type="button"
              className={common.btnSecondary}
              onClick={() => setCartOpen(true)}
              aria-label="Open booking cart"
            >
              <ShoppingCart size={16} />
              <span>Cart ({draftBookings.length})</span>
            </button>
          )}
          {settings.heroImage && (
            <div style={{ width: 148, flexShrink: 0, borderRadius: 'var(--ub-radius-md)', overflow: 'hidden', border: '1px solid var(--ub-border)' }}>
              <MediaFrame src={settings.heroImage} alt={terms.servicePlural || 'Industry preview'} fallbackLabel={terms.servicePlural || 'Booking'} height={76} />
            </div>
          )}
        </div>
      </div>

      {/* Stepper */}
      <nav className={wizard.stepBar} aria-label="Booking steps">
        {steps.map((st, idx) => {
          const isActive = idx === stepIdx;
          const isDone = idx < stepIdx;
          return (
            <button
              key={st.id}
              type="button"
              className={`${wizard.stepBtn} ${isActive ? wizard.stepBtnActive : ''} ${isDone ? wizard.stepBtnDone : ''}`}
              onClick={() => {
                if (idx <= stepIdx) setStepIdx(idx);
              }}
              disabled={idx > stepIdx}
            >
              <span className={wizard.stepIndex}>{String(idx + 1).padStart(2, '0')}.</span>
              <span>{st.label}</span>
            </button>
          );
        })}
      </nav>

      <div className={wizard.layoutGrid}>
        <div className={wizard.mainPane}>
          {/* Step: Branch */}
          {currentStep.id === 'branch' && (
            <div>
              <h2 className={common.title} style={{ fontSize: '1.25rem', marginBottom: 16 }}>
                Select {terms.branchSingular || 'Location'}
              </h2>
              <div className={wizard.cardGrid}>
                {branches.map((br) => {
                  const selected = Number(selectedBranchId) === Number(br.id);
                  return (
                    <button
                      key={br.id}
                      type="button"
                      className={`${wizard.optionCard} ${selected ? wizard.optionCardSelected : ''}`}
                      onClick={() => {
                        setSelectedBranchId(br.id);
                        setBookingItems([]);
                        setSelectedTogetherSlot(null);
                      }}
                    >
                      <div className={wizard.optionBody}>
                        <h3 className={wizard.optionTitle}>{br.name}</h3>
                        <p className={wizard.optionDesc}>
                          {[br.address_line1, br.city, br.state].filter(Boolean).join(', ') || 'Primary location'}
                        </p>
                        <div className={common.metaLine}>
                          <span>{br.timezone}</span>
                          <span aria-hidden="true">·</span>
                          <span>{br.currency}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step: Service Mode */}
          {currentStep.id === 'mode' && (
            <div>
              <h2 className={common.title} style={{ fontSize: '1.25rem', marginBottom: 14 }}>
                {serviceModes.length === 1 && serviceModes[0] === 'mobile'
                  ? 'Where should we dispatch your service?'
                  : 'Choose Service Mode'}
              </h2>
              <div className={wizard.cardGrid}>
                {serviceModes.map((mode) => {
                  const active = serviceMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      className={`${wizard.optionCard} ${active ? wizard.optionCardSelected : ''}`}
                      onClick={() => setServiceMode(mode)}
                    >
                      <div className={wizard.optionBody}>
                        <h3 className={wizard.optionTitle}>
                          {mode === 'in_branch' ? `At Our ${terms.branchSingular || 'Location'}` : mode === 'mobile' ? 'Mobile / On-Site Service' : 'Online Session'}
                        </h3>
                        <p className={wizard.optionDesc}>
                          {mode === 'in_branch'
                            ? `Visit your selected ${terms.branchSingular?.toLowerCase() || 'location'} for scheduled service.`
                            : mode === 'mobile'
                            ? 'Our specialist comes directly to your street address.'
                            : 'Join remotely via video meeting link.'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
              {serviceMode === 'mobile' && (() => {
                const zoneCheck = evaluateMobileServiceZone({
                  addressText: serviceAddress,
                  branch: activeBranch,
                  settings,
                });
                const handleUseCurrentLocation = async () => {
                  setLocatingAddress(true);
                  setLocationStatus(null);
                  try {
                    const coords = await requestBrowserCoordinates();
                    const geocoderUrl = getConfiguredGeocoderUrl(config);
                    const result = await reverseGeocodeCoordinates(coords, { geocoderUrl });
                    if (result.street) setServiceAddress(result.street);
                    else if (!serviceAddress.trim() && result.formattedAddress) setServiceAddress(result.formattedAddress);
                    if (result.city) setAddressCity(result.city);
                    if (result.postalCode) setAddressPostalCode(result.postalCode);
                    setLocationStatus({
                      tone: result.resolved ? 'success' : 'info',
                      text: `${result.message} (${coords.lat}, ${coords.lng})`,
                    });
                  } catch (err) {
                    setLocationStatus({ tone: 'error', text: err.message });
                  } finally {
                    setLocatingAddress(false);
                  }
                };
                return (
                  <div style={{ marginTop: 18, maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <label className={common.label} htmlFor="ub-step-mobile-address" style={{ margin: 0 }}>
                        Service Address <span className={common.requiredMark}>*</span>
                      </label>
                      <button
                        type="button"
                        className={common.btnSecondary}
                        style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }}
                        disabled={locatingAddress}
                        onClick={handleUseCurrentLocation}
                      >
                        {locatingAddress ? 'Detecting Location...' : 'Use My Current Location'}
                      </button>
                    </div>
                    <input
                      id="ub-step-mobile-address"
                      className={common.input}
                      placeholder="Street address"
                      value={serviceAddress}
                      onChange={(e) => setServiceAddress(e.target.value)}
                    />
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                      <input
                        className={common.input}
                        placeholder="Apt / Suite / Unit (optional)"
                        value={addressApt}
                        onChange={(e) => setAddressApt(e.target.value)}
                      />
                      <input
                        className={common.input}
                        placeholder="City"
                        value={addressCity}
                        onChange={(e) => setAddressCity(e.target.value)}
                      />
                      <input
                        className={common.input}
                        placeholder="Postal / ZIP code"
                        value={addressPostalCode}
                        onChange={(e) => setAddressPostalCode(e.target.value)}
                      />
                    </div>
                    <input
                      className={common.input}
                      placeholder="Nearby landmark or access instructions (optional)"
                      value={addressLandmark}
                      onChange={(e) => setAddressLandmark(e.target.value)}
                      onBlur={() => {
                        const composed = formatCompositeServiceAddress({
                          street: serviceAddress.split(',')[0] || serviceAddress,
                          apartment: addressApt,
                          city: addressCity,
                          postalCode: addressPostalCode,
                          landmark: addressLandmark,
                        });
                        if (composed && (addressApt || addressCity || addressPostalCode || addressLandmark)) {
                          setServiceAddress(composed);
                        }
                      }}
                    />
                    {locationStatus && (
                      <div style={{ fontSize: '0.78rem', color: locationStatus.tone === 'error' ? 'var(--ub-danger)' : locationStatus.tone === 'success' ? 'var(--ub-success)' : 'var(--ub-text-muted)' }}>
                        {locationStatus.text}
                      </div>
                    )}
                    <div style={{ fontSize: '0.78rem', padding: '7px 10px', borderRadius: 6, border: '1px solid var(--ub-border)', background: 'var(--ub-surface-subtle)', color: zoneCheck.status === 'outside_zone' ? 'var(--ub-warning)' : 'var(--ub-text-muted)' }}>
                      {zoneCheck.label}
                      {zoneCheck.feeMinor > 0 ? ` (${formatMoney(zoneCheck.feeMinor, currency)})` : ''}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Step: Variant */}
          {currentStep.id === 'variant' && (
            <div>
              <h2 className={common.title} style={{ fontSize: '1.25rem', marginBottom: 14 }}>
                {activePresetKey === 'car-wash-detailing' || activePresetKey === 'auto-workshop'
                  ? 'Select Vehicle Type'
                  : 'Select Option'}
              </h2>
              <div className={wizard.cardGrid}>
                {availableVariants.map((v) => {
                  const vKey = v.variantKey || v.variant_key || v.key || v.label;
                  const active = variantKey === vKey;
                  const deltaPrice = Number(v.priceDeltaMinor ?? v.price_delta_minor ?? 0);
                  const deltaMin = Number(v.durationDeltaMinutes ?? v.duration_delta_minutes ?? 0);
                  return (
                    <button
                      key={vKey}
                      type="button"
                      className={`${wizard.optionCard} ${active ? wizard.optionCardSelected : ''}`}
                      onClick={() => setVariantKey(vKey)}
                    >
                      <div className={wizard.optionBody}>
                        <h3 className={wizard.optionTitle}>{v.label}</h3>
                        <div className={common.metaLine}>
                          <span className={common.mono}>
                            {deltaPrice === 0 ? 'Base rate' : `${deltaPrice > 0 ? '+' : ''}${formatMoney(deltaPrice, currency)}`}
                          </span>
                          {deltaMin !== 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className={common.tabular}>{deltaMin > 0 ? `+${deltaMin}` : deltaMin} min</span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step: Shared Discovery (By Service / By Provider / By Availability) — or Hotel Room Type & Rate Picker */}
          {currentStep.id === 'service' && isOvernightPreset && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div>
                  <h2 className={common.title} style={{ fontSize: '1.25rem', margin: 0 }}>
                    {isHotelNightPreset ? 'Select Room Type & Rate' : `Select ${terms.servicePlural || 'Options'}`}
                  </h2>
                  <p className={common.subtitle} style={{ margin: '4px 0 0', fontSize: '0.8125rem' }}>
                    {checkinDate}{isRentalPreset ? ` ${pickupTime}` : ''} → {checkoutDate}{isRentalPreset ? ` ${returnTime}` : ''} · {stayNightsCount} {isHotelNightPreset ? `night${stayNightsCount !== 1 ? 's' : ''}` : `day${stayNightsCount !== 1 ? 's' : ''}`}
                    {isHotelNightPreset && (
                      <>
                        {' · '}{hotelAdults} adult{hotelAdults !== 1 ? 's' : ''}
                        {hotelChildren > 0 ? `, ${hotelChildren} child${hotelChildren !== 1 ? 'ren' : ''}` : ''}
                        {' · '}{hotelRoomsCount} room{hotelRoomsCount !== 1 ? 's' : ''}
                      </>
                    )}
                    {activeBranch ? ` · ${activeBranch.name}` : ''}
                  </p>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <button
                    type="button"
                    className={common.btnGhost}
                    style={{ minHeight: 34, padding: '0 10px', fontSize: '0.8125rem', color: 'var(--ub-accent)' }}
                    onClick={() => {
                      const schedIdx = steps.findIndex((s) => s.id === 'schedule');
                      if (schedIdx >= 0) setStepIdx(schedIdx);
                    }}
                  >
                    {isRentalPreset ? 'Edit rental dates' : 'Edit dates & guests'}
                  </button>
                  <input
                    type="search"
                    className={common.input}
                    style={{ width: 200 }}
                    placeholder={isHotelNightPreset ? 'Search rooms...' : `Search ${terms.servicePlural?.toLowerCase() || 'options'}...`}
                    aria-label={isHotelNightPreset ? 'Search room types' : `Search ${terms.servicePlural?.toLowerCase() || 'options'}`}
                    value={serviceSearch}
                    onChange={(e) => setServiceSearch(e.target.value)}
                  />
                </div>
              </div>

              {categories.length > 0 && (
                <div className={common.segmented}>
                  <button
                    type="button"
                    className={`${common.segmentBtn} ${!selectedCategoryId ? common.segmentBtnActive : ''}`}
                    onClick={() => setSelectedCategoryId(null)}
                  >
                    All
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      className={`${common.segmentBtn} ${Number(selectedCategoryId) === Number(cat.id) ? common.segmentBtnActive : ''}`}
                      onClick={() => setSelectedCategoryId(cat.id)}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
              )}

              {hotelInvalidNotice && (
                <div style={{ padding: '10px 14px', borderRadius: 'var(--ub-radius-md)', border: '1px solid rgba(217,119,6,0.4)', background: 'rgba(217,119,6,0.08)', color: '#92400e', fontSize: '0.8125rem' }}>
                  <strong>Selection updated:</strong> {hotelInvalidNotice}
                </div>
              )}

              {loadingOvernightSearch ? (
                <div className={common.skeleton} style={{ height: 220 }} />
              ) : (() => {
                const rawRoomTypes = Array.isArray(overnightSearch?.roomTypes) ? overnightSearch.roomTypes : [];
                const filteredRooms = rawRoomTypes.filter((rt) => {
                  if (selectedCategoryId && Number(rt.categoryId) !== Number(selectedCategoryId)) return false;
                  if (serviceSearch.trim()) {
                    const q = serviceSearch.trim().toLowerCase();
                    return `${rt.name} ${rt.description || ''} ${rt.categoryName || ''} ${rt.bedConfiguration || ''}`.toLowerCase().includes(q);
                  }
                  return true;
                });
                if (rawRoomTypes.length === 0) {
                  return (
                    <div style={{ padding: 18, borderRadius: 'var(--ub-radius-md)', border: '1px solid var(--ub-border)', background: 'var(--ub-surface-subtle)' }}>
                      <div style={{ fontWeight: 700, color: 'var(--ub-danger)', marginBottom: 4 }}>
                        {overnightSearch?.emptyMessage || (isRentalPreset ? `No ${rentalUnitPlural} available for the selected rental dates.` : 'No rooms available for the selected stay criteria.')}
                      </div>
                      {overnightSearch?.suggestion && (
                        <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                          {overnightSearch.suggestion}
                        </div>
                      )}
                    </div>
                  );
                }
                if (filteredRooms.length === 0) {
                  return (
                    <EmptyState
                      title={isRentalPreset ? `No matching ${rentalUnitPlural}` : 'No matching room types'}
                      description="Try clearing your search filter or choosing another category."
                    />
                  );
                }

                const availableCount = filteredRooms.filter((rt) => rt.available).length;
                const nights = Math.max(1, Number(overnightSearch?.nightsCount || stayNightsCount || 1));
                const reqRooms = isHotelNightPreset ? hotelRoomsCount : 1;

                const selectRoomWithPlan = (rt, planObj = null) => {
                  if (!rt.available) return;
                  if (rt.pricingAvailable === false) {
                    notify('Pricing is currently unavailable for this room type. Please choose another option or contact the property.', 'error');
                    return;
                  }
                  const plans = Array.isArray(rt.ratePlans) && rt.ratePlans.length > 0
                    ? rt.ratePlans
                    : Array.isArray(rt.variants)
                    ? rt.variants
                    : [];
                  const chosen = planObj || plans[0] || null;
                  const chosenKey = chosen
                    ? (chosen.variantKey || chosen.variant_key || chosen.key || chosen.label || '')
                    : '';
                  const chosenLabel = chosen?.label || '';
                  const matchedSvc = services.find((s) => Number(s.id) === Number(rt.serviceId));
                  const fullSvc = matchedSvc
                    ? {
                        ...matchedSvc,
                        price_minor: rt.baseNightlyRateMinor ?? rt.priceMinor ?? matchedSvc.price_minor,
                        variants: matchedSvc.variants?.length ? matchedSvc.variants : (rt.variants || []),
                        addons: matchedSvc.addons?.length ? matchedSvc.addons : (rt.addons || []),
                        bed_configuration: rt.bedConfiguration || matchedSvc.bed_configuration,
                        room_size_sqm: rt.roomSizeSqm ?? matchedSvc.room_size_sqm,
                        amenities: Array.isArray(rt.amenities) && rt.amenities.length ? rt.amenities : matchedSvc.amenities,
                        max_adults: rt.maxAdults ?? matchedSvc.max_adults,
                        max_children: rt.maxChildren ?? matchedSvc.max_children,
                        base_occupancy: rt.baseOccupancy ?? matchedSvc.base_occupancy,
                        check_in_time: rt.checkInTime || matchedSvc.check_in_time,
                        check_out_time: rt.checkOutTime || matchedSvc.check_out_time,
                      }
                    : {
                        id: rt.serviceId,
                        name: rt.name,
                        description: rt.description,
                        image_url: rt.imageUrl,
                        category_name: rt.categoryName,
                        price_minor: rt.baseNightlyRateMinor ?? rt.priceMinor ?? 0,
                        currency: rt.currency || currency,
                        booking_mode: 'overnight',
                        variants: rt.variants || [],
                        addons: rt.addons || [],
                      };
                  const existing = bookingItems.find((it) => Number(it.service?.id) === Number(rt.serviceId));
                  const assignedRoomIds = (rt.availableRooms || []).slice(0, reqRooms).map((r) => r.id);
                  const item = createNormalizedItem({
                    service: fullSvc,
                    origin: 'service_first',
                    branchId: selectedBranchId,
                    resourceIds: assignedRoomIds,
                    addonIds: existing ? (existing.addonIds || []) : [],
                    basePriceMinor: rt.baseNightlyRateMinor ?? rt.priceMinor ?? fullSvc.price_minor,
                  });
                  item.variantKey = chosenKey || null;
                  item.variantLabel = chosenLabel || null;
                  item.variantConditions = chosen?.conditions || chosen?.description || null;
                  setVariantKey(chosenKey);
                  setHotelInvalidNotice(null);
                  setBookingItems([item]);
                  setActiveScheduleUid(item.uid);
                  notify(`Selected ${rt.name}${chosenLabel ? ` — ${chosenLabel}` : ''}.`, 'success');
                };

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--ub-text)' }}>
                      {availableCount} of {filteredRooms.length} {isHotelNightPreset ? 'room type(s) available for your stay' : `${rentalUnitSingular} option(s) available for your dates`}
                    </div>
                    {filteredRooms.map((rt) => {
                      const isSelected = bookingItems.some((it) => Number(it.service?.id) === Number(rt.serviceId));
                      const rawPlans = Array.isArray(rt.ratePlans) && rt.ratePlans.length > 0
                        ? rt.ratePlans
                        : Array.isArray(rt.variants)
                        ? rt.variants
                        : [];
                      const getPlanKey = (plan, idx = 0) =>
                        plan?.variantKey || plan?.variant_key || plan?.key || plan?.label || `plan_${idx}`;
                      const firstPlanKey = rawPlans.length > 0 ? getPlanKey(rawPlans[0], 0) : '';
                      const activePlanKey = isSelected
                        ? (bookingItems[0]?.variantKey || variantKey || firstPlanKey)
                        : firstPlanKey;
                      const activePlan =
                        rawPlans.find((p, idx) => getPlanKey(p, idx) === activePlanKey) || rawPlans[0] || null;

                      const maxAdultsVal = rt.maxAdults ?? rt.maxAdultsPerRoom ?? null;
                      const maxChildrenVal = rt.maxChildren ?? rt.maxChildrenPerRoom ?? 0;
                      const maxGuestsVal = rt.maxGuests ?? rt.maxGuestsPerRoom ?? (maxAdultsVal != null ? maxAdultsVal + maxChildrenVal : null);
                      const hasValidPricing = rt.pricingAvailable !== false && (activePlan?.nightlyRateMinor ?? rt.averageNightlyRateMinor ?? rt.priceMinor) != null;
                      const displayNightlyMinor = activePlan?.nightlyRateMinor ?? rt.averageNightlyRateMinor ?? rt.nightlyRateMinor ?? rt.priceMinor;
                      const displaySubtotalMinor = activePlan?.staySubtotalMinor ?? rt.staySubtotalMinor;
                      const displayExtraGuestMinor = activePlan?.extraGuestFeeTotalMinor ?? rt.extraGuestFeeTotalMinor ?? 0;
                      const displayTaxMinor = activePlan?.taxMinor ?? rt.taxMinor ?? 0;
                      const displayTotalMinor = activePlan?.totalMinor ?? rt.totalMinor;
                      const selectedItem = isSelected ? bookingItems[0] : null;
                      const roomAddons = Array.isArray(rt.addons) ? rt.addons : [];
                      const roomImage = rt.imageUrl || services.find((s) => Number(s.id) === Number(rt.serviceId))?.image_url || settings.heroImage || null;

                      return (
                        <div
                          key={rt.serviceId}
                          style={{
                            border: `1px solid ${isSelected ? 'var(--ub-accent)' : 'var(--ub-border)'}`,
                            background: isSelected ? 'var(--ub-accent-soft)' : 'var(--ub-surface)',
                            borderRadius: 'var(--ub-radius-md)',
                            padding: 16,
                            opacity: rt.available ? 1 : 0.78,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 12,
                          }}
                        >
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
                            <div style={{ width: 160, flexShrink: 0, borderRadius: 'var(--ub-radius-sm)', overflow: 'hidden', border: '1px solid var(--ub-border)' }}>
                              <MediaFrame src={roomImage} alt={rt.name} fallbackLabel={rt.categoryName || rt.name} height={116} />
                            </div>
                            <div style={{ flex: 1, minWidth: 220 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <strong style={{ fontSize: '1.025rem' }}>{rt.name}</strong>
                                {rt.categoryName && (
                                  <span style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>· {rt.categoryName}</span>
                                )}
                                <span
                                  style={{
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    background: rt.available ? 'rgba(22,163,74,0.12)' : 'rgba(220,38,38,0.1)',
                                    color: rt.available ? 'var(--ub-success)' : 'var(--ub-danger)',
                                  }}
                                >
                                  {rt.available
                                    ? (isRentalPreset
                                        ? `${rt.availableCount} ${rt.availableCount !== 1 ? rentalUnitPlural : rentalUnitSingular} available`
                                        : `${rt.availableCount} room${rt.availableCount !== 1 ? 's' : ''} left`)
                                    : rt.reasonCode === 'OCCUPANCY_EXCEEDED'
                                    ? (maxGuestsVal != null ? `Max ${maxGuestsVal} guest${maxGuestsVal !== 1 ? 's' : ''}/room` : 'Capacity exceeded')
                                    : rt.reasonCode === 'NO_INVENTORY_CONFIGURED'
                                    ? (isRentalPreset ? `No ${rentalUnitPlural} assigned` : 'No rooms assigned')
                                    : 'Unavailable'}
                                </span>
                              </div>
                              {rt.description && (
                                <p style={{ margin: '5px 0 8px', fontSize: '0.8125rem', color: 'var(--ub-text-muted)', lineHeight: 1.45 }}>
                                  {rt.description}
                                </p>
                              )}
                              <div className={common.metaLine} style={{ flexWrap: 'wrap' }}>
                                {!isRentalPreset && maxGuestsVal != null && (
                                  <span>
                                    Up to {maxGuestsVal} guest{maxGuestsVal !== 1 ? 's' : ''}/room
                                    {maxAdultsVal != null ? ` (${maxAdultsVal} adult${maxAdultsVal !== 1 ? 's' : ''}${maxChildrenVal > 0 ? `, ${maxChildrenVal} child${maxChildrenVal !== 1 ? 'ren' : ''}` : ''})` : ''}
                                  </span>
                                )}
                                {isRentalPreset && activePresetKey === 'car-vehicle-rental' && maxGuestsVal != null && (
                                  <span>Up to {maxGuestsVal} passenger{maxGuestsVal !== 1 ? 's' : ''}</span>
                                )}
                                {!isRentalPreset && reqRooms > 1 && maxGuestsVal != null && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{maxGuestsVal * reqRooms} max across {reqRooms} rooms</span>
                                  </>
                                )}
                                {!isRentalPreset && rt.bedConfiguration && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{rt.bedConfiguration}</span>
                                  </>
                                )}
                                {!isRentalPreset && rt.roomSizeSqm != null && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{rt.roomSizeSqm} m²</span>
                                  </>
                                )}
                                {!isRentalPreset && rt.checkInTime && rt.checkOutTime && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Check-in {rt.checkInTime} / Check-out {rt.checkOutTime}</span>
                                  </>
                                )}
                                {isRentalPreset && (
                                  <span>Pickup {pickupTime} / Return {returnTime}</span>
                                )}
                                {rt.minStayNights > 1 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Min {rt.minStayNights} {isRentalPreset ? 'days' : 'nights'}</span>
                                  </>
                                )}
                              </div>
                              {Array.isArray(rt.amenities) && rt.amenities.length > 0 && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                                  {rt.amenities.slice(0, 6).map((am, aIdx) => (
                                    <span
                                      key={`${rt.serviceId}_am_${aIdx}`}
                                      style={{
                                        fontSize: '0.7rem',
                                        padding: '2px 7px',
                                        borderRadius: 'var(--ub-radius-sm)',
                                        border: '1px solid var(--ub-border)',
                                        background: 'var(--ub-surface-subtle)',
                                        color: 'var(--ub-text-muted)',
                                      }}
                                    >
                                      {am}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {!rt.available && (rt.reasonMessage || rt.reason) && (
                                <div style={{ fontSize: '0.75rem', color: 'var(--ub-danger)', marginTop: 6 }}>
                                  {rt.reasonMessage || rt.reason}
                                </div>
                              )}
                            </div>
                            <div style={{ textAlign: 'right', minWidth: 165 }}>
                              {hasValidPricing ? (
                                <>
                                  <div className={common.mono} style={{ fontSize: '1.125rem', fontWeight: 700 }}>
                                    {formatMoney(displayNightlyMinor, rt.currency || currency)}
                                    <span style={{ fontSize: '0.75rem', fontWeight: 400, color: 'var(--ub-text-muted)' }}>
                                      {isRentalPreset ? '/day' : (rt.weekendPriceMinor ? ' avg/nt' : '/night')}
                                    </span>
                                  </div>
                                  <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)', marginTop: 2 }}>
                                    {nights} {isRentalPreset ? `day${nights !== 1 ? 's' : ''}` : `night${nights !== 1 ? 's' : ''}`}{isHotelNightPreset && reqRooms > 1 ? ` × ${reqRooms} rooms` : ''}
                                  </div>
                                  {displaySubtotalMinor != null && (
                                    <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)', marginTop: 2 }}>
                                      Subtotal: <span className={common.mono}>{formatMoney(displaySubtotalMinor, rt.currency || currency)}</span>
                                    </div>
                                  )}
                                  {displayExtraGuestMinor > 0 && !isRentalPreset && (
                                    <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)', marginTop: 1 }}>
                                      Incl. extra guest fee: {formatMoney(displayExtraGuestMinor, rt.currency || currency)}
                                    </div>
                                  )}
                                  {displayTaxMinor > 0 && (
                                    <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)', marginTop: 1 }}>
                                      Taxes: <span className={common.mono}>{formatMoney(displayTaxMinor, rt.currency || currency)}</span>
                                    </div>
                                  )}
                                  {displayTotalMinor != null && (
                                    <div style={{ fontSize: '0.8125rem', fontWeight: 700, marginTop: 4 }}>
                                      Total: <span className={common.mono}>{formatMoney(displayTotalMinor, rt.currency || currency)}</span>
                                    </div>
                                  )}
                                </>
                              ) : (
                                <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--ub-danger)' }}>
                                  Price unavailable
                                </div>
                              )}
                            </div>
                          </div>

                          {rt.available && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10, borderTop: '1px solid var(--ub-border)' }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                                {rawPlans.length > 0 ? (
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                    {rawPlans.map((plan, planIdx) => {
                                      const planKey = getPlanKey(plan, planIdx);
                                      const planSelected = isSelected && activePlanKey === planKey;
                                      const delta = Number(plan.priceDeltaMinor ?? plan.price_delta_minor ?? 0);
                                      return (
                                        <button
                                          key={planKey}
                                          type="button"
                                          disabled={!hasValidPricing}
                                          className={planSelected ? common.btnPrimary : common.btnSecondary}
                                          style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.75rem' }}
                                          title={plan.conditions || plan.description || ''}
                                          onClick={() => selectRoomWithPlan(rt, plan)}
                                        >
                                          {plan.label}{delta > 0 ? ` (+${formatMoney(delta, rt.currency || currency)}${isRentalPreset ? '/day' : '/nt'})` : ''}
                                        </button>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <span style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)' }}>
                                    {isRentalPreset ? 'Standard Daily Rate' : 'Standard Nightly Rate'}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={!hasValidPricing}
                                  className={isSelected ? common.btnPrimary : common.btnSecondary}
                                  style={{ minHeight: 34, padding: '4px 16px', fontSize: '0.8125rem' }}
                                  onClick={() => selectRoomWithPlan(rt, activePlan)}
                                >
                                  {isSelected ? 'Selected' : (isRentalPreset ? rentalSelectLabel : 'Select Room')}
                                </button>
                              </div>

                              {(activePlan?.conditions || activePlan?.description) && (
                                <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)' }}>
                                  <strong>{activePlan.label}:</strong> {activePlan.conditions || activePlan.description}
                                </div>
                              )}

                              {isSelected && roomAddons.length > 0 && (
                                <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 6 }}>
                                  <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ub-text)' }}>
                                    Optional Stay Extras
                                  </div>
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                    {roomAddons.map((addon) => {
                                      const checked = (selectedItem?.addonIds || []).includes(addon.id);
                                      return (
                                        <label
                                          key={addon.id}
                                          style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 6,
                                            padding: '6px 10px',
                                            borderRadius: 'var(--ub-radius-sm)',
                                            border: `1px solid ${checked ? 'var(--ub-accent)' : 'var(--ub-border)'}`,
                                            background: checked ? 'var(--ub-surface)' : 'var(--ub-surface-subtle)',
                                            fontSize: '0.75rem',
                                            cursor: 'pointer',
                                          }}
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => {
                                              setBookingItems((prev) =>
                                                prev.map((it) => {
                                                  if (it.uid !== selectedItem.uid) return it;
                                                  const nextAddons = checked
                                                    ? (it.addonIds || []).filter((id) => id !== addon.id)
                                                    : [...(it.addonIds || []), addon.id];
                                                  return { ...it, addonIds: nextAddons };
                                                })
                                              );
                                            }}
                                          />
                                          <span>{addon.name}</span>
                                          <span className={common.mono} style={{ color: 'var(--ub-text-muted)' }}>
                                            +{formatMoney(addon.price_minor || 0, rt.currency || currency)}
                                          </span>
                                        </label>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}

          {currentStep.id === 'service' && !isOvernightPreset && (
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <div className={common.segmented} role="tablist" aria-label="Discovery mode">
                  {[
                    { id: 'service', label: `By ${terms.serviceSingular || 'Service'}` },
                    ...(canStaff ? [{ id: 'staff', label: `By ${staffSingular}` }] : []),
                    { id: 'availability', label: 'By Availability' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={discoveryMode === m.id}
                      className={`${common.segmentBtn} ${discoveryMode === m.id ? common.segmentBtnActive : ''}`}
                      onClick={() => setDiscoveryMode(m.id)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {discoveryMode === 'service' && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                    <input
                      type="search"
                      className={common.input}
                      style={{ width: 200 }}
                      placeholder={`Search ${terms.servicePlural?.toLowerCase() || 'services'}...`}
                      aria-label={`Search ${terms.servicePlural?.toLowerCase() || 'services'}`}
                      value={serviceSearch}
                      onChange={(e) => setServiceSearch(e.target.value)}
                    />
                    {categories.length > 0 && (
                      <div className={common.segmented}>
                        <button
                          type="button"
                          className={`${common.segmentBtn} ${!selectedCategoryId ? common.segmentBtnActive : ''}`}
                          onClick={() => setSelectedCategoryId(null)}
                        >
                          All
                        </button>
                        {categories.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            className={`${common.segmentBtn} ${Number(selectedCategoryId) === Number(cat.id) ? common.segmentBtnActive : ''}`}
                            onClick={() => setSelectedCategoryId(cat.id)}
                          >
                            {cat.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {canStaff && bookingItems.length > 0 && (
                <div style={{ marginBottom: 14, padding: '8px 12px', border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-sm)', fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                  Switching between By {terms.serviceSingular || 'Service'} and By {staffSingular} keeps all{' '}
                  <strong style={{ color: 'var(--ub-text)' }}>{bookingItems.length} selected</strong> items in the same booking.
                </div>
              )}

              {discoveryMode === 'staff' && canStaff ? (
                <div>
                  <h2 className={common.title} style={{ fontSize: '1.25rem', marginBottom: 14 }}>
                    Browse by {staffSingular}
                  </h2>
                  {branchStaffList.length === 0 ? (
                    <EmptyState
                      title={`No ${terms.staffPlural?.toLowerCase() || 'providers'} available`}
                      description={`Switch to By ${terms.serviceSingular || 'Service'} to browse available options.`}
                    />
                  ) : (
                    <div className={wizard.cardGrid}>
                      {branchStaffList.map((st) => {
                        const assignedCount = bookingItems.filter((it) => Number(it.staffId) === Number(st.id)).length;
                        const eligibleCount = services.filter((sv) => isProviderEligibleForService(st, sv.id)).length;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            className={`${wizard.optionCard} ${assignedCount > 0 ? wizard.optionCardSelected : ''}`}
                            onClick={() => setProviderModalState({ open: true, provider: st })}
                          >
                            <MediaFrame src={st.avatar_url} alt={st.display_name} fallbackLabel={st.display_name} variant="avatar" objectPosition="top center" height={138} />
                            <div className={wizard.optionBody}>
                              <div className={common.metaLine}>
                                <span>{eligibleCount} {eligibleCount === 1 ? 'service' : 'services'}</span>
                                {assignedCount > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span style={{ color: 'var(--ub-accent)', fontWeight: 600 }}>{assignedCount} in booking</span>
                                  </>
                                )}
                              </div>
                              <h3 className={wizard.optionTitle}>{st.display_name}</h3>
                              {st.title && <p className={wizard.optionDesc}>{st.title}</p>}
                              {st.bio && <p className={wizard.optionDesc}>{st.bio}</p>}
                              <div style={{ marginTop: 'auto', paddingTop: 8, fontSize: '0.8125rem', fontWeight: 600, color: 'var(--ub-accent)' }}>
                                View services & add →
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : discoveryMode === 'availability' ? (
                <div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', marginBottom: 16 }}>
                    <div className={common.fieldGroup} style={{ maxWidth: 220 }}>
                      <label className={common.label} htmlFor="ub-discover-date">Preferred Date</label>
                      <input
                        id="ub-discover-date"
                        type="date"
                        className={common.input}
                        value={selectedDate}
                        onChange={(e) => selectDateSynced(e.target.value)}
                      />
                    </div>
                  </div>
                  {loadingDiscover ? (
                    <div className={common.skeleton} style={{ height: 140 }} />
                  ) : discoveredOptions.length === 0 ? (
                    <EmptyState title="No open slots found" description="Try a different date or switch back to By Service." />
                  ) : (
                    <div className={wizard.cardGrid}>
                      {discoveredOptions.map((opt, idx) => {
                        const targetId = opt.service?.id ?? opt.serviceId;
                        const svc = services.find((s) => Number(s.id) === Number(targetId));
                        if (!svc) return null;
                        const firstSlot = opt.firstSlot || opt.slots?.[0];
                        const openCount = opt.availableCount ?? opt.slots?.length ?? 0;
                        const alreadyAdded = bookingItems.some((it) => Number(it.service.id) === Number(svc.id));
                        return (
                          <button
                            key={`${targetId}_${idx}`}
                            type="button"
                            className={`${wizard.optionCard} ${alreadyAdded ? wizard.optionCardSelected : ''}`}
                            onClick={() => {
                              const resolvedStaff = firstSlot?.staffId
                                ? branchStaffList.find((p) => Number(p.id) === Number(firstSlot.staffId))
                                : null;
                              const newItem = createNormalizedItem({
                                service: svc,
                                origin: 'availability_first',
                                staffId: firstSlot?.staffId || null,
                                staffPreferenceMode: 'any',
                                staffName: resolvedStaff?.display_name || null,
                                staffTitle: resolvedStaff?.title || '',
                                autoAssigned: Boolean(firstSlot?.staffId),
                                resourceIds: firstSlot?.resourceId ? [firstSlot.resourceId] : [],
                                branchId: selectedBranchId,
                                date: selectedDate,
                                startAt: firstSlot?.startAt || null,
                                endAt: firstSlot?.startAt
                                  ? new Date(new Date(firstSlot.startAt).getTime() + Number(svc.duration_minutes || 30) * 60000).toISOString()
                                  : null,
                                localTime: firstSlot?.localTime || null,
                              });
                              const existingDup = canMultiService ? findDuplicateBookingItem(bookingItems, newItem) : null;
                              if (existingDup) {
                                setConflictQueue({
                                  open: true,
                                  sourceModal: 'availability',
                                  conflicts: [
                                    {
                                      existingItem: existingDup,
                                      incomingItem: newItem,
                                      patch: {
                                        staffId: newItem.staffId,
                                        staffPreferenceMode: newItem.staffPreferenceMode,
                                        staffName: newItem.staffName,
                                        staffTitle: newItem.staffTitle,
                                        resourceIds: newItem.resourceIds,
                                        origin: 'availability_first',
                                        preserveAddons: true,
                                      },
                                    },
                                  ],
                                  pendingNewItems: [],
                                  reassignedCount: 0,
                                  skippedCount: 0,
                                });
                                return;
                              }
                              setBookingItems((prev) => (canMultiService ? [...prev, newItem] : [newItem]));
                              setActiveScheduleUid(newItem.uid);
                              syncItemToBackendCart(newItem);
                              if (canMultiService && bookingItems.length >= 1) {
                                setSchedulingMode('independent');
                              }
                              notify(`Added ${svc.name} (${firstSlot?.localTime || selectedDate}) to your booking.`, 'success');
                              setDiscoveryMode('service');
                            }}
                          >
                            <div className={wizard.optionBody}>
                              <h3 className={wizard.optionTitle}>{svc.name}</h3>
                              <div className={common.metaLine}>
                                <span>{openCount} open slots</span>
                                {firstSlot && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className={common.mono}>Next: {firstSlot.localTime}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                    <h2 className={common.title} style={{ fontSize: '1.25rem', margin: 0 }}>
                      Select {canMultiService ? terms.servicePlural || 'Services' : terms.serviceSingular || 'Service'}
                    </h2>
                  </div>

                  {filteredServices.length === 0 ? (
                    <EmptyState title="No matching options" description="Try another category, clear search, or switch location." />
                  ) : (
                    <div className={wizard.cardGrid}>
                      {filteredServices.map((svc) => {
                        const matchingItems = bookingItems.filter((it) => Number(it.service.id) === Number(svc.id));
                        const selected = matchingItems.length > 0;
                        return (
                          <button
                            key={svc.id}
                            type="button"
                            className={`${wizard.optionCard} ${selected ? wizard.optionCardSelected : ''}`}
                            onClick={() => openServiceDetail(svc, null)}
                          >
                            <MediaFrame src={svc.image_url} alt={svc.name} fallbackLabel={svc.category_name || svc.name} height={140} />
                            <div className={wizard.optionBody}>
                              <div className={common.metaLine}>
                                <span>{svc.category_name || 'Service'}</span>
                                <span aria-hidden="true">·</span>
                                <span>{svc.delivery_type === 'online' ? 'Online' : svc.delivery_type === 'hybrid' ? 'In-person / Online' : 'In-person'}</span>
                                {selected && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span style={{ color: 'var(--ub-accent)', fontWeight: 600 }}>
                                      Selected{matchingItems.length > 1 ? ` ×${matchingItems.length}` : ''}
                                    </span>
                                  </>
                                )}
                              </div>
                              <h3 className={wizard.optionTitle}>{svc.name}</h3>
                              {svc.description && <p className={wizard.optionDesc}>{svc.description}</p>}
                              {selected && canStaff && (
                                <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                                  {matchingItems.map((m) => m.staffName || `Any Available ${staffSingular}`).join(', ')}
                                </div>
                              )}
                              <div className={common.metaLine} style={{ marginTop: 'auto', paddingTop: 8, fontWeight: 600, color: 'var(--ub-text)' }}>
                                <span className={common.mono}>
                                  {svc.effective_price_minor === null && svc.price_minor === null
                                    ? 'Price unavailable'
                                    : Number(svc.effective_price_minor ?? svc.price_minor) === 0
                                    ? 'Free ($0.00)'
                                    : formatMoney(svc.effective_price_minor ?? svc.price_minor, svc.currency)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{formatUnitLabel(svc)}</span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {bookingItems.length > 1 && (
                    <div style={{ marginTop: 22 }}>
                      <div className={common.label} style={{ marginBottom: 8 }}>Multi-Service Scheduling Preference</div>
                      <div className={common.segmented}>
                        {[
                          { id: 'together', label: 'Together (One Visit)' },
                          { id: 'independent', label: 'By Service (Separate Dates/Times)' },
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            className={`${common.segmentBtn} ${schedulingMode === m.id ? common.segmentBtnActive : ''}`}
                            onClick={() => setSchedulingMode(m.id)}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!hasDedicatedVariantStep && primaryService && availableVariants.length > 0 && (
                    <div style={{ marginTop: 22 }}>
                      <div className={common.label} style={{ marginBottom: 8 }}>Select Option / Variant</div>
                      <div className={common.segmented}>
                        {availableVariants.map((v) => {
                          const vKey = v.variantKey || v.variant_key || v.key || v.label;
                          const active = variantKey === vKey;
                          const deltaPrice = Number(v.priceDeltaMinor ?? v.price_delta_minor ?? 0);
                          const deltaLabel =
                            deltaPrice !== 0
                              ? ` (${deltaPrice > 0 ? '+' : ''}${formatMoney(deltaPrice, currency)})`
                              : v.priceMultiplier && v.priceMultiplier !== 1
                              ? ` (×${v.priceMultiplier})`
                              : '';
                          return (
                            <button
                              key={vKey}
                              type="button"
                              className={`${common.segmentBtn} ${active ? common.segmentBtnActive : ''}`}
                              onClick={() => setVariantKey(active ? '' : vKey)}
                            >
                              {v.label}{deltaLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {!hasDedicatedModeStep && serviceModes.length > 1 && (
                    <div style={{ marginTop: 22 }}>
                      <div className={common.label} style={{ marginBottom: 8 }}>Service Mode</div>
                      <div className={common.segmented}>
                        {serviceModes.map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            className={`${common.segmentBtn} ${serviceMode === mode ? common.segmentBtnActive : ''}`}
                            onClick={() => setServiceMode(mode)}
                          >
                            {mode === 'in_branch' ? 'In-Branch' : mode === 'mobile' ? 'Mobile Service' : 'Online'}
                          </button>
                        ))}
                      </div>
                      {serviceMode === 'mobile' && (() => {
                        const zoneCheck = evaluateMobileServiceZone({
                          addressText: serviceAddress,
                          branch: activeBranch,
                          settings,
                        });
                        const handleInlineLocate = async () => {
                          setLocatingAddress(true);
                          setLocationStatus(null);
                          try {
                            const coords = await requestBrowserCoordinates();
                            const geocoderUrl = getConfiguredGeocoderUrl(config);
                            const result = await reverseGeocodeCoordinates(coords, { geocoderUrl });
                            if (result.street) setServiceAddress(result.street);
                            else if (!serviceAddress.trim() && result.formattedAddress) setServiceAddress(result.formattedAddress);
                            if (result.city) setAddressCity(result.city);
                            if (result.postalCode) setAddressPostalCode(result.postalCode);
                            setLocationStatus({
                              tone: result.resolved ? 'success' : 'info',
                              text: `${result.message} (${coords.lat}, ${coords.lng})`,
                            });
                          } catch (err) {
                            setLocationStatus({ tone: 'error', text: err.message });
                          } finally {
                            setLocatingAddress(false);
                          }
                        };
                        return (
                          <div style={{ marginTop: 12, maxWidth: 520, display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                              <label className={common.label} htmlFor="ub-mobile-address" style={{ margin: 0 }}>Service Address</label>
                              <button
                                type="button"
                                className={common.btnSecondary}
                                style={{ minHeight: 30, padding: '3px 10px', fontSize: '0.75rem' }}
                                disabled={locatingAddress}
                                onClick={handleInlineLocate}
                              >
                                {locatingAddress ? 'Detecting Location...' : 'Use My Current Location'}
                              </button>
                            </div>
                            <input
                              id="ub-mobile-address"
                              className={common.input}
                              placeholder="Street address, city, zip/postal code"
                              value={serviceAddress}
                              onChange={(e) => setServiceAddress(e.target.value)}
                            />
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
                              <input
                                className={common.input}
                                placeholder="Apt / Suite (optional)"
                                value={addressApt}
                                onChange={(e) => setAddressApt(e.target.value)}
                              />
                              <input
                                className={common.input}
                                placeholder="Landmark (optional)"
                                value={addressLandmark}
                                onChange={(e) => setAddressLandmark(e.target.value)}
                                onBlur={() => {
                                  const composed = formatCompositeServiceAddress({
                                    street: serviceAddress.split(',')[0] || serviceAddress,
                                    apartment: addressApt,
                                    city: addressCity,
                                    postalCode: addressPostalCode,
                                    landmark: addressLandmark,
                                  });
                                  if (composed && (addressApt || addressCity || addressPostalCode || addressLandmark)) {
                                    setServiceAddress(composed);
                                  }
                                }}
                              />
                            </div>
                            {locationStatus && (
                              <div style={{ fontSize: '0.75rem', color: locationStatus.tone === 'error' ? 'var(--ub-danger)' : locationStatus.tone === 'success' ? 'var(--ub-success)' : 'var(--ub-text-muted)' }}>
                                {locationStatus.text}
                              </div>
                            )}
                            <div style={{ fontSize: '0.75rem', color: zoneCheck.status === 'outside_zone' ? 'var(--ub-warning)' : 'var(--ub-text-muted)' }}>
                              {zoneCheck.label}
                              {zoneCheck.feeMinor > 0 ? ` (${formatMoney(zoneCheck.feeMinor, currency)})` : ''}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Step: Resource */}
          {currentStep.id === 'resource' && primaryItem && (
            <div>
              <h2 className={common.title} style={{ fontSize: '1.25rem', marginBottom: 16 }}>
                Select {terms.resourceSingular || 'Space / Resource'}
              </h2>
              <div className={wizard.cardGrid}>
                <button
                  type="button"
                  className={`${wizard.optionCard} ${!primaryItem.resourceIds?.length ? wizard.optionCardSelected : ''}`}
                  onClick={() =>
                    setBookingItems((prev) =>
                      prev.map((it) => (it.uid === primaryItem.uid ? { ...it, resourceIds: [] } : it))
                    )
                  }
                >
                  <div className={wizard.optionBody}>
                    <h4 className={wizard.optionTitle}>Automatic Assignment</h4>
                    <p className={wizard.optionDesc}>Reserve the best available matching space.</p>
                  </div>
                </button>
                {resources.map((res) => {
                  const selected = primaryItem.resourceIds?.includes(Number(res.id));
                  return (
                    <button
                      key={res.id}
                      type="button"
                      className={`${wizard.optionCard} ${selected ? wizard.optionCardSelected : ''}`}
                      onClick={() =>
                        setBookingItems((prev) =>
                          prev.map((it) => (it.uid === primaryItem.uid ? { ...it, resourceIds: [Number(res.id)] } : it))
                        )
                      }
                    >
                      <div className={wizard.optionBody}>
                        <h4 className={wizard.optionTitle}>{res.name}</h4>
                        <div className={common.metaLine}>
                          <span>{res.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{res.sharing_mode}</span>
                          <span aria-hidden="true">·</span>
                          <span>Cap {res.capacity}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step: Schedule (Supports Together sequential AND By Service / Multi-Day per-item calendar!) */}
          {currentStep.id === 'schedule' && (
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <h2 className={common.title} style={{ fontSize: '1.25rem', margin: 0 }}>
                  {isGroupFlow ? 'Select Group Class Session' : isOvernightFlow ? 'Select Check-in & Check-out Dates' : 'Choose Date & Available Time'}
                </h2>

                {!isGroupFlow && !isOvernightFlow && bookingItems.length > 1 && (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <div className={common.segmented}>
                      {[
                        { id: 'together', label: 'Together' },
                        { id: 'independent', label: 'By Service' },
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className={`${common.segmentBtn} ${schedulingMode === m.id ? common.segmentBtnActive : ''}`}
                          onClick={() => setSchedulingMode(m.id)}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                      {schedulingMode === 'together'
                        ? 'All services scheduled back-to-back in one visit.'
                        : 'Choose a separate date and time for each service.'}
                    </span>
                  </div>
                )}
              </div>

              {isGroupFlow ? (
                groupSessions.length === 0 ? (
                  <EmptyState title="No upcoming sessions scheduled" description="Check back soon or select another service." />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div className={common.fieldGroup} style={{ maxWidth: 180 }}>
                      <label className={common.label} htmlFor="ub-seats">Participants</label>
                      <input
                        id="ub-seats"
                        type="number"
                        min={1}
                        max={primaryService.max_capacity || 10}
                        className={common.input}
                        value={participantCount}
                        onChange={(e) => setParticipantCount(Math.max(1, Number(e.target.value)))}
                      />
                    </div>
                    {groupSessions.map((gs) => {
                      const selected = selectedGroupSession?.id === gs.id;
                      const full = gs.remaining_seats < participantCount;
                      return (
                        <button
                          key={gs.id}
                          type="button"
                          disabled={full}
                          className={`${wizard.optionCard} ${selected ? wizard.optionCardSelected : ''}`}
                          onClick={() => setSelectedGroupSession(gs)}
                        >
                          <div className={wizard.optionBody} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                              <h4 className={wizard.optionTitle}>{gs.title}</h4>
                              <div className={common.metaLine}>
                                <span>{formatDateTime(gs.start_at, activeBranch?.timezone)}</span>
                                <span aria-hidden="true">·</span>
                                <span className={common.tabular}>{gs.remaining_seats} seats remaining</span>
                              </div>
                            </div>
                            <span className={common.mono}>{formatMoney(gs.price_minor ?? primaryService.price_minor, currency)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : isOvernightFlow ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  <div className={wizard.formGrid} style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                    <div className={common.fieldGroup}>
                      <label className={common.label} htmlFor="ub-checkin">
                        {activePresetKey === 'car-vehicle-rental' || activePresetKey === 'equipment-rental' ? 'Pickup Date' : 'Check-in Date'}
                      </label>
                      <input
                        id="ub-checkin"
                        type="date"
                        className={common.input}
                        value={checkinDate}
                        onChange={(e) => {
                          const nextIn = e.target.value;
                          setCheckinDate(nextIn);
                          if (nextIn && (!checkoutDate || checkoutDate <= nextIn)) {
                            const d = new Date(`${nextIn}T00:00:00Z`);
                            d.setUTCDate(d.getUTCDate() + 1);
                            setCheckoutDate(d.toISOString().slice(0, 10));
                          }
                        }}
                      />
                    </div>
                    <div className={common.fieldGroup}>
                      <label className={common.label} htmlFor="ub-checkout">
                        {activePresetKey === 'car-vehicle-rental' || activePresetKey === 'equipment-rental' ? 'Return Date' : 'Check-out Date'}
                      </label>
                      <input
                        id="ub-checkout"
                        type="date"
                        className={common.input}
                        min={checkinDate || undefined}
                        value={checkoutDate}
                        onChange={(e) => setCheckoutDate(e.target.value)}
                      />
                    </div>
                    {isRentalPreset && (
                      <>
                        <div className={common.fieldGroup}>
                          <label className={common.label} htmlFor="ub-pickup-time">Pickup Time</label>
                          <input
                            id="ub-pickup-time"
                            type="time"
                            className={common.input}
                            value={pickupTime}
                            onChange={(e) => setPickupTime(e.target.value)}
                          />
                        </div>
                        <div className={common.fieldGroup}>
                          <label className={common.label} htmlFor="ub-return-time">Return Time</label>
                          <input
                            id="ub-return-time"
                            type="time"
                            className={common.input}
                            value={returnTime}
                            onChange={(e) => setReturnTime(e.target.value)}
                          />
                        </div>
                      </>
                    )}
                    {isHotelNightPreset && (
                      <>
                        <div className={common.fieldGroup}>
                          <label className={common.label} htmlFor="ub-hotel-adults">Adults</label>
                          <input
                            id="ub-hotel-adults"
                            type="number"
                            min={1}
                            max={12}
                            className={common.input}
                            value={hotelAdults}
                            onChange={(e) => setHotelAdults(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                          />
                        </div>
                        <div className={common.fieldGroup}>
                          <label className={common.label} htmlFor="ub-hotel-children">Children</label>
                          <input
                            id="ub-hotel-children"
                            type="number"
                            min={0}
                            max={10}
                            className={common.input}
                            value={hotelChildren}
                            onChange={(e) => setHotelChildren(Math.max(0, Math.min(10, Number(e.target.value) || 0)))}
                          />
                        </div>
                        <div className={common.fieldGroup}>
                          <label className={common.label} htmlFor="ub-hotel-rooms">Rooms</label>
                          <input
                            id="ub-hotel-rooms"
                            type="number"
                            min={1}
                            max={8}
                            className={common.input}
                            value={hotelRoomsCount}
                            onChange={(e) => setHotelRoomsCount(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 'var(--ub-radius-md)', background: 'var(--ub-surface-subtle)' }}>
                    <div style={{ fontSize: '0.875rem' }}>
                      <strong>{stayNightsCount}</strong> {isRentalPreset ? 'day(s)' : 'night(s)'}
                      {isRentalPreset ? ` · ${pickupTime} → ${returnTime}` : ''}
                      {isHotelNightPreset && (
                        <>
                          {' · '}{hotelAdults} adult{hotelAdults !== 1 ? 's' : ''}
                          {hotelChildren > 0 ? `, ${hotelChildren} child${hotelChildren !== 1 ? 'ren' : ''}` : ''}
                          {' · '}{hotelRoomsCount} room{hotelRoomsCount !== 1 ? 's' : ''}
                        </>
                      )}
                      {activeBranch ? ` · ${activeBranch.name}` : ''}
                    </div>
                    <button
                      type="button"
                      className={common.btnPrimary}
                      style={{ minHeight: 36, padding: '0 14px', fontSize: '0.8125rem' }}
                      onClick={() => {
                        if (!checkinDate || !checkoutDate || stayNightsCount < 1) {
                          notify(
                            isRentalPreset
                              ? 'Return date must be at least 1 day after pickup date.'
                              : 'Check-out date must be at least 1 night after check-in.',
                            'error'
                          );
                          return;
                        }
                        setOvernightSearchVersion((v) => v + 1);
                        const roomStepIdx = steps.findIndex((s) => s.id === 'service');
                        if (roomStepIdx >= 0) {
                          setStepIdx(roomStepIdx);
                        }
                      }}
                    >
                      Search Available {isHotelNightPreset ? 'Rooms' : (terms.resourcePlural || (activePresetKey === 'car-vehicle-rental' ? 'Vehicles' : 'Items'))}
                    </button>
                  </div>

                  {hotelInvalidNotice && (
                    <div style={{ padding: '10px 14px', borderRadius: 'var(--ub-radius-md)', border: '1px solid rgba(217,119,6,0.4)', background: 'rgba(217,119,6,0.08)', color: '#92400e', fontSize: '0.8125rem' }}>
                      <strong>Selection updated:</strong> {hotelInvalidNotice}
                    </div>
                  )}

                  {primaryService && overnightInfo && !overnightInfo.available && (
                    <div style={{ padding: 12, borderRadius: 'var(--ub-radius-md)', background: 'rgba(220,38,38,0.08)', color: 'var(--ub-danger)', fontSize: '0.8125rem' }}>
                      <strong>{primaryService.name}:</strong> {overnightInfo.reason || 'Unavailable for selected dates.'}
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  {/* Selectable per-service schedule cards in By Service / Multi-Day mode */}
                  {bookingItems.length > 1 && schedulingMode !== 'together' && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 18 }}>
                      {bookingItems.map((it) => {
                        const isActive = activeScheduleItem?.uid === it.uid;
                        const statusLabel =
                          it.availabilityStatus === 'unavailable'
                            ? 'Unavailable'
                            : it.availabilityStatus === 'auto_assigned'
                            ? 'Auto Assigned'
                            : it.startAt
                            ? 'Scheduled'
                            : 'Needs time';
                        const statusColor =
                          it.availabilityStatus === 'unavailable'
                            ? 'var(--ub-danger)'
                            : it.startAt
                            ? 'var(--ub-success)'
                            : 'var(--ub-warning)';

                        return (
                          <button
                            key={it.uid}
                            type="button"
                            onClick={() => {
                              setActiveScheduleUid(it.uid);
                              if (it.date) selectDateSynced(it.date);
                            }}
                            style={{
                              textAlign: 'left',
                              padding: '10px 14px',
                              borderRadius: 'var(--ub-radius-md)',
                              border: `1px solid ${isActive ? 'var(--ub-accent)' : 'var(--ub-border)'}`,
                              background: isActive ? 'var(--ub-accent-soft)' : 'var(--ub-surface)',
                              cursor: 'pointer',
                              minWidth: 190,
                            }}
                          >
                            <div style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--ub-text)' }}>{it.service.name}</div>
                            <div className={common.metaLine} style={{ marginTop: 2 }}>
                              {canStaff && (
                                <>
                                  <span>{it.staffName || `Any Available`}</span>
                                  <span aria-hidden="true">·</span>
                                </>
                              )}
                              <span style={{ color: statusColor, fontWeight: 600 }}>{statusLabel}</span>
                            </div>
                            {it.date && it.localTime && (
                              <div className={common.mono} style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)', marginTop: 2 }}>
                                {it.date} · {it.localTime}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activeScheduleItem && schedulingMode !== 'together' && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12, padding: '10px 14px', background: 'var(--ub-surface-subtle)', borderRadius: 'var(--ub-radius-sm)' }}>
                      <div style={{ fontSize: '0.875rem' }}>
                        Scheduling: <strong>{activeScheduleItem.service.name}</strong>
                        {canStaff && (
                          <span style={{ color: 'var(--ub-text-muted)' }}>
                            {' '}· {activeScheduleItem.staffName || `Any Available ${staffSingular}`}
                          </span>
                        )}
                      </div>
                      {canStaff && (
                        <button
                          type="button"
                          className={common.btnGhost}
                          style={{ minHeight: 30, padding: '4px 8px', fontSize: '0.8125rem', color: 'var(--ub-accent)' }}
                          onClick={() =>
                            setProviderPickerState({
                              open: true,
                              targetType: 'active',
                              draftId: null,
                              itemUid: activeScheduleItem.uid,
                              service: activeScheduleItem.service,
                              staffId: activeScheduleItem.staffId,
                              staffPreferenceMode: activeScheduleItem.staffPreferenceMode,
                            })
                          }
                        >
                          Change {staffSingular.toLowerCase()}
                        </button>
                      )}
                    </div>
                  )}

                  {canRecurring && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', cursor: 'pointer' }}>
                        <input type="checkbox" checked={isRecurring} onChange={(e) => setIsRecurring(e.target.checked)} />
                        Repeat appointment
                      </label>
                      {isRecurring && (
                        <>
                          <select className={common.select} style={{ width: 130 }} value={recurrenceFreq} onChange={(e) => setRecurrenceFreq(e.target.value)}>
                            <option value="daily">Daily</option>
                            <option value="weekly">Weekly</option>
                            <option value="weekdays">Weekdays</option>
                            <option value="monthly">Monthly</option>
                          </select>
                          <input
                            type="number"
                            min={2}
                            max={24}
                            className={common.input}
                            style={{ width: 84 }}
                            value={recurrenceCount}
                            onChange={(e) => setRecurrenceCount(Math.max(2, Math.min(24, Number(e.target.value))))}
                            aria-label="Number of occurrences"
                          />
                        </>
                      )}
                    </div>
                  )}

                  <AvailabilityCalendar
                    visibleMonth={visibleMonth}
                    onMonthChange={setVisibleMonth}
                    calendarData={calendarData}
                    loadingCalendar={loadingCalendar}
                    selectedDate={targetSlotDate}
                    onSelectDate={(nextDate) => {
                      setSelectedDate(nextDate);
                      setVisibleMonth(nextDate.slice(0, 7));
                      if (schedulingMode === 'together') {
                        setSelectedTogetherSlot(null);
                      } else if (activeScheduleItem) {
                        setBookingItems((prev) =>
                          prev.map((it) =>
                            it.uid === activeScheduleItem.uid
                              ? { ...it, date: nextDate, startAt: null, endAt: null, localTime: null, availabilityStatus: 'needs_time' }
                              : it
                          )
                        );
                      }
                    }}
                    slots={slots}
                    loadingSlots={loadingSlots}
                    selectedStartAt={
                      schedulingMode === 'together'
                        ? selectedTogetherSlot?.startAt || null
                        : activeScheduleItem?.startAt || null
                    }
                    onSelectSlot={handleSelectSlot}
                    holdPending={holdPending}
                    isTogetherMode={schedulingMode === 'together' && bookingItems.length > 1}
                    durationMinutes={
                      schedulingMode === 'together'
                        ? bookingItems.reduce((sum, it) => sum + computeItemDuration(it), 0)
                        : computeItemDuration(targetSlotItem || primaryItem)
                    }
                    emptySlotContent={
                      <div>
                        <EmptyState
                          title={availabilityDiagnosis?.summary || 'No open slots on this date'}
                          description={
                            availabilityDiagnosis?.reasons?.length
                              ? availabilityDiagnosis.reasons.map((r) => r.message || r).join(' · ')
                              : 'Choose another date, switch provider, or join the waiting list.'
                          }
                          actionLabel={features['waiting-list'] ? 'Join Waiting List' : undefined}
                          onAction={features['waiting-list'] ? () => setWaitlistOpen(true) : undefined}
                        />
                        <div style={{ marginTop: 12, padding: 14, border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-md)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                          <div style={{ fontSize: '0.8125rem', fontWeight: 600 }}>Recovery Options</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            {bookingItems.length > 1 && schedulingMode === 'together' && (
                              <button
                                type="button"
                                className={common.btnSecondary}
                                onClick={() => setSchedulingMode('independent')}
                              >
                                Try By Service Scheduling
                              </button>
                            )}
                            {canStaff && targetSlotItem?.staffPreferenceMode === 'manual' && (
                              <button
                                type="button"
                                className={common.btnSecondary}
                                onClick={() => {
                                  setBookingItems((prev) =>
                                    prev.map((it) =>
                                      it.uid === targetSlotItem.uid
                                        ? { ...it, staffId: null, staffPreferenceMode: 'any', staffName: null, staffTitle: '', autoAssigned: false }
                                        : it
                                    )
                                  );
                                  notify(`Switched ${targetSlotItem.service.name} to Any Available ${staffSingular}.`, 'success');
                                }}
                              >
                                Use Any Available {staffSingular}
                              </button>
                            )}
                            {canStaff && targetSlotItem && (
                              <button
                                type="button"
                                className={common.btnSecondary}
                                onClick={() =>
                                  setProviderPickerState({
                                    open: true,
                                    targetType: 'active',
                                    draftId: null,
                                    itemUid: targetSlotItem.uid,
                                    service: targetSlotItem.service,
                                    staffId: targetSlotItem.staffId,
                                    staffPreferenceMode: targetSlotItem.staffPreferenceMode,
                                  })
                                }
                              >
                                Choose another {staffSingular.toLowerCase()}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    }
                  />

                  {waitlistOpen && (
                    <div style={{ marginTop: 16, padding: 16, border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-md)' }}>
                      <h4 style={{ margin: '0 0 10px' }}>Join Waiting List for {targetSlotDate}</h4>
                      <div className={wizard.formGrid}>
                        <input
                          className={common.input}
                          placeholder="First name"
                          value={customerValues.firstName}
                          onChange={(e) => setCustomerValues((p) => ({ ...p, firstName: e.target.value }))}
                        />
                        <input
                          className={common.input}
                          placeholder="Email address"
                          value={customerValues.email}
                          onChange={(e) => setCustomerValues((p) => ({ ...p, email: e.target.value }))}
                        />
                      </div>
                      <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                        <button type="button" className={common.btnPrimary} onClick={handleJoinWaitlist}>
                          Join Waitlist
                        </button>
                        <button type="button" className={common.btnGhost} onClick={() => setWaitlistOpen(false)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Step: Customer / Guest Info */}
          {currentStep.id === 'customer' && (
            <div>
              <h2 className={common.title} style={{ fontSize: '1.25rem', marginBottom: 16 }}>
                {isHotelNightPreset ? 'Guest Information' : 'Customer Information'}
              </h2>
              {isHotelNightPreset && (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 14px',
                    marginBottom: 16,
                    borderRadius: 'var(--ub-radius-md)',
                    border: '1px solid var(--ub-border)',
                    background: 'var(--ub-surface-subtle)',
                    fontSize: '0.8125rem',
                  }}
                >
                  <div>
                    <strong>Stay &amp; Occupancy:</strong>{' '}
                    {checkinDate} → {checkoutDate} ({stayNightsCount} night{stayNightsCount !== 1 ? 's' : ''}) ·{' '}
                    {hotelAdults} adult{hotelAdults !== 1 ? 's' : ''}
                    {hotelChildren > 0 ? `, ${hotelChildren} child${hotelChildren !== 1 ? 'ren' : ''}` : ''} ·{' '}
                    {hotelRoomsCount} room{hotelRoomsCount !== 1 ? 's' : ''}
                  </div>
                  <button
                    type="button"
                    className={common.btnGhost}
                    style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.75rem', color: 'var(--ub-accent)' }}
                    onClick={() => {
                      const schedIdx = steps.findIndex((s) => s.id === 'schedule');
                      if (schedIdx >= 0) setStepIdx(schedIdx);
                    }}
                  >
                    Edit
                  </button>
                </div>
              )}
              <div className={wizard.formGrid}>
                {(config?.customerFields || settings.customerFields || [])
                  .filter((f) => f.enabled)
                  .filter((f) =>
                    isHotelNightPreset
                      ? !['adultsCount', 'childrenCount', 'participantCount', 'notes'].includes(f.key)
                      : true
                  )
                  .sort((a, b) => (a.order || 0) - (b.order || 0))
                  .map((field) => {
                    const fullSpan = field.type === 'textarea' || field.type === 'checkbox';
                    const err = formErrors[field.key];
                    return (
                      <div key={field.key} className={common.fieldGroup} style={fullSpan ? { gridColumn: '1 / -1' } : undefined}>
                        {field.type === 'checkbox' ? (
                          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.875rem', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(customerValues[field.key])}
                              onChange={(e) => setCustomerValues((p) => ({ ...p, [field.key]: e.target.checked }))}
                            />
                            <span>
                              {field.label}
                              {field.required && <span className={common.requiredMark}>*</span>}
                            </span>
                          </label>
                        ) : (
                          <>
                            <label className={common.label} htmlFor={`ub-field-${field.key}`}>
                              {field.label}
                              {field.required && <span className={common.requiredMark}>*</span>}
                            </label>
                            {field.type === 'textarea' ? (
                              <textarea
                                id={`ub-field-${field.key}`}
                                className={common.textarea}
                                value={customerValues[field.key] || ''}
                                onChange={(e) => setCustomerValues((p) => ({ ...p, [field.key]: e.target.value }))}
                              />
                            ) : field.type === 'select' ? (
                              <select
                                id={`ub-field-${field.key}`}
                                className={common.select}
                                value={customerValues[field.key] || ''}
                                onChange={(e) => setCustomerValues((p) => ({ ...p, [field.key]: e.target.value }))}
                              >
                                <option value="">Select...</option>
                                {(field.options || []).map((opt) => (
                                  <option key={opt} value={opt}>{opt}</option>
                                ))}
                              </select>
                            ) : (
                              <input
                                id={`ub-field-${field.key}`}
                                type={field.type === 'phone' ? 'tel' : field.type || 'text'}
                                className={common.input}
                                value={customerValues[field.key] || ''}
                                onChange={(e) => setCustomerValues((p) => ({ ...p, [field.key]: e.target.value }))}
                              />
                            )}
                          </>
                        )}
                        {err && <p className={common.errorText}>{err}</p>}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Step: Review & Confirm */}
          {currentStep.id === 'review' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
                <h2 className={common.title} style={{ fontSize: '1.25rem', margin: 0 }}>
                  Review & Confirm
                </h2>
                {businessProfile.policySummary ? (
                  <p style={{ width: '100%', margin: 0, fontSize: '0.84rem', color: 'var(--ub-text-muted)' }}>
                    {businessProfile.policySummary}
                  </p>
                ) : null}
                <div className={common.metaLine}>
                  <span>{bookingItems.length} {bookingItems.length === 1 ? 'item' : 'items'}</span>
                  {canStaff && uniqueProviderCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{uniqueProviderCount} {uniqueProviderCount === 1 ? staffSingular.toLowerCase() : (terms.staffPlural || 'providers').toLowerCase()}</span>
                    </>
                  )}
                  {uniqueResourceCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{uniqueResourceCount} {uniqueResourceCount === 1 ? 'resource' : 'resources'}</span>
                    </>
                  )}
                </div>
              </div>

              {/* Itemized Breakdown */}
              <div style={{ border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-md)', overflow: 'hidden' }}>
                {bookingItems.map((it, idx) => {
                  const line = quote?.lineItems?.[idx];
                  const conflictMsg = reviewConflicts[it.uid];
                  return (
                    <div
                      key={it.uid}
                      style={{
                        padding: '12px 16px',
                        borderBottom: idx < bookingItems.length - 1 ? '1px solid var(--ub-border)' : 'none',
                        background: conflictMsg ? 'var(--ub-surface-subtle)' : 'var(--ub-surface)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                        <div style={{ fontWeight: 600 }}>{it.service.name}</div>
                        <span className={common.mono} style={{ fontWeight: 600 }}>
                          {formatMoney(line?.lineTotalMinor ?? computeItemPrice(it), currency)}
                        </span>
                      </div>
                      <div className={common.metaLine} style={{ marginTop: 4 }}>
                        {isOvernightFlow ? (
                          <>
                            <span>{checkinDate}{isRentalPreset ? ` ${pickupTime}` : ''} → {checkoutDate}{isRentalPreset ? ` ${returnTime}` : ''}</span>
                            <span aria-hidden="true">·</span>
                            <span>{stayNightsCount} {isRentalPreset ? `day${stayNightsCount !== 1 ? 's' : ''}` : `night${stayNightsCount !== 1 ? 's' : ''}`}</span>
                            {isHotelNightPreset && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{hotelRoomsCount} room{hotelRoomsCount !== 1 ? 's' : ''}</span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {hotelAdults} adult{hotelAdults !== 1 ? 's' : ''}
                                  {hotelChildren > 0 ? `, ${hotelChildren} child${hotelChildren !== 1 ? 'ren' : ''}` : ''}
                                </span>
                              </>
                            )}
                            {(line?.variantLabel || it.variantLabel) && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{line?.variantLabel || it.variantLabel}</span>
                              </>
                            )}
                          </>
                        ) : (
                          <>
                            <span>{it.date && it.localTime ? `${it.date} · ${it.localTime}` : 'Unscheduled'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{computeItemDuration(it)} min</span>
                            {canStaff && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {it.staffName || `Any Available ${staffSingular}`}
                                  {it.staffTitle ? ` (${it.staffTitle})` : ''}
                                  {it.autoAssigned ? ' · Auto Assigned' : ''}
                                </span>
                              </>
                            )}
                          </>
                        )}
                      </div>
                      {isOvernightFlow && it.variantConditions && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)', marginTop: 4 }}>
                          {it.variantConditions}
                        </div>
                      )}
                      {isOvernightFlow && Number(line?.extraGuestFeeTotalMinor || 0) > 0 && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)', marginTop: 4 }}>
                          Extra guest charge: {formatMoney(line.extraGuestFeeTotalMinor, currency)}
                        </div>
                      )}
                      {line?.addons?.length > 0 && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)', marginTop: 4 }}>
                          {isHotelNightPreset ? 'Stay Extras: ' : 'Add-ons: '}
                          {line.addons.map((a) => a.name).join(', ')}
                        </div>
                      )}
                      {conflictMsg && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--ub-danger)', marginTop: 6 }}>
                          {conflictMsg}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {features['booking-discounts'] && (
                <div>
                  <label className={common.label} htmlFor="ub-coupon">Promo / Coupon Code</label>
                  <div style={{ display: 'flex', gap: 10, marginTop: 6, maxWidth: 420, flexWrap: 'wrap' }}>
                    <input
                      id="ub-coupon"
                      className={common.input}
                      placeholder="Enter promo code"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value)}
                      style={{ flex: 1, minWidth: 160 }}
                    />
                    <button type="button" className={common.btnSecondary} onClick={handleApplyCoupon}>
                      Apply
                    </button>
                    {appliedCouponCode && (
                      <button
                        type="button"
                        className={common.btnGhost}
                        style={{ color: 'var(--ub-danger)' }}
                        onClick={() => {
                          setCouponCode('');
                          setAppliedCouponCode('');
                          notify('Promo code removed.', 'success');
                        }}
                      >
                        Remove ({appliedCouponCode})
                      </button>
                    )}
                  </div>
                </div>
              )}

              {canPackages && myPackages.length > 0 && (
                <div className={common.fieldGroup} style={{ maxWidth: 380 }}>
                  <label className={common.label} htmlFor="ub-pkg">Redeem Package Credit (Optional)</label>
                  <select id="ub-pkg" className={common.select} value={selectedPackageId} onChange={(e) => setSelectedPackageId(e.target.value)}>
                    <option value="">Pay standard price</option>
                    {myPackages
                      .filter((p) => p.remaining_credits > 0 && p.status === 'active')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.package_name} ({p.remaining_credits} credits left)
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {features['payment-integration'] !== false && (
                <div>
                  <div className={common.label} style={{ marginBottom: 8 }}>Payment Method</div>
                  <div className={common.segmented}>
                    {[
                      ...(allowPayAtLocation ? [{ id: 'pay_at_location', label: 'Cash / Pay at Location' }] : []),
                      { id: 'card_online', label: 'Card / Online Payment' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`${common.segmentBtn} ${effectivePaymentMode === opt.id ? common.segmentBtnActive : ''}`}
                        onClick={() => setPaymentMode(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {effectivePaymentMode === 'card_online' && !config?.integrations?.paymentConfigured && (
                    <div style={{ marginTop: 8, fontSize: '0.8125rem', color: '#92400e', padding: '10px 12px', border: '1px solid rgba(217,119,6,0.35)', borderRadius: 6, background: 'rgba(217,119,6,0.07)' }}>
                      Live online card payments are not yet connected to the Payment Module. Please choose Cash / Pay at Location if permitted to confirm without an online charge.
                    </div>
                  )}
                </div>
              )}

              <div style={{ padding: 14, background: 'var(--ub-surface-subtle)', borderRadius: 'var(--ub-radius-md)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>{isHotelNightPreset ? 'Guest' : 'Customer'}</div>
                  <div style={{ fontSize: '0.875rem', color: 'var(--ub-text-muted)' }}>
                    {customerValues.firstName} {customerValues.lastName} · {customerValues.email}
                    {customerValues.phone ? ` · ${customerValues.phone}` : ''}
                  </div>
                </div>
                {isHotelNightPreset && (
                  <button
                    type="button"
                    className={common.btnGhost}
                    style={{ minHeight: 24, padding: '2px 6px', fontSize: '0.75rem', color: 'var(--ub-accent)' }}
                    onClick={() => {
                      const custIdx = steps.findIndex((s) => s.id === 'customer');
                      if (custIdx >= 0) setStepIdx(custIdx);
                    }}
                  >
                    Edit
                  </button>
                )}
              </div>

              {quote && (
                <div style={{ border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-md)', padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className={wizard.summaryRow} style={{ paddingTop: 0 }}>
                    <span style={{ fontWeight: 600 }}>Total Booking Amount</span>
                    <span className={common.mono} style={{ fontWeight: 700 }}>{formatMoney(quote.totalMinor, quote.currency)}</span>
                  </div>
                  {depositRequired ? (
                    <>
                      <div className={wizard.summaryRow}>
                        <span style={{ color: 'var(--ub-text)' }}>Deposit Due Now</span>
                        <span className={common.mono}>{formatMoney(quote.depositDueMinor, quote.currency)}</span>
                      </div>
                      <div className={wizard.summaryRow} style={{ borderBottom: 'none', paddingBottom: 0 }}>
                        <span style={{ color: 'var(--ub-text-muted)' }}>Remaining Balance (Payable at Location)</span>
                        <span className={common.mono}>{formatMoney(Math.max(0, Number(quote.totalMinor || 0) - Number(quote.depositDueMinor || 0)), quote.currency)}</span>
                      </div>
                    </>
                  ) : (
                    <div className={wizard.summaryRow} style={{ borderBottom: 'none', paddingBottom: 0 }}>
                      <span style={{ color: 'var(--ub-text-muted)' }}>Amount Due Now</span>
                      <span className={common.mono}>{formatMoney(amountDueNowMinor, quote.currency)}</span>
                    </div>
                  )}
                </div>
              )}

              <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-subtle)', padding: '10px 14px', border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-sm)' }}>
                <strong style={{ color: 'var(--ub-text)' }}>Cancellation Policy:</strong>{' '}
                {defaultPolicy?.cancellation_deadline_hours != null
                  ? `Free cancellation or reschedule up to ${defaultPolicy.cancellation_deadline_hours} hours before your scheduled time.`
                  : 'Standard policy applies. Please notify us in advance if your plans change.'}
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          <div className={wizard.wizardFooter}>
            <button
              type="button"
              className={common.btnSecondary}
              disabled={stepIdx === 0 || submitting}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            >
              Back
            </button>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {canCart && bookingItems.length > 0 && currentStep.id === 'review' && (
                <button type="button" className={common.btnSecondary} disabled={submitting} onClick={handleSaveToDraftCart}>
                  Add to Cart
                </button>
              )}
              {currentStep.id === 'review' ? (
                <button
                  type="button"
                  className={common.btnPrimary}
                  disabled={submitting || (effectivePaymentMode === 'card_online' && !config?.integrations?.paymentConfigured)}
                  onClick={handleConfirmBooking}
                >
                  {submitting
                    ? 'Submitting...'
                    : requiresApprovalFlow
                    ? 'Submit Booking Request'
                    : depositRequired && effectivePaymentMode === 'card_online'
                    ? 'Pay Deposit & Confirm'
                    : effectivePaymentMode === 'card_online'
                    ? 'Continue to Payment'
                    : 'Confirm Booking'}
                </button>
              ) : (
                <button type="button" className={common.btnPrimary} onClick={handleNext}>
                  Continue
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Live Shared Booking / Stay Summary Sidebar */}
        <aside className={wizard.summaryPane} aria-label={isHotelNightPreset ? 'Stay summary' : 'Booking summary'}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 className={common.title} style={{ fontSize: '1.0625rem', margin: 0 }}>
              {isHotelNightPreset ? 'Stay Summary' : canMultiService ? 'Shared Booking' : `${terms.bookingSingular || 'Booking'} Summary`}
            </h3>
            {bookingItems.length > 0 && (
              <button
                type="button"
                className={common.btnGhost}
                style={{ padding: '4px 8px', fontSize: '0.75rem', color: 'var(--ub-danger)' }}
                onClick={() => setClearConfirmOpen(true)}
              >
                Clear
              </button>
            )}
          </div>

          {activeHold && holdSecondsLeft !== null && holdSecondsLeft > 0 && bookingItems.some((it) => it.startAt) && (
            <div className={wizard.holdBanner}>
              <span>Slot temporarily held</span>
              <span className={common.mono}>
                {Math.floor(holdSecondsLeft / 60)}:{String(holdSecondsLeft % 60).padStart(2, '0')}
              </span>
            </div>
          )}

          {activeBranch && (
            <div className={wizard.summaryRow}>
              <span style={{ color: 'var(--ub-text-muted)' }}>{isHotelNightPreset ? 'Property' : (terms.branchSingular || 'Location')}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 600 }}>{activeBranch.name}</span>
                {isHotelNightPreset && steps.some((s) => s.id === 'branch') && (
                  <button
                    type="button"
                    className={common.btnGhost}
                    style={{ minHeight: 20, padding: '0 4px', fontSize: '0.7rem', color: 'var(--ub-accent)' }}
                    onClick={() => {
                      const idx = steps.findIndex((s) => s.id === 'branch');
                      if (idx >= 0) setStepIdx(idx);
                    }}
                  >
                    Edit
                  </button>
                )}
              </span>
            </div>
          )}

          {isOvernightFlow && (
            <>
              <div className={wizard.summaryRow}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Check-in</span>
                <span className={common.mono}>{checkinDate || '—'}</span>
              </div>
              <div className={wizard.summaryRow}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Check-out</span>
                <span className={common.mono}>{checkoutDate || '—'}</span>
              </div>
              <div className={wizard.summaryRow}>
                <span style={{ color: 'var(--ub-text-muted)' }}>Length of Stay</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontWeight: 600 }}>{stayNightsCount} night{stayNightsCount !== 1 ? 's' : ''}</span>
                  <button
                    type="button"
                    className={common.btnGhost}
                    style={{ minHeight: 20, padding: '0 4px', fontSize: '0.7rem', color: 'var(--ub-accent)' }}
                    onClick={() => {
                      const idx = steps.findIndex((s) => s.id === 'schedule');
                      if (idx >= 0) setStepIdx(idx);
                    }}
                  >
                    Edit
                  </button>
                </span>
              </div>
              {isHotelNightPreset && (
                <div className={wizard.summaryRow}>
                  <span style={{ color: 'var(--ub-text-muted)' }}>Guests &amp; Rooms</span>
                  <span>
                    {hotelAdults} adult{hotelAdults !== 1 ? 's' : ''}
                    {hotelChildren > 0 ? `, ${hotelChildren} child${hotelChildren !== 1 ? 'ren' : ''}` : ''} · {hotelRoomsCount} rm
                  </span>
                </div>
              )}
            </>
          )}

          {bookingItems.length === 0 ? (
            <p style={{ fontSize: '0.875rem', color: 'var(--ub-text-muted)', margin: '12px 0 0' }}>
              {isOvernightFlow
                ? (isRentalPreset
                    ? `Choose your dates and select an available ${rentalUnitSingular} to continue.`
                    : 'Choose your dates and select an available room type to continue.')
                : `Select a ${terms.serviceSingular?.toLowerCase() || 'service'}${canStaff ? ` or ${staffSingular.toLowerCase()}` : ''} to build your ${terms.bookingSingular?.toLowerCase() || 'booking'}.`}
            </p>
          ) : (
            <div>
              {bookingItems.map((it, idx) => {
                const line = quote?.lineItems?.[idx];
                return (
                  <div key={it.uid} className={wizard.summaryRow} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
                      <div style={{ fontWeight: 600 }}>{it.service.name}</div>
                      <span className={common.mono}>
                        {formatMoney(line?.lineTotalMinor ?? computeItemPrice(it), currency)}
                      </span>
                    </div>
                    <div className={common.metaLine}>
                      {isOvernightFlow ? (
                        <>
                          <span>{stayNightsCount} {isRentalPreset ? `day${stayNightsCount !== 1 ? 's' : ''}` : `night${stayNightsCount !== 1 ? 's' : ''}`}{isHotelNightPreset && hotelRoomsCount > 1 ? ` × ${hotelRoomsCount} rooms` : ''}</span>
                          {(line?.variantLabel || it.variantLabel) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{line?.variantLabel || it.variantLabel}</span>
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          <span>{computeItemDuration(it)} min</span>
                          {canStaff && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {it.staffName || `Any ${staffSingular}`}
                                {it.autoAssigned ? ' (Auto)' : ''}
                              </span>
                            </>
                          )}
                        </>
                      )}
                    </div>
                    {isOvernightFlow && !isRentalPreset && Number(line?.extraGuestFeeTotalMinor || 0) > 0 && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
                        Extra guest charge: {formatMoney(line.extraGuestFeeTotalMinor, currency)}
                      </div>
                    )}
                    <div className={common.metaLine}>
                      <span>
                        {isOvernightFlow
                          ? `${checkinDate}${isRentalPreset ? ` ${pickupTime}` : ''} → ${checkoutDate}${isRentalPreset ? ` ${returnTime}` : ''}`
                          : it.date && it.localTime
                          ? `${it.date} · ${it.localTime}`
                          : 'Needs time'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 10, marginTop: 2 }}>
                      {isOvernightPreset ? (
                        <button
                          type="button"
                          className={common.btnGhost}
                          style={{ minHeight: 24, padding: '2px 0', fontSize: '0.75rem', color: 'var(--ub-accent)' }}
                          onClick={() => {
                            const roomIdx = steps.findIndex((s) => s.id === 'service');
                            if (roomIdx >= 0) setStepIdx(roomIdx);
                          }}
                        >
                          {isRentalPreset ? rentalEditLabel : 'Edit room'}
                        </button>
                      ) : canStaff ? (
                        <button
                          type="button"
                          className={common.btnGhost}
                          style={{ minHeight: 24, padding: '2px 0', fontSize: '0.75rem', color: 'var(--ub-accent)' }}
                          onClick={() => openServiceDetail(it.service, it.uid)}
                        >
                          Edit
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={common.btnGhost}
                        style={{ minHeight: 24, padding: '2px 0', fontSize: '0.75rem', color: 'var(--ub-danger)' }}
                        onClick={() => handleRemoveBookingItem(it.uid)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}

              {cartValidation && ((cartValidation.conflicts || []).length > 0 || (cartValidation.priceChanges || []).length > 0) && (
                <div className={wizard.alertBox}>
                  {(cartValidation.conflicts || []).map((c, idx) => (
                    <div key={`c_${idx}`} style={{ color: 'var(--ub-danger)', marginBottom: 4 }}>{c.message}</div>
                  ))}
                  {(cartValidation.priceChanges || []).map((p, idx) => (
                    <div key={`p_${idx}`} style={{ marginBottom: 4 }}>
                      Price updated for {p.serviceName}: {formatMoney(p.previousUnitPriceMinor, currency)} → {formatMoney(p.currentUnitPriceMinor, currency)}
                    </div>
                  ))}
                </div>
              )}

              {quote && (
                <>
                  {quote.discountMinor > 0 && (
                    <div className={wizard.summaryRow}>
                      <span style={{ color: 'var(--ub-success)' }}>Discount ({quote.coupon?.code})</span>
                      <span className={common.mono} style={{ color: 'var(--ub-success)' }}>-{formatMoney(quote.discountMinor, quote.currency)}</span>
                    </div>
                  )}
                  {(quote.feeBreakdown || []).map((f, idx) => (
                    <div key={`fee_${idx}`} className={wizard.summaryRow}>
                      <span style={{ color: 'var(--ub-text-muted)' }}>{f.name}</span>
                      <span className={common.mono}>{formatMoney(f.amountMinor, quote.currency)}</span>
                    </div>
                  ))}
                  {(quote.taxBreakdown || []).map((t, idx) => (
                    <div key={`tax_${idx}`} className={wizard.summaryRow}>
                      <span style={{ color: 'var(--ub-text-muted)' }}>
                        {t.name} ({(Number(t.rateBps || 0) / 100).toFixed(2).replace(/\.00$/, '')}%{t.mode === 'inclusive' ? ' incl.' : ''})
                      </span>
                      <span className={common.mono}>{formatMoney(t.amountMinor, quote.currency)}</span>
                    </div>
                  ))}
                  <div className={wizard.summaryTotal}>
                    <span>Total</span>
                    <span className={common.mono}>{formatMoney(quote.totalMinor, quote.currency)}</span>
                  </div>
                  {canDeposits && quote.depositDueMinor > 0 && (
                    <div className={wizard.summaryRow} style={{ paddingTop: 6 }}>
                      <span style={{ color: 'var(--ub-text-muted)' }}>Deposit Due Now</span>
                      <span className={common.mono}>{formatMoney(quote.depositDueMinor, quote.currency)}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Unified Service Detail / Provider Picker Modal */}
      <ServiceDetailModal
        open={serviceModalState.open}
        service={serviceModalState.service}
        existingItem={
          serviceModalState.editingUid
            ? bookingItems.find((it) => it.uid === serviceModalState.editingUid) || null
            : null
        }
        conflictNotice={
          !serviceModalState.editingUid && serviceModalState.service
            ? (() => {
                const match = findDuplicateBookingItem(bookingItems, {
                  service: serviceModalState.service,
                  branchId: selectedBranchId,
                });
                if (!match) return null;
                return canStaff
                  ? `${serviceModalState.service.name} is already in your booking with ${describeProviderLabel(match, staffSingular)}. Saving a different ${staffSingular.toLowerCase()} will ask whether to reassign it.`
                  : `${serviceModalState.service.name} is already in your booking.`;
              })()
            : null
        }
        eligibleProviders={serviceModalProviders}
        resources={serviceModalResources}
        canStaff={canStaff}
        canResource={canResource}
        terms={terms}
        currency={currency}
        formatUnitLabel={formatUnitLabel}
        loadingProviders={loadingServiceModalProviders}
        onClose={() => setServiceModalState({ open: false, service: null, editingUid: null })}
        onConfirm={handleConfirmServiceModal}
      />

      {/* Unified Provider Detail Multi-Service Modal */}
      <ProviderDetailModal
        open={providerModalState.open}
        provider={providerModalState.provider}
        allServices={services}
        existingBookingItems={bookingItems}
        canMultiService={canMultiService}
        terms={terms}
        currency={currency}
        formatUnitLabel={formatUnitLabel}
        onClose={() => setProviderModalState({ open: false, provider: null })}
        onAddServices={handleAddServicesFromProvider}
      />

      {/* Quick Provider Switcher (Schedule recovery / Draft Cart item edit) */}
      <ProviderQuickPickerModal
        open={providerPickerState.open}
        title={`Change ${staffSingular}`}
        service={providerPickerState.service}
        currentStaffId={providerPickerState.staffId}
        currentPreferenceMode={providerPickerState.staffPreferenceMode}
        providers={branchStaffList}
        terms={terms}
        currency={currency}
        onClose={() =>
          setProviderPickerState({
            open: false,
            targetType: 'active',
            draftId: null,
            itemUid: null,
            service: null,
            staffId: null,
            staffPreferenceMode: 'any',
          })
        }
        onSelect={handleQuickProviderPicked}
      />

      {/* Persistent Shared Draft Cart & Review/Confirm Cart Drawer */}
      <DraftCartDrawer
        open={cartOpen}
        draftBookings={draftBookings}
        canStaff={canStaff}
        canDeposits={canDeposits}
        canPackages={canPackages}
        paymentConfigured={Boolean(config?.integrations?.paymentConfigured)}
        paymentPolicy={effectivePaymentPolicy}
        features={features}
        terms={terms}
        currency={currency}
        policy={defaultPolicy}
        customerDefaults={customerValues}
        myPackages={myPackages}
        validating={validatingCart}
        submitting={cartSubmitting}
        onClose={() => setCartOpen(false)}
        onToggleSelect={(draftId) =>
          setDraftBookings((prev) =>
            prev.map((b) => (b.draftId === draftId ? { ...b, selected: b.selected === false } : b))
          )
        }
        onSelectAll={() => setDraftBookings((prev) => prev.map((b) => ({ ...b, selected: true })))}
        onDeselectAll={() => setDraftBookings((prev) => prev.map((b) => ({ ...b, selected: false })))}
        onRemoveBooking={(draftId) => setDraftBookings((prev) => prev.filter((b) => b.draftId !== draftId))}
        onRemoveSelected={() => setDraftBookings((prev) => prev.filter((b) => b.selected === false))}
        onClearCart={() => {
          if (activeHold?.hold_token) api.releaseHold(activeHold.hold_token).catch(() => {});
          setActiveHold(null);
          setHoldSecondsLeft(null);
          setDraftBookings([]);
          setCartValidation(null);
          setCouponCode('');
          setAppliedCouponCode('');
          if (typeof api.clearCart === 'function') api.clearCart(cartToken).catch(() => {});
          notify('Cart cleared.', 'success');
        }}
        onEditBooking={(draftId) => handleEditDraftBooking(draftId, 'service')}
        onEditItem={(draftId, itemUid, section = 'service') =>
          setCartItemEditor({ open: true, draftId, itemUid, focusSection: section })
        }
        onChangeItemProvider={(draftId, itemUid) =>
          setCartItemEditor({ open: true, draftId, itemUid, focusSection: 'provider' })
        }
        onChangeItemTime={(draftId, itemUid) =>
          setCartItemEditor({ open: true, draftId, itemUid, focusSection: 'time' })
        }
        onCheckAvailability={handleCheckCartAvailability}
        onConfirmSelected={handleConfirmSelectedCartBookings}
      />

      {/* In-Place Cart Item Editor Modal (portaled strictly above DraftCartDrawer) */}
      {(() => {
        const editingDraft = cartItemEditor.open
          ? draftBookings.find((b) => b.draftId === cartItemEditor.draftId) || null
          : null;
        const editingItem = editingDraft
          ? (editingDraft.items || []).find((i) => i.uid === cartItemEditor.itemUid) || null
          : null;
        const editingBranch = editingDraft
          ? branches.find((b) => Number(b.id) === Number(editingDraft.branchId)) || activeBranch
          : activeBranch;
        return (
          <CartItemEditorModal
            open={Boolean(cartItemEditor.open && editingDraft && editingItem)}
            draftBooking={editingDraft}
            item={editingItem}
            focusSection={cartItemEditor.focusSection}
            services={services}
            providers={branchStaffList}
            canStaff={canStaff}
            canResource={canResource}
            terms={terms}
            currency={editingDraft?.currency || currency}
            timezone={editingBranch?.timezone || null}
            participantCount={participantCount}
            api={api}
            existingHoldToken={editingItem?.holdToken || editingDraft?.holdToken || activeHold?.hold_token || null}
            onCancel={() => setCartItemEditor({ open: false, draftId: null, itemUid: null, focusSection: null })}
            onSave={handleSaveCartItemEdit}
          />
        );
      })()}

      {/* Clear Shared Booking Confirmation */}
      <ConfirmDialog
        open={clearConfirmOpen}
        tone="danger"
        title="Clear your current booking?"
        message="All selected services and any temporary slot holds in your current Shared Booking will be removed. Saved drafts in your cart will not be affected."
        affectedCount={bookingItems.length}
        confirmLabel="Clear Booking"
        cancelLabel="Keep Booking"
        onConfirm={() => {
          if (activeHold?.hold_token) api.releaseHold(activeHold.hold_token).catch(() => {});
          setActiveHold(null);
          setHoldSecondsLeft(null);
          setBookingItems([]);
          setSelectedTogetherSlot(null);
          setReviewConflicts({});
          setCouponCode('');
          setAppliedCouponCode('');
          setClearConfirmOpen(false);
          notify('Shared booking cleared.', 'success');
        }}
        onCancel={() => setClearConfirmOpen(false)}
      />

      {/* Reassignment / Duplicate-Prevention Confirmation Dialog */}
      {conflictQueue.open && conflictQueue.conflicts[0] && (() => {
        const activeConflict = conflictQueue.conflicts[0];
        const promptCopy = buildReassignmentPromptCopy({
          existingItem: activeConflict.existingItem,
          incomingItem: activeConflict.incomingItem,
          staffSingular,
          canStaff,
        });
        return (
          <ConfirmDialog
            open={true}
            tone={promptCopy.sameProvider ? 'primary' : 'warning'}
            title={promptCopy.title}
            message={promptCopy.message}
            consequences={
              conflictQueue.pendingNewItems.length > 0
                ? `Your other ${conflictQueue.pendingNewItems.length} new ${conflictQueue.pendingNewItems.length === 1 ? 'selection' : 'selections'} will still be added.`
                : null
            }
            cancelLabel={promptCopy.keepLabel}
            confirmLabel={promptCopy.confirmLabel}
            onCancel={() => handleResolveConflict('keep')}
            onConfirm={() => {
              if (promptCopy.sameProvider) {
                const target = activeConflict.existingItem;
                handleResolveConflict('cancel');
                openServiceDetail(target.service, target.uid);
              } else {
                handleResolveConflict('reassign');
              }
            }}
          />
        );
      })()}
    </div>
  );
}
