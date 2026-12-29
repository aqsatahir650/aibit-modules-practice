import React from 'react'
import AlertModal from '../AlertModal'
import Step1Specialists from '../booking/Step1Specialists'
import Step2DateTime from '../booking/Step2DateTime'
import Step3Review from '../booking/Step3Review'
import { getEligibleProfessionalsForService } from '../../services/professionalService'

export default function ServiceBookingModalView({
  booking,
  setBooking,
  step,
  setStep,
  specialists,
  categories,
  onClose,
  onConfirm,
  onFavoriteAppointment,
  onLoginTrigger,
  lockClose,
  businessHours,
  salonId,
  onOpenSplitPlanner,
  vm,
}) {
  const {

    alert,
    dismissAlert,
    bookingSteps,
    perServiceAllowed,
    isPerServiceMode,
    requireSameDateForPerService,
    activeServiceScheduleKey,
    setActiveServiceScheduleKey,
    activeSchedulingDay,
    setActiveSchedulingDay,
    selectedTimePeriod,
    setSelectedTimePeriod,
    groupedTimeSlots,
    loadingSlots,
    availabilityDiagnostics,
    canUseBooking,
    assignedProfessional,
    serviceAssignments,
    loadingAssignment,
    isConfirming,
    setIsConfirming,
    isFavorited,
    setIsFavorited,
    favoriting,
    setFavoriting,
    professionalPickerIndex,
    setProfessionalPickerIndex,
    applyDurationSplitForDate,
    collapseDurationSplitToSingleDay,
    applyMultiDayDateSelection,
    clearMultiDayDateAndTime,
    onPendingOneDayPrompt,
    checkBookingConflict,
    hasPerServiceConflict,
    getProfessionalsForService,
    getServiceProfessional,
    selectProfessionalForService,
    handleNext,
    canProceed,
    packageRescheduleChoice,
    setPackageRescheduleChoice,
    handlePackageRescheduleBack,
    canConfirmBooking,
    handleAddToCart,
    isAddingToCart,
    confirmBlockedReason,
    hasCompleteSchedule,
    liveBookingService,
    getServiceReviewSchedule,
    calculateSubtotal,
    calculateTax,
    taxPercent,
    taxPolicy,
    calculateDiscount,
    calculateDiscountUSD,
    calculateTotal,
    calculateTotalDuration,
    quoteError,
    quoteLoading,
    formatPriceDisplay,
    applyDiscount,
    SCHEDULING_MODE_CONTINUOUS,
    SCHEDULING_MODE_PER_SERVICE,
    serviceScheduleKey,
    serviceDayNumber,
    normalizeTimeSelection,
    parseServiceScheduleDuration,
    resolveBookingProfessionalName,
    resolveBookingProfessionalId,
    serviceWantsAnyProfessional,
    toIsoDateKey,
    getTodayIso,
    getDealSequenceMinDate,
    getDealSequenceMaxDate,
    evaluateDurationOverflow,
    sumServicesDurationMinutes,
    getRepresentativeOpenMinutes,
    getOpenMinutesForDate,
    formatDurationHoursLabel,
    getOfferBookingWindow,
    areAllServicesTimed,
    earliestSelectionStart,
    addMinutesHHMM,
    validatePerServiceSelections,
    clearInvalidLaterDealDays,
    getAllowedPaymentMethodsForOffer,
    setAlert,
    durationSplitStatus,
    setDurationSplitStatus,
  } = vm

  const isChoiceStep = step === 0 && booking?.packageReschedule?.active
  // Date & Time is wider for the calendar + slots grid; all steps size to content (no empty bottom gap).
  const isDateTimeStep = step === 2
  const panelMaxH = 'max-h-[92vh] sm:max-h-[min(820px,90vh)]'
  const panelWidth = isDateTimeStep ? 'max-w-4xl' : 'max-w-2xl'

  return (
    <div
      className={`fixed inset-0 bg-black/50 flex z-50 overscroll-none ${
        isChoiceStep
          ? 'items-center justify-center p-4'
          : 'items-end sm:items-center sm:justify-center p-0 sm:p-4'
      }`}
      onClick={lockClose ? undefined : onClose}
      role="presentation"
    >
      <div
        className={`bg-white flex flex-col overflow-hidden overscroll-contain w-full ${
          isChoiceStep
            ? 'rounded-2xl max-w-md shadow-2xl max-h-[90vh]'
            : `rounded-t-2xl sm:rounded-2xl ${panelWidth} ${
                step === 3
                  ? `h-[min(820px,92vh)] ${panelMaxH}`
                  : `h-auto ${panelMaxH}`
              }`
        }`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className={`flex-shrink-0 bg-white border-b px-4 z-10 ${isChoiceStep ? 'py-3.5 rounded-t-2xl' : 'py-2 rounded-t-2xl'}`}>
          <div className={`flex justify-between items-center ${step > 0 ? 'mb-1.5' : ''}`}>
            <h2 className="text-lg sm:text-xl font-bold">
              {booking?.packageReschedule?.active
                ? 'Reschedule Package'
                : booking?.visitReschedule?.active
                  ? 'Reschedule Appointment'
                  : 'Book Appointment'}
            </h2>
            <button
              type="button"
              onClick={lockClose ? undefined : onClose}
              disabled={lockClose}
              className={`text-gray-500 hover:text-gray-700 ${lockClose ? 'opacity-30 cursor-not-allowed' : ''}`}
              aria-label="Close"
            >
              <i className="fas fa-times text-lg"></i>
            </button>
          </div>
          
          {/* Progress Steps — hidden on package-reschedule choice screen */}
          {step > 0 && (
          <div className="flex items-center justify-center gap-1.5 sm:gap-2">
            {bookingSteps.map((stepName, index) => (
              <React.Fragment key={index}>
                <div className="flex flex-col items-center">
                  <div
                    className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center font-bold text-xs sm:text-sm mb-1 ${
                      step >= index + 1
                        ? 'bg-secondary text-white'
                        : 'bg-gray-200 text-gray-500'
                    }`}
                  >
                    {index + 1}
                  </div>
                  <span
                    className={`text-[10px] sm:text-xs font-medium text-center whitespace-nowrap ${
                      step >= index + 1 ? 'text-primary' : 'text-gray-500'
                    }`}
                  >
                    {stepName}
                  </span>
                </div>
                {index < bookingSteps.length - 1 && (
                  <div
                    className={`h-0.5 w-6 sm:w-8 md:w-10 ${
                      step > index + 1 ? 'bg-secondary' : 'bg-gray-200'
                    }`}
                  ></div>
                )}
              </React.Fragment>
            ))}
          </div>
          )}
        </div>
        
        <div
          className={`min-h-0 overscroll-contain px-4 ${
            step === 3
              ? 'flex-1 flex flex-col overflow-hidden py-3 sm:py-4'
              : `overflow-y-auto ${isChoiceStep ? 'py-5' : 'py-3 sm:py-4'}`
          }`}
        >
          {/* Step 0: Package reschedule — compact choice sheet */}
          {isChoiceStep && (
            <div>
              <h3 className="text-base sm:text-lg font-bold text-gray-900 mb-1">
                What would you like to change?
              </h3>
              <p className="text-sm text-gray-500 mb-5">
                Select an option to reschedule this package.
              </p>
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setPackageRescheduleChoice('datetime')
                    setStep(2)
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3.5 border border-gray-200 rounded-xl hover:bg-gray-50 hover:border-primary/40 transition text-left shadow-sm"
                >
                  <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
                    <i className="far fa-calendar-alt"></i>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900">
                      Select New Date &amp; Time
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5 leading-snug">
                      Keep the same professionals and choose different dates.
                    </p>
                  </div>
                  <i className="fas fa-chevron-right text-gray-400 text-xs shrink-0"></i>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPackageRescheduleChoice('professional')
                    setStep(1)
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3.5 border border-gray-200 rounded-xl hover:bg-gray-50 hover:border-primary/40 transition text-left shadow-sm"
                >
                  <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
                    <i className="far fa-user"></i>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900">
                      Change Professional
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5 leading-snug">
                      Choose different professionals, then pick new dates.
                    </p>
                  </div>
                  <i className="fas fa-chevron-right text-gray-400 text-xs shrink-0"></i>
                </button>
              </div>
            </div>
          )}

          {/* Step 1: Choose a professional for each offer/service */}
          {step === 1 && (
            <Step1Specialists
              booking={booking}
              getServiceProfessional={getServiceProfessional}
              getProfessionalsForService={getProfessionalsForService}
              selectProfessionalForService={selectProfessionalForService}
              professionalPickerIndex={professionalPickerIndex}
              setProfessionalPickerIndex={setProfessionalPickerIndex}
            />
          )}

          
          {/* Step 2: Choose Date & Time */}
          {step === 2 && (
            <Step2DateTime
              booking={booking}
              setBooking={setBooking}
              perServiceAllowed={perServiceAllowed}
              isPerServiceMode={isPerServiceMode}
              requireSameDateForPerService={requireSameDateForPerService}
              SCHEDULING_MODE_CONTINUOUS={SCHEDULING_MODE_CONTINUOUS}
              SCHEDULING_MODE_PER_SERVICE={SCHEDULING_MODE_PER_SERVICE}
              activeServiceScheduleKey={activeServiceScheduleKey}
              setActiveServiceScheduleKey={setActiveServiceScheduleKey}
              activeSchedulingDay={activeSchedulingDay}
              setActiveSchedulingDay={setActiveSchedulingDay}
              selectedTimePeriod={selectedTimePeriod}
              setSelectedTimePeriod={setSelectedTimePeriod}
              groupedTimeSlots={groupedTimeSlots}
              loadingSlots={loadingSlots}
              availabilityDiagnostics={availabilityDiagnostics}
              canUseBooking={canUseBooking}
              onLoginTrigger={onLoginTrigger}
              onChangeProfessional={(alt) => {
                const altId = alt?.professionalId || alt?.id
                if (altId) {
                  const live =
                    (specialists || []).find((p) => String(p.id) === String(altId)) ||
                    {
                      id: altId,
                      name: alt?.professionalName || 'Professional',
                    }
                  setBooking((prev) => ({
                    ...prev,
                    specialist: live,
                    services: (prev.services || []).map((s) => ({
                      ...s,
                      professional: live,
                      selectedProfessional: live,
                      professional_id: live.id,
                    })),
                  }))
                }
                setStep(1)
              }}
              onSelectFittingService={(service, professional = null) => {
                if (!service?.id) return
                setBooking((prev) => {
                  const eligible = getEligibleProfessionalsForService(
                    specialists,
                    service,
                    categories,
                  )
                  const chosen =
                    (professional?.id &&
                      eligible.find((pro) => String(pro.id) === String(professional.id))) ||
                    (prev.specialist?.id &&
                      prev.specialist.id !== 'any' &&
                      eligible.find((pro) => String(pro.id) === String(prev.specialist.id))) ||
                    eligible[0] ||
                    professional ||
                    null
                  const nextService = {
                    ...service,
                    professional: chosen || null,
                    selectedProfessional: chosen || null,
                    professional_id: chosen?.id && chosen.id !== 'any' ? chosen.id : null,
                  }
                  return {
                    ...prev,
                    specialist: chosen || prev.specialist,
                    services: [nextService],
                    time: null,
                    daySelections: Array.isArray(prev.daySelections)
                      ? prev.daySelections.map((d) => ({ ...d, time: null }))
                      : prev.daySelections,
                    serviceTimeSelections: {},
                  }
                })
              }}
              categories={categories}
              formatPriceDisplay={formatPriceDisplay}
              businessHours={businessHours}
              specialists={specialists}
              serviceScheduleKey={serviceScheduleKey}
              serviceDayNumber={serviceDayNumber}
              normalizeTimeSelection={normalizeTimeSelection}
              parseServiceScheduleDuration={parseServiceScheduleDuration}
              resolveBookingProfessionalName={resolveBookingProfessionalName}
              resolveBookingProfessionalId={resolveBookingProfessionalId}
              serviceWantsAnyProfessional={serviceWantsAnyProfessional}
              toIsoDateKey={toIsoDateKey}
              getTodayIso={getTodayIso}
              getDealSequenceMinDate={getDealSequenceMinDate}
              getDealSequenceMaxDate={getDealSequenceMaxDate}
              evaluateDurationOverflow={evaluateDurationOverflow}
              sumServicesDurationMinutes={sumServicesDurationMinutes}
              getRepresentativeOpenMinutes={getRepresentativeOpenMinutes}
              getOpenMinutesForDate={getOpenMinutesForDate}
              formatDurationHoursLabel={formatDurationHoursLabel}
              getOfferBookingWindow={getOfferBookingWindow}
              areAllServicesTimed={areAllServicesTimed}
              earliestSelectionStart={earliestSelectionStart}
              addMinutesHHMM={addMinutesHHMM}
              validatePerServiceSelections={validatePerServiceSelections}
              clearInvalidLaterDealDays={clearInvalidLaterDealDays}
              applyDurationSplitForDate={applyDurationSplitForDate}
              collapseDurationSplitToSingleDay={collapseDurationSplitToSingleDay}
              applyMultiDayDateSelection={applyMultiDayDateSelection}
              clearMultiDayDateAndTime={clearMultiDayDateAndTime}
              onPendingOneDayPrompt={onPendingOneDayPrompt}
              dismissAlert={dismissAlert}
              setAlert={setAlert}
              checkBookingConflict={checkBookingConflict}
              hasPerServiceConflict={hasPerServiceConflict}
              getProfessionalsForService={getProfessionalsForService}
              salonId={salonId}
              onSplitStatusChange={setDurationSplitStatus}
              onOpenSplitPlanner={onOpenSplitPlanner}
            />
          )}


          {/* Step 3: Review & Confirm */}
          {step === 3 && (
            <div className="flex-1 min-h-0 flex flex-col">
              <Step3Review
                booking={booking}
                setBooking={setBooking}
                assignedProfessional={assignedProfessional}
                serviceAssignments={serviceAssignments}
                loadingAssignment={loadingAssignment}
                specialists={specialists}
                categories={categories}
                serviceWantsAnyProfessional={serviceWantsAnyProfessional}
                resolveBookingProfessionalId={resolveBookingProfessionalId}
                liveBookingService={liveBookingService}
                getServiceReviewSchedule={getServiceReviewSchedule}
                calculateSubtotal={calculateSubtotal}
                calculateTax={calculateTax}
                taxPercent={taxPercent}
                taxPolicy={taxPolicy}
                calculateDiscount={calculateDiscount}
                calculateDiscountUSD={calculateDiscountUSD}
                calculateTotal={calculateTotal}
                calculateTotalDuration={calculateTotalDuration}
                formatPriceDisplay={formatPriceDisplay}
                applyDiscount={applyDiscount}
                quoteError={quoteError}
                quoteLoading={quoteLoading}
                getAllowedPaymentMethodsForOffer={getAllowedPaymentMethodsForOffer}
              />
            </div>
          )}
        </div>
          
        {/* Navigation Buttons - Fixed at Bottom (hidden on compact choice step) */}
        {!isChoiceStep && (
        <div className="flex-shrink-0 bg-white border-t px-4 py-2.5 rounded-b-2xl">
          <div className="flex justify-between">
            {(() => {
              const isPackageReschedule = Boolean(booking?.packageReschedule?.active)
              const showBack = isPackageReschedule ? step > 0 : step > 1
              const showNext = step > 0 && step < 3
              const nextLabel =
                booking?.editingCartItemId &&
                ((booking?.cartEditFocus === 'professional' && step === 1) ||
                  (booking?.cartEditFocus === 'datetime' && step === 2))
                  ? 'Save to cart'
                  : 'Next'
              return (
                <>
                  {showBack ? (
                    <button
                      type="button"
                      onClick={handlePackageRescheduleBack}
                      className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 transition text-sm"
                    >
                      <i className="fas fa-arrow-left mr-2"></i>Back
                    </button>
                  ) : (
                    <div className="flex-1" aria-hidden="true" />
                  )}
                  {showNext && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        handleNext()
                      }}
                      disabled={!canProceed()}
                      className="brand-btn px-4 py-2 rounded-lg text-sm flex items-center shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition"
                    >
                      <span>{nextLabel}</span>
                      {nextLabel === 'Next' ? (
                        <i className="fas fa-arrow-right ml-2"></i>
                      ) : null}
                    </button>
                  )}
                </>
              )
            })()}
            
            {step === 3 && (
              <div className="flex items-center gap-3 ml-auto">
                {/* Favorite Button */}
                {canUseBooking && !booking.deal && booking.date && booking.time && booking.services.length > 0 && onFavoriteAppointment && (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      if (!canUseBooking || favoriting) return
                      setFavoriting(true)
                      try {
                        const next = !isFavorited
                        await onFavoriteAppointment(
                          {
                            ...booking,
                          },
                          next,
                        )
                        setIsFavorited(next)
                      } catch (error) {
                        console.error('Error favoriting appointment:', error)
                        setAlert({
                          show: true,
                          type: 'error',
                          title: 'Error',
                          message: error?.message || 'Failed to favorite appointment. Please try again.'
                        })
                      } finally {
                        setFavoriting(false)
                      }
                    }}
                    disabled={favoriting}
                    className={`px-4 py-2 rounded-lg transition text-sm flex items-center gap-2 ${
                      isFavorited
                        ? 'bg-red-50 text-red-600 hover:bg-red-100'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    } ${favoriting ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    {favoriting ? (
                      <i className="fas fa-spinner fa-spin"></i>
                    ) : (
                      <i className={`fas ${isFavorited ? 'fa-heart' : 'fa-heart'}`}></i>
                    )}
                    <span>{isFavorited ? 'Favorited' : 'Favorite'}</span>
                  </button>
                )}
                
                {/* Add to cart (draft — does not lock slots) */}
                {!booking.packageReschedule?.active && !booking.visitReschedule?.active && (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      if (isAddingToCart || isConfirming) return
                      await handleAddToCart?.()
                    }}
                    disabled={
                      isAddingToCart ||
                      isConfirming ||
                      quoteLoading ||
                      !!quoteError ||
                      !canConfirmBooking()
                    }
                    className="px-4 py-2 rounded-lg text-sm flex items-center gap-2 border border-gray-300 bg-white text-gray-800 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isAddingToCart ? (
                      <>
                        <i className="fas fa-spinner fa-spin" />
                        <span>Adding…</span>
                      </>
                    ) : (
                      <>
                        <i className="fas fa-cart-plus" />
                        <span>{booking?.editingCartItemId ? 'Update cart' : 'Add to cart'}</span>
                      </>
                    )}
                  </button>
                )}

                {/* Confirm Booking Button */}
              <button
                type="button"
                onClick={async (e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (!canUseBooking) {
                    setAlert({
                      show: true,
                      type: 'info',
                      title: 'Account Required',
                      message: 'Please create an account or sign in to complete your booking.'
                    })
                    return
                  }
                  if (isConfirming) return
                  if (quoteError) {
                    setAlert({
                      show: true,
                      type: 'error',
                      title: 'Unavailable',
                      message:
                        quoteError ||
                        'This service or professional is no longer available. Please go back and select another option.',
                    })
                    return
                  }
                  if (!canConfirmBooking()) {
                    const reason = typeof confirmBlockedReason === 'function'
                      ? confirmBlockedReason()
                      : null
                    setAlert({
                      show: true,
                      type: quoteError ? 'error' : 'warning',
                      title: quoteError ? 'Unavailable' : 'Cannot Confirm Yet',
                      message: reason || 'Please finish your booking details, then try again.',
                    })
                    return
                  }
                  setIsConfirming(true)
                  try {
                    await Promise.resolve(onConfirm?.())
                  } catch (err) {
                    console.error('Confirm booking failed:', err)
                    setAlert({
                      show: true,
                      type: 'error',
                      title: 'Booking Failed',
                      message: err?.message || 'Could not confirm booking. Please try again.',
                    })
                  } finally {
                    setIsConfirming(false)
                  }
                }}
                disabled={isConfirming || quoteLoading || !!quoteError || !canConfirmBooking()}
                className={`brand-btn px-4 py-2 rounded-lg text-sm flex items-center gap-2 relative z-20 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed ${
                  isConfirming ? 'opacity-70' : ''
                }`}
              >
                {loadingAssignment ? (
                  <>
                    <i className="fas fa-spinner fa-spin"></i>
                    <span>Assigning...</span>
                  </>
                ) : isConfirming ? (
                  <>
                    <i className="fas fa-spinner fa-spin"></i>
                    <span>Confirming...</span>
                  </>
                ) : (
                  <>
                    <span>
                      {booking.packageReschedule?.active
                        ? 'Confirm Reschedule'
                        : 'Confirm Booking'}
                    </span>
                    <i className="fas fa-check"></i>
                  </>
                )}
              </button>
              </div>
            )}
          </div>
        </div>
        )}
      </div>

      <AlertModal
        show={alert.show}
        type={alert.type}
        title={alert.title}
        message={alert.message}
        confirmText={alert.confirmText || 'OK'}
        cancelText={alert.cancelText || 'Cancel'}
        onConfirm={() => {
          if (typeof alert.onConfirm === 'function') {
            alert.onConfirm()
            return
          }
          dismissAlert()
        }}
        onCancel={() => {
          if (typeof alert.onCancel === 'function') {
            alert.onCancel()
            return
          }
          dismissAlert()
        }}
      />
    </div>
  )
}
