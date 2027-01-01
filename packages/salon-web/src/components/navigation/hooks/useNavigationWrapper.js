import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '../../../hooks/useAuth'
import { useSalon } from '../../../contexts/SalonContext'
import { useCurrency } from '../../../contexts/CurrencyContext'


import { getCategories } from '../../../services/categoryService'
import { getServices } from '../../../services/serviceService'
import { getProfessionals, clearProfessionalsCache, isServiceExcludedForProfessional, filterProfessionalsForService } from '../../../services/professionalService'
import { getSalon } from '../../../services/salonService'
import { getReviews, createReview, hasUserReviewedProfessionalForAppointment, recomputeAndPersistProfessionalRating, getReviewsByUser, getReviewsForUserAppointments } from '../../../services/reviewService'
import { createAppointment, createMultiDayAppointments, getUserAppointments, getAvailableTimeSlots, findBestAvailableProfessional, cancelAppointment, cancelAppointmentsByGroupBookingId, cancelMainBooking, closeAppointmentForReschedule, updateAppointmentStatus, updateAppointmentPayment } from '../../../services/appointmentService'
import { getMainId, getMainReferenceId, getMainBookingType } from '../../../utils/mainBookingDisplay'
import { sendNotification, NOTIFICATION_TYPES, getNotifications, markNotificationAsRead, getUnreadNotificationCount, appendAdminCancellationReason } from '../../../services/notificationService'
import { openNotificationDestination } from '../../../utils/notificationNavigation'
import {
  readBookingCart,
  buildCartItem,
  findCategoryForService,
  mergeCartItems,
  cartToBookingServices,
  resolveCartSpecialist,
  dispatchRestoreBookingCart,
  BOOKING_CART_STORAGE_KEY,
  hydrateBookingCart,
  liveProfessionalForCart,
  hydrateBookingServices,
} from '../../../utils/bookingCartUtils'
import { transformCategoriesWithServices, transformProfessionals, transformSalon, transformReviews, transformService } from '../../../services/dataTransformer'
import { belongsToSalon, getSelectedSalonId } from '../../../utils/salonScope'
import {
  findUnavailableBookingItems,
  hydrateBookingServicesFromCatalog,
  BOOKING_QUOTE_UNAVAILABLE_TITLE,
} from '../../../utils/bookingQuote'
import { evaluateDurationOverflow, parseServiceDurationMinutes } from '../../../utils/openHoursOverflow'
import { distributeServicesForMultiDay } from '../../../utils/multiDayServices'
import { getAllServices, convertAppointmentToBooking, formatDateForDisplay, formatTimeForDisplay, formatTimeFromDB, calculateBookingTotal, calculateBookingDuration, getPaymentStatus, isAppointmentExpired, isAppointmentAtLeastOneHourAway, getBookingProfessionalDisplay, getBookingProfessionalsForReview, getDealProfessionalsForReview, getDealReviewKey, areAllPackageVisitsCompleted, parseServiceDuration, calculateServiceTimeRange, parseAppointmentDateTime, formatRelativeTime, buildNotificationFromBooking, getDealRescheduleDateConstraints, getGroupBookingId, findDealSiblingBookings, getDealPrimaryBooking, resolvePackageDealForReschedule, isOfferDealBooking, normalizeRescheduleClosedBookings, extractBookingDayNumber, findPackageRescheduleAllBlocker, getPackageRescheduleAllBlockMessage, sortPackageDaysForPolicy } from '../../Dashboard/dashboardUtils'
import {
  normalizeRescheduleGroupAppointment,
  stripServiceScheduleTimes,
} from '../../../utils/rescheduleSlotRules'
import { formatPrice } from '../../../utils/currencyUtils'
import { api, eventsUrl, getApiTokens, subscribeCatalogEvents } from '../../../services/apiClient'
import { getWebAuthState } from '../../../services/authService'
import FavoriteServiceModal from '../../FavoriteServiceModal'
import FavoriteProfessionalModal from '../../FavoriteProfessionalModal'
import { DEMO_USER_ID, isDemoMode } from '../../../utils/demoMode'
import {
  savePendingBookingDraft,
  loadPendingBookingDraft,
  clearPendingBookingDraft,
} from '../../../utils/pendingBookingDraft'
import {
  SCHEDULING_MODE_PER_SERVICE,
  SCHEDULING_MODE_CONTINUOUS,
  canUsePerServiceScheduling,
  applyScheduleToServices,
  earliestSelectionStart,
  serviceScheduleKey,
  shouldRescheduleInPerServiceMode,
} from '../../../utils/serviceScheduling'
import { buildOfferPolicyFields, getOfferPolicyFlags } from '../../../utils/offerPackagePolicy'
import {
  createPaymentHoldFromPending,
  confirmPaymentHold,
  releasePaymentHold,
} from '../../../utils/paymentHoldUtils'
import { usePolicyPreviews } from '../../../utils/usePolicyPreviews'
import {
  feeInfoFromPreview,
  fetchCancelGroupPreview,
} from '../../../utils/cancelPolicy'
import { resolveCollectionMode } from '../../../utils/visitShareAmount'

import { useNavigationNotifications } from './useNavigationNotifications'

function useNavigationWrapper(props) {
  const {
  user,
  appointments,
  favorites,
  specialists,
  categories,
  services,
  toggleFavorite,
  scrollToServices,
  setAuthMode,
  setShowAuth,
  bookings,
  setBookings,
  setAppointments,
  setBookingData,
  setShowServiceBooking,
  setServiceBookingStep,
  favoriteServicesWithAssociations,
  favoriteProfessionalsWithAssociations,
  setFavoriteServicesWithAssociations,
  setFavoriteProfessionalsWithAssociations,
  favoriteAppointments,
  setFavoriteAppointments,
  cancellationPolicy,
  reschedulePolicy,
  openRescheduleFeePayment,
  openOutstandingFeesPayment,
  openServiceBookingWithServices,
  rescheduleGroupBookingId,
  setRescheduleGroupBookingId,
  pendingPackageReschedule,
  setPendingPackageReschedule,
  pendingPackageRescheduleRef,
  pendingRescheduleCompletionRef,
  setPendingRescheduleCompletion,
  } = props

  const { currency } = useCurrency()
  const { profile } = useAuth()
  const { salonId, salonReady } = useSalon()
  const salonIdRef = useRef(salonId)
  const allServicesList = services && services.length > 0 ? services : getAllServices(categories || [])

  const favoriteServices = React.useMemo(() => {
    const list = Array.isArray(favoriteServicesWithAssociations) ? [...favoriteServicesWithAssociations] : []
    const existingIds = new Set(list.map(s => String(s.id || s.service_id)))
    const favIds = (favorites?.services || []).map(id => String(id))

    for (const favId of favIds) {
      if (!existingIds.has(favId)) {
        const found = allServicesList.find(s => String(s.id) === favId)
        if (found) {
          list.push({
            ...found,
            id: String(found.id),
            service_id: String(found.id),
            name: found.name || 'Service',
            price_from: found.price_from ?? found.price ?? 0,
            duration_minutes: found.duration_minutes ?? found.duration ?? 60,
            is_active: found.is_active ?? 1,
            isDeactivated: Boolean(found.isDeactivated || found.is_active === 0 || found.is_active === false),
            associatedProfessional: null,
            associatedProfessionalDeactivated: false,
          })
          existingIds.add(favId)
        }
      }
    }
    return list.filter(item => favIds.includes(String(item.id || item.service_id)))
  }, [favoriteServicesWithAssociations, favorites?.services, allServicesList])

  const favoriteSpecialists = React.useMemo(() => {
    const list = Array.isArray(favoriteProfessionalsWithAssociations) ? [...favoriteProfessionalsWithAssociations] : []
    const existingIds = new Set(list.map(p => String(p.id || p.professional_id)))
    const favIds = (favorites?.specialists || []).map(id => String(id))

    for (const favId of favIds) {
      if (!existingIds.has(favId)) {
        const found = (specialists || []).find(s => String(s.id) === favId)
        if (found) {
          list.push({
            ...found,
            id: String(found.id),
            professional_id: String(found.id),
            name: found.name || 'Professional',
            role: found.role || found.specialty || '',
            specialty: found.specialty || found.role || '',
            image: found.image || found.image_url || null,
            image_url: found.image_url || found.image || null,
            rating: found.rating ?? 0,
            reviewCount: found.reviewCount ?? found.review_count ?? 0,
            is_active: found.is_active ?? 1,
            isDeactivated: Boolean(found.isDeactivated || found.is_active === 0 || found.is_active === false),
            associatedServices: [],
          })
          existingIds.add(favId)
        }
      }
    }
    return list.filter(item => favIds.includes(String(item.id || item.professional_id)))
  }, [favoriteProfessionalsWithAssociations, favorites?.specialists, specialists])
  const [favoriteTab, setFavoriteTab] = useState('services')
  const [selectedFavoriteSpecialist, setSelectedFavoriteSpecialist] = useState(null)
  const [showFavoriteModal, setShowFavoriteModal] = useState(false)
  const [bookingFilter, setBookingFilter] = useState('upcoming')
  const [refreshingAppointments, setRefreshingAppointments] = useState(false)
  const [collapsedBookings, setCollapsedBookings] = useState({})
  const [showReviewForBooking, setShowReviewForBooking] = useState({})
  // reviewData: { [bookingId]: { [professionalId]: { rating, comment } } }
  const [reviewData, setReviewData] = useState({})
  const [activeReviewTab, setActiveReviewTab] = useState({})
  const [packageReviewDays, setPackageReviewDays] = useState({})
  const [submittingReviewBookingId, setSubmittingReviewBookingId] = useState(null)
  const [cancellingBookingId, setCancellingBookingId] = useState(null)
  const [showRescheduleModal, setShowRescheduleModal] = useState(false)
  const [rescheduleStep, setRescheduleStep] = useState(1) // Step 1 = Date/Time, Step 2 = Review
  const [selectedBooking, setSelectedBooking] = useState(null)
  const [rescheduleBookingOverride, setRescheduleBookingOverride] = useState(null)
  const [rescheduleProfessionalIds, setRescheduleProfessionalIds] = useState([])
  const [rescheduleBookingData, setRescheduleBookingData] = useState({
    specialist: null,
    services: [],
    date: '',
    time: null,
    paymentMethod: null,
    discount: 0,
    discountCode: ''
  })

  const hydrateRescheduleServices = (services = [], sourceBooking = null) =>
    services.map((s) => {
      const dataPros = sourceBooking?.professionalData?.professionals || []
      const matchFromData = dataPros.find(
        (p) =>
          p &&
          (String(p.id) === String(s.professional_id) || String(p.id) === String(s.professional?.id))
      )
      const professional =
        (s.professional && s.professional.id ? s.professional : null) ||
        specialists.find((sp) => String(sp.id) === String(s.professional_id)) ||
        (matchFromData
          ? specialists.find((sp) => String(sp.id) === String(matchFromData.id)) || matchFromData
          : null)
      let categoryId = s.category_id || s.category?.id || null
      if (!categoryId) {
        const cat = categories.find((c) =>
          c.services?.some((cs) => String(cs.id) === String(s.id))
        )
        categoryId = cat?.id || null
      }
      return {
        ...s,
        professional,
        selectedProfessional: s.selectedProfessional || professional,
        professional_id: s.professional_id || professional?.id || null,
        category_id: categoryId,
      }
    })
  const [alert, setAlert] = useState({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null, loading: false, loadingText: '' })

  const getRescheduleCountFromNotes = (bookingOrNotes) => {
    const notes =
      typeof bookingOrNotes === 'string'
        ? bookingOrNotes
        : bookingOrNotes?.notes || bookingOrNotes?.originalData?.notes || ''
    const match = String(notes || '').match(/\[RESCHEDULE_COUNT:(\d+)\]/)
    if (!match) return 0
    const n = parseInt(match[1], 10)
    return Number.isNaN(n) ? 0 : n
  }

  // Calculate bookings from appointments (needed for notifications)
  // Note: This uses appointments and bookings props, so it must be after state declarations
  // Using useMemo to recalculate when appointments or bookings change
  const allBookings = React.useMemo(() => {
    const merged = [
      ...(appointments || []).map(convertAppointmentToBooking),
      ...(bookings || []).filter(b => {
        return !appointments?.some(apt => apt.id === b.id)
      })
    ]
    const scoped = !salonId ? merged : merged.filter((b) => belongsToSalon(b, salonId))
    return normalizeRescheduleClosedBookings(scoped)
  }, [appointments, bookings, salonId])

  const policyPreviewItems = React.useMemo(
    () =>
      allBookings.filter(
        (b) =>
          b?.id &&
          (b.status === 'upcoming' || b.status === 'confirmed' || b.status === 'pending'),
      ),
    [allBookings],
  )
  const {
    canCancel: canCancelAppointment,
    canReschedule: canRescheduleAppointment,
    getCancelBlockReason,
    getRescheduleBlockReason,
    cancellationFeeInfo: getCancellationFeeInfo,
    rescheduleFeeInfo: getRescheduleFeeInfo,
    refreshPreview,
  } = usePolicyPreviews(policyPreviewItems, (b) => b?.id, currency)

  const handleRescheduleSubmitRef = useRef(null)

  // After fee payment: complete pending single-appointment reschedule (slot already chosen)
  useEffect(() => {
    const handleRescheduleFeePaid = (event) => {
      const bookingId = event.detail?.bookingId
      if (!bookingId) return

      const pending = pendingRescheduleCompletionRef?.current
      if (pending?.type === 'package') {
        // Package completion continues in handleRescheduleFeePaymentSuccess → confirmBooking
        return
      }

      if (typeof refreshPreview === 'function') {
        const booking = allBookings.find((b) => b.id === bookingId)
        if (booking) void refreshPreview(booking)
      }

      if (pending?.type === 'single' && pending.bookingId === bookingId) {
        const { newDate, newTime } = pending
        if (typeof setPendingRescheduleCompletion === 'function') {
          setPendingRescheduleCompletion(null)
        }
        if (pendingRescheduleCompletionRef) {
          pendingRescheduleCompletionRef.current = null
        }
        // Complete cancel+create with the slot the user already picked
        void handleRescheduleSubmitRef.current?.(newDate, newTime, { feeAlreadyHandled: true })
      }
    }

    window.addEventListener('rescheduleFeePaid', handleRescheduleFeePaid)
    return () => {
      window.removeEventListener('rescheduleFeePaid', handleRescheduleFeePaid)
    }
  }, [allBookings, refreshPreview, pendingRescheduleCompletionRef, setPendingRescheduleCompletion])
  // Refresh appointments function
  // options.silent: when true (default), do not toggle refreshingAppointments — avoids full list "blink"
  // when syncing from realtime, sidebar focus, or another device (e.g. mobile app booking).
  const refreshAppointments = async (options = {}) => {
    const silent = options.silent !== false
    const effectiveUserId = user?.id || (isDemoMode() ? DEMO_USER_ID : null)
    if (!effectiveUserId || !setAppointments) return
    const requestedSalonId = salonIdRef.current
    
    try {
      if (!silent) {
        setRefreshingAppointments(true)
      }
      const result = await getUserAppointments(effectiveUserId, { upcomingOnly: false, salonId: requestedSalonId })
      if (requestedSalonId !== salonIdRef.current) return
      if (result.success) {
        const appointmentsData = result.data || []
        
        // Fetch all reviews for this user's appointments at once
        const appointmentIds = appointmentsData.map(apt => apt.id)
        let reviewsMap = {}
        
        if (appointmentIds.length > 0 && user?.id && !isDemoMode()) {
          const { data: reviewsData, error: reviewsError } = await getReviewsForUserAppointments(user.id, appointmentIds)
          if (reviewsError) {
            console.error('❌ Error fetching reviews:', reviewsError)
          } else if (reviewsData) {
            reviewsMap = reviewsData.reduce((acc, review) => {
              if (!review.appointment_id) return acc
              if (!acc[review.appointment_id]) acc[review.appointment_id] = []
              acc[review.appointment_id].push({
                professional_id: review.professional_id,
                rating: review.rating,
                comment: review.review_text || '',
                date: review.created_at,
              })
              return acc
            }, {})
            // Only log if reviews were found (reduce console noise)
            if (reviewsData.length > 0) {
              console.log('✅ Fetched reviews for appointments:', {
                totalReviews: reviewsData.length,
                appointmentIds: Object.keys(reviewsMap)
              })
            }
          }
        }
        
        // Attach reviews to appointments (array for multi-professional; keep `review` when fully covered)
        const appointmentsWithReviews = appointmentsData.map(appointment => {
          const reviews = reviewsMap[appointment.id] || []
          return {
            ...appointment,
            reviews,
            review: reviews.length > 0
              ? {
                  rating: reviews[0].rating,
                  comment: reviews[0].comment,
                  date: reviews[0].date,
                }
              : null,
          }
        })
        
        // Only log if reviews were attached (reduce console noise)
        const appointmentsWithReviewsCount = appointmentsWithReviews.filter(apt => apt.review).length
        if (appointmentsWithReviewsCount > 0) {
          console.log('📝 Reviews attached to appointments:', {
            totalAppointments: appointmentsWithReviews.length,
            appointmentsWithReviews: appointmentsWithReviewsCount
          })
        }
        
        setAppointments(appointmentsWithReviews)
      }
    } catch (error) {
      console.error('Error refreshing appointments:', error)
    } finally {
      if (!silent) {
        setRefreshingAppointments(false)
      }
    }
  }

  // Fetch notifications from database
  // Encapsulated Notifications Stream & Management Hook
  const {
    notificationFeed,
    dbNotifications,
    unreadNotificationCount,
    readNotifications,
    processingNotificationId,
    fetchDbNotifications,
    markAllNotificationsRead,
    handleNotificationClick,
    handleKeepAppointment,
    handleDeclineReassignment,
  } = useNavigationNotifications({
    user,
    salonId,
    salonIdRef,
    allBookings,
    refreshAppointments,
    setBookingFilter,
    setAlert,
  })
  const sortBySoonestFirst = (list) => {
    return [...list].sort((a, b) => {
      const aDate = parseAppointmentDateTime(a)
      const bDate = parseAppointmentDateTime(b)
      const aTime = aDate ? aDate.getTime() : 0
      const bTime = bDate ? bDate.getTime() : 0
      return aTime - bTime
    })
  }

  const sortByNewestFirst = (list) => {
    return [...list].sort((a, b) => {
      const aDate = parseAppointmentDateTime(a)
      const bDate = parseAppointmentDateTime(b)
      const aTime = aDate ? aDate.getTime() : 0
      const bTime = bDate ? bDate.getTime() : 0
      return bTime - aTime
    })
  }

  const upcomingBookings = sortBySoonestFirst(
    allBookings.filter(b => {
    if (b.status === 'no_show' || b.status === 'missed') return false
    if (b.status === 'completed' || b.status === 'cancelled') return false
    const isActiveStatus = b.status === 'upcoming' || b.status === 'confirmed' || b.status === 'pending'
    return isActiveStatus
  })
  )
  
  const completedBookings = sortByNewestFirst(allBookings.filter(b => b.status === 'completed'))
  const cancelledBookings = sortByNewestFirst(
    allBookings.filter((b) => b.status === 'cancelled'),
  )
  const missedBookings = sortByNewestFirst(
    allBookings.filter(b => {
    return b.status === 'no_show' || b.status === 'missed'
  })
  )
  
  const getFilteredBookings = () => {
    switch (bookingFilter) {
      case 'completed':
        return completedBookings
      case 'cancelled':
        return cancelledBookings
      case 'missed':
        return missedBookings
      case 'upcoming':
      default:
        return upcomingBookings
    }
  }

  const getOfferFlagsFromBooking = (booking) => {
    const src = booking?.deal || booking?.offer || booking || {}
    const flags = getOfferPolicyFlags(src)
    return {
      allowReschedule: flags.allowReschedule,
      allowCancel: flags.allowCancel,
      overrideReschedule: flags.overrideReschedulePolicy,
      overrideCancel: flags.overrideCancelPolicy,
    }
  }

  // Initial load + stay in sync when another client (e.g. mobile app) inserts/updates appointments
  useEffect(() => {
    if (!user?.id || !salonReady) return

    setAppointments([])
    refreshAppointments({ silent: true })

    // Campaign demo: no real DB rows for this user — skip realtime
    if (isDemoMode()) {
      return
    }

    let debounceTimer = null
    const refreshSoon = () => {
      clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        refreshAppointments({ silent: true })
      }, 400)
    }

    let source = null
    let cancelled = false
    const tokens = getApiTokens()
    if (tokens.access) {
      void (async () => {
        try {
          const url = await eventsUrl()
          if (cancelled) return
          source = new EventSource(url)
          source.onmessage = refreshSoon
          source.addEventListener('notification.created', refreshSoon)
          source.onerror = () => {
            /* keep polling fallback */
          }
        } catch (streamError) {
          console.warn('Appointment event stream unavailable:', streamError)
        }
      })()
    }

    const pollId = window.setInterval(() => {
      refreshAppointments({ silent: true })
    }, 30000)

    return () => {
      cancelled = true
      clearTimeout(debounceTimer)
      window.clearInterval(pollId)
      source?.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, salonId, salonReady])

  // Handle cancel appointment with full validation like dashboard
  const handleCancelAppointment = async (bookingId, options = {}) => {
    const booking = allBookings.find(b => b.id === bookingId)
    if (!booking) return

    const siblings = findDealSiblingBookings(booking, allBookings)
    const isDealGroup = siblings.length > 1
    const isOfferPackage = Boolean(booking.offer_id || booking.package_manage_mode === 'all')
    
    // Determine whether we are cancelling the whole group or just this single appointment
    const shouldCancelGroup = options.cancelGroup !== undefined
      ? options.cancelGroup
      : (isDealGroup && isOfferPackage)

    const targetBooking = shouldCancelGroup
      ? (getDealPrimaryBooking(siblings) || booking)
      : booking

    // For group cancellation, evaluate policy against the soonest visit; for single cancellation, evaluate against this visit
    const policyBooking = shouldCancelGroup
      ? ([...siblings].sort((a, b) => {
          const da = parseAppointmentDateTime(a)?.getTime() || 0
          const db = parseAppointmentDateTime(b)?.getTime() || 0
          return da - db
        })[0] || booking)
      : booking
    
    // Check if cancellation is allowed
    if (!canCancelAppointment(policyBooking)) {
      const offerBlocked = !getOfferFlagsFromBooking(policyBooking).allowCancel
      const appointmentDateTime = parseAppointmentDateTime(policyBooking)
      const formattedDateTime = appointmentDateTime 
        ? appointmentDateTime.toLocaleString('en-US', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit'
          })
        : 'this appointment'
      
      setAlert({
        show: true,
        type: 'warning',
        title: 'Cannot Cancel',
        message: offerBlocked
          ? (shouldCancelGroup
              ? 'Cancellation is turned off for this package offer.'
              : 'Cancellation is turned off for this offer.')
          : shouldCancelGroup
          ? `Cancellation is not available for this package. The earliest day is scheduled for ${formattedDateTime}.`
          : `Cancellation is not available for this appointment. This appointment is scheduled for ${formattedDateTime}.`,
        onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
        onCancel: null
      })
      return
    }
    
    // Prefer group cancel-preview (visit-share aggregate) for package cancel
    let feeInfo = getCancellationFeeInfo(targetBooking)
    const groupIdForPreview = getGroupBookingId(targetBooking)
    if (shouldCancelGroup && groupIdForPreview) {
      const groupPreview = await fetchCancelGroupPreview(groupIdForPreview)
      if (groupPreview) {
        const info = feeInfoFromPreview(groupPreview)
        feeInfo = {
          appliesFee: info.appliesFee,
          feePercentage: groupPreview.policy?.fee_percentage ?? feeInfo.feePercentage ?? 0,
          feeAmount: info.feeAmountUSD,
          feeAmountUSD: info.feeAmountUSD,
          refundAmountUSD: info.refundAmountUSD,
          collectionMode: info.collectionMode,
          visitShareAmount: info.visitShareAmount,
          usedVisitShare: info.usedVisitShare,
        }
      } else if (siblings.length > 1) {
        let totalFeeAmount = 0
        let maxFeePercentage = 0
        let hasFee = false
        siblings.forEach((s) => {
          const info = getCancellationFeeInfo(s)
          if (info.appliesFee) {
            hasFee = true
            totalFeeAmount += Number(info.feeAmount ?? info.feeAmountUSD) || 0
            maxFeePercentage = Math.max(maxFeePercentage, Number(info.feePercentage) || 0)
          }
        })
        if (hasFee) {
          feeInfo = {
            ...feeInfo,
            appliesFee: true,
            feePercentage: maxFeePercentage || feeInfo.feePercentage,
            feeAmount: totalFeeAmount,
            feeAmountUSD: totalFeeAmount,
          }
        }
      }
    }
    
    // Format appointment details for confirmation message
    const appointmentDateTime = parseAppointmentDateTime(targetBooking)
    const formattedDate = appointmentDateTime 
      ? appointmentDateTime.toLocaleDateString('en-US', {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        })
      : targetBooking.date || 'N/A'
    
    const formattedTime = targetBooking.time?.slot || formatTimeFromDB(targetBooking.start_time || '') || 'N/A'
    
    const isCardPaid = shouldCancelGroup
      ? siblings.some(
          (s) =>
            (s.payment_method === 'card' || s.paymentMethod === 'card' || Boolean(s.payment_intent_id)) &&
            (s.payment_status === 'paid' || s.paymentStatus === 'paid')
        )
      : (targetBooking.payment_method === 'card' || targetBooking.paymentMethod === 'card' || Boolean(targetBooking.payment_intent_id)) &&
        (targetBooking.payment_status === 'paid' || targetBooking.paymentStatus === 'paid')
    const collectionMode = resolveCollectionMode(feeInfo, { isCardPaid })
    const feeUsd = Number(feeInfo.feeAmountUSD ?? feeInfo.feeAmount) || 0
    const feeAmountLabel = feeUsd > 0 ? ` (approx. ${formatPrice(feeUsd, currency)})` : ''
    const feeText =
      collectionMode === 'card_retention' && feeInfo.appliesFee
        ? `\n\nA late cancellation fee of ${feeInfo.feePercentage}%${feeAmountLabel} applies. The remaining amount will be refunded to your original payment method.`
        : collectionMode === 'card_retention'
          ? `\n\nYou'll receive a full refund to your original payment method (outside the cancellation fee window).`
          : feeInfo.appliesFee
            ? `\n\nA late cancellation fee of ${feeInfo.feePercentage}%${feeAmountLabel} will be added to your outstanding dues. Pay anytime from My Appointments or at the salon.`
            : ''

    let alertTitle = 'Cancel Appointment'
    let message = ''
    if (shouldCancelGroup) {
      alertTitle = isOfferPackage ? 'Cancel Package' : 'Cancel All Visits'
      message = isOfferPackage
        ? `Cancel this ${siblings.length}-day package? All visits will be cancelled.${feeText}\n\nThis cannot be undone.`
        : `Cancel all ${siblings.length} visits of this Multi-visit booking?${feeText}\n\nThis cannot be undone.`
    } else {
      alertTitle = 'Cancel Visit'
      const serviceNames = (targetBooking.services || []).map(s => s.name || s.service_name).filter(Boolean).join(', ')
      message = `Cancel this visit on ${formattedDate} at ${formattedTime}${serviceNames ? ` (${serviceNames})` : ''}?${feeText}\n\nOther visits in your booking will remain active.\n\nThis cannot be undone.`
    }
    
    // Show alert confirmation dialog (consistent with Reschedule button)
    setAlert({
      show: true,
      type: 'confirm',
      title: alertTitle,
      message,
      onConfirm: async () => {
        setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
        await proceedWithCancellation(targetBooking.id, targetBooking, feeInfo, {
          shouldCancelGroup,
          siblings,
        })
      },
      onCancel: () =>
        setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
    })
    
    return
  }
  
  // Separate function to handle the actual cancellation (extracted for clarity)
  const proceedWithCancellation = async (bookingId, booking, feeInfo, options = {}) => {
    // Show per-appointment loader while cancellation is in progress
    setCancellingBookingId(bookingId)

    const shouldCancelGroup = options?.shouldCancelGroup ?? false
    const siblingBookings = Array.isArray(options) ? options : options?.siblings
    const siblings =
      Array.isArray(siblingBookings) && siblingBookings.length > 0
        ? siblingBookings
        : findDealSiblingBookings(booking, allBookings)
    const isDealGroup = siblings.length > 1
    const groupId = getGroupBookingId(booking)

    // Campaign demo: cancel locally, no refund and no database write
    if (isDemoMode()) {
      try {
        if (shouldCancelGroup && isDealGroup && groupId) {
          await cancelAppointmentsByGroupBookingId(groupId)
        } else {
          await updateAppointmentStatus(bookingId, 'cancelled')
        }
        await refreshAppointments({ silent: false })
        setAlert({
          show: true,
          type: 'success',
          title: shouldCancelGroup ? 'Package Cancelled' : 'Appointment Cancelled',
          message: shouldCancelGroup
            ? 'All days of this package were cancelled in this demo session. Nothing was saved.'
            : 'Your appointment was cancelled in this demo session. Nothing was saved.',
          onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
          onCancel: null
        })
      } finally {
        setCancellingBookingId(null)
      }
      return
    }

    try {
      // Check if this is a database appointment
      const dbAppointment = appointments?.find(apt => apt.id === bookingId)
      
      if (dbAppointment) {
        const isCardPaid =
          siblings.some(
            (s) =>
              (s?.payment_method === 'card' || s?.paymentMethod === 'card' || Boolean(s?.payment_intent_id)) &&
              (s?.payment_status === 'paid' || s?.paymentStatus === 'paid')
          ) ||
          Boolean(
            (booking.payment_method === 'card' || booking.paymentMethod === 'card' || Boolean(booking.payment_intent_id)) &&
            (booking.payment_status === 'paid' || booking.paymentStatus === 'paid')
          )
        const paymentIntentId = booking.payment_intent_id || booking.paymentIntentId

        console.log('📅 Cancelling database appointment(s):', {
          bookingId,
          shouldCancelGroup,
          isDealGroup,
          groupId,
          siblingCount: siblings.length,
        })

        try {
          const { processRefund } = await import('../../../services/refundService')
          let cancelResult = null
          let adminCancelReason = null

          if (shouldCancelGroup && isDealGroup && groupId) {
            const mainKey =
              getMainReferenceId(booking) ||
              getMainId(booking) ||
              getMainReferenceId(siblings[0]) ||
              getMainId(siblings[0]) ||
              null
            const isPackageMain =
              getMainBookingType(booking) === 'package' ||
              getMainBookingType(siblings[0]) === 'package' ||
              Boolean(booking?.offer_id || siblings.some((s) => s?.offer_id))
            const groupResult =
              mainKey && isPackageMain
                ? await cancelMainBooking(mainKey, {
                    reason: 'requested_by_customer',
                    applyPolicy: true,
                    groupBookingId: groupId,
                  })
                : await cancelAppointmentsByGroupBookingId(groupId, {
                    primaryAppointmentId: bookingId,
                    reason: 'requested_by_customer',
                    applyPolicy: true,
                  })
            if (!groupResult.success) {
              throw new Error(groupResult.error || 'Failed to cancel package')
            }
            // Server cancel for siblings not in the group result (safety)
            for (const sib of siblings) {
              if (sib?.id && !groupResult.cancelledIds?.includes(sib.id)) {
                await processRefund(sib.id, 'requested_by_customer')
              }
            }
            cancelResult = groupResult
            console.log('✅ Package deal cancelled in database:', groupResult.cancelledIds)
          } else {
            // Single cancel via API — server applies fee + Stripe refund. Do NOT pass PaymentIntent id.
            cancelResult = await processRefund(bookingId, 'requested_by_customer')
            if (!cancelResult?.success) {
              throw new Error(cancelResult?.error || 'Failed to cancel appointment')
            }
            adminCancelReason = cancelResult.data?.admin_cancellation_reason || null
            console.log('✅ Appointment cancelled in database')
          }

          const serverFee = cancelResult?.fee || cancelResult?.data?.fee || null
          const feeAmountUSD = Number(cancelResult?.feeAmountUSD ?? serverFee?.feeAmount ?? 0)
          const refundAmountUSD = Number(
            cancelResult?.refundAmountUSD ?? serverFee?.refundAmount ?? 0
          )
          const appliesFee = feeAmountUSD > 0

          try {
            const cancelDateTime = parseAppointmentDateTime(booking)
            const cancelFormattedDate = cancelDateTime
              ? cancelDateTime.toLocaleDateString('en-US', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })
              : booking.date || 'N/A'
            const cancelFormattedTime =
              booking.time?.slot || formatTimeFromDB(booking.start_time || '') || 'N/A'
            const servicesList = shouldCancelGroup && isDealGroup
              ? siblings
                  .flatMap((d) => (d.services || []).map((s) => s.name))
                  .filter(Boolean)
                  .join(', ') || 'your services'
              : booking.services?.map((s) => s.name).join(', ') || 'your services'
            const professionalName = getBookingProfessionalDisplay(booking) || 'your specialist'
            let notificationMessage = shouldCancelGroup && isDealGroup
              ? `Your ${siblings.length}-day package (${servicesList}) has been cancelled.`
              : `Your appointment for ${servicesList} with ${professionalName} on ${cancelFormattedDate} at ${cancelFormattedTime} has been cancelled.`

            if (isCardPaid && refundAmountUSD > 0) {
              if (appliesFee) {
                notificationMessage += ` A refund of ${formatPrice(refundAmountUSD, currency)} has been processed (cancellation fee of ${formatPrice(feeAmountUSD, currency)} applied).`
              } else {
                notificationMessage += ` A full refund of ${formatPrice(refundAmountUSD, currency)} has been processed.`
              }
            }
            notificationMessage = appendAdminCancellationReason(
              notificationMessage,
              adminCancelReason
            )

            await sendNotification(
              user.id,
              shouldCancelGroup ? 'Package Cancelled' : 'Appointment Cancelled',
              notificationMessage,
              NOTIFICATION_TYPES.APPOINTMENT_CANCELLED,
              bookingId
            )
          } catch (notifError) {
            console.warn('⚠️ Failed to send cancellation notification:', notifError)
          }

          await new Promise((resolve) => setTimeout(resolve, 100))
          await refreshAppointments()

          let successMessage = shouldCancelGroup && isDealGroup
            ? `All ${siblings.length} days of this package were cancelled successfully.`
            : 'Appointment visit cancelled successfully.'
          if (isCardPaid && refundAmountUSD > 0) {
            if (appliesFee) {
              successMessage += ` Refund of ${formatPrice(refundAmountUSD, currency)} processed (cancellation fee of ${formatPrice(feeAmountUSD, currency)} applied).`
            } else {
              successMessage += ` Full refund of ${formatPrice(refundAmountUSD, currency)} processed.`
            }
          } else if (isCardPaid && paymentIntentId && refundAmountUSD <= 0 && appliesFee === false) {
            // Paid card with $0 refund from server (e.g. outside window waived fully elsewhere) — keep quiet
          } else if (!isCardPaid && appliesFee && feeAmountUSD > 0) {
            successMessage += ` ${formatPrice(feeAmountUSD, currency)} was added to your outstanding dues. Pay from Appointments or at the salon.`
            try {
              const { notifyOutstandingFeesChanged } = await import('../../../services/outstandingFeesService')
              notifyOutstandingFeesChanged()
            } catch {
              /* ignore */
            }
          }

          setAlert({
            show: true,
            type: 'success',
            title: 'Success',
            message: successMessage,
            onConfirm: () =>
              setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
            onCancel: null,
          })
        } catch (updateError) {
          console.error('❌ Failed to cancel appointment:', updateError)
          setAlert({
            show: true,
            type: 'error',
            title: 'Error',
            message: updateError.message || 'Failed to cancel appointment. Please try again.',
            onConfirm: () =>
              setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
            onCancel: null,
          })
        }
      } else {
        // Update local booking
        const updatedBookings = bookings.map(b => 
          b.id === bookingId 
            ? { ...b, status: 'cancelled', updatedAt: new Date().toISOString() }
            : b
        )
        setBookings(updatedBookings)
        localStorage.setItem('bookings', JSON.stringify(updatedBookings))
        setAlert({
          show: true,
          type: 'success',
          title: 'Success',
          message: 'Appointment cancelled successfully.',
          onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
          onCancel: null
        })
      }
    } catch (error) {
      console.error('Error cancelling appointment:', error)
      window.alert('Failed to cancel appointment. Please try again.')
    } finally {
      // Always clear loader state
      setCancellingBookingId(null)
    }
  }

  // Handle reschedule - show confirm first, then open modal
  const handleReschedule = async (booking, closeSidebar, options = {}) => {
    // If rescheduleGroup is explicitly false (e.g. from an individual day in BookingListCard),
    // or if the caller requested a single visit, reschedule THIS appointment only.
    const isSingleVisitOnly = options?.rescheduleGroup === false
    const isGroupExplicitlyRequested = options?.rescheduleGroup === true

    const {
      isDealGroup: hasSiblingGroup,
      siblings,
      deal: packageDeal,
      totalDays: packageTotalDays,
      offerId: packageOfferId,
      groupId: packageGroupId,
    } = resolvePackageDealForReschedule(booking, allBookings)

    const isDealGroup = !isSingleVisitOnly && (isGroupExplicitlyRequested || (hasSiblingGroup && options?.rescheduleGroup !== false))
    const primary = isDealGroup ? (getDealPrimaryBooking(siblings) || booking) : booking
    const policyBooking = isDealGroup
      ? sortPackageDaysForPolicy(siblings)[0] || booking
      : booking

    // Reschedule-all: check EVERY live day (Day 1 → N). One day at max blocks the whole action.
    if (isDealGroup && typeof refreshPreview === 'function') {
      const liveDays = sortPackageDaysForPolicy(siblings)
      const liveReasonById = {}
      await Promise.all(
        liveDays.map(async (day) => {
          if (!day?.id) return
          try {
            const live = await refreshPreview(day)
            const r = live?.reschedule
            if (!r) return
            liveReasonById[String(day.id)] = r.canReschedule
              ? 'none'
              : r.offerBlocks
                ? 'offerBlocked'
                : r.maxReached
                  ? 'maxReschedules'
                  : r.cutoffBlocked
                    ? 'cutoff'
                    : r.hoursUntil != null && Number(r.hoursUntil) <= 0
                      ? 'past'
                      : 'blocked'
          } catch (previewErr) {
            console.warn('[Reschedule-all] day preview failed:', previewErr)
          }
        }),
      )
      const packageBlocker = findPackageRescheduleAllBlocker(liveDays, (day) => {
        const fromLive = liveReasonById[String(day?.id)]
        if (fromLive) return fromLive
        return getRescheduleBlockReason(day)
      })
      if (packageBlocker) {
        setAlert({
          show: true,
          type: 'warning',
          title: 'Cannot Reschedule All Days',
          message:
            getPackageRescheduleAllBlockMessage(packageBlocker, { forCard: false }) ||
            'Rescheduling all days is not available for this booking.',
          onConfirm: () =>
            setAlert({
              show: false,
              type: 'info',
              title: '',
              message: '',
              onConfirm: null,
              onCancel: null,
            }),
          onCancel: null,
        })
        return
      }
    }

    // Live preview for this id — covers post-reschedule new appointments without a full reload.
    // Use the returned payload (setState is async; getRescheduleFeeInfo may still see stale cache).
    let livePreview = null
    if (typeof refreshPreview === 'function' && policyBooking?.id) {
      try {
        livePreview = await refreshPreview(policyBooking)
      } catch (previewErr) {
        console.warn('[Reschedule] live preview failed:', previewErr)
      }
    }

    const liveReschedule = livePreview?.reschedule || null
    const canRescheduleLive =
      liveReschedule != null
        ? Boolean(liveReschedule.canReschedule)
        : canRescheduleAppointment(policyBooking)

    // Check if rescheduling is allowed (single-visit path, or fallback)
    if (!canRescheduleLive) {
      const appointmentDateTime = parseAppointmentDateTime(policyBooking)
      const formattedDateTime = appointmentDateTime 
        ? appointmentDateTime.toLocaleString('en-US', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
          })
        : 'this appointment'

      const blockReason = liveReschedule
        ? liveReschedule.offerBlocks
          ? 'offerBlocked'
          : liveReschedule.maxReached
            ? 'maxReschedules'
            : liveReschedule.cutoffBlocked
              ? 'cutoff'
              : 'blocked'
        : getRescheduleBlockReason(policyBooking)
      let message = ''

      if (blockReason === 'offerBlocked') {
        message = isDealGroup
          ? 'Rescheduling is turned off for this package offer.'
          : 'Rescheduling is turned off for this offer.'
      } else if (blockReason === 'maxReschedules') {
        if (isDealGroup) {
          const dayNumber =
            Number(extractBookingDayNumber(policyBooking) || policyBooking?.day_number) || 1
          message = getPackageRescheduleAllBlockMessage(
            { day: policyBooking, dayNumber, reason: 'maxReschedules' },
            { forCard: false },
          )
        } else {
          message = 'You have already used all allowed reschedules for this appointment.'
        }
      } else if (blockReason === 'cutoff') {
        message = 'Rescheduling is not available this close to the appointment time.'
      } else {
        message = `Rescheduling is not available for this ${isDealGroup ? 'package' : 'appointment'}. Scheduled for ${formattedDateTime}.`
      }
      
      setAlert({
        show: true,
        type: 'warning',
        title: 'Cannot Reschedule',
        message,
        onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
        onCancel: null
      })
      return
    }
    
    // Build fee note for confirm — charged AFTER user picks new slot (every reschedule)
    let feeInfo = getRescheduleFeeInfo(primary)
    if (liveReschedule) {
      const info = feeInfoFromPreview(liveReschedule)
      const fromLive = {
        appliesFee: info.appliesFee,
        feePercentage: liveReschedule.policy?.fee_percentage ?? 0,
        feeAmount: info.feeAmountUSD,
        feeAmountUSD: info.feeAmountUSD,
        currencySymbol: currency || 'USD',
      }
      feeInfo = fromLive.appliesFee ? fromLive : getRescheduleFeeInfo(primary)
    }
    const isCardPaid =
      (primary.payment_method === 'card' || primary.paymentMethod === 'card') &&
      (primary.payment_status === 'paid' || primary.paymentStatus === 'paid')
    const policyFeeApplies =
      Boolean(feeInfo.appliesFee) && Number(feeInfo.feeAmount) > 0
    // Stripe reschedule-fee checkout is card-only; cash settles via outstanding dues
    const feeAppliesNow = isCardPaid && policyFeeApplies

    // Helper: Build package reschedule payload
    const preparePackagePayload = async (isFeeCharged) => {
      const groupId = packageGroupId || getGroupBookingId(primary)
      // siblings from resolvePackageDealForReschedule are already active-only (1 per day)
      // Force day_number from the visit — catalog/service JSON often has day_number: 1
      // for every service, which made Day 2 filter empty and showed no slots.
      const services = siblings.flatMap((day) => {
        const dayNum = Number(extractBookingDayNumber(day) || day.day_number) || 1
        const dayPro = day.specialist || day.professionalData?.primary || null
        return (day.services || []).map((s) => {
          const hasOwnPro = !!(
            s?.professional?.id ||
            s?.professional_id ||
            s?.assignedProfessional?.id ||
            s?.selectedProfessional?.id
          )
          return {
            ...s,
            day_number: dayNum,
            ...(!hasOwnPro && dayPro
              ? {
                  professional: dayPro,
                  professional_id: dayPro.id || dayPro.professional_id || null,
                }
              : {
                  professional: s.professional || dayPro || null,
                }),
          }
        })
      })
      const offerId =
        packageOfferId || siblings.find((d) => d.offer_id)?.offer_id || null
      // Authoritative size = live unique days from resolvePackageDealForReschedule.
      // Never inflate with max day_number / stale total_days meta (2 live ≠ 4 tabs).
      const totalDays = Math.max(1, siblings.length)

      // Load live offer policy/discount so review checkout matches the original deal
      let offerPolicy = buildOfferPolicyFields(primary)
      let discountPercent = Number(primary?.discount_percent) || 0
      if (offerId) {
        try {
          const offers = await api.offers(getSelectedSalonId())
          const offerRow = (Array.isArray(offers) ? offers : []).find(
            (row) => String(row.id) === String(offerId)
          )
          if (offerRow) {
            discountPercent = Number(offerRow.discount_percent) || discountPercent
            offerPolicy = buildOfferPolicyFields(offerRow)
          }
        } catch (offerLoadErr) {
          console.warn('[PackageReschedule] could not load offer policy:', offerLoadErr)
        }
      }

      const preservedMethod =
        primary.payment_method || primary.paymentMethod || 'card'
      const preservedStatus =
        primary.payment_status || primary.paymentStatus || 'unpaid'

      // Every package day — exclude all from busy; gray each day's exact start
      const rescheduleGroupAppointments = siblings
        .map((day) =>
          normalizeRescheduleGroupAppointment({
            ...day,
            day_number: Number(day.day_number) || extractBookingDayNumber(day) || 1,
          }),
        )
        .filter(Boolean)

      return {
        services,
        specialist: primary.specialist || siblings[0]?.specialist || null,
        // Step 0 = same choice UI as single-appointment reschedule (date/time vs professional)
        startStep: 0,
        skipOverflowCheck: true,
        rescheduleGroupId: groupId,
        paymentMethod: preservedMethod,
        rescheduleGroupAppointments,
        packageReschedule: {
          active: true,
          choice: null,
          paymentMethod: preservedMethod,
          paymentStatus: preservedStatus,
          // Keep preview fee for cash + card messaging; Stripe only when feeCharged path for card
          feeAmount: policyFeeApplies ? Number(feeInfo.feeAmount) || 0 : 0,
          feePercentage: policyFeeApplies ? Number(feeInfo.feePercentage) || 0 : 0,
          feeCharged: Boolean(isFeeCharged),
          currencySymbol: feeInfo.currencySymbol || currency || 'PKR',
          originalDays: rescheduleGroupAppointments,
        },
        deal: {
          id: offerId,
          title:
            packageDeal?.title ||
            siblings.find((d) => d.offer_title)?.offer_title ||
            (offerId ? 'Package deal' : 'Multi-day booking'),
          total_days: totalDays,
          isDurationSplit: !offerId,
          isPackageOffer: !!offerId,
          discountPercent,
          serviceIds: services.map((s) => s.id).filter(Boolean),
          ...offerPolicy,
        },
      }
    }

    // Helper: Launch single booking reschedule modal
    const launchSingleReschedule = () => {
      if (closeSidebar && typeof closeSidebar === 'function') {
        closeSidebar()
      }
      setSelectedBooking(booking)
      const effectiveBooking = rescheduleBookingOverride || booking
      const hydratedServices = hydrateRescheduleServices(
        effectiveBooking.services || [],
        effectiveBooking,
      )
      const singleGroup = [
        normalizeRescheduleGroupAppointment(effectiveBooking) || effectiveBooking,
      ].filter(Boolean)

      // Original was By service (gaps) → Select Time per-service, locked (no Together toggle)
      const sourceForInfer = {
        ...effectiveBooking,
        services: hydratedServices,
      }
      if (
        typeof openServiceBookingWithServices === 'function' &&
        shouldRescheduleInPerServiceMode(sourceForInfer, null)
      ) {
        openServiceBookingWithServices({
          services: hydratedServices,
          specialist: effectiveBooking.specialist || null,
          // Straight to Select Time (per-service) — pros already on the visit
          startStep: 2,
          skipOverflowCheck: true,
          schedulingMode: SCHEDULING_MODE_PER_SERVICE,
          schedulingModeLocked: true,
          paymentMethod:
            effectiveBooking.paymentMethod || effectiveBooking.payment_method || null,
          rescheduleGroupAppointments: singleGroup,
          visitReschedule: {
            active: true,
            lockMode: true,
            sourceId: effectiveBooking.id,
            paymentMethod:
              effectiveBooking.paymentMethod || effectiveBooking.payment_method || 'cash',
            paymentStatus:
              effectiveBooking.paymentStatus || effectiveBooking.payment_status || 'unpaid',
            paymentIntentId:
              effectiveBooking.payment_intent_id ||
              effectiveBooking.paymentIntentId ||
              null,
            sourceBooking: effectiveBooking,
            groupBookingId: getGroupBookingId(effectiveBooking) || null,
            offerId: effectiveBooking.offer_id || effectiveBooking.offerId || null,
          },
        })
        return
      }

      setRescheduleBookingData({
        specialist: effectiveBooking.specialist || null,
        services: hydratedServices,
        date: effectiveBooking.date || '',
        time: effectiveBooking.time || null,
        paymentMethod: effectiveBooking.paymentMethod || effectiveBooking.payment_method || null,
        discount: 0,
        discountCode: '',
        schedulingMode: SCHEDULING_MODE_CONTINUOUS,
        rescheduleGroupAppointments: singleGroup,
      })
      setRescheduleStep(0)
      setShowRescheduleModal(true)
    }

    const openPicker = async () => {
      if (isDealGroup) {
        if (closeSidebar && typeof closeSidebar === 'function') {
          closeSidebar()
        }
        // Fee is charged after the customer picks new package dates (every reschedule).
        const packagePayload = await preparePackagePayload(false)
        setPendingPackageReschedule(null)
        openServiceBookingWithServices(packagePayload)
      } else {
        launchSingleReschedule()
      }
    }

    const appointmentDateTime = parseAppointmentDateTime(primary)
    const formattedDate = appointmentDateTime
      ? appointmentDateTime.toLocaleDateString('en-US', {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        })
      : 'this appointment'
    const formattedTime = appointmentDateTime
      ? appointmentDateTime.toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit'
        })
      : ''

    let feeText = ''
    if (policyFeeApplies) {
      const sym = feeInfo.currencySymbol || currency || 'PKR'
      const amountBit =
        feeInfo.feeAmount > 0
          ? ` of ${feeInfo.feePercentage}% (approx. ${sym} ${Number(feeInfo.feeAmount).toFixed(2)})`
          : ` of ${feeInfo.feePercentage}%`
      feeText = isCardPaid
        ? `\n\nA reschedule fee${amountBit} will be charged after you choose your new date and time — separate from package total.`
        : `\n\nA reschedule fee${amountBit} will be added to your outstanding dues after you choose your new date and time. Pay anytime from My Appointments or at the salon.`
    } else {
      feeText =
        '\n\nNo reschedule fee — you\'re outside the fee window. You can change dates at no extra charge.'
    }

    const rescheduleDayCount = Math.max(1, siblings.length)
    const isPerDayOfMulti =
      isSingleVisitOnly && hasSiblingGroup && siblings.length > 1
    const message = isDealGroup
      ? `Reschedule all ${rescheduleDayCount} visits of this ${rescheduleDayCount}-day booking? Next you can keep the same professionals and pick new dates, or change professionals first.${feeText}`
      : isPerDayOfMulti
        ? `Reschedule this visit only (${formattedDate}${formattedTime ? ` at ${formattedTime}` : ''})? Other days in your booking stay as they are. Choose a new professional, date and time first.${feeText}`
        : `Reschedule this appointment (${formattedDate}${formattedTime ? ` at ${formattedTime}` : ''})? Choose a new professional, date and time first.${feeText}`

    setAlert({
      show: true,
      type: 'confirm',
      title: isDealGroup
        ? 'Reschedule All Days'
        : isPerDayOfMulti
          ? 'Reschedule Visit'
          : 'Reschedule Appointment',
      message,
      onConfirm: async () => {
        setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
        await openPicker()
      },
      onCancel: () =>
        setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
    })
  }

  // Handle reschedule submit (date/time change) — fee is charged here if still due
  const handleRescheduleSubmit = async (newDate, newTime, options = {}) => {
    if (!selectedBooking) return
    let cashRescheduleFeeAmount = Number(options.cashRescheduleFeeAmount) || 0

    const dealConstraints = getDealRescheduleDateConstraints(selectedBooking, allBookings)
    if (dealConstraints) {
      const key = String(newDate || '').slice(0, 10)
      if (
        (dealConstraints.minDate && key && key < dealConstraints.minDate) ||
        (dealConstraints.maxDate && key && key > dealConstraints.maxDate) ||
        (dealConstraints.disabledDates || []).includes(key)
      ) {
        setAlert({
          show: true,
          type: 'warning',
          title: 'Invalid package date',
          message:
            'This date breaks the order of your multi-day package. Day 1 must stay before Day 2 (and so on).',
          onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
          onCancel: null,
        })
        return
      }
    }

    // Modal state (rescheduleBookingData) holds the current specialist/services while rescheduling.
    // selectedBooking is the original row only — without rescheduleBookingData, a changed professional is ignored.
    const effectiveBooking = rescheduleBookingOverride || rescheduleBookingData || selectedBooking

    // Pre-flight check: ensure no conflict with user's other appointments before opening fee payment or booking
    const parseSlotToMinutes = (slot) => {
      if (!slot) return null
      const str = typeof slot === 'object' && slot !== null ? (slot.slot || slot.time || '') : String(slot || '')
      const firstPart = str.split(' - ')[0].trim()
      if (firstPart.includes(':')) {
        const isPM = /PM/i.test(firstPart)
        const isAM = /AM/i.test(firstPart)
        const cleaned = firstPart.replace(/[^\d:]/g, '')
        const [hStr, mStr] = cleaned.split(':')
        let h = parseInt(hStr, 10) || 0
        const m = parseInt(mStr, 10) || 0
        if (isPM && h !== 12) h += 12
        if (isAM && h === 12) h = 0
        return h * 60 + m
      }
      return null
    }

    const preServices = (effectiveBooking.services || [])
    const preDurationMinutes = preServices.reduce((sum, s) => {
      if (!s) return sum
      if (typeof s.duration_minutes === 'number') return sum + s.duration_minutes
      const n = parseInt(String(s.duration || '0').replace(/\D/g, ''), 10)
      return sum + (Number.isNaN(n) ? 60 : n)
    }, 0) || (selectedBooking.duration_minutes || 60)

    const newStartMin = parseSlotToMinutes(newTime)
    const newEndMin = newStartMin !== null ? newStartMin + preDurationMinutes : null

    if (newStartMin !== null && newEndMin !== null) {
      const hasConflict = (allBookings || []).some((b) => {
        // Exclude the appointment being rescheduled itself
        if (String(b.id) === String(selectedBooking.id)) return false
        // Exclude cancelled/rejected/missed appointments
        if (b.status && !['upcoming', 'pending', 'confirmed'].includes(b.status)) return false
        const bDate = String(b.date || b.appointment_date || '').slice(0, 10)
        if (bDate !== String(newDate).slice(0, 10)) return false

        const bSlot = b.time?.slot || b.start_time || b.time
        const bStartMin = parseSlotToMinutes(bSlot)
        if (bStartMin === null) return false
        const bDuration = (b.services || []).reduce((sum, s) => {
          if (!s) return sum
          if (typeof s.duration_minutes === 'number') return sum + s.duration_minutes
          const n = parseInt(String(s.duration || '0').replace(/\D/g, ''), 10)
          return sum + (Number.isNaN(n) ? 60 : n)
        }, 0) || Number(b.duration_minutes) || 60
        const bEndMin = bStartMin + bDuration

        return newStartMin < bEndMin && bStartMin < newEndMin
      })

      if (hasConflict) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Error',
          message: 'You already have an appointment overlapping this time',
          onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
          onCancel: null
        })
        return
      }
    }

    // Fee after slot selection — Stripe only for card-paid; cash proceeds (server records outstanding)
    if (!options.feeAlreadyHandled && !isDemoMode()) {
      const feeInfo = getRescheduleFeeInfo(selectedBooking)
      const isCardPaid =
        (selectedBooking.payment_method === 'card' || selectedBooking.paymentMethod === 'card') &&
        (selectedBooking.payment_status === 'paid' || selectedBooking.paymentStatus === 'paid')
      const policyFeeApplies =
        Boolean(feeInfo.appliesFee) && Number(feeInfo.feeAmount) > 0
      const feeApplies = isCardPaid && policyFeeApplies
      if (feeApplies && typeof openRescheduleFeePayment === 'function') {
        const pending = {
          type: 'single',
          bookingId: selectedBooking.id,
          newDate,
          newTime,
        }
        if (typeof setPendingRescheduleCompletion === 'function') {
          setPendingRescheduleCompletion(pending)
        }
        if (pendingRescheduleCompletionRef) {
          pendingRescheduleCompletionRef.current = pending
        }
        setShowRescheduleModal(false)
        openRescheduleFeePayment(selectedBooking, feeInfo)
        return
      }
      // Stash cash policy fee for success messaging / dues refresh after replace
      if (!isCardPaid && policyFeeApplies) {
        cashRescheduleFeeAmount = Number(feeInfo.feeAmount) || 0
      }
    }
    
    try {
      // Check if this is a database appointment
      const dbAppointment = appointments?.find(apt => apt.id === selectedBooking.id)
      
      if (dbAppointment) {
        // Reschedule behavior: cancel old appointment and create a new one (tagged rescheduled)
        // Prefer structured 24h time from the slot object so date/time always updates.
        let startTime = null
        const raw24 =
          (typeof newTime === 'object' && newTime
            ? newTime.time || newTime.start || newTime.slotStart
            : null) || null
        if (raw24 && /^\d{1,2}:\d{2}/.test(String(raw24)) && !/[ap]m/i.test(String(raw24))) {
          const hhmm = String(raw24).slice(0, 5)
          const [h, m] = hhmm.split(':')
          startTime = `${String(parseInt(h, 10) || 0).padStart(2, '0')}:${String(parseInt(m, 10) || 0).padStart(2, '0')}:00`
        } else {
          const timeStr =
            (typeof newTime === 'object' && newTime
              ? newTime.slot || newTime.slotStart || newTime.display || ''
              : newTime) || ''
          const firstPart = String(timeStr).split(/\s*-\s*/)[0].trim()
          const [time, period] = firstPart.split(/\s+/)
          const [hours, minutes] = String(time || '').split(':')
          let hour24 = parseInt(hours, 10) || 0
          const periodUpper = String(period || '').toUpperCase()
          if (periodUpper === 'PM' && hour24 !== 12) hour24 += 12
          if (periodUpper === 'AM' && hour24 === 12) hour24 = 0
          startTime = `${hour24.toString().padStart(2, '0')}:${minutes || '00'}:00`
        }
        if (!startTime || !/^\d{2}:\d{2}:\d{2}$/.test(startTime)) {
          setAlert({
            show: true,
            type: 'error',
            title: 'Error',
            message: 'Could not read the selected time. Please pick a time slot again.',
            onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
            onCancel: null,
          })
          return
        }

        const effectiveServices = stripServiceScheduleTimes(
          (effectiveBooking.services || []).map((service) => {
            const professional =
              service.professional && service.professional.id && service.professional.id !== 'any'
                ? service.professional
                : (service.professional_id
                    ? specialists.find((s) => String(s.id) === String(service.professional_id)) || null
                    : null)
            return {
              ...service,
              professional: professional || service.professional || null,
              professional_id: professional?.id || service.professional_id || null,
            }
          }),
        )

        // Build professionalData similar to createAppointment
        const serviceProfessionals = effectiveServices
          .map(s => s.professional)
          .filter(p => p && p.id && p.id !== 'any')

        const professionalIds = [...new Set(
          effectiveServices
            .map(s => s.professional_id)
            .filter(Boolean)
        )]

        const primaryProfessional =
          (professionalIds.length > 0 &&
            serviceProfessionals.find(p => p.id === professionalIds[0])) ||
          serviceProfessionals[0] ||
          effectiveBooking.specialist ||
          null

        const professionalDataFormatted = serviceProfessionals.length > 0
          ? {
              primary: primaryProfessional || null,
              professionals: serviceProfessionals,
              professionalIds,
              original:
                effectiveBooking.specialist &&
                effectiveBooking.specialist.id &&
                effectiveBooking.specialist.id !== 'any'
                  ? effectiveBooking.specialist
                  : null
            }
          : (effectiveBooking.professionalData || null)

        const durationMinutes = effectiveServices.reduce((sum, s) => {
          if (!s) return sum
          if (typeof s.duration_minutes === 'number') return sum + s.duration_minutes
          const n = parseInt(String(s.duration || '0').replace(/\D/g, ''), 10)
          return sum + (Number.isNaN(n) ? 60 : n)
        }, 0) || (dbAppointment.duration_minutes || 60)

        const totalAmount =
          (typeof effectiveBooking.totalAmount === 'number' ? effectiveBooking.totalAmount : null) ||
          (typeof dbAppointment.total_amount === 'number' ? dbAppointment.total_amount : null) ||
          effectiveServices.reduce((sum, s) => sum + (parseFloat(s.price || 0) || 0), 0)

        const rescheduleFromTag = `[RESCHEDULED_FROM:${selectedBooking.id}]`
        const currentRescheduleCount = getRescheduleCountFromNotes(selectedBooking)
        const nextRescheduleCount = currentRescheduleCount + 1
        const rescheduleCountTag = `[RESCHEDULE_COUNT:${nextRescheduleCount}]`
        // Carry all prior fee-paid markers onto the new appointment for history display.
        let feePaidTag = ''
        try {
          const oldNotes = String(selectedBooking.notes || selectedBooking.originalData?.notes || '')
          const existingFeeTags = oldNotes.match(/\[RESCHEDULE_FEE_PAID:[^\]]+\]/g) || []
          const paidAt = sessionStorage.getItem(`reschedule_fee_paid:${selectedBooking.id}`)
          const tags = [...existingFeeTags]
          if (paidAt && !tags.some((t) => t.includes(String(paidAt)))) {
            tags.push(`[RESCHEDULE_FEE_PAID:${paidAt}:carried]`)
          }
          feePaidTag = tags.join('\n')
        } catch {
          // ignore storage/notes read errors
        }
        const oldDayNum = extractBookingDayNumber(selectedBooking)
        const dayTag = oldDayNum ? `[Day ${oldDayNum}]` : ''
        const combinedNotes = [dayTag, rescheduleFromTag, rescheduleCountTag, feePaidTag]
          .filter(Boolean)
          .join('\n')

        const oldGroupId = getGroupBookingId(selectedBooking)
        // Keep package day index on the replacement so Reschedule-all still sees Day 2 (not a new day 3/4)
        const servicesWithDay = oldDayNum
          ? effectiveServices.map((s) => ({
              ...s,
              day_number: oldDayNum,
            }))
          : effectiveServices

        const createResult = await createAppointment({
          userId: user?.id || null,
          profileId: user?.id || null,
          professionalId: (primaryProfessional && primaryProfessional.id) ? primaryProfessional.id : dbAppointment.professional_id,
          salonId: dbAppointment.salon_id || null,
          appointmentDate: newDate,
          startTime: startTime,
          durationMinutes: durationMinutes,
          services: servicesWithDay,
          professionalData: professionalDataFormatted,
          totalAmount: totalAmount,
          paymentMethod: dbAppointment.payment_method || 'cash',
          paymentStatus: dbAppointment.payment_status || 'unpaid',
          status: 'confirmed',
          notes: combinedNotes,
          paymentIntentId: dbAppointment.payment_intent_id || null, // Copy payment intent ID from original appointment
          excludeAppointmentId: selectedBooking.id,
          groupBookingId: oldGroupId || undefined,
          offerId: dbAppointment.offer_id || selectedBooking.offer_id || undefined,
          stripServiceSchedule: true,
        })

        if (!createResult.success) {
          console.warn('⚠️ Failed to create rescheduled appointment:', createResult.error)
          setAlert({
            show: true,
            type: 'error',
            title: 'Error',
            message: createResult.error || 'Failed to reschedule appointment. Please try again.',
            onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
            onCancel: null
          })
          return
        }

        const newAppointmentId = createResult.data?.id

        // Close only the old appointment that was replaced (preserving any sibling visits in the group)
        try {
          const closeResult = await closeAppointmentForReschedule(
            selectedBooking.id,
            newAppointmentId || null,
          )
          if (!closeResult.success) {
            console.warn(
              '⚠️ Failed to close old appointment during reschedule (no refund path):',
              closeResult.error
            )
          }
        } catch (cancelError) {
          console.warn('⚠️ Failed to close old appointment during reschedule:', cancelError)
        }

        console.log('✅ Appointment rescheduled by cancel+create:', { oldId: selectedBooking.id, newId: newAppointmentId })

        // Seed preview for new id so next Reschedule shows fees without a full page reload
        if (newAppointmentId && typeof refreshPreview === 'function') {
          try {
            await refreshPreview({ id: newAppointmentId })
          } catch (seedErr) {
            console.warn('[Reschedule] preview seed failed:', seedErr)
          }
        }
        
        // Send notification
        try {
          const servicesList = effectiveBooking.services?.map(s => s.name).join(', ') || 'your services'
          const professionalName = getBookingProfessionalDisplay(effectiveBooking) || 'your specialist'
          const timeSlot = newTime.slot || newTime || 'the selected time'
          await sendNotification(
            user.id,
            'Appointment Rescheduled',
            `Your appointment for ${servicesList} with ${professionalName} has been rescheduled to ${newDate} at ${timeSlot}.`,
            NOTIFICATION_TYPES.APPOINTMENT_RESCHEDULED,
            newAppointmentId || selectedBooking.id
          )
        } catch (notifError) {
          console.warn('⚠️ Failed to send reschedule notification:', notifError)
        }
        
        // Refresh appointments to show updated appointment
        await refreshAppointments()

        let rescheduleSuccessMessage = 'Appointment rescheduled successfully!'
        if (cashRescheduleFeeAmount > 0) {
          rescheduleSuccessMessage += ` ${formatPrice(cashRescheduleFeeAmount, currency)} was added to your outstanding dues. Pay from Appointments or at the salon.`
          try {
            const { notifyOutstandingFeesChanged } = await import('../../../services/outstandingFeesService')
            notifyOutstandingFeesChanged()
          } catch {
            /* ignore */
          }
        }
        
        setShowRescheduleModal(false)
        setSelectedBooking(null)
        setRescheduleBookingOverride(null)
        setRescheduleProfessionalIds([])
        setRescheduleStep(1)
        setAlert({ 
          show: true, 
          type: 'success', 
          title: 'Success', 
          message: rescheduleSuccessMessage,
          onConfirm: () => {
            setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
            // Refresh appointments again to ensure UI is updated
            refreshAppointments()
          },
          onCancel: null
        })
      } else {
        // Local reschedule behavior: cancel old and create new (tagged rescheduled)
        const timestamp = new Date().toISOString()
        const oldId = selectedBooking.id
        const newId = `rescheduled-${Date.now()}`

        const cancelledBookings = bookings.map(booking =>
          booking.id === oldId
            ? { ...booking, status: 'cancelled', updatedAt: timestamp }
            : booking
        )

        const newBooking = {
          ...(selectedBooking || {}),
          ...(rescheduleBookingOverride || {}),
          ...(rescheduleBookingData || {}),
          id: newId,
          date: newDate,
          time: newTime,
          status: 'confirmed',
          createdAt: timestamp,
          updatedAt: timestamp,
          notes: `[RESCHEDULED_FROM:${oldId}]`
        }

        const updatedBookings = [...cancelledBookings, newBooking]
        setBookings(updatedBookings)
        localStorage.setItem('bookings', JSON.stringify(updatedBookings))
        
        setShowRescheduleModal(false)
        setSelectedBooking(null)
        setRescheduleBookingOverride(null)
        setRescheduleProfessionalIds([])
        setRescheduleStep(1)
        setAlert({ 
          show: true, 
          type: 'success', 
          title: 'Success', 
          message: 'Appointment rescheduled successfully!',
          onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
          onCancel: null
        })
      }
    } catch (error) {
      console.error('❌ Error rescheduling appointment:', error)
      setAlert({
        show: true,
        type: 'error',
        title: 'Error',
        message: 'Failed to reschedule appointment. Please try again.',
        onConfirm: () =>
          setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
        onCancel: null
      })
    }
  }

  handleRescheduleSubmitRef.current = handleRescheduleSubmit

  // Handle change professional submit
  const handleChangeProfessionalSubmit = (updatedBooking, professionalIds) => {
    setRescheduleBookingOverride(updatedBooking)
    setRescheduleProfessionalIds(professionalIds)
    // Update reschedule booking data with new professional info
    setRescheduleBookingData(prev => ({
      ...prev,
      specialist: updatedBooking.specialist || prev.specialist,
      services: updatedBooking.services || prev.services
    }))
    setRescheduleStep(1) // Go to date/time step
  }

  // Handle view details - just for viewing
  const handleViewDetails = (booking) => {
    // This is handled by the expanded details section
  }

  // Handle remove booking (for local bookings only)
  const handleRemoveBooking = (bookingId) => {
    const updatedBookings = bookings.filter(b => b.id !== bookingId)
    setBookings(updatedBookings)
    localStorage.setItem('bookings', JSON.stringify(updatedBookings))
  }

  // Handle clear all cancelled
  const handleClearAllCancelled = () => {
    const cancelledIds = cancelledBookings.map(b => b.id)
    const updatedBookings = bookings.filter(b => !cancelledIds.includes(b.id))
    setBookings(updatedBookings)
    localStorage.setItem('bookings', JSON.stringify(updatedBookings))
  }

  // Handle book again - auto-select services and professionals
  const proceedBookAgain = async (booking, { unavailable = null, replaceUnavailable = false } = {}) => {
    const inactiveServiceIds = new Set((unavailable?.serviceIds || []).map(String))
    const inactiveProIds = new Set((unavailable?.professionalIds || []).map(String))

    let sourceServices = (booking.services || []).filter((service) => {
      if (!replaceUnavailable) return true
      const sid = service?.id || service?.service_id || service?.serviceId
      return !sid || !inactiveServiceIds.has(String(sid))
    })

    const needsServiceReplace = replaceUnavailable && inactiveServiceIds.size > 0

    if (sourceServices.length > 0) {
      try {
        sourceServices = await hydrateBookingServicesFromCatalog(
          sourceServices,
          getSelectedSalonId(),
        )
      } catch (error) {
        console.warn('Book Again service hydrate failed:', error?.message || error)
      }
    }

    const servicesWithProfessionals = sourceServices.map((service) => {
      const professional =
        service.professional ||
        (service.professional_id
          ? specialists.find((s) => String(s.id) === String(service.professional_id))
          : null)
      const proId = professional?.id || service.professional_id || null
      const proUnavailable =
        replaceUnavailable && proId && inactiveProIds.has(String(proId))

      return {
        id: service.id,
        name: service.name || 'Unknown Service',
        price: service.price || 0,
        duration: service.duration || '60 min',
        professional:
          !proUnavailable && professional
            ? {
                id: professional.id,
                name: professional.name,
                specialty: professional.role || professional.specialty,
              }
            : null,
        professional_id: !proUnavailable ? proId : null,
        category_id: service.category_id || null,
        category_name: service.category_name || null,
        needsProfessionalReplacement: !!proUnavailable,
      }
    })

    if (needsServiceReplace) {
      const anyPro = { id: 'any', name: 'Any Specialist' }
      const summary = servicesWithProfessionals.map((service) => ({
        service: {
          id: service.id,
          name: service.name,
          price: service.price,
          duration: service.duration,
          category_id: service.category_id,
          category_name: service.category_name,
        },
        professional: service.professional || anyPro,
      }))
      const removedNames = (unavailable?.serviceNames || []).filter(Boolean)
      const replaceServicesHint =
        removedNames.length > 0
          ? `${removedNames.join(', ')} ${removedNames.length === 1 ? 'is' : 'are'} no longer available. Add another service below to continue.`
          : 'Some services are no longer available. Add another service below to continue.'

      try {
        if (summary.length > 0) {
          localStorage.setItem('servicesBookingSummary', JSON.stringify(summary))
        } else {
          localStorage.removeItem('servicesBookingSummary')
        }
        sessionStorage.setItem('replaceServicesHint', replaceServicesHint)
      } catch (_) {
        /* ignore */
      }
      try {
        window.dispatchEvent(new CustomEvent('clearServicesBookingSummary'))
        if (summary.length > 0) {
          window.dispatchEvent(
            new CustomEvent('restoreServicesBookingSummary', { detail: summary }),
          )
        }
        window.dispatchEvent(
          new CustomEvent('showReplaceServicesHint', { detail: replaceServicesHint }),
        )
        window.dispatchEvent(new CustomEvent('expandServicesBookingCart'))
      } catch (_) {
        /* ignore */
      }

      const payload = {
        openCatalog: true,
        services: servicesWithProfessionals,
        specialist: anyPro,
        fromCancelled: true,
        replaceUnavailable: true,
        replaceServicesHint,
        cancelledAppointmentId: booking.id || null,
        cancelledAppointment: booking.id
          ? {
              id: booking.id,
              date: booking.date || booking.appointment_date || null,
              time: booking.time || null,
              start_time: booking.start_time || booking.time?.slot || booking.time || null,
              duration_minutes:
                booking.duration_minutes || booking.durationMinutes || null,
              duration: booking.duration || null,
              services: booking.services || [],
            }
          : null,
      }
      try {
        localStorage.setItem('bookAgainPayload', JSON.stringify(payload))
      } catch (error) {
        console.error('Failed to store book-again payload', error)
      }
      try {
        window.dispatchEvent(new CustomEvent('app:bookAgain', { detail: payload }))
      } catch (_) {
        /* ignore */
      }
      try {
        window.dispatchEvent(new CustomEvent('app:navigate', { detail: { to: '/services' } }))
      } catch (_) {
        /* ignore */
      }
      if (typeof scrollToServices === 'function') {
        try {
          scrollToServices()
        } catch (_) {
          /* ignore */
        }
      }
      return true
    }

    if (sourceServices.length === 0) {
      setAlert({
        show: true,
        type: 'warning',
        title: BOOKING_QUOTE_UNAVAILABLE_TITLE,
        message:
          'None of the original services are available anymore. Please choose services from the catalog.',
        onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
        onCancel: null,
      })
      return false
    }

    const professionalIds = [
      ...new Set(servicesWithProfessionals.map((s) => s.professional_id).filter(Boolean)),
    ]

    let selectedSpecialist = null
    if (professionalIds.length === 1) {
      selectedSpecialist =
        specialists.find((s) => String(s.id) === String(professionalIds[0])) || {
          id: professionalIds[0],
          name: 'Any Specialist',
        }
    } else if (professionalIds.length > 1) {
      selectedSpecialist = { id: 'any', name: 'Any Specialist' }
    } else if (replaceUnavailable) {
      selectedSpecialist = { id: 'any', name: 'Any Specialist' }
    } else {
      selectedSpecialist = booking.specialist || { id: 'any', name: 'Any Specialist' }
    }

    const needsReplacement =
      replaceUnavailable &&
      (inactiveProIds.size > 0 ||
        servicesWithProfessionals.some((s) => s.needsProfessionalReplacement))

    const payload = {
      services: servicesWithProfessionals,
      specialist: selectedSpecialist,
      fromCancelled: true,
      replaceUnavailable: !!replaceUnavailable,
      serviceBookingStep: needsReplacement ? 1 : 2,
      cancelledAppointmentId: booking.id || null,
      cancelledAppointment: booking.id
        ? {
            id: booking.id,
            date: booking.date || booking.appointment_date || null,
            time: booking.time || null,
            start_time: booking.start_time || booking.time?.slot || booking.time || null,
            duration_minutes:
              booking.duration_minutes || booking.durationMinutes || null,
            duration: booking.duration || null,
            services: booking.services || [],
          }
        : null,
    }
    try {
      localStorage.setItem('bookAgainPayload', JSON.stringify(payload))
    } catch (error) {
      console.error('Failed to store book-again payload', error)
    }
    try {
      window.dispatchEvent(new CustomEvent('app:bookAgain', { detail: payload }))
    } catch (_) {
      /* ignore */
    }
    try {
      window.dispatchEvent(new CustomEvent('app:navigate', { detail: { to: '/services' } }))
    } catch (_) {
      /* ignore */
    }
    if (typeof scrollToServices === 'function') {
      try {
        scrollToServices()
      } catch (_) {
        /* ignore */
      }
    }
    return true
  }

  const handleBookAgain = async (booking) => {
    if (isOfferDealBooking(booking)) {
      setAlert({
        show: true,
        type: 'warning',
        title: 'Unavailable',
        message: 'Offer packages cannot be booked again from cancelled or completed bookings.',
        onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
        onCancel: null,
      })
      return false
    }

    if (!booking || !booking.services || booking.services.length === 0) {
      alert('This appointment has no services to book again.')
      return false
    }

    let unavailable = null
    try {
      const salonId = getSelectedSalonId()
      const bookAgainProfessional =
        booking.specialist ||
        booking.professional ||
        booking.professionalData?.primary ||
        booking.professional_data?.primary ||
        null
      unavailable = await findUnavailableBookingItems({
        salonId,
        services: booking.services || [],
        professional: bookAgainProfessional,
      })
    } catch (error) {
      console.warn('Book Again catalog check failed:', error?.message || error)
    }

    if (unavailable?.message) {
      return new Promise((resolve) => {
        setAlert({
          show: true,
          type: 'confirm',
          title: BOOKING_QUOTE_UNAVAILABLE_TITLE,
          message: `${unavailable.shortMessage || unavailable.message}\n\nContinue to choose a different service or professional for this booking.`,
          confirmText: 'Replace & Book',
          cancelText: 'Not now',
          onConfirm: async () => {
            setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
            resolve(await proceedBookAgain(booking, { unavailable, replaceUnavailable: true }))
          },
          onCancel: () => {
            setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
            resolve(false)
          },
        })
      })
    }

    return proceedBookAgain(booking)
  }


  const sidebarProps = {
    // Favorites props
    favoriteTab,
    setFavoriteTab,
    favoriteServices,
    favoriteSpecialists,
    favoriteServicesWithAssociations,
    favoriteProfessionalsWithAssociations,
    favoriteAppointments,
    categories,
    currency,
    toggleFavorite,
    onBookNow: () => {
      // Always open All Services (/services), then close overlays via sidebar onClose.
      if (typeof scrollToServices === 'function') {
        scrollToServices()
      } else {
        window.dispatchEvent(new CustomEvent('app:navigate', { detail: { to: '/services' } }))
      }
    },
    setSelectedFavoriteSpecialist,
    setShowFavoriteModal,
    setBookingData,
    setShowServiceBooking,
    setServiceBookingStep,
    // Remove favorite appointment handler
    onRemoveFavoriteAppointment: async (appointmentFavoriteId) => {
      if (!user?.id) return
      
      try {
        const { removeAppointmentFromFavorites } = await import('../../../services/favoritesService')
        const result = await removeAppointmentFromFavorites(user.id, appointmentFavoriteId)
        
        if (result.success) {
          // Remove from state
          setFavoriteAppointments(prev => prev.filter(fav => fav.id !== appointmentFavoriteId))
          
          // Send notification
          try {
            await sendNotification(
              user.id,
              'Removed from Favorites',
              'You removed an appointment from your favorites.',
              NOTIFICATION_TYPES.FAVORITE_ADDED,
              appointmentFavoriteId
            )
          } catch (notifError) {
            console.warn('⚠️ Failed to send favorite notification:', notifError)
          }
          
          setAlert({
            show: true,
            type: 'success',
            title: 'Success',
            message: 'Appointment removed from favorites.'
          })
        } else {
          throw new Error(result.error)
        }
      } catch (error) {
        console.error('Error removing favorite appointment:', error)
        setAlert({
          show: true,
          type: 'error',
          title: 'Error',
          message: 'Failed to remove appointment from favorites. Please try again.'
        })
      }
    },
    // Bookings props
    bookingFilter,
    setBookingFilter,
    upcomingBookings,
    completedBookings,
    cancelledBookings,
    missedBookings,
    allBookings,
    appointments: appointments || [],
    refreshingAppointments,
    refreshAppointments,
    getFilteredBookings,
    calculateBookingTotal,
    calculateBookingDuration,
    formatDateForDisplay,
    formatTimeForDisplay,
    getPaymentStatus,
    isAppointmentExpired,
    isAppointmentAtLeastOneHourAway,
    canCancelAppointment,
    canRescheduleAppointment,
    getCancelBlockReason,
    getRescheduleBlockReason,
    getBookingProfessionalDisplay,
    getBookingProfessionalsForReview,
    getDealProfessionalsForReview,
    getDealReviewKey,
    parseServiceDuration,
    calculateServiceTimeRange,
    handleViewDetails,
    handleCancelAppointment,
    handleRemoveBooking,
    handleClearAllCancelled,
    handleReschedule,
    handleBookAgain,
    onPayOutstandingDues: (summary) => {
      if (typeof openOutstandingFeesPayment === 'function') {
        openOutstandingFeesPayment(summary)
      }
    },
    toggleBookingCollapse: (bookingId) => {
      setCollapsedBookings(prev => ({
        ...prev,
        [bookingId]: !prev[bookingId]
      }))
    },
    collapsedBookings,
    toggleReview: (bookingId, dealDays = null) => {
      setShowReviewForBooking(prev => {
        const opening = !prev[bookingId]
        if (opening) {
          let professionals = []
          if (String(bookingId).startsWith('deal:') && Array.isArray(dealDays)) {
            professionals = getDealProfessionalsForReview(dealDays)
          } else {
            const currentAllBookings = [
              ...(appointments || []).map(convertAppointmentToBooking),
              ...(bookings || []).filter(b => !appointments?.some(apt => apt.id === b.id)),
            ]
            const booking = currentAllBookings.find(b => b.id === bookingId)
            professionals = getBookingProfessionalsForReview(booking)
          }

          if (professionals.length > 0) {
            setActiveReviewTab(tabPrev => ({
              ...tabPrev,
              [bookingId]: tabPrev[bookingId] || professionals[0].id,
            }))
            setReviewData(dataPrev => {
              const existing = dataPrev[bookingId] || {}
              const nextForBooking = { ...existing }
              professionals.forEach((p) => {
                if (!nextForBooking[p.id]) {
                  nextForBooking[p.id] = { rating: 0, comment: '' }
                }
              })
              return { ...dataPrev, [bookingId]: nextForBooking }
            })
          }

          // Keep deal day professionals mapping for submit
          if (String(bookingId).startsWith('deal:') && Array.isArray(dealDays)) {
            setPackageReviewDays(prev => ({ ...prev, [bookingId]: dealDays }))
          }
        }
        return {
          ...prev,
          [bookingId]: opening,
        }
      })
    },
    activeReviewTab,
    setActiveReviewProfessional: (bookingId, professionalId) => {
      setActiveReviewTab(prev => ({
        ...prev,
        [bookingId]: professionalId,
      }))
    },
    handleReviewRating: (bookingId, rating, professionalId) => {
      if (!professionalId) return
      setReviewData(prev => ({
        ...prev,
        [bookingId]: {
          ...(prev[bookingId] || {}),
          [professionalId]: {
            ...(prev[bookingId]?.[professionalId] || { rating: 0, comment: '' }),
            rating,
          },
        },
      }))
    },
    handleReviewComment: (bookingId, comment, professionalId) => {
      if (!professionalId) return
      setReviewData(prev => ({
        ...prev,
        [bookingId]: {
          ...(prev[bookingId] || {}),
          [professionalId]: {
            ...(prev[bookingId]?.[professionalId] || { rating: 0, comment: '' }),
            comment,
          },
        },
      }))
    },
    submittingReviewBookingId,
    cancellingBookingId,
    // Notifications props
    notificationFeed,
    markAllNotificationsRead,
    unreadNotificationCount,
    onDeclineReassignment: handleDeclineReassignment,
    onKeepAppointment: handleKeepAppointment,
    onNotificationClick: handleNotificationClick,
    processingNotificationId,
    handleSubmitReview: async (bookingId) => {
      // Prevent multiple submissions
      if (submittingReviewBookingId === bookingId) {
        return
      }

      const isDealReview = String(bookingId).startsWith('deal:')
      const currentAllBookings = [
        ...(appointments || []).map(convertAppointmentToBooking),
        ...(bookings || []).filter(b => {
          return !appointments?.some(apt => apt.id === b.id)
        })
      ]

      let professionals = []
      let dayBookings = []

      if (isDealReview) {
        dayBookings = packageReviewDays[bookingId] || []
        if (dayBookings.length === 0) {
          const groupId = String(bookingId).replace(/^deal:/, '')
          dayBookings = currentAllBookings.filter(
            (b) => String(b.group_booking_id || '') === String(groupId)
          )
        }
        const fullGroup =
          dayBookings[0]
            ? findDealSiblingBookings(dayBookings[0], currentAllBookings, { includeCancelled: true })
            : dayBookings
        if (!areAllPackageVisitsCompleted(fullGroup)) {
          setAlert({
            show: true,
            type: 'warning',
            title: 'Reviews unavailable',
            message: 'You can leave a review after all package visits are completed.',
          })
          return
        }
        dayBookings = fullGroup
        professionals = getDealProfessionalsForReview(dayBookings)
      } else {
        const booking = currentAllBookings.find(b => b.id === bookingId)
        if (!booking) {
          setAlert({ show: true, type: 'error', title: 'Error', message: 'Appointment not found' })
          return
        }
        dayBookings = [booking]
        professionals = getBookingProfessionalsForReview(booking)
      }

      if (professionals.length === 0) {
        setAlert({ show: true, type: 'error', title: 'Error', message: 'Professional information not found' })
        return
      }

      const appointmentReviews = reviewData[bookingId] || {}
      const incomplete = professionals.filter((p) => {
        const entry = appointmentReviews[p.id]
        const hasRating = entry && entry.rating > 0
        const hasText = entry && String(entry.comment || '').trim().length > 0
        return !hasRating || !hasText
      })

      if (incomplete.length > 0) {
        setAlert({
          show: true,
          type: 'warning',
          title: 'Complete All Reviews',
          message:
            professionals.length > 1
              ? 'Please rate and write a short review for each professional before submitting.'
              : 'Please select a rating and write a short review.',
        })
        return
      }

      setSubmittingReviewBookingId(bookingId)

      try {
        const reviewerName = profile
          ? `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || user?.email?.split('@')[0] || 'Anonymous'
          : user?.user_metadata?.first_name && user?.user_metadata?.last_name
          ? `${user.user_metadata.first_name} ${user.user_metadata.last_name}`
          : user?.email?.split('@')[0] || 'Anonymous'

        const reviewerAvatar = profile?.profile_image_url || user?.user_metadata?.avatar_url || user?.user_metadata?.picture || null

        const createdReviews = []
        for (const professional of professionals) {
          const entry = appointmentReviews[professional.id]
          const statusOf = (d) => String(d?.status || '').toLowerCase()
          const isCompleted = (d) => statusOf(d) === 'completed'
          const isCancelledLike = (d) =>
            ['cancelled', 'canceled', 'no_show', 'missed'].includes(statusOf(d))
          const matches = dayBookings.filter((d) =>
            getBookingProfessionalsForReview(d).some((p) => String(p.id) === String(professional.id))
          )
          // Never attach to cancelled reschedule leftovers — API rejects non-completed
          const linkedDay =
            matches.find(isCompleted) ||
            matches.find((d) => !isCancelledLike(d)) ||
            dayBookings.find(isCompleted) ||
            null

          const appointmentId = linkedDay?.id
          if (!appointmentId) {
            setAlert({
              show: true,
              type: 'error',
              title: 'Error',
              message: `Could not link review for ${professional.name} to a completed appointment day.`,
            })
            return
          }

          const { hasReviewed } = await hasUserReviewedProfessionalForAppointment(
            user.id,
            appointmentId,
            professional.id
          )
          if (hasReviewed) {
            createdReviews.push({
              professional_id: professional.id,
              rating: entry.rating,
              comment: entry.comment || '',
              date: new Date().toISOString(),
              appointment_id: appointmentId,
            })
            continue
          }

          const reviewPayload = {
            user_id: user.id,
            professional_id: professional.id,
            appointment_id: appointmentId,
            rating: entry.rating,
            review_text: entry.comment || null,
            reviewer_name: reviewerName,
            reviewer_avatar: reviewerAvatar,
            is_verified: true,
            salon_id: linkedDay.salon_id || linkedDay.salonId || salonId || null,
          }

          const result = await createReview(reviewPayload)
          if (result.error) {
            console.error('❌ Error creating review:', result.error)
            setAlert({
              show: true,
              type: 'error',
              title: 'Error',
              message: result.error.message || `Failed to submit review for ${professional.name}. Please try again.`,
            })
            return
          }

          createdReviews.push({
            professional_id: professional.id,
            rating: entry.rating,
            comment: entry.comment || '',
            date: new Date().toISOString(),
            appointment_id: appointmentId,
          })

          try {
            await recomputeAndPersistProfessionalRating(professional.id)
          } catch (ratingError) {
            console.error('❌ Error recomputing professional rating:', ratingError)
          }
        }

        try {
          const names = professionals.map((p) => p.name).join(', ')
          await sendNotification(
            user.id,
            'Review Submitted',
            `Thank you for your review! Your feedback for ${names} has been submitted.`,
            NOTIFICATION_TYPES.PROFILE_UPDATED,
            dayBookings[0]?.id || bookingId
          )
        } catch (notifError) {
          console.warn('⚠️ Failed to send review notification:', notifError)
        }

        // Attach reviews onto affected day bookings/appointments
        const reviewsByAppointment = createdReviews.reduce((acc, review) => {
          const aid = review.appointment_id
          if (!acc[aid]) acc[aid] = []
          acc[aid].push(review)
          return acc
        }, {})

        const updatedBookings = bookings.map((b) => {
          const dayReviews = reviewsByAppointment[b.id]
          if (!dayReviews) return b
          return {
            ...b,
            reviews: [...(Array.isArray(b.reviews) ? b.reviews : []), ...dayReviews],
            review: {
              rating: dayReviews[0].rating,
              comment: dayReviews[0].comment,
              date: dayReviews[0].date,
            },
            updatedAt: new Date().toISOString(),
          }
        })
        setBookings(updatedBookings)
        localStorage.setItem('bookings', JSON.stringify(updatedBookings))

        if (appointments && setAppointments) {
          const updatedAppointments = appointments.map((apt) => {
            const dayReviews = reviewsByAppointment[apt.id]
            if (!dayReviews) return apt
            return {
              ...apt,
              reviews: [...(Array.isArray(apt.reviews) ? apt.reviews : []), ...dayReviews],
              review: {
                rating: dayReviews[0].rating,
                comment: dayReviews[0].comment,
                date: dayReviews[0].date,
              },
            }
          })
          setAppointments(updatedAppointments)
        }

        await refreshAppointments()

        setShowReviewForBooking(prev => ({
          ...prev,
          [bookingId]: false
        }))

        setReviewData(prev => {
          const next = { ...prev }
          delete next[bookingId]
          return next
        })
        setActiveReviewTab(prev => {
          const next = { ...prev }
          delete next[bookingId]
          return next
        })
        setPackageReviewDays(prev => {
          const next = { ...prev }
          delete next[bookingId]
          return next
        })

        setAlert({
          show: true,
          type: 'success',
          title: 'Success',
          message:
            professionals.length > 1
              ? `Your ${professionals.length} reviews have been submitted successfully!`
              : 'Review submitted successfully!',
        })
      } catch (error) {
        console.error('❌ Exception submitting review:', error)
        setAlert({
          show: true,
          type: 'error',
          title: 'Error',
          message: error.message || 'An unexpected error occurred. Please try again.'
        })
      } finally {
        setSubmittingReviewBookingId(null)
      }
    },
    showReviewForBooking,
    reviewData
  }


  return {
    sidebarProps,
    alert,
    setAlert,
    showRescheduleModal,
    setShowRescheduleModal,
    rescheduleStep,
    setRescheduleStep,
    selectedBooking,
    rescheduleBookingData,
    setRescheduleBookingData,
    setRescheduleBookingOverride,
    setRescheduleProfessionalIds,
    allBookings,
    unreadNotificationCount,
    handleRescheduleSubmit,
    specialists,
    categories,
  }
}

export { useNavigationWrapper }
export default useNavigationWrapper
