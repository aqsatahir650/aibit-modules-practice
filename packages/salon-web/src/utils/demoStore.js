/**
 * Local store for campaign demo data (web).
 * Persists in localStorage while Try Demo is on; cleared when demo exits.
 */

import {
  DEMO_STORE_KEY,
  DEMO_USER_ID,
  isDemoMode,
} from './demoMode'

const STORE_KEY = DEMO_STORE_KEY

const emptyStore = () => ({
  appointments: [],
  notifications: [],
  supportRequests: [],
  favorites: {
    services: [],
    specialists: [],
    appointments: [],
  },
  cart: [],
})

const readRaw = () => {
  try {
    const local = localStorage.getItem(STORE_KEY)
    if (local != null) return local
    const session = sessionStorage.getItem(STORE_KEY)
    if (session != null) {
      try {
        localStorage.setItem(STORE_KEY, session)
        sessionStorage.removeItem(STORE_KEY)
      } catch {
        /* ignore */
      }
      return session
    }
  } catch {
    /* ignore */
  }
  return null
}

const readStore = () => {
  try {
    const raw = readRaw()
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw)
    return {
      appointments: Array.isArray(parsed.appointments) ? parsed.appointments : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      supportRequests: Array.isArray(parsed.supportRequests) ? parsed.supportRequests : [],
      favorites: {
        services: Array.isArray(parsed.favorites?.services) ? parsed.favorites.services : [],
        specialists: Array.isArray(parsed.favorites?.specialists) ? parsed.favorites.specialists : [],
        appointments: Array.isArray(parsed.favorites?.appointments) ? parsed.favorites.appointments : [],
      },
      cart: Array.isArray(parsed.cart) ? parsed.cart : [],
    }
  } catch {
    return emptyStore()
  }
}

const writeStore = (store) => {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store))
  } catch (e) {
    console.warn('Demo store write failed:', e)
  }
  try {
    sessionStorage.removeItem(STORE_KEY)
  } catch {
    /* ignore */
  }
}

export const clearDemoStore = () => {
  try {
    localStorage.removeItem(STORE_KEY)
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.removeItem(STORE_KEY)
  } catch {
    /* ignore */
  }
}

const makeId = () =>
  `demo-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

export const demoAddAppointment = (appointmentData) => {
  const store = readStore()
  const id = makeId()
  const notes = appointmentData.notes || '[DEMO — not saved to database]'
  const fromMatch = String(notes).match(/\[RESCHEDULED_FROM:([^\]]+)\]/i)
  const excludeId =
    appointmentData.excludeAppointmentId ||
    appointmentData.exclude_appointment_id ||
    (fromMatch ? fromMatch[1] : null)
  const record = {
    id,
    user_id: appointmentData.userId || DEMO_USER_ID,
    profile_id: appointmentData.profileId || DEMO_USER_ID,
    professional_id: appointmentData.professionalId || null,
    salon_id: appointmentData.salonId || null,
    appointment_date: appointmentData.appointmentDate,
    start_time: appointmentData.startTime,
    appointment_time: appointmentData.startTime,
    end_time: null,
    duration_minutes: appointmentData.durationMinutes,
    services: appointmentData.services || [],
    professional_data: appointmentData.professionalData || null,
    professional: appointmentData.professionalData?.primary || null,
    total_amount: appointmentData.totalAmount,
    payment_method: appointmentData.paymentMethod || 'cash',
    payment_status: appointmentData.paymentStatus || 'unpaid',
    status: appointmentData.status || 'confirmed',
    notes,
    group_booking_id:
      appointmentData.groupBookingId ||
      appointmentData.group_booking_id ||
      null,
    rescheduled_from_id: excludeId || null,
    created_at: new Date().toISOString(),
    _demo: true,
  }
  store.appointments.unshift(record)
  writeStore(store)

  // Reschedule: close the appointment(s) being replaced so Upcoming only shows the new one
  const excludeIds = new Set(
    [
      excludeId,
      ...(Array.isArray(appointmentData.excludeAppointmentIds)
        ? appointmentData.excludeAppointmentIds
        : []),
    ]
      .filter(Boolean)
      .map(String),
  )
  excludeIds.forEach((oldId) => {
    demoCloseAppointmentForReschedule(oldId, id)
  })

  return { success: true, data: record }
}

export const demoGetAppointments = (userId) => {
  const store = readStore()
  const uid = userId || DEMO_USER_ID
  return store.appointments.filter((a) => !userId || a.user_id === uid || a.user_id === DEMO_USER_ID)
}

export const demoCancelAppointment = (appointmentId, options = {}) => {
  const store = readStore()
  const idx = store.appointments.findIndex((a) => a.id === appointmentId)
  if (idx === -1) return { success: false, error: 'Appointment not found' }
  const prev = store.appointments[idx]
  const reason = options.reason || null
  const extraNotes = options.notes || null
  const nextNotes = [prev.notes, extraNotes].filter(Boolean).join('\n')
  store.appointments[idx] = {
    ...prev,
    status: 'cancelled',
    ...(reason ? { cancellation_reason: reason } : {}),
    ...(nextNotes ? { notes: nextNotes } : {}),
    ...(options.rescheduledToId
      ? { rescheduled_to_id: options.rescheduledToId }
      : {}),
  }
  writeStore(store)
  return { success: true, data: store.appointments[idx] }
}

/** System close during reschedule — old slot leaves Upcoming, shows as Rescheduled in Cancelled. */
export const demoCloseAppointmentForReschedule = (appointmentId, newAppointmentId = null) => {
  const tags = ['[CLOSED_FOR_RESCHEDULE]']
  if (newAppointmentId) tags.push(`[RESCHEDULED_TO:${newAppointmentId}]`)
  return demoCancelAppointment(appointmentId, {
    reason: 'rescheduled',
    notes: tags.join('\n'),
    rescheduledToId: newAppointmentId || null,
  })
}

export const demoUpdateAppointment = (appointmentId, patch) => {
  const store = readStore()
  const idx = store.appointments.findIndex((a) => a.id === appointmentId)
  if (idx === -1) return { success: false, error: 'Appointment not found' }
  store.appointments[idx] = { ...store.appointments[idx], ...patch }
  writeStore(store)
  return { success: true, data: store.appointments[idx] }
}

export const demoAddFavoriteService = (serviceId, professionalId = null) => {
  const store = readStore()
  if (!store.favorites.services.includes(serviceId)) {
    store.favorites.services.push(serviceId)
  }
  writeStore(store)
  return { success: true, error: null }
}

export const demoRemoveFavoriteService = (serviceId) => {
  const store = readStore()
  store.favorites.services = store.favorites.services.filter((id) => id !== serviceId)
  writeStore(store)
  return { success: true, error: null }
}

export const demoAddFavoriteProfessional = (professionalId) => {
  const store = readStore()
  if (!store.favorites.specialists.includes(professionalId)) {
    store.favorites.specialists.push(professionalId)
  }
  writeStore(store)
  return { success: true, error: null }
}

export const demoRemoveFavoriteProfessional = (professionalId) => {
  const store = readStore()
  store.favorites.specialists = store.favorites.specialists.filter((id) => id !== professionalId)
  writeStore(store)
  return { success: true, error: null }
}

export const demoGetFavoriteServiceIds = () => readStore().favorites.services
export const demoGetFavoriteProfessionalIds = () => readStore().favorites.specialists

export const demoGetAllFavorites = () => {
  const f = readStore().favorites
  return {
    success: true,
    data: {
      services: f.services,
      professionals: f.specialists,
      appointments: f.appointments,
    },
    error: null,
  }
}

export const demoAddFavoriteAppointment = (appointmentData) => {
  const store = readStore()
  const hash = appointmentData?.hash || makeId()
  store.favorites.appointments.push({ ...appointmentData, hash, _demo: true })
  writeStore(store)
  return { success: true, error: null }
}

export const demoRemoveFavoriteAppointment = (hash) => {
  const store = readStore()
  store.favorites.appointments = store.favorites.appointments.filter((a) => a.hash !== hash)
  writeStore(store)
  return { success: true, error: null }
}

export const demoGetFavoriteAppointments = () => readStore().favorites.appointments

export const demoAddNotification = ({ title, message, type, relatedId = null }) => {
  const store = readStore()
  const record = {
    id: makeId(),
    user_id: DEMO_USER_ID,
    title,
    body: message,
    message,
    data: { type },
    type,
    related_id: relatedId,
    read: false,
    created_at: new Date().toISOString(),
    _demo: true,
  }
  store.notifications.unshift(record)
  writeStore(store)
  return record
}

export const demoGetNotifications = (limit = 50, unreadOnly = false) => {
  const list = readStore().notifications
  return (unreadOnly ? list.filter((n) => !n.read) : list).slice(0, limit)
}

export const demoGetUnreadNotificationCount = () =>
  readStore().notifications.filter((n) => !n.read).length

export const demoMarkNotificationRead = (notificationId) => {
  const store = readStore()
  const idx = store.notifications.findIndex((n) => n.id === notificationId)
  if (idx !== -1) {
    store.notifications[idx] = { ...store.notifications[idx], read: true }
    writeStore(store)
  }
  return { success: true }
}

export const demoMarkAllNotificationsRead = () => {
  const store = readStore()
  store.notifications = store.notifications.map((n) => ({ ...n, read: true }))
  writeStore(store)
  return { success: true }
}

export const demoAddSupportRequest = (requestData) => {
  const store = readStore()
  const record = {
    id: makeId(),
    user_id: DEMO_USER_ID,
    first_name: requestData.firstName || '',
    last_name: requestData.lastName || '',
    email: requestData.email || '',
    phone: requestData.phone || '',
    note: requestData.note || '',
    status: 'pending',
    created_at: new Date().toISOString(),
    _demo: true,
  }
  store.supportRequests.unshift(record)
  writeStore(store)
  return record
}

export const demoGetSupportRequests = () => readStore().supportRequests

/* ── Demo cart (localStorage-backed) ─────────────────────────────── */

export const demoGetCart = (salonId = null) => {
  const store = readStore()
  const items = salonId
    ? store.cart.filter((item) => String(item.salonId || item.salon_id) === String(salonId))
    : store.cart
  return { items, itemCount: items.length, _demo: true }
}

export const demoAddCartItem = (payload, salonId = null) => {
  const store = readStore()
  const id = makeId()
  const record = {
    ...payload,
    id,
    cartItemId: id,
    salonId: salonId || payload?.salonId || payload?.salon_id || null,
    salon_id: salonId || payload?.salonId || payload?.salon_id || null,
    created_at: new Date().toISOString(),
    _demo: true,
  }
  store.cart.unshift(record)
  writeStore(store)
  return record
}

export const demoUpdateCartItem = (itemId, patch, salonId = null) => {
  const store = readStore()
  const idx = store.cart.findIndex(
    (item) => String(item.id || item.cartItemId) === String(itemId),
  )
  if (idx === -1) throw new Error('Cart item not found')
  const prev = store.cart[idx]
  const next = {
    ...prev,
    ...patch,
    id: prev.id,
    cartItemId: prev.cartItemId || prev.id,
    salonId: salonId || patch?.salonId || prev.salonId || prev.salon_id,
    salon_id: salonId || patch?.salonId || prev.salonId || prev.salon_id,
    _demo: true,
  }
  store.cart[idx] = next
  writeStore(store)
  return next
}

export const demoRemoveCartItem = (itemId) => {
  const store = readStore()
  const before = store.cart.length
  store.cart = store.cart.filter(
    (item) => String(item.id || item.cartItemId) !== String(itemId),
  )
  writeStore(store)
  return { removed: before !== store.cart.length }
}

export const demoClearCart = (salonId = null) => {
  const store = readStore()
  if (salonId) {
    store.cart = store.cart.filter(
      (item) => String(item.salonId || item.salon_id) !== String(salonId),
    )
  } else {
    store.cart = []
  }
  writeStore(store)
  return { items: [], itemCount: 0 }
}

export const demoValidateCart = ({ salonId = null, itemIds = null } = {}) => {
  const { items } = demoGetCart(salonId)
  const wanted = Array.isArray(itemIds) && itemIds.length
    ? new Set(itemIds.map(String))
    : null
  const scoped = wanted
    ? items.filter((item) => wanted.has(String(item.id || item.cartItemId)))
    : items
  return {
    ok: true,
    items: scoped.map((item) => ({
      cartItemId: item.id || item.cartItemId,
      ok: true,
      errors: [],
    })),
  }
}

/**
 * Convert selected demo cart lines into local appointments and drop them from cart.
 */
export const demoCheckoutCart = ({
  salonId = null,
  itemIds = [],
  paymentMethod = 'cash',
} = {}) => {
  const store = readStore()
  const wanted = new Set((itemIds || []).map(String))
  const booked = []
  const failed = []
  const keepInCart = []

  for (const item of store.cart) {
    const id = String(item.id || item.cartItemId)
    const sameSalon =
      !salonId || String(item.salonId || item.salon_id) === String(salonId)
    if (!wanted.has(id) || !sameSalon) {
      keepInCart.push(item)
      continue
    }

    try {
      const toLooseTime = (value) => {
        if (!value) return null
        if (typeof value === 'object') {
          return value.startTime || value.start_time || value.slot || value.time || null
        }
        return value
      }
      const services = Array.isArray(item.services) ? item.services : []
      const daySelections = Array.isArray(item.daySelections) ? item.daySelections : []
      const dayNums = [
        ...new Set([
          ...services.map((s) => Number(s.dayNumber || s.day_number) || 1),
          ...daySelections.map((d, i) => Number(d?.dayNumber || d?.day_number) || i + 1),
        ]),
      ].sort((a, b) => a - b)
      const isMultiDay = dayNums.length > 1 || daySelections.length > 1
      const groupBookingId = isMultiDay ? makeId() : null
      const totalAmount =
        Number(item.pricing?.total ?? item.total ?? item.totalAmount) ||
        services.reduce((sum, s) => sum + (Number(s.priceSnapshot || s.price) || 0), 0)

      const createOneDay = (dayNumber, dayServices, daySel, isPrimary) => {
        const first = dayServices[0] || {}
        const appointmentDate =
          first.date ||
          daySel?.date ||
          item.date ||
          item.appointmentDate ||
          null
        const startTime =
          first.startTime ||
          first.start_time ||
          daySel?.startTime ||
          daySel?.start_time ||
          toLooseTime(daySel?.time) ||
          item.startTime ||
          item.time ||
          null
        const durationMinutes = dayServices.reduce(
          (sum, s) => sum + (Number(s.durationMinutes || s.duration_minutes) || 0),
          0,
        )
        const mappedServices = dayServices.map((s) => ({
          id: s.serviceId || s.id,
          name: s.name || s.serviceName || 'Service',
          price: s.priceSnapshot ?? s.price ?? 0,
          duration: s.durationMinutes ? `${s.durationMinutes} min` : s.duration,
          duration_minutes: s.durationMinutes || s.duration_minutes || 60,
          professional: s.professionalId
            ? { id: s.professionalId, name: s.professionalName }
            : null,
          professional_id: s.professionalId || null,
          scheduled_start_time: s.startTime || null,
          scheduled_end_time: s.endTime || null,
          scheduled_date: s.date || appointmentDate,
          day_number: dayNumber,
        }))
        const pros = mappedServices
          .map((s) => s.professional)
          .filter((p) => p && p.id)
        const primary = pros[0] || null
        return demoAddAppointment({
          userId: DEMO_USER_ID,
          profileId: DEMO_USER_ID,
          professionalId: primary?.id || first.professionalId || null,
          salonId: salonId || item.salonId || item.salon_id,
          appointmentDate,
          startTime,
          durationMinutes: durationMinutes || 60,
          services: mappedServices,
          professionalData: {
            primary,
            professionals: pros,
            professionalIds: [...new Set(pros.map((p) => p.id))],
            original: null,
          },
          totalAmount: isPrimary ? totalAmount : 0,
          paymentMethod: paymentMethod || 'cash',
          paymentStatus: paymentMethod === 'card' ? 'paid' : 'unpaid',
          status: 'confirmed',
          notes: isMultiDay
            ? `[DEMO — cart checkout]\n[Day ${dayNumber}]`
            : '[DEMO — cart checkout, not saved to database]',
          groupBookingId,
          group_booking_id: groupBookingId,
        })
      }

      let createdPrimary = null
      if (isMultiDay) {
        for (let i = 0; i < dayNums.length; i++) {
          const dayNumber = dayNums[i]
          const dayServices = services.filter(
            (s) => (Number(s.dayNumber || s.day_number) || 1) === dayNumber,
          )
          const daySel =
            daySelections.find(
              (d) => (Number(d?.dayNumber || d?.day_number) || 0) === dayNumber,
            ) || daySelections[i] || null
          const created = createOneDay(
            dayNumber,
            dayServices.length ? dayServices : services,
            daySel,
            i === 0,
          )
          if (!created.success) {
            failed.push({
              cartItemId: id,
              message: created.error || 'Could not create demo booking',
            })
            keepInCart.push(item)
            createdPrimary = null
            break
          }
          if (i === 0) createdPrimary = created
        }
      } else {
        const created = createOneDay(1, services, daySelections[0] || null, true)
        if (!created.success) {
          failed.push({
            cartItemId: id,
            message: created.error || 'Could not create demo booking',
          })
          keepInCart.push(item)
          continue
        }
        createdPrimary = created
      }

      if (!createdPrimary) continue

      booked.push({
        cartItemId: id,
        id: createdPrimary.data.id,
        appointmentId: createdPrimary.data.id,
        appointment: createdPrimary.data,
      })
    } catch (err) {
      failed.push({
        cartItemId: id,
        message: err?.message || 'Demo checkout failed',
      })
      keepInCart.push(item)
    }
  }

  const bookedIds = new Set(booked.map((b) => String(b.cartItemId)))
  const latest = readStore()
  latest.cart = latest.cart.filter(
    (item) => !bookedIds.has(String(item.id || item.cartItemId)),
  )
  writeStore(latest)

  const data = { booked, failed, ok: failed.length === 0 }
  return { data, envelope: { success: true, data }, status: 200 }
}

/** Guard helper for services */
export const assertDemoOrContinue = () => isDemoMode()
