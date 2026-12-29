import React from 'react'
import { formatPriceFromUSD } from '../../utils/currencyUtils'
import { useSalon } from '../../contexts/SalonContext'
import {
  getDealProfessionalsForReview,
  getBookingProfessionalsForReview,
  getDealReviewKey,
  getDealPrimaryBooking,
  findDealSiblingBookings,
  areAllPackageVisitsCompleted,
  extractBookingDayNumber,
  getPaymentStatus,
  getPaymentStatusBadgeClass,
  isRescheduledBooking,
  parseAppointmentDateTime,
  pickOneVisitPerPackageDay,
  findPackageRescheduleAllBlocker,
  getPackageRescheduleAllBlockMessage,
  sortPackageDaysForPolicy,
  getCancellationByTag,
} from './dashboardUtils'
import {
  formatMainStatusSummary,
  getMainBookingLabel,
  getMainOrAppointmentDisplayId,
  getMainReferenceId,
  getUnifiedPackageStatus,
  getUnifiedPackageStatusLabel,
} from '../../utils/mainBookingDisplay'
import BookingListCard from './BookingListCard'

export default function DealPackageCard({
  item,
  bookingFilter,
  filterBorderClass,
  currency,
  formatDateForDisplay,
  formatTimeForDisplay,
  isDealExpanded,
  toggleDealExpand,
  canCancelAppointment,
  canRescheduleAppointment,
  getCancelBlockReason,
  getRescheduleBlockReason,
  handleCancelAppointment,
  handleReschedule,
  checkingRescheduleFee,
  setCheckingRescheduleFee,
  onCloseSidebar,
  isAppointmentExpired,
  cancellingBookingId,
  showReviewForBooking,
  reviewData,
  activeReviewTab,
  setActiveReviewProfessional,
  handleReviewRating,
  handleReviewComment,
  handleSubmitReview,
  submittingReviewBookingId,
  toggleReview,
  appointments,
  allBookings,
  getDealProfessionalsForReviewProp,
  getDealReviewKeyProp,
  cardProps,
}) {
  const { selectedSalon } = useSalon()
  const branchName = selectedSalon?.name || null
  const expanded = isDealExpanded(item.id)
  const firstDay = item.days?.[0]
  const firstDate = firstDay ? formatDateForDisplay(firstDay.date) : ''
  const firstTime = firstDay ? formatTimeForDisplay(firstDay.time) : ''
  const primaryDay =
    [...(item.days || [])].sort(
      (a, b) =>
        (Number(b.totalAmount ?? b.total_amount) || 0) -
        (Number(a.totalAmount ?? a.total_amount) || 0),
    )[0] || firstDay
  const dealUpcoming =
    bookingFilter === 'upcoming' &&
    primaryDay &&
    ['upcoming', 'confirmed', 'pending'].includes(
      String(primaryDay?.status || '').toLowerCase(),
    ) &&
    !isAppointmentExpired(primaryDay)
  const isCancellingDeal =
    primaryDay &&
    (cancellingBookingId === primaryDay.id ||
      (item.days || []).some((d) => d.id === cancellingBookingId))

  // Full package for header / review / totals.
  // Cancelled/missed: keep the pre-split reschedule wave from groupBookingsForDisplay
  // (do not re-merge every cancelled leftover in the shared group_booking_id).
  const seedDay = item.days?.[0] || null
  // Always chronological by visit date (Day 1 = earliest), then renumber.
  const sortByVisitDate = (days) =>
    [...(days || [])]
      .sort((a, b) => {
        const ta = parseAppointmentDateTime(a)?.getTime() || 0
        const tb = parseAppointmentDateTime(b)?.getTime() || 0
        if (ta !== tb) return ta - tb
        const da = Number(extractBookingDayNumber(a) || a.day_number) || 0
        const db = Number(extractBookingDayNumber(b) || b.day_number) || 0
        return da - db
      })
      .map((day, index) => ({ ...day, day_number: index + 1 }))
  const fullGroupDays = (() => {
    const base = Array.isArray(item.days) ? item.days : []
    if (bookingFilter === 'cancelled' || bookingFilter === 'missed') {
      return sortByVisitDate(base)
    }
    if (seedDay && Array.isArray(allBookings) && allBookings.length > 0) {
      const siblings = findDealSiblingBookings(seedDay, allBookings, {
        includeCancelled: true,
      })
      if (siblings.length >= base.length) return sortByVisitDate(siblings)
    }
    return sortByVisitDate(base)
  })()

  const statusOf = (d) => String(d?.status || '').toLowerCase()
  // Per-tab day rows — one visit per day_number (Cancelled waves already Day1+Day2).
  const tabDays = (() => {
    const all = fullGroupDays.length > 0 ? fullGroupDays : item.days || []
    if (bookingFilter === 'completed') {
      return pickOneVisitPerPackageDay(all, { statuses: ['completed'] })
    }
    if (bookingFilter === 'cancelled') {
      return pickOneVisitPerPackageDay(all, {
        statuses: ['cancelled', 'canceled'],
      })
    }
    if (bookingFilter === 'missed') {
      return pickOneVisitPerPackageDay(all, {
        statuses: ['missed', 'no_show'],
      })
    }
    if (bookingFilter === 'upcoming') {
      return pickOneVisitPerPackageDay(
        all.filter(
          (d) =>
            !['completed', 'cancelled', 'canceled', 'no_show', 'missed'].includes(
              statusOf(d),
            ),
        ),
      )
    }
    return pickOneVisitPerPackageDay(all)
  })()
  const nextUpcomingDay =
    fullGroupDays.find(
      (d) => !['completed', 'cancelled', 'canceled', 'no_show', 'missed'].includes(statusOf(d)),
    ) ||
    tabDays[0] ||
    firstDay

  const packageStatus = getUnifiedPackageStatus(fullGroupDays)
  const packageStatusLabel = getUnifiedPackageStatusLabel(packageStatus)
  const showPackageCompletedBadge =
    packageStatus === 'completed' ||
    packageStatus === 'partially_completed' ||
    bookingFilter === 'completed'
  const cancelledByTag =
    packageStatus === 'cancelled' || bookingFilter === 'cancelled'
      ? getCancellationByTag(
          tabDays.find((d) => ['cancelled', 'canceled'].includes(statusOf(d))) ||
            primaryDay ||
            tabDays[0] ||
            seedDay,
          { branchName },
        )
      : null

  const mainDisplayId =
    item.main_reference_id ||
    item.mainReferenceId ||
    getMainReferenceId(primaryDay) ||
    getMainReferenceId(seedDay) ||
    getMainOrAppointmentDisplayId(primaryDay || seedDay, { preferMain: true })
  const typeBadge =
    item.mainLabel ||
    getMainBookingLabel(item.main_booking_type || item.mainBookingType || primaryDay) ||
    (item.isPackageOffer ? 'Package' : item.isSingleParent ? 'Single' : 'Multi-visit')
  const isSingleParent =
    item.isSingleParent ||
    item.main_booking_type === 'single' ||
    item.mainBookingType === 'single' ||
    typeBadge === 'Single'
  const statusSummary = isSingleParent
    ? ''
    : formatMainStatusSummary(fullGroupDays)

  return (
                <div
                  id={`deal-card-${item.id}`}
                  className={`bg-white rounded-lg border-l-4 shadow-[0_-2px_6px_rgba(15,23,42,0.05),0_3px_10px_rgba(15,23,42,0.08)] hover:shadow-[0_-2px_8px_rgba(15,23,42,0.06),0_4px_14px_rgba(15,23,42,0.1)] transition ${filterBorderClass}`}
                >
                  <div className="p-3 sm:p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold text-base text-gray-900">
                            {item.offerTitle ||
                              (item.isPackageOffer
                                ? 'Package deal'
                                : isSingleParent
                                  ? 'Appointment'
                                  : 'Multi-visit booking')}
                          </h3>
                          <span className="inline-flex items-center text-[10px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full border border-primary/20">
                            {typeBadge}
                          </span>
                          {cancelledByTag && packageStatus === 'cancelled' ? (
                            <span className="inline-flex items-center text-[10px] font-bold text-red-700 bg-red-50 px-2 py-0.5 rounded-full border border-red-200">
                              {cancelledByTag}
                            </span>
                          ) : null}
                          {showPackageCompletedBadge ? (
                            <span
                              className={`inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                packageStatus === 'partially_completed'
                                  ? 'text-amber-800 bg-amber-50 border-amber-200'
                                  : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                              }`}
                            >
                              {packageStatus === 'partially_completed'
                                ? packageStatusLabel
                                : 'Completed'}
                            </span>
                          ) : null}
                          {(item.isRescheduled ||
                            (item.days || []).some((d) => isRescheduledBooking(d)) ||
                            fullGroupDays.some((d) => isRescheduledBooking(d))) &&
                          bookingFilter !== 'cancelled' &&
                          packageStatus !== 'cancelled' ? (
                            <span className="inline-flex items-center text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-200">
                              Rescheduled
                            </span>
                          ) : null}
                          {primaryDay ? (
                            <span
                              className={`inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-full ${getPaymentStatusBadgeClass(primaryDay)}`}
                            >
                              {getPaymentStatus(primaryDay)}
                            </span>
                          ) : null}
                        </div>
                        {mainDisplayId ? (
                          <p className="text-xs font-semibold text-gray-800 mt-1 font-mono tracking-tight">
                            {mainDisplayId}
                          </p>
                        ) : null}
                        <p className="text-xs text-gray-600 mt-1">
                          {isSingleParent
                            ? `1 visit · ${formatPriceFromUSD(item.packageTotal, currency)}`
                            : `${item.totalDays}-day ${item.isPackageOffer ? 'package' : 'booking'} · ${formatPriceFromUSD(item.packageTotal, currency)}${statusSummary ? ` · ${statusSummary}` : ''}`}
                        </p>
                        {!expanded && bookingFilter === 'upcoming' && nextUpcomingDay ? (
                          <p className="text-xs text-gray-500 mt-1">
                            Next: {formatDateForDisplay(nextUpcomingDay.date)}
                            {formatTimeForDisplay(nextUpcomingDay.time)
                              ? ` at ${formatTimeForDisplay(nextUpcomingDay.time)}`
                              : ''}
                          </p>
                        ) : null}
                        {!expanded && bookingFilter === 'completed' && tabDays[0] ? (
                          <p className="text-xs text-gray-500 mt-1">
                            {tabDays.length === 1
                              ? `Completed: ${formatDateForDisplay(tabDays[0].date)}`
                              : `${tabDays.length} of ${item.totalDays || fullGroupDays.length} days completed`}
                          </p>
                        ) : null}
                        {!expanded &&
                        bookingFilter !== 'upcoming' &&
                        bookingFilter !== 'completed' &&
                        firstDay ? (
                          <p className="text-xs text-gray-500 mt-1">
                            Starts {firstDate} at {firstTime}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap justify-end shrink-0">
                        {/* Upcoming / cancelled / missed: Show days top-right (same slot as review on completed) */}
                        {bookingFilter !== 'completed' ? (
                          <button
                            type="button"
                            onClick={() => toggleDealExpand(item.id)}
                            className="border border-gray-300 text-gray-700 py-1.5 px-3 rounded-lg hover:bg-gray-50 transition font-medium text-xs sm:text-sm flex items-center gap-1"
                          >
                            <i className={`fas fa-${expanded ? 'chevron-up' : 'chevron-down'} text-xs`}></i>
                            {expanded ? 'Hide details' : 'Show details'}
                          </button>
                        ) : null}
                        {bookingFilter === 'completed' && (() => {
                          const resolveDealPros =
                            getDealProfessionalsForReviewProp || getDealProfessionalsForReview
                          const resolveDealKey = getDealReviewKeyProp || getDealReviewKey
                          const packageFullyComplete = areAllPackageVisitsCompleted(fullGroupDays, {
                            totalDays: item.totalDays,
                          })
                          const reviewDays = packageFullyComplete ? fullGroupDays : tabDays
                          const dealPros = resolveDealPros(reviewDays)
                          const dealKey = resolveDealKey(item.id)
                          if (!dealKey) {
                            if (!packageFullyComplete && (item.days || []).length > 0) {
                              return (
                                <p className="text-xs text-gray-500 max-w-[14rem] text-right">
                                  Review unlocks after all {item.totalDays || 'package'} visits are completed.
                                </p>
                              )
                            }
                            return null
                          }

                          const existingDealReviews = fullGroupDays.flatMap((day) => {
                            const dbApt = appointments?.find((apt) => apt.id === day.id)
                            if (Array.isArray(dbApt?.reviews)) return dbApt.reviews
                            if (Array.isArray(day.reviews)) return day.reviews
                            return []
                          })
                          const reviewedIds = new Set(
                            existingDealReviews
                              .map((r) => (r?.professional_id != null ? String(r.professional_id) : null))
                              .filter(Boolean)
                          )
                          const prosById = new Map(
                            dealPros.map((p) => [String(p.id), { ...p, id: String(p.id) }]),
                          )
                          existingDealReviews.forEach((r) => {
                            const pid = r?.professional_id != null ? String(r.professional_id) : null
                            if (!pid || prosById.has(pid)) return
                            const fromDay = fullGroupDays
                              .flatMap((d) => getBookingProfessionalsForReview(d))
                              .find((p) => String(p.id) === pid)
                            prosById.set(pid, {
                              id: pid,
                              name: fromDay?.name || 'Professional',
                            })
                          })
                          const displayPros = Array.from(prosById.values())
                          if (displayPros.length === 0) {
                            if (!packageFullyComplete && (item.days || []).length > 0) {
                              return (
                                <p className="text-xs text-gray-500 max-w-[14rem] text-right">
                                  Review unlocks after all {item.totalDays || 'package'} visits are completed.
                                </p>
                              )
                            }
                            return null
                          }
                          const dealHasReview = displayPros.every((p) =>
                            reviewedIds.has(String(p.id)),
                          )
                          const dealShowReview = showReviewForBooking?.[dealKey]

                          if (!packageFullyComplete) {
                            return (
                              <p className="text-xs text-gray-500 max-w-[14rem] text-right">
                                Review unlocks after all {item.totalDays || fullGroupDays.length} package visits are completed.
                              </p>
                            )
                          }
                          if (!dealHasReview && !dealShowReview) {
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!expanded) toggleDealExpand(item.id)
                                  toggleReview(dealKey, fullGroupDays)
                                }}
                                className="bg-secondary text-white py-1.5 px-3 rounded-lg hover:bg-gray-800 transition font-medium text-sm inline-flex items-center gap-1.5"
                              >
                                <i className="far fa-star text-xs"></i>
                                Leave a review
                              </button>
                            )
                          }
                          if (dealHasReview) {
                            return (
                              <button
                                type="button"
                                onClick={() => toggleReview(dealKey, fullGroupDays)}
                                className="bg-emerald-50 text-emerald-700 border border-emerald-200 py-1.5 px-3 rounded-lg hover:bg-emerald-100 transition font-medium text-sm inline-flex items-center gap-1.5"
                              >
                                <i className="fas fa-check-circle text-xs"></i>
                                {dealShowReview ? 'Hide review' : 'Reviewed'}
                              </button>
                            )
                          }
                          return null
                        })()}
                      </div>
                    </div>

                    {/* Completed: Show days bottom-left like View Details on single bookings */}
                    {bookingFilter === 'completed' ? (
                      <div className="flex gap-2 mt-3 flex-wrap">
                        <button
                          type="button"
                          onClick={() => toggleDealExpand(item.id)}
                          className="border border-gray-300 text-gray-700 py-1.5 px-3 rounded-lg hover:bg-gray-50 transition font-medium text-xs sm:text-sm flex items-center gap-1"
                        >
                          <i className={`fas fa-${expanded ? 'chevron-up' : 'chevron-down'} text-xs`}></i>
                          {expanded ? 'Hide details' : 'Show details'}
                        </button>
                      </div>
                    ) : null}

                    {bookingFilter === 'completed' && (() => {
                      const resolveDealPros =
                        getDealProfessionalsForReviewProp || getDealProfessionalsForReview
                      const resolveDealKey = getDealReviewKeyProp || getDealReviewKey
                      const packageFullyComplete = areAllPackageVisitsCompleted(fullGroupDays, {
                        totalDays: item.totalDays,
                      })
                      const reviewDays = packageFullyComplete ? fullGroupDays : tabDays
                      const dealPros = resolveDealPros(reviewDays)
                      const dealKey = resolveDealKey(item.id)
                      if (!dealKey || !packageFullyComplete) return null

                      const existingDealReviews = fullGroupDays.flatMap((day) => {
                        const dbApt = appointments?.find((apt) => apt.id === day.id)
                        if (Array.isArray(dbApt?.reviews)) return dbApt.reviews
                        if (Array.isArray(day.reviews)) return day.reviews
                        return []
                      })
                      const reviewedIds = new Set(
                        existingDealReviews
                          .map((r) => (r?.professional_id != null ? String(r.professional_id) : null))
                          .filter(Boolean)
                      )
                      // Merge pros from completed days + any pro already reviewed on this package
                      const prosById = new Map(
                        dealPros.map((p) => [String(p.id), { ...p, id: String(p.id) }]),
                      )
                      existingDealReviews.forEach((r) => {
                        const pid = r?.professional_id != null ? String(r.professional_id) : null
                        if (!pid || prosById.has(pid)) return
                        const fromDay = fullGroupDays
                          .flatMap((d) => getBookingProfessionalsForReview(d))
                          .find((p) => String(p.id) === pid)
                        prosById.set(pid, {
                          id: pid,
                          name:
                            fromDay?.name ||
                            r.professional_name ||
                            'Professional',
                          appointmentIds: r.appointment_id ? [r.appointment_id] : [],
                        })
                      })
                      const displayPros = Array.from(prosById.values())
                      if (displayPros.length === 0) return null
                      const dealHasReview = displayPros.every((p) =>
                        reviewedIds.has(String(p.id)),
                      )
                      const dealShowReview = showReviewForBooking?.[dealKey]
                      const dealActiveProfId =
                        activeReviewTab?.[dealKey] || displayPros[0]?.id || null
                      const dealDraft =
                        (dealActiveProfId && reviewData?.[dealKey]?.[dealActiveProfId]) || {
                          rating: 0,
                          comment: '',
                        }
                      const dealActiveName =
                        displayPros.find((p) => String(p.id) === String(dealActiveProfId))?.name ||
                        'the professional'
                      const savedComment = (r) =>
                        r?.comment || r?.review_text || r?.text || ''

                      if (!dealShowReview) return null

                      return (
                        <div className="mt-3">
                            <div className="bg-gray-50 rounded-lg p-4 mb-3 border border-gray-200">
                              <div className="flex justify-between items-center mb-4">
                                <h4 className="font-semibold text-gray-900">
                                  {dealHasReview
                                    ? displayPros.length > 1
                                      ? 'Your package reviews'
                                      : 'Your package review'
                                    : displayPros.length > 1
                                      ? 'Review your package'
                                      : 'Leave a review'}
                                </h4>
                                <button
                                  type="button"
                                  onClick={() => toggleReview(dealKey, fullGroupDays)}
                                  className="text-primary hover:underline text-sm font-medium"
                                >
                                  Hide review
                                </button>
                              </div>

                              {displayPros.length > 1 && (
                                <div
                                  className="flex flex-nowrap gap-2 mb-3 overflow-x-auto overscroll-x-contain pb-1 -mx-0.5 px-0.5 touch-pan-x [&::-webkit-scrollbar]:hidden"
                                  style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                                >
                                  {displayPros.map((prof) => {
                                    const isActive =
                                      String(prof.id) === String(dealActiveProfId)
                                    const draft = reviewData?.[dealKey]?.[prof.id] || {}
                                    const hasSaved = reviewedIds.has(String(prof.id))
                                    const hasDraft =
                                      (draft.rating || 0) > 0 ||
                                      String(draft.comment || '').trim().length > 0 ||
                                      hasSaved
                                    return (
                                      <button
                                        key={prof.id}
                                        type="button"
                                        onClick={() =>
                                          setActiveReviewProfessional?.(dealKey, prof.id)
                                        }
                                        className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                                          isActive
                                            ? 'bg-secondary text-white border-secondary'
                                            : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                                        }`}
                                      >
                                        {prof.name}
                                        {hasDraft ? ' •' : ''}
                                      </button>
                                    )
                                  })}
                                </div>
                              )}

                              <p className="text-gray-700 mb-3">
                                How was your experience with {dealActiveName}?
                              </p>

                              {dealHasReview ? (
                                <>
                                  <div className="flex gap-1 mb-4">
                                    {[1, 2, 3, 4, 5].map((star) => {
                                      const saved =
                                        existingDealReviews.find(
                                          (r) =>
                                            String(r.professional_id) ===
                                            String(dealActiveProfId),
                                        ) || null
                                      const rating = Number(saved?.rating) || 0
                                      return (
                                        <div key={star} className="text-2xl">
                                          <i
                                            className={`${
                                              star <= rating
                                                ? 'fas fa-star text-yellow-400'
                                                : 'far fa-star text-gray-300'
                                            }`}
                                          ></i>
                                        </div>
                                      )
                                    })}
                                  </div>
                                  <textarea
                                    value={savedComment(
                                      existingDealReviews.find(
                                        (r) =>
                                          String(r.professional_id) ===
                                          String(dealActiveProfId),
                                      ),
                                    )}
                                    disabled
                                    className="w-full px-4 py-3 border border-gray-300 rounded-lg bg-gray-100 resize-none cursor-not-allowed"
                                    rows="3"
                                  ></textarea>
                                </>
                              ) : (
                                <>
                                  <div className="flex gap-1 mb-4">
                                    {[1, 2, 3, 4, 5].map((star) => (
                                      <button
                                        key={star}
                                        type="button"
                                        onClick={() =>
                                          handleReviewRating(dealKey, star, dealActiveProfId)
                                        }
                                        className="text-2xl focus:outline-none hover:scale-110 transition-transform cursor-pointer"
                                        disabled={!dealActiveProfId}
                                      >
                                        <i
                                          className={`${
                                            star <= (dealDraft.rating || 0)
                                              ? 'fas fa-star text-yellow-400'
                                              : 'far fa-star text-gray-300'
                                          }`}
                                        ></i>
                                      </button>
                                    ))}
                                  </div>
                                  <textarea
                                    value={dealDraft.comment || ''}
                                    onChange={(e) =>
                                      handleReviewComment(
                                        dealKey,
                                        e.target.value,
                                        dealActiveProfId
                                      )
                                    }
                                    placeholder={`Share your experience with ${dealActiveName}...`}
                                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent resize-none mb-3"
                                    rows="3"
                                    disabled={!dealActiveProfId}
                                  ></textarea>
                                  {displayPros.length > 1 && (
                                    <p className="text-xs text-gray-500 mb-3">
                                      Switch chips to review each professional, then submit all at once.
                                    </p>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleSubmitReview(dealKey)}
                                    disabled={
                                      submittingReviewBookingId === dealKey || !dealActiveProfId
                                    }
                                    className={`bg-secondary text-white py-1.5 px-3 rounded-lg transition font-medium text-sm flex items-center gap-2 ${
                                      submittingReviewBookingId === dealKey
                                        ? 'opacity-50 cursor-not-allowed'
                                        : 'hover:bg-gray-800'
                                    }`}
                                  >
                                    {submittingReviewBookingId === dealKey ? (
                                      <>
                                        <i className="fas fa-spinner fa-spin"></i>
                                        <span>Submitting...</span>
                                      </>
                                    ) : displayPros.length > 1 ? (
                                      `Submit ${displayPros.length} reviews`
                                    ) : (
                                      'Submit review'
                                    )}
                                  </button>
                                </>
                              )}
                            </div>
                        </div>
                      )
                    })()}

                    {dealUpcoming && !isSingleParent && (() => {
                      const packageDays = sortPackageDaysForPolicy(
                        tabDays.length > 0 ? tabDays : item.days || [],
                      )
                      const policyDayForCancel =
                        packageDays[0] ||
                        [...(item.days || [])].sort((a, b) => {
                          const da = parseAppointmentDateTime(a)?.getTime() || 0
                          const db = parseAppointmentDateTime(b)?.getTime() || 0
                          return da - db
                        })[0] ||
                        primaryDay

                      const cancelAllowed =
                        canCancelAppointment &&
                        canCancelAppointment(policyDayForCancel)

                      // Reschedule-all: any day at max / cutoff / past blocks the package action
                      const rescheduleBlocker = findPackageRescheduleAllBlocker(
                        packageDays,
                        (day) =>
                          getRescheduleBlockReason
                            ? getRescheduleBlockReason(day)
                            : canRescheduleAppointment &&
                                !canRescheduleAppointment(day)
                              ? 'blocked'
                              : 'none',
                      )
                      const rescheduleAllowed = !rescheduleBlocker
                      const checkingThisDeal =
                        checkingRescheduleFee === primaryDay.id ||
                        packageDays.some((d) => checkingRescheduleFee === d.id)

                      const cancelOk = cancelAllowed
                      const rescheduleOk = rescheduleAllowed
                      let policyNotice = null
                      if (!cancelOk || !rescheduleOk) {
                        const c = getCancelBlockReason
                          ? getCancelBlockReason(policyDayForCancel)
                          : null
                        if (!cancelOk && !rescheduleOk) {
                          if (c === 'offerBlocked' || rescheduleBlocker?.reason === 'offerBlocked') {
                            policyNotice =
                              'Cancel and reschedule are turned off for this offer.'
                          } else if (rescheduleBlocker) {
                            policyNotice = getPackageRescheduleAllBlockMessage(
                              rescheduleBlocker,
                              { forCard: true },
                            )
                          } else if (c === 'cutoff') {
                            policyNotice =
                              'Too close to the visit time to cancel or reschedule.'
                          } else if (c === 'past') {
                            policyNotice =
                              'This package can no longer be cancelled or rescheduled.'
                          } else {
                            policyNotice =
                              'Cancel and reschedule are not available for this package.'
                          }
                        } else if (!cancelOk) {
                          if (c === 'offerBlocked') {
                            policyNotice = 'Cancellation is turned off for this offer.'
                          } else if (c === 'cutoff') {
                            policyNotice = 'Too close to the visit time to cancel.'
                          } else if (c === 'past') {
                            policyNotice = 'This package can no longer be cancelled.'
                          } else {
                            policyNotice =
                              'Cancellation is not available for this package.'
                          }
                        } else if (rescheduleBlocker) {
                          policyNotice = getPackageRescheduleAllBlockMessage(
                            rescheduleBlocker,
                            { forCard: true },
                          )
                        }
                      }

                      const cancelBtnStyle = !cancelAllowed || isCancellingDeal
                        ? {
                            backgroundColor: '#F3F4F6',
                            borderColor: '#E5E7EB',
                            color: '#9CA3AF',
                          }
                        : {
                            backgroundColor: '#FEF2F2',
                            borderColor: '#FECACA',
                            color: '#DC2626',
                          }
                      const rescheduleBtnStyle =
                        !rescheduleAllowed || checkingThisDeal
                          ? {
                              backgroundColor: '#F3F4F6',
                              borderColor: '#E5E7EB',
                              color: '#9CA3AF',
                            }
                          : {
                              backgroundColor: '#EFF6FF',
                              borderColor: '#BFDBFE',
                              color: '#2563EB',
                            }

                      return (
                        <div className="mb-2">
                          {policyNotice ? (
                            <p
                              className="mb-2"
                              style={{
                                fontSize: 12,
                                fontWeight: 500,
                                color: '#DC2626',
                                lineHeight: '18px',
                              }}
                            >
                              {policyNotice}
                            </p>
                          ) : null}
                          <div className="flex items-stretch" style={{ gap: 8 }}>
                            <button
                              type="button"
                              onClick={() =>
                                handleCancelAppointment(primaryDay.id, {
                                  cancelGroup: true,
                                })
                              }
                              disabled={!cancelAllowed || isCancellingDeal}
                              className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 border transition font-semibold"
                              style={{
                                ...cancelBtnStyle,
                                borderWidth: 1,
                                borderRadius: 8,
                                padding: '8px',
                                fontSize: 11,
                                cursor:
                                  !cancelAllowed || isCancellingDeal
                                    ? 'not-allowed'
                                    : 'pointer',
                                opacity: isCancellingDeal ? 0.7 : 1,
                              }}
                              title={
                                item.isPackageOffer
                                  ? 'Cancels all days of this package'
                                  : 'Cancels all visits of this Multi-visit booking'
                              }
                            >
                              {isCancellingDeal ? (
                                <>
                                  <i className="fas fa-spinner fa-spin text-xs"></i>
                                  Cancelling...
                                </>
                              ) : (
                                <>
                                  <i className="far fa-times-circle text-xs"></i>
                                  Cancel all
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (
                                  !rescheduleAllowed ||
                                  !handleReschedule ||
                                  checkingRescheduleFee
                                ) {
                                  return
                                }
                                setCheckingRescheduleFee(primaryDay.id)
                                try {
                                  await handleReschedule(
                                    primaryDay,
                                    onCloseSidebar,
                                    { rescheduleGroup: true },
                                  )
                                } catch (error) {
                                  console.error('Error in handleReschedule:', error)
                                } finally {
                                  setTimeout(
                                    () => setCheckingRescheduleFee(null),
                                    500,
                                  )
                                }
                              }}
                              disabled={!rescheduleAllowed || checkingThisDeal}
                              className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 border transition font-semibold"
                              style={{
                                ...rescheduleBtnStyle,
                                borderWidth: 1,
                                borderRadius: 8,
                                padding: '8px',
                                fontSize: 11,
                                cursor:
                                  !rescheduleAllowed || checkingThisDeal
                                    ? 'not-allowed'
                                    : 'pointer',
                                opacity: checkingThisDeal ? 0.7 : 1,
                              }}
                              title={
                                item.isPackageOffer
                                  ? 'Reschedule all days of this package'
                                  : 'Reschedule all days'
                              }
                            >
                              {checkingThisDeal ? (
                                <>
                                  <i className="fas fa-spinner fa-spin text-xs"></i>
                                  Checking...
                                </>
                              ) : (
                                <>
                                  <i className="far fa-calendar-alt text-xs"></i>
                                  Reschedule all
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )
                    })()}

                    {expanded && (
                      <div className="space-y-2 mt-3">
                        {/* Package payment / policy fees: only in Appointment Details, not on list. */}
                        {tabDays.map((day, index) => {
                          // Prefer remapped chronological day_number (earliest = Day 1).
                          const dayNumber =
                            Number(extractBookingDayNumber(day) || day.day_number) ||
                            index + 1
                          // Match app: day title gets "(Rescheduled)" when that visit was moved
                          // (parent badge alone is not enough — per-day label must show it too).
                          const dayRescheduled =
                            bookingFilter !== 'cancelled' && isRescheduledBooking(day)
                          return (
                            <BookingListCard
                              key={day.id}
                              {...cardProps}
                              booking={{
                                ...day,
                                day_number: dayNumber,
                                package_manage_mode:
                                  day.package_manage_mode ||
                                  (day.offer_id ? 'all' : 'per_day'),
                                primaryBooking: primaryDay || seedDay,
                              }}
                              cardTitle={
                                isSingleParent
                                  ? 'Visit'
                                  : `Appointment ${dayNumber} of ${item.totalDays}${
                                      dayRescheduled ? ' (Rescheduled)' : ''
                                    }`
                              }
                              nested
                              inDeal
                            />
                          )
                        })}
                      </div>
                    )}
                </div>
              </div>
  )
}
