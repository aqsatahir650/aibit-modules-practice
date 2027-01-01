import React, { useState, useEffect, useRef, useMemo } from 'react'
import { groupBookingsForDisplay, parseAppointmentDateTime } from './dashboardUtils'
import BookingsTabFilters from './BookingsTabFilters'
import BookingListCard from './BookingListCard'
import DealPackageCard from './DealPackageCard'
import OutstandingDuesBanner from '../OutstandingDuesBanner'

const BookingsTab = ({
  bookingFilter,
  setBookingFilter,
  upcomingBookings,
  completedBookings,
  cancelledBookings,
  missedBookings,
  allBookings = [],
  appointments,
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
  getDealProfessionalsForReview: getDealProfessionalsForReviewProp,
  getDealReviewKey: getDealReviewKeyProp,
  parseServiceDuration,
  calculateServiceTimeRange,
  handleCancelAppointment,
  handleRemoveBooking,
  handleClearAllCancelled,
  handleReschedule,
  toggleBookingCollapse,
  collapsedBookings,
  toggleReview,
  handleReviewRating,
  handleReviewComment,
  handleSubmitReview,
  showReviewForBooking,
  reviewData,
  activeReviewTab,
  setActiveReviewProfessional,
  submittingReviewBookingId,
  cancellingBookingId,
  currency,
  onBookNow,
  handleBookAgain,
  onCloseSidebar,
  onPayOutstandingDues,
}) => {
  const [expandedDetails, setExpandedDetails] = useState({})
  const [expandedDeals, setExpandedDeals] = useState({})
  const [checkingRescheduleFee, setCheckingRescheduleFee] = useState(null) // Track which booking is being checked
  const [sortBy, setSortBy] = useState('latest')
  const refreshAppointmentsRef = useRef(refreshAppointments)

  // After cart checkout: open My Bookings on Upcoming + Latest booked.
  useEffect(() => {
    const applyPrefs = (prefs) => {
      if (!prefs || typeof prefs !== 'object') return
      if (prefs.filter && typeof setBookingFilter === 'function') {
        setBookingFilter(prefs.filter)
      }
      if (prefs.sortBy) setSortBy(prefs.sortBy)
    }
    try {
      const raw = sessionStorage.getItem('bookings_open_prefs')
      if (raw) {
        sessionStorage.removeItem('bookings_open_prefs')
        applyPrefs(JSON.parse(raw))
      }
    } catch {
      /* ignore */
    }
    const onOpenBookings = (event) => {
      applyPrefs(event?.detail)
    }
    window.addEventListener('openBookingsSidebar', onOpenBookings)
    return () => window.removeEventListener('openBookingsSidebar', onOpenBookings)
  }, [setBookingFilter])

  // Latest booked is Upcoming-only — fall back to date DESC on other tabs.
  const effectiveSortBy =
    bookingFilter === 'upcoming' || sortBy !== 'latest' ? sortBy : 'date_desc'
  useEffect(() => {
    if (bookingFilter !== 'upcoming' && sortBy === 'latest') {
      setSortBy('date_desc')
    }
  }, [bookingFilter, sortBy])

  const upcomingCount = useMemo(
    () => groupBookingsForDisplay(upcomingBookings || [], allBookings).length,
    [upcomingBookings, allBookings]
  )
  const completedCount = useMemo(
    () => groupBookingsForDisplay(completedBookings || [], allBookings).length,
    [completedBookings, allBookings]
  )
  const cancelledCount = useMemo(
    () => groupBookingsForDisplay(cancelledBookings || [], allBookings).length,
    [cancelledBookings, allBookings]
  )
  const missedCount = useMemo(
    () => groupBookingsForDisplay(missedBookings || [], allBookings).length,
    [missedBookings, allBookings]
  )
  const rawDisplayItems = useMemo(
    () => groupBookingsForDisplay(getFilteredBookings() || [], allBookings),
    // getFilteredBookings is recreated each parent render; depend on filter lists instead
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookingFilter, upcomingBookings, completedBookings, cancelledBookings, missedBookings, allBookings]
  )

  const displayItems = useMemo(() => {
    if (!rawDisplayItems || rawDisplayItems.length === 0) return []
    const list = [...rawDisplayItems]

    const getItemAppointmentTime = (item, direction = 'asc') => {
      if (item.kind === 'deal') {
        const times = (item.days || [])
          .map((d) => parseAppointmentDateTime(d)?.getTime())
          .filter((t) => typeof t === 'number' && !isNaN(t) && t > 0)
        if (!times.length) return 0
        return direction === 'desc' ? Math.max(...times) : Math.min(...times)
      }
      return parseAppointmentDateTime(item.booking)?.getTime() || 0
    }

    const getItemCreatedTime = (item) => {
      if (item.kind === 'deal') {
        const times = (item.days || [])
          .map((d) => {
            const raw = d.created_at || d.createdAt || d.created || d.originalData?.created_at
            return raw ? new Date(raw).getTime() : 0
          })
          .filter((t) => typeof t === 'number' && !isNaN(t) && t > 0)
        return times.length ? Math.max(...times) : 0
      }
      const raw =
        item.booking?.created_at ||
        item.booking?.createdAt ||
        item.booking?.created ||
        item.booking?.originalData?.created_at
      return raw ? new Date(raw).getTime() : 0
    }

    list.sort((a, b) => {
      if (effectiveSortBy === 'latest') {
        const bCreated = getItemCreatedTime(b)
        const aCreated = getItemCreatedTime(a)
        if (bCreated !== aCreated) return bCreated - aCreated
        return getItemAppointmentTime(b, 'desc') - getItemAppointmentTime(a, 'desc')
      }
      if (effectiveSortBy === 'date_asc') {
        const aTime = getItemAppointmentTime(a, 'asc')
        const bTime = getItemAppointmentTime(b, 'asc')
        return aTime - bTime
      }
      if (effectiveSortBy === 'date_desc') {
        const aTime = getItemAppointmentTime(a, 'desc')
        const bTime = getItemAppointmentTime(b, 'desc')
        return bTime - aTime
      }
      return 0
    })

    return list
  }, [rawDisplayItems, effectiveSortBy])


  const toggleDealExpand = (dealId) => {
    const wasOpen = !!expandedDeals[dealId]
    // Closing "Show days" also collapses any open "View Details" on those days.
    if (wasOpen) {
      const deal = (displayItems || []).find(
        (it) => it?.kind === 'deal' && String(it.id) === String(dealId),
      )
      const dayIds = new Set(
        (deal?.days || [])
          .map((d) => (d?.id != null ? String(d.id) : null))
          .filter(Boolean),
      )
      // Include siblings from the full list in case tabDays remapped the group.
      ;(allBookings || []).forEach((b) => {
        const gid = b?.group_booking_id || b?.groupBookingId
        if (gid != null && String(gid) === String(dealId) && b?.id != null) {
          dayIds.add(String(b.id))
        }
      })
      if (dayIds.size) {
        setExpandedDetails((prev) => {
          const next = { ...prev }
          Object.keys(next).forEach((key) => {
            if (dayIds.has(String(key))) next[key] = false
          })
          return next
        })
      }
    }
    setExpandedDeals((prev) => ({
      ...prev,
      [dealId]: !prev[dealId],
    }))
  }

  // Packages start collapsed (same as app); user taps "Show days" to expand
  const isDealExpanded = (dealId) => !!expandedDeals[dealId]

  useEffect(() => {
    refreshAppointmentsRef.current = refreshAppointments
  }, [refreshAppointments])

  // Refresh appointments when switching to completed tab to ensure reviews are loaded
  // Depend only on bookingFilter — refreshAppointments identity changes every parent render
  useEffect(() => {
    if (bookingFilter === 'completed' && refreshAppointmentsRef.current) {
      refreshAppointmentsRef.current()
    }
  }, [bookingFilter])

  const pendingDeepLinkRef = useRef(null)

  // Deep link from a notification: switch tab, expand that appointment, scroll to it
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('openAppointmentDetails')
      if (raw) {
        sessionStorage.removeItem('openAppointmentDetails')
        pendingDeepLinkRef.current = JSON.parse(raw)
      }
    } catch {
      // ignore storage/parse errors
    }

    const payload = pendingDeepLinkRef.current
    if (!payload?.appointmentId) return

    const allKnown = [
      ...(appointments || []),
      ...(upcomingBookings || []),
      ...(completedBookings || []),
      ...(cancelledBookings || []),
      ...(missedBookings || []),
      ...(getFilteredBookings?.() || []),
    ]

    const linkedBooking =
      allKnown.find((a) => String(a.id) === String(payload.appointmentId)) ||
      allKnown.find(
        (a) =>
          String(a.group_booking_id || a.groupBookingId || '') ===
          String(payload.appointmentId),
      ) ||
      null

    // If we know the real status, prefer that tab over the notification default
    if (linkedBooking?.status) {
      const status = String(linkedBooking.status).toLowerCase()
      if (status === 'cancelled' || status === 'canceled') {
        setBookingFilter('cancelled')
      } else if (status === 'completed') {
        setBookingFilter('completed')
      } else if (status === 'missed' || status === 'no_show') {
        setBookingFilter('missed')
      } else if (payload.bookingFilter) {
        setBookingFilter(payload.bookingFilter)
      }
    } else if (payload.bookingFilter) {
      setBookingFilter(payload.bookingFilter)
    }

    const targetId = linkedBooking?.id || payload.appointmentId
    if (payload.openDetails) {
      setExpandedDetails((prev) => ({ ...prev, [targetId]: true }))
    }

    const groupId = linkedBooking?.group_booking_id || linkedBooking?.groupBookingId
    if (groupId) {
      setExpandedDeals((prev) => ({ ...prev, [groupId]: true }))
    }

    const timer = setTimeout(() => {
      const el =
        document.getElementById(`booking-card-${targetId}`) ||
        document.getElementById(`booking-card-${payload.appointmentId}`) ||
        (groupId ? document.getElementById(`deal-card-${groupId}`) : null)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        pendingDeepLinkRef.current = null
      }
    }, 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setBookingFilter, appointments, upcomingBookings, completedBookings, cancelledBookings, missedBookings])

  const toggleDetails = (bookingId) => {
    setExpandedDetails(prev => ({
      ...prev,
      [bookingId]: !prev[bookingId]
    }))
  }

  const filterBorderClass =
    bookingFilter === 'missed'
      ? 'border-red-500'
              : bookingFilter === 'cancelled'
        ? 'border-gray-400'
        : bookingFilter === 'completed'
          ? 'border-green-500'
          : 'brand-appointment-accent border-primary'


  const cardProps = {
    calculateBookingTotal,
    calculateBookingDuration,
    formatDateForDisplay,
    formatTimeForDisplay,
    showReviewForBooking,
    collapsedBookings,
    getPaymentStatus,
    bookingFilter,
    canCancelAppointment,
    canRescheduleAppointment,
    getCancelBlockReason,
    getRescheduleBlockReason,
    handleCancelAppointment,
    handleReschedule,
    handleRemoveBooking,
    checkingRescheduleFee,
    setCheckingRescheduleFee,
    onCloseSidebar,
    isAppointmentExpired,
    handleBookAgain,
    onBookNow,
    toggleBookingCollapse,
    toggleReview,
    handleReviewRating,
    handleReviewComment,
    handleSubmitReview,
    reviewData,
    activeReviewTab,
    setActiveReviewProfessional,
    submittingReviewBookingId,
    cancellingBookingId,
    currency,
    appointments,
    allBookings,
    getBookingProfessionalDisplay,
    getBookingProfessionalsForReview,
    getDealProfessionalsForReviewProp,
    getDealReviewKeyProp,
    parseServiceDuration,
    calculateServiceTimeRange,
    expandedDetails,
    toggleDetails,
    filterBorderClass,
  }

  return (
    <div className="p-0">
      <div className="mb-4 px-4">
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900">Appointments</h2>
      </div>

      <OutstandingDuesBanner
        enabled
        onPayDues={(summary) => {
          // Close My Bookings first — PaymentModal must sit above the sidebar overlay.
          if (typeof onCloseSidebar === 'function') onCloseSidebar()
          if (typeof onPayOutstandingDues === 'function') {
            onPayOutstandingDues(summary)
          }
        }}
      />

      <BookingsTabFilters
        bookingFilter={bookingFilter}
        setBookingFilter={setBookingFilter}
        upcomingCount={upcomingCount}
        completedCount={completedCount}
        cancelledCount={cancelledCount}
        missedCount={missedCount}
        sortBy={effectiveSortBy}
        setSortBy={setSortBy}
      />

      {displayItems.length === 0 ? (
        <div className="text-center py-12">
          <i className="fas fa-calendar-times text-6xl text-gray-300 mb-4"></i>
          <p className="text-gray-600 text-lg mb-4">
            {bookingFilter === 'upcoming' 
              ? 'No upcoming bookings yet' 
              : bookingFilter === 'completed'
              ? 'No completed bookings yet'
              : bookingFilter === 'cancelled'
              ? 'No cancelled bookings yet'
              : bookingFilter === 'missed'
              ? 'No missed appointments'
              : 'No appointments'}
          </p>
          {bookingFilter === 'upcoming' && (
            <button
              onClick={() => {
                if (typeof onCloseSidebar === 'function') onCloseSidebar()
                if (typeof onBookNow === 'function') {
                  onBookNow()
                } else {
                  window.dispatchEvent(
                    new CustomEvent('app:navigate', { detail: { to: '/services' } }),
                  )
                }
              }}
              className="bg-secondary text-white px-6 py-3 rounded-lg hover:bg-gray-800 transition font-semibold"
            >
              Book Now
            </button>
          )}
                      </div>
      ) : (
        <div className="space-y-3 px-4 pt-1 pb-10 sm:pb-12">
          {displayItems.map((item) => {
            if (item.kind === 'deal') {
              return (
                <DealPackageCard
                  key={item.id}
                  item={item}
                  bookingFilter={bookingFilter}
                  filterBorderClass={filterBorderClass}
                  currency={currency}
                  formatDateForDisplay={formatDateForDisplay}
                  formatTimeForDisplay={formatTimeForDisplay}
                  isDealExpanded={isDealExpanded}
                  toggleDealExpand={toggleDealExpand}
                  canCancelAppointment={canCancelAppointment}
                  canRescheduleAppointment={canRescheduleAppointment}
                  getCancelBlockReason={getCancelBlockReason}
                  getRescheduleBlockReason={getRescheduleBlockReason}
                  handleCancelAppointment={handleCancelAppointment}
                  handleReschedule={handleReschedule}
                  checkingRescheduleFee={checkingRescheduleFee}
                  setCheckingRescheduleFee={setCheckingRescheduleFee}
                  onCloseSidebar={onCloseSidebar}
                  isAppointmentExpired={isAppointmentExpired}
                  cancellingBookingId={cancellingBookingId}
                  showReviewForBooking={showReviewForBooking}
                  reviewData={reviewData}
                  activeReviewTab={activeReviewTab}
                  setActiveReviewProfessional={setActiveReviewProfessional}
                  handleReviewRating={handleReviewRating}
                  handleReviewComment={handleReviewComment}
                  handleSubmitReview={handleSubmitReview}
                  submittingReviewBookingId={submittingReviewBookingId}
                  toggleReview={toggleReview}
                  appointments={appointments}
                  allBookings={allBookings}
                  getDealProfessionalsForReviewProp={getDealProfessionalsForReviewProp}
                  getDealReviewKeyProp={getDealReviewKeyProp}
                  cardProps={cardProps}
                />
              )
            }
            return (
              <BookingListCard
                key={item.id || item.booking?.id}
                {...cardProps}
                booking={item.booking}
                cardTitle="Appointment"
              />
            )
          })}
        </div>
      )}
    </div>
  )
}

export default BookingsTab
