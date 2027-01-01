/**
 * Persist in-progress booking across full-page OAuth redirects (Google/Facebook).
 * Email/password login keeps React state in memory; OAuth remounts the app.
 * Drafts are scoped to the signed-in user so a deleted/recreated account cannot revive them.
 */

export const PENDING_BOOKING_DRAFT_KEY = 'pendingBookingDraft'

function normalizeUserId(userId) {
  if (userId == null || userId === '') return null
  return String(userId)
}

/**
 * @param {string|null} savedOwnerId
 * @param {string|null} currentUserId
 * @param {{ allowGuestAuthHandoff?: boolean }} [opts]
 *   allowGuestAuthHandoff: guest started booking then signed in (OAuth / login modal).
 */
function ownerMatches(savedOwnerId, currentUserId, { allowGuestAuthHandoff = false } = {}) {
  const saved = normalizeUserId(savedOwnerId)
  const current = normalizeUserId(currentUserId)
  if (saved && current) return saved === current
  if (saved && !current) return false
  if (!saved && current) return allowGuestAuthHandoff === true
  return true
}

export function savePendingBookingDraft(draft) {
  try {
    if (!draft) return
    const hasServices = Array.isArray(draft.bookingData?.services) && draft.bookingData.services.length > 0
    if (!draft.showServiceBooking && !draft.showTeamBooking && !hasServices) {
      return
    }

    // Also snapshot the Services-page selection UI so professional checkmarks survive OAuth.
    let servicesBookingSummary = draft.servicesBookingSummary || null
    if (!servicesBookingSummary) {
      try {
        const raw = localStorage.getItem('servicesBookingSummary')
        if (raw) servicesBookingSummary = JSON.parse(raw)
      } catch (_) {
        /* ignore */
      }
    }
    if (!servicesBookingSummary && hasServices) {
      servicesBookingSummary = draft.bookingData.services.map((service) => {
        const professional =
          service.professional || service.selectedProfessional || null
        return {
          service: {
            id: service.id,
            name: service.name,
            price: service.price,
            duration: service.duration,
            description: service.description,
            category_id: service.category_id,
            category: service.category || null,
          },
          professional: professional
            ? {
                id: professional.id,
                name: professional.name,
                image: professional.image,
                image_url: professional.image_url,
                role: professional.role,
                specialty: professional.specialty,
                rating: professional.rating,
              }
            : null,
          category: service.category
            ? { id: service.category.id, name: service.category.name }
            : service.category_id
            ? { id: service.category_id, name: service.categoryName || null }
            : null,
        }
      }).filter((item) => item.service?.id && item.professional?.id)
    }

    const returnPath =
      draft.returnPath ||
      (typeof window !== 'undefined'
        ? window.location.pathname + window.location.search
        : '/')

    const userId = normalizeUserId(draft.userId)
    localStorage.setItem(
      PENDING_BOOKING_DRAFT_KEY,
      JSON.stringify({
        ...draft,
        userId,
        // Guest drafts may hand off once after login/OAuth. Signed-in drafts are user-bound.
        awaitingAuth: !userId,
        returnPath,
        servicesBookingSummary,
        savedAt: Date.now(),
      })
    )
  } catch (error) {
    console.warn('Failed to save pending booking draft', error)
  }
}

export function loadPendingBookingDraft(
  maxAgeMs = 2 * 60 * 60 * 1000,
  currentUserId = null,
  { allowGuestAuthHandoff = false } = {}
) {
  try {
    const raw = localStorage.getItem(PENDING_BOOKING_DRAFT_KEY)
    if (!raw) return null
    const draft = JSON.parse(raw)
    if (!draft || typeof draft !== 'object') {
      clearPendingBookingDraft()
      return null
    }
    if (draft.savedAt && Date.now() - draft.savedAt > maxAgeMs) {
      clearPendingBookingDraft()
      return null
    }

    const handoff =
      allowGuestAuthHandoff && draft.awaitingAuth === true && !normalizeUserId(draft.userId)

    if (!ownerMatches(draft.userId, currentUserId, { allowGuestAuthHandoff: handoff })) {
      // Keep a guest awaitingAuth draft while still logged out (login modal open).
      if (
        draft.awaitingAuth === true &&
        !normalizeUserId(draft.userId) &&
        !normalizeUserId(currentUserId)
      ) {
        return draft
      }
      // Drop legacy unscoped drafts for signed-in users so old selections cannot revive.
      clearPendingBookingDraft()
      return null
    }
    return draft
  } catch (error) {
    console.warn('Failed to load pending booking draft', error)
    clearPendingBookingDraft()
    return null
  }
}

export function clearPendingBookingDraft() {
  try {
    localStorage.removeItem(PENDING_BOOKING_DRAFT_KEY)
  } catch (_) {
    /* ignore */
  }
}
