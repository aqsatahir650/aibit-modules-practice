/**
 * Convert a backend cart item into ServiceBookingModal booking state.
 */

import { hydrateBookingServices } from './bookingCartUtils'
import { reorderDurationSplitByDate } from './cartEditSave'
import { fetchBookingQuote, quoteToUiTotals } from './bookingQuote'

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const anySpecialist = {
  id: 'any',
  name: 'Any Professional',
  specialty: 'Fastest match',
  role: 'Fastest match',
  image: '',
  image_url: null,
  rating: 0,
}

function findCatalogService(serviceId, categories = []) {
  for (const cat of categories || []) {
    const hit = (cat.services || []).find((s) => String(s.id) === String(serviceId))
    if (hit) {
      return {
        ...hit,
        category_id: hit.category_id || cat.id,
        categoryName: cat.name,
        group: cat.name,
      }
    }
  }
  return null
}

function findSpecialist(professionalId, specialists = []) {
  if (!professionalId || professionalId === 'any') return anySpecialist
  return (
    (specialists || []).find((s) => String(s.id) === String(professionalId)) || {
      id: professionalId,
      name: 'Specialist',
    }
  )
}

function toHm(value) {
  if (value == null || value === '') return null
  if (typeof value === 'object') {
    return toHm(
      value.slotStart ||
        value.slot ||
        value.start ||
        value.startTime ||
        value.start_time ||
        value.time ||
        '',
    )
  }
  const s = String(value).trim()
  if (!s) return null
  const m24 = s.match(/^(\d{1,2}):(\d{2})/)
  if (m24) return `${String(m24[1]).padStart(2, '0')}:${m24[2]}`
  const m12 = s.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i)
  if (!m12) return null
  let h = parseInt(m12[1], 10)
  const min = m12[2]
  const period = m12[3].toUpperCase()
  if (period === 'PM' && h !== 12) h += 12
  if (period === 'AM' && h === 12) h = 0
  return `${String(h).padStart(2, '0')}:${min}`
}

function toDisplayTime(hhmm) {
  const raw = toHm(hhmm)
  if (!raw) return null
  const [hStr, m] = raw.split(':')
  let h = parseInt(hStr, 10)
  const period = h >= 12 ? 'PM' : 'AM'
  if (h === 0) h = 12
  else if (h > 12) h -= 12
  return `${h}:${m} ${period}`
}

function toSlotTime(startRaw, endRaw = null) {
  const start = toHm(startRaw)
  if (!start) return null
  const end = toHm(endRaw)
  const startDisplay = toDisplayTime(start)
  const endDisplay = end ? toDisplayTime(end) : null
  return {
    // Keep HH:MM for matching + 12h labels so Change time highlights the slot
    slot: endDisplay ? `${startDisplay} - ${endDisplay}` : startDisplay || start,
    slotStart: startDisplay || start,
    slotEnd: endDisplay || undefined,
    time: start,
    start,
    ...(end ? { end, endTime: end } : {}),
  }
}

function formatDisplayDate(iso) {
  const raw = String(iso || '').slice(0, 10)
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return raw || ''
  const year = Number(m[1])
  const monthIdx = Number(m[2]) - 1
  const day = Number(m[3])
  if (!Number.isFinite(year) || monthIdx < 0 || monthIdx > 11) return raw
  return `${MONTHS[monthIdx]} ${day}, ${year}`
}

function resolveFocusService(services, focusService) {
  if (!focusService || !services?.length) return services?.[0] || null
  const focusId = String(
    focusService.serviceId || focusService.service_id || focusService.id || '',
  )
  const focusDay = Number(focusService.dayNumber ?? focusService.day_number)
  const hasDay = Number.isFinite(focusDay) && focusDay > 0

  const exact = services.find((s) => {
    const idOk = !focusId || String(s.id) === focusId
    const dayOk = !hasDay || Number(s.day_number) === focusDay
    return idOk && dayOk
  })
  if (exact) return exact
  if (focusId) {
    const byId = services.find((s) => String(s.id) === focusId)
    if (byId) return byId
  }
  if (hasDay) {
    const byDay = services.find((s) => Number(s.day_number) === focusDay)
    if (byDay) return byDay
  }
  return services[0] || null
}

/**
 * @returns {{ bookingPatch: object, startStep: number, focusDayNumber: number, focusServiceId: string|null, focusServiceIndex: number }}
 */
export function cartItemToBookingState(
  item,
  { categories = [], specialists = [], focusService = null } = {},
) {
  if (!item) return null
  const bookingType = String(item.bookingType || item.booking_type || 'normal')
  const offerId = item.offerId || item.offer_id || null
  const isOffer = bookingType === 'offer' || Boolean(offerId)
  const isMultiDay =
    bookingType === 'multi_day' ||
    (Array.isArray(item.daySelections || item.day_selections) &&
      (item.daySelections || item.day_selections).length > 1)

  const daySelectionsRaw = item.daySelections || item.day_selections || []
  const dayByNumber = new Map()
  ;(Array.isArray(daySelectionsRaw) ? daySelectionsRaw : []).forEach((d, idx) => {
    const dayNumber = Number(d?.dayNumber ?? d?.day_number) || idx + 1
    dayByNumber.set(dayNumber, d)
  })

  const rawServices = Array.isArray(item.services) ? item.services : []
  const services = rawServices.map((row) => {
    const serviceId = row.serviceId || row.service_id
    const fromCatalog = findCatalogService(serviceId, categories)
    const proId = row.professionalId || row.professional_id
    const allowAny =
      Boolean(row.allowAnyProfessional || row.allow_any_professional) ||
      !proId ||
      proId === 'any'
    const namedPro =
      proId && proId !== 'any'
        ? findSpecialist(proId, specialists) || {
            id: proId,
            name: row.professionalName || row.professional_name || 'Specialist',
          }
        : null
    const anyPro = findSpecialist('any', specialists) || {
      id: 'any',
      name: 'Any professional',
    }
    // Keep the matched pro for booking/segments even when allow-any was the preference.
    const pro = namedPro || anyPro
    const durationMinutes =
      Number(row.durationMinutes || row.duration_minutes) ||
      Number(fromCatalog?.duration_minutes) ||
      60
    const dayNumber = Number(row.dayNumber || row.day_number) || 1
    const daySel = dayByNumber.get(dayNumber) || null
    const date = row.date || row.scheduled_date || daySel?.date || null
    const start =
      toHm(row.startTime || row.start_time || row.scheduled_start_time) ||
      toHm(daySel?.startTime || daySel?.start_time || daySel?.time) ||
      null
    const end =
      toHm(row.endTime || row.end_time || row.scheduled_end_time) ||
      toHm(daySel?.endTime || daySel?.end_time) ||
      null
    return {
      ...(fromCatalog || {
        id: serviceId,
        name: row.name || row.serviceName || 'Service',
        duration_minutes: durationMinutes,
        price: row.priceSnapshot || row.price_snapshot || 0,
      }),
      id: serviceId,
      name: fromCatalog?.name || row.name || row.serviceName || 'Service',
      day_number: dayNumber,
      duration_minutes: durationMinutes,
      professional: pro,
      selectedProfessional: pro,
      professional_id: namedPro && namedPro.id !== 'any' ? namedPro.id : null,
      allowAnyProfessional: allowAny && !namedPro,
      assignedProfessional: namedPro || null,
      scheduled_date: date,
      scheduled_start_time: start,
      scheduled_end_time: end,
      price_from: row.priceSnapshot ?? row.price_snapshot ?? fromCatalog?.price_from,
    }
  })

  const totalDays = Math.max(
    Number(item.total_days || item.totalDays) || 0,
    dayByNumber.size,
    Array.isArray(daySelectionsRaw) ? daySelectionsRaw.length : 0,
    ...services.map((s) => Number(s.day_number) || 1),
    1,
  )

  let daySelections = Array.from({ length: totalDays }, (_, idx) => {
    const dayNumber = idx + 1
    const fromApi = dayByNumber.get(dayNumber) || daySelectionsRaw[idx] || null
    const svcOnDay = services.find((s) => Number(s.day_number) === dayNumber)
    const date = fromApi?.date || svcOnDay?.scheduled_date || ''
    const start =
      toHm(fromApi?.startTime || fromApi?.start_time || fromApi?.time) ||
      svcOnDay?.scheduled_start_time ||
      null
    const end =
      toHm(fromApi?.endTime || fromApi?.end_time) ||
      svcOnDay?.scheduled_end_time ||
      null
    return {
      dayNumber,
      date: date || '',
      formattedDate: date ? formatDisplayDate(date) : '',
      time: toSlotTime(start, end),
    }
  })

  let hydratedServices = services
  // Duration-split: Day 1 must be the earlier calendar visit.
  if (!isOffer && isMultiDay && daySelections.length > 1) {
    const reordered = reorderDurationSplitByDate(hydratedServices, daySelections)
    hydratedServices = reordered.services.map((service) => ({
      ...service,
      scheduled_date:
        reordered.daySelections[(Number(service.day_number) || 1) - 1]?.date ||
        service.scheduled_date,
    }))
    daySelections = reordered.daySelections.map((sel) => ({
      ...sel,
      formattedDate: sel?.date ? formatDisplayDate(sel.date) : sel?.formattedDate || '',
      time: sel?.time || toSlotTime(sel?.startTime, sel?.endTime),
    }))
  }

  const focused = resolveFocusService(hydratedServices, focusService)
  // After date reorder, prefer the service's new day_number over the stale cart label.
  const focusDayNumber = Number(focused?.day_number) || 1
  const focusServiceId = focused?.id
    ? String(focused.id)
    : focusService?.serviceId || focusService?.service_id
      ? String(focusService.serviceId || focusService.service_id)
      : null
  const focusServiceIndex = Math.max(
    0,
    hydratedServices.findIndex((s) => {
      const idOk = !focusServiceId || String(s.id) === String(focusServiceId)
      const dayOk = Number(s.day_number) === focusDayNumber
      return idOk && dayOk
    }),
  )
  const focusDaySel = daySelections[focusDayNumber - 1] || null
  const selectedDate =
    focused?.scheduled_date || focusDaySel?.date || hydratedServices[0]?.scheduled_date || ''
  const selectedTimeHm =
    focused?.scheduled_start_time ||
    focusDaySel?.time?.time ||
    hydratedServices[0]?.scheduled_start_time ||
    null
  const selectedTime = toSlotTime(
    selectedTimeHm,
    focused?.scheduled_end_time || focusDaySel?.time?.end,
  )

  const policy = item.offerPolicySnapshot || item.offer_policy_snapshot || {}
  const startsAt =
    item.starts_at ||
    item.startsAt ||
    policy.starts_at ||
    policy.startsAt ||
    null
  const endsAt =
    item.ends_at ||
    item.endsAt ||
    policy.ends_at ||
    policy.endsAt ||
    null

  const deal = isOffer
    ? {
        id: offerId,
        title: item.title || item.offerTitle || 'Package',
        total_days: totalDays,
        isPackageOffer: true,
        isDurationSplit: false,
        ...policy,
        // Required so date picker blocks outside the offer window
        starts_at: startsAt,
        ends_at: endsAt,
        startsAt,
        endsAt,
      }
    : isMultiDay
      ? {
          id: null,
          title: 'Multi-day booking',
          total_days: totalDays,
          isDurationSplit: true,
          isPackageOffer: false,
        }
      : null

  const bookingPatch = {
    services: hydrateBookingServices(hydratedServices, specialists, categories),
    specialist: focused?.professional || hydratedServices.find((s) => s.professional?.id && s.professional.id !== 'any')?.professional || anySpecialist,
    date: selectedDate || '',
    time: selectedTime,
    deal,
    daySelections: totalDays > 1 ? daySelections : [],
    discount: Number(item.pricingSnapshot?.discount || item.pricing_snapshot?.discount) || 0,
    discountCode: '',
    paymentMethod: 'cash',
    editingCartItemId: item.id || item.cartItemId || null,
    schedulingMode: item.schedulingMode || item.scheduling_mode || 'continuous',
    serviceTimeSelections: {},
    cartEditFocusServiceId: focusServiceId,
    cartEditFocusDayNumber: focusDayNumber,
    cartEditSingleService: true,
  }

  return {
    bookingPatch,
    startStep: isOffer ? 1 : 2,
    focusDayNumber,
    focusServiceId,
    focusServiceIndex,
    editorFocus: null,
  }
}

function parseServiceDurationMinutes(service) {
  const n =
    Number(service?.duration_minutes) ||
    Number(service?.durationMinutes) ||
    Number(service?.duration) ||
    0
  return Number.isFinite(n) && n > 0 ? n : 60
}

function toStartTime24(value) {
  if (value == null || value === '') return null
  if (typeof value === 'object') {
    return toStartTime24(
      value.time ||
        value.start ||
        value.slotStart ||
        value.slot ||
        value.startTime ||
        value.start_time ||
        '',
    )
  }
  const hm = toHm(value)
  return hm ? `${hm}:00` : null
}

/**
 * Build the same pending payload used by Review & Confirm card booking
 * (createPaymentHoldFromPending → Stripe → confirmPaymentHold).
 *
 * @returns {Promise<{ success: boolean, pending?: object, bookingPatch?: object, error?: string }>}
 */
export async function buildCartItemPaymentPending(
  item,
  {
    userId,
    profileId = null,
    salonId,
    specialists = [],
    categories = [],
    pricingHint = null,
  } = {},
) {
  if (!item) return { success: false, error: 'Missing cart item' }
  if (!userId) return { success: false, error: 'Sign in to pay by card.' }
  if (!salonId) return { success: false, error: 'Select a salon before checkout.' }

  const hydrated = cartItemToBookingState(item, { categories, specialists })
  const patch = hydrated?.bookingPatch
  if (!patch?.services?.length) {
    return { success: false, error: 'Could not prepare this cart item for payment.' }
  }

  const deal = patch.deal || null
  const isOffer = Boolean(deal?.id) && !deal?.isDurationSplit
  const daySelections = Array.isArray(patch.daySelections) ? patch.daySelections : []
  const isMultiDay =
    daySelections.length > 1 ||
    Boolean(deal?.isDurationSplit) ||
    Boolean(deal?.isPackageOffer && Number(deal?.total_days) > 1)

  const mappedServices = patch.services.map((service) => {
    const candidates = [
      service.assignedProfessional,
      service.selectedProfessional,
      service.professional,
      patch.specialist,
    ]
    const finalProfessional =
      candidates.find((p) => p && p.id && p.id !== 'any') ||
      anySpecialist
    const proId =
      finalProfessional?.id && finalProfessional.id !== 'any'
        ? finalProfessional.id
        : service.professional_id && service.professional_id !== 'any'
          ? service.professional_id
          : null
    return {
      id: service.id,
      name: service.name,
      price: service.price ?? service.price_from ?? 0,
      duration: parseServiceDurationMinutes(service),
      duration_minutes: parseServiceDurationMinutes(service),
      category_id: service.category_id,
      professional: finalProfessional,
      selectedProfessional: finalProfessional,
      assignedProfessional:
        finalProfessional?.id && finalProfessional.id !== 'any' ? finalProfessional : null,
      allowAnyProfessional: Boolean(service.allowAnyProfessional) && !proId,
      professional_id: proId,
      day_number: service.day_number || 1,
      scheduled_start_time: service.scheduled_start_time || null,
      scheduled_end_time: service.scheduled_end_time || null,
      scheduled_date: service.scheduled_date || null,
    }
  })

  const serviceProfessionals = mappedServices
    .map((service) => service.professional)
    .filter((prof) => prof && prof.id && prof.id !== 'any')
  const professionalIds = [
    ...new Set(serviceProfessionals.map((prof) => prof.id).filter(Boolean)),
  ]
  const primaryPro =
    serviceProfessionals[0] ||
    (patch.specialist?.id && patch.specialist.id !== 'any' ? patch.specialist : null)
  const professionalData = {
    primary: primaryPro || null,
    professionals: serviceProfessionals,
    professionalIds,
    original: primaryPro || null,
  }

  const serviceIds = mappedServices.map((s) => s.id).filter(Boolean)
  let serverQuote = null
  let totalAmount = 0
  try {
    serverQuote = await fetchBookingQuote({
      salonId,
      serviceIds,
      offerId: isOffer ? deal.id : null,
      promoCode: patch.promoCode || (!isOffer ? patch.discountCode : null) || null,
    })
    totalAmount = quoteToUiTotals(serverQuote).total
  } catch (err) {
    console.warn('[cart card] quote failed, falling back to cart pricing', err?.message || err)
  }

  if (!(totalAmount > 0)) {
    totalAmount =
      Number(pricingHint?.total) ||
      Number(item.pricingSnapshot?.total) ||
      Number(item.pricing_snapshot?.total) ||
      0
  }
  if (!(totalAmount > 0)) {
    return { success: false, error: 'Could not determine payment amount for this cart item.' }
  }

  const totalDuration = mappedServices.reduce(
    (sum, s) => sum + parseServiceDurationMinutes(s),
    0,
  )

  if (isMultiDay) {
    const days = Number(deal?.total_days || daySelections.length) || daySelections.length
    const allDaysReady =
      days > 0 &&
      Array.from({ length: days }).every((_, i) => {
        const sel = daySelections[i]
        return sel?.date && (sel?.time || mappedServices.some((s) => Number(s.day_number) === i + 1 && s.scheduled_start_time))
      })
    if (!allDaysReady || !mappedServices.length) {
      return {
        success: false,
        error: 'This package is missing a date or time. Edit it in the cart, then try again.',
      }
    }

    const startTime =
      toStartTime24(daySelections[0]?.time) ||
      toStartTime24(mappedServices.find((s) => Number(s.day_number) === 1)?.scheduled_start_time) ||
      null

    return {
      success: true,
      bookingPatch: patch,
      pending: {
        isMultiDay: true,
        userId,
        profileId: profileId || null,
        salonId,
        daySelections,
        services: mappedServices,
        totalAmount,
        _serverQuote: serverQuote,
        paymentMethod: 'card',
        paymentStatus: 'unpaid',
        status: 'pending',
        notes: null,
        offerId: isOffer ? deal.id : null,
        promoCode: patch.promoCode || (!isOffer ? patch.discountCode : null) || null,
        appointmentDate: daySelections[0]?.date,
        startTime,
        professionalData,
        cartItemId: item.id || item.cartItemId || null,
      },
    }
  }

  const appointmentDate = patch.date || mappedServices[0]?.scheduled_date || null
  const startTime =
    toStartTime24(patch.time) ||
    toStartTime24(mappedServices[0]?.scheduled_start_time) ||
    null

  if (!appointmentDate || !startTime || !mappedServices.length) {
    return {
      success: false,
      error: 'This cart item is missing a date or time. Edit it, then try again.',
    }
  }

  return {
    success: true,
    bookingPatch: patch,
    pending: {
      userId,
      profileId: profileId || null,
      professionalId: primaryPro?.id || null,
      salonId,
      appointmentDate,
      startTime,
      durationMinutes: totalDuration,
      services: mappedServices,
      professionalData,
      totalAmount,
      _serverQuote: serverQuote,
      paymentMethod: 'card',
      paymentStatus: 'unpaid',
      status: 'pending',
      notes: null,
      offerId: isOffer ? deal.id : null,
      promoCode: patch.promoCode || (!isOffer ? patch.discountCode : null) || null,
      cartItemId: item.id || item.cartItemId || null,
    },
  }
}
