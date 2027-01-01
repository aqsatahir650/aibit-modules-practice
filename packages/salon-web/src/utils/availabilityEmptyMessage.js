/**
 * Map backend availability diagnostics → Date & Time empty-state copy.
 * Trust diagnostics when present; do not invent conflict math.
 */

const padTime = (value) => {
  const raw = String(value || '').trim()
  if (!raw) return ''
  const hm = raw.slice(0, 5)
  const [h, m] = hm.split(':').map((n) => Number(n))
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hm
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** HH:MM or HH:MM:SS → "4:30 PM" */
export function formatAvailabilityClock(value) {
  const hm = padTime(value)
  if (!hm) return ''
  const [hRaw, mRaw] = hm.split(':').map((n) => Number(n))
  if (!Number.isFinite(hRaw) || !Number.isFinite(mRaw)) return hm
  const period = hRaw >= 12 ? 'PM' : 'AM'
  const h12 = hRaw % 12 || 12
  return `${h12}:${String(mRaw).padStart(2, '0')} ${period}`
}

export function formatMinutesLabel(minutes) {
  const n = Math.max(0, Math.round(Number(minutes) || 0))
  if (n <= 0) return '0 minutes'
  if (n < 60) return `${n} minute${n === 1 ? '' : 's'}`
  const h = Math.floor(n / 60)
  const m = n % 60
  if (m === 0) return `${h} hour${h === 1 ? '' : 's'}`
  return `${h} hour${h === 1 ? '' : 's'} ${m} minute${m === 1 ? '' : 's'}`
}

const busyRangeLabel = (busy) => {
  if (!busy?.start || !busy?.end) return ''
  return ` (${formatAvailabilityClock(busy.start)}–${formatAvailabilityClock(busy.end)})`
}

const selectedProName = (diagnostics, fallbackName) => {
  const selectedId = diagnostics?.selectedProfessionalId
  const rows = Array.isArray(diagnostics?.professionals) ? diagnostics.professionals : []
  const match = selectedId
    ? rows.find((p) => String(p.professionalId) === String(selectedId))
    : rows[0]
  return (
    match?.professionalName ||
    fallbackName ||
    'this professional'
  )
}

/**
 * @returns {{
 *   title: string,
 *   lines: string[],
 *   maxSelectedMinutes: number|null,
 *   maxAlternativeMinutes: number|null,
 *   suggestChangeProfessional: boolean,
 *   bestAlternative: object|null,
 *   emptyReason: string|null,
 * }}
 */
export function buildAvailabilityEmptyMessage(diagnostics, options = {}) {
  const summary = diagnostics?.summary || null
  const emptyReason = String(summary?.emptyReason || diagnostics?.professionals?.[0]?.emptyReason || '')
    .toUpperCase()
  const hints = summary?.hints || {}
  const bestAlternative = summary?.bestAlternative || null
  const requested = Number(diagnostics?.requestedDurationMinutes) || Number(options.requestedDurationMinutes) || 0
  const proName = selectedProName(diagnostics, options.professionalName)
  const maxSelected =
    hints.withSelectedProfessionalMaxMinutes != null
      ? Number(hints.withSelectedProfessionalMaxMinutes)
      : summary?.selectedProfessionalMaxBookableMinutes != null
        ? Number(summary.selectedProfessionalMaxBookableMinutes)
        : null
  const maxAlt =
    bestAlternative?.maxBookableAfterUserBusyMinutes != null
      ? Number(bestAlternative.maxBookableAfterUserBusyMinutes)
      : bestAlternative?.maxBookableMinutes != null
        ? Number(bestAlternative.maxBookableMinutes)
        : hints.withSalonCloseMaxMinutes != null
          ? Number(hints.withSalonCloseMaxMinutes)
          : null
  const suggestChangeProfessional = Boolean(
    hints.suggestChangeProfessional && bestAlternative?.professionalId,
  )

  const base = {
    title: 'No slots available on this date',
    lines: ['Please try selecting another date'],
    maxSelectedMinutes: Number.isFinite(maxSelected) ? maxSelected : null,
    maxAlternativeMinutes: Number.isFinite(maxAlt) ? maxAlt : null,
    suggestChangeProfessional,
    bestAlternative,
    emptyReason: emptyReason || null,
  }

  if (!diagnostics || !emptyReason || emptyReason === 'NONE') {
    return base
  }

  if (emptyReason === 'SALON_CLOSED') {
    return {
      ...base,
      title: 'Salon closed',
      lines: ['This salon is closed on the selected date. Please choose another date.'],
    }
  }

  if (emptyReason === 'PRO_OFF' || emptyReason === 'PRO_INACTIVE') {
    return {
      ...base,
      title: 'Professional unavailable',
      lines: [`${proName} is not available on this date. Try another professional or date.`],
    }
  }

  if (emptyReason === 'FULLY_BOOKED') {
    return {
      ...base,
      title: 'Fully booked',
      lines: [`No free time left with ${proName} on this date.`],
    }
  }

  if (emptyReason === 'DURATION_EXCEEDS_SHIFT') {
    return {
      ...base,
      title: 'Service too long',
      lines: [
        `This service is longer than ${proName}'s working hours on this date.`,
        maxSelected != null && maxSelected > 0
          ? `You can book a service up to about ${formatMinutesLabel(maxSelected)} with ${proName}.`
          : 'Choose a shorter service or another date.',
      ].filter(Boolean),
    }
  }

  if (emptyReason === 'LEAD_TIME') {
    return {
      ...base,
      title: 'Too late for today',
      lines: ['It’s too late to book the remaining times today. Please choose a later date.'],
    }
  }

  // USER_OVERLAP_ONLY = customer's own busy block is the blocker.
  // INSUFFICIENT_REMAINING_DURATION = free window too short (shift/lead/pro busy) —
  // do NOT claim that the customer already has an appointment.
  if (emptyReason === 'USER_OVERLAP_ONLY') {
    const busyLabel = busyRangeLabel(summary?.blockingUserBusy)
    const lines = [`You already have an appointment${busyLabel} on this day.`]
    if (maxSelected != null && requested > 0) {
      lines.push(
        `With ${proName}, only about ${formatMinutesLabel(maxSelected)} remain after that visit — too short for this ${requested}-minute service.`,
      )
    } else if (maxSelected != null) {
      lines.push(
        `With ${proName}, only about ${formatMinutesLabel(maxSelected)} remain after that visit.`,
      )
    }
    if (suggestChangeProfessional && bestAlternative) {
      const altName = bestAlternative.professionalName || 'another professional'
      const altMax = maxAlt != null ? formatMinutesLabel(maxAlt) : null
      lines.push(
        altMax
          ? `Switch to ${altName} for up to about ${altMax} after your existing visit.`
          : `Switch to ${altName} for a longer window after your existing visit.`,
      )
    }
    if (maxSelected != null && maxSelected > 0) {
      lines.push(
        `Or pick a shorter service (≤ ${formatMinutesLabel(maxSelected)}), or choose another date.`,
      )
    } else {
      lines.push('Please choose another date or a shorter service.')
    }
    return {
      ...base,
      title: 'Not enough free time',
      lines,
    }
  }

  if (emptyReason === 'INSUFFICIENT_REMAINING_DURATION') {
    const lines = [`There isn’t enough free time with ${proName} on this day.`]
    if (maxSelected != null && requested > 0) {
      lines.push(
        `Only about ${formatMinutesLabel(maxSelected)} remain — too short for this ${requested}-minute service.`,
      )
    } else if (maxSelected != null) {
      lines.push(`Only about ${formatMinutesLabel(maxSelected)} remain on this day.`)
    }
    if (suggestChangeProfessional && bestAlternative) {
      const altName = bestAlternative.professionalName || 'another professional'
      const altMax = maxAlt != null ? formatMinutesLabel(maxAlt) : null
      lines.push(
        altMax
          ? `Switch to ${altName} for up to about ${altMax}.`
          : `Switch to ${altName} for a longer window.`,
      )
    }
    if (maxSelected != null && maxSelected > 0) {
      lines.push(
        `Pick a shorter service (≤ ${formatMinutesLabel(maxSelected)}), another date, or another professional.`,
      )
    } else {
      lines.push('Please choose another date, a shorter service, or another professional.')
    }
    return {
      ...base,
      title: 'Not enough free time',
      lines,
    }
  }

  return base
}
