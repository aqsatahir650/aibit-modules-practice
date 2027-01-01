import React, { useState, useEffect, useMemo } from 'react'
import AlertModal from './AlertModal'
import Calendar from './Calendar'
import { useAuth } from '../hooks/useAuth'
import { useCurrency } from '../contexts/CurrencyContext'
import TeamStep1Specialist from './booking/team/TeamStep1Specialist'
import TeamStep2Services from './booking/team/TeamStep2Services'
import TeamStep3DateTime from './booking/team/TeamStep3DateTime'
import TeamStep4Review from './booking/team/TeamStep4Review'
import { formatPrice } from '../utils/currencyUtils'
import { getAvailableTimeSlots, getAvailableTimeSlotsForAnySpecialist } from '../services/appointmentService'
import {
  getEligibleProfessionalsForService,
  isServiceExcludedForProfessional,
  withAnyProfessionalOption,
} from '../services/professionalService'
import { isDemoMode } from '../utils/demoMode'
import {
  fetchBookingQuote,
  quoteToUiTotals,
  resolveBookingQuoteErrorMessage,
  findUnavailableBookingItems,
  BOOKING_QUOTE_UNAVAILABLE_MESSAGE,
  BOOKING_QUOTE_UNAVAILABLE_TITLE,
} from '../utils/bookingQuote'
import { getTaxPolicy } from '../services/taxService'
import { getSelectedSalonId } from '../utils/salonScope'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import TimeSlotsSkeleton from './TimeSlotsSkeleton'
import { getDealRescheduleDateConstraints } from './Dashboard/dashboardUtils'
import {
  markExactBookedRescheduleSlot,
  getRescheduleExcludeAppointmentIds,
  getRescheduleApiExcludeAppointmentId,
  buildRescheduleIgnoreBusyWindows,
  resolveRescheduleAppointmentForDate,
} from '../utils/rescheduleSlotRules'

const BookingModal = ({ 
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
  // When set, leaving the services step merges into the shared cart + unified checkout
  // instead of continuing in this exclusive team-only flow.
  onContinueFromServices = null,
  // Reschedule mode props
  rescheduleMode = false,
  originalAppointment = null,
  onReschedule = null // Callback for reschedule (receives newDate, newTime)
}) => {
  const { user } = useAuth()
  // Campaign demo: allow booking UI without a real account
  const canUseBooking = !!user || isDemoMode()
  const { currency } = useCurrency()
  const [alert, setAlert] = useState({ show: false, type: 'info', title: '', message: '' })
  const [availableTimes, setAvailableTimes] = useState([])
  const [groupedTimeSlots, setGroupedTimeSlots] = useState([])
  const [selectedTimePeriod, setSelectedTimePeriod] = useState(null) // null = all, 'Morning', 'Afternoon', 'Evening'
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [isFavorited, setIsFavorited] = useState(!!booking?.favoriteAfterConfirm)
  const [favoriting, setFavoriting] = useState(false)
  const [isConfirming, setIsConfirming] = useState(false)
  const timeSlotsRef = React.useRef(null)
  const bookingSteps = rescheduleMode 
    ? ['Choose', 'Date & Time', 'Review'] // Step 0: Choose, Step 1: Date/Time or Specialist, Step 2: Review
    : ['Specialist', 'Services', 'Date & Time', 'Review']
  
  // Track reschedule choice: 'datetime' = change date/time only, 'professional' = change professional
  const [rescheduleChoice, setRescheduleChoice] = useState(null)
  const [serverQuote, setServerQuote] = useState(null)
  const [quoteError, setQuoteError] = useState(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [taxPolicy, setTaxPolicy] = useState(null)
  const [professionalPickerIndex, setProfessionalPickerIndex] = useState(null)
  useBodyScrollLock(true)

  const dealRescheduleConstraints = useMemo(() => {
    if (!rescheduleMode || !originalAppointment) return null
    return getDealRescheduleDateConstraints(originalAppointment, bookings)
  }, [rescheduleMode, originalAppointment, bookings])

  const calendarMinDate =
    dealRescheduleConstraints?.minDate || new Date().toISOString().split('T')[0]
  const calendarMaxDate = dealRescheduleConstraints?.maxDate || null
  const calendarDisabledDates = dealRescheduleConstraints?.disabledDates || []

  const ANY_SPECIALIST = {
    id: 'any',
    name: 'Any Specialist',
    specialty: 'Available Specialist',
    role: 'Fastest match',
    image: '',
    rating: 0,
  }

  // Helper function to parse time slot string to minutes
  const parseTimeSlotToMinutes = (timeSlotString) => {
    if (!timeSlotString) return null
    
    // Handle formats like "10:00 AM - 11:00 AM" or "10:00 AM"
    const parts = timeSlotString.split(' - ')
    const startTime = parts[0].trim()
    
    // Parse start time
    const [time, period] = startTime.split(' ')
    const [hours, minutes] = time.split(':')
    let hour24 = parseInt(hours)
    if (period === 'PM' && hour24 !== 12) hour24 += 12
    if (period === 'AM' && hour24 === 12) hour24 = 0
    
    return {
      start: hour24 * 60 + (parseInt(minutes) || 0),
      end: parts[1] ? (() => {
        const [endTime, endPeriod] = parts[1].trim().split(' ')
        const [endHours, endMinutes] = endTime.split(':')
        let endHour24 = parseInt(endHours)
        if (endPeriod === 'PM' && endHour24 !== 12) endHour24 += 12
        if (endPeriod === 'AM' && endHour24 === 12) endHour24 = 0
        return endHour24 * 60 + (parseInt(endMinutes) || 0)
      })() : null
    }
  }

  // Helper function to check if two time ranges overlap
  const timeRangesOverlap = (startA, endA, startB, endB) => {
    if (startA === null || startB === null) return false
    // If end times are not provided, assume 1 hour duration
    const actualEndA = endA !== null ? endA : startA + 60
    const actualEndB = endB !== null ? endB : startB + 60
    
    // Check if ranges overlap: startA < endB && startB < endA
    return startA < actualEndB && startB < actualEndA
  }

  const checkBookingConflict = (date, timeSlot) => {
    if (!date || !timeSlot) return false
    
    // Calculate total duration for this booking
    const totalDuration = booking.services.reduce((sum, service) => {
      const duration = service.duration || '0 min'
      const minutes = parseInt(duration.replace(/\D/g, '')) || 60
      return sum + minutes
    }, 0)
    
    // Parse the new booking time slot
    const newTimeRange = parseTimeSlotToMinutes(timeSlot)
    if (!newTimeRange || newTimeRange.start === null) return false
    
    // Calculate end time
    const newEnd = newTimeRange.end || (newTimeRange.start + totalDuration)
    
    const rescheduleExcludeIds = new Set(
      getRescheduleExcludeAppointmentIds(
        rescheduleMode,
        originalAppointment,
        booking?.rescheduleGroupAppointments || (originalAppointment ? [originalAppointment] : []),
      ),
    )

    return bookings.some(existingBooking => {
      // Reschedule: visits being replaced are cancelled on submit — don't count as conflicts
      if (
        rescheduleMode &&
        existingBooking.id != null &&
        rescheduleExcludeIds.has(String(existingBooking.id))
      ) {
        return false
      }

      // Only check upcoming/pending/confirmed bookings
      if (existingBooking.status && !['upcoming', 'pending', 'confirmed'].includes(existingBooking.status)) {
        return false
      }
      
      // Check if same date
      const existingDate = String(existingBooking.date || existingBooking.appointment_date || '').slice(0, 10)
      if (existingDate !== String(date).slice(0, 10)) return false
      
      // Check if time slots overlap
      const existingSlot = existingBooking.time?.slot || existingBooking.start_time
      if (existingSlot) {
        const existingTimeRange = parseTimeSlotToMinutes(existingSlot)
        if (existingTimeRange && existingTimeRange.start !== null) {
          // Calculate existing booking end time
          let existingEnd = existingTimeRange.end
          if (!existingEnd && existingBooking.duration) {
            const duration = parseInt((existingBooking.duration || '0 min').replace(/\D/g, '')) || 60
            existingEnd = existingTimeRange.start + duration
          } else if (!existingEnd && existingBooking.duration_minutes) {
            existingEnd = existingTimeRange.start + Number(existingBooking.duration_minutes)
          } else if (!existingEnd) {
            existingEnd = existingTimeRange.start + 60 // Default 1 hour
          }
          
          // Check for overlap
          if (timeRangesOverlap(newTimeRange.start, newEnd, existingTimeRange.start, existingEnd)) {
        return true
          }
        }
      }
      
      return false
    })
  }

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
      const cartProfessional = booking.specialist || null
      try {
        const promoCode = booking.promoCode || (booking.deal ? null : booking.discountCode) || null
        const quote = await fetchBookingQuote({
          salonId,
          serviceIds,
          offerId: booking.deal?.isDurationSplit ? null : booking.deal?.id,
          promoCode,
        })
        const unavailable = await findUnavailableBookingItems({
          salonId,
          services: cartServices,
          professional: cartProfessional,
        }).catch(() => ({ message: null }))
        if (!cancelled) {
          setServerQuote(quote)
          setQuoteError(unavailable?.message || null)
        }
      } catch (error) {
        console.warn('Quote failed in BookingModal:', error?.message || error)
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
  
  // Fetch available time slots when date and professional are selected
  useEffect(() => {
    const fetchAvailableSlots = async () => {
      if (booking.date && booking.specialist && booking.services.length > 0) {
        setLoadingSlots(true)
        
        // Calculate total duration
        const totalDuration = booking.services.reduce((sum, service) => {
          const duration = service.duration || '0 min'
          const minutes = parseInt(duration.replace(/\D/g, '')) || 60
          return sum + minutes
        }, 0)

        let result
        // Reschedule: API exclude = THIS day's visit (Day 2 ≠ Day 1).
        // Full id list still strips every package visit from client userBusy.
        const rescheduleGroupAppointments =
          booking?.rescheduleGroupAppointments ||
          (originalAppointment ? [originalAppointment] : [])
        const dayOriginalAppointment = rescheduleMode
          ? resolveRescheduleAppointmentForDate(
              originalAppointment,
              rescheduleGroupAppointments,
              booking.date,
              null,
            ) || originalAppointment
          : originalAppointment
        const excludeAppointmentIds = getRescheduleExcludeAppointmentIds(
          rescheduleMode,
          dayOriginalAppointment,
          rescheduleGroupAppointments,
        )
        const apiExcludeAppointmentId = getRescheduleApiExcludeAppointmentId(
          rescheduleMode,
          dayOriginalAppointment,
          rescheduleGroupAppointments,
          booking.date,
          null,
        )
        const ignoreBusyWindows = buildRescheduleIgnoreBusyWindows(
          booking.date,
          dayOriginalAppointment,
          rescheduleGroupAppointments,
          excludeAppointmentIds,
          totalDuration,
        )
        const slotOptions = {
          userId: user?.id || null,
          ...(apiExcludeAppointmentId || excludeAppointmentIds.length
            ? {
                excludeAppointmentId: apiExcludeAppointmentId || excludeAppointmentIds[0],
                excludeAppointmentIds,
                ignoreBusyWindows,
              }
            : {}),
        }

        // If "any specialist" is selected, check all professionals
        if (booking.specialist.id === 'any') {
          // Get all active professional IDs
          const allProfessionalIds = specialists
            .filter(spec => spec.id !== 'any')
            .map(spec => spec.id)
          
          if (allProfessionalIds.length > 0) {
            result = await getAvailableTimeSlotsForAnySpecialist(
              allProfessionalIds,
              booking.date,
              totalDuration,
              slotOptions
            )
          } else {
            result = { success: false, error: 'No professionals available' }
          }
        } else {
          // Specific specialist selected
          result = await getAvailableTimeSlots(
            booking.specialist.id,
            booking.date,
            totalDuration,
            slotOptions
          )
        }

        if (result.success) {
          // Convert database format to display format
          let mappedSlots = result.data.map(slot => ({
            slot: slot.display, // Full range like "9:00 AM - 9:45 AM"
            slotStart: slot.displayStart, // Just start time "9:00 AM"
            slotEnd: slot.displayEnd, // Just end time "9:45 AM"
            time: slot.time, // Database time format "09:00:00"
            endTime: slot.endTime, // Database end time format "09:45:00"
            available: slot.available !== false,
            availableProfessionals: slot.availableProfessionals || [],
            availableCount: slot.availableCount || 0
          }))

          if (rescheduleMode) {
            // Gray ONLY the exact current start first (neighbors inside that window stay selectable)
            mappedSlots = markExactBookedRescheduleSlot(mappedSlots, {
              rescheduleMode,
              originalAppointment: dayOriginalAppointment,
              rescheduleGroupAppointments,
              dateISO: booking.date,
              durationMinutes: totalDuration,
            })
            // Other bookings still block; original visit is skipped in checkBookingConflict
            mappedSlots = mappedSlots.map((slot) => {
              if (slot?.disabled || slot?.booked) return slot
              return checkBookingConflict(booking.date, slot.slot)
                ? { ...slot, available: false, disabled: true }
                : slot
            })
          } else {
            mappedSlots = mappedSlots.filter(
              (slot) => !checkBookingConflict(booking.date, slot.slot),
            )
          }

          setAvailableTimes(mappedSlots)
          
          // Group time slots by time of day (Morning, Afternoon, Evening)
          const grouped = groupTimeSlotsByPeriod(mappedSlots)
          setGroupedTimeSlots(grouped)
          // Reset only the slots scroller — never scrollIntoView (it jerks the whole modal)
          if (timeSlotsRef.current) {
            timeSlotsRef.current.scrollTop = 0
          }
        } else {
          console.error('Error fetching available slots (fail closed):', result.error)
          setAvailableTimes([])
          setGroupedTimeSlots([])
        }
        setLoadingSlots(false)
      } else if (booking.date) {
        // No professional selected yet — do not invent slots
        setAvailableTimes([])
        setGroupedTimeSlots([])
      }
    }

    fetchAvailableSlots()
  }, [booking.date, booking.specialist, booking.services, specialists, user?.id, rescheduleMode, originalAppointment?.id, booking?.rescheduleGroupAppointments, bookings])

  // Helper function to convert time string to minutes for comparison
  const timeToMinutes = (timeString) => {
    if (!timeString) return 0
    // Handle formats like "9:00 AM" or "09:00:00"
    const time = timeString.includes('AM') || timeString.includes('PM') 
      ? timeString.split(' ')[0] 
      : timeString.split(':')[0] + ':' + timeString.split(':')[1]
    const [hours, minutes] = time.split(':')
    const hour24 = parseInt(hours) || 0
    const min = parseInt(minutes) || 0
    // Convert to 24-hour if needed
    let hour24Final = hour24
    if (timeString.includes('PM') && hour24 !== 12) hour24Final = hour24 + 12
    if (timeString.includes('AM') && hour24 === 12) hour24Final = 0
    return hour24Final * 60 + min
  }

  // Group time slots by time of day (Morning, Afternoon, Evening)
  const groupTimeSlotsByPeriod = (slots) => {
    if (!slots || slots.length === 0) return []
    
    const morning = [] // Before 12:00 PM (< 720 minutes)
    const afternoon = [] // 12:00 PM (720) through 5:00 PM (1020)
    const evening = [] // After 5:00 PM (> 1020)
    
    slots.forEach((slot) => {
      const startMinutes = timeToMinutes(slot.slotStart || slot.time)
      
      // Morning ends before noon; 12:00 pm belongs in Afternoon (BUG-037)
      if (startMinutes < 720) {
        morning.push(slot)
      } else if (startMinutes <= 1020) {
        afternoon.push(slot)
      } else {
        evening.push(slot)
      }
    })
    
    const sections = []
    if (morning.length > 0) {
      sections.push({ title: 'Morning', data: morning })
    }
    if (afternoon.length > 0) {
      sections.push({ title: 'Afternoon', data: afternoon })
    }
    if (evening.length > 0) {
      sections.push({ title: 'Evening', data: evening })
    }
    
    return sections
  }

  // No client-side invented slots — availability comes from the API only
  const getDefaultTimeSlots = () => []

  const isTimeInAvailableSlots = (time) => {
    if (!time) return false
    const selectedSlot = time.slot || time.time || (typeof time === 'string' ? time : null)
    if (!selectedSlot) return false
    return groupedTimeSlots.some((section) =>
      (section.data || []).some(
        (slot) =>
          slot.slot === selectedSlot ||
          slot.time === selectedSlot ||
          slot.slot === time.slot ||
          slot.time === time.time,
      ),
    )
  }

  const hasValidDateAndTime = () => {
    if (!booking.date || !booking.time) return false
    // While slots load after a date change, block Next so an old/stale time cannot slip through
    if (loadingSlots) return false
    // If API returned slots, the chosen time must be one of them
    if (groupedTimeSlots.length > 0) return isTimeInAvailableSlots(booking.time)
    // No slots yet / empty day — cannot proceed
    return false
  }

  const canProceed = () => {
    if (rescheduleMode) {
      // In reschedule mode: step 0 = choose, step 1 = date/time or specialist, step 2 = review
      if (step === 0) return rescheduleChoice !== null
      if (step === 1) {
        if (rescheduleChoice === 'datetime') {
          return hasValidDateAndTime()
        } else if (rescheduleChoice === 'professional') {
          const services = booking.services || []
          return (
            services.length > 0 &&
            services.every((s) => s.professional || s.selectedProfessional || s.professional_id)
          )
        }
        return false
      }
      if (step === 2) {
        // If changing professional, step 2 is date/time selection
        if (rescheduleChoice === 'professional') {
          return hasValidDateAndTime()
        }
        // If datetime only, step 2 is review
        return true
      }
      if (step === 3) {
        // Review step (only reached when changing professional)
        return true
      }
      return true
    } else {
      // Regular booking mode
      if (step === 1) return booking.specialist !== null && booking.specialist !== undefined
      if (step === 2) return booking.services.length > 0
      if (step === 3) return hasValidDateAndTime()
      if (step === 4) return booking.paymentMethod !== null && booking.paymentMethod !== undefined
      return true
    }
  }

  const serviceWantsAutoAssign = (service) => {
    const curPro = getServiceProfessional(service)
    // Explicit customer pick must never be treated as "Any" (sticky flags after a prior auto-assign).
    if (
      curPro?.id &&
      curPro.id !== 'any' &&
      curPro.name !== 'Any Specialist' &&
      curPro.name !== 'Any Professional' &&
      service?.allowAnyProfessional !== true &&
      !service?.isAutoAssigned &&
      !service?.wasAnySpecialist
    ) {
      return false
    }
    return (
      service?.allowAnyProfessional === true ||
      !curPro ||
      curPro.id === 'any' ||
      curPro.name === 'Any Specialist' ||
      curPro.name === 'Any Professional' ||
      service?.isAutoAssigned === true ||
      service?.wasAnySpecialist === true
    )
  }

  const isAnySpecialist = () => {
    const services = booking.services || []
    if (services.length > 0) {
      return services.some((s) => serviceWantsAutoAssign(s))
    }
    return (
      booking.specialist?.id === 'any' ||
      booking.specialist?.name === 'Any Specialist' ||
      booking.isAutoAssigned === true ||
      booking.wasAnySpecialist === true
    )
  }

  const handleAnySpecialistSelect = () => {
    if (getFilteredSpecialists().length === 0) return
    setBooking({
      ...booking,
      specialist: {
        id: 'any',
        name: 'Any Specialist',
        specialty: 'Available Specialist',
        image: '', // Not used, we display icon instead
        rating: 0,
        reviews: 0,
        isAutoAssigned: true,
      },
      isAutoAssigned: true,
      wasAnySpecialist: true,
    })
  }

  const getProfessionalsForService = (service) => {
    const eligible = getEligibleProfessionalsForService(specialists, service, categories)
    return withAnyProfessionalOption(eligible, ANY_SPECIALIST)
  }

  const getServiceProfessional = (service) =>
    service?.professional || service?.selectedProfessional || null

  const selectProfessionalForService = (serviceIndex, professional) => {
    setBooking((prev) => {
      const isAny =
        !professional ||
        professional?.id === 'any' ||
        professional?.name === 'Any Specialist' ||
        professional?.name === 'Any Professional'
      const services = (prev.services || []).map((service, i) => {
        if (i !== serviceIndex) return service
        return {
          ...service,
          professional,
          selectedProfessional: professional,
          professional_id: isAny ? null : professional?.id || null,
          isAutoAssigned: isAny,
          wasAnySpecialist: isAny,
          allowAnyProfessional: isAny,
          // Drop prior auto-assign so Review cannot resurrect the old person.
          assignedProfessional: null,
          finalizedProfessional: null,
        }
      })
      const firstAssigned =
        services.find((s) => getServiceProfessional(s)?.id && getServiceProfessional(s).id !== 'any') ||
        services[0]
      const hasAnySelected = services.some((s) => {
        const p = getServiceProfessional(s)
        return (
          s.isAutoAssigned ||
          s.wasAnySpecialist ||
          s.allowAnyProfessional ||
          !p ||
          p?.id === 'any'
        )
      })
      return {
        ...prev,
        services,
        specialist: getServiceProfessional(firstAssigned) || prev.specialist,
        isAutoAssigned: hasAnySelected,
        wasAnySpecialist: hasAnySelected,
        // Clear sticky booking-level auto-assign when the customer picks a real pro.
        assignedProfessional: hasAnySelected ? prev.assignedProfessional : null,
      }
    })
    setProfessionalPickerIndex(null)
  }

  const resolveAutoAssignedSpecialist = (service, slotTime = booking.time) => {
    const eligible = (typeof getProfessionalsForService === 'function'
      ? getProfessionalsForService(service)
      : []
    ).filter((p) => p && p.id && p.id !== 'any')

    if (!eligible.length) return null

    // Check if slot has availableProfessionals
    const slotPros = slotTime?.availableProfessionals
    if (slotPros && slotPros.length > 0) {
      const matched = eligible.find((p) =>
        slotPros.some((ap) => String(typeof ap === 'object' ? ap?.id : ap) === String(p.id))
      )
      if (matched) return matched
    }

    return eligible[0]
  }

  const handleNext = () => {
    if (!canProceed()) return

    // Unify with shared cart (service-first sticky panel) when leaving professional-first service pick
    if (!rescheduleMode && step === 2 && typeof onContinueFromServices === 'function') {
      onContinueFromServices(booking.services || [], booking.specialist)
      return
    }

    // Date & Time is step 3 in team booking — require login before continuing.
    if (!rescheduleMode && step === 2 && !canUseBooking) {
      setStep(3)
      if (typeof onLoginTrigger === 'function') onLoginTrigger()
      return
    }

    const nextStep = step + 1
    const isNextReview =
      (!rescheduleMode && nextStep === 4) ||
      (rescheduleMode && nextStep === 2 && rescheduleChoice === 'datetime') ||
      (rescheduleMode && nextStep === 3 && rescheduleChoice === 'professional')

    if (isNextReview) {
      // Auto-assign only for services that still want "Any" — never overwrite an explicit pick
      // after the customer went back and changed the professional.
      const updatedServices = (booking.services || []).map((service) => {
        if (!serviceWantsAutoAssign(service)) {
          return {
            ...service,
            isAutoAssigned: false,
            wasAnySpecialist: false,
            allowAnyProfessional: false,
            assignedProfessional: null,
          }
        }
        const autoPro = resolveAutoAssignedSpecialist(service, booking.time)
        if (autoPro) {
          return {
            ...service,
            assignedProfessional: autoPro,
            selectedProfessional: autoPro,
            professional: autoPro,
            professional_id: autoPro.id,
            isAutoAssigned: true,
            wasAnySpecialist: true,
            allowAnyProfessional: true,
          }
        }
        return service
      })

      const anyServiceAuto = updatedServices.some((s) => serviceWantsAutoAssign(s))
      const firstExplicit = updatedServices.find((s) => {
        const p = getServiceProfessional(s)
        return p?.id && p.id !== 'any' && !serviceWantsAutoAssign(s)
      })
      const firstAuto = updatedServices.find((s) => s.assignedProfessional)?.assignedProfessional
      const primary =
        getServiceProfessional(firstExplicit) ||
        firstAuto ||
        booking.specialist

      setBooking({
        ...booking,
        services: updatedServices,
        specialist: primary,
        assignedProfessional: anyServiceAuto ? firstAuto || null : null,
        isAutoAssigned: anyServiceAuto,
        wasAnySpecialist: anyServiceAuto,
      })
    }

    setStep(nextStep)
  }

  // Review totals: hide guessed totals when quote failed; keep totals for pro-only catalog errors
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

  const calculateTotal = () => {
    if (quoteTotalsBlocked) return '—'
    if (quoteLoading && !serverQuote) return '…'
    return formatPriceDisplay(calculateTotalUSD())
  }

  const calculateTotalDuration = () => {
    const totalMinutes = booking.services.reduce((sum, service) => {
      const duration = service.duration || '0 min'
      const minutes = parseInt(duration.replace(/\D/g, '')) || 60
      return sum + minutes
    }, 0)
    const hours = Math.floor(totalMinutes / 60)
    const minutes = totalMinutes % 60
    return hours > 0 ? `${hours}h${minutes}min` : `${minutes}min`
  }

  const applyDiscount = async () => {
    try {
      const code = String(booking.discountCode || '').trim()
      if (!code) {
        setAlert({ show: true, type: 'error', title: 'Invalid Code', message: 'Enter a discount code' })
        return
      }
      const { api } = await import('../services/apiClient')
      const promo = await api.validatePromo(code)
      if (!promo?.code) throw new Error('Invalid discount code')
      // Store code only — discount amount comes from the next server quote.
      setBooking({ ...booking, discount: 0, promoCode: promo.code, discountCode: promo.code })
      setAlert({ show: true, type: 'success', title: 'Success', message: 'Discount applied successfully!' })
    } catch (e) {
      setAlert({ show: true, type: 'error', title: 'Invalid Code', message: e?.message || 'Invalid discount code' })
    }
  }
  const applyDiscountCode = applyDiscount


  const toggleService = (service) => {
    const index = booking.services.findIndex(s => s.id === service.id)
    if (index > -1) {
      setBooking({
        ...booking,
        services: booking.services.filter(s => s.id !== service.id)
      })
    } else {
      // Ensure service has category_id when adding
      const serviceWithCategory = {
        ...service,
        category_id: service.category_id || (() => {
          // Find category_id from categories if not present
          const category = categories.find(cat => 
            cat.services?.some(s => s.id === service.id)
          )
          return category?.id
        })()
      }
      setBooking({
        ...booking,
        services: [...booking.services, serviceWithCategory]
      })
    }
  }

  const isServiceSelected = (serviceId) => {
    return booking.services.some(s => s.id === serviceId)
  }

  // Filter specialists based on selected services (exclude professionals who have excluded any selected service)
  const getFilteredSpecialists = () => {
    // If no services are selected, show all specialists
    if (!booking.services || booking.services.length === 0) {
      return specialists
    }

    // Get categories of selected services with their IDs
    const selectedCategoriesWithIds = categories
      .filter(cat => cat.services.some(s => booking.services.some(bs => bs.id === s.id)))
      .map(cat => ({
        id: cat.id,
        name: cat.name.toLowerCase().trim()
      }))

    // Filter specialists whose specializations match the selected service categories
    // AND who don't have any of the selected services excluded
    return specialists.filter(specialist => {
      // Get full specialist data to ensure we have professional_specializations
      const fullSpecialist = specialist

      if (!fullSpecialist.specializations || fullSpecialist.specializations.length === 0) {
        return false
      }

      const specialistSpecializations = fullSpecialist.specializations.map(s => s.toLowerCase().trim())

      // Check if any specialist specialization matches the selected service categories
      const matchesCategory = selectedCategoriesWithIds.some(category => 
        specialistSpecializations.some(spec => 
          category.name === spec || 
          category.name.includes(spec) || 
          spec.includes(category.name)
        )
      )

      if (!matchesCategory) {
        return false
      }

      // Debug: Log specialist data
      console.log(`\n🔍 Filtering specialist "${fullSpecialist.name}" (${fullSpecialist.id}):`, {
        hasProfessionalSpecializations: !!fullSpecialist.professional_specializations,
        professionalSpecializationsCount: fullSpecialist.professional_specializations?.length || 0,
        professionalSpecializations: JSON.stringify(fullSpecialist.professional_specializations, null, 2),
        selectedServices: booking.services.map(s => ({ id: s.id, name: s.name, category_id: s.category_id }))
      })

      // Check if any selected service is excluded for this professional
      const hasExcludedService = booking.services.some(selectedService => {
        // Get category_id from service (preferred) or find it from categories
        let categoryId = selectedService.category_id || selectedService.category?.id
        
        if (!categoryId) {
          // Fallback: find category by searching through categories
          const serviceCategory = categories.find(cat => 
            cat.services?.some(s => s.id === selectedService.id)
          )
          categoryId = serviceCategory?.id
        }

        if (!categoryId || !selectedService.id) {
          console.log(`⚠️ Could not find category for service "${selectedService.name}" (${selectedService.id})`)
          return false
        }

        // Debug: Log the check
        console.log(`🔍 Checking exclusion for professional "${fullSpecialist.name}":`, {
          serviceId: selectedService.id,
          serviceName: selectedService.name,
          categoryId: categoryId,
          hasProfessionalSpecializations: !!fullSpecialist.professional_specializations,
          professionalSpecializations: fullSpecialist.professional_specializations
        })

        // Check if this service is excluded for this professional
        if (fullSpecialist.professional_specializations && Array.isArray(fullSpecialist.professional_specializations)) {
          const isExcluded = isServiceExcludedForProfessional(
            fullSpecialist,
            categoryId,
            selectedService.id
          )
          console.log(`   ✅ Exclusion check result: isExcluded = ${isExcluded}`)
          if (isExcluded) {
            console.log(`🚫❌ Professional "${fullSpecialist.name}" is EXCLUDED because service "${selectedService.name}" (${selectedService.id}) is excluded in category ${categoryId}`)
            return true
          }
        } else {
          console.log(`   ⚠️ Professional "${fullSpecialist.name}" has no professional_specializations data`)
        }

        return false
      })

      // Exclude this professional if they have any excluded service
      const shouldInclude = !hasExcludedService
      if (!shouldInclude) {
        console.log(`🚫 Final decision: EXCLUDING professional "${fullSpecialist.name}" from the list`)
      } else {
        console.log(`✅ Final decision: INCLUDING professional "${fullSpecialist.name}" in the list`)
      }
      return shouldInclude
    })
  }

  // Filter services based on specialist's specializations and excluded services
  const getFilteredServices = () => {
    // If "Any Specialist" is selected, show all services
    if (isAnySpecialist()) {
      return categories
    }

    // If no specialist is selected or specialist has no specializations, show all services
    if (!booking.specialist || !booking.specialist.specializations || booking.specialist.specializations.length === 0) {
      return categories
    }

    // Get full specialist data from specialists prop to ensure we have professional_specializations
    const fullSpecialist = specialists.find(s => s.id === booking.specialist?.id) || booking.specialist

    // Debug: Log specialist data to verify professional_specializations structure
    if (fullSpecialist && fullSpecialist.id) {
      console.log('🔍 Filtering services for specialist:', {
        id: fullSpecialist.id,
        name: fullSpecialist.name,
        hasProfessionalSpecializations: !!fullSpecialist.professional_specializations,
        professionalSpecializations: fullSpecialist.professional_specializations
      })
    }

    // Get specialist's specializations (category names from database)
    const specialistSpecializations = fullSpecialist.specializations?.map(s => s.toLowerCase().trim()) || []
    
    // Filter categories to only show those matching specialist's specializations
    // AND filter out excluded services within each category
    return categories
      .filter(category => {
        const categoryName = category.name.toLowerCase().trim()

        // Check if this category matches any of the specialist's specializations
        const categoryMatches = specialistSpecializations.some(spec => 
          categoryName === spec || 
          categoryName.includes(spec) || 
          spec.includes(categoryName)
          )
          
        return categoryMatches && category.services && category.services.length > 0
      })
      .map(category => {
        // Filter out excluded services for this professional in this category
        const filteredServices = category.services.filter(service => {
          // Check exclusions using full specialist data
          if (fullSpecialist?.professional_specializations && category.id && service.id) {
            const isExcluded = isServiceExcludedForProfessional(
              fullSpecialist,
              category.id,
              service.id
            )
            if (isExcluded) {
              console.log(`🚫 Service "${service.name}" (${service.id}) is excluded for professional "${fullSpecialist.name}" in category "${category.name}"`)
              return false
            }
          }
          return true
        })

        return {
          ...category,
          services: filteredServices
        }
      })
      .filter(category => category.services && category.services.length > 0) // Remove categories with no services after filtering
  }

  const isChoiceStep = rescheduleMode && step === 0
  // Same Date & Time panel for every entry path (direct datetime OR after Change Professional).
  const isDateTimeStep =
    (!rescheduleMode && step === 3) ||
    (rescheduleMode && step === 1 && rescheduleChoice === 'datetime') ||
    (rescheduleMode && step === 2 && rescheduleChoice === 'professional')
  const isServicesStep = !rescheduleMode && step === 2
  const panelMaxH = 'max-h-[92vh] sm:max-h-[min(820px,90vh)]'
  const panelWidth = isDateTimeStep
    ? 'max-w-4xl'
    : isServicesStep
      ? 'max-w-3xl'
      : 'max-w-2xl'

  return (
    <div
      className={`fixed inset-0 bg-black/50 flex z-50 overscroll-none ${
        isChoiceStep
          ? 'items-center justify-center p-4'
          : 'items-end sm:items-center sm:justify-center p-0 sm:p-4'
      }`}
    >
      <div
        className={`bg-white flex flex-col overflow-hidden overscroll-contain w-full ${
          isChoiceStep
            ? 'rounded-2xl max-w-md shadow-2xl max-h-[90vh]'
            : `rounded-t-2xl sm:rounded-2xl ${panelWidth} h-auto ${panelMaxH}`
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`flex-shrink-0 bg-white border-b px-4 z-10 ${isChoiceStep ? 'py-3.5 rounded-t-2xl' : 'py-2.5 rounded-t-2xl'}`}>
          <div className={`flex justify-between items-center ${isChoiceStep ? '' : 'mb-2'}`}>
            <h2 className="text-lg sm:text-xl font-bold">
              {rescheduleMode ? 'Reschedule Appointment' : 'Book Appointment'}
            </h2>
            <button
              type="button"
              onClick={lockClose ? undefined : onClose}
              disabled={lockClose}
              className={`text-gray-500 hover:text-gray-700 ${lockClose ? 'opacity-30 cursor-not-allowed' : ''}`}
              aria-label="Close"
            >
              <i className="fas fa-times text-xl"></i>
            </button>
          </div>
          
          {/* Progress Steps — hidden on reschedule choice screen */}
          {!isChoiceStep && (
          <div className="flex items-center justify-center gap-1.5 sm:gap-2">
            {bookingSteps.map((stepName, index) => {
              // In reschedule mode, step 0 is the first step, so we compare step >= index
              // In regular mode, step 1 is the first step, so we compare step >= index + 1
              const isActive = rescheduleMode 
                ? step >= index 
                : step >= index + 1
              const isCompleted = rescheduleMode
                ? step > index
                : step > index + 1
              
              return (
                <React.Fragment key={index}>
                  <div className="flex flex-col items-center">
                    <div
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center font-bold text-xs sm:text-sm mb-1 ${
                        isActive
                          ? 'bg-secondary text-white'
                          : 'bg-gray-200 text-gray-500'
                      }`}
                    >
                      {index + 1}
                    </div>
                    <span
                      className={`text-[10px] sm:text-xs font-medium text-center whitespace-nowrap ${
                        isActive ? 'text-primary' : 'text-gray-500'
                      }`}
                    >
                      {stepName}
                    </span>
                  </div>
                  {index < bookingSteps.length - 1 && (
                    <div
                      className={`h-0.5 w-6 sm:w-8 md:w-10 ${
                        isCompleted ? 'bg-secondary' : 'bg-gray-200'
                      }`}
                    ></div>
                  )}
                </React.Fragment>
              )
            })}
          </div>
          )}
        </div>
        
        <div
          className={`min-h-0 overflow-x-hidden overscroll-contain px-4 overflow-y-auto ${
            isChoiceStep ? 'py-5' : 'py-3 sm:py-4'
          }`}
        >
          {/* Step 0: Choose Reschedule Option (reschedule mode only) */}
          {isChoiceStep && (
            <div>
              <h3 className="text-base sm:text-lg font-bold text-gray-900 mb-1">
                What would you like to change?
              </h3>
              <p className="text-sm text-gray-500 mb-5">
                Select an option to reschedule your appointment.
              </p>
              <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => {
                      setRescheduleChoice('datetime')
                      setStep(1) // Go directly to date/time selection
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3.5 border border-gray-200 rounded-xl hover:bg-gray-50 hover:border-primary/40 transition text-left shadow-sm"
                  >
                    <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
                      <i className="far fa-calendar-alt"></i>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900">Select New Date &amp; Time</p>
                      <p className="text-xs text-gray-500 mt-0.5 leading-snug">
                        Keep the same professional and choose a different time.
                      </p>
                    </div>
                    <i className="fas fa-chevron-right text-gray-400 text-xs shrink-0"></i>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRescheduleChoice('professional')
                      setStep(1) // Go to specialist selection
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3.5 border border-gray-200 rounded-xl hover:bg-gray-50 hover:border-primary/40 transition text-left shadow-sm"
                  >
                    <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
                      <i className="far fa-user"></i>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900">Change Professional</p>
                      <p className="text-xs text-gray-500 mt-0.5 leading-snug">
                        Choose a different professional for this appointment.
                      </p>
                    </div>
                    <i className="fas fa-chevron-right text-gray-400 text-xs shrink-0"></i>
                  </button>
              </div>
            </div>
          )}
          
          {/* Extracted Team Booking Steps */}
          <TeamStep1Specialist
            step={step}
            rescheduleMode={rescheduleMode}
            booking={booking}
            setBooking={setBooking}
            setStep={setStep}
            getFilteredSpecialists={getFilteredSpecialists}
            handleAnySpecialistSelect={handleAnySpecialistSelect}
            isAnySpecialist={isAnySpecialist}
            formatPriceDisplay={formatPriceDisplay}
            rescheduleChoice={rescheduleChoice}
            getServiceProfessional={getServiceProfessional}
            getProfessionalsForService={getProfessionalsForService}
            selectProfessionalForService={selectProfessionalForService}
            professionalPickerIndex={professionalPickerIndex}
            setProfessionalPickerIndex={setProfessionalPickerIndex}
          />

          <TeamStep2Services
            step={step}
            rescheduleMode={rescheduleMode}
            booking={booking}
            onContinueFromServices={onContinueFromServices}
            getFilteredServices={getFilteredServices}
            toggleService={toggleService}
            isServiceSelected={isServiceSelected}
            formatPriceDisplay={formatPriceDisplay}
            setStep={setStep}
          />

          <TeamStep3DateTime
            step={step}
            rescheduleMode={rescheduleMode}
            rescheduleChoice={rescheduleChoice}
            canUseBooking={canUseBooking}
            onLoginTrigger={onLoginTrigger}
            booking={booking}
            setBooking={setBooking}
            calendarDisabledDates={calendarDisabledDates}
            setAlert={setAlert}
            calendarMinDate={calendarMinDate}
            calendarMaxDate={calendarMaxDate}
            dealRescheduleConstraints={dealRescheduleConstraints}
            selectedTimePeriod={selectedTimePeriod}
            setSelectedTimePeriod={setSelectedTimePeriod}
            loadingSlots={loadingSlots}
            groupedTimeSlots={groupedTimeSlots}
            checkBookingConflict={checkBookingConflict}
            timeSlotsRef={timeSlotsRef}
          />

          <TeamStep4Review
            step={step}
            rescheduleMode={rescheduleMode}
            rescheduleChoice={rescheduleChoice}
            originalAppointment={originalAppointment}
            booking={booking}
            setBooking={setBooking}
            getServiceProfessional={getServiceProfessional}
            isAnySpecialist={isAnySpecialist}
            calculateSubtotal={calculateSubtotal}
            calculateSubtotalUSD={calculateSubtotalUSD}
            calculateTax={calculateTax}
            taxPercent={getTaxPercent()}
            calculateTotal={calculateTotal}
            formatPriceDisplay={formatPriceDisplay}
            calculateDuration={calculateTotalDuration}
            taxPolicy={taxPolicy}
            categories={categories}
            specialists={specialists}
            quoteError={quoteError}
            quoteLoading={quoteLoading}
          />

        </div>
        
        {/* Navigation Buttons - Fixed at Bottom (hidden on compact choice step) */}
        {!isChoiceStep && (
        <div className="flex-shrink-0 bg-white border-t px-4 py-2.5 rounded-b-2xl">
          <div className="flex justify-between">
            {(() => {
              const minStep = rescheduleMode ? 0 : 1
              const maxStep = rescheduleMode 
                ? (rescheduleChoice === 'professional' ? 3 : 2)
                : 4
              return (
                <>
                  {step > minStep && (
                    <button
                      onClick={() => {
                        if (rescheduleMode && step === 1 && rescheduleChoice === 'professional') {
                          // If going back from specialist selection, go back to choose step
                          setStep(0)
                          setRescheduleChoice(null)
                        } else {
                          setStep(step - 1)
                        }
                      }}
                      className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 transition text-sm"
                    >
                      <i className="fas fa-arrow-left mr-2"></i>Back
                    </button>
                  )}
                  {step === minStep && <div className="w-full"></div>}
                  
                  {step < maxStep && (
                    <button
                      onClick={handleNext}
                      disabled={!canProceed()}
                      className="brand-btn px-4 py-2 rounded-lg text-sm ml-auto flex items-center shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition"
                    >
                      <span>Next</span>
                      <i className="fas fa-arrow-right ml-2"></i>
                    </button>
                  )}
                </>
              )
            })()}
            
            {((step === 4 && !rescheduleMode) || (rescheduleMode && step === 2 && rescheduleChoice === 'datetime') || (rescheduleMode && step === 3 && rescheduleChoice === 'professional')) && (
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
                        await onFavoriteAppointment(booking, next)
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
                
                {/* Confirm Booking/Reschedule Button */}
              <button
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
                  if (!rescheduleMode && quoteError) {
                    setAlert({
                      show: true,
                      type: 'error',
                      title: BOOKING_QUOTE_UNAVAILABLE_TITLE,
                      message: quoteError || BOOKING_QUOTE_UNAVAILABLE_MESSAGE,
                    })
                    return
                  }
                  if (!rescheduleMode && (quoteLoading || !serverQuote)) {
                    setAlert({
                      show: true,
                      type: 'warning',
                      title: BOOKING_QUOTE_UNAVAILABLE_TITLE,
                      message: BOOKING_QUOTE_UNAVAILABLE_MESSAGE,
                    })
                    return
                  }
                  if (rescheduleMode && dealRescheduleConstraints) {
                    const key = String(booking.date || '').slice(0, 10)
                    if (
                      (calendarMinDate && key && key < calendarMinDate) ||
                      (calendarMaxDate && key && key > calendarMaxDate) ||
                      calendarDisabledDates.includes(key)
                    ) {
                      setAlert({
                        show: true,
                        type: 'warning',
                        title: 'Invalid package date',
                        message:
                          'This date breaks the order of your multi-day package. Please pick a date that keeps Day 1 before Day 2 (and so on).',
                      })
                      return
                    }
                  }
                  setIsConfirming(true)
                  try {
                    if (rescheduleMode && onReschedule) {
                      // Reschedule mode: call onReschedule with new date and time
                      await Promise.resolve(onReschedule(booking.date, booking.time))
                    } else {
                      // Regular booking mode: call onConfirm
                      await Promise.resolve(onConfirm())
                    }
                  } finally {
                    setIsConfirming(false)
                  }
                }}
                disabled={
                  !canUseBooking ||
                  (!rescheduleMode && !booking.paymentMethod) ||
                  isConfirming ||
                  (!rescheduleMode && (quoteLoading || !!quoteError || !serverQuote))
                }
                  className="brand-btn px-4 py-2 rounded-lg text-sm flex items-center gap-2 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition"
              >
                {isConfirming ? (
                  <>
                    <i className="fas fa-spinner fa-spin"></i>
                    <span>{rescheduleMode ? 'Rescheduling...' : 'Confirming...'}</span>
                  </>
                ) : (
                  <>
                    <span>{rescheduleMode ? 'Reschedule Appointment' : 'Confirm Booking'}</span>
                    <i className="fas fa-check ml-2"></i>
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
        onConfirm={() => setAlert({ show: false, type: 'info', title: '', message: '' })}
      />
    </div>
  )
}

export default BookingModal
