import { useState, useEffect, useRef } from 'react'
import {
  convertAppointmentToBooking,
  parseAppointmentDateTime,
  formatTimeFromDB,
  formatDateForDisplay,
  formatTimeForDisplay,
  calculateBookingDuration,
  getPaymentStatus,
  isAppointmentExpired,
  isAppointmentAtLeastOneHourAway,
  getBookingProfessionalDisplay,
  normalizeRescheduleClosedBookings,
  findDealSiblingBookings,
  getDealPrimaryBooking,
  getGroupBookingId,
} from '../dashboardUtils'
import { belongsToSalon, getSelectedSalonId } from '../../../utils/salonScope'
import {
  findUnavailableBookingItems,
  hydrateBookingServicesFromCatalog,
  BOOKING_QUOTE_UNAVAILABLE_TITLE,
} from '../../../utils/bookingQuote'
import {
  fetchCancelPreview,
  fetchCancelGroupPreview,
  fetchReschedulePreview,
  feeInfoFromPreview,
} from '../../../utils/cancelPolicy'
import { resolveCollectionMode } from '../../../utils/visitShareAmount'
import {
  getUserAppointments,
  updateAppointmentStatus,
  createAppointment,
  closeAppointmentForReschedule,
  cancelAppointmentsByGroupBookingId,
  cancelMainBooking,
} from '../../../services/appointmentService'
import { getMainBookingType, getMainId, getMainReferenceId } from '../../../utils/mainBookingDisplay'
import {
  getReviewsByUser,
  createReview,
  recomputeAndPersistProfessionalRating,
} from '../../../services/reviewService'
import { sendNotification, NOTIFICATION_TYPES, appendAdminCancellationReason } from '../../../services/notificationService'
import { processRefund } from '../../../services/refundService'
import { formatPrice, getCurrencySymbol } from '../../../utils/currencyUtils'
import { isDemoMode } from '../../../utils/demoMode'
import { api } from '../../../services/apiClient'
import { stripServiceScheduleTimes } from '../../../utils/rescheduleSlotRules'

export function useDashboardBookings({
  user,
  bookings,
  setBookings,
  appointments,
  setAppointments,
  salonId,
  salonIdRef,
  cancellationPolicy,
  reschedulePolicy,
  currency,
  specialists,
  setAlert,
  onBookNow,
  refreshProfessionals,
  navigate,
  setFavoriteAppointments = null,
  location = null,
}) {
  const [selectedBooking, setSelectedBooking] = useState(null)
  const [showReviewForBooking, setShowReviewForBooking] = useState({})
  const [refreshingAppointments, setRefreshingAppointments] = useState(false)
  const [reviewData, setReviewData] = useState({})
  const [submittingReviewBookingId, setSubmittingReviewBookingId] = useState(null)
  const [showRescheduleModal, setShowRescheduleModal] = useState(false)
  const [rescheduleStep, setRescheduleStep] = useState('choose')
  const [rescheduleBookingOverride, setRescheduleBookingOverride] = useState(null)
  const [rescheduleProfessionalIds, setRescheduleProfessionalIds] = useState([])
  const cancelInFlightRef = useRef(false)
  const [collapsedBookings, setCollapsedBookings] = useState({})

  const [bookingFilter, setBookingFilter] = useState('upcoming')
  
  // Previously: auto-updated expired appointments to "no_show" (missed).
  // Now: we do NOT auto-change statuses based on time; only the admin panel
  // should change status to "no_show"/"missed". This function is kept as a
  // no-op for backwards compatibility.
  const updateExpiredAppointments = async (appointmentsData) => {
    return appointmentsData
  }

  // Refresh appointments from database and check for reviews
  const refreshAppointments = async () => {
    if (!user?.id || !setAppointments) return
    const requestedSalonId = salonIdRef.current
    
    try {
      setRefreshingAppointments(true)
      console.log('🔄 Refreshing appointments from database...')
      const result = await getUserAppointments(user.id, { upcomingOnly: false, salonId: requestedSalonId })
      if (requestedSalonId !== salonIdRef.current) return
      if (result.success) {
        let appointmentsData = result.data || []
        
        // Check and update expired appointments to "missed" status
        appointmentsData = await updateExpiredAppointments(appointmentsData)
        
        // Fetch user reviews to mark appointments as reviewed
        const reviewsResult = await getReviewsByUser(user.id)
        if (reviewsResult.data && reviewsResult.data.length > 0) {
          // Create a map of appointment_id -> review
          const reviewsMap = {}
          reviewsResult.data.forEach(review => {
            if (review.appointment_id) {
              reviewsMap[review.appointment_id] = {
                rating: review.rating,
                comment: review.review_text || '',
                date: review.created_at
              }
            }
          })
          
          // Mark appointments as reviewed if review exists
          appointmentsData = appointmentsData.map(apt => {
            if (reviewsMap[apt.id]) {
              return { ...apt, review: reviewsMap[apt.id] }
            }
            return apt
          })
        }
        
        setAppointments(appointmentsData)
        console.log('✅ Refreshed', appointmentsData.length, 'appointments')
      } else {
        console.error('❌ Error refreshing appointments:', result.error)
      }
    } catch (error) {
      console.error('❌ Exception refreshing appointments:', error)
    } finally {
      setRefreshingAppointments(false)
    }
  }
  
  // Refresh appointments when user changes (for sidebar)
  useEffect(() => {
    if (user?.id && setAppointments) {
      setAppointments([])
      refreshAppointments()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, salonId]) // Refresh when user or branch changes

  // Refresh favorite appointments when Dashboard mounts or when navigating to it
  useEffect(() => {
    const refreshFavoriteAppointments = async () => {
      if (!user?.id || typeof setFavoriteAppointments !== 'function') return
      
      try {
        const { getFavoriteAppointments } = await import('../../../services/favoritesService')
        const appointmentsResult = await getFavoriteAppointments(user.id)
        if (appointmentsResult.data) {
          setFavoriteAppointments(appointmentsResult.data || [])
          console.log('✅ Refreshed favorite appointments:', appointmentsResult.data.length)
        }
      } catch (error) {
        console.error('❌ Error refreshing favorite appointments:', error)
      }
    }
    
    refreshFavoriteAppointments()
  }, [user?.id, salonId, setFavoriteAppointments, location?.pathname]) // Refresh when user, branch, or route changes
  
  
  // Combine and deduplicate (database appointments take priority)
  const allBookings = normalizeRescheduleClosedBookings(
    [
      ...(appointments || []).map(convertAppointmentToBooking),
      ...(bookings || []).filter(b => {
        // Only include local bookings that aren't in database appointments
        return !appointments?.some(apt => apt.id === b.id)
      })
    ].filter((b) => belongsToSalon(b, salonId)),
  )
  const upcomingBookings = allBookings.filter(b => {
    // Exclude missed/cancelled/completed; show all other statuses as upcoming,
    // even if their time is in the past (admin controls missed status).
    if (b.status === 'no_show' || b.status === 'missed') return false
    if (b.status === 'completed' || b.status === 'cancelled') return false
    const isActiveStatus = b.status === 'upcoming' || b.status === 'confirmed' || b.status === 'pending'
    return isActiveStatus
  }).sort((a, b) => {
    const aDate = parseAppointmentDateTime(a)
    const bDate = parseAppointmentDateTime(b)
    return (aDate ? aDate.getTime() : 0) - (bDate ? bDate.getTime() : 0)
  })
  
  const completedBookings = allBookings.filter(b => b.status === 'completed').sort((a, b) => {
    const aDate = parseAppointmentDateTime(a)
    const bDate = parseAppointmentDateTime(b)
    return (bDate ? bDate.getTime() : 0) - (aDate ? aDate.getTime() : 0)
  })
  // Include reschedule-closed rows (label: Rescheduled) so the old visit appears in Cancelled.
  const cancelledBookings = allBookings.filter((b) => b.status === 'cancelled').sort((a, b) => {
    const aDate = parseAppointmentDateTime(a)
    const bDate = parseAppointmentDateTime(b)
    return (bDate ? bDate.getTime() : 0) - (aDate ? aDate.getTime() : 0)
  })
  const missedBookings = allBookings.filter(b => {
    // Only include appointments explicitly marked as "no_show" or "missed"
    // (set by the admin panel). Do NOT auto-move expired ones here.
    return b.status === 'no_show' || b.status === 'missed'
  }).sort((a, b) => {
    const aDate = parseAppointmentDateTime(a)
    const bDate = parseAppointmentDateTime(b)
    return (bDate ? bDate.getTime() : 0) - (aDate ? aDate.getTime() : 0)
  })
  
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
  
  // Helper functions for cancellation policy — prefer server preview cache
  const [policyPreviewById, setPolicyPreviewById] = useState({})

  // Key by upcoming ids (not length) so post-reschedule replacements refetch fees
  const upcomingPolicyIdsKey = (allBookings || [])
    .filter(
      (b) =>
        b?.id &&
        (b.status === 'upcoming' || b.status === 'confirmed' || b.status === 'pending'),
    )
    .map((b) => String(b.id))
    .sort()
    .join('|')

  useEffect(() => {
    const upcoming = (allBookings || []).filter(
      (b) =>
        b?.id &&
        (b.status === 'upcoming' || b.status === 'confirmed' || b.status === 'pending'),
    )
    if (!upcoming.length) return undefined
    let cancelled = false
    ;(async () => {
      const next = {}
      await Promise.all(
        upcoming.slice(0, 20).map(async (b) => {
          const [cancel, reschedule] = await Promise.all([
            fetchCancelPreview(b.id),
            fetchReschedulePreview(b.id),
          ])
          if (cancelled) return
          next[b.id] = {
            cancel,
            reschedule: reschedule
              ? { ...reschedule, feeAlreadyPaid: false }
              : reschedule,
          }
        }),
      )
      if (!cancelled) setPolicyPreviewById(next)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upcomingPolicyIdsKey])

  const canCancelAppointment = (booking) => {
    if (!booking) return false
    const cached = policyPreviewById[booking.id]?.cancel
    if (cached) return Boolean(cached.canCancel)
    return false
  }

  const canRescheduleAppointment = (booking) => {
    if (!booking) return false
    const cached = policyPreviewById[booking.id]?.reschedule
    if (cached) return Boolean(cached.canReschedule)
    return false
  }

  const getCancellationFeeInfo = (booking) => {
    // Prefer cancel-preview API fields (display only); do not invent fee math locally
    if (!booking) return { appliesFee: false, feePercentage: 0, feeAmountUSD: 0 }
    const cached = policyPreviewById[booking.id]?.cancel
    if (cached) {
      const info = feeInfoFromPreview(cached)
      return {
        appliesFee: info.appliesFee,
        feePercentage: cached.policy?.fee_percentage ?? 0,
        feeAmountUSD: info.feeAmountUSD,
        refundAmountUSD: info.refundAmountUSD,
        collectionMode: info.collectionMode,
        visitShareAmount: info.visitShareAmount,
        usedVisitShare: info.usedVisitShare,
      }
    }
    return { appliesFee: false, feePercentage: 0, feeAmountUSD: 0 }
  }

  // Get cancel block reason — prefer server preview (match usePolicyPreviews / mobile)
  const getCancelBlockReason = (booking) => {
    if (!booking) return 'invalid'
    const cached = policyPreviewById[booking.id]?.cancel
    if (cached) {
      if (cached.canCancel) return 'none'
      if (cached.offerBlocks) return 'offerBlocked'
      if (cached.cutoffBlocked) return 'cutoff'
      if (cached.hoursUntil != null && Number(cached.hoursUntil) <= 0) return 'past'
      return 'blocked'
    }
    return 'none'
  }

  // Get reschedule block reason — prefer server preview
  const getRescheduleBlockReason = (booking) => {
    if (!booking) return 'invalid'
    const cached = policyPreviewById[booking.id]?.reschedule
    if (cached) {
      if (!cached.canReschedule) {
        if (cached.offerBlocks) return 'offerBlocked'
        if (cached.cutoffBlocked) return 'cutoff'
        if (cached.maxReached) return 'maxReschedules'
        if (cached.hoursUntil != null && Number(cached.hoursUntil) <= 0) return 'past'
        return 'blocked'
      }
      return 'none'
    }
    return 'none'
  }

  // Get reschedule fee info from server preview
  const getRescheduleFeeInfo = (booking) => {
    const noFee = { appliesFee: false, feePercentage: 0, feeAmount: 0, currencySymbol: currency || 'USD' }
    if (!booking) return noFee
    const cached = policyPreviewById[booking.id]?.reschedule
    if (cached) {
      const info = feeInfoFromPreview(cached)
      return {
        appliesFee: info.appliesFee,
        feePercentage: cached.policy?.fee_percentage ?? 0,
        feeAmount: info.feeAmountUSD,
        currencySymbol: currency || 'USD',
      }
    }
    return noFee
  }
  
  const handleCancelAppointment = async (bookingId, options = {}) => {
    // Find the booking
    const booking = allBookings.find(b => b.id === bookingId)
    if (!booking) return
    
    const siblings = findDealSiblingBookings(booking, allBookings)
    const isDealGroup = siblings.length > 1
    const isOfferPackage = Boolean(booking.offer_id || booking.package_manage_mode === 'all')
    const shouldCancelGroup = options.cancelGroup !== undefined
      ? options.cancelGroup
      : (isDealGroup && isOfferPackage)

    const targetBooking = shouldCancelGroup
      ? (getDealPrimaryBooking(siblings) || booking)
      : booking

    // Check if cancellation is allowed
    const policyBooking = shouldCancelGroup
      ? ([...siblings].sort((a, b) => {
          const da = parseAppointmentDateTime(a)?.getTime() || 0
          const db = parseAppointmentDateTime(b)?.getTime() || 0
          return da - db
        })[0] || booking)
      : booking

    if (!canCancelAppointment(policyBooking)) {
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
        message: shouldCancelGroup
          ? `Cancellation is not available for this package. The earliest day is scheduled for ${formattedDateTime}.`
          : `Cancellation is not available for this appointment. This appointment is scheduled for ${formattedDateTime}.`,
        onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
        onCancel: null
      })
      return
    }
    
    // Get cancellation fee info — prefer group cancel-preview (visit-share aggregate)
    let feeInfo = getCancellationFeeInfo(targetBooking)
    const groupIdForPreview = getGroupBookingId(targetBooking)
    if (shouldCancelGroup && groupIdForPreview) {
      const groupPreview = await fetchCancelGroupPreview(groupIdForPreview)
      if (groupPreview) {
        const info = feeInfoFromPreview(groupPreview)
        feeInfo = {
          appliesFee: info.appliesFee,
          feePercentage: groupPreview.policy?.fee_percentage ?? feeInfo.feePercentage ?? 0,
          feeAmountUSD: info.feeAmountUSD,
          refundAmountUSD: info.refundAmountUSD,
          collectionMode: info.collectionMode,
          visitShareAmount: info.visitShareAmount,
          usedVisitShare: info.usedVisitShare,
        }
      } else if (siblings.length > 1) {
        let totalFeeAmount = 0
        let totalRefund = 0
        let maxFeePercentage = 0
        let hasFee = false
        siblings.forEach((s) => {
          const info = getCancellationFeeInfo(s)
          if (info.appliesFee) {
            hasFee = true
            totalFeeAmount += Number(info.feeAmount ?? info.feeAmountUSD) || 0
            totalRefund += Number(info.refundAmountUSD) || 0
            maxFeePercentage = Math.max(maxFeePercentage, Number(info.feePercentage) || 0)
          }
        })
        if (hasFee) {
          feeInfo = {
            ...feeInfo,
            appliesFee: true,
            feePercentage: maxFeePercentage || feeInfo.feePercentage,
            feeAmountUSD: totalFeeAmount,
            refundAmountUSD: totalRefund || feeInfo.refundAmountUSD,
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
    const serviceNames = (targetBooking.services || []).map(s => s.name || s.service_name).filter(Boolean).join(', ') || 'N/A'
    
    // Settlement copy from preview collectionMode (card_retention vs outstanding)
    const isCardPaid = shouldCancelGroup
      ? siblings.some(
          (s) =>
            (s.payment_method === 'card' || s.paymentMethod === 'card' || Boolean(s.payment_intent_id)) &&
            (s.payment_status === 'paid' || s.paymentStatus === 'paid')
        )
      : (targetBooking.payment_method === 'card' || targetBooking.paymentMethod === 'card' || Boolean(targetBooking.payment_intent_id)) &&
        (targetBooking.payment_status === 'paid' || targetBooking.paymentStatus === 'paid')
    const collectionMode = resolveCollectionMode(feeInfo, { isCardPaid })
    const feeAmountLabel = feeInfo.feeAmountUSD
      ? ` (about ${formatPrice(feeInfo.feeAmountUSD, currency)})`
      : ''
    const feeText =
      collectionMode === 'card_retention' && feeInfo.appliesFee
        ? `\n\nA late cancellation fee of ${feeInfo.feePercentage}%${feeAmountLabel} will be applied. The remaining amount will be refunded to your original payment method.`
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
      message = `Cancel this visit on ${formattedDate} at ${formattedTime}${serviceNames !== 'N/A' ? ` (${serviceNames})` : ''}?${feeText}\n\nOther visits in your booking will remain active.\n\nThis cannot be undone.`
    }

    setAlert({
      show: true,
      type: 'confirm',
      title: alertTitle,
      message,
      onConfirm: async () => {
        try {
          const groupId = getGroupBookingId(targetBooking)
          // Campaign demo: cancel in the local store, no refund and no DB write
          if (isDemoMode()) {
            if (shouldCancelGroup && isDealGroup && groupId) {
              await cancelAppointmentsByGroupBookingId(groupId)
            } else {
              await updateAppointmentStatus(targetBooking.id, 'cancelled')
            }
            if (typeof refreshAppointments === 'function') {
              await refreshAppointments()
            }
            setAlert({
              show: true,
              type: 'success',
              title: shouldCancelGroup ? 'Package Cancelled' : 'Appointment Cancelled',
              message: 'Cancelled in this demo session only — nothing was changed in the database.',
              onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
              onCancel: null
            })
            return
          }

          // Check if this is a database appointment
          const dbAppointment = appointments?.find(apt => apt.id === targetBooking.id)
          
          if (dbAppointment) {
            const isCardPaid =
              siblings.some(
                (s) =>
                  (s?.payment_method === 'card' || s?.paymentMethod === 'card' || Boolean(s?.payment_intent_id)) &&
                  (s?.payment_status === 'paid' || s?.paymentStatus === 'paid')
              ) ||
              Boolean(
                (targetBooking.payment_method === 'card' || targetBooking.paymentMethod === 'card' || Boolean(targetBooking.payment_intent_id)) &&
                (targetBooking.payment_status === 'paid' || targetBooking.paymentStatus === 'paid')
              )

            let cancelled = null
            if (shouldCancelGroup && isDealGroup && groupId) {
              const mainKey =
                getMainReferenceId(targetBooking) ||
                getMainId(targetBooking) ||
                getMainReferenceId(siblings[0]) ||
                getMainId(siblings[0]) ||
                null
              const isPackageMain =
                getMainBookingType(targetBooking) === 'package' ||
                getMainBookingType(siblings[0]) === 'package' ||
                Boolean(targetBooking?.offer_id || siblings.some((s) => s?.offer_id))
              cancelled =
                mainKey && isPackageMain
                  ? await cancelMainBooking(mainKey, {
                      reason: 'requested_by_customer',
                      applyPolicy: true,
                      groupBookingId: groupId,
                    })
                  : await cancelAppointmentsByGroupBookingId(groupId, {
                      primaryAppointmentId: targetBooking.id,
                      reason: 'requested_by_customer',
                      applyPolicy: true,
                    })
              for (const sib of siblings) {
                if (sib?.id && !cancelled?.cancelledIds?.includes(sib.id)) {
                  await processRefund(sib.id, 'requested_by_customer')
                }
              }
            } else {
              cancelled = await processRefund(targetBooking.id, 'requested_by_customer')
            }

            if (!cancelled?.success) {
              throw new Error(cancelled?.error || 'Failed to cancel appointment')
            }

            const serverFee = cancelled.fee || cancelled.data?.fee || null
            const feeAmountUSD = Number(cancelled.feeAmountUSD ?? serverFee?.feeAmount ?? 0)
            const refundAmountUSD = Number(cancelled.refundAmountUSD ?? serverFee?.refundAmount ?? 0)
            const appliesFee = feeAmountUSD > 0
            const data = cancelled.data || { id: targetBooking.id, status: 'cancelled' }

            try {
              const servicesList = shouldCancelGroup && isDealGroup
                ? siblings.flatMap((d) => (d.services || []).map((s) => s.name)).filter(Boolean).join(', ') || 'your services'
                : targetBooking.services?.map(s => s.name).join(', ') || 'your services'
              const professionalName = getBookingProfessionalDisplay(targetBooking) || 'your specialist'
              let notificationMessage = shouldCancelGroup && isDealGroup
                ? `Your ${siblings.length}-day package (${servicesList}) has been cancelled.`
                : `Your appointment for ${servicesList} with ${professionalName} on ${formattedDate} at ${formattedTime} has been cancelled.`

              if (isCardPaid && refundAmountUSD > 0) {
                if (appliesFee) {
                  notificationMessage += ` A refund of ${formatPrice(refundAmountUSD, currency)} has been processed (cancellation fee of ${formatPrice(feeAmountUSD, currency)} applied).`
                } else {
                  notificationMessage += ` A full refund of ${formatPrice(refundAmountUSD, currency)} has been processed.`
                }
              }
              notificationMessage = appendAdminCancellationReason(
                notificationMessage,
                data?.admin_cancellation_reason
              )

              await sendNotification(
                user.id,
                shouldCancelGroup ? 'Package Cancelled' : 'Appointment Cancelled',
                notificationMessage,
                NOTIFICATION_TYPES.APPOINTMENT_CANCELLED,
                targetBooking.id
              )
            } catch (notifError) {
              console.warn('⚠️ Failed to send cancellation notification (Dashboard):', notifError)
            }

            if (user?.id && setAppointments) {
              const appointmentsResult = await getUserAppointments(user.id, { upcomingOnly: false })
              if (appointmentsResult.success) {
                setAppointments(appointmentsResult.data || [])
              }
            }

            let successMessage = shouldCancelGroup && isDealGroup
              ? `All ${siblings.length} days of this package were cancelled successfully.`
              : 'Appointment visit cancelled successfully.'
            if (isCardPaid && refundAmountUSD > 0) {
              if (appliesFee) {
                successMessage += ` Refund of ${formatPrice(refundAmountUSD, currency)} processed (cancellation fee of ${formatPrice(feeAmountUSD, currency)} applied).`
              } else {
                successMessage += ` Full refund of ${formatPrice(refundAmountUSD, currency)} processed.`
              }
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
              title: shouldCancelGroup ? 'Package Cancelled' : 'Appointment Cancelled',
              message: successMessage,
              onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
              onCancel: null
            })
          } else {
            // Update local booking
        const updatedBookings = bookings.map(booking => 
          booking.id === bookingId 
            ? { ...booking, status: 'cancelled', statusUpdatedAt: new Date().toISOString() }
            : booking
        )
        setBookings(updatedBookings)
        localStorage.setItem('bookings', JSON.stringify(updatedBookings))
            setAlert({
              show: true,
              type: 'success',
              title: 'Appointment Cancelled',
              message: 'Appointment cancelled successfully.',
              onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
              onCancel: null
            })
          }
          
        setSelectedBooking(null)
        } catch (error) {
          console.error('❌ Error cancelling appointment:', error)
          setAlert({
            show: true,
            type: 'error',
            title: 'Error',
            message: 'An error occurred while cancelling the appointment. Please try again.',
            onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
            onCancel: null
          })
        }
      },
      onCancel: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
    })
  }

  const handleRemoveBooking = (bookingId) => {
    const booking = bookings.find(b => b.id === bookingId)
    const statusLabel = booking?.status ? `${booking.status.charAt(0).toUpperCase()}${booking.status.slice(1)}` : ''
    
    setAlert({
      show: true,
      type: 'confirm',
      title: 'Remove Appointment',
      message: `This will permanently remove the appointment${statusLabel ? ` from your ${statusLabel} list` : ''}. Continue?`,
      onConfirm: () => {
        const updatedBookings = bookings.filter(b => b.id !== bookingId)
        setBookings(updatedBookings)
        localStorage.setItem('bookings', JSON.stringify(updatedBookings))
        setSelectedBooking(null)
        setShowReviewForBooking(prev => {
          const next = { ...prev }
          delete next[bookingId]
          return next
        })
        setReviewData(prev => {
          const next = { ...prev }
          delete next[bookingId]
          return next
        })
        setCollapsedBookings(prev => {
          const next = { ...prev }
          delete next[bookingId]
          return next
        })
        setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
      },
      onCancel: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
    })
  }

  const handleClearAllCancelled = () => {
    setAlert({
      show: true,
      type: 'confirm',
      title: 'Clear All Cancelled Appointments',
      message: `This will permanently remove all ${cancelledBookings.length} cancelled appointment${cancelledBookings.length !== 1 ? 's' : ''}. This action cannot be undone. Continue?`,
      onConfirm: () => {
        const cancelledIds = cancelledBookings.map(b => b.id)
        const updatedBookings = bookings.filter(b => !cancelledIds.includes(b.id))
        setBookings(updatedBookings)
        localStorage.setItem('bookings', JSON.stringify(updatedBookings))
        
        // Clean up related state for removed bookings
        setShowReviewForBooking(prev => {
          const next = { ...prev }
          cancelledIds.forEach(id => delete next[id])
          return next
        })
        setReviewData(prev => {
          const next = { ...prev }
          cancelledIds.forEach(id => delete next[id])
          return next
        })
        setCollapsedBookings(prev => {
          const next = { ...prev }
          cancelledIds.forEach(id => delete next[id])
          return next
        })
        
        setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
      },
      onCancel: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
    })
  }

  const toggleBookingCollapse = (bookingId) => {
    setCollapsedBookings(prev => ({
      ...prev,
      [bookingId]: !prev[bookingId]
    }))
  }
  
  const handleReschedule = async (booking) => {
    // Live preview — cache alone can miss fees on a post-reschedule appointment id
    let liveReschedule = policyPreviewById[booking?.id]?.reschedule || null
    if (booking?.id) {
      try {
        const preview = await fetchReschedulePreview(booking.id)
        if (preview) {
          liveReschedule = { ...preview, feeAlreadyPaid: false }
          setPolicyPreviewById((prev) => ({
            ...prev,
            [booking.id]: {
              cancel: prev[booking.id]?.cancel || null,
              reschedule: liveReschedule,
            },
          }))
        }
      } catch (previewErr) {
        console.warn('[Reschedule] live preview failed:', previewErr)
      }
    }

    const canRescheduleLive =
      liveReschedule != null
        ? Boolean(liveReschedule.canReschedule)
        : canRescheduleAppointment(booking)

    if (!canRescheduleLive) {
      const appointmentDateTime = parseAppointmentDateTime(booking)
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
      
      const blockReason = liveReschedule
        ? liveReschedule.maxReached
          ? 'maxReschedules'
          : liveReschedule.cutoffBlocked
            ? 'cutoff'
            : liveReschedule.offerBlocks
              ? 'offerBlocked'
              : 'blocked'
        : getRescheduleBlockReason
          ? getRescheduleBlockReason(booking)
          : null
      let message = `Rescheduling is not available for this appointment. This appointment is scheduled for ${formattedDateTime}.`
      
      if (blockReason === 'maxReschedules') {
        message = 'You have already used all allowed reschedules for this appointment.'
      } else if (blockReason === 'cutoff') {
        message = 'Rescheduling is not available this close to the appointment time.'
      } else if (blockReason === 'offerBlocked') {
        message = 'Rescheduling is turned off for this offer.'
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
    
    // Prefer live preview fee so 2nd+ reschedules show the fee without a page reload
    let feeInfo = getRescheduleFeeInfo ? getRescheduleFeeInfo(booking) : { appliesFee: false, feeAmount: 0, feePercentage: 0 }
    if (liveReschedule) {
      const info = feeInfoFromPreview(liveReschedule)
      feeInfo = {
        appliesFee: info.appliesFee,
        feePercentage: liveReschedule.policy?.fee_percentage ?? 0,
        feeAmount: info.feeAmountUSD,
        currencySymbol: currency || 'USD',
      }
    }
    let feeText = ''
    const isCardPaid =
      (booking.payment_method === 'card' || booking.paymentMethod === 'card') &&
      (booking.payment_status === 'paid' || booking.paymentStatus === 'paid')
    const policyFeeApplies = Boolean(feeInfo.appliesFee) && Number(feeInfo.feeAmount) > 0

    // Same policy for card + cash; settlement differs (Stripe vs outstanding dues).
    if (policyFeeApplies) {
      const amountBit = feeInfo.feeAmount > 0
        ? ` of ${feeInfo.feePercentage}% (approx. ${formatPrice(feeInfo.feeAmount, currency)})`
        : ` of ${feeInfo.feePercentage}%`
      feeText = isCardPaid
        ? `\n\nNote: A reschedule fee${amountBit} will be charged after you choose a new date and time — separate from package total.`
        : `\n\nNote: A reschedule fee${amountBit} will be added to your outstanding dues after you choose a new date and time. Pay anytime from My Appointments or at the salon.`
    } else {
      feeText =
        '\n\nNo reschedule fee — you\'re outside the fee window. You can change dates at no extra charge.'
    }

    // Format current appointment details for info
    const appointmentDateTime = parseAppointmentDateTime(booking)
    const formattedDate = appointmentDateTime
      ? appointmentDateTime.toLocaleDateString('en-US', {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        })
      : booking.date || 'N/A'
    const formattedTime = appointmentDateTime
      ? appointmentDateTime.toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit'
        })
      : booking.time?.slot || formatTimeFromDB(booking.start_time || '') || 'N/A'
    const serviceNames =
      booking.services?.map(s => s.name || s.service_name).join(', ') || 'Selected services'

    // Show alert confirmation dialog (consistent with Cancel button)
    setAlert({
      show: true,
      type: 'confirm',
      title: 'Reschedule Appointment',
      message: `Are you sure you want to reschedule this appointment?${feeText}\n\nCurrent Date: ${formattedDate}\nCurrent Time: ${formattedTime}\nServices: ${serviceNames}\n\nYou will be able to choose a new date and time in the next step.`,
      onConfirm: () => {
        setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
        setSelectedBooking(booking)
        setRescheduleStep('choose')
        setShowRescheduleModal(true)
      },
      onCancel: () =>
        setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
    })
  }
  
  const handleRescheduleSubmit = async (newDate, newTime) => {
    if (!selectedBooking) return
    
    // Use updated booking (with changed professionals) if provided, otherwise the original
    const effectiveBooking = rescheduleBookingOverride || selectedBooking

    // Pre-flight check: ensure no conflict with user's other appointments before proceeding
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

    const allUserBookings = [
      ...(appointments || []).map(convertAppointmentToBooking),
      ...(bookings || []).filter(b => !(appointments || []).some(apt => apt.id === b.id))
    ]

    if (newStartMin !== null && newEndMin !== null) {
      const hasConflict = allUserBookings.some((b) => {
        if (String(b.id) === String(selectedBooking.id)) return false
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
    
    // Create a temporary booking object with new date/time to validate
    const newBooking = {
      ...effectiveBooking,
      date: newDate,
      time: newTime
    }
    
    try {
      // Check if this is a database appointment
      const dbAppointment = appointments?.find(apt => apt.id === selectedBooking.id)
      
      if (dbAppointment) {
        // Reschedule behavior: cancel old appointment and create a new one (tagged rescheduled)
        // Prefer structured 24h time so the new slot always wins over stale scheduled_*.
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

        const servicesForCreate = stripServiceScheduleTimes(effectiveBooking.services || [])

        const serviceProfessionals = servicesForCreate
          .map(s => s.professional)
          .filter(p => p && p.id && p.id !== 'any')

        const professionalIds = [...new Set(
          servicesForCreate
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

        const durationMinutes = servicesForCreate.reduce((sum, s) => {
          if (!s) return sum
          if (typeof s.duration_minutes === 'number') return sum + s.duration_minutes
          const n = parseInt(String(s.duration || '0').replace(/\D/g, ''), 10)
          return sum + (Number.isNaN(n) ? 60 : n)
        }, 0) || (dbAppointment.duration_minutes || 60)

        const totalAmount =
          (typeof effectiveBooking.totalAmount === 'number' ? effectiveBooking.totalAmount : null) ||
          (typeof dbAppointment.total_amount === 'number' ? dbAppointment.total_amount : null) ||
          servicesForCreate.reduce((sum, s) => sum + (parseFloat(s.price || 0) || 0), 0)

        const rescheduleFromTag = `[RESCHEDULED_FROM:${selectedBooking.id}]`
        const currentRescheduleCount = (() => {
          const match = String(selectedBooking.notes || selectedBooking.originalData?.notes || '').match(
            /\[RESCHEDULE_COUNT:(\d+)\]/
          )
          const fromNotes = match ? parseInt(match[1], 10) : 0
          const fromCol = Number(selectedBooking.reschedule_count || selectedBooking.originalData?.reschedule_count || 0)
          return Math.max(Number.isFinite(fromNotes) ? fromNotes : 0, fromCol)
        })()
        const rescheduleCountTag = `[RESCHEDULE_COUNT:${currentRescheduleCount + 1}]`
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
          // ignore
        }
        const notesWithFee = [rescheduleFromTag, rescheduleCountTag, feePaidTag].filter(Boolean).join('\n')

        const createResult = await createAppointment({
          userId: user?.id || null,
          profileId: user?.id || null,
          professionalId: (primaryProfessional && primaryProfessional.id) ? primaryProfessional.id : dbAppointment.professional_id,
          salonId: dbAppointment.salon_id || null,
          appointmentDate: newDate,
          startTime: startTime,
          durationMinutes,
          services: servicesForCreate,
          professionalData: professionalDataFormatted,
          totalAmount,
          paymentMethod: dbAppointment.payment_method || 'cash',
          paymentStatus: dbAppointment.payment_status || 'unpaid',
          status: 'confirmed',
          notes: notesWithFee,
          paymentIntentId: dbAppointment.payment_intent_id || null, // Copy payment intent ID from original appointment
          excludeAppointmentId: selectedBooking.id,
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

        try {
          const paidAt =
            sessionStorage.getItem(`reschedule_fee_paid:${selectedBooking.id}`) ||
            (feePaidTag.match(/\[RESCHEDULE_FEE_PAID:(\d+)/)?.[1] ?? null)
          if (paidAt && newAppointmentId) {
            sessionStorage.setItem(`reschedule_fee_paid:${newAppointmentId}`, String(paidAt))
          }
        } catch {
          // ignore
        }

        // Remove RESCHEDULE_FEE_PAID tag from old appointment notes since reschedule is now complete
        if (!isDemoMode()) {
          try {
            const oldAppointment = await api.appointment(selectedBooking.id)
            if (oldAppointment?.notes) {
              console.log('✅ Old appointment notes loaded before cancel')
            }
          } catch (notesError) {
            console.warn('⚠️ Failed to load old appointment notes:', notesError)
          }
        }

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

        // Seed preview for the new id so the next Reschedule shows fees without a full reload
        if (newAppointmentId) {
          try {
            const [cancel, reschedule] = await Promise.all([
              fetchCancelPreview(newAppointmentId),
              fetchReschedulePreview(newAppointmentId),
            ])
            setPolicyPreviewById((prev) => ({
              ...prev,
              [newAppointmentId]: {
                cancel,
                reschedule: reschedule
                  ? { ...reschedule, feeAlreadyPaid: false }
                  : reschedule,
              },
            }))
          } catch (seedErr) {
            console.warn('[Reschedule] preview seed failed:', seedErr)
          }
        }
        
        // Send notification for rescheduled appointment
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
          // Don't fail the reschedule if notification fails
        }
        // Refresh appointments from database
        if (user?.id && setAppointments) {
          const appointmentsResult = await getUserAppointments(user.id, { upcomingOnly: false })
          if (appointmentsResult.success) {
            setAppointments(appointmentsResult.data || [])
          }
        }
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
      }
      
      setShowRescheduleModal(false)
      setSelectedBooking(null)
      setRescheduleBookingOverride(null)
      setRescheduleProfessionalIds([])
      setRescheduleStep('choose')
      setAlert({ show: true, type: 'success', title: 'Success', message: 'Appointment rescheduled successfully!' })
    } catch (error) {
      console.error('❌ Error rescheduling appointment:', error)
      setAlert({
        show: true,
        type: 'error',
        title: 'Error',
        message: 'An error occurred while rescheduling the appointment. Please try again.',
        onConfirm: () => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
        onCancel: null
      })
    }
  }

  const handleChangeProfessionalSubmit = (updatedBooking, professionalIds) => {
    if (!selectedBooking || !updatedBooking) return
    // Store updated services/professionals for this reschedule flow
    setRescheduleBookingOverride(updatedBooking)
    setRescheduleProfessionalIds(Array.isArray(professionalIds) ? professionalIds : [])
    // Move to date & time step so user can pick a new time for the new professionals
    setRescheduleStep('datetime')
  }
  
  const toggleReview = (bookingId) => {
    const booking = allBookings.find(b => b.id === bookingId)
    const hasReview = booking?.review
    
    setShowReviewForBooking(prev => ({
      ...prev,
      [bookingId]: !prev[bookingId]
    }))
    
    // Only reset review data if there's no existing review and we're opening the form
    if (!hasReview && !showReviewForBooking[bookingId]) {
      setReviewData(prev => ({
        ...prev,
        [bookingId]: { rating: 0, comment: '' }
      }))
    } else if (hasReview && !showReviewForBooking[bookingId]) {
      // If there's an existing review and we're opening it, populate the review data
      setReviewData(prev => ({
        ...prev,
        [bookingId]: { 
          rating: booking.review.rating || 0, 
          comment: booking.review.comment || '' 
        }
      }))
    }
  }
  
  const handleReviewRating = (bookingId, rating) => {
    setReviewData(prev => ({
      ...prev,
      [bookingId]: { ...prev[bookingId], rating }
    }))
  }
  
  const handleReviewComment = (bookingId, comment) => {
    setReviewData(prev => ({
      ...prev,
      [bookingId]: { ...prev[bookingId], comment }
    }))
  }
  
  const handleSubmitReview = async (bookingId) => {
    // Prevent multiple submissions
    if (submittingReviewBookingId === bookingId) {
      return
    }

    const review = reviewData[bookingId]
    if (!review || review.rating === 0) {
      setAlert({ show: true, type: 'warning', title: 'Rating Required', message: 'Please select a rating' })
      return
    }
    
    // Set loading state
    setSubmittingReviewBookingId(bookingId)
    
    try {
      // Find the booking/appointment
      const booking = allBookings.find(b => b.id === bookingId)
      if (!booking) {
        setAlert({ show: true, type: 'error', title: 'Error', message: 'Appointment not found' })
        return
      }

      // Get professional_id from booking (check multiple possible locations)
      const professionalId = 
        booking.professional?.id || 
        booking.specialist?.id || 
        booking.professional_id ||
        booking.professionalData?.primary?.id ||
        (booking.professionalData?.professionals && booking.professionalData.professionals.length > 0 
          ? booking.professionalData.professionals[0].id 
          : null)
      
      console.log('🔍 Extracting professional ID:', {
        bookingId: bookingId,
        professionalId: professionalId,
        bookingProfessional: booking.professional,
        bookingSpecialist: booking.specialist,
        bookingProfessionalId: booking.professional_id,
        bookingProfessionalData: booking.professionalData
      })
      
      if (!professionalId) {
        console.error('❌ No professional ID found in booking:', booking)
        setAlert({ show: true, type: 'error', title: 'Error', message: 'Professional information not found' })
        return
      }

      // Get appointment_id (could be from database appointment or null for local bookings)
      const appointmentId = booking.id // Use booking ID as appointment_id

      // Check if user has already reviewed this appointment
      const { hasReviewed } = await hasUserReviewedAppointment(user.id, appointmentId)
      if (hasReviewed) {
        setAlert({ 
          show: true, 
          type: 'warning', 
          title: 'Already Reviewed', 
          message: 'You have already submitted a review for this appointment.' 
        })
        return
      }

      // Get reviewer name and avatar from profile
      const reviewerName = profile 
        ? `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || user?.email?.split('@')[0] || 'Anonymous'
        : user?.user_metadata?.first_name && user?.user_metadata?.last_name
        ? `${user.user_metadata.first_name} ${user.user_metadata.last_name}`
        : user?.email?.split('@')[0] || 'Anonymous'

      const reviewerAvatar = profile?.profile_image_url || user?.user_metadata?.avatar_url || user?.user_metadata?.picture || null

      // Prepare review data for database
      const reviewPayload = {
        user_id: user.id,
        professional_id: professionalId,
        appointment_id: appointmentId,
        rating: review.rating,
        review_text: review.comment || null,
        reviewer_name: reviewerName,
        reviewer_avatar: reviewerAvatar,
        is_verified: true, // Mark as verified since it's from authenticated user
        salon_id: booking?.salon_id || booking?.salonId || salonId || null,
      }

      console.log('📝 Submitting review to database:', reviewPayload)
      console.log('👤 Professional ID being used:', professionalId)

      // Save review to database
      const result = await createReview(reviewPayload)
      
      if (result.data) {
        console.log('✅ Review created with ID:', result.data.id)
        console.log('📋 Review data saved:', {
          professional_id: result.data.professional_id,
          rating: result.data.rating,
          is_verified: result.data.is_verified
        })
      }

      if (result.error) {
        console.error('❌ Error creating review:', result.error)
        setAlert({ 
          show: true, 
          type: 'error', 
          title: 'Error', 
          message: result.error.message || 'Failed to submit review. Please try again.' 
        })
        return
      }

      console.log('✅ Review submitted successfully:', result.data)
      
      // Send notification for review submission
      try {
        const professionalName = getBookingProfessionalDisplay(booking) || 'the professional'
        await sendNotification(
          user.id,
          'Review Submitted',
          `Thank you for your review! Your feedback for ${professionalName} has been submitted.`,
          NOTIFICATION_TYPES.PROFILE_UPDATED, // Using profile_updated as closest match, or you can add REVIEW_SUBMITTED
          bookingId
        )
      } catch (notifError) {
        console.warn('⚠️ Failed to send review notification:', notifError)
      }
      
      console.log('🔄 Recomputing professional rating for:', professionalId)

      // Recompute and persist professional rating (like FreshaApp)
      try {
        await recomputeAndPersistProfessionalRating(professionalId)
        console.log('✅ Professional rating recomputed successfully')
        
        // Refresh professionals list to show updated rating in UI
        if (refreshProfessionals) {
          await refreshProfessionals()
          console.log('✅ Professionals list refreshed')
        }
      } catch (ratingError) {
        console.error('❌ Error recomputing professional rating:', ratingError)
        // Don't fail the review submission if rating update fails
      }

      // Update local booking state to mark as reviewed
    const updatedBookings = bookings.map(booking => 
      booking.id === bookingId 
        ? { ...booking, review: { rating: review.rating, comment: review.comment, date: new Date().toISOString() }, updatedAt: new Date().toISOString() }
        : booking
    )
    setBookings(updatedBookings)
    localStorage.setItem('bookings', JSON.stringify(updatedBookings))
    
      // Also update appointments state if it's a database appointment
      if (appointments && setAppointments) {
        const dbAppointment = appointments.find(apt => apt.id === bookingId)
        if (dbAppointment) {
          const updatedAppointments = appointments.map(apt =>
            apt.id === bookingId
              ? { ...apt, review: { rating: review.rating, comment: review.comment, date: new Date().toISOString() } }
              : apt
          )
          setAppointments(updatedAppointments)
        }
      }
      
      // Close review form and show success
    setShowReviewForBooking(prev => ({
      ...prev,
      [bookingId]: false
    }))
      
      // Clear review data for this booking
      setReviewData(prev => {
        const next = { ...prev }
        delete next[bookingId]
        return next
      })
      
    setAlert({ show: true, type: 'success', title: 'Success', message: 'Review submitted successfully!' })
    } catch (error) {
      console.error('❌ Exception submitting review:', error)
      setAlert({ 
        show: true, 
        type: 'error', 
        title: 'Error', 
        message: error.message || 'An unexpected error occurred. Please try again.' 
      })
    } finally {
      // Clear loading state
      setSubmittingReviewBookingId(null)
    }
  }
  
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

    // Deactivated services → open /services catalog so user can add replacements.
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
      if (typeof onBookNow === 'function') {
        onBookNow()
      } else if (typeof navigate === 'function') {
        navigate('/services')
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
    if (typeof onBookNow === 'function') {
      onBookNow()
    } else if (typeof navigate === 'function') {
      navigate('/services')
    }
    return true
  }

  const handleBookAgain = async (booking) => {
    if (!booking || !booking.services || booking.services.length === 0) {
      setAlert({
        show: true,
        type: 'warning',
        title: 'Cannot Book Again',
        message: 'This appointment has no services to book again.',
      })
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
      // Keep sidebar open; let user choose Not now or Replace & Book
      return new Promise((resolve) => {
        setAlert({
          show: true,
          type: 'confirm',
          title: BOOKING_QUOTE_UNAVAILABLE_TITLE,
          message: `${unavailable.shortMessage || unavailable.message}\n\nContinue to choose a different service or professional for this booking.`,
          confirmText: 'Replace & Book',
          cancelText: 'Not now',
          onConfirm: async () => {
            setAlert({
              show: false,
              type: 'info',
              title: '',
              message: '',
              onConfirm: null,
              onCancel: null,
            })
            resolve(await proceedBookAgain(booking, { unavailable, replaceUnavailable: true }))
          },
          onCancel: () => {
            setAlert({
              show: false,
              type: 'info',
              title: '',
              message: '',
              onConfirm: null,
              onCancel: null,
            })
            resolve(false)
          },
        })
      })
    }

    return proceedBookAgain(booking)
  }



  const getRescheduleCountFromNotes = (notes) => {
    const match = String(notes || '').match(/\[RESCHEDULE_COUNT:(\d+)\]/)
    if (!match) return 0
    const n = parseInt(match[1], 10)
    return Number.isNaN(n) ? 0 : n
  }

  return {
    bookingFilter,
    setBookingFilter,
    refreshingAppointments,
    refreshAppointments,
    allBookings,
    upcomingBookings,
    completedBookings,
    cancelledBookings,
    missedBookings,
    getFilteredBookings,
    canCancelAppointment,
    getRescheduleCountFromNotes,
    canRescheduleAppointment,
    getCancellationFeeInfo,
    getCancelBlockReason,
    getRescheduleBlockReason,
    getRescheduleFeeInfo,
    handleCancelAppointment,
    handleRemoveBooking,
    handleClearAllCancelled,
    collapsedBookings,
    setCollapsedBookings,
    toggleBookingCollapse,
    handleReschedule,
    handleRescheduleSubmit,
    handleChangeProfessionalSubmit,
    selectedBooking,
    setSelectedBooking,
    showReviewForBooking,
    setShowReviewForBooking,
    reviewData,
    setReviewData,
    submittingReviewBookingId,
    setSubmittingReviewBookingId,
    toggleReview,
    handleReviewRating,
    handleReviewComment,
    handleSubmitReview,
    handleBookAgain,
    showRescheduleModal,
    setShowRescheduleModal,
    rescheduleStep,
    setRescheduleStep,
    rescheduleBookingOverride,
    setRescheduleBookingOverride,
    rescheduleProfessionalIds,
    setRescheduleProfessionalIds,
  }
}
