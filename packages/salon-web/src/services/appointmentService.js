import { api } from './apiClient'
import { DEMO_USER_ID, isDemoMode } from '../utils/demoMode'
import { getSelectedSalonId, belongsToSalon } from '../utils/salonScope'
import {
  demoAddAppointment,
  demoCancelAppointment,
  demoCloseAppointmentForReschedule,
  demoGetAppointments,
  demoUpdateAppointment,
} from '../utils/demoStore'
import { distributeServicesForMultiDay } from '../utils/multiDayServices'
import {
  fetchServerSlotsByProDuration,
  sequentialStartsFromServerSlots,
} from './serverSlots'
import { formatTimeForDisplay } from '../components/Dashboard/dashboardUtils'

/**
 * Appointment Service
 * Handles appointment CRUD operations and availability checks
 * Campaign demo: writes go to local session store only (never Supabase).
 */

// Campaign demo opening hours — slots are generated locally so the demo never
// depends on schedule/segment tables the anonymous visitor may not read.
const DEMO_OPEN_MINUTES = 9 * 60
const DEMO_CLOSE_MINUTES = 19 * 60
const DEMO_STEP_MINUTES = 15

/** "HH:MM" or "HH:MM:SS" → minutes from midnight (or null). */
const parseTimeToMinutes = (time) => {
  if (time == null || time === '') return null
  if (typeof time === 'number' && Number.isFinite(time)) return Math.floor(time)
  const s = String(time).trim()
  const m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i)
  if (!m) return null
  let hours = Number(m[1])
  const minutes = Number(m[2])
  const ampm = m[3]?.toUpperCase()
  if (ampm === 'PM' && hours < 12) hours += 12
  if (ampm === 'AM' && hours === 12) hours = 0
  return hours * 60 + minutes
}

/** Minutes from midnight → "HH:MM". */
const minutesToTimeString = (totalMinutes) => {
  const mins = ((Number(totalMinutes) % (24 * 60)) + 24 * 60) % (24 * 60)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Parse YYYY-MM-DD as a local Date (avoids UTC weekday/off-by-one bugs). */
const parseLocalDateKey = (date) => {
  const key = String(date || '').slice(0, 10)
  const [y, m, d] = key.split('-').map(Number)
  if (y && m && d) return new Date(y, m - 1, d)
  const fallback = new Date(date)
  return Number.isNaN(fallback.getTime()) ? new Date() : fallback
}

/** Normalize to HH:MM:SS for Postgres TIME params. */
const toPgTime = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const h = Math.floor(value / 60) % 24
    const m = value % 60
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`
  }
  const s = String(value || '').trim()
  if (/^\d{1,2}:\d{2}:\d{2}/.test(s)) {
    const [hh, mm, ss] = s.split(':')
    return `${String(hh).padStart(2, '0')}:${mm}:${String(ss).slice(0, 2).padStart(2, '0')}`
  }
  if (/^\d{1,2}:\d{2}/.test(s)) {
    const [hh, mm] = s.split(':')
    return `${String(hh).padStart(2, '0')}:${mm}:00`
  }
  return null
}

/**
 * Cross-user busy intervals via SECURITY DEFINER RPC.
 * Direct table SELECTs are RLS-scoped to the caller's own appointments only.
 */
const fetchBusyIntervalsByProfessionalRpc = async (
  professionalIds,
  date,
  excludeAppointmentId = null,
  excludeAppointmentIds = [],
) => {
  const ids = (professionalIds || []).filter(Boolean).map(String)
  const byPro = {}
  ids.forEach((id) => {
    byPro[id] = []
  })
  if (!date || ids.length === 0) return byPro

  const excludeSet = normalizeExcludeAppointmentIds(excludeAppointmentId, excludeAppointmentIds)
  const primaryExclude =
    excludeAppointmentId != null && excludeAppointmentId !== ''
      ? String(excludeAppointmentId)
      : excludeSet.size > 0
        ? [...excludeSet][0]
        : null

  const raw = await api.availability(date, ids, {
    ...(primaryExclude ? { excludeAppointmentId: primaryExclude } : {}),
    ...(excludeSet.size > 0 ? { excludeAppointmentIds: [...excludeSet] } : {}),
  })
  const rows = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.professionals)
      ? raw.professionals
      : []
  ;(rows || []).forEach((row) => {
    const pid = row.professionalId ? String(row.professionalId) : null
    if (!pid) return
    if (!byPro[pid]) byPro[pid] = []
    ;(row.busy || []).forEach((busy) => {
      const appointmentId = busy.appointment_id || busy.appointmentId || null
      if (appointmentId && excludeSet.has(String(appointmentId))) return
      byPro[pid].push({
        professional_id: pid,
        start_time: busy.start_time,
        end_time: busy.end_time,
        appointment_id: appointmentId,
      })
    })
  })
  return byPro
}

/** Prefer authoritative slots from the API when provided. */
export const fetchServerSlotsByProfessional = async (professionalIds, date, durationMinutes) => {
  const ids = (professionalIds || []).filter(Boolean).map(String)
  const byPro = {}
  ids.forEach((id) => {
    byPro[id] = []
  })
  if (!date || ids.length === 0) return byPro
  const rows = await api.availability(date, ids, { durationMinutes })
  ;(rows || []).forEach((row) => {
    const pid = row.professionalId ? String(row.professionalId) : null
    if (!pid) return
    byPro[pid] = Array.isArray(row.slots) ? row.slots.map((s) => String(s).slice(0, 5)) : []
  })
  return byPro
}

/** True if professional already has an overlapping active segment (any user). */
const checkProfessionalTimeConflictRpc = async (
  professionalId,
  date,
  start,
  end,
  excludeAppointmentId = null,
  excludeAppointmentIds = [],
) => {
  const startTime = toPgTime(start)
  const endTime = toPgTime(end)
  if (!professionalId || !date || !startTime || !endTime) return false

  // Reschedule: ignore replaced visit(s) so package siblings don't false-conflict
  const byPro = await fetchBusyIntervalsByProfessionalRpc(
    [professionalId],
    date,
    excludeAppointmentId,
    excludeAppointmentIds,
  )
  const overlaps = (byPro[String(professionalId)] || []).some((busy) => {
    const busyStart = toPgTime(busy.start_time)
    const busyEnd = toPgTime(busy.end_time)
    return busyStart < endTime && startTime < busyEnd
  })
  return overlaps
}

/** e.g. "Lucas, Emily, and Amelia are no longer available..." */
const formatProfessionalConflictMessage = (names = []) => {
  const unique = [...new Set((names || []).map((n) => String(n || '').trim()).filter(Boolean))]
  if (unique.length === 0) {
    return 'This time slot is no longer available. Please select another time.'
  }
  if (unique.length === 1) {
    return `${unique[0]} is no longer available at the selected time. Please select another time.`
  }
  if (unique.length === 2) {
    return `${unique[0]} and ${unique[1]} are no longer available at the selected time. Please select another time.`
  }
  const last = unique[unique.length - 1]
  return `${unique.slice(0, -1).join(', ')}, and ${last} are no longer available at the selected time. Please select another time.`
}

/**
 * Build fake-but-realistic time slots for demo mode.
 * Existing demo bookings on the same date are treated as busy.
 * excludeIds: appointments being rescheduled — do not block their own slots.
 */
const buildDemoTimeSlots = (
  date,
  durationMinutes = 60,
  professionalIds = [],
  excludeIds = [],
) => {
  const duration = Math.max(parseInt(durationMinutes, 10) || 60, 15)
  const excludeSet = new Set((excludeIds || []).filter(Boolean).map(String))

  const busy = demoGetAppointments(DEMO_USER_ID)
    .filter(
      (apt) =>
        apt.appointment_date === date &&
        apt.status !== 'cancelled' &&
        !excludeSet.has(String(apt.id)),
    )
    .map((apt) => {
      const start = parseTimeToMinutes(String(apt.start_time || apt.appointment_time || '').substring(0, 5))
      if (start == null) return null
      return { start, end: start + (parseInt(apt.duration_minutes, 10) || 60) }
    })
    .filter(Boolean)

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const selected = new Date(date)
  selected.setHours(0, 0, 0, 0)
  const isToday = today.getTime() === selected.getTime()
  const minMinutes = isToday
    ? new Date().getHours() * 60 + new Date().getMinutes() + 30
    : 0

  const slots = []
  for (let start = DEMO_OPEN_MINUTES; start + duration <= DEMO_CLOSE_MINUTES; start += DEMO_STEP_MINUTES) {
    if (start < minMinutes) continue
    const end = start + duration
    const overlaps = busy.some((b) => start < b.end && end > b.start)
    if (overlaps) continue

    const timeString = `${minutesToTimeString(start)}:00`
    const endTimeString = `${minutesToTimeString(end)}:00`
    const startDisplay = formatTimeForDisplay(timeString)
    const endDisplay = formatTimeForDisplay(endTimeString)

    slots.push({
      time: timeString,
      endTime: endTimeString,
      display: `${startDisplay} - ${endDisplay}`,
      displayStart: startDisplay,
      displayEnd: endDisplay,
      available: true,
      availableProfessionals: professionalIds,
      availableCount: professionalIds.length,
    })
  }

  return { success: true, data: slots }
}

/**
 * Normalize professional ID to ensure it's a valid UUID
 * Handles numeric IDs and string IDs, converting them to UUID format if needed
 */
const normalizeProfessionalId = (prof) => {
  if (!prof) return null
  
  // If prof is already a string ID, use it directly
  if (typeof prof === 'string') {
    // If it's already a UUID (contains dashes), return as-is
    if (prof.includes('-')) return prof
    // If it's numeric-like string, might need mapping (but website uses UUIDs directly)
    return prof
  }
  
  // If prof is an object with an id property
  const rawId = prof.id || prof
  if (!rawId) return null
  
  if (typeof rawId === 'string') {
    // If already a UUID, use as-is
    if (rawId.includes('-')) return rawId
    return rawId
  }
  
  // If it's a number, might need mapping (but website should use UUIDs)
  if (typeof rawId === 'number') {
    return String(rawId)
  }
  
  return null
}

/**
 * Create a new appointment with segments for each service/professional
 * @param {Object} appointmentData - Appointment data
 * @returns {Promise<Object>} Created appointment with segments or error
 */
export const createAppointment = async (appointmentData) => {
  try {
    const {
      userId,
      profileId,
      professionalId,
      salonId,
      appointmentDate: rawAppointmentDate,
      startTime,
      durationMinutes,
      services,
      professionalData,
      totalAmount,
      paymentMethod = 'cash',
      paymentStatus = 'unpaid',
      status = 'confirmed',
      notes = null,
      walkinContact = null,
      excludeAppointmentId = null,
      excludeAppointmentIds = [],
      offerId = null,
      promoCode = null,
      discountCode = null,
    } = appointmentData
    const excludeSet = normalizeExcludeAppointmentIds(excludeAppointmentId, excludeAppointmentIds)
    const resolvedPromoCode = promoCode || discountCode || null
    const resolvedOfferId =
      offerId && String(offerId).includes('-') ? offerId : null

    // Normalize to YYYY-MM-DD before availability checks / API book
    const appointmentDate = toAppointmentDateLocal(rawAppointmentDate) || rawAppointmentDate

    const stripServiceScheduleTimes = (list) =>
      (Array.isArray(list) ? list : []).map((s) => {
        if (!s || typeof s !== 'object') return s
        const next = { ...s }
        delete next.scheduled_start_time
        delete next.scheduledStartTime
        delete next.scheduled_end_time
        delete next.scheduledEndTime
        delete next.scheduled_date
        delete next.scheduledDate
        return next
      })

    let servicesArray = Array.isArray(services) ? [...services] : [services]
    // Reschedule replace: caller may still pass old services with scheduled_*.
    // Those would override startTime on the server — strip unless preserveServiceSchedule.
    const forceStripSchedule =
      appointmentData?.stripServiceSchedule === true ||
      (appointmentData?.preserveServiceSchedule === false &&
        (appointmentData?.excludeAppointmentId ||
          String(notes || '').includes('[RESCHEDULED_FROM:')))
    if (forceStripSchedule) {
      servicesArray = stripServiceScheduleTimes(servicesArray)
    }
    let usesPerServiceTimes = servicesArray.some(
      (s) => s?.scheduled_start_time || s?.scheduledStartTime
    )

    // Validate required fields (startTime can be derived from per-service schedules)
    if (!appointmentDate || !durationMinutes || !services || !totalAmount) {
      return {
        success: false,
        error: 'Missing required appointment fields'
      }
    }
    if (!startTime && !usesPerServiceTimes) {
      return {
        success: false,
        error: 'Missing required appointment fields'
      }
    }

    // Campaign demo: never write to the real database
    if (isDemoMode()) {
      console.log('🎭 DEMO MODE — appointment saved locally only (not in database)')
      return demoAddAppointment({
        ...appointmentData,
        userId: userId || DEMO_USER_ID,
        profileId: profileId || DEMO_USER_ID,
        paymentMethod,
        paymentStatus,
        status,
        notes: notes ? `${notes}\n[DEMO]` : '[DEMO — not saved to database]',
        excludeAppointmentId:
          excludeAppointmentId || appointmentData.excludeAppointmentId || null,
        excludeAppointmentIds: [
          ...excludeSet,
          ...(Array.isArray(appointmentData.excludeAppointmentIds)
            ? appointmentData.excludeAppointmentIds
            : []),
        ],
      })
    }

    // Parse start time to HH:MM format
    const parseTimeToHHMM = (timeStr) => {
      if (!timeStr) return null
      // Handle formats like "09:00:00" or "9:00 AM"
      if (timeStr.includes('AM') || timeStr.includes('PM')) {
        const [time, period] = timeStr.split(' ')
        const [hours, minutes] = time.split(':')
        let hour24 = parseInt(hours)
        if (period === 'PM' && hour24 !== 12) hour24 += 12
        if (period === 'AM' && hour24 === 12) hour24 = 0
        return `${String(hour24).padStart(2, '0')}:${minutes || '00'}`
      }
      // Already in HH:MM or HH:MM:SS format
      return timeStr.substring(0, 5)
    }

    const resolveServiceScheduledStart = (service) =>
      parseTimeToHHMM(service?.scheduled_start_time || service?.scheduledStartTime)
    const resolveServiceScheduledEnd = (service, duration) => {
      const explicit = parseTimeToHHMM(service?.scheduled_end_time || service?.scheduledEndTime)
      if (explicit) return explicit
      const start = resolveServiceScheduledStart(service)
      if (!start) return null
      const [h, m] = start.split(':').map(Number)
      const total = h * 60 + m + Math.max(0, duration || 0)
      return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
    }

    let startHHMM = parseTimeToHHMM(startTime)
    const requestedStartHHMM = startHHMM
    if (usesPerServiceTimes) {
      let earliest = null
      let earliestMin = Infinity
      servicesArray.forEach((service) => {
        const start = resolveServiceScheduledStart(service)
        const mins = start != null ? parseTimeToMinutes(start) : null
        if (mins != null && mins < earliestMin) {
          earliestMin = mins
          earliest = start
        }
      })
      // Stale scheduled_* from a previous visit (reschedule) would keep the old clock
      // time even when startTime was updated — drop them and pack from the new start.
      const isRescheduleReplace =
        Boolean(appointmentData?.excludeAppointmentId) ||
        /\[RESCHEDULED_FROM:/i.test(String(notes || ''))
      if (
        isRescheduleReplace &&
        requestedStartHHMM &&
        earliest &&
        earliest !== requestedStartHHMM
      ) {
        console.log('[RESCHEDULE] stripping stale scheduled_* so new startTime applies', {
          requestedStartHHMM,
          staleEarliest: earliest,
        })
        servicesArray = stripServiceScheduleTimes(servicesArray)
        usesPerServiceTimes = false
        startHHMM = requestedStartHHMM
      } else if (earliest) {
        startHHMM = earliest
      }
    }

    if (!startHHMM) {
      return {
        success: false,
        error: 'Invalid start time format'
      }
    }

    // Prevent booking past appointments on today or past dates
    const appointmentDateKey = String(appointmentDate).slice(0, 10)
    const now = new Date()
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const currentMinutes = now.getHours() * 60 + now.getMinutes()
    const slotStartMinutes = parseTimeToMinutes(startHHMM)

    if (appointmentDateKey < todayKey || (appointmentDateKey === todayKey && slotStartMinutes != null && slotStartMinutes <= currentMinutes)) {
      return {
        success: false,
        error: 'Cannot book an appointment for a time that has already passed. Please choose an upcoming time slot.'
      }
    }

    // CRITICAL: Final availability check before creating appointment
    // This prevents double-booking when multiple users try to book the same slot
    // Parse time to minutes for comparison
    const slotEndMinutes = usesPerServiceTimes
      ? Math.max(
          ...servicesArray.map((service) => {
            const end = resolveServiceScheduledEnd(service, serviceDurationMinutes(service))
            return end != null ? parseTimeToMinutes(end) : slotStartMinutes + durationMinutes
          }),
          slotStartMinutes + durationMinutes
        )
      : slotStartMinutes + durationMinutes
    
    // CHECK: Prevent user from booking at the same time (even with different professionals)
    if (userId) {
      let userAppointments = []
      try {
        const listed = await api.appointments(
          { from: appointmentDate, to: appointmentDate, pageSize: 200 },
          salonId || getSelectedSalonId()
        )
        userAppointments = (listed?.items || []).filter((apt) => {
          if (apt?.id != null && excludeSet.has(String(apt.id))) return false
          return ['pending', 'confirmed'].includes(apt.status)
        })
      } catch (userCheckError) {
        console.warn('Could not verify user booking conflicts:', userCheckError)
      }

      if (userAppointments && userAppointments.length > 0) {
        const serviceWindows = usesPerServiceTimes
          ? servicesArray
              .map((service) => {
                const start = resolveServiceScheduledStart(service)
                const end = resolveServiceScheduledEnd(service, serviceDurationMinutes(service))
                if (start == null || end == null) return null
                return {
                  start: parseTimeToMinutes(start),
                  end: parseTimeToMinutes(end),
                  label: start,
                }
              })
              .filter(Boolean)
          : [{ start: slotStartMinutes, end: slotEndMinutes, label: startHHMM }]

        const conflictingWindow = serviceWindows.find((window) =>
          userAppointments.some((apt) => {
            if (apt?.id != null && excludeSet.has(String(apt.id))) return false
            const aptStart = parseTimeToMinutes(apt.start_time?.substring(0, 5) || apt.start_time)
            const aptEnd = apt.end_time
              ? parseTimeToMinutes(apt.end_time?.substring(0, 5) || apt.end_time)
              : (aptStart != null && apt.duration_minutes ? aptStart + apt.duration_minutes : null)
            if (aptStart == null || aptEnd == null) return false
            return window.start < aptEnd && window.end > aptStart
          })
        )

        if (conflictingWindow) {
          const formatTimeForDisplay = (time24) => {
            const [hours, minutes] = time24.split(':')
            const hour24 = parseInt(hours)
            const hour12 = hour24 === 0 ? 12 : hour24 > 12 ? hour24 - 12 : hour24
            const ampm = hour24 >= 12 ? 'PM' : 'AM'
            return `${hour12}:${minutes} ${ampm}`
          }

          const conflictTime = formatTimeForDisplay(conflictingWindow.label)
          return {
            success: false,
            error: `You already have a booking at ${conflictTime} on this date. Please choose a different time.`
          }
        }
      }
    }

    // Convert services early — multi-service carts are booked as SEQUENTIAL segments
    // (Pro A for service 1, then Pro B for service 2, …). Never require the primary
    // professional to be free for the entire cart duration.
    // (servicesArray already declared above)
    const isMultiSegmentBooking = servicesArray.length > 1

    if (professionalId && !isMultiSegmentBooking && !usesPerServiceTimes) {
      // Single-service: primary professional must be free for the full window
      try {
        const hasConflict = await checkProfessionalTimeConflictRpc(
          professionalId,
          appointmentDate,
          slotStartMinutes,
          slotEndMinutes,
          excludeAppointmentId,
        )
        if (hasConflict) {
          return {
            success: false,
            error: 'This time slot is no longer available. The professional is already booked at this time. Please select another time.'
          }
        }
      } catch (conflictErr) {
        return {
          success: false,
          error: conflictErr?.message || 'Could not verify professional availability. Please try again.'
        }
      }
    }
    
    // Per-service availability (chained OR explicit scheduled times)
    const uniqueProfessionalIds = [...new Set(
      servicesArray
        .map(service => resolveLinkedProfessional(service)?.id || service.professional_id)
        .filter(id => id && id !== 'any')
    )]
    
    if (usesPerServiceTimes) {
      for (let i = 0; i < servicesArray.length; i++) {
        for (let j = i + 1; j < servicesArray.length; j++) {
          const sA = servicesArray[i]
          const sB = servicesArray[j]
          const proA = resolveLinkedProfessional(sA)?.id || sA.professional_id || professionalId
          const proB = resolveLinkedProfessional(sB)?.id || sB.professional_id || professionalId
          const dateA = sA.scheduled_date || appointmentDate
          const dateB = sB.scheduled_date || appointmentDate
          if (dateA && dateB && String(dateA) !== String(dateB)) continue
          const startA = resolveServiceScheduledStart(sA)
          const endA = resolveServiceScheduledEnd(sA, serviceDurationMinutes(sA))
          const startB = resolveServiceScheduledStart(sB)
          const endB = resolveServiceScheduledEnd(sB, serviceDurationMinutes(sB))
          if (startA && endA && startB && endB) {
            const minA0 = parseTimeToMinutes(startA)
            const minA1 = parseTimeToMinutes(endA)
            const minB0 = parseTimeToMinutes(startB)
            const minB1 = parseTimeToMinutes(endB)
            if (minA0 != null && minA1 != null && minB0 != null && minB1 != null) {
              if (minA0 < minB1 && minB0 < minA1) {
                if (proA && proB && proA !== 'any' && String(proA) === String(proB)) {
                  return {
                    success: false,
                    error: `Times for "${sA.name}" and "${sB.name}" overlap for the same professional.`,
                  }
                }
                return {
                  success: false,
                  error: `Times for "${sA.name}" and "${sB.name}" overlap. Each service must have a separate time slot.`,
                }
              }
            }
          }
        }
      }
    }

    if (isMultiSegmentBooking || uniqueProfessionalIds.length > 0 || usesPerServiceTimes) {
      let currentStartMinutes = slotStartMinutes
      const conflictingNames = []
      
      for (let i = 0; i < servicesArray.length; i++) {
        const service = servicesArray[i]
        const linked = resolveLinkedProfessional(service)
        const serviceProfessionalId = linked?.id || service.professional_id || professionalId
        
        if (!serviceProfessionalId || serviceProfessionalId === 'any') {
          if (!usesPerServiceTimes) {
            currentStartMinutes += serviceDurationMinutes(service)
          }
          continue
        }
        
        const serviceDuration = serviceDurationMinutes(service)
        let serviceStartMinutes = currentStartMinutes
        let serviceEndMinutes = currentStartMinutes + serviceDuration
        if (usesPerServiceTimes) {
          const scheduledStart = resolveServiceScheduledStart(service)
          const scheduledEnd = resolveServiceScheduledEnd(service, serviceDuration)
          if (scheduledStart == null || scheduledEnd == null) {
            return {
              success: false,
              error: `Missing time for service "${service.name || 'service'}". Please select a time for each service.`,
            }
          }
          serviceStartMinutes = parseTimeToMinutes(scheduledStart)
          serviceEndMinutes = parseTimeToMinutes(scheduledEnd)
        }
        
        try {
          const hasConflict = await checkProfessionalTimeConflictRpc(
            serviceProfessionalId,
            appointmentDate,
            serviceStartMinutes,
            serviceEndMinutes,
            excludeAppointmentId,
            excludeAppointmentIds,
          )
          if (hasConflict) {
            conflictingNames.push(
              linked?.name || service.professional?.name || service.name || 'Professional'
            )
          }
        } catch (conflictErr) {
          return {
            success: false,
            error: conflictErr?.message || 'Could not verify professional availability. Please try again.'
          }
        }
        
        if (!usesPerServiceTimes) {
          currentStartMinutes = serviceEndMinutes
        }
      }

      if (conflictingNames.length > 0) {
        return {
          success: false,
          error: formatProfessionalConflictMessage(conflictingNames),
        }
      }
    }

    // Build segments for each service with its professional
    // Note: startHHMM and servicesArray are already declared above, reuse them
    const segmentRows = []
    let [currentHH, currentMM] = startHHMM.split(':').map(Number)

    // Helper to add minutes and get next time
    const addMinutes = (hh, mm, add) => {
      const total = hh * 60 + mm + add
      const nh = Math.floor(total / 60) % 24
      const nm = total % 60
      return { hh: nh, mm: nm }
    }

    // Helper to format time (HH:MM format - PostgreSQL TIME accepts this)
    const toHHMM = (hh, mm) => `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`

    // Create segment for each service
    servicesArray.forEach((service) => {
      const linked = resolveLinkedProfessional(service)
      let serviceProfessionalId = linked?.id || service.professional_id || professionalId

      // If still "any", fall back to main professionalId (selected/assigned); if still missing, skip
      if (serviceProfessionalId === 'any') {
        serviceProfessionalId = professionalId
      }

      if (!serviceProfessionalId || serviceProfessionalId === 'any') {
        console.warn('⚠️ No valid professional assigned for service:', service.name)
        return
      }

      // Calculate service duration in minutes
      const serviceDuration = serviceDurationMinutes(service)

      let segmentStart
      let segmentEnd
      if (usesPerServiceTimes) {
        segmentStart = resolveServiceScheduledStart(service)
        segmentEnd = resolveServiceScheduledEnd(service, serviceDuration)
        if (!segmentStart || !segmentEnd) {
          console.warn('⚠️ Missing scheduled time for service:', service.name)
          return
        }
      } else {
        segmentStart = toHHMM(currentHH, currentMM)
        const after = addMinutes(currentHH, currentMM, serviceDuration)
        segmentEnd = toHHMM(after.hh, after.mm)
        currentHH = after.hh
        currentMM = after.mm
      }

      // Normalize professional ID to ensure it matches database format
      const normalizedProfessionalId = normalizeProfessionalId(serviceProfessionalId)
      
      if (!normalizedProfessionalId) {
        console.warn('⚠️ Could not normalize professional ID for service:', service.name, 'ID:', serviceProfessionalId)
        return
      }

      segmentRows.push({
        professional_id: normalizedProfessionalId,
        start_time: segmentStart,
        end_time: segmentEnd,
        duration_minutes: serviceDuration
      })
      
      console.log(`📝 Created segment for service "${service.name}":`, {
        professional_id: normalizedProfessionalId,
        original_id: serviceProfessionalId,
        start_time: segmentStart,
        end_time: segmentEnd
      })
    })

    // Parent end = last chronological segment end (gaps allowed)
    const parentEnd = segmentRows.length > 0
      ? segmentRows.reduce((latest, row) => {
          const latestMin = parseTimeToMinutes(latest)
          const rowMin = parseTimeToMinutes(row.end_time)
          if (rowMin == null) return latest
          if (latestMin == null || rowMin > latestMin) return row.end_time
          return latest
        }, segmentRows[0].end_time)
      : null

    // Prepare professional_data structure to match mobile app format
    // Mobile app stores: { primary, professionals, professionalIds, original }
    // Extract professional info from services array
    const serviceProfessionals = servicesArray
      .map(service => service.professional)
      .filter(prof => prof && prof.id && prof.id !== 'any')
    
    const professionalIds = [...new Set(
      segmentRows.map(s => s.professional_id).filter(Boolean)
    )]
    
    const primaryProfessionalId = professionalId || (segmentRows.length > 0 ? segmentRows[0].professional_id : null)
    const primaryProfessional = professionalData || 
      (primaryProfessionalId ? serviceProfessionals.find(p => p.id === primaryProfessionalId) : null) ||
      (serviceProfessionals.length > 0 ? serviceProfessionals[0] : null)
    
    let professionalDataFormatted = null
    if (primaryProfessional || serviceProfessionals.length > 0) {
      professionalDataFormatted = {
        primary: primaryProfessional || null,
        professionals: serviceProfessionals.length > 0 ? serviceProfessionals : (primaryProfessional ? [primaryProfessional] : []),
        professionalIds: professionalIds,
        original: professionalData || primaryProfessional || null
      }
    }

    // Prepare parent appointment data - matching mobile app structure exactly
    const appointmentPayload = {
      user_id: userId,
      profile_id: profileId || userId, // Fallback to userId if profileId not provided (like mobile app)
      professional_id: professionalId || (segmentRows.length > 0 ? segmentRows[0].professional_id : null),
      salon_id: salonId || null,
      appointment_date: appointmentDate,
      start_time: startHHMM, // Format: HH:MM (will be converted to TIME by database)
      appointment_time: startHHMM, // Same as start_time (for compatibility)
      end_time: parentEnd, // Format: HH:MM
      duration_minutes: durationMinutes,
      services: servicesArray, // JSONB array of services
      professional_data: professionalDataFormatted, // JSONB object matching mobile app format
      total_amount: parseFloat(totalAmount), // Ensure numeric type
      payment_method: paymentMethod || 'cash',
      payment_status: paymentStatus || 'unpaid',
      status: status || 'confirmed',
      notes: notes || null,
      walkin_contact: walkinContact || null,
      payment_intent_id: appointmentData?.paymentIntentId || null
    }

    console.log('📅 Creating appointment with segments:', {
      parent: appointmentPayload,
      segments: segmentRows,
      professionalId: professionalId,
      appointmentDate: appointmentDate,
      segmentRowsCount: segmentRows.length,
      segmentRowsDetails: segmentRows.map(s => ({
        professional_id: s.professional_id,
        start_time: s.start_time,
        end_time: s.end_time
      }))
    })

    let data
    try {
      data = await api.book({
        salonId: appointmentPayload.salon_id,
        appointmentDate: appointmentPayload.appointment_date,
        startTime: String(appointmentPayload.start_time).slice(0, 5),
        services: servicesArray.map((s) => {
          const dur = serviceDurationMinutes(s) || Number(durationMinutes) || 30
          const sStart = resolveServiceScheduledStart(s)
          const sEnd = resolveServiceScheduledEnd(s, dur)
          return {
            id: s.id,
            name: s.name,
            duration_minutes: dur,
            price: Number(s.price || s.price_from || 0),
            professional_id: s.professional_id || professionalId,
            ...(usesPerServiceTimes && sStart && sEnd
              ? {
                  scheduled_start_time: sStart,
                  scheduled_end_time: sEnd,
                }
              : {}),
          }
        }),
        professionalId: professionalId || undefined,
        paymentMethod: paymentMethod === 'card' ? 'card' : paymentMethod === 'other' ? 'other' : 'cash',
        offerId: resolvedOfferId || undefined,
        groupBookingId: appointmentData?.groupBookingId || undefined,
        promoCode: resolvedPromoCode || undefined,
        notes: notes || undefined,
        walkinContact: walkinContact || undefined,
        isPaymentHold:
          Boolean(appointmentData?.isPaymentHold) ||
          String(appointmentPayload.status || '').toLowerCase() === 'pending' ||
          String(notes || '').includes('[PAYMENT_HOLD]'),
        paymentIntentId: appointmentData?.paymentIntentId || undefined,
        totalAmount: parseFloat(totalAmount),
        excludeAppointmentId: appointmentData?.excludeAppointmentId || undefined,
      }, appointmentPayload.salon_id)
    } catch (error) {
      console.error('❌ Error creating appointment:', error)
      return {
        success: false,
        error: error.message || 'Failed to create appointment',
        errorCode: error.code || null,
        errorDetails: error.details || null,
      }
    }

    console.log('✅ Parent appointment created:', data.id)

    // Backend already creates segments on book — fetch them or return what book sent.
    let appointment = data
    try {
      if (data?.id) {
        appointment = await api.appointment(data.id)
      }
    } catch (fetchError) {
      console.warn('Could not reload booked appointment; using book response:', fetchError)
      appointment = data
    }

    return {
      success: true,
      data: {
        ...appointment,
        segments: appointment.segments || data.segments || []
      }
    }
  } catch (error) {
    console.error('❌ Exception creating appointment:', error)
    return {
      success: false,
      error: 'An unexpected error occurred while creating appointment'
    }
  }
}

const toAppointmentDateLocal = (value) => {
  if (!value) return null
  const s = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return null
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const extractDayStartHHMM = (daySel) => {
  const t = daySel?.time
  if (!t) return null
  const candidates = typeof t === 'string'
    ? [t]
    : [t.time, t.slotStart, t.start, t.slot]
  for (const raw of candidates) {
    if (!raw) continue
    const s = String(raw).trim()
    const startPart = s.split(/\s*[-–]\s*/)[0].trim()
    const m24 = startPart.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
    if (m24 && !/[ap]m/i.test(startPart)) {
      return `${String(parseInt(m24[1], 10)).padStart(2, '0')}:${m24[2]}`
    }
    const m12 = startPart.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
    if (m12) {
      let h = parseInt(m12[1], 10)
      const min = m12[2]
      const ap = m12[3].toUpperCase()
      if (ap === 'PM' && h !== 12) h += 12
      if (ap === 'AM' && h === 12) h = 0
      return `${String(h).padStart(2, '0')}:${min}`
    }
  }
  return null
}

const serviceDurationMinutes = (s) => {
  if (typeof s?.duration_minutes === 'number' && s.duration_minutes > 0) {
    return Math.floor(s.duration_minutes)
  }
  const text = String(s?.duration || '')
  let minutes = 0
  const hrMatch = text.match(/(\d+(?:[.,]\d+)?)\s*hr/i)
  const minMatch = text.match(/(\d+)\s*min/i)
  if (hrMatch) minutes += Math.round(parseFloat(hrMatch[1].replace(',', '.')) * 60)
  if (minMatch) minutes += parseInt(minMatch[1], 10)
  if (!hrMatch && !minMatch) {
    const lone = text.match(/\d+/)
    if (lone) minutes += parseInt(lone[0], 10)
  }
  return minutes > 0 ? minutes : 60
}

/** Prefer a real assigned/selected pro over the "any" placeholder (cart allow-any match). */
const resolveLinkedProfessional = (s) => {
  if (!s) return null
  const candidates = [
    s.assignedProfessional,
    s.selectedProfessional,
    s.professional,
    s.finalizedProfessional,
  ]
  const concrete = candidates.find((p) => p && p.id && p.id !== 'any')
  if (concrete) return concrete
  if (s.allowAnyProfessional || s.selectedProfessional?.id === 'any' || s.professional?.id === 'any') {
    return s.assignedProfessional || null
  }
  return candidates.find(Boolean) || null
}

export const createMultiDayAppointments = async (multiDayData) => {
  const generateUUID = () => {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  };

  const {
    userId,
    profileId,
    salonId,
    daySelections,
    services,
    totalAmount,
    paymentMethod = 'cash',
    paymentStatus = 'unpaid',
    status = 'confirmed',
    notes = null,
    walkinContact = null,
    offerId = null,
    paymentIntentId = null,
    promoCode = null,
    discountCode = null,
    /** Reuse existing package group (reschedule) instead of minting a new id. */
    groupBookingId: providedGroupBookingId = null,
    /**
     * Index-aligned with daySelections: old visit id for that day.
     * Marks each create as a replace so paid card intents are carried
     * (no "Payment amount does not match booking total" on package reschedule).
     */
    excludeAppointmentIds = [],
  } = multiDayData
  const resolvedPromoCode = promoCode || discountCode || null

  const safeOfferId = offerId && String(offerId).includes('-') ? offerId : null
  const safePaymentIntentId = paymentIntentId || null
  const excludeIds = Array.isArray(excludeAppointmentIds) ? excludeAppointmentIds : []

  const totalDays = Math.max(1, (daySelections || []).length)
  const servicesForDays = distributeServicesForMultiDay(services || [], totalDays)

  if (isDemoMode()) {
    console.log('🎭 DEMO MODE — saving multi-day appointments locally')
    const groupBookingId =
      (providedGroupBookingId && String(providedGroupBookingId).includes('-')
        ? String(providedGroupBookingId)
        : null) || generateUUID()
    // Pre-close every package day being replaced (same as production)
    const packageRescheduleIds = [
      ...new Set(
        (excludeIds || [])
          .filter((id) => id != null && String(id).trim() !== '')
          .map(String),
      ),
    ]
    for (const oldId of packageRescheduleIds) {
      demoCloseAppointmentForReschedule(oldId, null)
    }
    const created = []
    for (let i = 0; i < (daySelections || []).length; i++) {
      const daySel = daySelections[i]
      const dayNum = i + 1
      const dayServices = servicesForDays.filter(s => (s.day_number || 1) === dayNum)
      if (dayServices.length === 0) continue
      const dayDuration = dayServices.reduce((sum, s) => sum + serviceDurationMinutes(s), 0)
      const sourceAppointmentId =
        excludeIds[i] != null && String(excludeIds[i]).trim() !== ''
          ? String(excludeIds[i])
          : null
      const dayNotes = [
        notes || null,
        `[Day ${dayNum}]`,
        sourceAppointmentId ? `[RESCHEDULED_FROM:${sourceAppointmentId}]` : null,
        '[DEMO]',
      ]
        .filter(Boolean)
        .join('\n')
      const appointmentData = {
        userId: userId || DEMO_USER_ID,
        profileId: profileId || DEMO_USER_ID,
        professionalId: resolveLinkedProfessional(dayServices[0])?.id || 'any',
        salonId,
        appointmentDate: daySel.date,
        startTime: extractDayStartHHMM(daySel),
        durationMinutes: dayDuration,
        services: dayServices,
        totalAmount: created.length === 0 ? totalAmount : 0,
        paymentMethod,
        paymentStatus,
        status,
        notes: dayNotes,
        walkinContact,
        groupBookingId,
        group_booking_id: groupBookingId,
        offer_id: safeOfferId,
        // Already pre-closed above; avoid double-close side effects on unrelated ids
        excludeAppointmentId: null,
        excludeAppointmentIds: [],
      }
      const res = demoAddAppointment(appointmentData)
      if (res.success) {
        if (sourceAppointmentId) {
          demoCloseAppointmentForReschedule(sourceAppointmentId, res.data.id)
        }
        created.push(res.data)
      }
    }
    return { success: true, data: created[0], allData: created, groupBookingId }
  }

  const created = []
  const rollbackCreatedDays = async () => {
    const ids = created.map((row) => row?.id).filter(Boolean)
    if (ids.length === 0) return
    try {
      await Promise.all(ids.map((id) => api.cancelAppointment(id, { applyPolicy: true }).catch(() => {})))
      console.warn('🗑️ Rolled back partial multi-day booking:', ids)
    } catch (rollbackError) {
      console.error('❌ Failed to roll back partial multi-day booking:', rollbackError)
    }
  }

  try {
    const groupBookingId =
      (providedGroupBookingId && String(providedGroupBookingId).includes('-')
        ? String(providedGroupBookingId)
        : null) || generateUUID()

    // Package reschedule: API create only excludes ONE visit. Sibling days would
    // still look "professional busy" if Day 1 takes Day 2's old slot. Cancelled
    // rows are ignored by backend overlap checks — free the whole package first.
    const packageRescheduleIds = [
      ...new Set(
        (excludeIds || [])
          .filter((id) => id != null && String(id).includes('-'))
          .map(String),
      ),
    ]
    if (packageRescheduleIds.length > 1) {
      await Promise.all(
        packageRescheduleIds.map((id) =>
          api
            .cancelAppointment(id, {
              applyPolicy: false,
              reason: 'rescheduled',
              ...(notes ? { notes: String(notes) } : {}),
            })
            .catch((err) => {
              console.warn(
                'Pre-close package day before reschedule create failed:',
                id,
                err?.message || err,
              )
            }),
        ),
      )
    }

    for (let i = 0; i < (daySelections || []).length; i++) {
      const daySel = daySelections[i]
      const dayNum = i + 1
      const sourceAppointmentId =
        excludeIds[i] != null && String(excludeIds[i]).includes('-')
          ? String(excludeIds[i])
          : null
      const dayServices = servicesForDays.filter(s => (s.day_number || 1) === dayNum)
      const usesPerServiceTimes = dayServices.some(
        (s) => s?.scheduled_start_time || s?.scheduledStartTime
      )
      if (!daySel?.date || dayServices.length === 0) {
        continue
      }
      if (!daySel?.time && !usesPerServiceTimes) {
        continue
      }

      const formattedDate = toAppointmentDateLocal(daySel.date)
      let startHHMM = extractDayStartHHMM(daySel)
      if (usesPerServiceTimes) {
        let earliest = null
        let earliestMin = Infinity
        dayServices.forEach((s) => {
          const raw = s.scheduled_start_time || s.scheduledStartTime
          if (!raw) return
          const t = String(raw).substring(0, 5)
          const mins = parseTimeToMinutes(t)
          if (mins != null && mins < earliestMin) {
            earliestMin = mins
            earliest = t
          }
        })
        if (earliest) startHHMM = earliest
      }
      if (!formattedDate || !startHHMM) {
        await rollbackCreatedDays()
        return { success: false, error: `Invalid date or time for Day ${dayNum}` }
      }

      // Prevent booking past appointments on today or past dates
      const appointmentDateKey = String(formattedDate).slice(0, 10)
      const now = new Date()
      const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      const nowMinutes = now.getHours() * 60 + now.getMinutes()
      const slotMins = parseTimeToMinutes(startHHMM)

      if (appointmentDateKey < todayKey || (appointmentDateKey === todayKey && slotMins != null && slotMins <= nowMinutes)) {
        await rollbackCreatedDays()
        return {
          success: false,
          error: `Day ${dayNum}: Cannot book an appointment for a time that has already passed (${startHHMM}). Please choose an upcoming time.`
        }
      }

      const dayDuration = dayServices.reduce((sum, s) => sum + serviceDurationMinutes(s), 0)
      const dayProfs = dayServices
        .map((s) => resolveLinkedProfessional(s))
        .filter((p) => p && p.id && p.id !== 'any')
      const primaryPro = normalizeProfessionalId(dayProfs[0]) || normalizeProfessionalId(dayServices[0]?.professional_id)

      const professionalDataFormatted = {
        primary: dayProfs[0] || null,
        professionals: dayProfs,
        professionalIds: [...new Set(dayProfs.map((p) => normalizeProfessionalId(p)).filter(Boolean))],
        original: dayProfs[0] || null
      }

      const appointmentPayload = {
        user_id: userId,
        profile_id: profileId || userId,
        professional_id: primaryPro,
        salon_id: salonId || null,
        appointment_date: formattedDate,
        start_time: startHHMM,
        appointment_time: startHHMM,
        end_time: minutesToTimeString(parseTimeToMinutes(startHHMM) + dayDuration),
        duration_minutes: dayDuration,
        services: dayServices.map(s => ({
          id: s.id,
          name: s.name,
          price: s.price,
          duration: s.duration,
          duration_minutes: serviceDurationMinutes(s),
          category_id: s.category_id,
          professional: resolveLinkedProfessional(s),
          professional_id: normalizeProfessionalId(resolveLinkedProfessional(s)) || null,
          day_number: s.day_number || dayNum,
          scheduled_start_time: s.scheduled_start_time || s.scheduledStartTime || null,
          scheduled_end_time: s.scheduled_end_time || s.scheduledEndTime || null,
          scheduled_date: s.scheduled_date || s.scheduledDate || null,
        })),
        professional_data: professionalDataFormatted,
        total_amount: safeOfferId
          ? (created.length === 0 ? parseFloat(totalAmount || 0) : 0)
          : dayServices.reduce((sum, s) => sum + Number(s.price || s.price_from || 0), 0),
        payment_method: paymentMethod || 'cash',
        payment_status: paymentStatus || 'unpaid',
        status: status || 'confirmed',
        notes: [
          notes || '',
          sourceAppointmentId ? `[RESCHEDULED_FROM:${sourceAppointmentId}]` : '',
          `[Day ${dayNum}]`,
        ]
          .filter(Boolean)
          .join('\n'),
        walkin_contact: walkinContact || null,
        group_booking_id: groupBookingId,
        offer_id: safeOfferId,
        ...(created.length === 0 && safePaymentIntentId
          ? { payment_intent_id: safePaymentIntentId }
          : {}),
        ...(sourceAppointmentId ? { exclude_appointment_id: sourceAppointmentId } : {}),
      }

      const segmentRows = []
      const seenSlotKeys = new Set()
      let currentMinutes = parseTimeToMinutes(startHHMM)

      for (let j = 0; j < dayServices.length; j++) {
        const s = dayServices[j]
        const proId = normalizeProfessionalId(resolveLinkedProfessional(s)) || primaryPro
        if (!proId || proId === 'any') continue

        const duration = serviceDurationMinutes(s)
        let segmentStart
        let segmentEnd
        if (usesPerServiceTimes) {
          const rawStart = s.scheduled_start_time || s.scheduledStartTime
          const rawEnd = s.scheduled_end_time || s.scheduledEndTime
          segmentStart = rawStart ? String(rawStart).substring(0, 5) : null
          segmentEnd = rawEnd
            ? String(rawEnd).substring(0, 5)
            : (segmentStart
              ? minutesToTimeString(parseTimeToMinutes(segmentStart) + duration)
              : null)
          if (!segmentStart || !segmentEnd) {
            await rollbackCreatedDays()
            return {
              success: false,
              error: `Day ${dayNum}: missing time for "${s.name || 'service'}". Please select a time for each service.`,
            }
          }
        } else {
          segmentStart = minutesToTimeString(currentMinutes)
          segmentEnd = minutesToTimeString(currentMinutes + duration)
          currentMinutes += duration
        }
        const slotKey = `${proId}|${formattedDate}|${segmentStart}|${segmentEnd}`

        // Same pro cannot own the exact same slot twice (DB unique index)
        if (seenSlotKeys.has(slotKey)) {
          await rollbackCreatedDays()
          return {
            success: false,
            error: `Day ${dayNum}: "${s.name}" was assigned the same professional and time as another service. Please reselect professionals or times and try again.`,
          }
        }
        seenSlotKeys.add(slotKey)

        segmentRows.push({
          professional_id: proId,
          start_time: segmentStart,
          end_time: segmentEnd,
          duration_minutes: duration,
          appointment_date: formattedDate
        })
      }

      if (segmentRows.length === 0) {
        await rollbackCreatedDays()
        return { success: false, error: `Failed to create segments for Day ${dayNum}. Please select a professional for each service.` }
      }

      for (const row of segmentRows) {
        try {
          const hasConflict = await checkProfessionalTimeConflictRpc(
            row.professional_id,
            formattedDate,
            row.start_time,
            row.end_time,
            // Package reschedule: ignore this day's visit AND every sibling day
            sourceAppointmentId || null,
            excludeIds,
          )
          if (hasConflict) {
            await rollbackCreatedDays()
            return {
              success: false,
              error: `Day ${dayNum}: a professional is no longer available at the selected time. Please choose another time.`,
            }
          }
        } catch (conflictErr) {
          await rollbackCreatedDays()
          return {
            success: false,
            error: conflictErr?.message || `Day ${dayNum}: could not verify professional availability.`,
          }
        }
      }

      let data
      try {
        data = await api.book({
          salonId: appointmentPayload.salon_id || getSelectedSalonId(),
          appointmentDate: appointmentPayload.appointment_date,
          startTime: appointmentPayload.start_time || appointmentPayload.appointment_time,
          services: (dayServices || []).map((s) => {
            const dur = Number(s.duration_minutes || serviceDurationMinutes(s) || 60)
            const rawStart = s.scheduled_start_time || s.scheduledStartTime
            const sStart = rawStart ? String(rawStart).substring(0, 5) : null
            const rawEnd = s.scheduled_end_time || s.scheduledEndTime
            const sEnd = rawEnd
              ? String(rawEnd).substring(0, 5)
              : (sStart ? minutesToTimeString(parseTimeToMinutes(sStart) + dur) : null)
            return {
              id: s.id,
              name: s.name || s.title || 'Service',
              duration_minutes: dur,
              price: Number(s.price || s.price_from || 0),
              professional_id: normalizeProfessionalId(resolveLinkedProfessional(s)) || s.professional_id || primaryPro,
              ...(usesPerServiceTimes && sStart && sEnd
                ? {
                    scheduled_start_time: sStart,
                    scheduled_end_time: sEnd,
                  }
                : {}),
            }
          }),
          professionalId: appointmentPayload.professional_id,
          paymentMethod: appointmentPayload.payment_method === 'card' ? 'card' : appointmentPayload.payment_method === 'other' ? 'other' : 'cash',
          offerId: appointmentPayload.offer_id || undefined,
          promoCode: resolvedPromoCode || undefined,
          groupBookingId: appointmentPayload.group_booking_id || undefined,
          notes: appointmentPayload.notes || undefined,
          walkinContact: appointmentPayload.walkin_contact || undefined,
          isPaymentHold: appointmentPayload.status === 'pending',
          paymentIntentId: appointmentPayload.payment_intent_id || undefined,
          totalAmount: safeOfferId
            ? (created.length === 0 ? parseFloat(totalAmount || 0) : 0)
            : Number(appointmentPayload.total_amount),
          // Package/day reschedule: replace old visit — carry payment, skip PI amount re-check
          excludeAppointmentId: sourceAppointmentId || undefined,
        }, appointmentPayload.salon_id || getSelectedSalonId())
      } catch (error) {
        console.error(`❌ Error creating day ${dayNum} appointment:`, error)
        await rollbackCreatedDays()
        const rawErr = String(error?.message || '')
        const errorWithDay = rawErr.toLowerCase().includes('day ')
          ? rawErr
          : `Day ${dayNum}: ${rawErr || 'Failed to create appointment'}`
        return { success: false, error: errorWithDay, failedDayNum: dayNum }
      }

      created.push({
        ...data,
        segments: data.segments || [],
      })
    }

    if (created.length === 0) {
      return { success: false, error: 'No package days were ready to book. Please select a date and time for each day.' }
    }

    return { success: true, data: created[0], allData: created, groupBookingId }
  } catch (error) {
    console.error('❌ Exception creating multi-day package:', error)
    await rollbackCreatedDays()
    return { success: false, error: 'An unexpected error occurred while creating multi-day booking' }
  }
}


/**
 * Create appointment segments
 * @param {Object} segmentData - Segment data
 * @returns {Promise<Object>} Created segments or error
 */
export const createAppointmentSegments = async (segmentData) => {
  try {
    const { appointmentId, professionalId, startTime, durationMinutes } = segmentData
    const appointment = appointmentId ? await api.appointment(appointmentId) : null
    const segments = appointment?.segments || []
    const data = segments[0] || {
      appointment_id: appointmentId,
      professional_id: professionalId,
      start_time: startTime,
      duration_minutes: durationMinutes,
      appointment_date: segmentData.appointmentDate || segmentData.appointment_date || null,
      segments,
    }
    return { success: true, data: { ...data, segments } }
  } catch (error) {
    console.error('❌ Exception creating appointment segment:', error)
    return { success: false, error: 'Failed to create appointment segment' }
  }
}

/**
 * Get user's appointments
 * @param {string} userId - User ID
 * @param {Object} options - Query options
 * @returns {Promise<Object>} Appointments or error
 */
export const getUserAppointments = async (userId, options = {}) => {
  try {
    const {
      status = null,
      limit = null,
      orderBy = 'appointment_date',
      orderDirection = 'asc',
      upcomingOnly = false,
      salonId: salonIdOption,
      allSalons = false,
    } = options
    const salonId = allSalons ? null : (salonIdOption || getSelectedSalonId())

    if (isDemoMode()) {
      let data = demoGetAppointments(userId || DEMO_USER_ID)
      if (salonId) {
        data = data.filter((a) => belongsToSalon(a, salonId))
      }
      if (status) data = data.filter((a) => a.status === status)
      if (upcomingOnly) {
        const today = new Date().toISOString().split('T')[0]
        data = data.filter(
          (a) => a.appointment_date >= today && ['pending', 'confirmed'].includes(a.status)
        )
      }
      data = [...data].sort((a, b) => {
        const av = a[orderBy] || ''
        const bv = b[orderBy] || ''
        return orderDirection === 'asc' ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1)
      })
      if (limit) data = data.slice(0, limit)
      return { success: true, data }
    }

    const listed = await api.appointments(
      { status: status || undefined, pageSize: 200 },
      salonId
    )
    let data = listed?.items || []
    if (salonId) {
      data = data.filter((apt) => belongsToSalon(apt, salonId))
    }
    if (status) {
      data = data.filter((apt) => apt.status === status)
    }
    if (upcomingOnly) {
      const today = new Date().toISOString().split('T')[0]
      data = data.filter(
        (apt) => apt.appointment_date >= today && ['pending', 'confirmed'].includes(apt.status)
      )
    }
    data = [...data].sort((a, b) => {
      const av = a[orderBy] || ''
      const bv = b[orderBy] || ''
      return orderDirection === 'asc' ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1)
    })
    if (limit) data = data.slice(0, limit)

    const offerIds = [...new Set(data.map((a) => a.offer_id).filter(Boolean))]
    let offerMap = {}
    if (offerIds.length > 0) {
      try {
        const offers = await api.offers(salonId)
        ;(offers || []).forEach((o) => {
          if (o?.id && offerIds.includes(o.id)) offerMap[o.id] = o
        })
      } catch (e) {
        console.warn('Could not load offer titles for appointments:', e)
      }
    }

    return {
      success: true,
      data: data.map((apt) => ({
        ...apt,
        hero_offers: apt.offer_id ? offerMap[apt.offer_id] || null : null,
      }))
    }
  } catch (error) {
    console.error('❌ Exception fetching appointments:', error)
    return {
      success: false,
      error: 'An unexpected error occurred while fetching appointments'
    }
  }
}

/**
 * Load the logged-in user's busy intervals for a date so those times
 * are not offered again (same check createAppointment uses on submit).
 */
const normalizeExcludeAppointmentIds = (excludeAppointmentId = null, excludeAppointmentIds = []) => {
  const ids = new Set()
  if (excludeAppointmentId != null && excludeAppointmentId !== '') {
    ids.add(String(excludeAppointmentId))
  }
  ;(Array.isArray(excludeAppointmentIds) ? excludeAppointmentIds : []).forEach((id) => {
    if (id != null && id !== '') ids.add(String(id))
  })
  return ids
}

const isAbandonedPaymentHold = (apt) => {
  if (!apt) return false
  const notes = String(apt.notes || '')
  const payMethod = String(apt.payment_method || apt.paymentMethod || '').toLowerCase()
  const unpaid =
    String(apt.payment_status || apt.paymentStatus || '').toLowerCase() === 'unpaid'
  const noIntent = !(apt.payment_intent_id || apt.paymentIntentId)
  return (
    Number(apt.is_payment_hold) === 1 ||
    apt.is_payment_hold === true ||
    notes.includes('[PAYMENT_HOLD]') ||
    (payMethod === 'card' && unpaid && noIntent)
  )
}

const fetchUserBusyIntervals = async (
  userId,
  date,
  excludeAppointmentId = null,
  excludeAppointmentIds = [],
  ignoreBusyWindows = [],
) => {
  if (!userId || !date) return []
  try {
    const excludeSet = normalizeExcludeAppointmentIds(excludeAppointmentId, excludeAppointmentIds)
    // includePaymentHolds so abandoned card holds can be identified and ignored
    const listed = await api.appointments(
      { from: date, to: date, pageSize: 200, includePaymentHolds: '1' },
      getSelectedSalonId()
    )
    const data = (listed?.items || []).filter((apt) => {
      if (apt?.id != null && excludeSet.has(String(apt.id))) return false
      if (!['pending', 'confirmed', 'upcoming'].includes(apt.status)) return false
      // Ghost card holds are not real bookings — do not block Select time
      if (isAbandonedPaymentHold(apt)) return false
      return true
    })
    return data
      .map((apt) => {
        const start = parseTimeToMinutes(String(apt.start_time || '').substring(0, 5))
        if (start == null) return null
        const end = apt.end_time
          ? parseTimeToMinutes(String(apt.end_time).substring(0, 5))
          : start + (parseInt(apt.duration_minutes, 10) || 60)
        if (end == null) return null
        return { start, end, appointmentId: apt.id || null }
      })
      .filter(Boolean)
      .filter((busy) => {
        // Drop package-day visits even if appointmentId was omitted on other busy sources
        if (!ignoreBusyWindows?.length) return true
        return !ignoreBusyWindows.some((w) => busy.start < w.end && busy.end > w.start)
      })
  } catch (e) {
    console.warn('Could not load user busy intervals:', e)
    return []
  }
}

const filterSlotsAgainstUserBusy = (slots, userBusy, durationMinutes = 60, ignoreBusyWindows = []) => {
  if (!Array.isArray(slots) || slots.length === 0 || !userBusy?.length) return slots
  const ignore = Array.isArray(ignoreBusyWindows) ? ignoreBusyWindows : []
  return slots.filter((slot) => {
    const start = parseTimeToMinutes(String(slot.time || '').substring(0, 5))
    if (start == null) return true
    const end = slot.endTime
      ? parseTimeToMinutes(String(slot.endTime).substring(0, 5))
      : start + (parseInt(durationMinutes, 10) || 60)
    return !userBusy.some((busy) => {
      if (!(start < busy.end && end > busy.start)) return false
      // Reschedule: slot that only overlaps the visit being replaced stays selectable
      // (exact start is grayed later in markExactBookedRescheduleSlot).
      if (
        ignore.length &&
        ignore.some((w) => busy.start < w.end && busy.end > w.start)
      ) {
        return false
      }
      return true
    })
  })
}

/** Matches backend SAME_DAY_LEAD_MINUTES — applied in browser local time (like the app). */
const SAME_DAY_LEAD_MINUTES = 30

/**
 * For today, hide starts before now + lead (browser local clock).
 * Server slots alone are not enough when the API host timezone ≠ salon local time.
 */
const filterPastSlotsIfToday = (slots, date, leadMinutes = SAME_DAY_LEAD_MINUTES) => {
  if (!Array.isArray(slots) || slots.length === 0 || !date) return slots
  const dateKey = String(date).slice(0, 10)
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const todayKey = `${y}-${m}-${d}`
  if (dateKey !== todayKey) return slots

  const lead =
    leadMinutes != null && Number.isFinite(Number(leadMinutes))
      ? Number(leadMinutes)
      : SAME_DAY_LEAD_MINUTES
  const minTimeMinutes = now.getHours() * 60 + now.getMinutes() + lead
  return slots.filter((slot) => {
    const rawTime = slot.time || slot.slotStart || slot.slot
    const mins = parseTimeToMinutes(String(rawTime || '').substring(0, 5))
    if (mins == null) return true
    return mins >= minTimeMinutes
  })
}

const applyUserBusyFilter = async (
  result,
  userId,
  date,
  excludeAppointmentId,
  durationMinutes,
  excludeAppointmentIds = [],
  ignoreBusyWindows = [],
  sameDayLeadMinutes = SAME_DAY_LEAD_MINUTES,
) => {
  if (!result?.success || !result.data) return result
  const pastFiltered = filterPastSlotsIfToday(result.data, date, sameDayLeadMinutes)
  if (!userId) {
    return {
      ...result,
      data: pastFiltered,
    }
  }
  const userBusy = await fetchUserBusyIntervals(
    userId,
    date,
    excludeAppointmentId,
    excludeAppointmentIds,
    ignoreBusyWindows,
  )
  return {
    ...result,
    // Preserve diagnostics from availability envelope for empty-state copy
    data: filterSlotsAgainstUserBusy(
      pastFiltered,
      userBusy,
      durationMinutes,
      ignoreBusyWindows,
    ),
  }
}

/** Resolve exclude id(s) from getAvailable* options (single + package group). */
const resolveExcludeOptions = (options = {}) => ({
  excludeAppointmentId: options?.excludeAppointmentId || null,
  excludeAppointmentIds: Array.isArray(options?.excludeAppointmentIds)
    ? options.excludeAppointmentIds
    : [],
  ignoreBusyWindows: Array.isArray(options?.ignoreBusyWindows)
    ? options.ignoreBusyWindows
    : [],
  sameDayLeadMinutes:
    options?.sameDayLeadMinutes != null && Number.isFinite(Number(options.sameDayLeadMinutes))
      ? Number(options.sameDayLeadMinutes)
      : SAME_DAY_LEAD_MINUTES,
})

const applyUserBusyFilterFromOptions = (result, userId, date, durationMinutes, options = {}) => {
  const { excludeAppointmentId, excludeAppointmentIds, ignoreBusyWindows, sameDayLeadMinutes } =
    resolveExcludeOptions(options)
  return applyUserBusyFilter(
    result,
    userId,
    date,
    excludeAppointmentId,
    durationMinutes,
    excludeAppointmentIds,
    ignoreBusyWindows,
    sameDayLeadMinutes,
  )
}

const availabilityOptsWithExclude = (opts, excludeAppointmentId, excludeAppointmentIds = []) => ({
  ...opts,
  ...(excludeAppointmentId ? { excludeAppointmentId } : {}),
  ...(Array.isArray(excludeAppointmentIds) && excludeAppointmentIds.length
    ? { excludeAppointmentIds }
    : {}),
})

/** Map backend availability `slots` (HH:MM) into UI slot objects. */
const mapApiSlotsToUi = (slotStarts, durationMinutes, slotDetails = []) => {
  const dur = Math.max(1, Number(durationMinutes) || 60)
  const available = (slotStarts || []).map((raw) => {
    const hhmm = String(raw).slice(0, 5)
    const [h, m] = hhmm.split(':').map(Number)
    const startMin = (Number(h) || 0) * 60 + (Number(m) || 0)
    const endMin = startMin + dur
    const timeString = `${hhmm}:00`
    const endTimeString = `${minutesToTimeString(endMin)}:00`
    const startDisplay = formatTimeForDisplay(timeString)
    const endDisplay = formatTimeForDisplay(endTimeString)
    return {
      time: timeString,
      endTime: endTimeString,
      display: `${startDisplay} - ${endDisplay}`,
      displayStart: startDisplay,
      displayEnd: endDisplay,
      available: true,
    }
  })

  // Show cart conflicts greyed out (visible, not selectable) — not hidden
  const availableKeys = new Set(available.map((s) => String(s.time).slice(0, 5)))
  const conflicts = (slotDetails || [])
    .filter(
      (d) =>
        d &&
        d.available === false &&
        String(d.reason || '').toUpperCase() === 'CART_CONFLICT' &&
        !availableKeys.has(String(d.start || '').slice(0, 5)),
    )
    .map((d) => {
      const hhmm = String(d.start || '').slice(0, 5)
      const endHm = String(d.end || addMinutesHmLocal(hhmm, dur)).slice(0, 5)
      const timeString = `${hhmm}:00`
      const endTimeString = `${endHm}:00`
      const startDisplay = formatTimeForDisplay(timeString)
      const endDisplay = formatTimeForDisplay(endTimeString)
      return {
        time: timeString,
        endTime: endTimeString,
        display: `${startDisplay} - ${endDisplay}`,
        displayStart: startDisplay,
        displayEnd: endDisplay,
        available: false,
        disabled: true,
        reason: 'CART_CONFLICT',
        conflictCartItemId: d.conflictCartItemId || d.conflict_cart_item_id || null,
      }
    })

  return [...available, ...conflicts].sort((a, b) =>
    String(a.time).localeCompare(String(b.time)),
  )
}

const addMinutesHmLocal = (hm, minutes) => {
  const [h, m] = String(hm || '00:00').split(':').map(Number)
  const total = (Number(h) || 0) * 60 + (Number(m) || 0) + (Number(minutes) || 0)
  const hh = Math.floor((((total % (24 * 60)) + 24 * 60) % (24 * 60)) / 60)
  const mm = ((total % 60) + 60) % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

const emptyAvailabilityEnvelope = () => ({
  professionals: [],
  userBusy: null,
  diagnostics: null,
})

/** Parse availability response: array (legacy) or { professionals, userBusy, diagnostics }. */
export const normalizeAvailabilityEnvelope = (raw) => {
  if (Array.isArray(raw)) {
    return { professionals: raw, userBusy: null, diagnostics: null }
  }
  if (!raw || typeof raw !== 'object') return emptyAvailabilityEnvelope()
  const professionals = Array.isArray(raw.professionals)
    ? raw.professionals
    : Array.isArray(raw.data)
      ? raw.data
      : []
  return {
    professionals,
    userBusy: Array.isArray(raw.userBusy) ? raw.userBusy : null,
    diagnostics: raw.diagnostics && typeof raw.diagnostics === 'object' ? raw.diagnostics : null,
  }
}

const fetchAvailabilityEnvelope = async (
  date,
  professionalIds,
  durationMinutes,
  excludeAppointmentId = null,
  excludeAppointmentIds = [],
  extraOpts = {},
) => {
  const ids = (professionalIds || []).filter(Boolean).map(String)
  if (!date || !ids.length) return emptyAvailabilityEnvelope()
  const excludeIds = [
    ...normalizeExcludeAppointmentIds(excludeAppointmentId, excludeAppointmentIds),
  ]
  const raw = await api.availability(date, ids, {
    durationMinutes,
    ...(excludeAppointmentId ? { excludeAppointmentId } : {}),
    ...(excludeIds.length > 0 ? { excludeAppointmentIds: excludeIds } : {}),
    // Own cart times: grey-out via slotDetails; never locks other customers
    includeCartConflicts: extraOpts.includeCartConflicts !== false,
    ...(extraOpts.editingCartItemId
      ? { editingCartItemId: extraOpts.editingCartItemId }
      : {}),
    ...(extraOpts.salonId ? { salonId: extraOpts.salonId } : {}),
    ...(extraOpts.includeUserBusy ? { includeUserBusy: true } : {}),
    ...(extraOpts.includeDiagnostics ? { includeDiagnostics: true } : {}),
    ...(extraOpts.suggestAlternatives ? { suggestAlternatives: true } : {}),
  })
  return normalizeAvailabilityEnvelope(raw)
}

/** @deprecated Prefer fetchAvailabilityEnvelope — kept for internal callers that only need rows. */
const fetchAvailabilityRows = async (
  date,
  professionalIds,
  durationMinutes,
  excludeAppointmentId = null,
  excludeAppointmentIds = [],
  extraOpts = {},
) => {
  const envelope = await fetchAvailabilityEnvelope(
    date,
    professionalIds,
    durationMinutes,
    excludeAppointmentId,
    excludeAppointmentIds,
    extraOpts,
  )
  return envelope.professionals
}

/**
 * Recompute free starts from availability row window + filtered busy.
 * Needed for package reschedule: API only accepts one excludeAppointmentId, so
 * sibling-day visits would otherwise keep those times greyed out.
 * Mirrors backend appointment.service availability() slot loop.
 */
const rebuildSlotsFromAvailabilityRow = (
  row,
  {
    date,
    durationMinutes = 60,
    excludeIds = new Set(),
  } = {},
) => {
  if (!row || row.open === false) return []
  const startMin = parseTimeToMinutes(String(row.start || '').substring(0, 5))
  const endMin = parseTimeToMinutes(String(row.end || '').substring(0, 5))
  if (startMin == null || endMin == null || endMin <= startMin) return []

  const duration = Math.max(1, Number(durationMinutes) || 60)
  const step = Math.max(1, Number(row.slotStepMinutes) || 15)

  let leadCutoff = -Infinity
  if (date && row.sameDayLeadMinutes != null && Number.isFinite(Number(row.sameDayLeadMinutes))) {
    const now = new Date()
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    if (String(date).slice(0, 10) === todayIso) {
      leadCutoff = now.getHours() * 60 + now.getMinutes() + Number(row.sameDayLeadMinutes)
    }
  }

  const busy = (row.busy || [])
    .filter((b) => {
      const aid = b.appointment_id || b.appointmentId
      return !(aid && excludeIds.has(String(aid)))
    })
    .map((b) => ({
      start: parseTimeToMinutes(String(b.start_time || b.start || '').substring(0, 5)),
      end: parseTimeToMinutes(String(b.end_time || b.end || '').substring(0, 5)),
    }))
    .filter((b) => b.start != null && b.end != null)

  const slots = []
  for (let t = startMin; t + duration <= endMin; t += step) {
    if (t < leadCutoff) continue
    const slotEnd = t + duration
    if (busy.some((b) => t < b.end && b.start < slotEnd)) continue
    const hh = String(Math.floor(t / 60)).padStart(2, '0')
    const mm = String(t % 60).padStart(2, '0')
    slots.push(`${hh}:${mm}`)
  }
  return slots
}

const slotsFromAvailabilityRows = (rows, date, durationMinutes, options = {}) => {
  const { excludeAppointmentId, excludeAppointmentIds } = resolveExcludeOptions(options)
  const excludeIds = normalizeExcludeAppointmentIds(excludeAppointmentId, excludeAppointmentIds)
  // Server accepts excludeAppointmentIds — trust slots. Rebuild only if an
  // excluded sibling id still leaks into busy (older edge / partial deploy).
  return (rows || []).map((row) => {
    const filteredBusy = (row.busy || []).filter((b) => {
      const aid = b.appointment_id || b.appointmentId
      return !(aid && excludeIds.has(String(aid)))
    })
    const leaked =
      excludeIds.size > 1 &&
      (row.busy || []).some((b) => {
        const aid = b.appointment_id || b.appointmentId
        return aid && excludeIds.has(String(aid))
      })
    if (!leaked) {
      return filteredBusy.length === (row.busy || []).length
        ? row
        : { ...row, busy: filteredBusy }
    }
    return {
      ...row,
      slots: rebuildSlotsFromAvailabilityRow(row, {
        date,
        durationMinutes,
        excludeIds,
      }),
      busy: filteredBusy,
    }
  })
}

/**
 * Get available time slots for a professional on a specific date
 * @param {string} professionalId - Professional ID
 * @param {string} date - Date in YYYY-MM-DD format
 * @param {number} durationMinutes - Duration in minutes
 * @param {Object} [options]
 * @param {string} [options.userId] - Hide slots that overlap this user's existing bookings
 * @param {string} [options.excludeAppointmentId] - Appointment to ignore (reschedule)
 * @param {string[]} [options.excludeAppointmentIds] - All package-day ids to ignore (reschedule)
 * @returns {Promise<Object>} Available time slots
 */
export const getAvailableTimeSlots = async (professionalId, date, durationMinutes = 60, options = {}) => {
  try {
    if (isDemoMode()) {
      const { excludeAppointmentId, excludeAppointmentIds } = resolveExcludeOptions(options)
      const excludeIds = [
        excludeAppointmentId,
        ...(Array.isArray(excludeAppointmentIds) ? excludeAppointmentIds : []),
      ].filter(Boolean)
      return buildDemoTimeSlots(
        date,
        durationMinutes,
        professionalId ? [professionalId] : [],
        excludeIds,
      )
    }

    // Authoritative server slots only — fail closed (no local engine)
    try {
      const { excludeAppointmentId, excludeAppointmentIds } = resolveExcludeOptions(options)
      const envelope = await fetchAvailabilityEnvelope(
        date,
        [professionalId],
        durationMinutes,
        excludeAppointmentId,
        excludeAppointmentIds,
        options,
      )
      const rows = slotsFromAvailabilityRows(envelope.professionals, date, durationMinutes, options)
      const row =
        (rows || []).find((r) => String(r.professionalId) === String(professionalId)) || rows?.[0]
      const slots = row && Array.isArray(row.slots) ? row.slots : []
      const slotDetails = Array.isArray(row?.slotDetails) ? row.slotDetails : []
      const base = {
        success: true,
        data: mapApiSlotsToUi(slots, durationMinutes, slotDetails),
        slotDetails,
        diagnostics: envelope.diagnostics,
        userBusy: envelope.userBusy,
      }
      // When backend already applied includeUserBusy, trust slots; keep diagnostics.
      if (options?.includeUserBusy) {
        return {
          ...base,
          data: filterPastSlotsIfToday(base.data, date, resolveExcludeOptions(options).sameDayLeadMinutes),
        }
      }
      return applyUserBusyFilterFromOptions(
        base,
        options?.userId,
        date,
        durationMinutes,
        options,
      )
    } catch (apiErr) {
      console.error('API availability slots failed (fail closed):', apiErr?.message || apiErr)
      return {
        success: false,
        error: apiErr?.message || 'Could not load availability. Please try again.',
        data: [],
        diagnostics: null,
      }
    }
  } catch (error) {
    console.error('❌ Exception getting available time slots:', error)
    return {
      success: false,
      error: 'An unexpected error occurred while checking availability',
      data: [],
      diagnostics: null,
    }
  }
}

export const getAvailableTimeSlotsForAnySpecialist = async (professionalIds, date, durationMinutes = 60, options = {}) => {
  try {
    if (isDemoMode()) {
      const { excludeAppointmentId, excludeAppointmentIds } = resolveExcludeOptions(options)
      const excludeIds = [
        excludeAppointmentId,
        ...(Array.isArray(excludeAppointmentIds) ? excludeAppointmentIds : []),
      ].filter(Boolean)
      return buildDemoTimeSlots(date, durationMinutes, professionalIds || [], excludeIds)
    }

    if (!professionalIds || professionalIds.length === 0) {
      return {
        success: false,
        error: 'No professionals provided'
      }
    }

    // Authoritative server slots only — fail closed (union across professionals)
    try {
      const { excludeAppointmentId, excludeAppointmentIds } = resolveExcludeOptions(options)
      const envelope = await fetchAvailabilityEnvelope(
        date,
        professionalIds,
        durationMinutes,
        excludeAppointmentId,
        excludeAppointmentIds,
        options,
      )
      const rows = slotsFromAvailabilityRows(envelope.professionals, date, durationMinutes, options)
      const slotMap = new Map()
      const conflictDetails = []
      ;(rows || []).forEach((row) => {
        const pid = String(row.professionalId || '')
        ;(row.slots || []).forEach((raw) => {
          const key = String(raw).slice(0, 5)
          if (!slotMap.has(key)) slotMap.set(key, [])
          if (pid) slotMap.get(key).push(pid)
        })
        if (Array.isArray(row.slotDetails)) conflictDetails.push(...row.slotDetails)
      })
      const uiSlots = mapApiSlotsToUi(
        [...slotMap.keys()].sort(),
        durationMinutes,
        conflictDetails,
      ).map((slot) => ({
        ...slot,
        availableProfessionals: slotMap.get(String(slot.time).slice(0, 5)) || [],
      }))
      const base = {
        success: true,
        data: uiSlots,
        diagnostics: envelope.diagnostics,
        userBusy: envelope.userBusy,
      }
      if (options?.includeUserBusy) {
        return {
          ...base,
          data: filterPastSlotsIfToday(base.data, date, resolveExcludeOptions(options).sameDayLeadMinutes),
        }
      }
      return applyUserBusyFilterFromOptions(
        base,
        options?.userId,
        date,
        durationMinutes,
        options,
      )
    } catch (apiErr) {
      console.error('API any-specialist slots failed (fail closed):', apiErr?.message || apiErr)
      return {
        success: false,
        error: apiErr?.message || 'Could not load availability. Please try again.',
        data: [],
        diagnostics: null,
      }
    }
  } catch (error) {
    console.error('❌ Exception getting available time slots for any specialist:', error)
    return {
      success: false,
      error: 'An unexpected error occurred while checking availability',
      data: [],
      diagnostics: null,
    }
  }
}

export const getAvailableTimeSlotsForSequentialAny = async (
  serviceCandidates = [],
  date,
  options = {}
) => {
  try {
    if (isDemoMode()) {
      const total = (serviceCandidates || []).reduce(
        (sum, s) => sum + (Number(s.durationMinutes) || 0),
        0
      )
      const allIds = [
        ...new Set(
          (serviceCandidates || []).flatMap((s) => s.professionalIds || []).filter(Boolean)
        ),
      ]
      const { excludeAppointmentId, excludeAppointmentIds } = resolveExcludeOptions(options)
      const excludeIds = [
        excludeAppointmentId,
        ...(Array.isArray(excludeAppointmentIds) ? excludeAppointmentIds : []),
      ].filter(Boolean)
      return buildDemoTimeSlots(date, total || 60, allIds, excludeIds)
    }

    const steps = (serviceCandidates || [])
      .map((entry) => ({
        professionalIds: [...new Set((entry.professionalIds || []).map(String).filter(Boolean))],
        durationMinutes: Number(entry.durationMinutes) || 0,
      }))
      .filter((entry) => entry.professionalIds.length > 0 && entry.durationMinutes > 0)

    if (steps.length === 0 || steps.length !== (serviceCandidates || []).length) {
      return { success: true, data: [] }
    }

    // Single service → classic union of eligible pros
    if (steps.length === 1) {
      return getAvailableTimeSlotsForAnySpecialist(
        steps[0].professionalIds,
        date,
        steps[0].durationMinutes,
        options
      )
    }

    // Multi-service any: compose only from availability API slots per step duration
    const requests = []
    steps.forEach((step) => {
      step.professionalIds.forEach((pid) => {
        requests.push({ professionalId: pid, durationMinutes: step.durationMinutes })
      })
    })
    const { excludeAppointmentId, excludeAppointmentIds } = resolveExcludeOptions(options)
    const slotsByProDuration = await fetchServerSlotsByProDuration(
      (d, ids, opts) =>
        api.availability(
          d,
          ids,
          availabilityOptsWithExclude(opts, excludeAppointmentId, excludeAppointmentIds),
        ),
      date,
      requests,
      {
        ...(excludeAppointmentId ? { excludeAppointmentId } : {}),
        ...(excludeAppointmentIds.length ? { excludeAppointmentIds } : {}),
      },
    )
    const starts = sequentialStartsFromServerSlots({
      steps,
      slotsByProDuration,
      mode: 'any',
    })
    const totalDur = steps.reduce((sum, s) => sum + s.durationMinutes, 0)
    const allSlots = mapApiSlotsToUi(
      starts.map((row) => row.start),
      totalDur,
    ).map((slot, idx) => ({
      ...slot,
      sequential: true,
      availableProfessionals: steps.flatMap((s) => s.professionalIds),
      availableCount: starts[idx] ? steps.length : 0,
    }))

    return applyUserBusyFilterFromOptions(
      { success: true, data: allSlots },
      options?.userId,
      date,
      totalDur,
      options,
    )
  } catch (error) {
    console.error('❌ Exception getting sequential any-specialist slots:', error)
    return {
      success: false,
      error: 'An unexpected error occurred while checking availability',
    }
  }
}

/**
 * Get available time slots where ALL specified professionals are free
 * Used when multiple professionals are selected and all must be available
 */

export const getAvailableTimeSlotsForAllProfessionals = async (professionalIds, date, durationMinutes = 60, options = {}) => {
  try {
    if (isDemoMode()) {
      const { excludeAppointmentId, excludeAppointmentIds } = resolveExcludeOptions(options)
      const excludeIds = [
        excludeAppointmentId,
        ...(Array.isArray(excludeAppointmentIds) ? excludeAppointmentIds : []),
      ].filter(Boolean)
      return buildDemoTimeSlots(date, durationMinutes, professionalIds || [], excludeIds)
    }

    if (!professionalIds || professionalIds.length === 0) {
      return {
        success: false,
        error: 'No professionals provided'
      }
    }

    const servicePlan = Array.isArray(options?.servicePlan) ? options.servicePlan : null

    // Sequential locked multi-pro: API slots per segment duration only
    if (servicePlan && servicePlan.length > 1) {
      const steps = servicePlan
        .map((s) => ({
          professionalId: String(s.professionalId || ''),
          durationMinutes: Math.max(1, Number(s.durationMinutes) || 0),
        }))
        .filter((s) => s.professionalId && s.durationMinutes > 0)
      if (steps.length === 0 || steps.length !== (servicePlan || []).length) {
        return { success: true, data: [] }
      }
      const { excludeAppointmentId, excludeAppointmentIds } = resolveExcludeOptions(options)
      const slotsByProDuration = await fetchServerSlotsByProDuration(
        (d, ids, opts) =>
          api.availability(
            d,
            ids,
            availabilityOptsWithExclude(opts, excludeAppointmentId, excludeAppointmentIds),
          ),
        date,
        steps,
        {
          ...(excludeAppointmentId ? { excludeAppointmentId } : {}),
          ...(excludeAppointmentIds.length ? { excludeAppointmentIds } : {}),
        },
      )
      const starts = sequentialStartsFromServerSlots({
        steps,
        slotsByProDuration,
        mode: 'locked',
      })
      const totalDur = steps.reduce((sum, s) => sum + s.durationMinutes, 0)
      return applyUserBusyFilterFromOptions(
        {
          success: true,
          data: mapApiSlotsToUi(
            starts.map((row) => row.start),
            totalDur,
          ).map((slot) => ({
            ...slot,
            availableProfessionals: steps.map((s) => s.professionalId),
            availableCount: steps.length,
            sequential: true,
          })),
        },
        options?.userId,
        date,
        totalDur,
        options,
      )
    }

    // Same-time intersect — authoritative server slots only
    try {
      const { excludeAppointmentId, excludeAppointmentIds } = resolveExcludeOptions(options)
      const rawRows = await fetchAvailabilityRows(
        date,
        professionalIds,
        durationMinutes,
        excludeAppointmentId,
        excludeAppointmentIds,
      )
      const rows = slotsFromAvailabilityRows(rawRows, date, durationMinutes, options)
      if (!Array.isArray(rows) || rows.length === 0) {
        return applyUserBusyFilterFromOptions(
          { success: true, data: [] },
          options?.userId,
          date,
          durationMinutes,
          options,
        )
      }
      const sets = rows.map(
        (row) => new Set((row.slots || []).map((s) => String(s).slice(0, 5))),
      )
      let intersection = sets.length ? [...sets[0]] : []
      for (let i = 1; i < sets.length; i += 1) {
        intersection = intersection.filter((t) => sets[i].has(t))
      }
      return applyUserBusyFilterFromOptions(
        { success: true, data: mapApiSlotsToUi(intersection.sort(), durationMinutes) },
        options?.userId,
        date,
        durationMinutes,
        options,
      )
    } catch (apiErr) {
      console.error('API all-professionals slots failed (fail closed):', apiErr?.message || apiErr)
      return {
        success: false,
        error: apiErr?.message || 'Could not load availability. Please try again.',
      }
    }
  } catch (error) {
    console.error('❌ Exception getting available time slots for all professionals:', error)
    return {
      success: false,
      error: 'An unexpected error occurred while checking availability',
      data: [],
    }
  }
}

export const findBestAvailableProfessional = async (professionalIds, date, startTime, durationMinutes = 60, serviceId = null, categoryId = null) => {
  try {
    if (!professionalIds || professionalIds.length === 0) {
      return {
        success: false,
        error: 'No professionals provided'
      }
    }

    if (isDemoMode()) {
      return {
        success: true,
        data: {
          professionalId: professionalIds[0],
          availableMinutes: 0,
          isAvailable: true,
        },
        professionalId: professionalIds[0],
      }
    }

    let filteredProfessionalIds = professionalIds
    if (serviceId && categoryId && professionalIds.length > 0) {
      try {
        const rows = await api.professionals(getSelectedSalonId() || undefined)
        const professionals = (Array.isArray(rows) ? rows : [])
          .filter((p) => professionalIds.some((id) => String(id) === String(p.id)) && p.is_active !== false)
          .map((p) => ({
            ...p,
            professional_specializations: p.professional_specializations || p.specializations || [],
          }))
        const { filterProfessionalsForService } = await import('./professionalService')
        const filtered = filterProfessionalsForService(professionals, categoryId, serviceId)
        filteredProfessionalIds = filtered.map((p) => p.id)
        if (filteredProfessionalIds.length === 0) {
          return {
            success: false,
            error: 'No professionals available for this service'
          }
        }
      } catch (_) {
        // keep original list
      }
    }

    const want = String(startTime || '').slice(0, 5)
    const rows = await fetchAvailabilityRows(date, filteredProfessionalIds, durationMinutes)
    const busyByPro = await fetchBusyIntervalsByProfessionalRpc(filteredProfessionalIds, date).catch(() => ({}))

    const scored = []
    filteredProfessionalIds.forEach((pid) => {
      const row = (rows || []).find((r) => String(r.professionalId) === String(pid))
      const slots = (row?.slots || []).map((s) => String(s).slice(0, 5))
      if (want) {
        if (!slots.includes(want)) {
          // If not an exact slot boundary (common in multi-service packages), verify the professional
          // is on shift today (has slots) and has no overlapping busy intervals during the window.
          const startMin = parseTimeToMinutes(want)
          const endMin = startMin != null ? startMin + durationMinutes : null
          const hasConflict = startMin != null && (busyByPro[String(pid)] || []).some((busy) => {
            const bStart = parseTimeToMinutes(busy.start_time)
            const bEnd = parseTimeToMinutes(busy.end_time)
            return bStart != null && bEnd != null && bStart < endMin && startMin < bEnd
          })
          if (slots.length === 0 || hasConflict) return
        }
      }
      const busyCount = (busyByPro[String(pid)] || []).length
      scored.push({
        professionalId: String(pid),
        appointmentCount: busyCount,
        slotCount: slots.length,
        isAvailable: true,
      })
    })

    if (scored.length === 0) {
      return {
        success: false,
        error: 'No professionals available at the selected time'
      }
    }

    scored.sort((a, b) => {
      if (a.appointmentCount !== b.appointmentCount) return a.appointmentCount - b.appointmentCount
      if (b.slotCount !== a.slotCount) return b.slotCount - a.slotCount
      return String(a.professionalId).localeCompare(String(b.professionalId))
    })

    const best = scored[0]
    return {
      success: true,
      data: {
        professionalId: best.professionalId,
        availableMinutes: best.slotCount * 15,
        isAvailable: true,
      },
      professionalId: best.professionalId,
    }
  } catch (error) {
    console.error('❌ Exception finding best available professional:', error)
    return {
      success: false,
      error: 'An unexpected error occurred while finding available professionals',
    }
  }
}


export const updateAppointmentPayment = async (appointmentId, paymentData) => {
  try {
    const { payment_status, payment_method, payment_intent_id } = paymentData

    if (isDemoMode()) {
      return demoUpdateAppointment(appointmentId, {
        payment_status,
        payment_method,
        ...(payment_intent_id ? { payment_intent_id } : {}),
      })
    }

    const data = payment_intent_id
      ? await api.confirmPayment(appointmentId, payment_intent_id)
      : await api.appointment(appointmentId)

    console.log('✅ Appointment payment updated successfully:', data?.id)
    return { success: true, data }
  } catch (error) {
    console.error('❌ Exception updating appointment payment:', error)
    return { success: false, error: error.message || 'Failed to update appointment payment' }
  }
}

export const updateAppointmentStatus = async (appointmentId, status, options = {}) => {
  try {
    if (isDemoMode()) {
      if (String(status || '').toLowerCase() === 'cancelled') {
        return demoCancelAppointment(appointmentId)
      }
      return demoUpdateAppointment(appointmentId, { status })
    }

    if (String(status || '').toLowerCase() === 'cancelled') {
      // Default = real user/admin cancel (policy + possible refund).
      // Reschedule close MUST pass { reason: 'rescheduled', applyPolicy: false }.
      const data = await api.cancelAppointment(appointmentId, {
        applyPolicy: options.applyPolicy !== false,
        ...(options.reason ? { reason: options.reason } : {}),
      })
      return { success: true, data }
    }

    const data = await api.appointment(appointmentId)
    return { success: true, data }
  } catch (error) {
    console.error('❌ Exception updating appointment status:', error)
    return {
      success: false,
      error: 'An unexpected error occurred while updating appointment'
    }
  }
}

/**
 * Close an appointment during reschedule (system cancel, not user cancel).
 * Never applies cancellation policy / never refunds booking payment.
 */
export const closeAppointmentForReschedule = async (appointmentId, newAppointmentId = null) => {
  try {
    if (isDemoMode()) {
      return demoCloseAppointmentForReschedule(appointmentId, newAppointmentId)
    }
    const data = await api.cancelAppointment(appointmentId, {
      applyPolicy: false,
      reason: 'rescheduled',
    })
    return { success: true, data }
  } catch (error) {
    const msg = String(error?.message || error || '').toLowerCase()
    if (msg.includes('already cancelled')) {
      return { success: true, data: { id: appointmentId, status: 'cancelled', alreadyCancelled: true } }
    }
    console.error('❌ Failed to close appointment for reschedule:', error)
    return { success: false, error: error?.message || 'Failed to close appointment for reschedule' }
  }
}

/**
 * Cancel an appointment
 * @param {string} appointmentId - Appointment ID
 * @returns {Promise<Object>} Result
 */
export const cancelAppointment = async (appointmentId, options = {}) => {
  if (isDemoMode()) {
    const reason = options?.reason || null
    if (String(reason || '').toLowerCase() === 'rescheduled') {
      return demoCloseAppointmentForReschedule(appointmentId, null)
    }
    return demoCancelAppointment(appointmentId, {
      reason: reason || 'requested_by_customer',
      notes: options?.notes || null,
    })
  }
  if (options?.reason) {
    try {
      const data = await api.cancelAppointment(appointmentId, {
        reason: options.reason,
        applyPolicy: options.applyPolicy !== false,
      })
      return { success: true, data }
    } catch (error) {
      const msg = String(error?.message || error || '').toLowerCase()
      if (msg.includes('already cancelled')) {
        return { success: true, data: { id: appointmentId, status: 'cancelled', alreadyCancelled: true } }
      }
      return { success: false, error: error?.message || 'Failed to cancel appointment' }
    }
  }
  return updateAppointmentStatus(appointmentId, 'cancelled')
}

/**
 * Cancel every appointment row sharing a group_booking_id (whole multi-day deal).
 * Optional notes / payment_status are applied only to primaryAppointmentId (payment day).
 */
export const cancelAppointmentsByGroupBookingId = async (
  groupBookingId,
  { primaryAppointmentId = null, notes = null, paymentStatus = null, reason = null, applyPolicy = true } = {}
) => {
  try {
    if (!groupBookingId) {
      return { success: false, error: 'Missing group_booking_id' }
    }

    if (isDemoMode()) {
      const all = demoGetAppointments(DEMO_USER_ID) || []
      const ids = all
        .filter((a) => a.group_booking_id === groupBookingId)
        .map((a) => a.id)
      for (const id of ids) {
        demoCancelAppointment(id)
      }
      return { success: true, cancelledIds: ids }
    }

    // Direct backend group cancellation endpoint
    try {
      const groupRes = await api.cancelGroup(groupBookingId, {
        reason: reason || notes || undefined,
        applyPolicy: applyPolicy !== false,
      })
      if (groupRes?.cancelled) {
        return { success: true, ...groupRes }
      }
    } catch (groupApiErr) {
      console.warn('api.cancelGroup failed, attempting fallback query:', groupApiErr?.message || groupApiErr)
    }

    const listed = await api.appointments(
      { pageSize: 200, includePaymentHolds: '1', groupBookingId },
      getSelectedSalonId()
    )
    const rows = (listed?.items || []).filter((row) => row.group_booking_id === groupBookingId)
    const ids = rows.map((r) => r.id).filter(Boolean)
    if (ids.length === 0) {
      return { success: false, error: 'No appointments found for this deal' }
    }

    const cancelResponses = await Promise.all(ids.map((id) => api.cancelAppointment(id, {
      reason: reason || notes || undefined,
      applyPolicy: applyPolicy !== false,
    })))

    const billingResult = cancelResponses.find(
      (r) => Number(r?.refund?.amount || r?.refundAmountUSD || r?.fee?.refundAmount) > 0
    ) || cancelResponses.find((r) => Number(r?.feeAmountUSD || r?.fee?.feeAmount) > 0) || cancelResponses[0]

    return {
      success: true,
      cancelledIds: ids,
      results: cancelResponses,
      fee: billingResult?.fee || null,
      refund: billingResult?.refund || null,
      feeAmountUSD: Number(billingResult?.feeAmountUSD ?? billingResult?.fee?.feeAmount ?? 0),
      refundAmountUSD: Number(billingResult?.refundAmountUSD ?? billingResult?.fee?.refundAmount ?? billingResult?.refund?.amount ?? 0),
    }
  } catch (error) {
    console.error('❌ Exception cancelling deal group:', error)
    return { success: false, error: error.message || 'Failed to cancel deal' }
  }
}

/**
 * Fetch SING/BUN parent + decorated child visits (UUID or SING-/BUN- reference).
 */
export const getMainBooking = async (mainIdOrRef) => {
  try {
    if (!mainIdOrRef) return { success: false, error: 'Missing parent booking id' }
    if (isDemoMode()) {
      return { success: false, error: 'Parent lookup unavailable in demo mode' }
    }
    const data = await api.mainBooking(mainIdOrRef)
    return { success: true, data: data?.data || data }
  } catch (error) {
    console.error('❌ getMainBooking failed:', error)
    return { success: false, error: error.message || 'Failed to load parent booking' }
  }
}

/**
 * Cancel a Package BUN as a whole. Multi-visit / Single are rejected by the API.
 * Falls back to group cancel when parent cancel is unavailable.
 */
export const cancelMainBooking = async (
  mainIdOrRef,
  { reason = null, applyPolicy = true, groupBookingId = null } = {},
) => {
  try {
    if (!mainIdOrRef && !groupBookingId) {
      return { success: false, error: 'Missing parent booking id' }
    }
    if (isDemoMode()) {
      if (groupBookingId) {
        return cancelAppointmentsByGroupBookingId(groupBookingId, { reason, applyPolicy })
      }
      return { success: false, error: 'Parent cancel unavailable in demo mode' }
    }
    if (mainIdOrRef) {
      try {
        const res = await api.cancelMainBooking(mainIdOrRef, {
          reason: reason || 'requested_by_customer',
          applyPolicy: applyPolicy !== false,
        })
        return { success: true, ...(res || {}), via: 'main' }
      } catch (mainErr) {
        console.warn(
          'api.cancelMainBooking failed, falling back to group cancel:',
          mainErr?.message || mainErr,
        )
      }
    }
    if (groupBookingId) {
      return cancelAppointmentsByGroupBookingId(groupBookingId, { reason, applyPolicy })
    }
    return { success: false, error: 'Failed to cancel parent booking' }
  } catch (error) {
    console.error('❌ cancelMainBooking failed:', error)
    return { success: false, error: error.message || 'Failed to cancel parent booking' }
  }
}

/**
 * Get appointment by ID
 * @param {string} appointmentId - Appointment ID
 * @returns {Promise<Object>} Appointment or error
 */
export const getAppointmentById = async (appointmentId) => {
  try {
    const data = await api.appointment(appointmentId)
    return {
      success: true,
      data
    }
  } catch (error) {
    console.error('❌ Exception fetching appointment:', error)
    return {
      success: false,
      error: error.message || 'An unexpected error occurred while fetching appointment'
    }
  }
}

/**
 * Preview duration split capacity against backend operating hours.
 */
export const previewDurationSplit = async ({ salonId, offerId = null, days = [], services = [] }) => {
  if (isDemoMode()) {
    return { ok: true, overCapacity: false, message: null, days: [] }
  }
  try {
    const payload = {
      salonId,
      offerId: offerId || null,
      days,
      services,
    }
    const res = await api.durationSplitPreview(payload, salonId)
    return res
  } catch (error) {
    console.error('❌ Exception in previewDurationSplit:', error)
    return {
      ok: false,
      overCapacity: true,
      message: error?.message || 'Failed to check split duration capacity',
      days: [],
    }
  }
}

