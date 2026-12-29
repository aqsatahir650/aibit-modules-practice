import React from 'react'
import { formatPriceFromUSD } from '../../utils/currencyUtils'
import { useSalon } from '../../contexts/SalonContext'
import {
  getPaymentStatusBadgeClass,
  isOfferDealBooking,
  shouldPriceOfferDaySeparately,
  getDayScopedOfferPricing,
  getAppointmentCancellationReasonLabel,
  getCancellationByTag,
} from './dashboardUtils'
import { getAppointmentVisitAmountUSD } from '../../utils/visitShareAmount'
import AppointmentDetailsPanel from './AppointmentDetailsPanel'

export default function BookingListCard({
  booking,
  cardTitle = 'Appointment',
  nested = false,
  inDeal = false,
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
}) {
  const { selectedSalon } = useSalon()
  const branchName = selectedSalon?.name || null
            const duration = calculateBookingDuration(booking)
            const total =
              typeof calculateBookingTotal === 'function' ? calculateBookingTotal(booking) : 0
            const formattedDate = formatDateForDisplay(booking.date)
            const formattedTime = formatTimeForDisplay(booking.time)
            const showReview = Boolean(showReviewForBooking?.[booking.id])
            const serviceList = booking.services?.map((service) => service.name || service).join(', ')
            const isCollapsed = Boolean(collapsedBookings?.[booking.id])
            const paymentStatus = typeof getPaymentStatus === 'function' ? getPaymentStatus(booking) : null
    const serviceCount = booking.services?.length || 0
    const isPerDayVisit =
      inDeal &&
      (booking.package_manage_mode === 'per_day' ||
        (!booking.offer_id && !booking.offerId && !isOfferDealBooking(booking)))
    const canShowVisitActions = !inDeal || isPerDayVisit

    const dbAppointment = appointments?.find(apt => apt.id === booking.id)
    const reviewProfessionals = getBookingProfessionalsForReview
      ? getBookingProfessionalsForReview(booking)
      : []
    const existingReviews = Array.isArray(dbAppointment?.reviews)
      ? dbAppointment.reviews
      : Array.isArray(booking.reviews)
        ? booking.reviews
        : []
    const reviewedProfessionalIds = new Set(
      existingReviews
        .map((r) => (r?.professional_id != null ? String(r.professional_id) : null))
        .filter(Boolean)
    )
    const hasReview =
      reviewProfessionals.length > 0
        ? reviewProfessionals.every((p) => reviewedProfessionalIds.has(String(p.id)))
        : !!(dbAppointment?.review || booking.review)
    const activeProfId =
      activeReviewTab?.[booking.id] ||
      reviewProfessionals[0]?.id ||
      null
    const draftReview =
      (activeProfId && reviewData?.[booking.id]?.[activeProfId]) || { rating: 0, comment: '' }
    const activeSavedReview =
      existingReviews.find((r) => String(r.professional_id) === String(activeProfId)) ||
      existingReviews[0] ||
      dbAppointment?.review ||
      booking.review ||
      null
    const activeProfName =
      reviewProfessionals.find((p) => String(p.id) === String(activeProfId))?.name ||
      (getBookingProfessionalDisplay ? getBookingProfessionalDisplay(booking) : 'the professional')
            
            const isDetailsExpanded = Boolean(expandedDetails?.[booking.id])
            const isCancelled =
              String(booking?.status || '').toLowerCase() === 'cancelled' ||
              String(booking?.status || '').toLowerCase() === 'canceled'
            const isRefunded =
              String(booking?.payment_status || booking?.paymentStatus || '').toLowerCase() === 'refunded'
            const salonCancellationMessage =
              typeof booking?.admin_cancellation_reason === 'string'
                ? booking.admin_cancellation_reason.trim()
                : ''
            // List cards: show admin Reason text when present, else system label
            const cancelReasonLabel =
              bookingFilter === 'cancelled'
                ? getAppointmentCancellationReasonLabel(booking, {
                    includeAdminNote: true,
                  })
                : null
            const cancelledByTag =
              isCancelled || bookingFilter === 'cancelled'
                ? getCancellationByTag(booking, { branchName })
                : null
            const professionalName = getBookingProfessionalDisplay
              ? getBookingProfessionalDisplay(booking)
              : (booking.specialist?.name || 'Specialist')

    const isOfferDay = shouldPriceOfferDaySeparately(booking, inDeal)
    const dayPricing = isOfferDay ? getDayScopedOfferPricing(booking) : null
    const visitShare = getAppointmentVisitAmountUSD(booking)
    const effectiveTotal =
      visitShare > 0.009 ? visitShare : dayPricing ? dayPricing.total : total

    const priceLine = `${formatPriceFromUSD(effectiveTotal, currency)} • ${serviceCount} service${serviceCount !== 1 ? 's' : ''} • ${duration}min`
            
            return (
              <div
                key={booking.id}
        id={`booking-card-${booking.id}`}
        className={
          nested
            ? 'bg-gray-50 rounded-lg border border-gray-200'
            : `bg-white rounded-lg border-l-4 shadow-[0_-2px_6px_rgba(15,23,42,0.05),0_3px_10px_rgba(15,23,42,0.08)] hover:shadow-[0_-2px_8px_rgba(15,23,42,0.06),0_4px_14px_rgba(15,23,42,0.1)] transition ${filterBorderClass}`
        }
              >
                <div className="p-3 sm:p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold text-base text-gray-900">{cardTitle}</h3>
                {!inDeal && (
                  <>
                    {cancelledByTag && (
                      <span className="inline-flex items-center text-[10px] font-bold text-red-700 bg-red-50 px-2 py-0.5 rounded-full border border-red-200">
                        {cancelledByTag}
                      </span>
                    )}
                    {bookingFilter === 'completed' && (
                      <span className="inline-flex items-center text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                        Completed
                      </span>
                    )}
                    {booking.rescheduleTag && bookingFilter !== 'cancelled' && !isCancelled && (
                      <span className="inline-flex items-center text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-200">
                        Rescheduled
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-full ${getPaymentStatusBadgeClass(booking)}`}
                    >
                      {paymentStatus}
                    </span>
                  </>
                )}
              </div>
                      {(inDeal
                        ? booking?.reference_id
                        : booking?.main_reference_id ||
                          booking?.main_booking?.reference_id ||
                          booking?.reference_id) ? (
                        <p className="text-xs font-semibold text-gray-700 mt-0.5 font-mono tracking-tight">
                          {inDeal
                            ? booking.reference_id
                            : booking.main_reference_id ||
                              booking.main_booking?.reference_id ||
                              booking.reference_id}
                        </p>
                      ) : null}
                      {isCollapsed && (
                        <p className="text-xs text-gray-500 mt-0.5">
                          {serviceList || 'Selected services'} • {formattedDate}
                        </p>
                      )}
                    </div>
                    
                    <div className="flex items-center gap-2 flex-wrap justify-end">
              {bookingFilter === 'completed' && !inDeal && (
                        <>
                          {!hasReview && !showReview && (
                        <button
                          onClick={() => toggleReview(booking.id)}
                      className="bg-secondary text-white py-1.5 px-3 rounded-lg hover:bg-gray-800 transition font-medium text-sm inline-flex items-center gap-1.5"
                        >
                      <i className="far fa-star text-xs"></i>
                      Leave a review
                        </button>
                      )}
                          {hasReview && (
                        <button
                          onClick={() => toggleReview(booking.id)}
                      className="bg-emerald-50 text-emerald-700 border border-emerald-200 py-1.5 px-3 rounded-lg hover:bg-emerald-100 transition font-medium text-sm inline-flex items-center gap-1.5"
                        >
                      <i className="fas fa-check-circle text-xs"></i>
                      {showReview ? 'Hide review' : 'Reviewed'}
                        </button>
                          )}
                        </>
                      )}
                      
                      {bookingFilter !== 'upcoming' && bookingFilter !== 'missed' && !appointments?.some(apt => apt.id === booking.id) && (
                        <button
                          onClick={() => handleRemoveBooking(booking.id)}
                          className="w-8 h-8 flex items-center justify-center rounded-full border border-gray-300 text-gray-600 hover:text-red-500 hover:border-red-500 transition"
                          aria-label="Remove appointment"
                        >
                          <i className="fas fa-times text-sm"></i>
                        </button>
                      )}
                    </div>
                  </div>
                  
                  {isCollapsed ? (
                    <div className="bg-gray-50 rounded-lg p-3 mt-2 text-xs text-gray-700">
                      <p className="font-medium text-gray-900 mb-0.5">{serviceList || 'Selected services'}</p>
                      <p className="mb-0.5">{formattedDate} at {formattedTime}</p>
                      <p className="mb-0.5">
                        {getBookingProfessionalDisplay
                          ? getBookingProfessionalDisplay(booking)
                          : (booking.specialist?.name || 'Specialist')}
                      </p>
              <p>
                {`${formatPriceFromUSD(effectiveTotal, currency)} • ${serviceCount} service${serviceCount !== 1 ? 's' : ''}`}
              </p>
                      {cancelReasonLabel ? (
                        <p className="mt-1 text-xs font-semibold text-red-700 truncate" title={cancelReasonLabel}>
                          Reason: {cancelReasonLabel}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1.5 mb-3">
                        <p className="text-gray-600 text-xs flex items-center gap-1.5">
                          <i className="far fa-calendar text-gray-400 w-3.5 text-center"></i>
                          {formattedDate} at {formattedTime}
                        </p>
                        <p className="text-gray-600 text-xs flex items-center gap-1.5">
                          <i className="fas fa-tag text-gray-400 w-3.5 text-center"></i>
                  {priceLine}
                        </p>
                        {cancelReasonLabel ? (
                          <p className="text-xs font-semibold text-red-700 truncate" title={cancelReasonLabel}>
                            Reason: {cancelReasonLabel}
                          </p>
                        ) : null}
                      </div>
                      
                      {isDetailsExpanded && (
                <div className="mb-3">
                  <AppointmentDetailsPanel
                            booking={booking}
                            currency={currency}
                            active={isDetailsExpanded}
                    total={effectiveTotal}
                    duration={duration}
                    parseServiceDuration={parseServiceDuration}
                    calculateServiceTimeRange={calculateServiceTimeRange}
                    professionalName={professionalName}
                            salonCancellationMessage={salonCancellationMessage}
                            isCancelled={isCancelled}
                            isRefunded={isRefunded}
                            // Match app View Details: show service payment + policy fees here
                            // (list Package payment card was removed for consistency).
                            hideSettlementRows={false}
                          />
                        </div>
                      )}
                      
              {bookingFilter === 'completed' && !inDeal && (
                        <>
                          {hasReview && showReview ? (
                            <div className="bg-gray-50 rounded-lg p-4 mb-4 border border-gray-200">
                              <div className="flex justify-between items-center mb-4">
                        <h4 className="font-semibold text-gray-900">
                          {reviewProfessionals.length > 1 ? 'Your reviews' : 'Your review'}
                        </h4>
                                <button
                                  onClick={() => toggleReview(booking.id)}
                                  className="text-primary hover:underline text-sm font-medium"
                                >
                          Hide review
                                </button>
                              </div>

                      {reviewProfessionals.length > 1 && (
                        <div
                          className="flex flex-nowrap gap-2 mb-3 overflow-x-auto overscroll-x-contain pb-1 -mx-0.5 px-0.5 touch-pan-x [&::-webkit-scrollbar]:hidden"
                          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                        >
                          {reviewProfessionals.map((prof) => {
                            const isActive = String(prof.id) === String(activeProfId)
                            return (
                              <button
                                key={prof.id}
                                type="button"
                                onClick={() => setActiveReviewProfessional?.(booking.id, prof.id)}
                                className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                                  isActive
                                    ? 'bg-secondary text-white border-secondary'
                                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                                }`}
                              >
                                {prof.name}
                              </button>
                            )
                          })}
                        </div>
                      )}

                              <p className="text-gray-700 mb-3">
                        How was your experience with {activeProfName}?
                              </p>
                              
                              <div className="flex gap-1 mb-4">
                                {[1, 2, 3, 4, 5].map((star) => (
                          <div key={star} className="text-2xl">
                                    <i
                                      className={`${
                                star <= (activeSavedReview?.rating || 0)
                                          ? 'fas fa-star text-yellow-400'
                                          : 'far fa-star text-gray-300'
                                      }`}
                                    ></i>
                                  </div>
                                ))}
                              </div>
                              
                              <textarea
                        value={activeSavedReview?.comment || activeSavedReview?.review_text || ''}
                                disabled
                                placeholder="Share your experience with this service..."
                                className="w-full px-4 py-3 border border-gray-300 rounded-lg bg-gray-100 resize-none mb-4 cursor-not-allowed"
                                rows="3"
                              ></textarea>
                            </div>
                          ) : showReview ? (
                            <div className="bg-gray-50 rounded-lg p-4 mb-4 border border-gray-200">
                              <div className="flex justify-between items-center mb-4">
                        <h4 className="font-semibold text-gray-900">
                          {reviewProfessionals.length > 1 ? 'Leave reviews' : 'Leave a review'}
                        </h4>
                                <button
                                  onClick={() => toggleReview(booking.id)}
                                  className="text-primary hover:underline text-sm font-medium"
                                >
                          Hide review
                                </button>
                              </div>

                      {reviewProfessionals.length > 1 && (
                        <div
                          className="flex flex-nowrap gap-2 mb-3 overflow-x-auto overscroll-x-contain pb-1 -mx-0.5 px-0.5 touch-pan-x [&::-webkit-scrollbar]:hidden"
                          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                        >
                          {reviewProfessionals.map((prof) => {
                            const isActive = String(prof.id) === String(activeProfId)
                            const draft = reviewData?.[booking.id]?.[prof.id] || {}
                            const hasDraft =
                              (draft.rating || 0) > 0 || String(draft.comment || '').trim().length > 0
                            return (
                              <button
                                key={prof.id}
                                type="button"
                                onClick={() => setActiveReviewProfessional?.(booking.id, prof.id)}
                                className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                                  isActive
                                    ? 'bg-secondary text-white border-secondary'
                                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                                }`}
                              >
                                {prof.name}{hasDraft ? ' •' : ''}
                              </button>
                            )
                          })}
                        </div>
                      )}
                              
                              <p className="text-gray-700 mb-3">
                        How was your experience with {activeProfName}?
                              </p>
                              
                              <div className="flex gap-1 mb-4">
                                {[1, 2, 3, 4, 5].map((star) => (
                                  <button
                                    key={star}
                                    type="button"
                            onClick={() => handleReviewRating(booking.id, star, activeProfId)}
                                    className="text-2xl focus:outline-none hover:scale-110 transition-transform cursor-pointer"
                                    aria-label={`Rate ${star} star${star !== 1 ? 's' : ''}`}
                            disabled={!activeProfId}
                                  >
                                    <i
                                      className={`${
                                star <= (draftReview.rating || 0)
                                          ? 'fas fa-star text-yellow-400'
                                          : 'far fa-star text-gray-300'
                                      }`}
                                    ></i>
                                  </button>
                                ))}
                              </div>
                              
                              <textarea
                        value={draftReview.comment || ''}
                        onChange={(e) => handleReviewComment(booking.id, e.target.value, activeProfId)}
                        placeholder={`Share your experience with ${activeProfName}...`}
                                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent resize-none mb-4"
                                rows="3"
                        disabled={!activeProfId}
                              ></textarea>

                      {reviewProfessionals.length > 1 && (
                        <p className="text-xs text-gray-500 mb-3">
                          Switch tabs to review each professional, then submit all at once.
                        </p>
                      )}
                              
                              <button
                                onClick={() => handleSubmitReview(booking.id)}
                        disabled={submittingReviewBookingId === booking.id || !activeProfId}
                                className={`bg-secondary text-white py-1.5 px-3 rounded-lg transition font-medium text-sm flex items-center gap-2 ${
                                  submittingReviewBookingId === booking.id 
                                    ? 'opacity-50 cursor-not-allowed' 
                                    : 'hover:bg-gray-800'
                                }`}
                              >
                                {submittingReviewBookingId === booking.id ? (
                                  <>
                                    <i className="fas fa-spinner fa-spin"></i>
                                    <span>Submitting...</span>
                                  </>
                        ) : reviewProfessionals.length > 1 ? (
                          `Submit ${reviewProfessionals.length} reviews`
                                ) : (
                          'Submit review'
                                )}
                              </button>
                            </div>
                          ) : null}
                        </>
                      )}
                    </>
                  )}
                  
                  <div className="flex gap-2 mt-3 flex-wrap">
                    <button
                      onClick={() => toggleDetails(booking.id)}
                      className="border border-gray-300 text-gray-700 py-1.5 px-3 rounded-lg hover:bg-gray-50 transition font-medium text-xs sm:text-sm flex items-center gap-1"
                    >
                      <i className={`fas fa-${isDetailsExpanded ? 'chevron-up' : 'chevron-down'} text-xs`}></i>
                      {isDetailsExpanded ? 'Hide Details' : 'View Details'}
                    </button>
                    
            {bookingFilter === 'upcoming' && canShowVisitActions && (booking.status === 'upcoming' || booking.status === 'confirmed' || booking.status === 'pending') && !isAppointmentExpired(booking) && (
                      (() => {
                        const isCancelling = cancellingBookingId === booking.id
                        return (
                      <button
                        onClick={() => handleCancelAppointment(booking.id, { cancelGroup: false })}
                        disabled={!canCancelAppointment || !canCancelAppointment(booking) || isCancelling}
                        className={`py-1.5 px-3 rounded-lg transition font-medium text-xs sm:text-sm flex items-center gap-1 ${
                          isCancelling
                            ? 'bg-red-50 text-red-600 cursor-wait opacity-70'
                            : canCancelAppointment && canCancelAppointment(booking)
                            ? 'bg-red-50 text-red-600 hover:bg-red-100'
                            : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                        }`}
                        title={
                          isCancelling
                            ? 'Cancelling this appointment...'
                            : !canCancelAppointment || !canCancelAppointment(booking)
                            ? 'Cancellation is not available for this appointment'
                            : ''
                        }
                      >
                        {isCancelling ? (
                          <>
                            <i className="fas fa-spinner fa-spin text-xs"></i>
                            Cancelling...
                          </>
                        ) : (
                          <>
                            <i className="fas fa-times text-xs"></i>
                            {inDeal ? 'Cancel appointment' : 'Cancel'}
                          </>
                        )}
                      </button>
                        )
                      })()
                    )}
                    
            {bookingFilter === 'upcoming' && canShowVisitActions && (booking.status === 'upcoming' || booking.status === 'confirmed' || booking.status === 'pending') && !isAppointmentExpired(booking) && (
                      <button
                        onClick={async () => {
                          if (handleReschedule && !checkingRescheduleFee) {
                            setCheckingRescheduleFee(booking.id)
                            try {
                              await handleReschedule(booking, onCloseSidebar, { rescheduleGroup: false })
                            } catch (error) {
                              console.error('Error in handleReschedule:', error)
                            } finally {
                              setTimeout(() => setCheckingRescheduleFee(null), 500)
                            }
                          }
                        }}
                        disabled={checkingRescheduleFee === booking.id}
                        className={`py-1.5 px-3 rounded-lg transition font-medium text-xs sm:text-sm flex items-center gap-1 ${
                          checkingRescheduleFee === booking.id
                            ? 'brand-btn opacity-70 cursor-wait'
                            : canRescheduleAppointment && canRescheduleAppointment(booking)
                            ? 'brand-btn shadow-sm hover:opacity-90'
                            : 'bg-gray-100 text-gray-400 cursor-pointer'
                        }`}
                        title={
                          checkingRescheduleFee === booking.id
                            ? 'Checking reschedule fee...'
                            : !canRescheduleAppointment || !canRescheduleAppointment(booking)
                            ? 'Click to see why rescheduling is not available'
                            : inDeal ? 'Reschedule appointment' : ''
                        }
                      >
                        {checkingRescheduleFee === booking.id ? (
                          <>
                            <i className="fas fa-spinner fa-spin text-xs"></i>
                            Checking...
                          </>
                        ) : (
                          <>
                            <i className="fas fa-calendar-alt text-xs"></i>
                            {inDeal ? 'Reschedule appointment' : 'Reschedule'}
                          </>
                        )}
                      </button>
                    )}
                    
            {(bookingFilter === 'completed' || bookingFilter === 'cancelled') &&
              !isOfferDealBooking(booking) &&
              !(inDeal && booking?.offer_id) && (
                      <button
                        onClick={async () => {
                          if (handleBookAgain) {
                            // Only close sidebar when Book Again can proceed
                            const canProceed = await handleBookAgain(booking)
                            if (canProceed === false) return
                          } else if (onBookNow) {
                            onBookNow()
                          }
                          // Close My Bookings drawer so the booking modal is usable immediately
                          if (typeof onCloseSidebar === 'function') {
                            onCloseSidebar()
                          }
                        }}
                        className="bg-primary text-white py-1.5 px-3 rounded-lg hover:bg-primary/90 transition font-medium text-xs sm:text-sm flex items-center gap-1"
                      >
                        <i className="fas fa-plus text-xs"></i>
                        Book Again
                      </button>
                    )}
                    
                    {bookingFilter === 'upcoming' && canShowVisitActions && (booking.status === 'upcoming' || booking.status === 'confirmed' || booking.status === 'pending') && !isAppointmentExpired(booking) && (() => {
              const canCancel = canCancelAppointment ? canCancelAppointment(booking) : true
              const canReschedule = canRescheduleAppointment ? canRescheduleAppointment(booking) : true
              const bothBlocked = canCancelAppointment && canRescheduleAppointment && !canCancel && !canReschedule
              const onlyCancelBlocked = canCancelAppointment && !canCancel && canReschedule
              const onlyRescheduleBlocked = canRescheduleAppointment && !canReschedule && canCancel
                      
                      if (bothBlocked) {
                        return (
                          <div className="w-full text-center mt-2">
                            <p className="text-sm text-red-600 font-medium">
                      {(booking?.cancel_allowed === false ||
                        booking?.allow_cancel === false ||
                        booking?.reschedule_allowed === false ||
                        booking?.allow_reschedule === false ||
                        booking?.deal?.cancel_allowed === false ||
                        booking?.deal?.allow_cancel === false)
                        ? 'Cancellation and rescheduling are turned off for this offer'
                        : 'Cancellation/rescheduling is not available for this appointment'}
                            </p>
                          </div>
                )
              }
              if (onlyCancelBlocked) {
                        return (
                          <div className="w-full text-center mt-2">
                            <p className="text-sm text-red-600 font-medium">
                      {(booking?.cancel_allowed === false ||
                        booking?.allow_cancel === false ||
                        booking?.deal?.cancel_allowed === false ||
                        booking?.deal?.allow_cancel === false)
                        ? 'Cancellation is turned off for this offer'
                        : 'Cancellation is not available for this appointment'}
                            </p>
                          </div>
                )
              }
              if (onlyRescheduleBlocked) {
                const blockReason = getRescheduleBlockReason ? getRescheduleBlockReason(booking) : null
                let message = 'Rescheduling is not available for this appointment'
                if (blockReason === 'offerBlocked') {
                  message = 'Rescheduling is turned off for this offer'
                } else if (blockReason === 'maxReschedules') {
                  message = 'You have already used all allowed reschedules for this appointment.'
                        } else if (blockReason === 'cutoff') {
                  message = 'Rescheduling is not available this close to the appointment time.'
                        }
                        return (
                          <div className="w-full text-center mt-2">
                    <p className="text-sm text-red-600 font-medium">{message}</p>
                  </div>
                )
              }
              return null
            })()}
          </div>
        </div>
      </div>
    )
}
