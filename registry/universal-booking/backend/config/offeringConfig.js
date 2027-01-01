/**
 * Centralized preset-aware offering/service/room-type configuration.
 * Drives both backend validation (`adminController.saveService`, `publicController.getPublicConfig`)
 * and frontend catalog forms (`AdminCatalogManager`) without duplicating industry rules.
 */

export const ALL_RESERVATION_UNITS = [
  { value: 'appointment', label: 'Per appointment' },
  { value: 'session', label: 'Per session' },
  { value: 'hour', label: 'Per hour' },
  { value: 'day', label: 'Per day' },
  { value: 'night', label: 'Per night' },
  { value: 'ticket', label: 'Per ticket' },
  { value: 'person', label: 'Per person' },
  { value: 'package', label: 'Per package' },
];

export const ALL_PRICING_TYPES = [
  { value: 'fixed', label: 'Fixed Price' },
  { value: 'starting_from', label: 'Starting From' },
  { value: 'per_person', label: 'Quantity / Per Person' },
  { value: 'free', label: 'Free Service' },
  { value: 'custom_quote', label: 'Custom Quote' },
];

export const ALL_BOOKING_FORMATS = [
  { value: 'individual', label: 'Individual (1-on-1)' },
  { value: 'group_session', label: 'Group Session' },
  { value: 'event', label: 'Event / Ticketed' },
  { value: 'date_range', label: 'Date Range (Multi-Day / Overnight)' },
];

const DEFAULT_OFFERING_CONFIG = {
  entitySingular: 'Service',
  entityPlural: 'Services',
  codeLabel: 'Service Code',
  createTitle: 'Create Service',
  editTitle: 'Edit Service',
  priceLabel: 'Base Price',
  durationLabel: 'Duration (minutes)',
  durationRequired: true,
  showDuration: true,
  defaultDurationMinutes: 60,
  defaultUnit: 'appointment',
  defaultFormat: 'individual',
  defaultPricingType: 'fixed',
  defaultRequiresStaff: true,
  defaultRequiresResource: false,
  allowedUnits: ['appointment', 'session', 'hour', 'day', 'person', 'package'],
  allowedPricingTypes: ['fixed', 'starting_from', 'per_person', 'free', 'custom_quote'],
  allowedFormats: ['individual', 'group_session', 'event', 'date_range'],
  sections: [
    { id: 'basic', label: 'Basic Info' },
    { id: 'pricing', label: 'Pricing & Duration' },
    { id: 'booking', label: 'Booking Rules' },
    { id: 'advanced', label: 'Advanced' },
    { id: 'review', label: 'Review' },
  ],
  tableColumns: {
    offering: 'Service',
    metric: 'Duration',
    price: 'Price',
  },
  defaultRatePlans: [],
  defaultAmenities: [],
  pricingUnitLabel: 'Per Appointment',
  placeholders: {
    offeringName: 'e.g., Standard Service',
    categoryName: 'e.g., Core Services',
    codeExample: 'Auto-generated (e.g., SVC-COR-001)',
    instructions: 'e.g., Please arrive 10 minutes before your scheduled time.',
  },
  packageTerms: {
    packageSingular: 'Package',
    packagePlural: 'Packages',
    passSingular: 'Multi-Visit Pass',
    offerSingular: 'Offer',
  },
  blockReasons: {
    staff: ['Time Off / Leave', 'Break', 'Training', 'Unavailable'],
    resource: ['Maintenance', 'Cleaning / Prep', 'Out of Order', 'Reserved'],
    branch: ['Closure', 'Public Holiday', 'Private Event', 'Maintenance'],
  },
};

const PRESET_OFFERING_OVERRIDES = {
  'salon-spa': {
    entitySingular: 'Treatment',
    entityPlural: 'Treatments',
    codeLabel: 'Treatment Code',
    createTitle: 'Create Treatment',
    editTitle: 'Edit Treatment',
    allowedUnits: ['appointment', 'session', 'package'],
    allowedFormats: ['individual', 'group_session'],
    defaultUnit: 'appointment',
    defaultFormat: 'individual',
    defaultRequiresStaff: true,
    defaultRequiresResource: false,
    pricingUnitLabel: 'Per Appointment',
    placeholders: {
      offeringName: 'e.g., Hydra Facial',
      categoryName: 'e.g., Skin Care',
      codeExample: 'Auto-generated (e.g., SAL-SKN-001)',
      instructions: 'e.g., Please arrive 10 minutes early for skin consultation.',
    },
  },
  'hospital-clinic': {
    entitySingular: 'Consultation',
    entityPlural: 'Consultations',
    codeLabel: 'Consultation Code',
    createTitle: 'Create Consultation',
    editTitle: 'Edit Consultation',
    allowedUnits: ['appointment', 'session'],
    allowedFormats: ['individual'],
    defaultUnit: 'appointment',
    defaultFormat: 'individual',
    defaultRequiresStaff: true,
    defaultRequiresResource: true,
    pricingUnitLabel: 'Per Consultation',
    placeholders: {
      offeringName: 'e.g., General Physician Consultation',
      categoryName: 'e.g., Outpatient Care',
      codeExample: 'Auto-generated (e.g., CLN-GEN-001)',
      instructions: 'e.g., Please bring prior prescriptions or lab reports.',
    },
  },
  'dental-clinic': {
    entitySingular: 'Procedure',
    entityPlural: 'Procedures',
    codeLabel: 'Procedure Code',
    createTitle: 'Create Procedure',
    editTitle: 'Edit Procedure',
    allowedUnits: ['appointment', 'session', 'package'],
    allowedFormats: ['individual'],
    defaultUnit: 'appointment',
    defaultFormat: 'individual',
    defaultRequiresStaff: true,
    defaultRequiresResource: true,
  },
  'consultation-professional': {
    entitySingular: 'Session',
    entityPlural: 'Sessions',
    codeLabel: 'Session Code',
    createTitle: 'Create Session',
    editTitle: 'Edit Session',
    allowedUnits: ['session', 'hour', 'appointment', 'package'],
    allowedFormats: ['individual', 'group_session'],
    defaultUnit: 'session',
    defaultFormat: 'individual',
    defaultRequiresStaff: true,
    defaultRequiresResource: false,
  },
  'gym-fitness': {
    entitySingular: 'Class / Session',
    entityPlural: 'Classes & Training',
    codeLabel: 'Class Code',
    createTitle: 'Create Class / Session',
    editTitle: 'Edit Class / Session',
    allowedUnits: ['session', 'person', 'package', 'ticket'],
    allowedFormats: ['group_session', 'individual', 'event'],
    defaultUnit: 'session',
    defaultFormat: 'group_session',
    defaultRequiresStaff: true,
    defaultRequiresResource: true,
  },
  'hotel-accommodation': {
    entitySingular: 'Room Type',
    entityPlural: 'Room Types',
    codeLabel: 'Room Type Code',
    createTitle: 'Create Room Type',
    editTitle: 'Edit Room Type',
    priceLabel: 'Nightly Base Rate',
    durationLabel: 'Stay Basis',
    durationRequired: false,
    showDuration: false,
    defaultDurationMinutes: 1440,
    defaultUnit: 'night',
    defaultFormat: 'date_range',
    defaultPricingType: 'fixed',
    defaultRequiresStaff: false,
    defaultRequiresResource: true,
    allowedUnits: ['night', 'day', 'package'],
    allowedPricingTypes: ['fixed', 'starting_from', 'per_person', 'custom_quote'],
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
    tableColumns: {
      offering: 'Room Type',
      metric: 'Occupancy & Stay',
      price: 'Nightly Rate',
    },
    pricingUnitLabel: 'Per Night',
    placeholders: {
      offeringName: 'e.g., Deluxe King Suite',
      categoryName: 'e.g., Suites & Villas',
      codeExample: 'Auto-generated (e.g., HTL-DLX-001)',
      instructions: 'e.g., Check-in starts at 15:00. Photo ID required at reception.',
    },
    blockReasons: {
      staff: ['Day Off', 'Training', 'Unavailable'],
      resource: ['Maintenance', 'Deep Cleaning', 'Renovation', 'Out of Order', 'Reserved'],
      branch: ['Property Closure', 'Private Buyout', 'Maintenance'],
    },
    defaultRatePlans: [
      { variantKey: 'room-only', label: 'Room Only', priceDeltaMinor: 0, refundable: true },
      { variantKey: 'breakfast', label: 'With Breakfast', priceDeltaMinor: 3200, refundable: true },
      { variantKey: 'flexible', label: 'Flexible Cancellation', priceDeltaMinor: 2000, refundable: true },
    ],
    defaultAmenities: [
      'Wi-Fi',
      'Air Conditioning',
      'Private Bathroom',
      'Smart TV',
      'Coffee Maker',
      'Mini Fridge',
      'Work Desk',
      'Room Safe',
    ],
    defaultCheckInTime: '15:00',
    defaultCheckOutTime: '11:00',
  },
  'car-wash-detailing': {
    entitySingular: 'Wash Service',
    entityPlural: 'Wash Services',
    codeLabel: 'Service Code',
    createTitle: 'Create Wash Service',
    editTitle: 'Edit Wash Service',
    allowedUnits: ['appointment', 'package'],
    allowedFormats: ['individual'],
    defaultUnit: 'appointment',
    defaultFormat: 'individual',
    defaultRequiresStaff: false,
    defaultRequiresResource: true,
    pricingUnitLabel: 'Per Vehicle',
    placeholders: {
      offeringName: 'e.g., Full Exterior & Interior Wash',
      categoryName: 'e.g., Exterior Washes',
      codeExample: 'Auto-generated (e.g., CW-EXT-001)',
      instructions: 'e.g., Please remove loose valuables before entering the wash bay.',
    },
    packageTerms: {
      packageSingular: 'Wash Package',
      packagePlural: 'Wash Packages',
      passSingular: 'Multi-Visit Wash Pass',
      offerSingular: 'Offer',
    },
    blockReasons: {
      staff: ['Leave / Day Off', 'Break', 'Training'],
      resource: ['Bay Maintenance', 'Equipment Repair', 'Cleaning', 'Out of Service'],
      branch: ['Station Closure', 'Holiday', 'Private Fleet Block'],
    },
  },
  'auto-workshop': {
    entitySingular: 'Repair Service',
    entityPlural: 'Repair Services',
    codeLabel: 'Service Code',
    createTitle: 'Create Repair Service',
    editTitle: 'Edit Repair Service',
    allowedUnits: ['appointment', 'hour', 'package'],
    allowedFormats: ['individual'],
    defaultUnit: 'appointment',
    defaultFormat: 'individual',
    defaultRequiresStaff: true,
    defaultRequiresResource: true,
    pricingUnitLabel: 'Per Job',
    placeholders: {
      offeringName: 'e.g., Brake Pad Replacement',
      categoryName: 'e.g., Maintenance & Brakes',
      codeExample: 'Auto-generated (e.g., AW-BRK-001)',
      instructions: 'e.g., Please bring your vehicle registration and service log.',
    },
  },
  'car-vehicle-rental': {
    entitySingular: 'Vehicle Class',
    entityPlural: 'Vehicle Classes',
    codeLabel: 'Vehicle Class Code',
    createTitle: 'Create Vehicle Class',
    editTitle: 'Edit Vehicle Class',
    priceLabel: 'Daily Rate',
    durationRequired: false,
    showDuration: false,
    defaultDurationMinutes: 1440,
    defaultUnit: 'day',
    defaultFormat: 'date_range',
    defaultRequiresStaff: false,
    defaultRequiresResource: true,
    allowedUnits: ['day', 'hour', 'package'],
    allowedFormats: ['date_range', 'individual'],
    tableColumns: {
      offering: 'Vehicle Class',
      metric: 'Rental Basis',
      price: 'Daily Rate',
    },
    pricingUnitLabel: 'Per Day',
    placeholders: {
      offeringName: 'e.g., Economy Compact Car',
      categoryName: 'e.g., Cars & SUVs',
      codeExample: 'Auto-generated (e.g., VR-ECO-001)',
      instructions: 'e.g., Valid driver license required at pickup counter.',
    },
    blockReasons: {
      staff: ['Shift Off', 'Training', 'Leave'],
      resource: ['Scheduled Service', 'Inspection', 'Cleaning / Turnaround', 'Out of Fleet'],
      branch: ['Branch Closure', 'Holiday', 'Inventory Audit'],
    },
  },
  'equipment-rental': {
    entitySingular: 'Rental Item',
    entityPlural: 'Rental Items',
    codeLabel: 'Item Code',
    createTitle: 'Create Rental Item',
    editTitle: 'Edit Rental Item',
    durationRequired: false,
    showDuration: false,
    defaultUnit: 'day',
    defaultFormat: 'date_range',
    defaultRequiresStaff: false,
    defaultRequiresResource: true,
    allowedUnits: ['day', 'hour', 'package'],
    allowedFormats: ['date_range', 'individual'],
    pricingUnitLabel: 'Per Day',
    placeholders: {
      offeringName: 'e.g., 4K Cinema Camera Kit',
      categoryName: 'e.g., Production & AV Gear',
      codeExample: 'Auto-generated (e.g., EQ-CAM-001)',
      instructions: 'e.g., Government ID required upon equipment pickup.',
    },
  },
  'sports-facilities': {
    entitySingular: 'Court / Field Booking',
    entityPlural: 'Courts & Fields',
    codeLabel: 'Facility Code',
    createTitle: 'Create Court Booking',
    editTitle: 'Edit Court Booking',
    allowedUnits: ['hour', 'session', 'day', 'package'],
    allowedFormats: ['individual', 'group_session'],
    defaultUnit: 'hour',
    defaultFormat: 'individual',
    defaultRequiresStaff: false,
    defaultRequiresResource: true,
  },
  'meeting-rooms-coworking': {
    entitySingular: 'Workspace',
    entityPlural: 'Workspaces',
    codeLabel: 'Space Code',
    createTitle: 'Create Workspace',
    editTitle: 'Edit Workspace',
    allowedUnits: ['hour', 'day', 'session', 'package'],
    allowedFormats: ['individual', 'group_session'],
    defaultUnit: 'hour',
    defaultFormat: 'individual',
    defaultRequiresStaff: false,
    defaultRequiresResource: true,
  },
  'events-workshops': {
    entitySingular: 'Event / Workshop',
    entityPlural: 'Events & Workshops',
    codeLabel: 'Event Code',
    createTitle: 'Create Event / Workshop',
    editTitle: 'Edit Event / Workshop',
    allowedUnits: ['ticket', 'person', 'session'],
    allowedFormats: ['event', 'group_session'],
    defaultUnit: 'ticket',
    defaultFormat: 'event',
    defaultRequiresStaff: false,
    defaultRequiresResource: true,
  },
  'restaurant-reservations': {
    entitySingular: 'Dining Experience',
    entityPlural: 'Dining Experiences',
    codeLabel: 'Experience Code',
    createTitle: 'Create Dining Experience',
    editTitle: 'Edit Dining Experience',
    allowedUnits: ['person', 'appointment', 'package'],
    allowedFormats: ['individual', 'group_session'],
    defaultUnit: 'person',
    defaultFormat: 'group_session',
    defaultRequiresStaff: false,
    defaultRequiresResource: true,
    pricingUnitLabel: 'Per Table / Reservation',
    placeholders: {
      offeringName: 'e.g., Standard Table Reservation',
      categoryName: 'e.g., Main & Outdoor Dining',
      codeExample: 'Auto-generated (e.g., RST-TBL-001)',
      instructions: 'e.g., Tables are held for 15 minutes past the reservation time.',
    },
    blockReasons: {
      staff: ['Shift Off', 'Training', 'Leave'],
      resource: ['Private Event', 'Table Maintenance', 'Reserved Hold', 'Cleaning'],
      branch: ['Restaurant Closure', 'Private Buyout', 'Public Holiday'],
    },
  },
  'home-cleaning-maintenance': {
    entitySingular: 'Home Service',
    entityPlural: 'Home Services',
    codeLabel: 'Service Code',
    createTitle: 'Create Home Service',
    editTitle: 'Edit Home Service',
    allowedUnits: ['appointment', 'hour', 'package'],
    allowedFormats: ['individual'],
    defaultUnit: 'appointment',
    defaultFormat: 'individual',
    defaultRequiresStaff: true,
    defaultRequiresResource: false,
  },
  'photography-studio': {
    entitySingular: 'Shoot Package',
    entityPlural: 'Shoot Packages',
    codeLabel: 'Package Code',
    createTitle: 'Create Shoot Package',
    editTitle: 'Edit Shoot Package',
    allowedUnits: ['session', 'hour', 'day', 'package'],
    allowedFormats: ['individual'],
    defaultUnit: 'session',
    defaultFormat: 'individual',
    defaultRequiresStaff: true,
    defaultRequiresResource: true,
  },
  'multi-domain': {
    allowedUnits: ALL_RESERVATION_UNITS.map((u) => u.value),
    allowedFormats: ALL_BOOKING_FORMATS.map((f) => f.value),
  },
};

export function resolveOfferingConfig(presetKey = 'multi-domain', preset = null) {
  const key = String(presetKey || 'multi-domain');
  const override = PRESET_OFFERING_OVERRIDES[key] || {};
  const isOvernightPreset =
    key === 'hotel-accommodation' ||
    Boolean(preset?.bookingModels?.overnight && !preset?.bookingModels?.appointment && !preset?.bookingModels?.staffBased);

  const merged = {
    ...DEFAULT_OFFERING_CONFIG,
    ...override,
    presetKey: key,
    isOvernightPreset,
  };

  if (preset?.terminology?.serviceSingular && !override.entitySingular) {
    merged.entitySingular = preset.terminology.serviceSingular;
    merged.entityPlural = preset.terminology.servicePlural || `${preset.terminology.serviceSingular}s`;
    merged.codeLabel = `${preset.terminology.serviceSingular} Code`;
    merged.createTitle = `Create ${preset.terminology.serviceSingular}`;
    merged.editTitle = `Edit ${preset.terminology.serviceSingular}`;
  }

  merged.unitOptions = ALL_RESERVATION_UNITS.filter((u) => merged.allowedUnits.includes(u.value));
  merged.pricingTypeOptions = ALL_PRICING_TYPES.filter((p) => merged.allowedPricingTypes.includes(p.value));
  merged.formatOptions = ALL_BOOKING_FORMATS.filter((f) => merged.allowedFormats.includes(f.value));

  return merged;
}

export function validateOfferingAgainstConfig(effective, offeringConfig) {
  const fieldErrors = {};
  const unit = effective.reservation_unit || offeringConfig.defaultUnit;
  const pricingType = effective.pricing_type || offeringConfig.defaultPricingType;
  const fmt =
    effective.booking_format ||
    (effective.booking_mode === 'group'
      ? 'group_session'
      : effective.booking_mode === 'overnight'
      ? 'date_range'
      : 'individual');

  if (offeringConfig.allowedUnits?.length && !offeringConfig.allowedUnits.includes(unit)) {
    fieldErrors.reservation_unit = `Pricing unit "${unit}" is not compatible with ${offeringConfig.entityPlural}. Allowed: ${offeringConfig.allowedUnits.join(', ')}.`;
  }
  if (offeringConfig.allowedPricingTypes?.length && !offeringConfig.allowedPricingTypes.includes(pricingType)) {
    fieldErrors.pricing_type = `Pricing model "${pricingType}" is not supported for ${offeringConfig.entityPlural}.`;
  }
  if (offeringConfig.allowedFormats?.length && !offeringConfig.allowedFormats.includes(fmt)) {
    fieldErrors.booking_format = `Booking format "${fmt}" is not compatible with ${offeringConfig.entityPlural}. Allowed: ${offeringConfig.allowedFormats.join(', ')}.`;
  }
  if (fmt === 'date_range' && (unit === 'appointment' || unit === 'ticket')) {
    fieldErrors.reservation_unit = `Date-range offerings cannot use "${unit}" pricing unit. Choose night or day.`;
  }
  return fieldErrors;
}

export function extractOfferingExtension(body = {}, existing = {}) {
  const keys = [
    'base_occupancy',
    'max_adults',
    'max_children',
    'extra_guest_fee_minor',
    'bed_configuration',
    'room_size_sqm',
    'weekend_price_minor',
    'check_in_time',
    'check_out_time',
    'min_stay_nights',
    'max_stay_nights',
    'cancellation_policy_note',
    'smoking_allowed',
    'pets_allowed',
    'amenities',
    'rate_plans',
    'inventory_note',
    'service_type',
  ];
  const merged = { ...(existing || {}) };
  let touched = false;
  for (const k of keys) {
    if (body[k] !== undefined) {
      merged[k] = body[k];
      touched = true;
    }
  }
  // Normalize numeric fields safely
  for (const numKey of ['base_occupancy', 'max_adults', 'max_children', 'min_stay_nights', 'max_stay_nights', 'room_size_sqm', 'extra_guest_fee_minor', 'weekend_price_minor']) {
    if (merged[numKey] === '' || merged[numKey] === null || merged[numKey] === undefined) {
      delete merged[numKey];
    } else if (Number.isFinite(Number(merged[numKey]))) {
      merged[numKey] = Number(merged[numKey]);
    }
  }
  if (merged.amenities !== undefined && !Array.isArray(merged.amenities)) {
    merged.amenities = String(merged.amenities)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (merged.rate_plans !== undefined && !Array.isArray(merged.rate_plans)) {
    merged.rate_plans = [];
  }
  return { extension: merged, touched };
}
