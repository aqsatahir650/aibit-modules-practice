import { getCategoryDisplayName } from './salonScope'

/**
 * Prefer server `offer.pricing` from listOffers / quote API.
 * Sync fallback is display-only when pricing is already on the offer object.
 */
export function calculatePackagePricing(services = [], discountPercent = 0, serverPricing = null) {
  if (serverPricing && typeof serverPricing === 'object') {
    const original = Number(serverPricing.original ?? serverPricing.subtotal) || 0;
    const discount = Number(serverPricing.discount ?? serverPricing.discountAmount) || 0;
    const discounted = Number(
      serverPricing.discounted ??
        (serverPricing.subtotal != null && serverPricing.discountAmount != null
          ? serverPricing.subtotal - serverPricing.discountAmount
          : original - discount)
    ) || 0;

    return {
      original,
      discount,
      discounted,
      savings: Number(serverPricing.savings ?? discount) || 0,
      discountPercent: Number(serverPricing.discountPercent ?? discountPercent) || 0,
      total: Number(serverPricing.total ?? discounted) || 0,
      taxAmount: Number(serverPricing.taxAmount) || 0,
      payNowAmount: Number(serverPricing.payNowAmount ?? discounted) || 0,
      payAtVenueAmount: Number(serverPricing.payAtVenueAmount) || 0,
      fromServer: true,
    };
  }

  // Robust fallback calculation from included services
  const original = (services || []).reduce(
    (sum, service) => sum + (Number(service?.price_from ?? service?.price ?? service?.price_final) || 0),
    0
  );
  const pct = Math.max(0, Math.min(100, Number(discountPercent) || 0));
  const discount = Math.round(((original * pct) / 100) * 100) / 100;
  const discounted = Math.max(0, original - discount);

  return {
    original,
    discount,
    discounted,
    savings: discount,
    discountPercent: pct,
    total: discounted,
    taxAmount: 0,
    payNowAmount: discounted,
    payAtVenueAmount: 0,
    fromServer: false,
  };
}

export function formatPackageDuration(services = []) {
  const totalMinutes = (services || []).reduce(
    (sum, service) => sum + (Number(service.duration_minutes) || 0),
    0,
  )
  if (totalMinutes <= 0) return '—'
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`
  if (hours > 0) return `${hours}h`
  return `${mins}m`
}

export function formatServiceDurationMinutes(minutes) {
  const m = Number(minutes) || 0
  if (m <= 0) return '—'
  if (m >= 60) {
    const h = Math.floor(m / 60)
    const r = m % 60
    return r > 0 ? `${h} hr ${r} min` : `${h} hr`
  }
  return `${m} min`
}

export function getServiceRoleLabel(service) {
  return (
    getCategoryDisplayName(service?.service_categories) ||
    service?.service_categories?.display_name ||
    service?.group ||
    service?.categoryName ||
    service?.service_categories?.name ||
    'Specialist'
  )
}

/**
 * Enrich offer-linked services with catalog fields (category_id, group) so
 * package professional matching matches the mobile app.
 */
export function buildSelectedServicesFromOffer(offer, catalogServices = [], categories = []) {
  const catalog = Array.isArray(catalogServices) ? catalogServices : []
  const categoryById = new Map(
    (Array.isArray(categories) ? categories : [])
      .filter((c) => c?.id != null)
      .map((c) => [String(c.id), c]),
  )

  return (offer?.services || []).filter(Boolean).map((service) => {
    // Match by id only — same service names can exist under HQ vs branch categories.
    const fromCatalog = catalog.find((item) => String(item.id) === String(service.id))

    const categoryId =
      service.category_id ||
      fromCatalog?.category_id ||
      null
    const category =
      service.service_categories ||
      fromCatalog?.service_categories ||
      (categoryId != null ? categoryById.get(String(categoryId)) : null) ||
      null
    const displayGroup =
      getCategoryDisplayName(category) ||
      fromCatalog?.categoryName ||
      fromCatalog?.group ||
      category?.name ||
      (service.group && service.group !== 'Featured' ? service.group : '') ||
      ''

    return {
      ...service,
      ...(fromCatalog || {}),
      id: service.id || fromCatalog?.id,
      name: service.name || fromCatalog?.name,
      day_number: service.day_number || fromCatalog?.day_number || 1,
      duration_minutes:
        service.duration_minutes ??
        fromCatalog?.duration_minutes ??
        null,
      category_id: categoryId,
      service_categories: category
        ? { ...category, display_name: getCategoryDisplayName(category) }
        : null,
      group: displayGroup,
      categoryName: displayGroup,
      price_from:
        service.price_from ??
        fromCatalog?.price_from ??
        null,
    }
  })
}

/** Format a deal starts_at / ends_at value for display. */
export function formatOfferDate(value) {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

/** Prefer offer dates; fall back to parent campaign dates when package has none. */
export function resolveOfferValiditySource(offer, parentOffer = null) {
  const starts_at = offer?.starts_at || parentOffer?.starts_at || null
  const ends_at = offer?.ends_at || parentOffer?.ends_at || null
  if (!starts_at && !ends_at) return null
  return { starts_at, ends_at }
}

/** e.g. "Valid from Sep 8, 2026 to Sep 30, 2026" or "Valid until Sep 30, 2026" */
export function formatOfferValidityRange(offer, parentOffer = null) {
  const source = resolveOfferValiditySource(offer, parentOffer) || offer
  const start = formatOfferDate(source?.starts_at)
  const end = formatOfferDate(source?.ends_at)
  if (start && end) return `Valid from ${start} to ${end}`
  if (end) return `Valid until ${end}`
  if (start) return `Valid from ${start}`
  return null
}
