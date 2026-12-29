import { buildOfferPolicyFields } from '../utils/offerPackagePolicy'
import { getSelectedSalonId } from '../utils/salonScope'
import { api, apiUrl } from './apiClient'
import { resolveMediaUrl } from '../utils/mediaUrl'

const CACHE_TTL_MS = 5 * 60 * 1000
const cache = new Map()
const inflight = new Map()

function withCache(key, loader) {
  const entry = cache.get(key)
  if (entry && Date.now() - entry.at <= CACHE_TTL_MS) {
    return Promise.resolve(entry.value)
  }
  cache.delete(key)

  const pending = inflight.get(key)
  if (pending) return pending

  const promise = loader()
    .then((result) => {
      if (!result.error) cache.set(key, { at: Date.now(), value: result })
      return result
    })
    .finally(() => inflight.delete(key))

  inflight.set(key, promise)
  return promise
}

export function clearHeroOfferCache() {
  cache.clear()
  inflight.clear()
}

function serviceLookup(services = []) {
  return new Map((services || []).map((service) => [String(service.id), service]))
}

export function mapHeroOffer(row, serviceById = null) {
  if (!row) return null
  const lookup = serviceById instanceof Map ? serviceById : serviceLookup(serviceById || [])
  const rawLinks = row.hero_offer_services || row.services || []
  const links = [...rawLinks].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
  const services = links
    .map((link) => {
      if (link?.services?.id) {
        return { ...link.services, day_number: link.day_number || 1 }
      }
      const serviceId = link.service_id || link.serviceId || link.id
      const catalog = lookup.get(String(serviceId)) || {}
      const id = catalog.id || serviceId
      if (!id) return null
      return {
        ...link,
        ...catalog,
        id,
        name: catalog.name || link.name,
        price_from: catalog.price_from ?? link.price_from,
        duration_minutes: catalog.duration_minutes ?? link.duration_minutes,
        day_number: link.day_number || link.dayNumber || 1,
      }
    })
    .filter(Boolean)

  return {
    id: row.id,
    salon_id: row.salon_id,
    parent_id: row.parent_id || null,
    title: row.title,
    subtitle: row.subtitle,
    cta_label: row.cta_label || 'Book Now',
    image_url: resolveMediaUrl(row.image_url, apiUrl()),
    discount_percent: Number(row.discount_percent) || 0,
    sort_order: row.sort_order || 0,
    is_active: row.is_active !== false && row.is_active !== 0,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    total_days: Number(row.total_days) || 1,
    ...buildOfferPolicyFields(row),
    services,
    serviceIds: services.map((service) => service.id),
    pricing: row.pricing || null,
  }
}

/** Visible until end date — upcoming (future starts_at) offers stay listed. */
export function isOfferLive(offer) {
  if (!offer) return false
  // MySQL TINYINT may arrive as 0/1, "0"/"1", true/false
  const active = offer.is_active
  if (active === false || active === 0 || active === '0' || active === null || active === undefined) {
    return false
  }
  const now = Date.now()
  if (offer.ends_at && new Date(offer.ends_at).getTime() < now) return false
  return true
}

async function loadOfferCatalog(salonId) {
  const [offers, services] = await Promise.all([
    api.offers(salonId),
    api.services(salonId).catch(() => []),
  ])
  return {
    offers: Array.isArray(offers) ? offers : [],
    serviceById: serviceLookup(Array.isArray(services) ? services : []),
  }
}

export function getActiveHeroOffers(salonId = getSelectedSalonId()) {
  if (!salonId) return Promise.resolve({ data: [], error: null })
  return withCache(`active:v3:${salonId}`, async () => {
    try {
      const { offers, serviceById } = await loadOfferCatalog(salonId)
      const parents = offers.filter((row) => !row.parent_id)
      const children = offers.filter((row) => row.parent_id)
      const liveChildParentIds = new Set(
        children.filter((row) => isOfferLive(row)).map((row) => String(row.parent_id))
      )

      const mapped = parents
        .map((row) => mapHeroOffer(row, serviceById))
        .filter((offer) => {
          if (!offer) return false
          if (isOfferLive(offer)) return true
          return liveChildParentIds.has(String(offer.id))
        })

      return { data: mapped, error: null }
    } catch (error) {
      console.error('Error fetching hero offers:', error)
      return { data: [], error }
    }
  })
}

/**
 * Lightweight parent-offer list used to resolve a campaign slug to its offer.
 */
export function getParentOffers(salonId = getSelectedSalonId()) {
  if (!salonId) return Promise.resolve({ data: [], error: null })
  return withCache(`parents:v3:${salonId}`, async () => {
    try {
      const { offers, serviceById } = await loadOfferCatalog(salonId)
      const parents = offers.filter((row) => !row.parent_id)
      const children = offers.filter((row) => row.parent_id)
      const liveChildParentIds = new Set(
        children.filter((row) => isOfferLive(row)).map((row) => String(row.parent_id))
      )

      const visible = parents.filter((row) => {
        if (isOfferLive(row)) return true
        return liveChildParentIds.has(String(row.id))
      })

      return { data: visible, error: null }
    } catch (error) {
      console.error('Error fetching parent offers:', error)
      return { data: [], error }
    }
  })
}

export function getChildOffers(parentId, explicitSalonId = null) {
  if (!parentId) return Promise.resolve({ data: [], error: null })
  const salonId = explicitSalonId || getSelectedSalonId()
  return withCache(`child:v3:${parentId}:${salonId || ''}`, async () => {
    try {
      const { offers, serviceById } = await loadOfferCatalog(salonId || undefined)
      const children = offers
        .filter((row) => String(row.parent_id) === String(parentId))
        .map((row) => mapHeroOffer(row, serviceById))
        .filter((offer) => offer && isOfferLive(offer))
      return { data: children, error: null }
    } catch (error) {
      console.error('Error fetching child offers:', error)
      return { data: [], error }
    }
  })
}
