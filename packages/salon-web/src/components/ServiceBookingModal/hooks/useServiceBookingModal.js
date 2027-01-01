import { useState, useEffect, useRef } from 'react'
import Calendar from '../../Calendar'
import { useAuth } from '../../../hooks/useAuth'
import { useCurrency } from '../../../contexts/CurrencyContext'
import { formatPrice } from '../../../utils/currencyUtils'
import { getAvailableTimeSlots, getAvailableTimeSlotsForAnySpecialist, getAvailableTimeSlotsForAllProfessionals, getAvailableTimeSlotsForSequentialAny, findBestAvailableProfessional } from '../../../services/appointmentService'
import { optimizeProfessionalImage } from '../../../utils/imageUtils'
import { getEligibleProfessionalsForService, withAnyProfessionalOption } from '../../../services/professionalService'
import { isDemoMode } from '../../../utils/demoMode'
import {
  fetchBookingQuote,
  quoteToUiTotals,
  resolveBookingQuoteErrorMessage,
  findUnavailableBookingItems,
  BOOKING_QUOTE_UNAVAILABLE_MESSAGE,
} from '../../../utils/bookingQuote'
import { getTaxPolicy } from '../../../services/taxService'
import { getSelectedSalonId } from '../../../utils/salonScope'
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock'
import TimeSlotsSkeleton from '../../TimeSlotsSkeleton'
import { parseServiceDuration, calculateServiceTimeRange } from '../../Dashboard/dashboardUtils'
import {
  getAllowedPaymentMethodsForOffer,
  getOfferBookingWindow,
} from '../../../utils/offerPackagePolicy'
import {
  SCHEDULING_MODE_CONTINUOUS,
  SCHEDULING_MODE_PER_SERVICE,
  canUsePerServiceScheduling,
  isOfferOrPackageDeal,
  serviceScheduleKey,
  areAllServicesTimed,
  earliestSelectionStart,
  normalizeTimeSelection,
  parseDurationMinutes as parseServiceScheduleDuration,
  validatePerServiceSelections,
  addMinutesHHMM,
} from '../../../utils/serviceScheduling'
import { evaluateDurationOverflow, sumServicesDurationMinutes, getRepresentativeOpenMinutes, getOpenMinutesForDate, formatDurationHoursLabel } from '../../../utils/openHoursOverflow'
import { liveServiceForCart, liveProfessionalForCart } from '../../../utils/bookingCartUtils'
import { releaseStalePaymentHoldsForUser } from '../../../utils/paymentHoldUtils'

import {
  toIsoDateKey,
  shiftIsoDate,
  getTodayIso,
  serviceDayNumber,
  resolveBookingProfessionalId,
  resolveBookingProfessionalName,
  serviceWantsAnyProfessional,
  parseDurationMinutes,
  getDealSequenceMinDate,
  getDealSequenceMaxDate,
  clearInvalidLaterDealDays,
} from '../../booking/bookingModalHelpers'
import {
  createCheckBookingConflict,
  createHasPerServiceConflict,
} from '../serviceBookingConflictHelpers'
import {
  groupTimeSlotsByPeriod,
  getDefaultTimeSlots,
  isPastTimeSlot,
  filterSlotsWithinSalonHours,
  slotSelectionMatches,
} from '../serviceBookingTimeSlotHelpers'
import {
  getRescheduleExcludeAppointmentIds,
  getRescheduleApiExcludeAppointmentId,
  buildRescheduleIgnoreBusyWindows,
  getOriginalAppointmentDateKey,
  markExactBookedRescheduleSlot,
  resolveRescheduleAppointmentForDate,
} from '../../../utils/rescheduleSlotRules'

export function useServiceBookingModal({
  booking,
  setBooking,
  step,
  setStep,
  specialists,
  categories,
  bookings = [],
  onClose,
  onConfirm,
  onFavoriteAppointment,
  onLoginTrigger,
  lockClose = false,
  businessHours = null,
  salonId: salonIdProp = null,
}) {
  const { user } = useAuth()
  // Campaign demo: allow booking UI without a real account
  const canUseBooking = !!user || isDemoMode()
  const { currency } = useCurrency()
  const [alert, setAlert] = useState({
    show: false,
    type: 'info',
    title: '',
    message: '',
    confirmText: 'OK',
    cancelText: 'Cancel',
    onConfirm: null,
    onCancel: null,
  })
  const [durationSplitStatus, setDurationSplitStatus] = useState(null)

  const dismissAlert = () =>
    setAlert({
      show: false,
      type: 'info',
      title: '',
      message: '',
      confirmText: 'OK',
      cancelText: 'Cancel',
      onConfirm: null,
      onCancel: null,
    })

  const applyDurationSplitForDate = (date, overflow) => {
    const totalDays = Math.max(2, Number(overflow.totalDays) || 2)
    setActiveSchedulingDay(1)
    setActiveServiceScheduleKey(null)
    setSelectedTimePeriod(null)
    setBooking((prev) => ({
      ...prev,
      services: overflow.services,
      deal: overflow.deal,
      discount: 0,
      discountCode: '',
      date: '',
      time: null,
      serviceTimeSelections: {},
      schedulingMode: SCHEDULING_MODE_CONTINUOUS,
      daySelections: Array.from({ length: totalDays }, (_, i) =>
        i === 0 ? { date, time: null } : { date: '', time: null }
      ),
    }))
  }

  const collapseDurationSplitToSingleDay = (date) => {
    setActiveSchedulingDay(1)
    setActiveServiceScheduleKey(null)
    setSelectedTimePeriod(null)
    setBooking((prev) => ({
      ...prev,
      services: (prev.services || []).map((s) => ({
        ...s,
        day_number: 1,
      })),
      deal: null,
      discount: 0,
      discountCode: '',
      date,
      time: null,
      serviceTimeSelections: {},
      schedulingMode: SCHEDULING_MODE_CONTINUOUS,
      daySelections: [],
    }))
  }

  const applyMultiDayDateSelection = (date) => {
    const prevSelections = [...(booking.daySelections || [])]
    let nextSelections = [...prevSelections]
    while (nextSelections.length < booking.deal.total_days) {
      nextSelections.push({ date: '', time: null })
    }
    nextSelections[activeSchedulingDay - 1] = {
      ...(nextSelections[activeSchedulingDay - 1] || {}),
      date,
      time: null,
    }

    const isCartTimeEdit =
      booking?.editingCartItemId &&
      booking?.cartEditSingleService &&
      booking?.cartEditFocus === 'datetime'
    const isPackageDeal = isOfferOrPackageDeal(booking?.deal)
    // Duration-split cart edit keeps other days locked.
    // Package/offer cart (and normal booking) may clear later days that break order.
    const lockLaterDaysInCart = isCartTimeEdit && !isPackageDeal
    if (!lockLaterDaysInCart) {
      nextSelections = clearInvalidLaterDealDays(
        nextSelections,
        activeSchedulingDay - 1,
        date,
      )
    }

    const clearedDayNumbers = []
    if (!lockLaterDaysInCart) {
      for (let i = activeSchedulingDay; i < nextSelections.length; i += 1) {
        const hadDate = Boolean(toIsoDateKey(prevSelections[i]?.date))
        const nowEmpty = !toIsoDateKey(nextSelections[i]?.date)
        if (hadDate && nowEmpty) clearedDayNumbers.push(i + 1)
      }
    }

    const clearedDaySet = new Set([
      Number(activeSchedulingDay),
      ...clearedDayNumbers,
    ])
    const nextServiceTimes = { ...(booking.serviceTimeSelections || {}) }
    ;(booking.services || []).forEach((service, index) => {
      if (clearedDaySet.has(serviceDayNumber(service))) {
        delete nextServiceTimes[serviceScheduleKey(service, index)]
      }
    })

    const packageReselect =
      isCartTimeEdit && isPackageDeal && clearedDayNumbers.length > 0

    setBooking({
      ...booking,
      daySelections: nextSelections,
      serviceTimeSelections: nextServiceTimes,
      ...(packageReselect ? { cartEditPackageReselect: true } : {}),
    })
    setSelectedTimePeriod(null)

    if (packageReselect) {
      const dayLabel =
        clearedDayNumbers.length === 1
          ? `Day ${clearedDayNumbers[0]}`
          : `Days ${clearedDayNumbers.join(', ')}`
      setAlert({
        show: true,
        type: 'info',
        title: 'Package days updated',
        message: `This is a multi-day package. ${dayLabel} must be after Day ${activeSchedulingDay}, so ${clearedDayNumbers.length === 1 ? 'it was' : 'they were'} cleared. Choose a time for Day ${activeSchedulingDay}, then select ${dayLabel} again.`,
        confirmText: 'OK',
      })
    }
  }

  /** Tap an already-selected multi-day date to clear that day's date + time. */
  const clearMultiDayDateAndTime = (_date) => {
    if (!(booking.deal?.total_days > 1)) return
    let nextSelections = [...(booking.daySelections || [])]
    while (nextSelections.length < booking.deal.total_days) {
      nextSelections.push({ date: '', time: null })
    }
    nextSelections[activeSchedulingDay - 1] = {
      ...(nextSelections[activeSchedulingDay - 1] || {}),
      date: '',
      time: null,
    }
    const nextServiceTimes = { ...(booking.serviceTimeSelections || {}) }
    ;(booking.services || []).forEach((service, index) => {
      if (serviceDayNumber(service) === Number(activeSchedulingDay)) {
        delete nextServiceTimes[serviceScheduleKey(service, index)]
      }
    })
    setBooking({
      ...booking,
      daySelections: nextSelections,
      serviceTimeSelections: nextServiceTimes,
    })
    setSelectedTimePeriod(null)
  }

  const [availableTimes, setAvailableTimes] = useState([])
  const [groupedTimeSlots, setGroupedTimeSlots] = useState([])
  const [selectedTimePeriod, setSelectedTimePeriod] = useState(null) // null = all, 'Morning', 'Afternoon', 'Evening'
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [availabilityDiagnostics, setAvailabilityDiagnostics] = useState(null)
  // Duration-split: wait for slots before "Book on one day?" vs no-slots message
  const [pendingOneDayPrompt, setPendingOneDayPrompt] = useState(null)
  const oneDayPromptSawLoadingRef = useRef(false)
  const oneDayPromptPendingIdRef = useRef(null)
  const oneDayPromptFetchGenRef = useRef(0)
  // Keep pending (full-cart probe) alive while the confirm dialog is open so
  // Day-1-only refetch does not wipe the long Sunday slots behind the popup.
  const oneDayPromptAlertShownRef = useRef(null)
  const [assignedProfessional, setAssignedProfessional] = useState(null)
  const [serviceAssignments, setServiceAssignments] = useState({})
  const [loadingAssignment, setLoadingAssignment] = useState(false)
  const [isConfirming, setIsConfirming] = useState(false)
  const [isFavorited, setIsFavorited] = useState(!!booking?.favoriteAfterConfirm)
  const [favoriting, setFavoriting] = useState(false)
  const [activeSchedulingDay, setActiveSchedulingDay] = useState(() => {
    const focusDay = Number(booking?.cartEditFocusDayNumber)
    const totalDays = Number(booking?.deal?.total_days) || 1
    if (Number.isFinite(focusDay) && focusDay > 0) {
      return Math.min(focusDay, Math.max(1, totalDays))
    }
    return 1
  })
  const [activeServiceScheduleKey, setActiveServiceScheduleKey] = useState(null)
  const slotFetchIdRef = useRef(0)
  // When date/day/pro context is unchanged, refresh slots silently (no skeleton blink)
  // so another customer's booking can still grey out times without flashing the UI.
  const slotUiContextRef = useRef('')
  const bookingSteps = ['Specialist', 'Date & Time', 'Review']
  const [serverQuote, setServerQuote] = useState(null)
  const [quoteError, setQuoteError] = useState(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [taxPolicy, setTaxPolicy] = useState(null)
  const [professionalPickerIndex, setProfessionalPickerIndex] = useState(null)
  useBodyScrollLock(true)

  // Cart "Change time/pro" on a specific service/day: jump to that day and prefill.
  useEffect(() => {
    if (!booking?.editingCartItemId) return
    const focusDay = Number(booking.cartEditFocusDayNumber)
    const totalDays = Number(booking?.deal?.total_days) || 1
    if (Number.isFinite(focusDay) && focusDay > 0) {
      const nextDay = Math.min(focusDay, Math.max(1, totalDays))
      setActiveSchedulingDay((prev) => (prev === nextDay ? prev : nextDay))
    }
    if (booking.cartEditSingleService && booking.cartEditFocus === 'professional') {
      const idx = Number(booking.cartEditFocusServiceIndex)
      if (Number.isFinite(idx) && idx >= 0) {
        setProfessionalPickerIndex(idx)
      }
    }
  }, [
    booking?.editingCartItemId,
    booking?.cartEditFocusDayNumber,
    booking?.cartEditFocusServiceIndex,
    booking?.cartEditSingleService,
    booking?.cartEditFocus,
    booking?.deal?.total_days,
  ])

  const isVisitReschedule = Boolean(booking?.visitReschedule?.active)
  const isPackageRescheduleActive = Boolean(booking?.packageReschedule?.active)
  const isRescheduleFlow = isVisitReschedule || isPackageRescheduleActive
  const schedulingModeLocked = Boolean(
    booking?.schedulingModeLocked || booking?.visitReschedule?.lockMode,
  )
  // Toggle only for new bookings — reschedule locks to inferred Together / By service
  const perServiceAllowed =
    canUsePerServiceScheduling(booking?.deal, booking?.services) &&
    !isRescheduleFlow &&
    !schedulingModeLocked
  const isPerServiceMode =
    booking?.schedulingMode === SCHEDULING_MODE_PER_SERVICE &&
    (canUsePerServiceScheduling(booking?.deal, booking?.services) ||
      (schedulingModeLocked && isVisitReschedule))
  const requireSameDateForPerService = isPerServiceMode && isVisitReschedule

  // Force continuous mode for offers/packages; default continuous otherwise.
  // Never override a locked reschedule mode (by-service visit reschedule).
  useEffect(() => {
    if (schedulingModeLocked) return
    if (!canUsePerServiceScheduling(booking?.deal, booking?.services)) {
      if (booking?.schedulingMode === SCHEDULING_MODE_PER_SERVICE) {
        setBooking((prev) => ({
          ...prev,
          schedulingMode: SCHEDULING_MODE_CONTINUOUS,
          serviceTimeSelections: {},
        }))
      }
      return
    }
    if (!booking?.schedulingMode) {
      setBooking((prev) => ({
        ...prev,
        schedulingMode: SCHEDULING_MODE_CONTINUOUS,
        serviceTimeSelections: prev.serviceTimeSelections || {},
      }))
    }
  }, [
    booking?.deal,
    booking?.services?.length,
    booking?.schedulingMode,
    schedulingModeLocked,
    setBooking,
  ])

  // Keep an active service selected while picking per-service times
  useEffect(() => {
    if (!isPerServiceMode || step !== 2) return
    const services = booking.services || []
    const dayServices = booking.deal?.total_days > 1
      ? services
          .map((s, index) => ({ s, index }))
          .filter(({ s }) => serviceDayNumber(s) === Number(activeSchedulingDay))
      : services.map((s, index) => ({ s, index }))
    if (dayServices.length === 0) return
    const selections = booking.serviceTimeSelections || {}
    const stillValid = dayServices.some(
      ({ s, index }) => serviceScheduleKey(s, index) === activeServiceScheduleKey
    )
    if (stillValid) return
    const firstUntimed = dayServices.find(({ s, index }) => {
      const key = serviceScheduleKey(s, index)
      return !normalizeTimeSelection(selections[key], parseServiceScheduleDuration(s))?.start
    })
    const pick = firstUntimed || dayServices[0]
    setActiveServiceScheduleKey(serviceScheduleKey(pick.s, pick.index))
  }, [
    isPerServiceMode,
    step,
    booking.services,
    booking.serviceTimeSelections,
    booking.deal?.total_days,
    activeSchedulingDay,
    activeServiceScheduleKey,
  ])

  const ANY_SPECIALIST = {
    id: 'any',
    name: 'Any Professional',
    specialty: 'Fastest match',
    role: 'Fastest match',
    image: '',
    image_url: null,
    rating: 0,
  }

  // Default every staffed service without an explicit pro to "Any Professional"
  // so Continue / Next works without opening each dropdown.
  useEffect(() => {
    // Reschedule keeps the pros already on the visit.
    if (booking?.packageReschedule?.active || booking?.visitReschedule?.active) return

    const services = booking?.services || []
    if (!services.length || !specialists?.length) return

    let changed = false
    const nextServices = services.map((service) => {
      const current =
        service?.professional || service?.selectedProfessional || null
      const eligible = getEligibleProfessionalsForService(specialists, service, categories)
      if (!eligible.length) return service
      const eligibleIds = eligible.map((pro) => pro.id).filter(Boolean)

      // Already Any — just ensure candidate ids are filled once the roster loads.
      if (current?.id === 'any') {
        const prevIds = service.allowedProfessionalIds || []
        const same =
          prevIds.length === eligibleIds.length &&
          prevIds.every((id) => eligibleIds.includes(id))
        if (same && service.allowAnyProfessional) return service
        changed = true
        return {
          ...service,
          professional: ANY_SPECIALIST,
          selectedProfessional: ANY_SPECIALIST,
          professional_id: null,
          allowAnyProfessional: true,
          allowedProfessionalIds: eligibleIds,
        }
      }

      if (current?.id) return service

      changed = true
      return {
        ...service,
        professional: ANY_SPECIALIST,
        selectedProfessional: ANY_SPECIALIST,
        professional_id: null,
        allowAnyProfessional: true,
        allowedProfessionalIds: eligibleIds,
      }
    })
    if (!changed) return

    setBooking((prev) => ({
      ...prev,
      services: nextServices,
      specialist:
        prev.specialist?.id && prev.specialist.id !== 'any'
          ? prev.specialist
          : ANY_SPECIALIST,
    }))
  }, [
    booking?.deal?.id,
    booking?.deal?.isDurationSplit,
    booking?.packageReschedule?.active,
    booking?.visitReschedule?.active,
    booking?.services,
    specialists,
    categories,
    setBooking,
  ])

  // After auto-assign on Review, going back to Select Professional must not keep the
  // concrete person locked on the service (Hina). Restore Any for those rows so a
  // new pick (Ahmad) can replace them cleanly. Explicit customer picks are kept.
  useEffect(() => {
    if (step !== 1) return
    setBooking((prev) => {
      const services = prev?.services || []
      if (!services.length) return prev
      let changed = false
      const nextServices = services.map((service) => {
        const explicitPick =
          service?.allowAnyProfessional !== true &&
          service?.professional?.id &&
          service.professional.id !== 'any'
        if (explicitPick) {
          if (!service.assignedProfessional && !service.finalizedProfessional) {
            return service
          }
          changed = true
          return {
            ...service,
            assignedProfessional: null,
            finalizedProfessional: null,
            autoAssignedProfessionalId: null,
          }
        }

        const wasAutoAssigned =
          service?.allowAnyProfessional === true ||
          service?.assignedProfessional ||
          service?.autoAssignedProfessionalId ||
          service?.professional?.id === 'any' ||
          service?.selectedProfessional?.id === 'any'
        if (!wasAutoAssigned) return service
        if (
          service?.professional?.id === 'any' &&
          !service?.assignedProfessional &&
          !service?.finalizedProfessional &&
          !service?.autoAssignedProfessionalId
        ) {
          return service
        }

        changed = true
        const eligibleIds =
          Array.isArray(service.allowedProfessionalIds) && service.allowedProfessionalIds.length
            ? service.allowedProfessionalIds
            : getEligibleProfessionalsForService(specialists, service, categories)
                .map((pro) => pro.id)
                .filter(Boolean)
        return {
          ...service,
          professional: ANY_SPECIALIST,
          selectedProfessional: ANY_SPECIALIST,
          professional_id: null,
          allowAnyProfessional: true,
          allowedProfessionalIds: eligibleIds,
          assignedProfessional: null,
          finalizedProfessional: null,
          autoAssignedProfessionalId: null,
        }
      })
      if (!changed) return prev
      const first = nextServices.find((s) => s?.professional?.id) || nextServices[0]
      return {
        ...prev,
        services: nextServices,
        specialist: first?.professional || ANY_SPECIALIST,
      }
    })
  }, [step, setBooking, specialists, categories])

  useEffect(() => {
    if (!booking?.deal) return
    const nextDiscount =
      Number(booking.deal?.pricing?.discount ?? booking.deal?.pricing?.discountAmount ?? 0) || 0
    if (nextDiscount !== (booking.discount || 0)) {
      setBooking((prev) => ({ ...prev, discount: nextDiscount }))
    }
  }, [booking?.deal, booking?.deal?.pricing, booking?.discount, setBooking])

  // Keep review payment UI consistent by preselecting a default option.
  useEffect(() => {
    if (step !== 3) return
    // Package reschedule keeps the original payment method (already paid / fee handled separately)
    if (booking?.packageReschedule?.active) {
      const locked = booking.packageReschedule.paymentMethod
      if (locked && booking.paymentMethod !== locked) {
        setBooking((prev) => ({ ...prev, paymentMethod: locked }))
      }
      return
    }
    const allowed = getAllowedPaymentMethodsForOffer(booking?.deal)
    if (booking?.paymentMethod && allowed.includes(booking.paymentMethod)) return
    setBooking((prev) => ({
      ...prev,
      paymentMethod: allowed.includes('cash') ? 'cash' : (allowed[0] || 'cash'),
    }))
  }, [step, booking?.paymentMethod, booking?.deal, booking?.packageReschedule, setBooking])

  // Auto-select earliest valid date when entering date & time (or switching deal day)
  useEffect(() => {
    if (step !== 2) return

    setBooking((prev) => {
      if (prev.deal?.total_days > 1) {
        const selections = [...(prev.daySelections || [])]
        while (selections.length < prev.deal.total_days) {
          selections.push({ date: '', time: null })
        }
        const idx = activeSchedulingDay - 1

        // Day 2 was auto-set to "today" before Day 1 → Day 1 max = yesterday → no dates.
        // If later days make Day 1's range empty, clear them so Day 1 is selectable again.
        if (activeSchedulingDay === 1) {
          const day1Min = getDealSequenceMinDate(selections, 1, prev.deal)
          const day1Max = getDealSequenceMaxDate(selections, 1)
          if (day1Max && day1Min && day1Max < day1Min) {
            for (let i = 1; i < selections.length; i += 1) {
              selections[i] = { date: '', time: null }
            }
            return { ...prev, daySelections: selections }
          }
        }

        // Prefer original visit date when still valid; never restore a date before Day N-1.
        const group =
          prev.rescheduleGroupAppointments ||
          prev.packageReschedule?.originalDays ||
          []
        const dayVisit = resolveRescheduleAppointmentForDate(
          null,
          group,
          null,
          activeSchedulingDay,
        )
        const fromVisit = getOriginalAppointmentDateKey(dayVisit)
        const seqMin = getDealSequenceMinDate(selections, activeSchedulingDay, prev.deal)

        // Do NOT auto-pick Day 2+ until Day N-1 has a date.
        if (activeSchedulingDay > 1) {
          const prevDate = selections[activeSchedulingDay - 2]?.date
          if (!prevDate) return prev
        }

        const currentDate = selections[idx]?.date || ''
        // Keep existing date when still valid (after Day N-1 / today)
        if (currentDate && (!seqMin || currentDate >= seqMin)) {
          return prev
        }

        let dateToUse = fromVisit || seqMin
        if (!dateToUse || (seqMin && dateToUse < seqMin)) {
          dateToUse = seqMin
        }
        if (!dateToUse) return prev
        if (currentDate === dateToUse) return prev

        selections[idx] = {
          ...(selections[idx] || {}),
          date: dateToUse,
          time: null,
        }

        return { ...prev, daySelections: selections }
      }

      if (prev.date) return prev
      const offerStart = prev.deal?.starts_at ? toIsoDateKey(prev.deal.starts_at) : null
      const today = getTodayIso()
      const initialDate = offerStart && offerStart > today ? offerStart : today
      return { ...prev, date: initialDate, time: null }
    })
  }, [step, activeSchedulingDay, setBooking])

  const checkBookingConflict = createCheckBookingConflict({
    booking,
    bookings,
    activeSchedulingDay,
    serviceDayNumber,
    parseDurationMinutes,
  })

  const hasPerServiceConflict = createHasPerServiceConflict({
    isPerServiceMode,
    booking,
    parseDurationMinutes,
    serviceDayNumber,
    toIsoDateKey,
  })

  // Server-authoritative quote for review totals (no local tax/discount math)
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      const salonId = booking.deal?.salon_id || booking.salon_id || getSelectedSalonId()
      const serviceIds = (booking.services || []).map((s) => s?.id).filter(Boolean)
      if (!salonId || serviceIds.length === 0) {
        if (!cancelled) {
          setServerQuote(null)
          setQuoteError(null)
          setQuoteLoading(false)
        }
        return
      }
      if (!cancelled) {
        setQuoteLoading(true)
        setQuoteError(null)
      }
      const cartServices = booking.services || []
      const cartProfessional =
        booking.specialist ||
        booking.assignedProfessional ||
        assignedProfessional ||
        null
      try {
        const promoCode = booking.promoCode || (booking.deal ? null : booking.discountCode) || null
        const quote = await fetchBookingQuote({
          salonId,
          serviceIds,
          offerId: booking.deal?.isDurationSplit ? null : booking.deal?.id,
          promoCode,
        })
        // Quote only checks services — also block deactivated professionals
        const unavailable = await findUnavailableBookingItems({
          salonId,
          services: cartServices,
          professional: cartProfessional,
        }).catch(() => ({ message: null }))
        if (!cancelled) {
          setServerQuote(quote)
          setQuoteError(unavailable?.message || null)
          if (quote?.discountAmount != null) {
            setBooking((prev) => ({
              ...prev,
              discount: Number(quote.discountAmount) || 0,
            }))
          }
        }
      } catch (error) {
        console.warn('Quote failed in ServiceBookingModal:', error?.message || error)
        const message = await resolveBookingQuoteErrorMessage(error, {
          salonId,
          services: cartServices,
          professional: cartProfessional,
        }).catch(() => BOOKING_QUOTE_UNAVAILABLE_MESSAGE)
        if (!cancelled) {
          setServerQuote(null)
          setQuoteError(message || BOOKING_QUOTE_UNAVAILABLE_MESSAGE)
        }
      } finally {
        if (!cancelled) setQuoteLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [
    booking.services,
    booking.specialist,
    booking.assignedProfessional,
    assignedProfessional,
    booking.deal?.id,
    booking.deal?.salon_id,
    booking.deal?.isDurationSplit,
    booking.promoCode,
    booking.discountCode,
  ])

  useEffect(() => {
    let cancelled = false
    const salonId = booking.deal?.salon_id || booking.salon_id || getSelectedSalonId()
    if (!salonId) return
    getTaxPolicy(salonId)
      .then((res) => {
        if (cancelled) return
        if (res?.enabled) {
          setTaxPolicy(res)
        } else {
          setTaxPolicy({ enabled: false, percentage: 0 })
        }
      })
      .catch(() => {
        if (!cancelled) setTaxPolicy({ enabled: false, percentage: 0 })
      })
    return () => {
      cancelled = true
    }
  }, [booking.deal?.salon_id, booking.salon_id])

  // Date used for slot loading — string only so time select/unselect does not refetch
  const slotDateKey = booking.deal?.total_days > 1
    ? (booking.daySelections?.[activeSchedulingDay - 1]?.date || '')
    : requireSameDateForPerService
      ? (booking.date || '')
      : isPerServiceMode && activeServiceScheduleKey
        ? (booking.serviceTimeSelections?.[activeServiceScheduleKey]?.date || booking.date || '')
        : (booking.date || '')

  // Stable fingerprints so catalog hydrate / new array identity does not thrash fetches.
  // Appointment updates still change bookingsConflictKey → silent slot refresh.
  const servicesSlotKey = (booking.services || [])
    .map(
      (s) =>
        `${s?.id || ''}:${serviceDayNumber(s)}:${resolveBookingProfessionalId(s) || s?.professional?.id || 'any'}:${s?.allowAnyProfessional ? 1 : 0}`,
    )
    .join('|')
  const bookingsConflictKey = (bookings || [])
    .map(
      (b) =>
        `${b?.id || ''}:${b?.date || b?.appointment_date || ''}:${b?.time || b?.start_time || ''}:${b?.status || ''}:${b?.updated_at || b?.updatedAt || ''}`,
    )
    .join('|')
  const specialistsSlotKey = (specialists || [])
    .map((s) => s?.id)
    .filter(Boolean)
    .join(',')
  const categoriesSlotKey = (categories || [])
    .map((c) => c?.id)
    .filter(Boolean)
    .join(',')

  // Fetch available time slots when date and professional are selected
  useEffect(() => {
    const fetchId = ++slotFetchIdRef.current
    const isCurrent = () => fetchId === slotFetchIdRef.current

    const readSelectedTimeFrom = (state) => {
      if (isPerServiceMode && activeServiceScheduleKey) {
        return state.serviceTimeSelections?.[activeServiceScheduleKey] || null
      }
      if (state.deal?.total_days > 1) {
        return state.daySelections?.[activeSchedulingDay - 1]?.time || null
      }
      return state.time || null
    }

    const selectedTimeStillOpen = (slots, selected) => {
      if (!selected) return true
      const match = (slots || []).find((slot) => slotSelectionMatches(selected, slot))
      if (!match) return false
      if (match.disabled || match.booked || match.available === false) return false
      return true
    }

    const applyFetchedSlots = (formattedSlots, diagnostics = null) => {
      setAvailableTimes(formattedSlots)
      setGroupedTimeSlots(groupTimeSlotsByPeriod(formattedSlots))
      setAvailabilityDiagnostics(diagnostics || null)
      // Always inspect the latest booking — a stale closure from fetch-start
      // used to wipe a time the user just clicked (Change time / package Day N).
      setBooking((prev) => {
        const selected = readSelectedTimeFrom(prev)
        if (!selected || selectedTimeStillOpen(formattedSlots, selected)) return prev

        if (isPerServiceMode && activeServiceScheduleKey) {
          const cur = prev.serviceTimeSelections?.[activeServiceScheduleKey]
          if (!cur?.start && !cur?.slot && !cur?.time) return prev
          const next = { ...(prev.serviceTimeSelections || {}) }
          next[activeServiceScheduleKey] = cur?.date ? { date: cur.date } : {}
          if (!cur?.date) delete next[activeServiceScheduleKey]
          return {
            ...prev,
            serviceTimeSelections: next,
            time: earliestSelectionStart(next) ? prev.time : null,
          }
        }
        if (prev.deal?.total_days > 1) {
          const sels = [...(prev.daySelections || [])]
          const idx = activeSchedulingDay - 1
          if (!sels[idx]?.time) return prev
          sels[idx] = { ...(sels[idx] || {}), time: null }
          return { ...prev, daySelections: sels }
        }
        if (!prev.time) return prev
        return { ...prev, time: null }
      })
    }

    const fetchAvailableSlots = async () => {
      // Book-on-one-day probe: use ALL services so a short free window (e.g. Fri 3:30–6)
      // cannot look bookable just because Day 1's subset fits.
      const probeFullCart = !!pendingOneDayPrompt
      const isMultiDay = !probeFullCart && booking.deal?.total_days > 1
      const activeDate = slotDateKey
      const rescheduleGroupAppointments =
        booking?.rescheduleGroupAppointments ||
        booking?.packageReschedule?.originalDays ||
        []
      let activeServices = isMultiDay
        ? (booking.services || []).filter((s) => serviceDayNumber(s) === Number(activeSchedulingDay))
        : (booking.services || [])

      // Package Day 2+: if services were stamped day_number=1, fall back to that day's visit services
      if (isMultiDay && activeServices.length === 0) {
        const dayVisit = resolveRescheduleAppointmentForDate(
          null,
          rescheduleGroupAppointments,
          activeDate || null,
          activeSchedulingDay,
        )
        const visitServices = Array.isArray(dayVisit?.services) ? dayVisit.services : []
        if (visitServices.length > 0) {
          activeServices = visitServices.map((s) => ({
            ...s,
            day_number: Number(activeSchedulingDay) || 1,
            professional:
              s.professional || dayVisit.specialist || dayVisit.professionalData?.primary || null,
          }))
        }
      }

      // Cart Fix issue / Change time on one row: pack from that service onward
      // so slot length matches the remaining chain (not the whole day).
      // Do NOT require start >= previous.end here — if Day 2 already overflowed,
      // previous.end can sit past close and wipe every slot. Save still preserves
      // earlier services when the chosen start is after previous.end.
      const cartFocusDatetime =
        !probeFullCart &&
        !isPerServiceMode &&
        booking?.editingCartItemId &&
        booking?.cartEditSingleService &&
        booking?.cartEditFocus === 'datetime'
      if (cartFocusDatetime) {
        const indexedDay = (booking.services || [])
          .map((s, index) => ({ s, index }))
          .filter(({ s }) => serviceDayNumber(s) === Number(activeSchedulingDay))
        // Prefer service id (stable) over index (can drift after hydrate/reorder).
        let focusPos = -1
        if (booking.cartEditFocusServiceId) {
          focusPos = indexedDay.findIndex(
            ({ s }) => String(s?.id) === String(booking.cartEditFocusServiceId),
          )
        }
        if (focusPos < 0) {
          focusPos = indexedDay.findIndex(
            ({ index }) => Number(index) === Number(booking.cartEditFocusServiceIndex),
          )
        }
        // If focus can't be resolved on this day, keep the full day (safe fallback).
        if (focusPos >= 0) {
          activeServices = indexedDay.slice(focusPos).map(({ s }) => s)
        }
      }

      // Per-service mode: load slots for the selected service only (skip during full-cart probe)
      if (!probeFullCart && isPerServiceMode && activeServiceScheduleKey) {
        const indexed = (booking.services || []).map((s, index) => ({ s, index }))
        const match = indexed.find(
          ({ s, index }) => serviceScheduleKey(s, index) === activeServiceScheduleKey
        )
        if (match) {
          if (!isMultiDay || serviceDayNumber(match.s) === Number(activeSchedulingDay)) {
            activeServices = [match.s]
          }
        }
      }

      if (!activeDate) {
        if (!isCurrent()) return
        slotUiContextRef.current = ''
        setAvailableTimes([])
        setGroupedTimeSlots([])
        setAvailabilityDiagnostics(null)
        setLoadingSlots(false)
        return
      }

      // During full-cart probe, still load even if By-service has no active chip yet.
      if (!probeFullCart && isPerServiceMode && !activeServiceScheduleKey) {
        if (!isCurrent()) return
        setAvailableTimes([])
        setGroupedTimeSlots([])
        setAvailabilityDiagnostics(null)
        setLoadingSlots(false)
        return
      }

      // User-facing context (date / day / pro / service). Catalog & bookings refreshes
      // keep the same key → silent update (no skeleton). Context change → show loader.
      const servicesFp = (activeServices || [])
        .map(
          (s) =>
            `${s?.id || ''}:${resolveBookingProfessionalId(s) || s?.professional?.id || 'any'}`,
        )
        .join(',')
      const uiContext = [
        activeDate,
        String(activeSchedulingDay || 1),
        String(booking.specialist?.id || ''),
        String(activeServiceScheduleKey || ''),
        isPerServiceMode ? '1' : '0',
        probeFullCart
          ? `probe:${pendingOneDayPrompt?.id || pendingOneDayPrompt?.date || ''}`
          : '',
        servicesFp,
      ].join('|')
      const contextChanged = uiContext !== slotUiContextRef.current
      const showSlotLoading = probeFullCart || contextChanged

      if (showSlotLoading) {
        setLoadingSlots(true)
        slotUiContextRef.current = uiContext
      }
      if (probeFullCart) {
        oneDayPromptFetchGenRef.current += 1
        setAvailableTimes([])
        setGroupedTimeSlots([])
      }

      const hasPerServiceAny =
        isPerServiceMode &&
        activeServices.some((s) => serviceWantsAnyProfessional(s, booking.specialist?.id))

      if (
        booking.specialist ||
        activeServices.some((s) => resolveBookingProfessionalId(s)) ||
        hasPerServiceAny ||
        probeFullCart
      ) {
        
        // Calculate total duration for THIS day / active service only
        // (or full cart when probing Book-on-one-day)
        const totalDuration = activeServices.reduce(
          (sum, service) => sum + parseDurationMinutes(service),
          0
        )

        let result
        // Package reschedule: API exclude = THIS day's visit (not Day 1's id).
        // Full id list + ignore windows strip every package visit from client userBusy.
        const isPackageReschedule = Boolean(booking?.packageReschedule?.active)
        const originalForSlots = isPackageReschedule
          ? resolveRescheduleAppointmentForDate(
              null,
              rescheduleGroupAppointments,
              activeDate,
              activeSchedulingDay,
            )
          : null
        // Book Again from Cancelled: same as app — exclude that visit so its old
        // busy window does not grey out every slot on that day.
        const cancelledId = booking?.cancelledAppointmentId
          ? String(booking.cancelledAppointmentId)
          : null
        const cancelledApt = booking?.cancelledAppointment || null
        const rescheduleExcludeIds = getRescheduleExcludeAppointmentIds(
          isPackageReschedule,
          originalForSlots,
          rescheduleGroupAppointments,
        )
        const excludeAppointmentIds = [
          ...rescheduleExcludeIds,
          ...(cancelledId ? [cancelledId] : []),
        ]
        const apiExcludeAppointmentId =
          getRescheduleApiExcludeAppointmentId(
            isPackageReschedule,
            originalForSlots,
            rescheduleGroupAppointments,
            activeDate,
            activeSchedulingDay,
          ) || cancelledId
        const ignoreBusyWindows = buildRescheduleIgnoreBusyWindows(
          activeDate,
          cancelledApt || originalForSlots,
          [
            ...(Array.isArray(rescheduleGroupAppointments)
              ? rescheduleGroupAppointments
              : []),
            ...(cancelledApt ? [cancelledApt] : []),
          ],
          excludeAppointmentIds,
          totalDuration,
        )
        const resolvedSalonId =
          booking.deal?.salon_id ||
          booking.deal?.salonId ||
          booking.salon_id ||
          booking.salonId ||
          salonIdProp ||
          getSelectedSalonId() ||
          null
        const specificProSelected = Boolean(
          (booking.specialist?.id && booking.specialist.id !== 'any') ||
            activeServices.some((s) => {
              const pid = resolveBookingProfessionalId(s)
              return pid && pid !== 'any'
            }),
        )
        const slotOptions = {
          userId: user?.id || null,
          ...(resolvedSalonId ? { salonId: resolvedSalonId } : {}),
          includeUserBusy: Boolean(user?.id),
          includeDiagnostics: true,
          suggestAlternatives: Boolean(resolvedSalonId && specificProSelected),
          ...(apiExcludeAppointmentId || excludeAppointmentIds.length
            ? {
                excludeAppointmentId: apiExcludeAppointmentId || excludeAppointmentIds[0],
                excludeAppointmentIds,
                ignoreBusyWindows,
              }
            : {}),
        }

        // Abandoned card holds still count in backend userBusy diagnostics
        // ("You already have an appointment") even after visible bookings are deleted.
        if (user?.id) {
          await releaseStalePaymentHoldsForUser(user.id).catch(() => {})
        }

        // Candidate pros for a continuous full-cart block (Book-on-one-day probe +
        // post-collapse fallback when sequential multi-pro returns nothing).
        const collectFullCartCandidateIds = () => {
          const candidateIdSet = new Set()
          activeServices.forEach((service) => {
            const fixedId = resolveBookingProfessionalId(service)
            if (fixedId && fixedId !== 'any') {
              candidateIdSet.add(String(fixedId))
              return
            }
            if (
              Array.isArray(service.allowedProfessionalIds) &&
              service.allowedProfessionalIds.length > 0
            ) {
              service.allowedProfessionalIds.forEach((id) => {
                if (id) candidateIdSet.add(String(id))
              })
              return
            }
            getProfessionalsForService(service)
              .filter((pro) => pro?.id && pro.id !== 'any')
              .forEach((pro) => candidateIdSet.add(String(pro.id)))
          })
          if (
            booking.specialist?.id &&
            booking.specialist.id !== 'any'
          ) {
            candidateIdSet.add(String(booking.specialist.id))
          }
          return [...candidateIdSet]
        }

        const fetchFullCartContinuousSlots = async () => {
          const candidateIds = collectFullCartCandidateIds()
          if (candidateIds.length === 0 || totalDuration <= 0) {
            return { success: true, data: [] }
          }
          return getAvailableTimeSlotsForAnySpecialist(
            candidateIds,
            activeDate,
            totalDuration,
            slotOptions,
          )
        }

        // Book-on-one-day probe: one continuous block for ALL services (matches app).
        // Do not use Day-1-only or sequential packing — those can look free in a short window.
        if (probeFullCart) {
          result = await fetchFullCartContinuousSlots()
        } else
        // Per-service mode: always load slots for the one active service + its professional
        if (!probeFullCart && isPerServiceMode && activeServices.length === 1) {
          const only = activeServices[0]
          const wantsAny = serviceWantsAnyProfessional(only, booking.specialist?.id)
          const professionalId = wantsAny
            ? null
            : (
                resolveBookingProfessionalId(only) ||
                (booking.specialist?.id !== 'any' ? booking.specialist?.id : null)
              )
          if (professionalId) {
            result = await getAvailableTimeSlots(
              professionalId,
              activeDate,
              totalDuration,
              slotOptions
            )
          } else {
            // Any professional â€” union of eligible pros (matches app behavior)
            let eligible = []
            if (
              Array.isArray(only.allowedProfessionalIds) &&
              only.allowedProfessionalIds.length > 0
            ) {
              eligible = only.allowedProfessionalIds.filter(Boolean)
            } else {
              eligible = getProfessionalsForService(only)
                .filter((pro) => pro?.id && pro.id !== 'any')
                .map((pro) => pro.id)
            }
            if (eligible.length === 0) {
              result = {
                success: false,
                error: 'No professionals available for this service.',
              }
            } else {
              result = await getAvailableTimeSlotsForAnySpecialist(
                eligible,
                activeDate,
                totalDuration,
                slotOptions
              )
            }
          }
        } else {
        const selectedProfessionalIds = [...new Set(
          activeServices
            .map((service) => resolveBookingProfessionalId(service))
            .filter(Boolean)
        )]

        const servicesWithAssigned = activeServices.filter(
          (s) => !!resolveBookingProfessionalId(s)
        )
        const hasServiceAny = activeServices.some((service) =>
          serviceWantsAnyProfessional(service, booking.specialist?.id)
        )
        // "Any" flow is only active if at least one service wants any, or no services have assigned specialists
        const isAnySpecialistFlow =
          hasServiceAny ||
          (servicesWithAssigned.length === 0 && selectedProfessionalIds.length === 0)

        // Fixed multi-pro cart (user picked specific specialists) — sequential lock per service
        if (!isAnySpecialistFlow && selectedProfessionalIds.length > 1) {
          const servicePlan = activeServices.map((service) => {
            const pid = resolveBookingProfessionalId(service)
            return {
              professionalId: pid && pid !== 'any' ? pid : null,
              durationMinutes: parseDurationMinutes(service),
            }
          })
          const allHavePro = servicePlan.every((s) => s.professionalId && s.durationMinutes > 0)
          if (!allHavePro || servicePlan.length !== activeServices.length) {
            result = { success: true, data: [] }
          } else {
            result = await getAvailableTimeSlotsForAllProfessionals(
              selectedProfessionalIds,
              activeDate,
              totalDuration,
              { ...slotOptions, servicePlan }
            )
          }
          // After "Book on one day", sequential packing often returns [] even when a
          // continuous full-cart start exists (same check as the probe). Fall back so
          // long Sundays (e.g. 9 AM–11 PM) still show times.
          const sequentialBookable = (result?.data || []).filter(
            (s) => s && s.available !== false,
          ).length
          if (!result?.success || sequentialBookable === 0) {
            const fallback = await fetchFullCartContinuousSlots()
            if (fallback?.success && (fallback.data || []).length > 0) {
              result = fallback
            }
          }
        } else if (isAnySpecialistFlow) {
          // Per-service eligible pros (offer deals often need different specialists)
          const perServiceCandidates = activeServices.map((service) => {
            const wantsAny = serviceWantsAnyProfessional(service, booking.specialist?.id)
            const fixedId = !wantsAny ? resolveBookingProfessionalId(service) : null
            if (fixedId) {
              return {
                professionalIds: [fixedId],
                durationMinutes: parseDurationMinutes(service),
              }
            }
            let eligible = []
            if (
              Array.isArray(service.allowedProfessionalIds) &&
              service.allowedProfessionalIds.length > 0
            ) {
              eligible = service.allowedProfessionalIds.filter(Boolean)
            } else {
              eligible = getProfessionalsForService(service)
                .filter((pro) => pro?.id && pro.id !== 'any')
                .map((pro) => pro.id)
            }
            return {
              professionalIds: eligible,
              durationMinutes: parseDurationMinutes(service),
            }
          })

          // Find professionals who are eligible for ALL active services in this group
          const candidateLists = perServiceCandidates.map((c) => (c.professionalIds || []).map(String))
          const commonProfessionalIds = candidateLists.length > 0
            ? candidateLists[0].filter((id) => candidateLists.every((list) => list.includes(id)))
            : []

          let singleProResult = null
          if (commonProfessionalIds.length > 0) {
            singleProResult = await getAvailableTimeSlotsForAnySpecialist(
              commonProfessionalIds,
              activeDate,
              totalDuration,
              slotOptions
            )
          }

          let sequentialResult = null
          if (
            perServiceCandidates.length > 0 &&
            perServiceCandidates.every((entry) => entry.professionalIds.length > 0)
          ) {
            sequentialResult = await getAvailableTimeSlotsForSequentialAny(
              perServiceCandidates,
              activeDate,
              slotOptions
            )
          }

          const slotMap = new Map()
          if (singleProResult?.success && Array.isArray(singleProResult.data)) {
            singleProResult.data.forEach((slot) => {
              const key = String(slot.time).slice(0, 5)
              slotMap.set(key, slot)
            })
          }
          if (sequentialResult?.success && Array.isArray(sequentialResult.data)) {
            sequentialResult.data.forEach((slot) => {
              const key = String(slot.time).slice(0, 5)
              if (!slotMap.has(key)) {
                slotMap.set(key, slot)
              } else {
                const existing = slotMap.get(key)
                const mergedPros = [
                  ...new Set([
                    ...(existing.availableProfessionals || []),
                    ...(slot.availableProfessionals || []),
                  ]),
                ]
                slotMap.set(key, {
                  ...existing,
                  availableProfessionals: mergedPros,
                  availableCount: mergedPros.length,
                })
              }
            })
          }

          if (slotMap.size > 0) {
            result = {
              success: true,
              data: [...slotMap.values()].sort((a, b) =>
                String(a.time).localeCompare(String(b.time))
              ),
            }
          } else {
            // Fallback: filter professionals by service categories
            const serviceCategories = [...new Set(
              activeServices
                .map(service => {
                  return service.category_id ||
                         service.category?.id ||
                         service.category?.name ||
                         (service.category_name ? service.category_name : null)
                })
                .filter(Boolean)
            )]

            const categoryIdToNameSlots = new Map(
              (categories || []).map(cat => [cat.id, cat.name])
            )

            const categoryNames = [...new Set(
              activeServices
                .map(service => {
                  if (service.category?.name) return service.category.name
                  if (service.categoryName) return service.categoryName
                  if (service.group && String(service.group).toLowerCase() !== 'featured') {
                    return service.group
                  }
                  if (service.category_id && categoryIdToNameSlots.has(service.category_id)) {
                    return categoryIdToNameSlots.get(service.category_id)
                  }
                  if (service.category_name) return service.category_name
                  return null
                })
                .filter(Boolean)
            )]

            if (!categories || categories.length === 0) {
              console.warn('âš ï¸ Categories not loaded yet - showing all professionals for availability')
              const allProfessionalIds = specialists.filter(s => s.id !== 'any').map(s => s.id)
              result = await getAvailableTimeSlotsForAnySpecialist(
                allProfessionalIds,
                activeDate,
                totalDuration,
                slotOptions
              )
            } else {
              let relevantProfessionals = specialists.filter(specialist => {
                if (specialist.id === 'any') return false

                if (!specialist.specializations || !Array.isArray(specialist.specializations) || specialist.specializations.length === 0) {
                  return true
                }

                return specialist.specializations.some(spec => {
                  if (typeof spec === 'string') {
                    return categoryNames.some(catName =>
                      catName.toLowerCase() === spec.toLowerCase()
                    ) || serviceCategories.some(catId =>
                      String(catId).toLowerCase() === spec.toLowerCase()
                    )
                  }
                  if (typeof spec === 'object' && spec !== null) {
                    const specName = spec.name || spec.category_name
                    const specId = spec.id || spec.category_id
                    return categoryNames.some(catName =>
                      specName && catName.toLowerCase() === specName.toLowerCase()
                    ) || serviceCategories.some(catId =>
                      specId && String(catId) === String(specId)
                    )
                  }
                  return false
                })
              })

              if (relevantProfessionals.length === 0 || (serviceCategories.length === 0 && categoryNames.length === 0)) {
                relevantProfessionals = specialists.filter(spec => spec.id !== 'any')
              }

              const relevantProfessionalIds = relevantProfessionals.map(prof => prof.id)

              result = await getAvailableTimeSlotsForAnySpecialist(
                relevantProfessionalIds,
                activeDate,
                totalDuration,
                slotOptions
              )
            }
          }
        } else {
          const professionalId =
            selectedProfessionalIds[0] ||
            booking.specialist?.id
          if (professionalId && professionalId !== 'any') {
            result = await getAvailableTimeSlots(
              professionalId,
              activeDate,
              totalDuration,
              slotOptions
            )
          } else {
            result = { success: true, data: [] }
          }
          // Multi-service single-day (post duration-split collapse): if the primary
          // pro has no long enough window, retry the same continuous full-cart probe.
          if (activeServices.length > 1) {
            const singleBookable = (result?.data || []).filter(
              (s) => s && s.available !== false,
            ).length
            if (!result?.success || singleBookable === 0) {
              const fallback = await fetchFullCartContinuousSlots()
              if (fallback?.success && (fallback.data || []).length > 0) {
                result = fallback
              }
            }
          }
        }
        } // end non-per-service branch

        if (!isCurrent()) return

        if (result.success) {
          let mapped = result.data.map((slot) => ({
            slot: slot.display,
            slotStart: slot.displayStart,
            slotEnd: slot.displayEnd,
            time: slot.time,
            endTime: slot.endTime,
            available: slot.available !== false,
            availableProfessionals: slot.availableProfessionals || [],
            availableCount: slot.availableCount || 0,
          }))

          // Mark exact booked start first (inject if missing), then clamp hours
          // while keeping the gray booked slot visible (match mobile).
          mapped = markExactBookedRescheduleSlot(mapped, {
            rescheduleMode: isPackageReschedule,
            originalAppointment: originalForSlots,
            rescheduleGroupAppointments,
            dateISO: activeDate,
            activeSchedulingDay,
            durationMinutes: totalDuration,
          })
          const withinHours = filterSlotsWithinSalonHours(
            mapped.filter((s) => !s?.disabled && !s?.booked),
            businessHours,
            activeDate,
          )
          const disabledKept = mapped.filter((s) => s?.disabled || s?.booked)
          const formattedSlots = [...withinHours, ...disabledKept]
            .filter((slot) => {
              if (slot?.disabled || slot?.booked) return true
              if (checkBookingConflict(activeDate, slot.slot)) return false
              if (isPastTimeSlot(activeDate, slot.slotStart || slot.time || slot.slot)) return false
              return true
            })
            // By service: grey out sibling overlaps (visible + not clickable) — match app.
            .map((slot) => {
              if (!slot || slot.disabled || slot.booked) return slot
              if (hasPerServiceConflict(activeDate, slot.slot, activeServiceScheduleKey)) {
                return { ...slot, disabled: true, booked: true, available: false }
              }
              return slot
            })
            .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')))

          applyFetchedSlots(formattedSlots, result.diagnostics || null)
        } else {
          console.warn('No available slots returned. Hiding all slots.', result.error)
          applyFetchedSlots([], result.diagnostics || null)
          // Inline empty state is enough — do not block the calendar with a modal
        }
        setLoadingSlots(false)
      } else {
        if (!isCurrent()) return
        // Never invent salon-hour grids for Book-on-one-day probe — that ignores
        // real busy time (e.g. Fri only free 3:30–6) and falsely offers collapse.
        if (probeFullCart) {
          applyFetchedSlots([])
          setLoadingSlots(false)
          return
        }
        const isPackageReschedule = Boolean(booking?.packageReschedule?.active)
        const originalForSlots = isPackageReschedule
          ? resolveRescheduleAppointmentForDate(
              null,
              rescheduleGroupAppointments,
              activeDate,
              activeSchedulingDay,
            )
          : null
        const fallbackDuration =
          activeServices.reduce((sum, s) => sum + parseDurationMinutes(s), 0) ||
          (booking.services || [])
            .filter(
              (s) =>
                !booking.deal?.total_days ||
                serviceDayNumber(s) === Number(activeSchedulingDay),
            )
            .reduce((sum, s) => sum + parseDurationMinutes(s), 0)
        let defaultMapped = getDefaultTimeSlots({
          booking,
          activeSchedulingDay,
          parseDurationMinutes,
          serviceDayNumber,
          businessHours,
          date: activeDate,
        })
        defaultMapped = markExactBookedRescheduleSlot(defaultMapped, {
          rescheduleMode: isPackageReschedule,
          originalAppointment: originalForSlots,
          rescheduleGroupAppointments,
          dateISO: activeDate,
          activeSchedulingDay,
          durationMinutes: fallbackDuration || 30,
        })
        const withinHours = filterSlotsWithinSalonHours(
          defaultMapped.filter((s) => !s?.disabled && !s?.booked),
          businessHours,
          activeDate,
        )
        const disabledKept = defaultMapped.filter((s) => s?.disabled || s?.booked)
        const defaultSlots = [...withinHours, ...disabledKept]
          .filter((slot) => {
            if (slot?.disabled || slot?.booked) return true
            if (checkBookingConflict(activeDate, slot.slot)) return false
            if (isPastTimeSlot(activeDate, slot.slotStart || slot.time || slot.slot)) return false
            return true
          })
          .map((slot) => {
            if (!slot || slot.disabled || slot.booked) return slot
            if (hasPerServiceConflict(activeDate, slot.slot, activeServiceScheduleKey)) {
              return { ...slot, disabled: true, booked: true, available: false }
            }
            return slot
          })
          .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')))
        applyFetchedSlots(defaultSlots)
        setLoadingSlots(false)
      }
    }

    fetchAvailableSlots()
    // Intentionally use fingerprints (not raw arrays) for services/specialists/categories/bookings
    // so silent conflict refreshes still run without identity-churn blinks.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- booking/specialists/categories/bookings read inside; keys above gate re-runs
  }, [
    slotDateKey,
    activeSchedulingDay,
    booking.specialist?.id,
    servicesSlotKey,
    specialistsSlotKey,
    categoriesSlotKey,
    user?.id,
    bookingsConflictKey,
    isPerServiceMode,
    activeServiceScheduleKey,
    booking.serviceTimeSelections,
    businessHours,
    booking?.packageReschedule,
    booking?.rescheduleGroupAppointments,
    pendingOneDayPrompt,
    booking?.editingCartItemId,
    booking?.cartEditSingleService,
    booking?.cartEditFocus,
    booking?.cartEditFocusServiceIndex,
    booking?.cartEditFocusServiceId,
  ])

  // After FULL-cart slots load: offer collapse only if a real start fits all services.
  useEffect(() => {
    if (!pendingOneDayPrompt) {
      oneDayPromptSawLoadingRef.current = false
      oneDayPromptPendingIdRef.current = null
      return
    }
    const pendingKey = toIsoDateKey(pendingOneDayPrompt.date)
    const selectedKey = toIsoDateKey(slotDateKey)
    if (!pendingKey || pendingKey !== selectedKey) return

    // New pending cycle (re-select same Friday) — require a fresh loading pulse.
    const pendingId =
      pendingOneDayPrompt.id ||
      `${pendingKey}|${pendingOneDayPrompt.totalMinutes}|${pendingOneDayPrompt.days}`
    if (oneDayPromptPendingIdRef.current !== pendingId) {
      oneDayPromptPendingIdRef.current = pendingId
      oneDayPromptSawLoadingRef.current = false
    }

    if (loadingSlots) {
      oneDayPromptSawLoadingRef.current = true
      return
    }
    if (!oneDayPromptSawLoadingRef.current) return

    // Already showing confirm for this probe — keep pending so slots stay full-cart.
    if (oneDayPromptAlertShownRef.current === pendingId) return

    const bookable = (availableTimes || []).filter((s) => s && !s.disabled && !s.booked)
    const { date, totalMinutes, days } = pendingOneDayPrompt
    oneDayPromptSawLoadingRef.current = false
    oneDayPromptPendingIdRef.current = null

    // Only offer collapse when a real full-cart start exists.
    // Short windows (e.g. Fri 3:30–6) → no popup; stay multi-day silently.
    if (bookable.length > 0) {
      oneDayPromptAlertShownRef.current = pendingId
      setAlert({
        show: true,
        type: 'confirm',
        title: 'Book on one day?',
        message:
          `This date has available times long enough for all your services (${formatDurationHoursLabel(totalMinutes)}).\n` +
          `You can book everything on this single day instead of across ${days} days.`,
        confirmText: 'Book on one day',
        cancelText: 'Keep multi-day',
        onConfirm: () => {
          dismissAlert()
          oneDayPromptAlertShownRef.current = null
          setPendingOneDayPrompt(null)
          collapseDurationSplitToSingleDay(date)
        },
        onCancel: () => {
          dismissAlert()
          oneDayPromptAlertShownRef.current = null
          setPendingOneDayPrompt(null)
        },
      })
      // Do NOT clear pending here — clearing used to refetch Day-1-only slots and
      // empty the list after "Book on one day" on long Sundays.
    } else {
      oneDayPromptAlertShownRef.current = null
      setPendingOneDayPrompt(null)
    }
  }, [
    pendingOneDayPrompt,
    slotDateKey,
    loadingSlots,
    availableTimes,
    setAlert,
    dismissAlert,
    collapseDurationSplitToSingleDay,
  ])

  // Resolve / sync professionals on Review. Prefer pros already assigned on Date & Time
  // (assignedProfessional) â€” do not re-pick different people like findBest would.
  useEffect(() => {
    const fetchAssignedProfessional = async () => {
      const resolveServiceProObject = (service) => {
        const stillWantsAny =
          service?.allowAnyProfessional === true ||
          service?.professional?.id === 'any' ||
          service?.selectedProfessional?.id === 'any'
        if (!stillWantsAny) {
          return (
            [service?.professional, service?.selectedProfessional].find(
              (pro) => pro?.id && pro.id !== 'any'
            ) || null
          )
        }
        const candidates = [
          service?.assignedProfessional,
          service?.finalizedProfessional,
          service?.professional,
          service?.selectedProfessional,
        ]
        return candidates.find((pro) => pro?.id && pro.id !== 'any') || null
      }

      const servicesWithResolved = (booking.services || []).filter(
        (s) => !!resolveBookingProfessionalId(s)
      )
      // Only run async assign when at least one service still needs a real pro
      const needsAnyAssign = (booking.services || []).some(
        (service) =>
          serviceWantsAnyProfessional(service, booking.specialist?.id) &&
          !resolveBookingProfessionalId(service)
      )
      const hasAnySpecialist =
        needsAnyAssign ||
        (booking.specialist?.id === 'any' && servicesWithResolved.length === 0)

      const isMultiDay = booking.deal?.total_days > 1 && Array.isArray(booking.daySelections)
      const scheduleReady = isPerServiceMode
        ? (isMultiDay
          ? (booking.daySelections || []).every((sel, i) =>
              sel?.date &&
              areAllServicesTimed(booking.services || [], booking.serviceTimeSelections || {}, i + 1)
            )
          : !!(booking.date && areAllServicesTimed(booking.services || [], booking.serviceTimeSelections || {})))
        : isMultiDay
          ? (booking.daySelections || []).every((sel) => sel?.date && sel?.time)
          : !!(booking.date && booking.time)

      if (step !== 3 || !hasAnySpecialist || !scheduleReady) {
        if (step !== 3) {
          setAssignedProfessional(null)
          setServiceAssignments({})
        }
        // Never leave Confirm disabled after leaving the assign path
        setLoadingAssignment(false)
        return
      }

      const toTime24 = (timeVal) => {
        let timeSlot = timeVal
        if (timeSlot && typeof timeSlot === 'object') {
          timeSlot = timeSlot.time || timeSlot.slotStart || timeSlot.slot || timeSlot.start
        }
        if (!timeSlot || typeof timeSlot !== 'string') return null
        if (timeSlot.includes('AM') || timeSlot.includes('PM')) {
          const [time, period] = timeSlot.split(' ')
          const [hours, minutes] = time.split(':')
          let hour24 = parseInt(hours, 10)
          if (period === 'PM' && hour24 !== 12) hour24 += 12
          if (period === 'AM' && hour24 === 12) hour24 = 0
          return `${String(hour24).padStart(2, '0')}:${minutes || '00'}:00`
        }
        const hhmm = timeSlot.substring(0, 5)
        return `${hhmm}:00`
      }

      const toAssignmentShape = (pro) => {
        if (!pro?.id || pro.id === 'any') return null
        return {
          id: pro.id,
          name: pro.name,
          specialty: pro.role || pro.specialty,
          image: pro.image || pro.image_url,
        }
      }

      setLoadingAssignment(true)
      try {
        const scheduleMap = getServiceReviewSchedule()
        const assignments = {}
        let currentDayKey = null
        let usedProfessionalIds = new Set()

        const pickProfessional = async (candidateIds, availabilityDate, serviceStartTime24, serviceDurationMinutes, serviceId, categoryId) => {
          if (!candidateIds?.length) return null
          const result = await findBestAvailableProfessional(
            candidateIds,
            availabilityDate,
            serviceStartTime24,
            serviceDurationMinutes,
            serviceId,
            categoryId
          )
          if (result.success && result.data?.professionalId) {
            return result.data.professionalId
          }
          return null
        }

        for (let i = 0; i < booking.services.length; i++) {
          const service = booking.services[i]
          const assignKey = `${service.id || service.name}|${i}`
          const schedule = scheduleMap.get(assignKey)
          const dayKey = String(schedule?.dayNumber || service.day_number || 1)

          if (dayKey !== currentDayKey) {
            currentDayKey = dayKey
            usedProfessionalIds = new Set()
          }

          // Keep Date & Time / explicit picks â€” never re-roll a different pro on Review
          const alreadyResolved = resolveServiceProObject(service)
          if (alreadyResolved) {
            const shaped = toAssignmentShape(alreadyResolved)
            if (shaped) {
              assignments[assignKey] = shaped
              usedProfessionalIds.add(String(shaped.id))
            }
            continue
          }

          const availabilityDate = schedule?.date || booking.date
          const serviceStartTime24 = toTime24(schedule?.start) || toTime24(booking.time)
          if (!availabilityDate || !serviceStartTime24) {
            console.warn('âš ï¸ [Modal] Missing date/time for service assignment:', service.name)
            continue
          }

          const serviceDurationMinutes =
            service.duration_minutes ||
            parseServiceDuration(service.duration) ||
            60

          let candidateIds = getProfessionalsForService(service)
            .filter((pro) => pro?.id && pro.id !== 'any')
            .map((pro) => pro.id)

          if (
            Array.isArray(service.allowedProfessionalIds) &&
            service.allowedProfessionalIds.length > 0
          ) {
            const allowed = new Set(service.allowedProfessionalIds.map(String))
            const narrowed = candidateIds.filter((id) => allowed.has(String(id)))
            if (narrowed.length > 0) candidateIds = narrowed
          }

          if (candidateIds.length === 0) {
            console.warn('âš ï¸ [Modal] No eligible professionals for service:', service.name)
            continue
          }

          const unused = candidateIds.filter((id) => !usedProfessionalIds.has(String(id)))
          const serviceId = service.id || service.service_id
          const categoryId = service.category_id || service.category?.id || null

          const pickedId =
            (unused.length > 0
              ? await pickProfessional(
                  unused,
                  availabilityDate,
                  serviceStartTime24,
                  serviceDurationMinutes,
                  serviceId,
                  categoryId
                )
              : null) ||
            (await pickProfessional(
              candidateIds,
              availabilityDate,
              serviceStartTime24,
              serviceDurationMinutes,
              serviceId,
              categoryId
            ))

          if (!pickedId) {
            console.error('âŒ [Modal] No free professional for service:', {
              serviceName: service.name,
              availabilityDate,
              serviceStartTime24,
            })
            setAlert({
              show: true,
              type: 'error',
              title: 'No Available Specialist',
              message: `No professionals are free for "${service.name}" at ${schedule?.start || serviceStartTime24} on ${availabilityDate}. Please choose another time.`,
            })
            setLoadingAssignment(false)
            return
          }

          const professional = specialists.find(
            (spec) => String(spec.id) === String(pickedId)
          )
          if (professional) {
            const assignedProf = toAssignmentShape(professional)
            assignments[assignKey] = assignedProf
            usedProfessionalIds.add(String(assignedProf.id))
          }
        }

        setServiceAssignments(assignments)

        const firstAssignedId = Object.keys(assignments)[0]
        if (firstAssignedId) {
          setAssignedProfessional(assignments[firstAssignedId] || null)
        } else {
          setAssignedProfessional(null)
        }

        if (Object.keys(assignments).length > 0) {
          setBooking((prev) => {
            if (!prev || !Array.isArray(prev.services)) return prev
            let didChange = false
            const updatedServices = prev.services.map((service, index) => {
              const assigned = assignments[`${service.id || service.name}|${index}`]
              if (!assigned) return service

              const wasAny =
                service.allowAnyProfessional === true ||
                service.professional?.id === 'any' ||
                service.selectedProfessional?.id === 'any' ||
                !service.professional?.id

              // Already matched Date & Time assignment â€” keep fields as-is
              const existingId = resolveBookingProfessionalId(service)
              if (existingId && String(existingId) === String(assigned.id)) {
                if (
                  service.assignedProfessional?.id &&
                  String(service.assignedProfessional.id) === String(assigned.id) &&
                  service.professional?.id === 'any'
                ) {
                  // Promote for confirm submit while keeping Auto Assigned badge
                  didChange = true
                  return {
                    ...service,
                    professional: assigned,
                    selectedProfessional: assigned,
                    professional_id: assigned.id,
                    assignedProfessional: assigned,
                    allowAnyProfessional: true,
                  }
                }
                return service
              }

              if (!wasAny) {
                return {
                  ...service,
                  professional: service.professional || assigned,
                  selectedProfessional: service.selectedProfessional || service.professional || assigned,
                  professional_id: service.professional_id || service.professional?.id || assigned.id,
                  allowAnyProfessional: false,
                }
              }

              didChange = true
              return {
                ...service,
                professional: assigned,
                selectedProfessional: assigned,
                professional_id: assigned.id,
                assignedProfessional: assigned,
                allowAnyProfessional: true,
              }
            })

            if (!didChange) {
              // Still sync specialist for header when all were already assigned on Date & Time
              const primaryFromAssignments = firstAssignedId ? assignments[firstAssignedId] : null
              if (
                primaryFromAssignments &&
                String(prev.specialist?.id) === 'any'
              ) {
                return {
                  ...prev,
                  specialist: {
                    id: primaryFromAssignments.id,
                    name: primaryFromAssignments.name,
                    specialty: primaryFromAssignments.specialty || 'Specialist',
                  },
                }
              }
              return prev
            }

            const explicitPrimary = updatedServices.find(
              (s) =>
                s.professional?.id &&
                s.professional.id !== 'any' &&
                s.allowAnyProfessional !== true
            )
            const primary = explicitPrimary?.professional
              || (firstAssignedId ? assignments[firstAssignedId] : null)
            return {
              ...prev,
              services: updatedServices,
              specialist: primary
                ? {
                    id: primary.id,
                    name: primary.name,
                    specialty: primary.specialty || primary.role || 'Specialist',
                  }
                : prev.specialist,
            }
          })
        }
      } catch (error) {
        console.error('Error fetching assigned professional:', error)
        setAssignedProfessional(null)
        setServiceAssignments({})
      } finally {
        setLoadingAssignment(false)
      }
    }

    fetchAssignedProfessional()
  }, [step, booking.specialist?.id, booking.date, booking.time, booking.daySelections, booking.services, specialists, categories])

  const getServiceProfessional = (service) =>
    service?.professional || service?.selectedProfessional || null

  const allServicesHaveProfessionals = () => {
    const services = booking.services || []
    if (!services.length) return false
    // Cart "Change pro" only edits one row — don't require every package day
    // (other days can fail eligibility and used to leave Save disabled forever).
    if (
      booking?.editingCartItemId &&
      booking?.cartEditFocus === 'professional' &&
      booking?.cartEditSingleService
    ) {
      const idx = Number(booking.cartEditFocusServiceIndex)
      const focused =
        Number.isFinite(idx) && idx >= 0 ? services[idx] : services[0]
      return !!getServiceProfessional(focused)?.id
    }
    return services.every((service) => {
      const selected = getServiceProfessional(service)
      if (!selected?.id) return false
      // Unstaffed in catalog but already assigned (cart) still counts as ready.
      const options = getProfessionalsForService(service)
      return options.length > 0 || !!selected.id
    })
  }

  const hasCompleteSchedule = () => {
    // After a package day-order cascade, every day must be complete again.
    const cartTimeFocusDay =
      booking?.cartEditPackageReselect
        ? null
        : booking?.editingCartItemId &&
            booking?.cartEditFocus === 'datetime' &&
            booking?.cartEditSingleService &&
            Number(booking?.cartEditFocusDayNumber) > 0
          ? Number(booking.cartEditFocusDayNumber)
          : null

    if (isPerServiceMode) {
      if (booking.deal?.total_days > 1) {
        const days = booking.deal.total_days
        const selections = booking.daySelections || []
        for (let i = 0; i < days; i++) {
          // Cart Change time: only the focused day must be complete.
          if (cartTimeFocusDay && i + 1 !== cartTimeFocusDay) continue
          if (!selections[i]?.date) return false
          if (!areAllServicesTimed(booking.services || [], booking.serviceTimeSelections || {}, i + 1)) {
            return false
          }
        }
        return true
      }
      const services = booking.services || []
      if (services.length === 0) return false
      for (let i = 0; i < services.length; i++) {
        if (
          cartTimeFocusDay &&
          Number(services[i]?.day_number || 1) !== cartTimeFocusDay
        ) {
          continue
        }
        const key = serviceScheduleKey(services[i], i)
        const sel = booking.serviceTimeSelections?.[key]
        const svcDate = sel?.date || booking.date
        if (!svcDate) return false
      }
      return areAllServicesTimed(
        services,
        booking.serviceTimeSelections || {},
        cartTimeFocusDay || undefined,
      )
    }
    if (booking.deal?.total_days > 1) {
      const days = booking.deal.total_days
      const selections = booking.daySelections || []
      for (let i = 0; i < days; i++) {
        if (cartTimeFocusDay && i + 1 !== cartTimeFocusDay) continue
        if (!selections[i]?.date || !selections[i]?.time) return false
      }
      return true
    }
    return !!(booking.date && booking.time)
  }

  const canProceed = () => {
    // Package reschedule choice step — navigation is via the option buttons
    if (step === 0) return false
    if (step === 1) return allServicesHaveProfessionals()
    if (step === 2) {
      if (!hasCompleteSchedule()) return false
      if (booking.deal?.isDurationSplit && durationSplitStatus && !durationSplitStatus.ok) {
        return false
      }
      if (isPerServiceMode) {
        const validation = validatePerServiceSelections({
          services: booking.services || [],
          serviceTimeSelections: booking.serviceTimeSelections || {},
          appointmentDate: booking.deal?.total_days > 1 ? null : booking.date,
        })
        return validation.ok
      }
      return true
    }
    return true
  }

  const packageRescheduleChoice = booking?.packageReschedule?.choice || null

  const setPackageRescheduleChoice = (choice) => {
    setBooking((prev) => ({
      ...prev,
      packageReschedule: prev.packageReschedule
        ? { ...prev.packageReschedule, choice }
        : { active: true, choice },
    }))
  }

  const handlePackageRescheduleBack = () => {
    if (!booking?.packageReschedule?.active) {
      setStep(step - 1)
      return
    }
    if (step === 1 && packageRescheduleChoice === 'professional') {
      setPackageRescheduleChoice(null)
      setStep(0)
      return
    }
    if (step === 2 && packageRescheduleChoice === 'datetime') {
      setPackageRescheduleChoice(null)
      setStep(0)
      return
    }
    setStep(step - 1)
  }

  const canConfirmBooking = () =>
    canUseBooking &&
    !isConfirming &&
    !quoteLoading &&
    !quoteError &&
    !!serverQuote &&
    hasCompleteSchedule() &&
    (!booking.deal?.isDurationSplit || !durationSplitStatus || durationSplitStatus.ok) &&
    (!isPerServiceMode || validatePerServiceSelections({
      services: booking.services || [],
      serviceTimeSelections: booking.serviceTimeSelections || {},
      appointmentDate: booking.deal?.total_days > 1 ? null : booking.date,
      requireSameDate: requireSameDateForPerService,
    }).ok) &&
    booking.services.length > 0 &&
    !!booking.paymentMethod

  const [isAddingToCart, setIsAddingToCart] = useState(false)

  const handleAddToCart = async () => {
    if (booking?.packageReschedule?.active || booking?.visitReschedule?.active) {
      setAlert({
        show: true,
        type: 'info',
        title: 'Reschedule',
        message: 'Use Confirm to finish reschedule. Cart is for new bookings only.',
      })
      return
    }
    if (!canConfirmBooking()) {
      setAlert({
        show: true,
        type: 'warning',
        title: 'Cannot add yet',
        message: confirmBlockedReason() || 'Finish service, professional, date and time first.',
      })
      return
    }
    setIsAddingToCart(true)
    try {
      const { buildCartItemPayload } = await import('../../../utils/cartPayload')
      const { addCartItem } = await import('../../../services/cartService')
      const salonId = salonIdProp || getSelectedSalonId()
      const payload = buildCartItemPayload({
        services: booking.services || [],
        salonId,
        deal: booking.deal || null,
        date: booking.date || '',
        time: booking.time || null,
        daySelections: booking.daySelections || [],
        serviceTimeSelections: booking.serviceTimeSelections || null,
        specialist: booking.specialist || null,
        pricing: serverQuote
          ? {
              currency,
              subtotal: serverQuote.subtotal ?? serverQuote.original,
              discount: serverQuote.discountAmount ?? serverQuote.discount,
              tax: serverQuote.taxAmount ?? serverQuote.tax,
              total: serverQuote.total ?? serverQuote.discounted,
            }
          : null,
      })
      const editingId = booking?.editingCartItemId || null
      if (editingId) {
        const { updateCartItem } = await import('../../../services/cartService')
        await updateCartItem(editingId, payload, salonId)
      } else {
        await addCartItem(payload, salonId)
      }
      setAlert({
        show: true,
        type: 'success',
        title: editingId ? 'Cart updated' : 'Added to cart',
        message: editingId
          ? 'Cart line updated. This time is still not reserved. Open Cart to validate and book.'
          : 'Saved as a draft. This time is not reserved for others. Open Cart to validate and book.',
        confirmText: 'View cart',
        onConfirm: () => {
          dismissAlert()
          try {
            window.dispatchEvent(new CustomEvent('openPersistentCart'))
          } catch {
            /* no-op */
          }
          onClose?.()
        },
      })
    } catch (err) {
      setAlert({
        show: true,
        type: 'error',
        title: 'Could not add to cart',
        message: err?.message || 'Please try again.',
      })
    } finally {
      setIsAddingToCart(false)
    }
  }

  const confirmBlockedReason = () => {
    if (!canUseBooking) return 'Please sign in to complete your booking.'
    if (isConfirming) return 'Booking is already being confirmed…'
    if (loadingAssignment) return 'Still assigning a specialist — try again in a moment.'
    if (quoteLoading) return 'Loading pricing… please wait.'
    if (quoteError) {
      return quoteError || BOOKING_QUOTE_UNAVAILABLE_MESSAGE
    }
    if (!serverQuote) return BOOKING_QUOTE_UNAVAILABLE_MESSAGE
    if (booking.deal?.isDurationSplit && durationSplitStatus && !durationSplitStatus.ok) {
      return durationSplitStatus.message || 'One or more days exceed salon capacity. Please adjust services across days.'
    }
    if (!booking.paymentMethod) return 'Please select a payment method.'
    if (!booking.services?.length) return 'Please add at least one service.'
    if (!hasCompleteSchedule()) return 'Please select a date and time before confirming.'
    if (isPerServiceMode) {
      const validation = validatePerServiceSelections({
        services: booking.services || [],
        serviceTimeSelections: booking.serviceTimeSelections || {},
        appointmentDate: booking.deal?.total_days > 1 ? null : booking.date,
      })
      if (!validation.ok) return validation.error || 'Please finish selecting times for each service.'
    }
    return null
  }

  const saveCartEditAndClose = async () => {
    if (!booking?.editingCartItemId) return false
    try {
      const { saveCartItemEdit } = await import('../../../utils/cartEditSave')
      const salonId = salonIdProp || getSelectedSalonId()
      await saveCartItemEdit({
        editingCartItemId: booking.editingCartItemId,
        services: booking.services || [],
        deal: booking.deal || null,
        date: booking.date || '',
        time: booking.time || null,
        daySelections: booking.daySelections || [],
        serviceTimeSelections: booking.serviceTimeSelections || null,
        specialist: booking.specialist || null,
        salonId,
        // Fix issue / Change time on one row: keep earlier same-day services.
        preserveEarlierSameDay: Boolean(
          booking.cartEditSingleService && booking.cartEditFocus === 'datetime',
        ),
        focusServiceIndex: booking.cartEditFocusServiceIndex,
        focusServiceId: booking.cartEditFocusServiceId,
        focusDayNumber: booking.cartEditFocusDayNumber || activeSchedulingDay,
      })
      setAlert({
        show: true,
        type: 'success',
        title: 'Cart updated',
        message:
          booking.cartEditFocus === 'professional'
            ? 'Professional updated for this service.'
            : 'Date & time updated for this service.',
        confirmText: 'OK',
        onConfirm: () => {
          dismissAlert()
          try {
            window.dispatchEvent(new CustomEvent('openPersistentCart'))
          } catch {
            /* no-op */
          }
          onClose?.()
        },
      })
      return true
    } catch (err) {
      setAlert({
        show: true,
        type: 'error',
        title: 'Could not update cart',
        message: err?.message || 'Please try again.',
      })
      return false
    }
  }

  const handleNext = async () => {
    if (step === 2 && isPerServiceMode) {
      const serviceDates = (booking.services || [])
        .map((s, idx) => {
          const key = serviceScheduleKey(s, idx)
          return booking.serviceTimeSelections?.[key]?.date || s.scheduled_date
        })
        .filter(Boolean)
        .sort()
      const primaryDate = serviceDates[0]
      if (primaryDate && primaryDate !== booking.date) {
        setBooking((prev) => ({
          ...prev,
          date: primaryDate,
        }))
      }
      const validation = validatePerServiceSelections({
        services: booking.services || [],
        serviceTimeSelections: booking.serviceTimeSelections || {},
        appointmentDate: booking.deal?.total_days > 1 ? null : (primaryDate || booking.date),
      })
      if (!validation.ok) {
        setAlert({
          show: true,
          type: 'warning',
          title: 'Time Conflict',
          message: validation.error,
        })
        return
      }
    }
    if (!canProceed()) return

    // Cart Change pro / Change time: save only that edit and return to cart.
    if (
      booking?.editingCartItemId &&
      booking?.cartEditFocus === 'professional' &&
      step === 1
    ) {
      await saveCartEditAndClose()
      return
    }
    if (
      booking?.editingCartItemId &&
      booking?.cartEditFocus === 'datetime' &&
      step === 2
    ) {
      await saveCartEditAndClose()
      return
    }

    // Going into Date & Time requires login — open auth first (email keeps modal open;
    // Google OAuth restores the draft after redirect).
    if (step === 1 && !canUseBooking) {
      setStep(2)
      if (typeof onLoginTrigger === 'function') onLoginTrigger()
      return
    }
    setStep(step + 1)
  }

  const freezeCatalogPrices = Boolean(
    (booking?.deal?.id && !booking?.deal?.isDurationSplit) || booking?.packageReschedule?.active
  )

  const liveBookingService = (service) => {
    if (!service) return service
    const withCatalog = freezeCatalogPrices ? service : liveServiceForCart(service, categories)
    const pro = liveProfessionalForCart(
      withCatalog?.professional || withCatalog?.selectedProfessional,
      specialists
    )
    if (withCatalog === service && pro === (service.professional || service.selectedProfessional)) {
      return service
    }
    return {
      ...withCatalog,
      professional: pro || withCatalog?.professional,
      selectedProfessional: pro || withCatalog?.selectedProfessional,
    }
  }

  // Review totals: server quote only — hide guessed totals when quote failed
  // (professional-only catalog errors still keep serverQuote and show real totals)
  const quoteUi = quoteToUiTotals(serverQuote)
  const quoteTotalsBlocked = !!quoteError && !serverQuote
  const calculateSubtotalUSD = () => {
    if (quoteTotalsBlocked) return 0
    if (serverQuote) return quoteUi.subtotal
    if (booking.deal?.pricing?.original) return Number(booking.deal.pricing.original) || 0
    if (quoteLoading) return 0
    return (booking.services || []).reduce(
      (sum, s) => sum + (Number(s?.price ?? s?.price_from ?? s?.price_final) || 0),
      0
    )
  }

  const getTaxPercent = () => {
    if (quoteTotalsBlocked) return 0
    if (serverQuote?.taxPercent != null && Number(serverQuote.taxPercent) > 0) {
      return Number(serverQuote.taxPercent)
    }
    if (booking.deal?.pricing?.taxPercent != null && Number(booking.deal.pricing.taxPercent) > 0) {
      return Number(booking.deal.pricing.taxPercent)
    }
    if (taxPolicy?.enabled && taxPolicy?.percentage != null && Number(taxPolicy.percentage) > 0) {
      return Number(taxPolicy.percentage)
    }
    return 0
  }

  const calculateDiscountUSD = () => {
    if (quoteTotalsBlocked) return 0
    if (serverQuote?.discountAmount != null) return Number(serverQuote.discountAmount) || 0
    if (booking.deal?.pricing?.discount) return Number(booking.deal.pricing.discount) || 0
    if (booking.deal?.discountPercent) {
      const subtotal = calculateSubtotalUSD()
      return Math.round(((subtotal * booking.deal.discountPercent) / 100) * 100) / 100
    }
    return Number(booking.discount) || 0
  }

  const calculateTaxUSD = () => {
    if (quoteTotalsBlocked) return 0
    if (serverQuote) return quoteUi.tax
    if (booking.deal?.pricing?.taxAmount != null) return Number(booking.deal.pricing.taxAmount) || 0
    const pct = getTaxPercent()
    if (pct > 0) {
      const subtotal = calculateSubtotalUSD()
      const discount = calculateDiscountUSD()
      const taxable = Math.max(0, subtotal - discount)
      return Math.round(((taxable * pct) / 100) * 100) / 100
    }
    return 0
  }

  const calculateTotalUSD = () => {
    if (quoteTotalsBlocked) return 0
    if (serverQuote) return quoteUi.total
    if (booking.deal?.pricing?.total != null) return Number(booking.deal.pricing.total) || 0
    if (quoteLoading) return 0
    const subtotal = calculateSubtotalUSD()
    const discount = calculateDiscountUSD()
    return Math.max(0, subtotal - discount + calculateTaxUSD())
  }

  // Format prices for display in selected currency
  const formatPriceDisplay = (usdAmount) => {
    return formatPrice(usdAmount, currency)
  }

  // Per-service day/date/time for review (resets clock each day for multi-day bookings)
  const getServiceReviewSchedule = () => {
    const list = (booking.services || []).map((service) => liveBookingService(service))
    const map = new Map()
    const isMultiDay = booking.deal?.total_days > 1 && Array.isArray(booking.daySelections)

    const durationOf = (service) => parseDurationMinutes(service)

    // HH:MM → "9:30 AM" so Review matches continuous chaining display
    const toDisplay = (hhmm) => {
      if (!hhmm) return ''
      const mins = (() => {
        const t = String(hhmm)
        if (/^\d{1,2}:\d{2}/.test(t)) {
          const [h, m] = t.split(':').map(Number)
          return (h || 0) * 60 + (m || 0)
        }
        return null
      })()
      if (mins == null) return String(hhmm)
      const hour24 = Math.floor(mins / 60) % 24
      const min = mins % 60
      const period = hour24 >= 12 ? 'PM' : 'AM'
      const displayHour = hour24 > 12 ? hour24 - 12 : hour24 === 0 ? 12 : hour24
      return `${displayHour}:${String(min).padStart(2, '0')} ${period}`
    }

    if (isPerServiceMode) {
      list.forEach((service, index) => {
        const key = serviceScheduleKey(service, index)
        const sel = booking.serviceTimeSelections?.[key]
        const dur = durationOf(service)
        const norm = normalizeTimeSelection(sel, dur)
        const dayNum = service.day_number || 1
        map.set(`${service.id ?? service.name}|${index}`, {
          dayNumber: isMultiDay ? dayNum : null,
          date: sel?.date || (isMultiDay ? (booking.daySelections?.[dayNum - 1]?.date || '') : (booking.date || '')),
          start: toDisplay(norm?.start) || '',
          end: toDisplay(norm?.end) || '',
        })
      })
      return map
    }

    if (!isMultiDay) {
      let cumulative = 0
      list.forEach((service, index) => {
        const dur = durationOf(service)
        const range = calculateServiceTimeRange(booking.time, cumulative, dur)
        map.set(`${service.id ?? service.name}|${index}`, {
          dayNumber: null,
          date: booking.date || '',
          start: range.start,
          end: range.end,
        })
        cumulative += dur
      })
      return map
    }

    const byDay = new Map()
    list.forEach((service, index) => {
      const dayNum = service.day_number || 1
      if (!byDay.has(dayNum)) byDay.set(dayNum, [])
      byDay.get(dayNum).push({ service, index })
    })

    byDay.forEach((items, dayNum) => {
      const daySel = booking.daySelections[dayNum - 1]
      let cumulative = 0
      items.forEach(({ service, index }) => {
        const dur = durationOf(service)
        const range = calculateServiceTimeRange(daySel?.time, cumulative, dur)
        map.set(`${service.id ?? service.name}|${index}`, {
          dayNumber: dayNum,
          date: daySel?.date || '',
          start: range.start,
          end: range.end,
        })
        cumulative += dur
      })
    })

    return map
  }

  const calculateSubtotal = () => {
    if (quoteTotalsBlocked) return '—'
    if (quoteLoading && !serverQuote) return '…'
    return formatPriceDisplay(calculateSubtotalUSD())
  }

  const calculateTax = () => {
    if (quoteTotalsBlocked) return '—'
    if (quoteLoading && !serverQuote) return '…'
    return formatPriceDisplay(calculateTaxUSD())
  }

  const calculateDiscount = () => {
    if (quoteTotalsBlocked) return '—'
    if (quoteLoading && !serverQuote) return '…'
    return formatPriceDisplay(calculateDiscountUSD())
  }

  const calculateTotal = () => {
    if (quoteTotalsBlocked) return '—'
    if (quoteLoading && !serverQuote) return '…'
    return formatPriceDisplay(calculateTotalUSD())
  }

  const calculateTotalDuration = () => {
    const totalMinutes = (booking.services || []).reduce((sum, service) => {
      const live = liveBookingService(service)
      const minutes = parseInt(live?.duration, 10) || live?.duration_minutes || 0
      return sum + minutes
    }, 0)
    const hours = Math.floor(totalMinutes / 60)
    const minutes = totalMinutes % 60
    return hours > 0 ? `${hours}h ${minutes}min` : `${minutes}min`
  }

  const applyDiscount = () => {
    if (booking.discountCode.toUpperCase() === 'SAVE30') {
      setBooking({ ...booking, discount: 30 })
      setAlert({ show: true, type: 'success', title: 'Success', message: 'Discount applied successfully!' })
    } else if (booking.discountCode.toUpperCase() === 'FIRST20') {
      setBooking({ ...booking, discount: 20 })
      setAlert({ show: true, type: 'success', title: 'Success', message: 'Discount applied successfully!' })
    } else {
      setAlert({ show: true, type: 'error', title: 'Invalid Code', message: 'Invalid discount code' })
    }
  }

  // Filter specialists based on selected services (same rules as package detail)
  const getProfessionalsForService = (service) => {
    const eligible = getEligibleProfessionalsForService(specialists, service, categories)
    return withAnyProfessionalOption(eligible, ANY_SPECIALIST)
  }

  const selectProfessionalForService = (serviceIndex, professional) => {
    setBooking((prev) => {
      const services = (prev.services || []).map((service, index) => {
        if (index !== serviceIndex) return service
        const allowAny = professional?.id === 'any'
        const eligibleIds = allowAny
          ? getProfessionalsForService(service)
              .filter((pro) => pro?.id && pro.id !== 'any')
              .map((pro) => pro.id)
          : undefined
        // Drop prior auto-assign (e.g. Hina) so Review/Step1 show the new pick (e.g. Ahmad).
        return {
          ...service,
          professional,
          selectedProfessional: professional,
          professional_id: allowAny ? null : professional?.id || null,
          allowAnyProfessional: allowAny,
          allowedProfessionalIds: eligibleIds,
          assignedProfessional: allowAny ? null : professional,
          finalizedProfessional: null,
          autoAssignedProfessionalId: null,
          assignedProfessionalName: null,
        }
      })
      const firstAssigned =
        services.find((service) => getServiceProfessional(service)?.id && getServiceProfessional(service).id !== 'any') ||
        services.find((service) => getServiceProfessional(service)?.id === 'any') ||
        services[0]
      return {
        ...prev,
        services,
        specialist: getServiceProfessional(firstAssigned) || prev.specialist,
      }
    })
    // Drop sticky Review assignment map so it cannot resurrect the old auto-assign.
    setAssignedProfessional(null)
    setServiceAssignments((prev) => {
      if (!prev || typeof prev !== 'object') return {}
      const next = { ...prev }
      const svc = booking?.services?.[serviceIndex]
      if (svc) {
        delete next[`${svc.id || svc.name}|${serviceIndex}`]
        if (svc.id != null) delete next[svc.id]
      }
      return next
    })
    setProfessionalPickerIndex(null)
  }

  return {
    alert,
    dismissAlert,
    bookingSteps,
    perServiceAllowed,
    isPerServiceMode,
    requireSameDateForPerService,
    isVisitReschedule,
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
    onPendingOneDayPrompt: setPendingOneDayPrompt,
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
    taxPercent: getTaxPercent(),
    getTaxPercent,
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
  
  }
}
