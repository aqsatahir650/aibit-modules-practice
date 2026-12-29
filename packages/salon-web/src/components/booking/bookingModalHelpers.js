import { parseServiceDuration } from '../Dashboard/dashboardUtils'

export const toIsoDateKey = (value) => {
  if (!value) return null
  const raw = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10)
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return null
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export const shiftIsoDate = (iso, days) => {
  const key = toIsoDateKey(iso)
  if (!key) return null
  const [y, m, d] = key.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + days)
  return toIsoDateKey(dt)
}

export const getTodayIso = () => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export const serviceDayNumber = (service) => Number(service?.day_number) || 1

export const resolveBookingProfessionalId = (service) => {
  // Explicit customer pick always wins over a prior auto-assign.
  const explicit =
    (service?.professional?.id && service.professional.id !== 'any'
      ? service.professional.id
      : null) ||
    (service?.selectedProfessional?.id && service.selectedProfessional.id !== 'any'
      ? service.selectedProfessional.id
      : null) ||
    (service?.professional_id && service.professional_id !== 'any'
      ? service.professional_id
      : null)
  if (explicit) return explicit

  const candidates = [
    service?.assignedProfessional?.id,
    service?.finalizedProfessional?.id,
  ]
  const id = candidates.find((value) => value && value !== 'any')
  return id || null
}

export const resolveBookingProfessionalName = (service) => {
  if (
    service?.allowAnyProfessional === true ||
    service?.professional?.id === 'any' ||
    service?.selectedProfessional?.id === 'any'
  ) {
    // Still show the resolved auto-assign name when one exists
    const auto = [
      service?.assignedProfessional,
      service?.finalizedProfessional,
    ].find((pro) => pro?.id && pro.id !== 'any')
    if (auto?.name) return auto.name
    return 'Any Professional'
  }
  const real = [
    service?.professional,
    service?.selectedProfessional,
    service?.assignedProfessional,
    service?.finalizedProfessional,
  ].find((pro) => pro?.id && pro.id !== 'any')
  if (real?.name) return real.name
  return 'Professional'
}

export const serviceWantsAnyProfessional = (service, bookingSpecialistId) => {
  if (
    service?.allowAnyProfessional === true ||
    service?.professional?.id === 'any' ||
    service?.selectedProfessional?.id === 'any'
  ) {
    return true
  }
  const pid = resolveBookingProfessionalId(service)
  if (pid) return false
  if (bookingSpecialistId && bookingSpecialistId !== 'any') {
    return false
  }
  return true
}

export const parseDurationMinutes = (service) => {
  if (typeof service?.duration_minutes === 'number' && service.duration_minutes > 0) {
    return Math.floor(service.duration_minutes)
  }
  const text = String(service?.duration || '')
  let minutes = 0
  const hrMatch = text.match(/(\d+(?:[.,]\d+)?)\s*hr/i)
  const minMatch = text.match(/(\d+)\s*min/i)
  if (hrMatch) minutes += Math.round(parseFloat(hrMatch[1].replace(',', '.')) * 60)
  if (minMatch) minutes += parseInt(minMatch[1], 10)
  if (!hrMatch && !minMatch) {
    const parsed = parseServiceDuration(text)
    if (parsed) minutes = parsed
  }
  return minutes > 0 ? minutes : 60
}

/** Day N (1-based) must be after Day N-1 — and not before today or offer start date. */
export const getDealSequenceMinDate = (daySelections, activeDay, deal = null) => {
  const offerStart = deal?.starts_at ? toIsoDateKey(deal.starts_at) : null
  const today = getTodayIso()
  let min = offerStart && offerStart > today ? offerStart : today
  const prev = daySelections?.[activeDay - 2]?.date
  const afterPrev = prev ? shiftIsoDate(prev, 1) : null
  if (afterPrev && afterPrev > min) min = afterPrev
  return min
}

export const getDealSequenceMaxDate = (daySelections, activeDay) => {
  const next = daySelections?.[activeDay]?.date
  return next ? shiftIsoDate(next, -1) : null
}

export const clearInvalidLaterDealDays = (selections, dayIndex, newDateIso) => {
  const next = [...(selections || [])]
  const newKey = toIsoDateKey(newDateIso)
  if (!newKey) return next
  for (let i = dayIndex + 1; i < next.length; i++) {
    const laterKey = toIsoDateKey(next[i]?.date)
    if (laterKey && laterKey <= newKey) {
      next[i] = { date: '', time: null }
    }
  }
  return next
}
