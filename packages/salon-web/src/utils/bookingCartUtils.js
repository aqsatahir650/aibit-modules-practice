/**
 * Shared website booking cart helpers.
 * One cart (services + per-service professional) for both service-first and professional-first entry.
 */

export const BOOKING_CART_STORAGE_KEY = 'servicesBookingSummary'

export const readBookingCart = () => {
  try {
    const raw = localStorage.getItem(BOOKING_CART_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export const findCategoryForService = (categories, service) => {
  if (!service) return null
  if (service.category && (service.category.id || service.category.name)) {
    return service.category
  }
  const categoryId = service.category_id || service.categoryId
  if (categoryId && Array.isArray(categories)) {
    const byId = categories.find((cat) => String(cat.id) === String(categoryId))
    if (byId) return byId
  }
  if (!Array.isArray(categories)) return null
  return (
    categories.find((cat) => cat.services?.some((s) => String(s.id) === String(service.id))) ||
    null
  )
}

export const normalizeProfessionalForCart = (professional) => {
  if (!professional) return null
  return {
    ...professional,
    image: professional.image || professional.image_url || null,
    image_url: professional.image_url || professional.image || null,
    role: professional.role || professional.specialty || null,
    specialty: professional.specialty || professional.role || null,
  }
}

export const buildCartItem = (service, professional, category = null) => {
  const pro = normalizeProfessionalForCart(professional)
  const cat = category || service?.category || null
  return {
    service: {
      ...service,
      category: cat,
      category_id: service.category_id || cat?.id,
    },
    professional: pro,
    category: cat
      ? {
          id: cat.id,
          name: cat.name,
        }
      : null,
  }
}

/** Merge incoming cart items; same service id is replaced (reassigned). */
export const mergeCartItems = (existing = [], incoming = []) => {
  const map = new Map()
  existing.forEach((item) => {
    if (item?.service?.id != null) map.set(String(item.service.id), item)
  })
  incoming.forEach((item) => {
    if (item?.service?.id != null) map.set(String(item.service.id), item)
  })
  return Array.from(map.values())
}

export const removeCartService = (existing = [], serviceId) =>
  existing.filter((item) => String(item.service?.id) !== String(serviceId))

export const cartToBookingServices = (summary = []) =>
  summary.map((item) => ({
    ...item.service,
    professional: normalizeProfessionalForCart(item.professional),
    selectedProfessional: normalizeProfessionalForCart(item.professional),
    professional_id: item.professional?.id,
    categoryName: item.category?.name || item.service?.category?.name,
    category_id: item.service?.category_id || item.category?.id,
  }))

export const resolveCartSpecialist = (summary = []) => {
  if (!summary.length) return null
  const ids = [...new Set(summary.map((item) => item.professional?.id).filter(Boolean))]
  if (ids.length === 1) {
    return normalizeProfessionalForCart(summary[0].professional)
  }
  return { id: 'any', name: 'Any Specialist', image: null, image_url: null }
}

export const liveProfessionalForCart = (stored, specialists = []) => {
  if (!stored) return stored
  if (stored.id === 'any') return stored
  const live = specialists.find((s) => {
    if (s == null) return false
    if (String(s.id) === String(stored.id)) return true
    if (stored.reference_id && s.reference_id && String(s.reference_id) === String(stored.reference_id)) {
      return true
    }
    return false
  })
  if (!live) return stored
  const next = normalizeProfessionalForCart({
    ...stored,
    ...live,
    name: live.name,
    role: live.role || live.specialty || stored.role,
    image: live.image || live.image_url || stored.image,
    image_url: live.image_url || live.image || stored.image_url,
    reference_id: live.reference_id || stored.reference_id,
  })
  if (
    next.name === stored.name &&
    next.role === stored.role &&
    (next.image_url || next.image) === (stored.image_url || stored.image)
  ) {
    return stored
  }
  return next
}

export const cartProfessionalName = (stored, specialists = []) =>
  liveProfessionalForCart(stored, specialists)?.name || stored?.name || 'Professional'

export const liveServiceForCart = (stored, categories = []) => {
  if (!stored) return stored
  const live =
    categories
      .flatMap((cat) => cat.services || [])
      .find((service) => String(service.id) === String(stored.id)) || null
  if (!live) return stored
  const duration =
    live.duration ||
    (live.duration_minutes != null ? `${live.duration_minutes} min` : stored.duration)
  const price = live.price ?? live.price_from ?? stored.price
  const durationMinutes = live.duration_minutes ?? stored.duration_minutes
  const samePrice = Number(price) === Number(stored.price)
  const sameDuration = duration === stored.duration && Number(durationMinutes || 0) === Number(stored.duration_minutes || 0)
  if (live.name === stored.name && sameDuration && samePrice) {
    return stored
  }
  return {
    ...stored,
    name: live.name,
    duration,
    duration_minutes: durationMinutes,
    price,
    price_from: price,
    description: live.description ?? stored.description,
    is_active: live.is_active ?? stored.is_active,
  }
}

/** Refresh an open booking's line items from live catalog + professionals. */
export const hydrateBookingServices = (services = [], specialists = [], categories = [], options = {}) => {
  if (!Array.isArray(services) || services.length === 0) return services
  const freezeCatalogPrices = Boolean(options.freezeCatalogPrices)
  let changed = false
  const next = services.map((service) => {
    const pro = liveProfessionalForCart(service.professional || service.selectedProfessional, specialists)
    const liveService = freezeCatalogPrices ? service : liveServiceForCart(service, categories)
    const prevPro = service.professional || service.selectedProfessional
    if (pro === prevPro && liveService === service) return service
    changed = true
    return {
      ...liveService,
      professional: pro || service.professional,
      selectedProfessional: pro || service.selectedProfessional,
    }
  })
  return changed ? next : services
}

export const hydrateBookingCart = (summary = [], specialists = [], categories = []) => {
  if (!Array.isArray(summary) || summary.length === 0) return summary
  let changed = false
  const next = summary.map((item) => {
    const professional = liveProfessionalForCart(item.professional, specialists)
    const service = liveServiceForCart(item.service, categories)
    const category = findCategoryForService(categories, service) || item.category
    if (professional === item.professional && service === item.service && category === item.category) {
      return item
    }
    changed = true
    return {
      ...item,
      professional,
      service: service
        ? {
            ...service,
            category: category || service.category,
            category_id: service.category_id || category?.id,
          }
        : item.service,
      category: category
        ? { id: category.id, name: category.name }
        : item.category,
    }
  })
  return changed ? next : summary
}

export const dispatchMergeBookingCart = (items) => {
  if (!Array.isArray(items) || items.length === 0) return
  const existing = readBookingCart()
  const merged = mergeCartItems(existing, items)
  try {
    localStorage.setItem(BOOKING_CART_STORAGE_KEY, JSON.stringify(merged))
  } catch {
    // no-op
  }
  window.dispatchEvent(
    new CustomEvent('mergeServicesBookingSummary', { detail: items }),
  )
  window.dispatchEvent(
    new CustomEvent('restoreServicesBookingSummary', { detail: merged }),
  )
}

export const dispatchRemoveFromBookingCart = (serviceId) => {
  if (serviceId == null) return
  const existing = readBookingCart()
  const next = removeCartService(existing, serviceId)
  try {
    if (next.length > 0) {
      localStorage.setItem(BOOKING_CART_STORAGE_KEY, JSON.stringify(next))
    } else {
      localStorage.removeItem(BOOKING_CART_STORAGE_KEY)
    }
  } catch {
    // no-op
  }
  window.dispatchEvent(
    new CustomEvent('removeFromServicesBookingSummary', { detail: { serviceId } }),
  )
}

export const dispatchRestoreBookingCart = (summary) => {
  window.dispatchEvent(
    new CustomEvent('restoreServicesBookingSummary', { detail: summary || [] }),
  )
}

/**
 * Wipe sticky services cart after a successful booking (storage + UI listeners).
 * Always clears localStorage first so a late restore/hydrate cannot resurrect lines.
 */
export const clearStickyBookingCart = () => {
  try {
    localStorage.removeItem(BOOKING_CART_STORAGE_KEY)
  } catch {
    /* no-op */
  }
  try {
    window.dispatchEvent(new CustomEvent('clearServicesBookingSummary'))
    // Empty detail must clear React state (restore handlers treat [] as clear).
    window.dispatchEvent(
      new CustomEvent('restoreServicesBookingSummary', { detail: [] }),
    )
  } catch {
    /* no-op */
  }
}
