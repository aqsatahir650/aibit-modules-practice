'use client';

import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Copy, Eye, Plus, Search, X } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import {
  bookingFormatDisplay,
  deliveryMethodDisplay,
  formatMoney,
  pricingUnitDisplay,
  statusDisplay,
} from '../../booking/utils/formatters.js';
import { ActionMenu } from '../../booking/components/ui/ActionMenu.jsx';
import { ConfirmDialog } from '../../booking/components/ui/ConfirmDialog.jsx';
import { Drawer } from '../../booking/components/ui/Drawer.jsx';
import { EmptyState, MediaFrame } from '../../booking/components/ui/MediaFrame.jsx';
import { ImagePickerField } from '../../booking/components/ui/ImagePickerField.jsx';
import { PageHeader } from '../../booking/components/ui/PageHeader.jsx';

const SERVICE_SECTIONS = [
  { id: 'basic', label: 'Basic Info' },
  { id: 'pricing', label: 'Pricing & Duration' },
  { id: 'booking', label: 'Booking Rules' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'review', label: 'Review' },
];

const FIELD_TO_SECTION = {
  name: 'basic',
  category_id: 'basic',
  priceMajor: 'pricing',
  price_minor: 'pricing',
  duration_minutes: 'pricing',
  depositPct: 'pricing',
  deposit_override_bps: 'pricing',
  min_capacity: 'booking',
  max_capacity: 'booking',
  buffer_before_minutes: 'booking',
  buffer_after_minutes: 'booking',
  requires_staff: 'booking',
  requires_resource: 'booking',
  min_notice_minutes: 'advanced',
  max_advance_days: 'advanced',
};

const DEFAULT_OFFERING_META = {
  entitySingular: 'Service',
  entityPlural: 'Services',
  codeLabel: 'Service Code',
  createTitle: 'Create Service',
  editTitle: 'Edit Service',
  priceLabel: 'Base Price',
  durationRequired: true,
  showDuration: true,
  defaultDurationMinutes: 60,
  defaultUnit: 'appointment',
  defaultFormat: 'individual',
  defaultRequiresStaff: true,
  defaultRequiresResource: false,
  allowedUnits: ['appointment', 'session', 'hour', 'day', 'night', 'ticket', 'person', 'package'],
  allowedFormats: ['individual', 'group_session', 'event', 'date_range', 'flexible'],
  sections: SERVICE_SECTIONS,
  tableColumns: { offering: 'Service', metric: 'Duration', price: 'Price' },
  defaultAmenities: ['Wi-Fi', 'Air Conditioning', 'Private Bathroom', 'Smart TV', 'Coffee Maker', 'Mini Fridge', 'Work Desk', 'Room Safe'],
  defaultCheckInTime: '15:00',
  defaultCheckOutTime: '11:00',
};

const ALL_UNIT_LABELS = {
  appointment: 'Per appointment',
  session: 'Per session',
  hour: 'Per hour',
  day: 'Per day',
  night: 'Per night',
  ticket: 'Per ticket',
  person: 'Per person',
  package: 'Per package',
};

const ALL_FORMAT_LABELS = {
  individual: 'Individual Appointment',
  group_session: 'Group Session or Class',
  date_range: 'Date-Range Reservation',
  event: 'Event Reservation',
  flexible: 'Flexible Duration',
};

const PRESET_PLACEHOLDERS = {
  'salon-spa': {
    offeringName: 'e.g., Hydra Facial',
    categoryName: 'e.g., Skin Care',
    codeExample: 'Auto-generated (e.g., SAL-SKN-001)',
    instructions: 'e.g., Please arrive 10 minutes early for skin consultation.',
  },
  'car-wash-detailing': {
    offeringName: 'e.g., Full Exterior & Interior Wash',
    categoryName: 'e.g., Exterior Washes',
    codeExample: 'Auto-generated (e.g., CW-EXT-001)',
    instructions: 'e.g., Please remove loose valuables before entering the wash bay.',
  },
  'hotel-accommodation': {
    offeringName: 'e.g., Deluxe King Suite',
    categoryName: 'e.g., Suites & Villas',
    codeExample: 'Auto-generated (e.g., HTL-DLX-001)',
    instructions: 'e.g., Check-in starts at 15:00. Photo ID required at reception.',
  },
  'car-vehicle-rental': {
    offeringName: 'e.g., Economy Compact Car',
    categoryName: 'e.g., Cars & SUVs',
    codeExample: 'Auto-generated (e.g., VR-ECO-001)',
    instructions: 'e.g., Valid driver license required at pickup counter.',
  },
  'equipment-rental': {
    offeringName: 'e.g., 4K Cinema Camera Kit',
    categoryName: 'e.g., Production & AV Gear',
    codeExample: 'Auto-generated (e.g., EQ-CAM-001)',
    instructions: 'e.g., Government ID required upon equipment pickup.',
  },
  'restaurant-reservations': {
    offeringName: 'e.g., Standard Table Reservation',
    categoryName: 'e.g., Main & Outdoor Dining',
    codeExample: 'Auto-generated (e.g., RST-TBL-001)',
    instructions: 'e.g., Tables are held for 15 minutes past reservation time.',
  },
  'hospital-clinic': {
    offeringName: 'e.g., General Physician Consultation',
    categoryName: 'e.g., Outpatient Care',
    codeExample: 'Auto-generated (e.g., CLN-GEN-001)',
    instructions: 'e.g., Please bring prior prescriptions or lab reports.',
  },
  'dental-clinic': {
    offeringName: 'e.g., Routine Dental Checkup',
    categoryName: 'e.g., Preventive Care',
    codeExample: 'Auto-generated (e.g., DEN-CHK-001)',
    instructions: 'e.g., Arrive 10 minutes early for updated X-rays.',
  },
  'auto-workshop': {
    offeringName: 'e.g., Brake Pad Replacement',
    categoryName: 'e.g., Maintenance & Brakes',
    codeExample: 'Auto-generated (e.g., AW-BRK-001)',
    instructions: 'e.g., Please bring vehicle registration and service log.',
  },
  'gym-fitness': {
    offeringName: 'e.g., Personal Strength Training',
    categoryName: 'e.g., Classes & Training',
    codeExample: 'Auto-generated (e.g., GYM-STR-001)',
    instructions: 'e.g., Please bring athletic shoes and a water bottle.',
  },
  'home-cleaning-maintenance': {
    offeringName: 'e.g., Deep Home Cleaning',
    categoryName: 'e.g., Residential Cleaning',
    codeExample: 'Auto-generated (e.g., HCM-CLN-001)',
    instructions: 'e.g., Please ensure parking and building access instructions are provided.',
  },
};

const DEFAULT_PLACEHOLDERS = {
  offeringName: 'e.g., Standard Service',
  categoryName: 'e.g., Core Services',
  codeExample: 'Auto-generated (e.g., SVC-COR-001)',
  instructions: 'e.g., Please arrive 10 minutes before your scheduled time.',
};

function resolveClientOfferingConfig(activePresetKey, propConfig) {
  const fallbackPlaceholders = PRESET_PLACEHOLDERS[activePresetKey] || DEFAULT_PLACEHOLDERS;
  if (propConfig && propConfig.entitySingular) {
    return {
      ...DEFAULT_OFFERING_META,
      ...propConfig,
      placeholders: { ...fallbackPlaceholders, ...(propConfig.placeholders || {}) },
    };
  }
  if (activePresetKey === 'hotel-accommodation') {
    return {
      ...DEFAULT_OFFERING_META,
      entitySingular: 'Room Type',
      entityPlural: 'Room Types',
      codeLabel: 'Room Type Code',
      createTitle: 'Create Room Type',
      editTitle: 'Edit Room Type',
      priceLabel: 'Nightly Base Rate',
      durationRequired: false,
      showDuration: false,
      defaultDurationMinutes: 1440,
      defaultUnit: 'night',
      defaultFormat: 'date_range',
      defaultRequiresStaff: false,
      defaultRequiresResource: true,
      allowedUnits: ['night', 'day', 'package'],
      allowedFormats: ['date_range'],
      sections: [
        { id: 'basic', label: 'Basic Info' },
        { id: 'pricing', label: 'Pricing & Rates' },
        { id: 'occupancy', label: 'Occupancy & Beds' },
        { id: 'stay', label: 'Stay Rules' },
        { id: 'amenities', label: 'Amenities & Facilities' },
        { id: 'advanced', label: 'Advanced' },
        { id: 'review', label: 'Review' },
      ],
      tableColumns: { offering: 'Room Type', metric: 'Occupancy & Stay', price: 'Nightly Rate' },
      isOvernightPreset: true,
      placeholders: fallbackPlaceholders,
    };
  }
  return { ...DEFAULT_OFFERING_META, placeholders: fallbackPlaceholders };
}

function validateServiceForm(form, { asDraft = false, offeringCfg = DEFAULT_OFFERING_META } = {}) {
  const errors = {};
  const trimmedName = String(form.name || '').trim();
  if (!trimmedName) {
    errors.name = `${offeringCfg.entitySingular} name is required.`;
  }
  if (asDraft) {
    return errors;
  }

  const isDateRange = form.booking_format === 'date_range' || form.reservation_unit === 'night' || offeringCfg.isOvernightPreset;

  // Pricing & Duration
  const isFree = form.pricing_type === 'free';
  const priceRaw = String(form.priceMajor ?? '').trim();
  const priceNum = Number(priceRaw);
  if (!isFree && (priceRaw === '' || !Number.isFinite(priceNum) || priceNum < 0)) {
    errors.priceMajor = 'Enter a valid non-negative base price.';
  } else if (priceRaw !== '' && (!Number.isFinite(priceNum) || priceNum < 0)) {
    errors.priceMajor = 'Base price cannot be negative.';
  }

  if (!isDateRange && offeringCfg.durationRequired !== false) {
    const durRaw = String(form.duration_minutes ?? '').trim();
    const durNum = Number(durRaw);
    if (durRaw === '' || !Number.isFinite(durNum) || durNum < 5) {
      errors.duration_minutes = 'Duration must be at least 5 minutes.';
    }
  }

  if (String(form.depositPct ?? '').trim() !== '') {
    const depNum = Number(form.depositPct);
    if (!Number.isFinite(depNum) || depNum < 0 || depNum > 100) {
      errors.depositPct = 'Deposit override must be between 0% and 100%.';
    }
  }

  // Booking Rules / Stay Rules
  if (isDateRange) {
    const maxAdults = Number(form.max_adults || 2);
    const minStay = Number(form.min_stay_nights || 1);
    const maxStay = form.max_stay_nights !== '' ? Number(form.max_stay_nights) : null;
    if (!Number.isFinite(maxAdults) || maxAdults < 1) {
      errors.max_adults = 'Maximum adults must be at least 1.';
    }
    if (!Number.isFinite(minStay) || minStay < 1) {
      errors.min_stay_nights = 'Minimum stay must be at least 1 night.';
    }
    if (maxStay !== null && Number.isFinite(maxStay) && maxStay < minStay) {
      errors.max_stay_nights = 'Maximum stay cannot be less than minimum stay.';
    }
  } else {
    const isGroupOrEvent = form.booking_format === 'group_session' || form.booking_format === 'event';
    const minCap = Number(form.min_capacity ?? 1);
    const maxCap = Number(form.max_capacity ?? 1);
    if (isGroupOrEvent) {
      if (!Number.isFinite(maxCap) || maxCap < 2) {
        errors.max_capacity = 'Group sessions and events require maximum capacity of at least 2.';
      }
      if (!Number.isFinite(minCap) || minCap < 1) {
        errors.min_capacity = 'Minimum capacity must be at least 1.';
      } else if (Number.isFinite(maxCap) && minCap > maxCap) {
        errors.min_capacity = 'Minimum capacity cannot exceed maximum capacity.';
      }
    }
    if (!isGroupOrEvent && form.delivery_method === 'in_person' && !form.requires_staff && !form.requires_resource) {
      errors.requires_staff = 'In-person services must require a staff member or a resource.';
    }
  }

  const bufBefore = Number(form.buffer_before_minutes ?? 0);
  const bufAfter = Number(form.buffer_after_minutes ?? 0);
  if (!Number.isFinite(bufBefore) || bufBefore < 0) {
    errors.buffer_before_minutes = 'Buffer before cannot be negative.';
  }
  if (!Number.isFinite(bufAfter) || bufAfter < 0) {
    errors.buffer_after_minutes = 'Buffer after cannot be negative.';
  }

  // Advanced
  if (String(form.min_notice_minutes ?? '').trim() !== '') {
    const notice = Number(form.min_notice_minutes);
    if (!Number.isFinite(notice) || notice < 0) {
      errors.min_notice_minutes = 'Minimum notice cannot be negative.';
    }
  }
  if (String(form.max_advance_days ?? '').trim() !== '') {
    const adv = Number(form.max_advance_days);
    if (!Number.isFinite(adv) || adv < 1) {
      errors.max_advance_days = 'Max advance days must be at least 1.';
    }
  }

  return errors;
}

function getSectionStatus(sectionId, form, errors, offeringCfg = DEFAULT_OFFERING_META) {
  const errKeys = Object.keys(errors || {});
  const hasErr = errKeys.some((k) => FIELD_TO_SECTION[k] === sectionId);
  if (hasErr) return 'error';
  if (sectionId === 'basic') return String(form.name || '').trim() ? 'complete' : 'pending';
  if (sectionId === 'pricing') {
    const isDateRange = form.booking_format === 'date_range' || offeringCfg.isOvernightPreset;
    const dur = Number(form.duration_minutes);
    const priceOk = form.pricing_type === 'free' || (String(form.priceMajor ?? '').trim() !== '' && Number(form.priceMajor) >= 0);
    return priceOk && (isDateRange || (Number.isFinite(dur) && dur >= 5)) ? 'complete' : 'pending';
  }
  if (sectionId === 'occupancy') return Number(form.max_adults || 2) >= 1 ? 'complete' : 'pending';
  if (sectionId === 'stay') return Number(form.min_stay_nights || 1) >= 1 ? 'complete' : 'pending';
  if (sectionId === 'amenities') return 'complete';
  if (sectionId === 'booking') {
    const isGroup = form.booking_format === 'group_session' || form.booking_format === 'event';
    if (isGroup && Number(form.max_capacity || 0) < 2) return 'pending';
    if (!isGroup && form.delivery_method === 'in_person' && !form.requires_staff && !form.requires_resource) return 'pending';
    return 'complete';
  }
  if (sectionId === 'advanced') return 'complete';
  return 'pending';
}

const EMPTY_SERVICE = {
  id: null,
  name: '',
  code: '',
  category_id: '',
  description: '',
  detailed_description: '',
  image_url: '',
  status: 'active',
  priceMajor: '100.00',
  weekendPriceMajor: '',
  currency: 'USD',
  duration_minutes: '60',
  reservation_unit: 'appointment',
  pricing_type: 'fixed',
  tax_category: '',
  depositPct: '',
  booking_format: 'individual',
  delivery_method: 'in_person',
  requires_staff: true,
  requires_resource: false,
  min_capacity: '1',
  max_capacity: '1',
  buffer_before_minutes: '0',
  buffer_after_minutes: '0',
  min_notice_minutes: '',
  max_advance_days: '',
  online_visible: true,
  instructions: '',
  // Room / overnight metadata
  base_occupancy: '2',
  max_adults: '2',
  max_children: '1',
  extra_guest_fee_major: '',
  bed_configuration: '1 King Bed',
  room_size_sqm: '',
  check_in_time: '15:00',
  check_out_time: '11:00',
  min_stay_nights: '1',
  max_stay_nights: '',
  smoking_allowed: false,
  pets_allowed: false,
  amenitiesText: 'Wi-Fi, Air Conditioning, Private Bathroom, Smart TV',
};

const EMPTY_CATEGORY = {
  id: null,
  name: '',
  description: '',
  parent_id: '',
  image_url: '',
  sort_order: '0',
  status: 'active',
};

function formatToLegacyMode(fmt, reqStaff, reqRes, deliv) {
  if (fmt === 'date_range') return 'overnight';
  if (fmt === 'group_session' || fmt === 'event') return 'group';
  if (deliv === 'online') return 'consultation';
  if (reqRes && !reqStaff) return 'resource';
  if (reqStaff) return 'staff';
  return 'appointment';
}

function legacyToFormat(mode, delivType) {
  const booking_format =
    mode === 'overnight' ? 'date_range' : mode === 'group' ? 'group_session' : 'individual';
  const delivery_method =
    delivType === 'online' || mode === 'consultation'
      ? 'online'
      : delivType === 'mobile'
      ? 'customer_location'
      : delivType === 'hybrid'
      ? 'hybrid'
      : 'in_person';
  return { booking_format, delivery_method };
}

export function AdminCatalogManager({
  catalog = { categories: [], services: [] },
  activePresetKey = 'multi-domain',
  defaultCurrency = 'USD',
  title = 'Services & Categories',
  subtitle = 'Organize your service catalog, configure pricing units and booking rules, and control online visibility.',
  terminology = {},
  offeringConfig = null,
  onSaveService,
  onDuplicateService,
  onArchiveService,
  onSaveCategory,
  onDeleteCategory,
}) {
  const offeringCfg = useMemo(
    () => resolveClientOfferingConfig(activePresetKey, offeringConfig || catalog?.offeringConfig),
    [activePresetKey, offeringConfig, catalog?.offeringConfig]
  );
  const modalSections = offeringCfg.sections || SERVICE_SECTIONS;
  const isRoomPreset = Boolean(offeringCfg.isOvernightPreset || activePresetKey === 'hotel-accommodation');
  const [subTab, setSubTab] = useState('services'); // services | categories
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState(''); // '' | active | draft | inactive

  // Service modal state
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [serviceSection, setServiceSection] = useState('basic'); // basic | pricing | booking | advanced | review
  const [serviceForm, setServiceForm] = useState({ ...EMPTY_SERVICE, currency: defaultCurrency });
  const [fieldErrors, setFieldErrors] = useState({});
  const [savingService, setSavingService] = useState(false);
  const savingServiceRef = useRef(false);
  const [serviceError, setServiceError] = useState('');

  // Detail drawers
  const [detailService, setDetailService] = useState(null);
  const [detailCategory, setDetailCategory] = useState(null);

  // Inline quick category creation inside service modal
  const [quickCatOpen, setQuickCatOpen] = useState(false);
  const [quickCatName, setQuickCatName] = useState('');

  // Category modal state
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [categoryForm, setCategoryForm] = useState({ ...EMPTY_CATEGORY });
  const [savingCategory, setSavingCategory] = useState(false);

  // Confirm / Archive dialogs
  const [archiveServiceTarget, setArchiveServiceTarget] = useState(null);
  const [archiveCatTarget, setArchiveCatTarget] = useState(null);
  const [reassignCatId, setReassignCatId] = useState('');

  const services = catalog.services || [];
  const categories = catalog.categories || [];

  const serviceCountByCat = useMemo(() => {
    const m = new Map();
    for (const s of services) {
      if (s.category_id && s.status !== 'archived') {
        m.set(Number(s.category_id), (m.get(Number(s.category_id)) || 0) + 1);
      }
    }
    return m;
  }, [services]);

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return services.filter((s) => {
      if (catFilter && String(s.category_id || '') !== catFilter) return false;
      if (statusFilter && String(s.status || 'active') !== statusFilter) return false;
      if (!q) return true;
      return `${s.name} ${s.code} ${s.category_name || ''}`.toLowerCase().includes(q);
    });
  }, [services, search, catFilter, statusFilter]);

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories.filter((c) => (!q ? true : `${c.name} ${c.description || ''}`.toLowerCase().includes(q)));
  }, [categories, search]);

  const openCreateService = () => {
    setServiceForm({
      ...EMPTY_SERVICE,
      currency: defaultCurrency,
      category_id: categories[0]?.id ? String(categories[0].id) : '',
      reservation_unit: offeringCfg.defaultUnit || 'appointment',
      booking_format: offeringCfg.defaultFormat || 'individual',
      duration_minutes: String(offeringCfg.defaultDurationMinutes || 60),
      requires_staff: offeringCfg.defaultRequiresStaff !== false,
      requires_resource: Boolean(offeringCfg.defaultRequiresResource),
      check_in_time: offeringCfg.defaultCheckInTime || '15:00',
      check_out_time: offeringCfg.defaultCheckOutTime || '11:00',
      amenitiesText: (offeringCfg.defaultAmenities || []).slice(0, 4).join(', '),
    });
    setServiceSection('basic');
    setFieldErrors({});
    setServiceError('');
    setQuickCatOpen(false);
    setServiceModalOpen(true);
  };

  const openEditService = (s) => {
    const mapped = legacyToFormat(s.booking_mode, s.delivery_type);
    const ext = s.extension || s || {};
    setServiceForm({
      id: s.id,
      name: s.name || '',
      code: s.code || '',
      category_id: s.category_id ? String(s.category_id) : '',
      description: s.description || '',
      detailed_description: s.detailed_description || '',
      image_url: s.image_url || '',
      status: s.status || 'active',
      priceMajor: (Number(s.price_minor || 0) / 100).toFixed(2),
      weekendPriceMajor: ext.weekend_price_minor != null ? (Number(ext.weekend_price_minor) / 100).toFixed(2) : '',
      currency: s.currency || defaultCurrency,
      duration_minutes: String(s.duration_minutes ?? offeringCfg.defaultDurationMinutes ?? 60),
      reservation_unit: s.reservation_unit || offeringCfg.defaultUnit || 'appointment',
      pricing_type: s.pricing_type || s.pricing_model || 'fixed',
      tax_category: s.tax_category || '',
      depositPct: s.deposit_override_bps != null ? String(s.deposit_override_bps / 100) : '',
      booking_format: s.booking_format || mapped.booking_format,
      delivery_method: s.delivery_method || mapped.delivery_method,
      requires_staff: Boolean(s.requires_staff),
      requires_resource: Boolean(s.requires_resource),
      min_capacity: String(s.min_capacity ?? 1),
      max_capacity: String(s.max_capacity ?? 1),
      buffer_before_minutes: String(s.buffer_before_minutes ?? 0),
      buffer_after_minutes: String(s.buffer_after_minutes ?? 0),
      min_notice_minutes: s.min_notice_minutes != null ? String(s.min_notice_minutes) : '',
      max_advance_days: s.max_advance_days != null ? String(s.max_advance_days) : '',
      online_visible: s.online_visible !== 0 && s.online_visible !== false,
      instructions: s.instructions || '',
      base_occupancy: ext.base_occupancy != null ? String(ext.base_occupancy) : '2',
      max_adults: ext.max_adults != null ? String(ext.max_adults) : '2',
      max_children: ext.max_children != null ? String(ext.max_children) : '1',
      extra_guest_fee_major: ext.extra_guest_fee_minor != null ? (Number(ext.extra_guest_fee_minor) / 100).toFixed(2) : '',
      bed_configuration: ext.bed_configuration || '1 King Bed',
      room_size_sqm: ext.room_size_sqm != null ? String(ext.room_size_sqm) : '',
      check_in_time: ext.check_in_time || offeringCfg.defaultCheckInTime || '15:00',
      check_out_time: ext.check_out_time || offeringCfg.defaultCheckOutTime || '11:00',
      min_stay_nights: ext.min_stay_nights != null ? String(ext.min_stay_nights) : '1',
      max_stay_nights: ext.max_stay_nights != null ? String(ext.max_stay_nights) : '',
      smoking_allowed: Boolean(ext.smoking_allowed),
      pets_allowed: Boolean(ext.pets_allowed),
      amenitiesText: Array.isArray(ext.amenities) ? ext.amenities.join(', ') : (ext.amenities || ''),
    });
    setServiceSection('basic');
    setFieldErrors({});
    setServiceError('');
    setQuickCatOpen(false);
    setServiceModalOpen(true);
  };

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const persistService = async (targetStatus) => {
    if (savingServiceRef.current) return;
    const isDraft = targetStatus === 'draft';
    const errors = validateServiceForm(serviceForm, { asDraft: isDraft, offeringCfg });
    const errKeys = Object.keys(errors);
    if (errKeys.length > 0) {
      setFieldErrors(errors);
      const firstSection = FIELD_TO_SECTION[errKeys[0]] || 'basic';
      setServiceSection(firstSection);
      setServiceError(`Please fix ${errKeys.length} validation issue(s) before ${isDraft ? 'saving draft' : 'publishing'}.`);
      return;
    }

    savingServiceRef.current = true;
    setSavingService(true);
    setServiceError('');
    setFieldErrors({});
    try {
      const legacyMode = formatToLegacyMode(
        serviceForm.booking_format,
        serviceForm.requires_staff,
        serviceForm.requires_resource,
        serviceForm.delivery_method
      );
      const deliveryType =
        serviceForm.delivery_method === 'online'
          ? 'online'
          : serviceForm.delivery_method === 'customer_location'
          ? 'mobile'
          : serviceForm.delivery_method === 'hybrid'
          ? 'hybrid'
          : 'physical';

      const priceNum = serviceForm.pricing_type === 'free' ? 0 : Math.max(0, Number(serviceForm.priceMajor || 0));
      const isDateRangePayload = serviceForm.booking_format === 'date_range' || isRoomPreset;
      const roomPayload = isDateRangePayload
        ? {
            base_occupancy: Number(serviceForm.base_occupancy || 2),
            max_adults: Number(serviceForm.max_adults || 2),
            max_children: Number(serviceForm.max_children || 0),
            extra_guest_fee_minor: serviceForm.extra_guest_fee_major !== '' ? Math.round(Number(serviceForm.extra_guest_fee_major) * 100) : null,
            weekend_price_minor: serviceForm.weekendPriceMajor !== '' ? Math.round(Number(serviceForm.weekendPriceMajor) * 100) : null,
            bed_configuration: String(serviceForm.bed_configuration || '').trim() || null,
            room_size_sqm: serviceForm.room_size_sqm !== '' ? Number(serviceForm.room_size_sqm) : null,
            check_in_time: serviceForm.check_in_time || '15:00',
            check_out_time: serviceForm.check_out_time || '11:00',
            min_stay_nights: Number(serviceForm.min_stay_nights || 1),
            max_stay_nights: serviceForm.max_stay_nights !== '' ? Number(serviceForm.max_stay_nights) : null,
            smoking_allowed: Boolean(serviceForm.smoking_allowed),
            pets_allowed: Boolean(serviceForm.pets_allowed),
            amenities: String(serviceForm.amenitiesText || '').split(',').map((a) => a.trim()).filter(Boolean),
          }
        : {};
      await onSaveService({
        id: serviceForm.id || undefined,
        name: serviceForm.name.trim(),
        code: serviceForm.code.trim() || undefined,
        category_id: serviceForm.category_id ? Number(serviceForm.category_id) : categories[0]?.id || null,
        description: serviceForm.description.trim() || null,
        detailed_description: serviceForm.detailed_description.trim() || null,
        image_url: serviceForm.image_url.trim() || null,
        status: targetStatus,
        price_minor: Math.round(priceNum * 100),
        currency: serviceForm.currency || defaultCurrency,
        duration_minutes: isDateRangePayload ? 1440 : Math.max(5, Number(serviceForm.duration_minutes || 60)),
        reservation_unit: serviceForm.reservation_unit,
        pricing_type: serviceForm.pricing_type,
        pricing_model: serviceForm.pricing_type,
        tax_category: serviceForm.tax_category.trim() || null,
        deposit_override_bps: serviceForm.depositPct !== '' ? Math.round(Number(serviceForm.depositPct) * 100) : null,
        booking_mode: legacyMode,
        booking_format: serviceForm.booking_format,
        delivery_type: deliveryType,
        delivery_method: serviceForm.delivery_method,
        requires_staff: Boolean(serviceForm.requires_staff),
        requires_resource: Boolean(serviceForm.requires_resource),
        min_capacity: Math.max(1, Number(serviceForm.min_capacity || 1)),
        max_capacity: Math.max(1, Number(serviceForm.max_capacity || 1)),
        buffer_before_minutes: Math.max(0, Number(serviceForm.buffer_before_minutes || 0)),
        buffer_after_minutes: Math.max(0, Number(serviceForm.buffer_after_minutes || 0)),
        min_notice_minutes: serviceForm.min_notice_minutes !== '' ? Math.max(0, Number(serviceForm.min_notice_minutes)) : null,
        max_advance_days: serviceForm.max_advance_days !== '' ? Math.max(1, Number(serviceForm.max_advance_days)) : null,
        online_visible: isDraft ? 0 : serviceForm.online_visible ? 1 : 0,
        instructions: serviceForm.instructions.trim() || null,
        ...roomPayload,
      });
      setServiceModalOpen(false);
    } catch (err) {
      if (err?.fieldErrors && typeof err.fieldErrors === 'object') {
        setFieldErrors(err.fieldErrors);
        const firstKey = Object.keys(err.fieldErrors)[0];
        if (firstKey && FIELD_TO_SECTION[firstKey]) {
          setServiceSection(FIELD_TO_SECTION[firstKey]);
        }
      }
      setServiceError(err.message || 'Unable to save service.');
    } finally {
      savingServiceRef.current = false;
      setSavingService(false);
    }
  };

  const handleSaveServiceSubmit = async (e) => {
    e.preventDefault();
    const targetStatus = serviceForm.status === 'draft' ? 'active' : serviceForm.status || 'active';
    await persistService(targetStatus);
  };

  const handleSaveDraft = async () => {
    await persistService('draft');
  };

  const goStep = (delta) => {
    const idx = modalSections.findIndex((s) => s.id === serviceSection);
    const nextIdx = Math.max(0, Math.min(modalSections.length - 1, idx + delta));
    setServiceSection(modalSections[nextIdx].id);
  };

  const handleQuickCreateCategory = async () => {
    const trimmed = quickCatName.trim();
    if (!trimmed) return;
    const saved = await onSaveCategory({ name: trimmed, status: 'active', is_active: true, sort_order: categories.length + 1 });
    if (saved?.id) {
      setServiceForm((p) => ({ ...p, category_id: String(saved.id) }));
    }
    setQuickCatName('');
    setQuickCatOpen(false);
  };

  const openCreateCategory = () => {
    setCategoryForm({ ...EMPTY_CATEGORY, sort_order: String(categories.length + 1) });
    setCategoryModalOpen(true);
  };

  const openEditCategory = (cat) => {
    setCategoryForm({
      id: cat.id,
      name: cat.name || '',
      description: cat.description || '',
      parent_id: cat.parent_id ? String(cat.parent_id) : '',
      image_url: cat.image_url || '',
      sort_order: String(cat.sort_order ?? 0),
      status: cat.status || (cat.is_active === false ? 'inactive' : 'active'),
    });
    setCategoryModalOpen(true);
  };

  const handleSaveCategorySubmit = async (e) => {
    e.preventDefault();
    if (!categoryForm.name.trim()) return;
    setSavingCategory(true);
    try {
      await onSaveCategory({
        id: categoryForm.id || undefined,
        name: categoryForm.name.trim(),
        description: categoryForm.description.trim() || null,
        parent_id: categoryForm.parent_id ? Number(categoryForm.parent_id) : null,
        image_url: categoryForm.image_url.trim() || null,
        sort_order: Number(categoryForm.sort_order || 0),
        status: categoryForm.status,
        is_active: categoryForm.status === 'active',
      });
      setCategoryModalOpen(false);
    } finally {
      setSavingCategory(false);
    }
  };

  const archiveTargetCount = archiveCatTarget ? serviceCountByCat.get(Number(archiveCatTarget.id)) || 0 : 0;
  const otherCategories = categories.filter((c) => archiveCatTarget && Number(c.id) !== Number(archiveCatTarget.id));

  return (
    <div>
      {/* Header with side-by-side Add Category + Create Service */}
      <PageHeader
        title={title}
        description={subtitle}
        actions={
          <>
            <button type="button" className={common.btnSecondary} onClick={openCreateCategory}>
              <Plus size={16} />
              Add Category
            </button>
            <button type="button" className={common.btnPrimary} onClick={openCreateService}>
              <Plus size={16} />
              Create {terminology.serviceSingular || 'Service'}
            </button>
          </>
        }
      />

      {/* Tabs + Search */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <div className={common.segmented} role="tablist" aria-label="Catalog views">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'services'}
            className={`${common.segmentBtn} ${subTab === 'services' ? common.segmentBtnActive : ''}`}
            onClick={() => setSubTab('services')}
          >
            {terminology.servicePlural || 'Services'} ({services.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'categories'}
            className={`${common.segmentBtn} ${subTab === 'categories' ? common.segmentBtnActive : ''}`}
            onClick={() => setSubTab('categories')}
          >
            Categories ({categories.length})
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ub-text-subtle)', pointerEvents: 'none' }} />
            <input
              className={common.input}
              style={{ paddingLeft: 32, width: 240 }}
              placeholder={subTab === 'services' ? 'Search services or code...' : 'Search categories...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {subTab === 'services' && (
            <>
              <select
                className={common.select}
                style={{ width: 150 }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="inactive">Paused</option>
              </select>
              {categories.length > 0 && (
                <select
                  className={common.select}
                  style={{ width: 190 }}
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                  aria-label="Filter by category"
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              )}
            </>
          )}
        </div>
      </div>

      {/* SERVICES TABLE */}
      {subTab === 'services' && (
        filteredServices.length === 0 ? (
          <EmptyState
            title="No services found"
            description="Create a new service or clear your search filter."
            actionLabel="Create Service"
            onAction={openCreateService}
          />
        ) : (
          <div className={common.tableWrap}>
            <table className={common.table}>
              <thead>
                <tr>
                  <th>{offeringCfg.tableColumns?.offering || offeringCfg.entitySingular}</th>
                  <th>Category</th>
                  <th>Format &amp; Delivery</th>
                  <th className={common.numCol}>{offeringCfg.tableColumns?.metric || 'Duration'}</th>
                  <th className={common.numCol}>{offeringCfg.tableColumns?.price || 'Price'}</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredServices.map((s) => {
                  const st = statusDisplay(s.status);
                  const mapped = legacyToFormat(s.booking_mode, s.delivery_type);
                  return (
                    <tr key={s.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ width: 42, height: 34, borderRadius: 'var(--ub-radius-sm)', overflow: 'hidden', flexShrink: 0, borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--ub-border)' }}>
                            <MediaFrame src={s.image_url} alt={s.name} fallbackLabel={s.name.slice(0, 2).toUpperCase()} height={34} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 600 }}>{s.name}</div>
                            <div className={common.mono} style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>{s.code}</div>
                          </div>
                        </div>
                      </td>
                      <td>{s.category_name || '—'}</td>
                      <td>
                        <div style={{ fontSize: '0.8125rem' }}>{bookingFormatDisplay(s.booking_format || mapped.booking_format)}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>{deliveryMethodDisplay(s.delivery_method || mapped.delivery_method)}</div>
                      </td>
                      <td className={`${common.numCol} ${common.tabular}`}>
                        {s.booking_mode === 'overnight' || s.reservation_unit === 'night' || isRoomPreset ? (
                          <div style={{ fontSize: '0.8rem' }}>
                            <div>{s.max_adults || s.extension?.max_adults || 2} adults{(s.max_children || s.extension?.max_children) ? ` · ${s.max_children || s.extension?.max_children} ch` : ''}</div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
                              {s.min_stay_nights || s.extension?.min_stay_nights || 1}n min · {s.check_in_time || s.extension?.check_in_time || '15:00'}/{s.check_out_time || s.extension?.check_out_time || '11:00'}
                            </div>
                          </div>
                        ) : (
                          `${s.duration_minutes} min`
                        )}
                      </td>
                      <td className={`${common.numCol}`}>
                        <div className={common.mono} style={{ fontWeight: 600 }}>{formatMoney(s.price_minor, s.currency)}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>{pricingUnitDisplay(s.reservation_unit)}</div>
                      </td>
                      <td>
                        <span
                          className={`${common.statusText} ${
                            s.status === 'draft'
                              ? common.statusPending
                              : st.tone === 'confirmed'
                              ? common.statusConfirmed
                              : st.tone === 'pending'
                              ? common.statusPending
                              : common.statusNeutral
                          }`}
                        >
                          {s.status === 'draft' ? 'Draft' : st.label}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <button
                            type="button"
                            className={common.btnSecondary}
                            style={{ minHeight: 34, padding: '6px 10px', fontSize: '0.8125rem' }}
                            onClick={() => setDetailService(s)}
                          >
                            <Eye size={13} /> Details
                          </button>
                          <ActionMenu
                            ariaLabel={`Actions for ${s.name}`}
                            items={[
                              { label: 'Edit Service', onClick: () => openEditService(s) },
                              ...(onDuplicateService
                                ? [{ label: 'Duplicate as Draft', onClick: () => onDuplicateService(s.id) }]
                                : []),
                              ...(s.status === 'draft'
                                ? [{ label: 'Review & Publish', onClick: () => { openEditService(s); setServiceSection('review'); } }]
                                : [
                                    {
                                      label: s.status === 'active' ? 'Pause Service' : 'Activate Service',
                                      onClick: () =>
                                        onSaveService({
                                          id: s.id,
                                          status: s.status === 'active' ? 'inactive' : 'active',
                                          _statusOnly: true,
                                        }),
                                    },
                                  ]),
                              {
                                label: 'Archive Service',
                                destructive: true,
                                onClick: () => setArchiveServiceTarget(s),
                              },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      )}

      {/* CATEGORIES TABLE */}
      {subTab === 'categories' && (
        filteredCategories.length === 0 ? (
          <EmptyState
            title="No categories found"
            description="Create categories to group your services cleanly."
            actionLabel="Add Category"
            onAction={openCreateCategory}
          />
        ) : (
          <div className={common.tableWrap}>
            <table className={common.table}>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Parent</th>
                  <th className={common.numCol}>Services</th>
                  <th className={common.numCol}>Order</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredCategories.map((c) => {
                  const parent = categories.find((x) => Number(x.id) === Number(c.parent_id));
                  const count = serviceCountByCat.get(Number(c.id)) || 0;
                  const active = c.status !== 'inactive' && c.is_active !== false;
                  return (
                    <tr key={c.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ width: 42, height: 34, borderRadius: 'var(--ub-radius-sm)', overflow: 'hidden', flexShrink: 0, borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--ub-border)' }}>
                            <MediaFrame src={c.image_url} alt={c.name} fallbackLabel={c.name.slice(0, 2).toUpperCase()} height={34} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 600 }}>{c.name}</div>
                            {c.description && (
                              <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)', maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {c.description}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>{parent ? parent.name : '—'}</td>
                      <td className={`${common.numCol} ${common.tabular}`}>{count}</td>
                      <td className={`${common.numCol} ${common.tabular}`}>{c.sort_order ?? 0}</td>
                      <td>
                        <span className={`${common.statusText} ${active ? common.statusConfirmed : common.statusPending}`}>
                          {active ? 'Active' : 'Paused'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <button
                            type="button"
                            className={common.btnSecondary}
                            style={{ minHeight: 34, padding: '6px 10px', fontSize: '0.8125rem' }}
                            onClick={() => setDetailCategory(c)}
                          >
                            <Eye size={13} /> Details
                          </button>
                          <ActionMenu
                            ariaLabel={`Actions for ${c.name}`}
                            items={[
                              { label: 'Edit Category', onClick: () => openEditCategory(c) },
                              {
                                label: active ? 'Pause Category' : 'Activate Category',
                                onClick: () =>
                                  onSaveCategory({
                                    ...c,
                                    status: active ? 'inactive' : 'active',
                                    is_active: !active,
                                  }),
                              },
                              {
                                label: 'Archive Category',
                                destructive: true,
                                onClick: () => {
                                  setArchiveCatTarget(c);
                                  setReassignCatId(otherCategories.find((x) => Number(x.id) !== Number(c.id))?.id ? String(otherCategories[0]?.id || '') : '');
                                },
                              },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      )}

      {/* CREATE / EDIT SERVICE OR ROOM TYPE MODAL */}
      {serviceModalOpen && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label={serviceForm.id ? offeringCfg.editTitle : offeringCfg.createTitle}>
          <form className={common.modalPanel} style={{ maxWidth: 680 }} onSubmit={handleSaveServiceSubmit}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h3 className={common.title} style={{ fontSize: '1.25rem' }}>
                  {serviceForm.id ? offeringCfg.editTitle : offeringCfg.createTitle}
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>
                  {offeringCfg.codeLabel} is generated automatically unless customized under Advanced Settings.
                </p>
              </div>
              <button type="button" className={common.btnGhost} onClick={() => setServiceModalOpen(false)} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 18 }}>
              {modalSections.map((sec) => {
                const st = sec.id === 'review' ? (Object.keys(fieldErrors).length ? 'error' : 'pending') : getSectionStatus(sec.id, serviceForm, fieldErrors, offeringCfg);
                const isActive = serviceSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    className={isActive ? common.btnPrimary : common.btnSecondary}
                    style={{ fontSize: '0.78rem', minHeight: 34, padding: '5px 11px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    onClick={() => setServiceSection(sec.id)}
                  >
                    {st === 'error' ? (
                      <AlertCircle size={13} color={isActive ? 'currentColor' : 'var(--ub-danger)'} />
                    ) : st === 'complete' ? (
                      <CheckCircle2 size={13} color={isActive ? 'currentColor' : 'var(--ub-success)'} />
                    ) : null}
                    {sec.label}
                  </button>
                );
              })}
            </div>

            {serviceError && (
              <div
                className={common.card}
                style={{
                  marginBottom: 14,
                  padding: '10px 12px',
                  fontSize: '0.8125rem',
                  color: 'var(--ub-danger)',
                  borderLeftWidth: 3,
                  borderLeftStyle: 'solid',
                  borderLeftColor: 'var(--ub-danger)',
                }}
              >
                <div style={{ fontWeight: 600 }}>{serviceError}</div>
                {Object.keys(fieldErrors).length > 0 && (
                  <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                    {Object.entries(fieldErrors).map(([k, msg]) => (
                      <li key={k}>{msg}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {serviceSection === 'basic' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className={adminStyles.formGrid}>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="svc-name">
                      {offeringCfg.entitySingular} Name <span className={common.requiredMark}>*</span>
                    </label>
                    <input
                      id="svc-name"
                      className={common.input}
                      placeholder={offeringCfg.placeholders?.offeringName || 'e.g., Standard Service'}
                      value={serviceForm.name}
                      onChange={(e) => { setServiceForm((p) => ({ ...p, name: e.target.value })); clearFieldError('name'); }}
                    />
                    {fieldErrors.name && <span className={common.errorText} style={{ fontSize: '0.75rem' }}>{fieldErrors.name}</span>}
                  </div>
                  <div className={common.fieldGroup}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label className={common.label} htmlFor="svc-cat">Category</label>
                      <button
                        type="button"
                        style={{ background: 'none', border: 'none', color: 'var(--ub-accent)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                        onClick={() => setQuickCatOpen((v) => !v)}
                      >
                        + New Category
                      </button>
                    </div>
                    <select
                      id="svc-cat"
                      className={common.select}
                      value={serviceForm.category_id}
                      onChange={(e) => setServiceForm((p) => ({ ...p, category_id: e.target.value }))}
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {quickCatOpen && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 10, background: 'var(--ub-surface-subtle)', borderRadius: 'var(--ub-radius-sm)' }}>
                    <input
                      className={common.input}
                      placeholder={`New category name (${offeringCfg.placeholders?.categoryName || 'e.g., Core Services'})`}
                      value={quickCatName}
                      onChange={(e) => setQuickCatName(e.target.value)}
                    />
                    <button type="button" className={common.btnSecondary} onClick={handleQuickCreateCategory}>
                      Save
                    </button>
                  </div>
                )}

                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="svc-desc">Short Description</label>
                  <input
                    id="svc-desc"
                    className={common.input}
                    placeholder="Briefly describe what is included in this service"
                    value={serviceForm.description}
                    onChange={(e) => setServiceForm((p) => ({ ...p, description: e.target.value }))}
                  />
                </div>

                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="svc-detail">Detailed Description (Optional)</label>
                  <textarea
                    id="svc-detail"
                    className={common.textarea}
                    placeholder="Additional preparation notes, benefits, or session details..."
                    value={serviceForm.detailed_description}
                    onChange={(e) => setServiceForm((p) => ({ ...p, detailed_description: e.target.value }))}
                  />
                </div>

                <ImagePickerField
                  label="Service Image"
                  value={serviceForm.image_url}
                  onChange={(url) => setServiceForm((p) => ({ ...p, image_url: url }))}
                  fallbackLabel={serviceForm.name || 'Service'}
                />

                <div className={common.fieldGroup} style={{ maxWidth: 220 }}>
                  <label className={common.label} htmlFor="svc-status">Status</label>
                  <select
                    id="svc-status"
                    className={common.select}
                    value={serviceForm.status}
                    onChange={(e) => setServiceForm((p) => ({ ...p, status: e.target.value }))}
                  >
                    <option value="active">Active (Published)</option>
                    <option value="draft">Draft (Hidden)</option>
                    <option value="inactive">Paused</option>
                  </select>
                </div>
              </div>
            )}

            {serviceSection === 'pricing' && (
              <div className={adminStyles.formGrid}>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="svc-price">
                    {offeringCfg.priceLabel || 'Base Price'} ({serviceForm.currency}) <span className={common.requiredMark}>*</span>
                  </label>
                  <input
                    id="svc-price"
                    type="number"
                    min="0"
                    step="0.01"
                    className={common.input}
                    placeholder={isRoomPreset ? 'e.g., 189.00' : 'e.g., 120.00'}
                    value={serviceForm.priceMajor}
                    onChange={(e) => { setServiceForm((p) => ({ ...p, priceMajor: e.target.value })); clearFieldError('priceMajor'); clearFieldError('price_minor'); }}
                  />
                  {(fieldErrors.priceMajor || fieldErrors.price_minor) && (
                    <span className={common.errorText} style={{ fontSize: '0.75rem' }}>{fieldErrors.priceMajor || fieldErrors.price_minor}</span>
                  )}
                </div>
                {isRoomPreset || serviceForm.booking_format === 'date_range' ? (
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="svc-wknd-price">Weekend Nightly Rate (Optional)</label>
                    <input
                      id="svc-wknd-price"
                      type="number"
                      min="0"
                      step="0.01"
                      className={common.input}
                      placeholder="Fri/Sat rate override"
                      value={serviceForm.weekendPriceMajor}
                      onChange={(e) => setServiceForm((p) => ({ ...p, weekendPriceMajor: e.target.value }))}
                    />
                  </div>
                ) : (
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="svc-duration">
                      Duration (minutes) <span className={common.requiredMark}>*</span>
                    </label>
                    <input
                      id="svc-duration"
                      type="number"
                      min="5"
                      step="5"
                      className={common.input}
                      placeholder="e.g., 60"
                      value={serviceForm.duration_minutes}
                      onChange={(e) => { setServiceForm((p) => ({ ...p, duration_minutes: e.target.value })); clearFieldError('duration_minutes'); }}
                    />
                    {fieldErrors.duration_minutes && (
                      <span className={common.errorText} style={{ fontSize: '0.75rem' }}>{fieldErrors.duration_minutes}</span>
                    )}
                  </div>
                )}
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="svc-unit">Pricing Unit (Charge Per)</label>
                  <select
                    id="svc-unit"
                    className={common.select}
                    value={serviceForm.reservation_unit}
                    onChange={(e) => setServiceForm((p) => ({ ...p, reservation_unit: e.target.value }))}
                  >
                    {(offeringCfg.allowedUnits || Object.keys(ALL_UNIT_LABELS)).map((u) => (
                      <option key={u} value={u}>{ALL_UNIT_LABELS[u] || u}</option>
                    ))}
                  </select>
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="svc-pmodel">Pricing Model</label>
                  <select
                    id="svc-pmodel"
                    className={common.select}
                    value={serviceForm.pricing_type}
                    onChange={(e) => setServiceForm((p) => ({ ...p, pricing_type: e.target.value }))}
                  >
                    <option value="fixed">Fixed Price</option>
                    <option value="starting_from">Starting From</option>
                    <option value="per_person">Quantity / Per Person</option>
                    <option value="free">Free Service</option>
                    <option value="custom_quote">Custom Quote</option>
                  </select>
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="svc-deposit">Deposit Override (%)</label>
                  <input
                    id="svc-deposit"
                    type="number"
                    min="0"
                    max="100"
                    className={common.input}
                    placeholder="Leave blank for business default"
                    value={serviceForm.depositPct}
                    onChange={(e) => { setServiceForm((p) => ({ ...p, depositPct: e.target.value })); clearFieldError('depositPct'); clearFieldError('deposit_override_bps'); }}
                  />
                  {(fieldErrors.depositPct || fieldErrors.deposit_override_bps) && (
                    <span className={common.errorText} style={{ fontSize: '0.75rem' }}>{fieldErrors.depositPct || fieldErrors.deposit_override_bps}</span>
                  )}
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="svc-taxcat">Tax Category (Optional)</label>
                  <input
                    id="svc-taxcat"
                    className={common.input}
                    placeholder="e.g., Standard, Exempt"
                    value={serviceForm.tax_category}
                    onChange={(e) => setServiceForm((p) => ({ ...p, tax_category: e.target.value }))}
                  />
                </div>
              </div>
            )}

            {serviceSection === 'occupancy' && (
              <div className={adminStyles.formGrid}>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="rm-base-occ">Base Occupancy (Guests Included)</label>
                  <input id="rm-base-occ" type="number" min="1" className={common.input} value={serviceForm.base_occupancy} onChange={(e) => setServiceForm((p) => ({ ...p, base_occupancy: e.target.value }))} />
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="rm-max-adults">Max Adults</label>
                  <input id="rm-max-adults" type="number" min="1" className={common.input} value={serviceForm.max_adults} onChange={(e) => setServiceForm((p) => ({ ...p, max_adults: e.target.value }))} />
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="rm-max-children">Max Children</label>
                  <input id="rm-max-children" type="number" min="0" className={common.input} value={serviceForm.max_children} onChange={(e) => setServiceForm((p) => ({ ...p, max_children: e.target.value }))} />
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="rm-extra-guest">Extra Guest Fee / Night ({serviceForm.currency})</label>
                  <input id="rm-extra-guest" type="number" min="0" step="0.01" className={common.input} placeholder="0.00" value={serviceForm.extra_guest_fee_major} onChange={(e) => setServiceForm((p) => ({ ...p, extra_guest_fee_major: e.target.value }))} />
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="rm-beds">Bed Configuration</label>
                  <input id="rm-beds" className={common.input} placeholder="e.g., 1 King Bed or 2 Queen Beds" value={serviceForm.bed_configuration} onChange={(e) => setServiceForm((p) => ({ ...p, bed_configuration: e.target.value }))} />
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="rm-size">Room Size (m²)</label>
                  <input id="rm-size" type="number" min="1" className={common.input} placeholder="e.g., 38" value={serviceForm.room_size_sqm} onChange={(e) => setServiceForm((p) => ({ ...p, room_size_sqm: e.target.value }))} />
                </div>
              </div>
            )}

            {serviceSection === 'stay' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className={adminStyles.formGrid}>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="rm-ci">Check-in Time</label>
                    <input id="rm-ci" type="time" className={common.input} value={serviceForm.check_in_time} onChange={(e) => setServiceForm((p) => ({ ...p, check_in_time: e.target.value }))} />
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="rm-co">Check-out Time</label>
                    <input id="rm-co" type="time" className={common.input} value={serviceForm.check_out_time} onChange={(e) => setServiceForm((p) => ({ ...p, check_out_time: e.target.value }))} />
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="rm-min-stay">Minimum Stay (nights)</label>
                    <input id="rm-min-stay" type="number" min="1" className={common.input} value={serviceForm.min_stay_nights} onChange={(e) => setServiceForm((p) => ({ ...p, min_stay_nights: e.target.value }))} />
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="rm-max-stay">Maximum Stay (nights, optional)</label>
                    <input id="rm-max-stay" type="number" min="1" className={common.input} placeholder="Unlimited" value={serviceForm.max_stay_nights} onChange={(e) => setServiceForm((p) => ({ ...p, max_stay_nights: e.target.value }))} />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 18, padding: 12, background: 'var(--ub-surface-subtle)', borderRadius: 'var(--ub-radius-sm)' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}>
                    <input type="checkbox" checked={Boolean(serviceForm.smoking_allowed)} onChange={(e) => setServiceForm((p) => ({ ...p, smoking_allowed: e.target.checked }))} />
                    Smoking Allowed
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}>
                    <input type="checkbox" checked={Boolean(serviceForm.pets_allowed)} onChange={(e) => setServiceForm((p) => ({ ...p, pets_allowed: e.target.checked }))} />
                    Pets Allowed
                  </label>
                </div>
              </div>
            )}

            {serviceSection === 'amenities' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="rm-amenities">Room Amenities (comma-separated)</label>
                  <textarea
                    id="rm-amenities"
                    rows={3}
                    className={common.textarea}
                    placeholder="Wi-Fi, Air Conditioning, Private Bathroom, Smart TV"
                    value={serviceForm.amenitiesText}
                    onChange={(e) => setServiceForm((p) => ({ ...p, amenitiesText: e.target.value }))}
                  />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {(offeringCfg.defaultAmenities || DEFAULT_OFFERING_META.defaultAmenities).map((am) => {
                    const current = String(serviceForm.amenitiesText || '').split(',').map((x) => x.trim()).filter(Boolean);
                    const has = current.includes(am);
                    return (
                      <button
                        key={am}
                        type="button"
                        className={has ? common.btnPrimary : common.btnSecondary}
                        style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem' }}
                        onClick={() => {
                          const next = has ? current.filter((x) => x !== am) : [...current, am];
                          setServiceForm((p) => ({ ...p, amenitiesText: next.join(', ') }));
                        }}
                      >
                        {has ? '✓ ' : '+ '}{am}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {serviceSection === 'booking' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className={adminStyles.formGrid}>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="svc-fmt">Booking Format</label>
                    <select
                      id="svc-fmt"
                      className={common.select}
                      value={serviceForm.booking_format}
                      onChange={(e) => setServiceForm((p) => ({ ...p, booking_format: e.target.value }))}
                    >
                      {(offeringCfg.allowedFormats || Object.keys(ALL_FORMAT_LABELS)).map((f) => (
                        <option key={f} value={f}>{ALL_FORMAT_LABELS[f] || f}</option>
                      ))}
                    </select>
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="svc-deliv">Delivery Method</label>
                    <select
                      id="svc-deliv"
                      className={common.select}
                      value={serviceForm.delivery_method}
                      onChange={(e) => setServiceForm((p) => ({ ...p, delivery_method: e.target.value }))}
                    >
                      <option value="in_person">In Person</option>
                      <option value="online">Online</option>
                      <option value="customer_location">At Customer Location</option>
                      <option value="hybrid">In Person or Online</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 12, background: 'var(--ub-surface-subtle)', borderRadius: 'var(--ub-radius-sm)' }}>
                  <div className={common.label}>Fulfillment Requirements</div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(serviceForm.requires_staff)}
                      onChange={(e) => setServiceForm((p) => ({ ...p, requires_staff: e.target.checked }))}
                    />
                    Requires Staff Member (stylist, doctor, instructor, technician)
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(serviceForm.requires_resource)}
                      onChange={(e) => setServiceForm((p) => ({ ...p, requires_resource: e.target.checked }))}
                    />
                    Requires Resource (chair, room, bay, vehicle, court)
                  </label>
                  {(fieldErrors.requires_staff || fieldErrors.requires_resource) && (
                    <span className={common.errorText} style={{ fontSize: '0.75rem' }}>{fieldErrors.requires_staff || fieldErrors.requires_resource}</span>
                  )}
                </div>

                <div className={adminStyles.formGrid}>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="svc-bbefore">Buffer Before (min)</label>
                    <input
                      id="svc-bbefore"
                      type="number"
                      min="0"
                      className={common.input}
                      value={serviceForm.buffer_before_minutes}
                      onChange={(e) => { setServiceForm((p) => ({ ...p, buffer_before_minutes: e.target.value })); clearFieldError('buffer_before_minutes'); }}
                    />
                    {fieldErrors.buffer_before_minutes && (
                      <span className={common.errorText} style={{ fontSize: '0.75rem' }}>{fieldErrors.buffer_before_minutes}</span>
                    )}
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="svc-bafter">Buffer After / Cleanup (min)</label>
                    <input
                      id="svc-bafter"
                      type="number"
                      min="0"
                      className={common.input}
                      value={serviceForm.buffer_after_minutes}
                      onChange={(e) => { setServiceForm((p) => ({ ...p, buffer_after_minutes: e.target.value })); clearFieldError('buffer_after_minutes'); }}
                    />
                    {fieldErrors.buffer_after_minutes && (
                      <span className={common.errorText} style={{ fontSize: '0.75rem' }}>{fieldErrors.buffer_after_minutes}</span>
                    )}
                  </div>
                  {(serviceForm.booking_format === 'group_session' || serviceForm.booking_format === 'event') && (
                    <>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="svc-mincap">Minimum Capacity</label>
                        <input
                          id="svc-mincap"
                          type="number"
                          min="1"
                          className={common.input}
                          value={serviceForm.min_capacity}
                          onChange={(e) => { setServiceForm((p) => ({ ...p, min_capacity: e.target.value })); clearFieldError('min_capacity'); }}
                        />
                        {fieldErrors.min_capacity && (
                          <span className={common.errorText} style={{ fontSize: '0.75rem' }}>{fieldErrors.min_capacity}</span>
                        )}
                      </div>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="svc-cap">Maximum Capacity <span className={common.requiredMark}>*</span></label>
                        <input
                          id="svc-cap"
                          type="number"
                          min="2"
                          className={common.input}
                          value={serviceForm.max_capacity}
                          onChange={(e) => { setServiceForm((p) => ({ ...p, max_capacity: e.target.value })); clearFieldError('max_capacity'); }}
                        />
                        {fieldErrors.max_capacity && (
                          <span className={common.errorText} style={{ fontSize: '0.75rem' }}>{fieldErrors.max_capacity}</span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {serviceSection === 'advanced' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className={adminStyles.formGrid}>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="svc-code">Custom {offeringCfg.codeLabel || 'Service Code'} (Optional)</label>
                    <input
                      id="svc-code"
                      className={common.input}
                      placeholder={offeringCfg.placeholders?.codeExample || 'Auto-generated (e.g., SVC-COR-001)'}
                      value={serviceForm.code}
                      onChange={(e) => setServiceForm((p) => ({ ...p, code: e.target.value }))}
                    />
                    <span style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                      Leave blank to auto-generate a unique readable code.
                    </span>
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="svc-notice">Min Booking Notice (min)</label>
                    <input
                      id="svc-notice"
                      type="number"
                      min="0"
                      className={common.input}
                      placeholder="Business default"
                      value={serviceForm.min_notice_minutes}
                      onChange={(e) => setServiceForm((p) => ({ ...p, min_notice_minutes: e.target.value }))}
                    />
                  </div>
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="svc-inst">Customer Instructions (Optional)</label>
                  <textarea
                    id="svc-inst"
                    className={common.textarea}
                    placeholder={offeringCfg.placeholders?.instructions || 'e.g., Please arrive 10 minutes before your scheduled time.'}
                    value={serviceForm.instructions}
                    onChange={(e) => setServiceForm((p) => ({ ...p, instructions: e.target.value }))}
                  />
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(serviceForm.online_visible)}
                    onChange={(e) => setServiceForm((p) => ({ ...p, online_visible: e.target.checked }))}
                  />
                  Visible for customer online booking
                </label>
              </div>
            )}

            {serviceSection === 'review' && (() => {
              const reviewErrors = validateServiceForm(serviceForm, { asDraft: false });
              const reviewKeys = Object.keys(reviewErrors);
              const catName = categories.find((c) => String(c.id) === String(serviceForm.category_id))?.name || 'Uncategorized';
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {reviewKeys.length > 0 ? (
                    <div className={common.card} style={{ padding: 12, borderLeftWidth: 3, borderLeftStyle: 'solid', borderLeftColor: 'var(--ub-danger)', fontSize: '0.8125rem' }}>
                      <strong style={{ color: 'var(--ub-danger)' }}>{reviewKeys.length} item(s) must be completed before publishing:</strong>
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                        {reviewKeys.map((k) => (
                          <li key={k}>
                            {reviewErrors[k]}{' '}
                            <button
                              type="button"
                              style={{ background: 'none', borderWidth: 0, color: 'var(--ub-accent)', cursor: 'pointer', padding: 0, textDecoration: 'underline', fontSize: '0.78rem' }}
                              onClick={() => setServiceSection(FIELD_TO_SECTION[k] || 'basic')}
                            >
                              Go to step
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className={common.card} style={{ padding: 12, borderLeftWidth: 3, borderLeftStyle: 'solid', borderLeftColor: 'var(--ub-success)', fontSize: '0.8125rem', color: 'var(--ub-success)' }}>
                      All required sections are complete and ready to publish.
                    </div>
                  )}
                  <div className={adminStyles.formGrid} style={{ fontSize: '0.8125rem' }}>
                    <div className={common.card} style={{ padding: 12 }}>
                      <div style={{ fontWeight: 600, marginBottom: 6 }}>Basic Info</div>
                      <div><strong>Name:</strong> {serviceForm.name || '—'}</div>
                      <div><strong>Category:</strong> {catName}</div>
                      <div><strong>Code:</strong> <span className={common.mono}>{serviceForm.code || 'Auto-generated'}</span></div>
                      <div><strong>Status:</strong> {serviceForm.status}</div>
                    </div>
                    <div className={common.card} style={{ padding: 12 }}>
                      <div style={{ fontWeight: 600, marginBottom: 6 }}>Pricing & Duration</div>
                      <div><strong>Price:</strong> {serviceForm.pricing_type === 'free' ? 'Free' : formatMoney(Math.round(Number(serviceForm.priceMajor || 0) * 100), serviceForm.currency)}</div>
                      <div><strong>Duration:</strong> {serviceForm.duration_minutes} min</div>
                      <div><strong>Unit / Model:</strong> {pricingUnitDisplay(serviceForm.reservation_unit)} · {serviceForm.pricing_type}</div>
                      <div><strong>Deposit Override:</strong> {serviceForm.depositPct !== '' ? `${serviceForm.depositPct}%` : 'Business default'}</div>
                    </div>
                    <div className={common.card} style={{ padding: 12 }}>
                      <div style={{ fontWeight: 600, marginBottom: 6 }}>Booking Rules</div>
                      <div><strong>Format:</strong> {bookingFormatDisplay(serviceForm.booking_format)}</div>
                      <div><strong>Delivery:</strong> {deliveryMethodDisplay(serviceForm.delivery_method)}</div>
                      <div><strong>Requirements:</strong> {[serviceForm.requires_staff && 'Staff', serviceForm.requires_resource && 'Resource'].filter(Boolean).join(', ') || 'None'}</div>
                      <div><strong>Buffers:</strong> {serviceForm.buffer_before_minutes}m before / {serviceForm.buffer_after_minutes}m after</div>
                      {(serviceForm.booking_format === 'group_session' || serviceForm.booking_format === 'event') && (
                        <div><strong>Capacity:</strong> {serviceForm.min_capacity}–{serviceForm.max_capacity}</div>
                      )}
                    </div>
                    <div className={common.card} style={{ padding: 12 }}>
                      <div style={{ fontWeight: 600, marginBottom: 6 }}>Advanced</div>
                      <div><strong>Min Notice:</strong> {serviceForm.min_notice_minutes !== '' ? `${serviceForm.min_notice_minutes} min` : 'Business default'}</div>
                      <div><strong>Max Advance:</strong> {serviceForm.max_advance_days !== '' ? `${serviceForm.max_advance_days} days` : 'Business default'}</div>
                      <div><strong>Online Visible:</strong> {serviceForm.online_visible ? 'Yes' : 'No'}</div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginTop: 22, paddingTop: 14, borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--ub-border)' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={common.btnSecondary}
                  disabled={serviceSection === 'basic'}
                  onClick={() => goStep(-1)}
                >
                  <ChevronLeft size={14} /> Back
                </button>
                {serviceSection !== 'review' && (
                  <button
                    type="button"
                    className={common.btnSecondary}
                    onClick={() => goStep(1)}
                  >
                    Next <ChevronRight size={14} />
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className={common.btnSecondary} onClick={() => setServiceModalOpen(false)} disabled={savingService}>
                  Cancel
                </button>
                <button type="button" className={common.btnSecondary} onClick={handleSaveDraft} disabled={savingService}>
                  {savingService ? 'Saving...' : 'Save as Draft'}
                </button>
                <button type="submit" className={common.btnPrimary} disabled={savingService}>
                  {savingService ? 'Saving...' : serviceForm.id && serviceForm.status !== 'draft' ? 'Save Changes' : 'Create & Publish'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ADD / EDIT CATEGORY MODAL */}
      {categoryModalOpen && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label={categoryForm.id ? 'Edit Category' : 'Add Category'}>
          <form className={common.modalPanel} onSubmit={handleSaveCategorySubmit}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 className={common.title} style={{ fontSize: '1.25rem' }}>
                {categoryForm.id ? 'Edit Category' : 'Add Category'}
              </h3>
              <button type="button" className={common.btnGhost} onClick={() => setCategoryModalOpen(false)} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="cat-name">
                  Category Name <span className={common.requiredMark}>*</span>
                </label>
                <input
                  id="cat-name"
                  className={common.input}
                  placeholder={offeringCfg.placeholders?.categoryName || 'e.g., Core Services'}
                  value={categoryForm.name}
                  onChange={(e) => setCategoryForm((p) => ({ ...p, name: e.target.value }))}
                  required
                />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="cat-desc">Description</label>
                <input
                  id="cat-desc"
                  className={common.input}
                  placeholder="Describe the services inside this category"
                  value={categoryForm.description}
                  onChange={(e) => setCategoryForm((p) => ({ ...p, description: e.target.value }))}
                />
              </div>

              <div className={adminStyles.formGrid}>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="cat-parent">Parent Category (Optional)</label>
                  <select
                    id="cat-parent"
                    className={common.select}
                    value={categoryForm.parent_id}
                    onChange={(e) => setCategoryForm((p) => ({ ...p, parent_id: e.target.value }))}
                  >
                    <option value="">None (Top-level)</option>
                    {categories
                      .filter((c) => !categoryForm.id || Number(c.id) !== Number(categoryForm.id))
                      .map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                  </select>
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="cat-order">Display Order</label>
                  <input
                    id="cat-order"
                    type="number"
                    className={common.input}
                    value={categoryForm.sort_order}
                    onChange={(e) => setCategoryForm((p) => ({ ...p, sort_order: e.target.value }))}
                  />
                </div>
              </div>

              <ImagePickerField
                label="Category Image"
                value={categoryForm.image_url}
                onChange={(url) => setCategoryForm((p) => ({ ...p, image_url: url }))}
                fallbackLabel={categoryForm.name || 'Category'}
              />

              <div className={common.fieldGroup} style={{ maxWidth: 200 }}>
                <label className={common.label} htmlFor="cat-status">Status</label>
                <select
                  id="cat-status"
                  className={common.select}
                  value={categoryForm.status}
                  onChange={(e) => setCategoryForm((p) => ({ ...p, status: e.target.value }))}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Paused</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setCategoryModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className={common.btnPrimary} disabled={savingCategory}>
                {savingCategory ? 'Saving...' : categoryForm.id ? 'Save Category' : 'Add Category'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ARCHIVE SERVICE CONFIRM */}
      <ConfirmDialog
        open={Boolean(archiveServiceTarget)}
        title={`Archive "${archiveServiceTarget?.name || ''}"?`}
        message="This removes the service from new bookings while preserving historical booking and pricing snapshots."
        confirmLabel="Archive Service"
        destructive
        onConfirm={async () => {
          await onArchiveService(archiveServiceTarget.id);
          setArchiveServiceTarget(null);
        }}
        onCancel={() => setArchiveServiceTarget(null)}
      />

      {/* ARCHIVE CATEGORY WITH REASSIGNMENT GUARD */}
      {archiveCatTarget && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true">
          <div className={common.modalPanel} style={{ maxWidth: 480 }}>
            <h3 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 8 }}>
              Archive &ldquo;{archiveCatTarget.name}&rdquo;?
            </h3>
            {archiveTargetCount > 0 ? (
              <>
                <p style={{ fontSize: '0.875rem', color: 'var(--ub-text-muted)', marginTop: 0 }}>
                  This category contains <strong>{archiveTargetCount}</strong> active service(s). Choose another category to safely reassign them before archiving.
                </p>
                {otherCategories.length > 0 ? (
                  <div className={common.fieldGroup} style={{ marginTop: 12 }}>
                    <label className={common.label} htmlFor="cat-reassign">Reassign services to</label>
                    <select
                      id="cat-reassign"
                      className={common.select}
                      value={reassignCatId}
                      onChange={(e) => setReassignCatId(e.target.value)}
                    >
                      {otherCategories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className={common.errorText}>Create another category first so active services can be reassigned.</p>
                )}
              </>
            ) : (
              <p style={{ fontSize: '0.875rem', color: 'var(--ub-text-muted)', marginTop: 0 }}>
                No active services use this category. It can be safely archived.
              </p>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setArchiveCatTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className={common.btnDanger}
                disabled={archiveTargetCount > 0 && !reassignCatId}
                onClick={async () => {
                  await onDeleteCategory(archiveCatTarget.id, archiveTargetCount > 0 ? Number(reassignCatId) : null);
                  setArchiveCatTarget(null);
                }}
              >
                {archiveTargetCount > 0 ? 'Reassign & Archive' : 'Archive Category'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Service View Details Drawer */}
      <Drawer
        open={Boolean(detailService)}
        onClose={() => setDetailService(null)}
        title={detailService?.name || 'Service'}
        subtitle={detailService?.code || ''}
        size="lg"
        footer={
          detailService && (
            <>
              {onDuplicateService && (
                <button
                  type="button"
                  className={common.btnSecondary}
                  onClick={() => {
                    const id = detailService.id;
                    setDetailService(null);
                    onDuplicateService(id);
                  }}
                >
                  <Copy size={14} /> Duplicate as Draft
                </button>
              )}
              <button
                type="button"
                className={common.btnPrimary}
                onClick={() => {
                  const target = detailService;
                  setDetailService(null);
                  openEditService(target);
                }}
              >
                {detailService.status === 'draft' ? 'Review & Publish' : 'Edit Service'}
              </button>
            </>
          )
        }
      >
        {detailService && (() => {
          const mapped = legacyToFormat(detailService.booking_mode, detailService.delivery_type);
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {detailService.image_url && (
                <div style={{ borderRadius: 'var(--ub-radius-md)', overflow: 'hidden', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--ub-border)' }}>
                  <MediaFrame src={detailService.image_url} alt={detailService.name} fallbackLabel={detailService.name} height={180} />
                </div>
              )}
              <div className={adminStyles.formGrid} style={{ fontSize: '0.85rem' }}>
                <div><strong>Status:</strong> {detailService.status === 'draft' ? 'Draft (Hidden)' : statusDisplay(detailService.status).label}</div>
                <div><strong>Category:</strong> {detailService.category_name || 'Uncategorized'}</div>
                <div><strong>Price:</strong> <span className={common.mono}>{formatMoney(detailService.price_minor, detailService.currency)}</span> ({pricingUnitDisplay(detailService.reservation_unit)})</div>
                {detailService.booking_mode === 'overnight' || detailService.reservation_unit === 'night' || isRoomPreset ? (
                  <>
                    <div><strong>Occupancy:</strong> {detailService.max_adults || detailService.extension?.max_adults || 2} adults{(detailService.max_children || detailService.extension?.max_children) ? `, ${detailService.max_children || detailService.extension?.max_children} children` : ''}</div>
                    <div><strong>Check-in / Out:</strong> {detailService.check_in_time || detailService.extension?.check_in_time || '15:00'} / {detailService.check_out_time || detailService.extension?.check_out_time || '11:00'}</div>
                    <div><strong>Min Stay:</strong> {detailService.min_stay_nights || detailService.extension?.min_stay_nights || 1} night(s)</div>
                    {(detailService.bed_configuration || detailService.extension?.bed_configuration) && (
                      <div><strong>Beds:</strong> {detailService.bed_configuration || detailService.extension?.bed_configuration}</div>
                    )}
                  </>
                ) : (
                  <div><strong>Duration:</strong> {detailService.duration_minutes} min</div>
                )}
                <div><strong>Format:</strong> {bookingFormatDisplay(detailService.booking_format || mapped.booking_format)}</div>
                <div><strong>Delivery:</strong> {deliveryMethodDisplay(detailService.delivery_method || mapped.delivery_method)}</div>
                <div><strong>Buffers:</strong> {detailService.buffer_before_minutes || 0}m before / {detailService.buffer_after_minutes || 0}m after</div>
                <div><strong>Online Booking:</strong> {detailService.online_visible ? 'Visible' : 'Hidden'}</div>
                <div><strong>Requires:</strong> {[detailService.requires_staff && 'Staff', detailService.requires_resource && 'Resource'].filter(Boolean).join(', ') || 'None'}</div>
                <div><strong>Capacity:</strong> {detailService.min_capacity ?? 1}–{detailService.max_capacity ?? 1}</div>
              </div>
              {detailService.description && (
                <div>
                  <h4 style={{ margin: '0 0 4px', fontSize: '0.875rem' }}>Description</h4>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ub-text-muted)' }}>{detailService.description}</p>
                </div>
              )}
              {detailService.instructions && (
                <div>
                  <h4 style={{ margin: '0 0 4px', fontSize: '0.875rem' }}>Customer Instructions</h4>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ub-text-muted)' }}>{detailService.instructions}</p>
                </div>
              )}
            </div>
          );
        })()}
      </Drawer>

      {/* Category View Details Drawer */}
      <Drawer
        open={Boolean(detailCategory)}
        onClose={() => setDetailCategory(null)}
        title={detailCategory?.name || 'Category'}
        subtitle="Category Details"
        size="md"
        footer={
          detailCategory && (
            <button
              type="button"
              className={common.btnPrimary}
              onClick={() => {
                const target = detailCategory;
                setDetailCategory(null);
                openEditCategory(target);
              }}
            >
              Edit Category
            </button>
          )
        }
      >
        {detailCategory && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: '0.85rem' }}>
            <div><strong>Status:</strong> {detailCategory.status === 'inactive' || detailCategory.is_active === false ? 'Paused' : 'Active'}</div>
            <div><strong>Parent:</strong> {categories.find((x) => Number(x.id) === Number(detailCategory.parent_id))?.name || 'Top-level'}</div>
            <div><strong>Active Services:</strong> {serviceCountByCat.get(Number(detailCategory.id)) || 0}</div>
            <div><strong>Display Order:</strong> {detailCategory.sort_order ?? 0}</div>
            {detailCategory.description && (
              <div>
                <strong>Description:</strong>
                <p style={{ margin: '4px 0 0', color: 'var(--ub-text-muted)' }}>{detailCategory.description}</p>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
