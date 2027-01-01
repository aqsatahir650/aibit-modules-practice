import { isDemoMode } from '../utils/demoMode'
import { getSelectedSalonId } from '../utils/salonScope'
import { api } from './apiClient'

function isTruthyFlag(value) {
  return value === true || value === 1 || value === '1' || value === 'true'
}

function isHiddenReview(review) {
  return isTruthyFlag(review?.is_hidden)
}

function isVerifiedReview(review) {
  return isTruthyFlag(review?.is_verified)
}

function attachProfessionals(reviews, professionals = []) {
  const byId = new Map((professionals || []).map((p) => [String(p.id), p]))
  return (reviews || []).map((review) => {
    const pro = review.professionals || byId.get(String(review.professional_id)) || null
    return pro ? { ...review, professionals: pro } : review
  })
}

async function loadReviews() {
  const salonId = getSelectedSalonId() || undefined
  const [reviews, professionals] = await Promise.all([
    api.reviews(salonId),
    api.professionals(salonId, true).catch(() => []),
  ])
  const proList = Array.isArray(professionals) ? professionals : []
  const visible = (Array.isArray(reviews) ? reviews : []).filter((row) => !isHiddenReview(row))
  const withPros = attachProfessionals(visible, proList)

  // Branch-scope (match app): only this salon's reviews. If salon_id is missing,
  // keep the row only when the reviewed pro works at the selected branch.
  if (!salonId) return withPros
  const proIds = new Set(proList.map((p) => String(p.id)).filter(Boolean))
  return withPros.filter((row) => {
    const rowSalon =
      row?.salon_id ?? row?.salonId ?? row?.salon?.id ?? null
    if (rowSalon != null && rowSalon !== '') {
      return String(rowSalon) === String(salonId)
    }
    const proId = row?.professional_id ?? row?.professionals?.id ?? null
    return proId != null && proIds.has(String(proId))
  })
}

/**
 * Fetch all reviews with professional details
 */
export const getReviews = async (limit = 10, offset = 0) => {
  try {
    const all = await loadReviews()
    const page = all.slice(offset, offset + limit)
    return { data: page, error: null, count: all.length }
  } catch (error) {
    console.error('Error fetching reviews:', error)
    return { data: null, error, count: 0 }
  }
}

/**
 * Fetch reviews for a user's specific appointments
 */
export const getReviewsForUserAppointments = async (userId, appointmentIds = []) => {
  if (isDemoMode()) {
    return { data: [], error: null }
  }

  if (!userId || !Array.isArray(appointmentIds) || appointmentIds.length === 0) {
    return { data: [], error: null }
  }

  try {
    const ids = new Set(appointmentIds.map(String))
    const all = await loadReviews()
    const data = all
      .filter((row) => String(row.user_id) === String(userId) && ids.has(String(row.appointment_id)))
      .map((row) => ({
        appointment_id: row.appointment_id,
        professional_id: row.professional_id,
        rating: row.rating,
        review_text: row.review_text,
        created_at: row.created_at,
      }))
    return { data, error: null }
  } catch (error) {
    console.error('Error fetching reviews for appointments:', error)
    return { data: null, error }
  }
}

/**
 * Fetch reviews for a specific professional
 */
export const getReviewsByProfessional = async (professionalId, limit = 10) => {
  try {
    const all = await loadReviews()
    const data = all
      .filter((row) => String(row.professional_id) === String(professionalId))
      .slice(0, limit)
    return { data, error: null }
  } catch (error) {
    console.error('Error fetching reviews by professional:', error)
    return { data: null, error }
  }
}

/**
 * Fetch reviews by a specific user
 */
export const getReviewsByUser = async (userId) => {
  try {
    if (isDemoMode()) {
      return { data: [], error: null }
    }

    const all = await loadReviews()
    const data = all.filter((row) => String(row.user_id) === String(userId))
    return { data, error: null }
  } catch (error) {
    console.error('Error fetching reviews by user:', error)
    return { data: null, error }
  }
}

/**
 * Create a new review
 */
export const createReview = async (reviewData) => {
  try {
    if (isDemoMode()) {
      console.log('🎭 DEMO MODE — review not saved to database')
      return {
        data: { ...reviewData, id: `demo-review-${Date.now()}`, created_at: new Date().toISOString(), _demo: true },
        error: null,
      }
    }

    const data = await api.addReview({
      professionalId: reviewData.professionalId || reviewData.professional_id,
      appointmentId: reviewData.appointmentId || reviewData.appointment_id,
      salonId: reviewData.salonId || reviewData.salon_id || getSelectedSalonId() || undefined,
      rating: reviewData.rating,
      reviewText: reviewData.reviewText || reviewData.review_text,
      reviewerName: reviewData.reviewerName || reviewData.reviewer_name,
      reviewerAvatar: reviewData.reviewerAvatar || reviewData.reviewer_avatar || undefined,
    })
    return { data, error: null }
  } catch (error) {
    console.error('Error creating review:', error)
    return { data: null, error }
  }
}

/**
 * Update a review — customers have no update endpoint.
 */
export const updateReview = async () => {
  return { data: null, error: new Error('Review updates are not available') }
}

/**
 * Delete a review — customers have no delete endpoint.
 */
export const deleteReview = async () => {
  return { error: new Error('Review deletes are not available') }
}

/**
 * Check if user has reviewed a specific appointment (any professional)
 */
export const hasUserReviewedAppointment = async (userId, appointmentId) => {
  try {
    if (isDemoMode()) {
      return { hasReviewed: false, error: null }
    }

    const { data, error } = await getReviewsForUserAppointments(userId, [appointmentId])
    if (error) throw error
    return { hasReviewed: Array.isArray(data) && data.length > 0, error: null }
  } catch (error) {
    console.error('Error checking review status:', error)
    return { hasReviewed: false, error }
  }
}

/**
 * Check if user already reviewed a specific professional for an appointment
 */
export const hasUserReviewedProfessionalForAppointment = async (
  userId,
  appointmentId,
  professionalId
) => {
  try {
    if (isDemoMode()) {
      return { hasReviewed: false, error: null }
    }

    if (!userId || !appointmentId || !professionalId) {
      return { hasReviewed: false, error: null }
    }

    const { data, error } = await getReviewsForUserAppointments(userId, [appointmentId])
    if (error) throw error
    const hasReviewed = (data || []).some(
      (row) => String(row.professional_id) === String(professionalId)
    )
    return { hasReviewed, error: null }
  } catch (error) {
    console.error('Error checking professional review status:', error)
    return { hasReviewed: false, error }
  }
}

/**
 * Server persists ratings on review create. No customer write endpoint.
 */
export const recomputeAndPersistProfessionalRating = async () => {}

/**
 * Get average rating for a professional
 * Only counts verified reviews (matches FreshaApp pattern)
 */
export const getProfessionalAverageRating = async (professionalId) => {
  try {
    const map = await batchGetProfessionalRatings([professionalId])
    const rating = map[professionalId] || { average: 0, count: 0 }
    return { ...rating, error: null }
  } catch (error) {
    console.error('Error calculating average rating:', error)
    return { average: 0, count: 0, error }
  }
}

/**
 * PERFORMANCE OPTIMIZATION: Batch calculate ratings for all professionals
 * @param {Array<string>} professionalIds
 * @returns {Promise<Object>} Map of professionalId -> { average, count }
 */
export const batchGetProfessionalRatings = async (professionalIds = []) => {
  try {
    if (!professionalIds || professionalIds.length === 0) {
      return {}
    }

    const wanted = new Set(professionalIds.map(String))
    const all = await loadReviews()
    const ratingsMap = {}

    professionalIds.forEach((id) => {
      ratingsMap[id] = { average: 0, count: 0 }
    })

    const reviewsByProfessional = {}
    all.forEach((review) => {
      const profId = review.professional_id
      if (!wanted.has(String(profId)) || !isVerifiedReview(review)) return
      if (!reviewsByProfessional[profId]) reviewsByProfessional[profId] = []
      reviewsByProfessional[profId].push(review.rating)
    })

    Object.keys(reviewsByProfessional).forEach((profId) => {
      const ratings = reviewsByProfessional[profId]
      const total = ratings.reduce((sum, rating) => sum + (Number(rating) || 0), 0)
      const average = total / ratings.length
      ratingsMap[profId] = {
        average: parseFloat(average.toFixed(1)),
        count: ratings.length,
      }
    })

    return ratingsMap
  } catch (error) {
    console.error('Error batch calculating professional ratings:', error)
    return {}
  }
}
