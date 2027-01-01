const PRESET_PREFIX_MAP = {
  'salon-spa': 'SAL',
  'hospital-clinic': 'CLN',
  'dental-clinic': 'DNT',
  'gym-fitness': 'GYM',
  'car-wash-detailing': 'CWD',
  'auto-workshop': 'AUT',
  'hotel-accommodation': 'HTL',
  'car-vehicle-rental': 'VHC',
  'restaurant-reservations': 'RST',
  'sports-facilities': 'SPT',
  'consultation-professional': 'CON',
  'home-services': 'HOM',
  'meeting-rooms-coworking': 'MTG',
  'events-workshops': 'EVT',
  'equipment-rental': 'EQP',
  'educational-appointments': 'EDU',
  'multi-domain': 'SVC',
};

function sanitizeToken(raw, fallback = 'GEN') {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)[0] || '';
  return (cleaned.slice(0, 4) || fallback).padEnd(3, cleaned ? '' : 'X').slice(0, 4);
}

/**
 * Generates a unique, human-readable service code such as SVC-COR-001 or CW-EXT-001.
 */
export function generateServiceCode({ presetKey = 'multi-domain', categoryName = '', serviceName = '', existingCodes = [] } = {}) {
  const prefix = PRESET_PREFIX_MAP[presetKey] || sanitizeToken(presetKey, 'SVC').slice(0, 3);
  const seg = sanitizeToken(categoryName || serviceName, 'GEN');
  const taken = new Set(existingCodes.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean));
  for (let n = 1; n <= 9999; n += 1) {
    const candidate = `${prefix}-${seg}-${String(n).padStart(3, '0')}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${prefix}-${seg}-${Date.now().toString().slice(-5)}`;
}

/**
 * Maps legacy booking_mode values <-> decoupled booking_format, delivery_method, and fulfillment defaults.
 */
export function deriveLegacyBookingMode({ bookingFormat, deliveryMethod, requiresStaff, requiresResource }) {
  if (bookingFormat === 'date_range') return 'overnight';
  if (bookingFormat === 'group_session' || bookingFormat === 'event') return 'group';
  if (deliveryMethod === 'online') return 'consultation';
  if (requiresResource && !requiresStaff) return 'resource';
  if (requiresStaff) return 'staff';
  return 'appointment';
}

export function deriveFormatFromLegacyMode(mode, deliveryType = 'physical') {
  const bookingFormat =
    mode === 'overnight'
      ? 'date_range'
      : mode === 'group'
      ? 'group_session'
      : 'individual';
  const deliveryMethod =
    deliveryType === 'online' || mode === 'consultation'
      ? 'online'
      : deliveryType === 'mobile'
      ? 'customer_location'
      : 'in_person';
  return { bookingFormat, deliveryMethod };
}
