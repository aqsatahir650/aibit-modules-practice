/**
 * Provider-agnostic browser geolocation & configurable reverse-geocoding adapter.
 *
 * - Never embeds or hardcodes API keys or provider credentials.
 * - Uses browser navigator.geolocation when permitted by the user.
 * - Calls an optional configured reverse-geocoder endpoint (supplied via
 *   settings/config.integrations.geocoderUrl or window.__UB_GEOCODER_URL__).
 * - Falls back gracefully to coordinates + manual address entry when geolocation
 *   is denied, unavailable, or no reverse-geocoder URL is configured.
 */

export function getConfiguredGeocoderUrl(config = null) {
  if (config?.integrations?.geocoderUrl && typeof config.integrations.geocoderUrl === 'string') {
    return config.integrations.geocoderUrl.trim();
  }
  if (config?.settings?.integrations?.geocoderUrl && typeof config.settings.integrations.geocoderUrl === 'string') {
    return config.settings.integrations.geocoderUrl.trim();
  }
  if (typeof window !== 'undefined' && typeof window.__UB_GEOCODER_URL__ === 'string' && window.__UB_GEOCODER_URL__.trim()) {
    return window.__UB_GEOCODER_URL__.trim();
  }
  return '';
}

export function requestBrowserCoordinates(options = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Location services are not available in this browser. Please enter your address manually.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracyMeters: Math.round(pos.coords.accuracy || 0),
        });
      },
      (err) => {
        if (err?.code === 1) {
          reject(new Error('Location permission was denied. Please enter your service address manually.'));
        } else if (err?.code === 3) {
          reject(new Error('Location lookup timed out. Please try again or enter your address manually.'));
        } else {
          reject(new Error('Could not determine your current location. Please enter your address manually.'));
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
        ...options,
      }
    );
  });
}

/**
 * Resolves coordinates into an editable address object using the configured
 * reverse-geocoding endpoint (if any). Returns null address fields gracefully
 * when no endpoint is configured so the customer can complete manual fields.
 */
export async function reverseGeocodeCoordinates(coords, { geocoderUrl = '', fetchImpl = null } = {}) {
  const fn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!geocoderUrl || !fn) {
    return {
      resolved: false,
      providerConfigured: Boolean(geocoderUrl),
      street: '',
      city: '',
      postalCode: '',
      formattedAddress: '',
      coordinates: coords,
      message: 'GPS pin captured. Complete or confirm your street address below.',
    };
  }
  try {
    const sep = geocoderUrl.includes('?') ? '&' : '?';
    const url = `${geocoderUrl}${sep}lat=${encodeURIComponent(coords.lat)}&lng=${encodeURIComponent(coords.lng)}`;
    const res = await fn(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    const addr = payload?.data || payload?.address || payload || {};
    const street = addr.street || addr.road || addr.addressLine1 || '';
    const city = addr.city || addr.town || addr.village || '';
    const postalCode = addr.postalCode || addr.postcode || addr.zip || '';
    const formatted =
      addr.formattedAddress ||
      addr.display_name ||
      [street, city, postalCode].filter(Boolean).join(', ');
    return {
      resolved: Boolean(formatted),
      providerConfigured: true,
      street,
      city,
      postalCode,
      formattedAddress: formatted,
      coordinates: coords,
      message: formatted
        ? 'Address detected. Please confirm apartment/suite and landmark details.'
        : 'Location pin captured. Please fill in your street address below.',
    };
  } catch {
    return {
      resolved: false,
      providerConfigured: true,
      street: '',
      city: '',
      postalCode: '',
      formattedAddress: '',
      coordinates: coords,
      message: 'GPS pin captured, but automatic address lookup failed. Please enter your address manually.',
    };
  }
}

/**
 * Lightweight client-side zone/travel-fee check against configured mobile service zones.
 * Falls back cleanly to a clear notice when no service zones are configured.
 */
export function evaluateMobileServiceZone({ addressText = '', branch = null, settings = null } = {}) {
  const zones = Array.isArray(settings?.serviceZones)
    ? settings.serviceZones
    : Array.isArray(branch?.service_zones)
    ? branch.service_zones
    : [];
  const clean = String(addressText || '').trim();
  if (!clean) {
    return { status: 'missing', label: 'Enter service address to confirm coverage.', feeMinor: 0 };
  }
  if (zones.length === 0) {
    return {
      status: 'pending_review',
      label: 'Service address saved. Final travel fee (if any) is confirmed by the location.',
      feeMinor: Number(settings?.defaultTravelFeeMinor || 0),
    };
  }
  const lower = clean.toLowerCase();
  const matched = zones.find((z) => {
    const tokens = [z.postalCode, z.zip, z.city, z.name].filter(Boolean).map((t) => String(t).toLowerCase());
    return tokens.some((t) => lower.includes(t));
  });
  if (matched) {
    return {
      status: 'in_zone',
      label: `Inside ${matched.name || 'service area'}${Number(matched.feeMinor) > 0 ? ` · Travel fee applied` : ' · No extra travel fee'}`,
      feeMinor: Number(matched.feeMinor || 0),
      zoneName: matched.name || '',
    };
  }
  return {
    status: 'outside_zone',
    label: 'Address may be outside standard coverage. The business will confirm availability and travel fee.',
    feeMinor: 0,
  };
}

export function formatCompositeServiceAddress({ street = '', apartment = '', landmark = '', city = '', postalCode = '' } = {}) {
  const main = String(street || '').trim();
  const apt = String(apartment || '').trim();
  const lm = String(landmark || '').trim();
  const c = String(city || '').trim();
  const pc = String(postalCode || '').trim();
  const parts = [];
  if (main) parts.push(main);
  if (apt) parts.push(`Apt/Suite: ${apt}`);
  if (c) parts.push(c);
  if (pc) parts.push(pc);
  if (lm) parts.push(`(Landmark: ${lm})`);
  return parts.join(', ');
}
