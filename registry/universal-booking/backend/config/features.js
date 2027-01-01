export const BOOKING_FEATURES = {
  // Required core features
  APPOINTMENT_BOOKING: 'appointment-booking',
  SERVICE_MANAGEMENT: 'service-management',
  // Optional business features
  MULTI_BRANCH: 'multi-branch',
  STAFF_SCHEDULING: 'staff-scheduling',
  RESOURCE_MANAGEMENT: 'resource-management',
  MULTI_SERVICE_BOOKING: 'multi-service-booking',
  GUEST_BOOKING: 'guest-booking',
  RECURRING_BOOKINGS: 'recurring-bookings',
  GROUP_BOOKINGS: 'group-bookings',
  PACKAGE_BOOKING: 'package-booking',
  OVERNIGHT_RESERVATIONS: 'overnight-reservations',
  ONLINE_CONSULTATIONS: 'online-consultations',
  WALK_IN_BOOKING: 'walk-in-booking',
  WAITING_LIST: 'waiting-list',
  BOOKING_RESCHEDULING: 'booking-rescheduling',
  BOOKING_CANCELLATION: 'booking-cancellation',
  BOOKING_DISCOUNTS: 'booking-discounts',
  PAYMENT_INTEGRATION: 'payment-integration',
  BOOKING_REMINDERS: 'booking-reminders',
  GOOGLE_CALENDAR: 'google-calendar',
  CUSTOMER_BOOKING_HISTORY: 'customer-booking-history',
  STAFF_PORTAL: 'staff-portal',
  BOOKING_ADMIN: 'booking-admin',
  BOOKING_REPORTS: 'booking-reports',
  // Universal extension features
  INDUSTRY_PRESETS: 'industry-presets',
  APPROVAL_BOOKINGS: 'approval-bookings',
  ON_DEMAND_BOOKING: 'on-demand-booking',
  EVENT_TICKETING: 'event-ticketing',
  IN_APP_NOTIFICATIONS: 'in-app-notifications',
  CALENDAR_EXPORT: 'calendar-export',
  // Engagement & modular boundary features
  CUSTOMER_FAVORITES: 'customer-favorites',
  BOOKING_REVIEWS: 'booking-reviews',
  REALTIME_UPDATES: 'realtime-updates',
  INTEGRATION_EVENTS: 'integration-events',
  INVENTORY_INTEGRATION: 'inventory-integration',
};

export const REQUIRED_FEATURES = [
  BOOKING_FEATURES.APPOINTMENT_BOOKING,
  BOOKING_FEATURES.SERVICE_MANAGEMENT,
];

export const DEFAULT_FEATURE_FLAGS = {
  [BOOKING_FEATURES.APPOINTMENT_BOOKING]: true,
  [BOOKING_FEATURES.SERVICE_MANAGEMENT]: true,
  [BOOKING_FEATURES.MULTI_BRANCH]: true,
  [BOOKING_FEATURES.STAFF_SCHEDULING]: true,
  [BOOKING_FEATURES.RESOURCE_MANAGEMENT]: true,
  [BOOKING_FEATURES.MULTI_SERVICE_BOOKING]: true,
  [BOOKING_FEATURES.GUEST_BOOKING]: true,
  [BOOKING_FEATURES.RECURRING_BOOKINGS]: true,
  [BOOKING_FEATURES.GROUP_BOOKINGS]: true,
  [BOOKING_FEATURES.PACKAGE_BOOKING]: true,
  [BOOKING_FEATURES.OVERNIGHT_RESERVATIONS]: true,
  [BOOKING_FEATURES.ONLINE_CONSULTATIONS]: true,
  [BOOKING_FEATURES.WALK_IN_BOOKING]: true,
  [BOOKING_FEATURES.WAITING_LIST]: true,
  [BOOKING_FEATURES.BOOKING_RESCHEDULING]: true,
  [BOOKING_FEATURES.BOOKING_CANCELLATION]: true,
  [BOOKING_FEATURES.BOOKING_DISCOUNTS]: true,
  [BOOKING_FEATURES.PAYMENT_INTEGRATION]: true,
  [BOOKING_FEATURES.BOOKING_REMINDERS]: true,
  [BOOKING_FEATURES.GOOGLE_CALENDAR]: true,
  [BOOKING_FEATURES.CUSTOMER_BOOKING_HISTORY]: true,
  [BOOKING_FEATURES.STAFF_PORTAL]: true,
  [BOOKING_FEATURES.BOOKING_ADMIN]: true,
  [BOOKING_FEATURES.BOOKING_REPORTS]: true,
  [BOOKING_FEATURES.INDUSTRY_PRESETS]: true,
  [BOOKING_FEATURES.APPROVAL_BOOKINGS]: true,
  [BOOKING_FEATURES.ON_DEMAND_BOOKING]: true,
  [BOOKING_FEATURES.EVENT_TICKETING]: true,
  [BOOKING_FEATURES.IN_APP_NOTIFICATIONS]: true,
  [BOOKING_FEATURES.CALENDAR_EXPORT]: true,
  [BOOKING_FEATURES.CUSTOMER_FAVORITES]: true,
  [BOOKING_FEATURES.BOOKING_REVIEWS]: true,
  [BOOKING_FEATURES.REALTIME_UPDATES]: true,
  [BOOKING_FEATURES.INTEGRATION_EVENTS]: true,
  [BOOKING_FEATURES.INVENTORY_INTEGRATION]: true,
};

/**
 * Sensible preset-specific default selections for AiBit CLI scaffolding.
 * Prevents enabling irrelevant optional modules (e.g. overnight stays for salons or staff shifts for hotels).
 */
export const PRESET_DEFAULT_FEATURES = {
  'salon-spa': {
    'overnight-reservations': false,
    'online-consultations': false,
    'group-bookings': false,
    'event-ticketing': false,
    'on-demand-booking': false,
    'approval-bookings': false,
  },
  'hospital-clinic': {
    'overnight-reservations': false,
    'group-bookings': false,
    'event-ticketing': false,
    'on-demand-booking': false,
    'customer-favorites': false,
    'booking-reviews': false,
  },
  'dental-clinic': {
    'overnight-reservations': false,
    'group-bookings': false,
    'event-ticketing': false,
    'on-demand-booking': false,
  },
  'consultation-professional': {
    'overnight-reservations': false,
    'group-bookings': false,
    'event-ticketing': false,
    'walk-in-booking': false,
    'on-demand-booking': false,
  },
  'gym-fitness': {
    'overnight-reservations': false,
    'on-demand-booking': false,
    'approval-bookings': false,
  },
  'hotel-accommodation': {
    'staff-scheduling': false,
    'staff-portal': false,
    'recurring-bookings': false,
    'group-bookings': false,
    'event-ticketing': false,
    'online-consultations': false,
    'on-demand-booking': false,
    'package-booking': false,
  },
  'car-wash-detailing': {
    'overnight-reservations': false,
    'group-bookings': false,
    'event-ticketing': false,
    'online-consultations': false,
  },
  'auto-workshop': {
    'group-bookings': false,
    'event-ticketing': false,
    'online-consultations': false,
    'on-demand-booking': false,
  },
  'car-vehicle-rental': {
    'staff-scheduling': false,
    'staff-portal': false,
    'group-bookings': false,
    'event-ticketing': false,
    'online-consultations': false,
    'recurring-bookings': false,
    'package-booking': false,
    'on-demand-booking': false,
  },
  'equipment-rental': {
    'staff-scheduling': false,
    'staff-portal': false,
    'online-consultations': false,
    'event-ticketing': false,
    'on-demand-booking': false,
  },
  'restaurant-reservations': {
    'staff-scheduling': false,
    'staff-portal': false,
    'overnight-reservations': false,
    'online-consultations': false,
    'recurring-bookings': false,
    'package-booking': false,
    'event-ticketing': false,
    'on-demand-booking': false,
  },
  'meeting-rooms-coworking': {
    'staff-scheduling': false,
    'staff-portal': false,
    'overnight-reservations': false,
    'online-consultations': false,
    'event-ticketing': false,
    'on-demand-booking': false,
  },
  'sports-facilities': {
    'overnight-reservations': false,
    'online-consultations': false,
    'on-demand-booking': false,
  },
  'events-workshops': {
    'staff-scheduling': false,
    'staff-portal': false,
    'overnight-reservations': false,
    'recurring-bookings': false,
    'on-demand-booking': false,
  },
  'home-services': {
    'overnight-reservations': false,
    'group-bookings': false,
    'event-ticketing': false,
    'walk-in-booking': false,
  },
  'educational-appointments': {
    'overnight-reservations': false,
    'on-demand-booking': false,
    'event-ticketing': false,
  },
};

export function resolveFeatures(overrides = {}) {
  const merged = { ...DEFAULT_FEATURE_FLAGS, ...overrides };
  // Enforce required infrastructure features
  for (const req of REQUIRED_FEATURES) {
    merged[req] = true;
  }
  return merged;
}

export function resolveFeaturesForPreset(presetKey, overrides = {}) {
  const presetDefaults = PRESET_DEFAULT_FEATURES[presetKey] || {};
  return resolveFeatures({ ...presetDefaults, ...overrides });
}
