import { api } from '../services/apiClient'
import { isDemoMode } from './demoMode'

/**
 * Merge live catalog fields onto appointment-shaped services so specialist
 * selection can resolve eligible staff after Replace & Book.
 * Kept dependency-light (no dataTransformer import) to avoid Vite HMR cycles.
 */
export async function hydrateBookingServicesFromCatalog(services = [], salonId = null) {
  const list = Array.isArray(services) ? services : []
  if (!list.length || !salonId) return list
  try {
    const catalog = await api.services(salonId, true).catch(() => [])
    if (!Array.isArray(catalog) || catalog.length === 0) return list
    const map = new Map(catalog.map((s) => [String(s.id), s]))
    return list.map((s) => {
      const sid = s?.id || s?.service_id || s?.serviceId
      const live = sid ? map.get(String(sid)) : null
      if (!live) return s
      const durationMinutes =
        typeof live.duration_minutes === 'number'
          ? live.duration_minutes
          : Number(live.duration_minutes) || null
      const categoryName =
        live.service_categories?.display_name ||
        live.service_categories?.name ||
        live.categoryName ||
        null
      return {
        ...s,
        id: sid,
        name: live.name || s.name,
        price:
          s.price ??
          (live.price_from != null ? Number(live.price_from) : undefined) ??
          0,
        duration:
          s.duration ||
          (durationMinutes != null ? `${durationMinutes} min` : undefined),
        duration_minutes: durationMinutes ?? s.duration_minutes,
        category_id: live.category_id ?? s.category_id ?? null,
        category_name: categoryName || s.category_name || s.categoryName || null,
        categoryName: categoryName || s.categoryName || s.category_name || null,
        professional: s.professional,
        professional_id: s.professional_id,
        selectedProfessional: s.selectedProfessional,
        needsProfessionalReplacement: s.needsProfessionalReplacement,
        allowAnyProfessional: s.allowAnyProfessional,
      }
    })
  } catch {
    return list
  }
}

async function buildDemoLocalQuote(salonId, ids) {
  const catalog = await api.services(salonId, true).catch(() => [])
  const map = new Map((Array.isArray(catalog) ? catalog : []).map((s) => [String(s.id), s]))
  const lines = ids.map((id) => {
    const s = map.get(String(id))
    const price = Number(s?.price_from ?? s?.price ?? 0) || 0
    return {
      serviceId: id,
      name: s?.name || 'Service',
      unitPrice: price,
      lineTotal: price,
    }
  })
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0)
  return {
    subtotal,
    discountAmount: 0,
    discountPercent: 0,
    taxAmount: 0,
    taxPercent: 0,
    total: subtotal,
    payNowAmount: 0,
    payAtVenueAmount: subtotal,
    currency: 'USD',
    lines,
    _demo: true,
  }
}

/**
 * Server-authoritative booking quote. Do not compute tax/discount/totals locally.
 * Demo mode: try the real quote API, fall back to catalog prices locally.
 */
export async function fetchBookingQuote({
  salonId,
  serviceIds,
  offerId,
  promoCode,
} = {}) {
  const ids = (serviceIds || []).map(String).filter(Boolean)
  if (!salonId || ids.length === 0) {
    return null
  }
  if (isDemoMode()) {
    try {
      return await api.quoteBooking({
        salonId,
        serviceIds: ids,
        offerId: offerId || undefined,
        promoCode: promoCode || undefined,
      })
    } catch {
      return buildDemoLocalQuote(salonId, ids)
    }
  }
  return api.quoteBooking({
    salonId,
    serviceIds: ids,
    offerId: offerId || undefined,
    promoCode: promoCode || undefined,
  })
}

export const BOOKING_QUOTE_UNAVAILABLE_TITLE = 'Unavailable'

export const BOOKING_QUOTE_UNAVAILABLE_MESSAGE =
  'This service or professional is no longer available. Please go back and select another option.'

function isCatalogActive(entity) {
  if (!entity) return false
  const flag = entity.is_active ?? entity.isActive
  return flag !== false && flag !== 0 && flag !== 'false'
}

function uniqueNames(list = []) {
  const out = []
  const seen = new Set()
  list.forEach((name) => {
    const n = String(name || '').trim()
    if (!n) return
    const key = n.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push(n)
  })
  return out
}

function joinNames(names = []) {
  if (names.length === 0) return ''
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
}

function buildNamedUnavailableMessage(
  serviceNames = [],
  professionalNames = [],
  { withActionHint = true } = {},
) {
  const services = uniqueNames(serviceNames)
  const professionals = uniqueNames(professionalNames)
  const parts = [...services, ...professionals]
  if (parts.length === 0) {
    return withActionHint
      ? BOOKING_QUOTE_UNAVAILABLE_MESSAGE
      : 'This service or professional is no longer available.'
  }
  const label = joinNames(parts)
  const verb = parts.length === 1 ? 'is' : 'are'
  if (!withActionHint) {
    return `${label} ${verb} no longer available.`
  }
  return `${label} ${verb} no longer available. Please go back and select another option.`
}

function collectServiceProfessional(service, fallbackProfessional = null) {
  const candidates = [
    service?.selectedProfessional,
    service?.assignedProfessional,
    service?.finalizedProfessional,
    service?.professional,
    service?.specialist,
    fallbackProfessional,
  ]
  return (
    candidates.find((pro) => pro && pro.id && String(pro.id) !== 'any') ||
    candidates.find((pro) => pro && pro.name) ||
    null
  )
}

function collectCartProfessionals(services = [], fallbackProfessional = null) {
  const list = []
  ;(services || []).forEach((s) => {
    const pro = collectServiceProfessional(s, null)
    if (pro) list.push(pro)
  })
  if (fallbackProfessional && fallbackProfessional.id !== 'any') {
    list.push(fallbackProfessional)
  }
  return list
}

/** True when this quote failure is a catalog/availability problem. */
export function isCatalogQuoteError(error) {
  const raw = String(error?.message || error || '').trim().toLowerCase()
  return (
    !raw ||
    raw.includes('invalid or inactive') ||
    raw.includes('does not belong to this salon') ||
    raw.includes('has invalid price') ||
    raw.includes('not found') ||
    raw.includes('pricing unavailable') ||
    raw.includes('could not calculate')
  )
}

/** Map API quote failures to a clear customer-facing message. */
export function formatBookingQuoteError(error) {
  if (isCatalogQuoteError(error)) return BOOKING_QUOTE_UNAVAILABLE_MESSAGE
  const raw = String(error?.message || error || '').trim()
  return raw || BOOKING_QUOTE_UNAVAILABLE_MESSAGE
}

/**
 * Find deactivated/removed services + professionals in the current cart.
 * Quote API only validates services — this also catches inactive professionals.
 */
export async function findUnavailableBookingItems({
  salonId,
  services = [],
  professional = null,
} = {}) {
  const cartServices = Array.isArray(services) ? services : []
  const empty = {
    serviceNames: [],
    professionalNames: [],
    serviceIds: [],
    professionalIds: [],
    message: null,
  }
  if (!salonId || (cartServices.length === 0 && !professional)) return empty

  try {
    const [svcs, pros] = await Promise.all([
      api.services(salonId, true).catch(() => []),
      api.professionals(salonId, true).catch(() => []),
    ])
    const svcMap = new Map((svcs || []).map((s) => [String(s.id), s]))
    const proMap = new Map((pros || []).map((p) => [String(p.id), p]))

    const badServiceNames = []
    const badProNames = []
    const badServiceIds = []
    const badProIds = []

    cartServices.forEach((s) => {
      const sid = s?.id || s?.serviceId || s?.service_id
      const liveSvc = sid ? svcMap.get(String(sid)) : null
      if (sid && (!liveSvc || !isCatalogActive(liveSvc))) {
        badServiceNames.push(liveSvc?.name || s?.name || 'Service')
        badServiceIds.push(String(sid))
      }
    })

    const cartPros = collectCartProfessionals(cartServices, professional)
    cartServices.forEach((s) => {
      const assigned = collectServiceProfessional(s, null)
      const proId = assigned?.id || s?.professional_id || s?.professionalId
      if (!proId || String(proId) === 'any') return
      if (cartPros.some((p) => String(p?.id || p?.professional_id) === String(proId))) return
      cartPros.push(
        assigned || {
          id: proId,
          name: s?.professional_name || s?.professionalName || 'Professional',
        },
      )
    })
    cartPros.forEach((assigned) => {
      const proId = assigned?.id || assigned?.professional_id
      if (!proId || String(proId) === 'any') return
      const livePro = proMap.get(String(proId))
      if (!livePro || !isCatalogActive(livePro)) {
        badProNames.push(livePro?.name || assigned?.name || 'Professional')
        badProIds.push(String(proId))
      }
    })

    const serviceNames = uniqueNames(badServiceNames)
    const professionalNames = uniqueNames(badProNames)
    if (!serviceNames.length && !professionalNames.length) return empty
    return {
      serviceNames,
      professionalNames,
      serviceIds: [...new Set(badServiceIds)],
      professionalIds: [...new Set(badProIds)],
      message: buildNamedUnavailableMessage(serviceNames, professionalNames),
      // For flows that offer Replace & Book (no "go back" wording)
      shortMessage: buildNamedUnavailableMessage(serviceNames, professionalNames, {
        withActionHint: false,
      }),
    }
  } catch {
    return empty
  }
}

/**
 * Enrich quote failures with the specific service / professional names from the cart.
 */
export async function resolveBookingQuoteErrorMessage(
  error,
  { salonId, services = [], professional = null } = {},
) {
  if (!isCatalogQuoteError(error)) {
    return formatBookingQuoteError(error)
  }

  const cartServices = Array.isArray(services) ? services : []
  const found = await findUnavailableBookingItems({
    salonId,
    services: cartServices,
    professional,
  })
  if (found.message) return found.message

  const fallbackServiceNames = cartServices.map((s) => s?.name).filter(Boolean)
  const fallbackProNames = collectCartProfessionals(cartServices, professional)
    .map((p) => p?.name)
    .filter(Boolean)
  return buildNamedUnavailableMessage(fallbackServiceNames, fallbackProNames)
}

/** Map server quote into legacy UI shape used by booking screens. */
export function quoteToUiTotals(quote) {
  if (!quote) {
    return { subtotal: 0, discount: 0, tax: 0, total: 0, payNowAmount: 0, payAtVenueAmount: 0 }
  }
  return {
    subtotal: Number(quote.subtotal) || 0,
    discount: Number(quote.discountAmount) || 0,
    tax: Number(quote.taxAmount) || 0,
    total: Number(quote.total) || 0,
    payNowAmount: Number(quote.payNowAmount) || 0,
    payAtVenueAmount: Number(quote.payAtVenueAmount) || 0,
    payNowPercent: quote.payNowPercent != null ? Number(quote.payNowPercent) || 0 : null,
    taxPercent: Number(quote.taxPercent) || 0,
    discountPercent: Number(quote.discountPercent) || 0,
    currency: quote.currency,
    lines: quote.lines || [],
  }
}
