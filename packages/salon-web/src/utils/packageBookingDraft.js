const STORAGE_PREFIX = 'packageBookingPros:'

function storageKey(offerId) {
  if (offerId == null || offerId === '') return null
  return `${STORAGE_PREFIX}${String(offerId)}`
}

function normalizeUserId(userId) {
  if (userId == null || userId === '') return null
  return String(userId)
}

function ownerMatches(savedOwnerId, currentUserId) {
  const saved = normalizeUserId(savedOwnerId)
  const current = normalizeUserId(currentUserId)
  // Legacy drafts (no owner) are treated as stale once anyone is signed in.
  if (!saved) return !current
  return saved === current
}

/**
 * Snapshot per-service professional picks so reopening the same package
 * restores them instead of resetting everything to Any.
 * Scoped to the current user so a deleted/recreated account cannot revive them.
 */
export function savePackageProfessionalDraft(offerId, services = [], userId = null) {
  const key = storageKey(offerId)
  if (!key) return
  try {
    const rows = (Array.isArray(services) ? services : []).map((service, index) => ({
      id: service?.id ?? null,
      day_number: service?.day_number ?? 1,
      index,
      professional: service?.professional || null,
      selectedProfessional: service?.selectedProfessional || service?.professional || null,
      professional_id: service?.professional_id ?? null,
      allowAnyProfessional: service?.allowAnyProfessional === true,
      allowedProfessionalIds: Array.isArray(service?.allowedProfessionalIds)
        ? service.allowedProfessionalIds
        : undefined,
    }))
    sessionStorage.setItem(
      key,
      JSON.stringify({
        userId: normalizeUserId(userId),
        savedAt: Date.now(),
        rows,
      })
    )
  } catch (_) {
    // no-op (private mode / quota)
  }
}

export function loadPackageProfessionalDraft(offerId, userId = null) {
  const key = storageKey(offerId)
  if (!key) return null
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)

    // Legacy: bare array without owner — drop so first open after auth is clean.
    if (Array.isArray(parsed)) {
      sessionStorage.removeItem(key)
      return null
    }

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.rows)) {
      sessionStorage.removeItem(key)
      return null
    }

    if (!ownerMatches(parsed.userId, userId)) {
      sessionStorage.removeItem(key)
      return null
    }

    return parsed.rows
  } catch (_) {
    return null
  }
}

export function clearPackageProfessionalDraft(offerId) {
  const key = storageKey(offerId)
  if (!key) return
  try {
    sessionStorage.removeItem(key)
  } catch (_) {
    // no-op
  }
}

/** Remove every package professional draft in this tab. */
export function clearAllPackageProfessionalDrafts() {
  try {
    const keys = []
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i)
      if (key && key.startsWith(STORAGE_PREFIX)) keys.push(key)
    }
    keys.forEach((key) => sessionStorage.removeItem(key))
  } catch (_) {
    // no-op
  }
}

/** Apply a saved draft onto freshly built offer services (match by id + day + order). */
export function applyPackageProfessionalDraft(services, draftRows) {
  if (!Array.isArray(services) || !services.length) return services
  if (!Array.isArray(draftRows) || !draftRows.length) return services

  const used = new Set()
  return services.map((service, index) => {
    let match =
      draftRows.find((row, rowIndex) => {
        if (used.has(rowIndex)) return false
        return (
          String(row?.id) === String(service?.id) &&
          Number(row?.day_number || 1) === Number(service?.day_number || 1) &&
          Number(row?.index) === index
        )
      }) || null

    if (!match) {
      match =
        draftRows.find((row, rowIndex) => {
          if (used.has(rowIndex)) return false
          return (
            String(row?.id) === String(service?.id) &&
            Number(row?.day_number || 1) === Number(service?.day_number || 1)
          )
        }) || null
    }

    if (!match?.professional?.id && !match?.selectedProfessional?.id) {
      return service
    }

    const rowIndex = draftRows.indexOf(match)
    if (rowIndex >= 0) used.add(rowIndex)

    const pro = match.professional || match.selectedProfessional
    return {
      ...service,
      professional: pro,
      selectedProfessional: match.selectedProfessional || pro,
      professional_id: match.professional_id ?? (pro?.id === 'any' ? null : pro?.id || null),
      allowAnyProfessional:
        match.allowAnyProfessional === true || pro?.id === 'any',
      allowedProfessionalIds: match.allowedProfessionalIds,
      assignedProfessional: null,
      finalizedProfessional: null,
      autoAssignedProfessionalId: null,
    }
  })
}
