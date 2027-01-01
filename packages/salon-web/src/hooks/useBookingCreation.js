import React from 'react'
import {
  createAppointment,
  createMultiDayAppointments,
  previewDurationSplit,
  getAvailableTimeSlots,
  findBestAvailableProfessional,
  updateAppointmentPayment,
  getUserAppointments,
  cancelAppointment,
  cancelAppointmentsByGroupBookingId,
  closeAppointmentForReschedule,
} from '../services/appointmentService'
import { sendNotification, NOTIFICATION_TYPES } from '../services/notificationService'
import {
  createPaymentHoldFromPending,
  confirmPaymentHold,
  releasePaymentHold,
} from '../utils/paymentHoldUtils'
import { addAppointmentToFavorites } from '../services/favoritesService'
import { distributeServicesForMultiDay } from '../utils/multiDayServices'
import {
  SCHEDULING_MODE_PER_SERVICE,
  canUsePerServiceScheduling,
  applyScheduleToServices,
  earliestSelectionStart,
  serviceScheduleKey,
} from '../utils/serviceScheduling'
import { buildOfferPolicyFields, getOfferPolicyFlags } from '../utils/offerPackagePolicy'
import {
  calculateBookingTotal,
  calculateBookingDuration,
  parseServiceDuration,
  calculateServiceTimeRange,
  getGroupBookingId,
  findDealSiblingBookings,
  getDealPrimaryBooking,
  extractBookingDayNumber,
  pickActivePackageDayVisits,
  resolvePackageDealForReschedule,
  convertAppointmentToBooking,
  formatTimeFromDB,
} from '../components/Dashboard/dashboardUtils'
import AppointmentConflictModalContent from '../components/booking/AppointmentConflictModalContent'
import {
  fetchBookingQuote,
  quoteToUiTotals,
  resolveBookingQuoteErrorMessage,
  findUnavailableBookingItems,
  BOOKING_QUOTE_UNAVAILABLE_TITLE,
  BOOKING_QUOTE_UNAVAILABLE_MESSAGE,
} from '../utils/bookingQuote'
import { hydrateBookingServices, clearStickyBookingCart } from '../utils/bookingCartUtils'
import { parseServiceDurationMinutes, evaluateDurationOverflow } from '../utils/openHoursOverflow'
import {
  getBookingChargeAmountUsd,
  recordAppointmentPayment,
} from '../services/appointmentPaymentService'
import { DEMO_USER_ID, isDemoMode } from '../utils/demoMode'
import { belongsToSalon, getSelectedSalonId } from '../utils/salonScope'
import { api, getApiTokens } from '../services/apiClient'
import { formatPrice } from '../utils/currencyUtils'
import { clearProfessionalsCache, filterProfessionalsForService } from '../services/professionalService'
import { clearPackageProfessionalDraft } from '../utils/packageBookingDraft'
import {
  fetchOutstandingFeesSummary,
  hasOutstandingBalance,
  isOutstandingFeesBlockError,
  confirmOutstandingFeesPayment,
  notifyOutstandingFeesChanged,
} from '../services/outstandingFeesService'

export function useBookingCreation({
  user,
  profile,
  isWebCustomer,
  bookingData,
  setBookingData,
  allBookingsForConflicts,
  setBookings,
  setAppointments,
  specialists,
  categories,
  salonId,
  selectedSalon,
  salon,
  setAlert,
  setShowTeamBooking,
  setShowServiceBooking,
  setServiceBookingStep,
  setTeamBookingStep,
  showPaymentModal,
  setShowPaymentModal,
  pendingAppointmentData,
  setPendingAppointmentData,
  paymentMode,
  setPaymentMode,
  rescheduleFeeContext,
  setRescheduleFeeContext,
  rescheduleAfterFeeBooking,
  setRescheduleAfterFeeBooking,
  pendingPackageReschedule,
  setPendingPackageReschedule,
  rescheduleGroupBookingId,
  setRescheduleGroupBookingId,
  pendingRescheduleCompletionRef,
  setPendingRescheduleCompletion,
  setShowAuth,
  setAuthMode,
  openServiceBookingWithServices,
  clearPendingBookingDraft,
  savePendingBookingDraft,
}) {
  const currency = selectedSalon?.currency || salon?.currency || 'USD'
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

  const favoriteCreatedAppointmentIfRequested = async (createdAppointment, source = bookingData) => {
    const shouldFavorite = !!(source?.favoriteAfterConfirm || pendingAppointmentData?.favoriteAfterConfirm)
    const appointmentId = createdAppointment?.id || createdAppointment?.data?.id
    if (!shouldFavorite || !appointmentId || !user?.id) return
    try {
      const result = await addAppointmentToFavorites(user.id, { id: appointmentId })
      if (!result.success) {
        console.warn('Favorite after confirm failed:', result.error)
        return
      }
      window.dispatchEvent(new Event('favoritesUpdated'))
    } catch (err) {
      console.warn('Favorite after confirm exception:', err)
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

  /**
   * Package-all reschedule: visits being replaced must not count as conflicts
   * ("Existing Appointment" against your own Day 1/Day 2).
   */
  const getPackageRescheduleExcludeIds = () => {
    const ids = new Set()
    const pkgActive = Boolean(bookingData?.packageReschedule?.active)
    const groupId =
      rescheduleGroupBookingId ||
      (pkgActive
        ? getGroupBookingId(bookingData?.packageReschedule?.originalDays?.[0]) ||
          getGroupBookingId(bookingData?.rescheduleGroupAppointments?.[0])
        : null)
    if (!pkgActive && !groupId) return ids

    const meta = [
      ...(Array.isArray(bookingData?.packageReschedule?.originalDays)
        ? bookingData.packageReschedule.originalDays
        : []),
      ...(Array.isArray(bookingData?.rescheduleGroupAppointments)
        ? bookingData.rescheduleGroupAppointments
        : []),
    ]
    meta.forEach((d) => {
      if (d?.id != null) ids.add(String(d.id))
    })

    const fromList = (allBookingsForConflicts || []).filter((b) => {
      if (!groupId) return false
      return getGroupBookingId(b) === String(groupId)
    })
    pickActivePackageDayVisits([...fromList, ...meta]).forEach((d) => {
      if (d?.id != null) ids.add(String(d.id))
    })
    // Any row still in this package group (active) is being replaced — exclude all
    fromList.forEach((b) => {
      if (b?.id != null) ids.add(String(b.id))
    })
    const visitSourceId = bookingData?.visitReschedule?.sourceId
    if (visitSourceId != null) ids.add(String(visitSourceId))
    return ids
  }

  const isPackageRescheduleExcludedBooking = (booking) => {
    if (!booking) return false
    const excludeIds = getPackageRescheduleExcludeIds()
    if (excludeIds.size === 0) return false
    if (booking.id != null && excludeIds.has(String(booking.id))) return true
    const groupId = rescheduleGroupBookingId
      ? String(rescheduleGroupBookingId)
      : null
    if (groupId && getGroupBookingId(booking) === groupId) return true
    const visitSourceId = bookingData?.visitReschedule?.sourceId
    if (visitSourceId != null && String(booking.id) === String(visitSourceId)) return true
    return false
  }

  const checkBookingConflict = (date, timeSlot, durationMinutes = null) => {
    if (!date || !timeSlot) return false
    
    // Parse the new booking time slot
    const newTimeRange = parseTimeSlotToMinutes(timeSlot)
    if (!newTimeRange || newTimeRange.start === null) return false
    
    // Calculate end time if duration is provided
    const newEnd = durationMinutes ? newTimeRange.start + durationMinutes : newTimeRange.end
    
    return allBookingsForConflicts.some(booking => {
      // Package reschedule: ignore the visits being replaced
      if (isPackageRescheduleExcludedBooking(booking)) return false

      // Only check upcoming/pending/confirmed bookings
      if (booking.status && !['upcoming', 'pending', 'confirmed'].includes(booking.status)) {
        return false
      }
      
      // Check if same date
      const existingDate = String(booking.date || booking.appointment_date || '').slice(0, 10)
      if (existingDate !== String(date).slice(0, 10)) return false
      
      // Check if time slots overlap
      const existingSlot = booking.time?.slot || booking.start_time
      if (existingSlot) {
        const existingTimeRange = parseTimeSlotToMinutes(existingSlot)
        if (existingTimeRange && existingTimeRange.start !== null) {
          // Calculate existing booking end time
          // Try to get duration from booking or calculate from slot
          let existingEnd = existingTimeRange.end
          if (!existingEnd && booking.duration) {
            const duration = parseInt((booking.duration || '0 min').replace(/\D/g, '')) || 60
            existingEnd = existingTimeRange.start + duration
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

  const confirmBooking = async (options = {}) => {
    // Campaign demo: allow booking without login — data stays in sessionStorage only
    if (!user && isDemoMode()) {
      console.log('🎭 DEMO MODE — booking without login (local only)')
    } else if (!user) {
      // CHECK IF USER IS LOGGED IN FIRST
      console.log('⚠️ User not logged in - showing login modal')
      setAlert({
        show: true,
        type: 'info',
        title: 'Login Required',
        message: 'Please login or create an account to book an appointment.'
      })
      // Close booking modals
      setShowTeamBooking(false)
      setShowServiceBooking(false)
      // Show login modal
      setTimeout(() => {
        setAuthMode('login')
        setShowAuth(true)
      }, 500)
      return
    }

    console.log(isDemoMode() ? '🎭 DEMO MODE — proceeding with local booking' : '✅ User logged in - proceeding with booking')

    const resolvedSalonId =
      bookingData.deal?.salon_id ||
      bookingData.deal?.salonId ||
      salonId ||
      getSelectedSalonId() ||
      null
    if (!resolvedSalonId && !isDemoMode()) {
      setAlert({
        show: true,
        type: 'error',
        title: 'Select a branch',
        message: 'Please choose a salon location before confirming your booking.',
      })
      return
    }

    // BUG-027: soft-limit gate for outstanding cash cancel/reschedule dues.
    // Reschedule replacements ([RESCHEDULED_FROM:]) are not gated here — backend skips them too.
    const isRescheduleReplace =
      Boolean(bookingData?.packageReschedule?.active) ||
      Boolean(bookingData?.rescheduleAppointmentId) ||
      Boolean(rescheduleGroupBookingId) ||
      String(bookingData?.notes || '').includes('[RESCHEDULED_FROM:')
    if (!isDemoMode() && !isRescheduleReplace && user?.id) {
      try {
        const { data: dues } = await fetchOutstandingFeesSummary({ force: false })
        if (dues?.blocksNewBooking && hasOutstandingBalance(dues)) {
          setAlert({
            show: true,
            type: 'confirm',
            title: 'Outstanding fees',
            message:
              `You have unpaid cancel and reschedule fees on ${dues.openAppointmentCount} appointment(s) ` +
              `(${dues.openAppointmentCount} of ${dues.softLimit}). Pay dues to unlock new bookings.`,
            onConfirm: () => {
              setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
              openOutstandingFeesPayment(dues)
            },
            confirmText: 'Pay dues',
            cancelText: 'Not now',
            onCancel: () =>
              setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
          })
          return
        }
      } catch (duesErr) {
        console.warn('Outstanding dues preflight skipped:', duesErr)
      }
    }

    const freezeCatalogPrices = Boolean(
      (bookingData.deal?.id && !bookingData.deal?.isDurationSplit) || bookingData.packageReschedule?.active
    )
    bookingData.services = hydrateBookingServices(
      bookingData.services || [],
      specialists,
      categories,
      { freezeCatalogPrices }
    )

    // Server-authoritative totals (ignore client price/tax math)
    const salonIdForQuote =
      bookingData.deal?.salon_id ||
      bookingData.deal?.salonId ||
      bookingData.salonId ||
      resolvedSalonId ||
      null
    const serviceIds = (bookingData.services || [])
      .map((s) => s.id || s.serviceId)
      .filter(Boolean)
    let totalAmount = 0
    let serverQuote = null
    const quoteServices = bookingData.services || []
    const quoteProfessional = bookingData.specialist || null
    try {
      serverQuote = await fetchBookingQuote({
        salonId: salonIdForQuote,
        serviceIds,
        offerId: bookingData.deal?.isDurationSplit ? null : bookingData.deal?.id,
        promoCode: bookingData.promoCode || (bookingData.deal ? null : bookingData.discountCode) || null,
      })
      const unavailable = await findUnavailableBookingItems({
        salonId: salonIdForQuote,
        services: quoteServices,
        professional: quoteProfessional,
      }).catch(() => ({ message: null }))
      if (unavailable?.message) {
        setAlert({
          show: true,
          type: 'error',
          title: BOOKING_QUOTE_UNAVAILABLE_TITLE,
          message: unavailable.message,
        })
        return
      }
      const ui = quoteToUiTotals(serverQuote)
      totalAmount = ui.total
      bookingData._serverQuote = serverQuote
      if (typeof bookingData.discount === 'number' || bookingData.deal) {
        bookingData.discount = ui.discount
      }
    } catch (quoteErr) {
      console.error('Quote failed — cannot book without server total', quoteErr)
      const message = await resolveBookingQuoteErrorMessage(quoteErr, {
        salonId: salonIdForQuote,
        services: quoteServices,
        professional: quoteProfessional,
      }).catch(() => BOOKING_QUOTE_UNAVAILABLE_MESSAGE)
      setAlert({
        show: true,
        type: 'error',
        title: BOOKING_QUOTE_UNAVAILABLE_TITLE,
        message: message || BOOKING_QUOTE_UNAVAILABLE_MESSAGE,
      })
      return
    }

    const totalDuration = bookingData.services.reduce(
      (sum, service) => sum + parseServiceDurationMinutes(service),
      0
    )

    // Check for conflicts with overlapping time slots
    const isPerServiceConfirmEarly =
      bookingData.schedulingMode === SCHEDULING_MODE_PER_SERVICE &&
      canUsePerServiceScheduling(bookingData.deal, bookingData.services)

    const findConflictingBooking = (targetDate, targetSlot, duration) => {
      return (allBookingsForConflicts || []).find((b) => {
        if (isPackageRescheduleExcludedBooking(b)) return false
        if (b.status && !['upcoming', 'pending', 'confirmed'].includes(b.status)) {
          return false
        }
        const bDate = String(b.date || b.appointment_date || '').slice(0, 10)
        if (bDate !== String(targetDate).slice(0, 10)) return false
        const bSlot = b.time?.slot || b.start_time
        if (!bSlot) return false

        const existingRange = parseTimeSlotToMinutes(bSlot)
        const newRange = parseTimeSlotToMinutes(targetSlot)
        if (!existingRange || !newRange || existingRange.start === null || newRange.start === null) return false

        let existingEnd = existingRange.end
        if (!existingEnd && b.duration) {
          const dur = parseInt((b.duration || '0 min').replace(/\D/g, '')) || 60
          existingEnd = existingRange.start + dur
        } else if (!existingEnd) {
          existingEnd = existingRange.start + 60
        }

        const newEnd = duration ? newRange.start + duration : newRange.end
        return timeRangesOverlap(newRange.start, newEnd, existingRange.start, existingEnd)
      })
    }

    const normalizeDateString = (val) => {
      if (!val) return ''
      const s = String(val).trim()
      const m = s.match(/^(\d{4}-\d{2}-\d{2})/)
      if (m) return m[1]
      const d = new Date(s)
      if (!Number.isNaN(d.getTime())) {
        const y = d.getFullYear()
        const month = String(d.getMonth() + 1).padStart(2, '0')
        const day = String(d.getDate()).padStart(2, '0')
        return `${y}-${month}-${day}`
      }
      return s.slice(0, 10)
    }

    const buildConflictModalContent = (existingBooking, targetItem, note) => {
      let existingFormattedDate = ''
      let existingTime = ''
      let existingServices = ''
      let existingSpecialist = null
      let existingSalon = null
      let existingStatus = null

      if (existingBooking) {
        const matchDateStr = normalizeDateString(existingBooking.date || existingBooking.appointment_date)
        const dObj = new Date(`${matchDateStr}T12:00:00`)
        existingFormattedDate = !isNaN(dObj.getTime())
          ? dObj.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
          : matchDateStr

        existingTime =
          existingBooking.time?.slot ||
          (existingBooking.start_time
            ? existingBooking.end_time
              ? `${formatTimeFromDB(existingBooking.start_time)} – ${formatTimeFromDB(existingBooking.end_time)}`
              : formatTimeFromDB(existingBooking.start_time)
            : 'Scheduled slot')

        if (Array.isArray(existingBooking.services) && existingBooking.services.length > 0) {
          existingServices = existingBooking.services.map((s) => s.name || s.title).filter(Boolean).join(', ')
        } else if (existingBooking.service_name || existingBooking.serviceName) {
          existingServices = existingBooking.service_name || existingBooking.serviceName
        } else if (existingBooking.offer_title || existingBooking.offerTitle) {
          existingServices = existingBooking.offer_title || existingBooking.offerTitle
        }

        existingSpecialist =
          existingBooking.specialist?.name ||
          existingBooking.professional?.name ||
          existingBooking.professional_name ||
          existingBooking.professionalData?.primary?.name ||
          null

        existingSalon = existingBooking.salon?.name || existingBooking.salon_name || null
        existingStatus = existingBooking.status ? String(existingBooking.status).toUpperCase() : null
      }

      let requestedFormattedDate = ''
      let requestedTime = ''
      let requestedServices = ''
      let requestedSpecialist = null

      if (targetItem) {
        const reqDateStr = normalizeDateString(targetItem.date)
        const rObj = new Date(`${reqDateStr}T12:00:00`)
        requestedFormattedDate = !isNaN(rObj.getTime())
          ? rObj.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
          : reqDateStr

        if (typeof targetItem.slot === 'string') {
          requestedTime = targetItem.slot
        } else if (targetItem.slot && typeof targetItem.slot === 'object') {
          requestedTime = targetItem.slot.slot || targetItem.slot.time || targetItem.slot.start || ''
        }
        if (!requestedTime && targetItem.duration) {
          requestedTime = `${targetItem.duration} min duration`
        }

        if (Array.isArray(targetItem.services) && targetItem.services.length > 0) {
          requestedServices = targetItem.services.map((s) => s.name || s.title).filter(Boolean).join(', ')
        } else if (targetItem.serviceName) {
          requestedServices = targetItem.serviceName
        }

        requestedSpecialist = targetItem.specialist || null
      }

      return React.createElement(AppointmentConflictModalContent, {
        note,
        existing: existingBooking ? {
          formattedDate: existingFormattedDate,
          time: existingTime,
          services: existingServices,
          specialist: existingSpecialist,
          salon: existingSalon,
          status: existingStatus,
        } : null,
        requested: targetItem ? {
          dayLabel: targetItem.dayNum ? `Day ${targetItem.dayNum}` : null,
          formattedDate: requestedFormattedDate,
          time: requestedTime,
          services: requestedServices,
          specialist: requestedSpecialist,
        } : null,
      })
    }

    const resolveConflictErrorMessage = async (rawMessage, targetData) => {
      const raw = String(rawMessage || '')

      const toMins = (str) => {
        if (!str) return null
        const s = String(str).trim()
        const m12 = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i)
        if (m12) {
          let h = parseInt(m12[1], 10)
          const m = parseInt(m12[2], 10)
          const ap = m12[3].toUpperCase()
          if (ap === 'PM' && h !== 12) h += 12
          if (ap === 'AM' && h === 12) h = 0
          return h * 60 + m
        }
        const m24 = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
        if (m24) return parseInt(m24[1], 10) * 60 + parseInt(m24[2], 10)
        return null
      }

      const extractTimeRange = (timeVal, durationMin = 60) => {
        if (!timeVal) return null
        let s = ''
        if (typeof timeVal === 'object') {
          s = timeVal.slot || timeVal.time || timeVal.slotStart || timeVal.start || ''
        } else {
          s = String(timeVal)
        }
        s = String(s).trim()
        const parts = s.split(/\s*[-–]\s*/)
        const start = toMins(parts[0])
        if (start === null) return null
        let end = parts[1] ? toMins(parts[1]) : null
        if (end === null && typeof timeVal === 'object' && (timeVal.slotEnd || timeVal.end)) {
          end = toMins(timeVal.slotEnd || timeVal.end)
        }
        if (end === null || end <= start) {
          end = start + (durationMin || 60)
        }
        return { start, end }
      }

      let candidateBookings = (allBookingsForConflicts || []).filter(
        (b) => !isPackageRescheduleExcludedBooking(b),
      )
      const dayMatch = raw.match(/Day\s+(\d+)/i)
      const specificDayNum = dayMatch ? parseInt(dayMatch[1], 10) : null

      const targets = []
      if (Array.isArray(targetData?.daySelections) && targetData.daySelections.length > 0) {
        targetData.daySelections.forEach((ds, idx) => {
          if (!ds?.date) return
          const dayNum = idx + 1
          if (specificDayNum && dayNum !== specificDayNum) return
          const slot = ds.time?.slot || ds.time?.slotStart || ds.time?.start || ds.time
          const dayServices = (targetData.services || []).filter(
            (s) => (s.day_number || 1) === dayNum
          )
          const dur = dayServices.reduce((sum, s) => sum + parseServiceDurationMinutes(s), 0)
          targets.push({ date: ds.date, slot, duration: dur, dayNum, services: dayServices })
        })
      }

      if (Array.isArray(targetData?.services) && targetData.services.length > 0) {
        targetData.services.forEach((s) => {
          const sDate = s.scheduled_date || s.scheduledDate || null
          const sStart = s.scheduled_start_time || s.scheduledStartTime || null
          const dayNum = s.day_number || 1
          if (specificDayNum && dayNum !== specificDayNum) return
          if (sDate && sStart) {
            const sDur = parseServiceDurationMinutes(s) || 60
            targets.push({
              date: sDate,
              slot: sStart,
              duration: sDur,
              dayNum,
              serviceName: s.name,
              services: [s],
            })
          }
        })
      }

      if (targets.length === 0 && (targetData?.appointmentDate || targetData?.date)) {
        const d = targetData.appointmentDate || targetData.date
        const slot = targetData.startTime || targetData.appointment_time || targetData.time?.slot || targetData.time
        const dur = targetData.durationMinutes || targetData.duration_minutes ||
          (targetData.services || []).reduce((sum, s) => sum + parseServiceDurationMinutes(s), 0)
        targets.push({ date: d, slot, duration: dur, dayNum: 1, services: targetData?.services || [] })
      }

      const findMatchInList = (list) => {
        for (const item of targets) {
          const itemDateStr = normalizeDateString(item.date)
          const itemRange = extractTimeRange(item.slot, item.duration)
          if (!itemDateStr || !itemRange) continue

          const match = (list || []).find((b) => {
            if (isPackageRescheduleExcludedBooking(b)) return false
            if (b.status && !['upcoming', 'pending', 'confirmed'].includes(b.status)) return false
            const bDateStr = normalizeDateString(b.date || b.appointment_date)
            if (bDateStr !== itemDateStr) return false
            const bDur = parseInt(String(b.duration || b.duration_minutes || '').replace(/\D/g, ''), 10) || 60
            const bSlot = b.time?.slot || b.time || b.start_time
            const bRange = extractTimeRange(bSlot, bDur)
            if (!bRange) return false
            if (b.end_time) {
              const bEndMin = toMins(b.end_time)
              if (bEndMin && bEndMin > bRange.start) bRange.end = bEndMin
            }
            return timeRangesOverlap(itemRange.start, itemRange.end, bRange.start, bRange.end)
          })

          if (match) {
            return { match, item }
          }
        }
        return null
      }

      let matchResult = findMatchInList(candidateBookings)

      if (!matchResult && user?.id && !isDemoMode()) {
        try {
          const [userAptsRes, listedRes] = await Promise.allSettled([
            getUserAppointments(user.id, { allSalons: true }),
            api.appointments({ pageSize: 200, includePaymentHolds: '1' }, targetData?.salonId || resolvedSalonId || getSelectedSalonId())
          ])
          let merged = []
          if (userAptsRes.status === 'fulfilled' && Array.isArray(userAptsRes.value?.data)) {
            merged.push(...userAptsRes.value.data.map(convertAppointmentToBooking).filter(Boolean))
          }
          if (listedRes.status === 'fulfilled' && Array.isArray(listedRes.value?.items)) {
            merged.push(...listedRes.value.items.map(convertAppointmentToBooking).filter(Boolean))
          }
          if (merged.length > 0) {
            const seen = new Set()
            const unique = []
            for (const b of [...merged, ...candidateBookings]) {
              if (isPackageRescheduleExcludedBooking(b)) continue
              const id = b?.id ? String(b.id) : null
              if (!id || !seen.has(id)) {
                if (id) seen.add(id)
                unique.push(b)
              }
            }
            candidateBookings = unique
            matchResult = findMatchInList(candidateBookings)
          }
        } catch (_) {
          // ignore
        }
      }

      if (matchResult) {
        return buildConflictModalContent(matchResult.match, matchResult.item)
      }

      // If exact time overlap was not verified in client ranges, check if user has an appointment on the same date(s)
      if (targets.length > 0 && candidateBookings.length > 0) {
        for (const item of targets) {
          const itemDateStr = normalizeDateString(item.date)
          const sameDayMatch = candidateBookings.find((b) => {
            if (isPackageRescheduleExcludedBooking(b)) return false
            if (b.status && !['upcoming', 'pending', 'confirmed'].includes(b.status)) return false
            return normalizeDateString(b.date || b.appointment_date) === itemDateStr
          })
          if (sameDayMatch) {
            return buildConflictModalContent(sameDayMatch, item)
          }
        }
      }

      // Fallback: show conflicting requested slot details with clear notice
      const primaryTarget = targets[0] || null
      return buildConflictModalContent(
        null,
        primaryTarget,
        'You already have an appointment or pending reservation overlapping one of the selected time slots.'
      )
    }

    const hasMultipleDays =
      Number(bookingData.deal?.total_days) > 1 || (bookingData.daySelections || []).length > 1

    if (
      !isPerServiceConfirmEarly &&
      !hasMultipleDays &&
      checkBookingConflict(bookingData.date, bookingData.time?.slot, totalDuration)
    ) {
      const conflictingBooking = findConflictingBooking(bookingData.date, bookingData.time?.slot, totalDuration)
      setAlert({
        show: true,
        type: 'warning',
        title: 'Existing Appointment',
        message: buildConflictModalContent(conflictingBooking, {
          date: bookingData.date,
          slot: bookingData.time?.slot || bookingData.time,
          services: bookingData.services,
          specialist: bookingData.specialist?.name,
        }),
      })
      return
    }

    // Check conflicts for multi-day appointments
    if (hasMultipleDays && Array.isArray(bookingData.daySelections)) {
      for (let i = 0; i < bookingData.daySelections.length; i++) {
        const daySel = bookingData.daySelections[i]
        if (!daySel?.date || !daySel?.time) continue
        const daySlot = daySel.time?.slot || daySel.time
        const dayNum = i + 1
        const dayServices = (bookingData.services || []).filter(
          (s) => (s.day_number || 1) === dayNum
        )
        const dayDuration = dayServices.reduce(
          (sum, s) => sum + parseServiceDurationMinutes(s),
          0
        )
        if (checkBookingConflict(daySel.date, daySlot, dayDuration)) {
          const conflictingBooking = findConflictingBooking(daySel.date, daySlot, dayDuration)
          setAlert({
            show: true,
            type: 'warning',
            title: 'Existing Appointment',
            message: buildConflictModalContent(conflictingBooking, {
              date: daySel.date,
              slot: daySlot,
              dayNum,
              services: dayServices,
              specialist: bookingData.specialist?.name,
            }),
          })
          return
        }
      }
    }

    // Check conflicts for per-service selections
    if (isPerServiceConfirmEarly) {
      const selections = bookingData.serviceTimeSelections || {}
      for (let i = 0; i < (bookingData.services || []).length; i++) {
        const service = bookingData.services[i]
        const key = serviceScheduleKey(service, i)
        const sel = selections[key]
        if (!sel?.date || !sel?.slot) continue
        const duration = parseServiceDurationMinutes(service)
        if (checkBookingConflict(sel.date, sel.slot, duration)) {
          const conflictingBooking = findConflictingBooking(sel.date, sel.slot, duration)
          setAlert({
            show: true,
            type: 'warning',
            title: 'Existing Appointment',
            message: buildConflictModalContent(conflictingBooking, {
              date: sel.date,
              slot: sel.slot,
              serviceName: service.name,
              services: [service],
              specialist: service.professional?.name || bookingData.specialist?.name,
            }),
          })
          return
        }
      }
    }

    // Convert time slot to HH:MM:SS format
    let isMultiDay = bookingData.deal?.total_days > 1
    const isPerServiceConfirm =
      bookingData.schedulingMode === SCHEDULING_MODE_PER_SERVICE &&
      canUsePerServiceScheduling(bookingData.deal, bookingData.services)

    if (isPerServiceConfirm) {
      bookingData.services = applyScheduleToServices(
        bookingData.services,
        bookingData.serviceTimeSelections || {},
        bookingData.date
      ).map((service, index) => {
        const key = serviceScheduleKey(service, index)
        const sel = bookingData.serviceTimeSelections?.[key]
        return {
          ...service,
          scheduled_date: sel?.date || service.scheduled_date || bookingData.date || null,
        }
      })

      const serviceDates = (bookingData.services || []).map((s) => s.scheduled_date || bookingData.date)
      const uniqueDates = [...new Set(serviceDates.filter(Boolean))].sort()
      if (uniqueDates.length > 0) {
        bookingData.date = uniqueDates[0]
      }
      // Visit reschedule locks same-date — never invent multi-day from service dates
      if (
        uniqueDates.length > 1 &&
        !bookingData.deal?.total_days &&
        !bookingData.visitReschedule?.active
      ) {
        isMultiDay = true
        bookingData.services = bookingData.services.map((s) => ({
          ...s,
          day_number: uniqueDates.indexOf(s.scheduled_date || bookingData.date) + 1,
        }))
        bookingData.daySelections = uniqueDates.map((dateStr, idx) => {
          const dayServices = bookingData.services.filter((s) => (s.day_number || 1) === idx + 1)
          const earliest = dayServices[0]?.scheduled_start_time || '09:00'
          return {
            date: dateStr,
            time: earliest,
          }
        })
      }
      if (bookingData.visitReschedule?.active && uniqueDates.length > 1) {
        setAlert({
          show: true,
          type: 'warning',
          title: 'Same date required',
          message: 'All services must be on the same date. Pick times on one day only.',
        })
        return
      }
    }

    const timeSlot = isMultiDay
      ? (bookingData.daySelections?.[0]?.time?.slotStart || bookingData.daySelections?.[0]?.time?.slot || bookingData.daySelections?.[0]?.time)
      : (bookingData.time?.slot || bookingData.time)
    let time24 = convertTo24Hour(timeSlot)
    if (isPerServiceConfirm) {
      const earliest = earliestSelectionStart(bookingData.serviceTimeSelections || {})
      if (earliest) {
        time24 = earliest.length === 5 ? `${earliest}:00` : earliest
      }
    }

    // Declare variables for professional assignment
    let selectedProfessionalId = null
    let selectedProfessionalData = null

    // Check if services already have professionals assigned (multi-professional booking)
    const servicesWithProfessionals = bookingData.services.filter(service => {
      const pid =
        service.professional?.id ||
        service.selectedProfessional?.id ||
        service.assignedProfessional?.id ||
        service.professional_id
      return pid && pid !== 'any'
    })
    
    console.log('🔍 Booking confirmation check:', {
      servicesCount: bookingData.services.length,
      servicesWithProfessionals: servicesWithProfessionals.length,
      specialistId: bookingData.specialist?.id,
      specialistName: bookingData.specialist?.name
    })
    
    // If services already have professionals assigned, use the first one as primary
    // (This is for multi-professional bookings where each service has its own professional)
    if (servicesWithProfessionals.length > 0) {
      const firstServiceProfessional =
        servicesWithProfessionals[0].professional ||
        servicesWithProfessionals[0].selectedProfessional ||
        servicesWithProfessionals[0].assignedProfessional
      selectedProfessionalId = firstServiceProfessional.id
      selectedProfessionalData = {
        id: firstServiceProfessional.id,
        name: firstServiceProfessional.name,
        specialty: firstServiceProfessional.role || firstServiceProfessional.specialty
      }
      console.log('✅ Multi-professional booking detected. Using first professional as primary:', selectedProfessionalData.name)

      // Normalize linked professional fields onto each service for createAppointment
      bookingData.services.forEach((service) => {
        const pro =
          service.professional ||
          service.selectedProfessional ||
          service.assignedProfessional ||
          null
        if (pro?.id && pro.id !== 'any') {
          service.professional = pro
          service.selectedProfessional = pro
          service.professional_id = pro.id
        }
      })
    } else if (bookingData.specialist?.id && bookingData.specialist.id !== 'any') {
      // Single specific professional selected
      selectedProfessionalId = bookingData.specialist.id
      selectedProfessionalData = {
        id: bookingData.specialist.id,
        name: bookingData.specialist.name,
        specialty: bookingData.specialist.specialty || bookingData.specialist.role
      }
      console.log('✅ Single professional selected:', selectedProfessionalData.name)
    } else {
      // "Any specialist" selected - need to find best available
      selectedProfessionalId = null
      selectedProfessionalData = null
      console.log('⚠️ "Any Specialist" selected - will find best available')
    }

    // Auto-assign when every service still needs a real professional ("Any" flow)
    let perServiceProfessionals = []
    let usedProfessionalIds = new Set()
    const needsAutoAssign =
      (bookingData.services || []).some(
        (s) => !s.professional?.id || s.professional?.id === 'any'
      ) &&
      (bookingData.specialist?.id === 'any' ||
        servicesWithProfessionals.length === 0 ||
        (bookingData.services || []).some((s) => s.professional?.id === 'any'))

    if (needsAutoAssign) {
      const parseTimeToMinutesLocal = (timeString) => {
        if (!timeString) return null
        const parts = String(timeString).split(':')
        const hh = parseInt(parts[0], 10)
        const mm = parseInt(parts[1] || '0', 10)
        if (Number.isNaN(hh) || Number.isNaN(mm)) return null
        return hh * 60 + mm
      }

      const minutesToTimeStringLocal = (minutes) => {
        const h = Math.floor(minutes / 60) % 24
        const m = minutes % 60
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`
      }

      const toTime24 = (timeVal) => {
        let timeSlot = timeVal
        if (timeSlot && typeof timeSlot === 'object') {
          timeSlot = timeSlot.time || timeSlot.slotStart || timeSlot.slot || timeSlot.start
        }
        if (!timeSlot) return null
        const converted = convertTo24Hour(timeSlot)
        if (converted) return converted.length === 5 ? `${converted}:00` : converted
        return null
      }

      // Group by day so multi-day offers reset the clock each day
      const servicesByDay = new Map()
      ;(bookingData.services || []).forEach((service, index) => {
        const dayNum = Number(service.day_number) || 1
        if (!servicesByDay.has(dayNum)) servicesByDay.set(dayNum, [])
        servicesByDay.get(dayNum).push({ service, index })
      })

      for (const [dayNum, items] of servicesByDay.entries()) {
        // Reset per day — a pro busy on Day 1 may be the only free option on Day 2
        usedProfessionalIds = new Set()
        const dayIdx = dayNum - 1
        const daySel = isMultiDay ? bookingData.daySelections?.[dayIdx] : null
        const availabilityDate = isMultiDay
          ? (daySel?.date || bookingData.date)
          : bookingData.date
        const dayStartTime24 =
          toTime24(daySel?.time) ||
          toTime24(bookingData.time) ||
          time24
        let currentStartMinutes = parseTimeToMinutesLocal(dayStartTime24)
        if (currentStartMinutes == null) {
          setAlert({
            show: true,
            type: 'error',
            title: 'Invalid Time',
            message: 'Could not determine the start time for this booking. Please go back and select a time.',
          })
          return
        }

        for (const { service, index } of items) {
          if (service.professional?.id && service.professional.id !== 'any') {
            perServiceProfessionals[index] = service.professional
            usedProfessionalIds.add(String(service.professional.id))
            const svcDurationKeep =
              service.duration_minutes ||
              (service.duration ? parseInt((service.duration || '0 min').replace(/\D/g, '')) || 60 : 60)
            currentStartMinutes += svcDurationKeep
            continue
          }

          const serviceCategoryId = service.category_id || service.category?.id || null
          let serviceCategoryName =
            service.categoryName ||
            service.category?.name ||
            service.category_name ||
            service.group ||
            null
          if (serviceCategoryName && String(serviceCategoryName).toLowerCase() === 'featured') {
            serviceCategoryName = null
          }
          if (!serviceCategoryName && serviceCategoryId && categories?.length) {
            const cat = categories.find((c) => String(c.id) === String(serviceCategoryId))
            if (cat?.name) serviceCategoryName = cat.name
          }

          let relevantProfessionals = []
          if (serviceCategoryId && service.id) {
            relevantProfessionals = filterProfessionalsForService(
              (specialists || []).filter((s) => s?.id && s.id !== 'any'),
              serviceCategoryId,
              service.id
            )
          }

          if (relevantProfessionals.length === 0) {
            relevantProfessionals = (specialists || []).filter((specialist) => {
              if (!specialist || specialist.id === 'any') return false
              if (!specialist.specializations?.length) return false
              return specialist.specializations.some((spec) => {
                if (typeof spec === 'string') {
                  const specLower = spec.toLowerCase()
                  return (
                    (serviceCategoryName && serviceCategoryName.toLowerCase() === specLower) ||
                    (serviceCategoryId && String(serviceCategoryId).toLowerCase() === specLower)
                  )
                }
                if (typeof spec === 'object' && spec !== null) {
                  const specName = spec.name || spec.category_name
                  const specId = spec.id || spec.category_id
                  return (
                    (specName &&
                      serviceCategoryName &&
                      serviceCategoryName.toLowerCase() === specName.toLowerCase()) ||
                    (specId && serviceCategoryId && String(serviceCategoryId) === String(specId))
                  )
                }
                return false
              })
            })
          }

          if (relevantProfessionals.length === 0) {
            relevantProfessionals = (specialists || []).filter((s) => s?.id && s.id !== 'any')
          }

          if (relevantProfessionals.length === 0) {
            setAlert({
              show: true,
              type: 'error',
              title: 'No Specialist Found',
              message: `No specialist is configured for "${service.name}". Please select a specific professional for this service.`,
            })
            return
          }

          const allRelevantIds = relevantProfessionals.map((prof) => prof.id)
          let preferredIds = allRelevantIds.filter((id) => !usedProfessionalIds.has(String(id)))
          if (preferredIds.length === 0) preferredIds = allRelevantIds

          const serviceDurationMinutes =
            service.duration_minutes ||
            (service.duration ? parseInt((service.duration || '0 min').replace(/\D/g, '')) || 60 : 60)
          const scheduledStart = service.scheduled_start_time || service.scheduledStartTime
          const serviceStartTime24 = scheduledStart
            ? (String(scheduledStart).length === 5 ? `${scheduledStart}:00` : String(scheduledStart))
            : minutesToTimeStringLocal(currentStartMinutes)
          const serviceId = service.id || service.service_id

          let bestProfessionalResult = await findBestAvailableProfessional(
            preferredIds,
            availabilityDate,
            serviceStartTime24,
            serviceDurationMinutes,
            serviceId,
            serviceCategoryId
          )

          // If "prefer unused" left only busy pros, retry the full eligible pool
          if (!bestProfessionalResult.success && preferredIds !== allRelevantIds) {
            bestProfessionalResult = await findBestAvailableProfessional(
              allRelevantIds,
              availabilityDate,
              serviceStartTime24,
              serviceDurationMinutes,
              serviceId,
              serviceCategoryId
            )
          }

          let svcProfessional = null
          if (bestProfessionalResult.success && bestProfessionalResult.data) {
            svcProfessional = specialists.find(
              (spec) => String(spec.id) === String(bestProfessionalResult.data.professionalId)
            )
          }

          if (!svcProfessional) {
            setAlert({
              show: true,
              type: 'error',
              title: 'No Available Specialist',
              message:
                bestProfessionalResult.error ||
                `No professionals are free for "${service.name}" at the selected time. Please choose another time.`,
            })
            return
          }

          const assignedPro = {
            id: svcProfessional.id,
            name: svcProfessional.name,
            specialty: svcProfessional.role || svcProfessional.specialty,
          }
          perServiceProfessionals[index] = assignedPro
          usedProfessionalIds.add(String(assignedPro.id))
          if (!scheduledStart) {
            currentStartMinutes += serviceDurationMinutes
          }
        }
      }

      // Determine a primary professional for the parent appointment:
      // use the first successfully assigned per-service professional.
      const firstAssigned = perServiceProfessionals.find((p) => p && p.id)
      if (firstAssigned) {
        selectedProfessionalId = firstAssigned.id
        selectedProfessionalData = {
          id: firstAssigned.id,
          name: firstAssigned.name,
          specialty: firstAssigned.specialty,
        }
      }

      // Write assigned pros onto services for createAppointment
      bookingData.services = (bookingData.services || []).map((service, index) => {
        const assigned = perServiceProfessionals[index]
        if (!assigned) return service
        return {
          ...service,
          professional: assigned,
          selectedProfessional: assigned,
          professional_id: assigned.id,
        }
      })
    }

    // Validate that we have a professional assigned
    if (!selectedProfessionalId) {
      console.error('❌ No professional assigned. Cannot create appointment.')
      setAlert({
        show: true,
        type: 'error',
        title: 'Missing Professional',
        message: 'No professional has been assigned to this booking. Please select a professional or try again.'
      })
      return
    }

    // Campaign demo + card: skip Stripe for single visits only.
    // Package / multi-day fall through so each day is created (and old days closed on reschedule).
    const isDemoPackageOrMulti =
      Boolean(rescheduleGroupBookingId && bookingData.deal?.total_days > 1) ||
      Boolean(bookingData.deal?.total_days > 1) ||
      Boolean((bookingData.daySelections || []).length > 1) ||
      Boolean(isMultiDay)
    if (bookingData.paymentMethod === 'card' && isDemoMode() && !isDemoPackageOrMulti) {
      const demoUserId = user?.id || DEMO_USER_ID
      const visitMeta = bookingData.visitReschedule
      const appointmentData = {
        userId: demoUserId,
        profileId: profile?.id || DEMO_USER_ID,
        professionalId: selectedProfessionalId,
        salonId: resolvedSalonId,
        appointmentDate: bookingData.date,
        startTime: time24,
        durationMinutes: totalDuration,
        services: bookingData.services.map((service, index) => {
          const perServicePro = perServiceProfessionals[index]
          const finalProfessional = perServicePro || service.professional || { id: selectedProfessionalId, name: selectedProfessionalData?.name }
          return {
            id: service.id,
            name: service.name,
            price: service.price,
            duration: service.duration,
            duration_minutes: parseServiceDurationMinutes(service),
            category_id: service.category_id,
            professional: finalProfessional,
            professional_id: finalProfessional.id || service.professional_id || selectedProfessionalId,
            scheduled_start_time: service.scheduled_start_time || null,
            scheduled_end_time: service.scheduled_end_time || null,
            scheduled_date: service.scheduled_date || null,
            day_number: service.day_number || 1,
          }
        }),
        professionalData: {
          primary: selectedProfessionalData || null,
          professionals: bookingData.services
            .map((service, index) => perServiceProfessionals[index] || service.professional || { id: selectedProfessionalId, name: selectedProfessionalData?.name })
            .filter(prof => prof && prof.id && prof.id !== 'any'),
          professionalIds: [],
          original: bookingData.specialist?.id !== 'any' ? bookingData.specialist : null
        },
        totalAmount: totalAmount,
        paymentMethod: 'card',
        paymentStatus: 'paid',
        status: 'confirmed',
        notes: '[DEMO — fake card payment, not saved to database]',
        offerId: bookingData.deal?.isDurationSplit ? null : bookingData.deal?.id || null,
        promoCode: bookingData.promoCode || (bookingData.deal ? null : bookingData.discountCode) || null,
      }
      appointmentData.professionalData.professionalIds = [
        ...new Set(appointmentData.professionalData.professionals.map(p => p.id).filter(Boolean))
      ]

      // Match production reschedule: replace old appointment instead of stacking a second one
      if (visitMeta?.active && visitMeta?.sourceId) {
        const oldNotes = String(
          visitMeta.sourceBooking?.notes ||
            visitMeta.sourceBooking?.originalData?.notes ||
            '',
        )
        const countMatch = oldNotes.match(/\[RESCHEDULE_COUNT:(\d+)\]/)
        const nextCount = (countMatch?.[1] ? parseInt(countMatch[1], 10) : 0) + 1
        const existingFeeTags = oldNotes.match(/\[RESCHEDULE_FEE_PAID:[^\]]+\]/g) || []
        appointmentData.paymentMethod =
          visitMeta.paymentMethod || appointmentData.paymentMethod
        appointmentData.paymentStatus =
          visitMeta.paymentStatus || appointmentData.paymentStatus
        appointmentData.excludeAppointmentId = visitMeta.sourceId
        appointmentData.groupBookingId = visitMeta.groupBookingId || undefined
        appointmentData.offerId =
          visitMeta.offerId || appointmentData.offerId || undefined
        appointmentData.totalAmount =
          Number(visitMeta.sourceBooking?.totalAmount ?? visitMeta.sourceBooking?.total_amount) >= 0
            ? Number(visitMeta.sourceBooking.totalAmount ?? visitMeta.sourceBooking.total_amount)
            : appointmentData.totalAmount
        appointmentData.notes = [
          `[RESCHEDULED_FROM:${visitMeta.sourceId}]`,
          `[RESCHEDULE_COUNT:${Number.isFinite(nextCount) ? nextCount : 1}]`,
          ...existingFeeTags,
          '[DEMO — fake card payment, not saved to database]',
        ]
          .filter(Boolean)
          .join('\n')
      }

      const result = await createAppointment(appointmentData)
      if (!result.success) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Demo Booking Failed',
          message: result.error || 'Could not create demo booking'
        })
        return
      }

      // Safety net if create path did not close the old visit
      if (visitMeta?.active && visitMeta?.sourceId) {
        try {
          await closeAppointmentForReschedule(visitMeta.sourceId, result?.data?.id || null)
        } catch (_) { /* ignore */ }
      }

      setShowTeamBooking(false)
      setShowServiceBooking(false)
      clearPendingBookingDraft()
      clearStickyBookingCart()
      setAlert({
        show: true,
        type: 'success',
        title: visitMeta?.active ? 'Demo appointment rescheduled' : 'Demo booking confirmed',
        message: visitMeta?.active
          ? 'Old slot closed. New time saved in local demo storage only.'
          : 'Payment was simulated. Saved in local demo storage only — exit demo to clear it.',
      })
      // Refresh local demo bookings list used for conflict checks
      try {
        const demoResult = await getUserAppointments(demoUserId, { upcomingOnly: false })
        if (demoResult.success) {
          const localBookings = (demoResult.data || []).map(apt => convertAppointmentToBooking(apt)).filter(Boolean)
          setBookings(localBookings)
        }
      } catch (_) { /* ignore */ }
      return
    }

    // Package reschedule: keep original payment, replace each day in place (do not re-charge full package)
    if (rescheduleGroupBookingId && bookingData.deal?.total_days > 1) {
      const fromConflicts = (allBookingsForConflicts || []).filter(
        (b) => getGroupBookingId(b) === rescheduleGroupBookingId
      )
      // Fallback when local bookings list is stale — original package days from reschedule open
      const fromMeta = [
        ...(Array.isArray(bookingData.packageReschedule?.originalDays)
          ? bookingData.packageReschedule.originalDays
          : []),
        ...(Array.isArray(bookingData.rescheduleGroupAppointments)
          ? bookingData.rescheduleGroupAppointments
          : []),
      ]
      const byId = new Map()
      ;[...fromConflicts, ...fromMeta].forEach((row) => {
        const id = row?.id != null ? String(row.id) : ''
        if (id && !byId.has(id)) byId.set(id, row)
      })
      // One active visit per day — ignore cancelled leftovers from prior reschedules
      const oldSiblings = pickActivePackageDayVisits(Array.from(byId.values()))
      const oldPrimary = getDealPrimaryBooking(oldSiblings) || oldSiblings[0] || null
      const preservedMethod =
        oldPrimary?.payment_method ||
        oldPrimary?.paymentMethod ||
        bookingData.packageReschedule?.paymentMethod ||
        bookingData.paymentMethod ||
        'cash'
      const preservedStatus =
        oldPrimary?.payment_status ||
        oldPrimary?.paymentStatus ||
        bookingData.packageReschedule?.paymentStatus ||
        'unpaid'
      const wasPaid = String(preservedStatus).toLowerCase() === 'paid'
      const preservedIntent =
        oldPrimary?.payment_intent_id || oldPrimary?.paymentIntentId || null

      // Pay reschedule fee AFTER dates are chosen (not before)
      const pkgMeta = bookingData.packageReschedule
      const feeAmount = Number(pkgMeta?.feeAmount) || 0
      const isCardPaidPackage =
        String(preservedMethod).toLowerCase() === 'card' && wasPaid
      if (
        !options?.packageFeeHandled &&
        pkgMeta?.active &&
        isCardPaidPackage &&
        feeAmount > 0 &&
        !pkgMeta.feeCharged &&
        !isDemoMode()
      ) {
        if (typeof setPendingRescheduleCompletion === 'function') {
          setPendingRescheduleCompletion({ type: 'package' })
        }
        if (pendingRescheduleCompletionRef) {
          pendingRescheduleCompletionRef.current = { type: 'package' }
        }
        setPaymentMode('reschedule_fee')
        setRescheduleFeeContext({
          amountUSD: feeAmount,
          feePercentage: pkgMeta.feePercentage,
          appointmentId: oldPrimary?.id || rescheduleGroupBookingId,
          userId: user?.id || null,
        })
        setRescheduleAfterFeeBooking(oldPrimary || { id: rescheduleGroupBookingId })
        setShowPaymentModal(true)
        return
      }

      const mappedServices = bookingData.services.map((service, index) => {
        const perServicePro = perServiceProfessionals[index]
        const finalProfessional =
          perServicePro ||
          service.professional ||
          { id: selectedProfessionalId, name: selectedProfessionalData?.name }
        return {
          id: service.id,
          name: service.name,
          price: service.price,
          duration: service.duration,
          duration_minutes: parseServiceDurationMinutes(service),
          category_id: service.category_id,
          professional: finalProfessional,
          professional_id:
            finalProfessional.id || service.professional_id || selectedProfessionalId,
          day_number: service.day_number || 1,
        }
      })

      const days = Number(bookingData.deal.total_days) || 0
      const selections = bookingData.daySelections || []
      const allDaysReady =
        days > 0 &&
        Array.from({ length: days }).every((_, i) => selections[i]?.date && selections[i]?.time)
      if (!allDaysReady || mappedServices.length === 0) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Invalid Booking Data',
          message: 'Please select a date and time for every package day before confirming.',
        })
        return
      }

      // Map each package day → old visit id so create is a replace (carry payment; skip PI amount check).
      // Cash = free; card free window = free; card + policy = fee already handled above.
      const sortedOldSiblings = [...oldSiblings].sort((a, b) => {
        const da = extractBookingDayNumber(a) || 99
        const db = extractBookingDayNumber(b) || 99
        if (da !== db) return da - db
        const dateA = String(a.date || a.appointment_date || '')
        const dateB = String(b.date || b.appointment_date || '')
        return dateA.localeCompare(dateB)
      })
      const excludeAppointmentIds = Array.from({ length: days }, (_, i) => {
        const dayNum = i + 1
        const byDay = oldSiblings.find(
          (sib) => Number(extractBookingDayNumber(sib) || sib.day_number) === dayNum,
        )
        const fallback = sortedOldSiblings[i]
        return byDay?.id || fallback?.id || null
      })
      const replacedSourceIds = new Set(excludeAppointmentIds.filter(Boolean).map(String))

      // Card-paid packages must replace Day 1 (carry PI). Without a source id the server
      // treats it as a new charge and fails with "Payment amount does not match".
      if (isCardPaidPackage && !excludeAppointmentIds[0]) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Reschedule Failed',
          message:
            'Could not link the original package payment. Please close and try rescheduling again.',
        })
        return
      }

      const originalPaidTotal = Number(
        oldPrimary?.total_amount ?? oldPrimary?.totalAmount ?? NaN,
      )
      // Keep original package charge for paid card carry — do not re-quote into PI check.
      const carryTotalAmount =
        wasPaid && Number.isFinite(originalPaidTotal) && originalPaidTotal >= 0
          ? originalPaidTotal
          : totalAmount

      const multiDayData = {
        userId: user?.id || (isDemoMode() ? DEMO_USER_ID : null),
        profileId: profile?.id || (isDemoMode() ? DEMO_USER_ID : null),
        salonId: resolvedSalonId,
        daySelections: selections,
        services: mappedServices,
        totalAmount: carryTotalAmount,
        paymentMethod: preservedMethod,
        paymentStatus: wasPaid ? 'paid' : preservedStatus || 'unpaid',
        status: 'confirmed',
        // Stay in the same package group — each day replaces its old visit in place.
        groupBookingId: rescheduleGroupBookingId,
        excludeAppointmentIds,
        notes: (() => {
          const oldNotesSource = String(oldPrimary?.notes || oldSiblings?.[0]?.notes || '')
          const countMatch = oldNotesSource.match(/\[RESCHEDULE_COUNT:(\d+)\]/)
          const nextCount = (countMatch?.[1] ? parseInt(countMatch[1], 10) : 0) + 1
          const feeTagMatch = oldNotesSource.match(/\[RESCHEDULE_FEE_PAID:[^\]]+\]/)
          let feeTag = feeTagMatch?.[0] || ''
          if (!feeTag) {
            try {
              const paidAt =
                sessionStorage.getItem(`reschedule_fee_paid:${rescheduleGroupBookingId}`) ||
                (oldPrimary?.id
                  ? sessionStorage.getItem(`reschedule_fee_paid:${oldPrimary.id}`)
                  : null)
              if (paidAt) feeTag = `[RESCHEDULE_FEE_PAID:${paidAt}:carried]`
            } catch {
              // ignore
            }
          }
          return [
            `[RESCHEDULED_FROM_GROUP:${rescheduleGroupBookingId}]`,
            `[RESCHEDULE_COUNT:${Number.isFinite(nextCount) ? nextCount : 1}]`,
            feeTag,
          ]
            .filter(Boolean)
            .join('\n')
        })(),
        offerId: bookingData.deal?.isDurationSplit ? null : bookingData.deal?.id || null,
        paymentIntentId: wasPaid ? preservedIntent : null,
      }

      const result = await createMultiDayAppointments(multiDayData)
      if (!result.success) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Reschedule Failed',
          message: result.error || 'Failed to reschedule package. Please try again.',
        })
        return
      }

      // Old days with RESCHEDULED_FROM are closed by the server. Only cancel leftovers
      // that were not replaced (same group — never cancel the whole group or new days die).
      const leftovers = oldSiblings.filter((sib) => {
        const id = sib?.id != null ? String(sib.id) : ''
        if (!id || replacedSourceIds.has(id)) return false
        const st = String(sib.status || '').toLowerCase()
        return !['cancelled', 'completed', 'no_show', 'no-show'].includes(st)
      })
      for (const left of leftovers) {
        try {
          await cancelAppointment(left.id, {
            applyPolicy: false,
            reason: 'rescheduled',
          })
        } catch (leftErr) {
          console.warn('⚠️ Failed to cancel leftover package day after reschedule:', leftErr)
        }
      }
      setRescheduleGroupBookingId(null)
      setPendingPackageReschedule(null)

      if (user && isWebCustomer) {
        const appointmentsResult = await getUserAppointments(user.id, { upcomingOnly: false })
        if (appointmentsResult.success) {
          setAppointments(appointmentsResult.data || [])
        }
      }

      setShowTeamBooking(false)
      setShowServiceBooking(false)
      clearPendingBookingDraft()
      clearPackageProfessionalDraft(bookingData?.deal?.id)
      setBookingData({
        specialist: null,
        services: [],
        date: '',
        time: null,
        paymentMethod: 'card',
        discountCode: '',
        discount: 0,
        deal: null,
        daySelections: [],
        packageReschedule: null,
        schedulingMode: 'continuous',
        serviceTimeSelections: {},
      })
      clearStickyBookingCart()

      const cashPkgFee = !isCardPaidPackage && feeAmount > 0 ? feeAmount : 0
      let packageSuccessMessage = wasPaid
        ? 'Your package dates were updated. Your original payment was kept.'
        : 'Your package dates were updated successfully.'
      if (cashPkgFee > 0) {
        packageSuccessMessage += ` A reschedule fee was added to your outstanding dues. Pay from Appointments or at the salon.`
        try {
          notifyOutstandingFeesChanged()
        } catch {
          /* ignore */
        }
      }

      setAlert({
        show: true,
        type: 'success',
        title: 'Package Rescheduled',
        message: packageSuccessMessage,
      })
      return
    }

    // Visit reschedule replaces the old appointment — never re-charge full amount here.
    // (Reschedule fee, if any, is handled separately like single BookingModal reschedule.)
    const skipCardCheckoutForVisitReschedule = Boolean(bookingData.visitReschedule?.active)

    // Check if payment method is card - if so, show payment modal first
    // Demo: never open Stripe — create as paid locally below
    if (
      bookingData.paymentMethod === 'card' &&
      !skipCardCheckoutForVisitReschedule &&
      !isDemoMode()
    ) {
      const mappedServices = bookingData.services.map((service, index) => {
        const perServicePro = perServiceProfessionals[index]
        const finalProfessional = perServicePro || service.professional || { id: selectedProfessionalId, name: selectedProfessionalData?.name }
        return {
          id: service.id,
          name: service.name,
          price: service.price,
          duration: service.duration,
          duration_minutes: parseServiceDurationMinutes(service),
          category_id: service.category_id,
          professional: finalProfessional,
          professional_id: finalProfessional.id || service.professional_id || selectedProfessionalId,
          day_number: service.day_number || 1,
          scheduled_start_time: service.scheduled_start_time || null,
          scheduled_end_time: service.scheduled_end_time || null,
          scheduled_date: service.scheduled_date || null,
        }
      })

      const serviceProfessionals = mappedServices
        .map((service) => service.professional)
        .filter(prof => prof && prof.id && prof.id !== 'any')
      const professionalIds = [...new Set(serviceProfessionals.map(prof => prof.id).filter(Boolean))]
      const professionalData = {
        primary: selectedProfessionalData || null,
        professionals: serviceProfessionals,
        professionalIds,
        original: bookingData.specialist?.id !== 'any' ? bookingData.specialist : null
      }

      if (isMultiDay) {
        const days = Number(bookingData.deal?.total_days || bookingData.daySelections?.length) || 0
        const selections = bookingData.daySelections || []
        const allDaysReady = days > 0 && Array.from({ length: days }).every((_, i) => selections[i]?.date && selections[i]?.time)
        if (!allDaysReady || mappedServices.length === 0) {
          setAlert({
            show: true,
            type: 'error',
            title: 'Invalid Booking Data',
            message: 'Please select a date and time for every package day before paying.',
          })
          return
        }

        const pendingMultiDay = {
          isMultiDay: true,
          userId: user.id,
          profileId: profile?.id || null,
          salonId: resolvedSalonId,
          daySelections: selections,
          services: mappedServices,
        totalAmount: totalAmount, // client validation only — backend requotes
        _serverQuote: serverQuote,
        paymentMethod: 'card',
        paymentStatus: 'unpaid',
        status: 'pending',
        notes: null,
        offerId: bookingData.deal?.isDurationSplit ? null : (bookingData.deal?.id || null),
        promoCode: bookingData.promoCode || (bookingData.deal ? null : bookingData.discountCode) || null,
        appointmentDate: selections[0]?.date,
        startTime: time24,
        professionalData,
      }

        const holdResult = await createPaymentHoldFromPending(pendingMultiDay)
        if (!holdResult.success) {
          const errMsg = String(holdResult.error || '')
          const errLower = errMsg.toLowerCase()
          const slotTaken =
            errLower.includes('no longer available') ||
            errLower.includes('duplicate key') ||
            errLower.includes('already booked')
          const isUserConflict =
            errLower.includes('already have an appointment') ||
            errLower.includes('already have a booking') ||
            errLower.includes('overlapping')
          const preferServerMessage =
            /(?:is|are) no longer available at the selected time/i.test(errMsg) ||
            /professional is already booked/i.test(errMsg) ||
            isUserConflict

          const finalMessage = isUserConflict
            ? await resolveConflictErrorMessage(errMsg, pendingMultiDay)
            : slotTaken
              ? (preferServerMessage
                  ? errMsg
                  : 'This time slot is no longer available. Another user has already booked this time. Please select a different time slot.')
              : (holdResult.error || 'Could not reserve this time slot. Please try again.')

          setAlert({
            show: true,
            type: 'warning',
            title: isUserConflict
              ? 'Existing Appointment'
              : slotTaken
                ? 'Time Slot Unavailable'
                : 'Unable to proceed',
            message: finalMessage,
          })
          return
        }

        setPendingAppointmentData({
          ...pendingMultiDay,
          paymentHold: holdResult.hold,
          favoriteAfterConfirm: !!bookingData.favoriteAfterConfirm,
        })
        setPaymentMode('booking')
        setRescheduleFeeContext(null)
        setShowPaymentModal(true)
        return
      }

      const appointmentDataForPayment = {
        userId: user.id,
        profileId: profile?.id || null,
        professionalId: selectedProfessionalId,
        salonId: resolvedSalonId,
        appointmentDate: bookingData.date,
        startTime: time24,
        durationMinutes: totalDuration,
        services: mappedServices,
        professionalData,
        totalAmount: totalAmount, // client validation only — backend requotes
        _serverQuote: serverQuote,
        paymentMethod: 'card',
        paymentStatus: 'unpaid',
        status: 'pending',
        notes: null,
        offerId: bookingData.deal?.isDurationSplit ? null : bookingData.deal?.id || null,
        promoCode: bookingData.promoCode || (bookingData.deal ? null : bookingData.discountCode) || null,
      }

      if (!appointmentDataForPayment.appointmentDate || !appointmentDataForPayment.startTime || 
          !appointmentDataForPayment.services || appointmentDataForPayment.services.length === 0) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Invalid Booking Data',
          message: 'Missing required booking information. Please try booking again.',
        })
        return
      }

      const holdResult = await createPaymentHoldFromPending(appointmentDataForPayment)
      if (!holdResult.success) {
        const errMsg = String(holdResult.error || '')
        const errLower = errMsg.toLowerCase()
        const slotTaken =
          errLower.includes('no longer available') ||
          errLower.includes('duplicate key') ||
          errLower.includes('already booked')
        const isUserConflict =
          errLower.includes('already have an appointment') ||
          errLower.includes('already have a booking') ||
          errLower.includes('overlapping')
        const preferServerMessage =
          /(?:is|are) no longer available at the selected time/i.test(errMsg) ||
          /professional is already booked/i.test(errMsg) ||
          isUserConflict

        const finalMessage = isUserConflict
          ? await resolveConflictErrorMessage(errMsg, appointmentDataForPayment)
          : slotTaken
            ? (preferServerMessage
                ? errMsg
                : 'This time slot is no longer available. Another user has already booked this time. Please select a different time slot.')
            : (holdResult.error || 'Could not reserve this time slot. Please try again.')

        setAlert({
          show: true,
          type: 'warning',
          title: isUserConflict
            ? 'Existing Appointment'
            : slotTaken
              ? 'Time Slot Unavailable'
              : 'Unable to proceed',
          message: finalMessage,
        })
        return
      }

      setPendingAppointmentData({
        ...appointmentDataForPayment,
        paymentHold: holdResult.hold,
        favoriteAfterConfirm: !!bookingData.favoriteAfterConfirm,
      })
      setPaymentMode('booking')
      setRescheduleFeeContext(null)
      setShowPaymentModal(true)
      return
    }

    // For cash payments, proceed with normal flow
    // Prepare appointment data for database
    // Include professional assignment for each service (from multi-category booking)
    const appointmentData = {
      userId: user?.id || (isDemoMode() ? DEMO_USER_ID : null),
      profileId: profile?.id || (isDemoMode() ? DEMO_USER_ID : null),
      professionalId: selectedProfessionalId, // Primary professional (first one or "any")
      salonId: resolvedSalonId, // Selected franchise location
      appointmentDate: bookingData.date,
      startTime: time24,
      durationMinutes: totalDuration,
      services: bookingData.services.map((service, index) => {
        const perServicePro = perServiceProfessionals[index]
        const finalProfessional = perServicePro || service.professional || { id: selectedProfessionalId, name: selectedProfessionalData?.name }
        return {
          id: service.id,
          name: service.name,
          price: service.price,
          duration: service.duration,
          duration_minutes: parseServiceDurationMinutes(service),
          category_id: service.category_id,
          professional: finalProfessional,
          professional_id: finalProfessional.id || service.professional_id || selectedProfessionalId,
          scheduled_start_time: service.scheduled_start_time || null,
          scheduled_end_time: service.scheduled_end_time || null,
          scheduled_date: service.scheduled_date || null,
          day_number: service.day_number || 1,
        }
      }),
      // Format professionalData to match mobile app structure: { primary, professionals, professionalIds, original }
      professionalData: (() => {
        const serviceProfessionals = bookingData.services
          .map((service, index) => {
            const perServicePro = perServiceProfessionals[index]
            return perServicePro || service.professional || { id: selectedProfessionalId, name: selectedProfessionalData?.name }
          })
          .filter(prof => prof && prof.id && prof.id !== 'any')
        
        const professionalIds = [...new Set(
          serviceProfessionals.map(prof => prof.id).filter(Boolean)
        )]
        
        return {
          primary: selectedProfessionalData || null,
          professionals: serviceProfessionals,
          professionalIds: professionalIds,
          original: bookingData.specialist?.id !== 'any' ? bookingData.specialist : null
        }
      })(),
      totalAmount: totalAmount,
      paymentMethod: bookingData.paymentMethod || 'cash',
      paymentStatus:
        isDemoMode() && String(bookingData.paymentMethod || '').toLowerCase() === 'card'
          ? 'paid'
          : 'unpaid',
      status: 'confirmed',
      notes: isDemoMode() ? '[DEMO — not saved to database]' : null,
      offerId: bookingData.deal?.isDurationSplit ? null : bookingData.deal?.id || null,
      promoCode: bookingData.promoCode || (bookingData.deal ? null : bookingData.discountCode) || null,
    }

    // Single-visit reschedule (by-service Select Time): replace in place, keep payment + gaps
    const visitMeta = bookingData.visitReschedule
    if (visitMeta?.active && visitMeta?.sourceId) {
      const oldNotes = String(
        visitMeta.sourceBooking?.notes ||
          visitMeta.sourceBooking?.originalData?.notes ||
          '',
      )
      const countMatch = oldNotes.match(/\[RESCHEDULE_COUNT:(\d+)\]/)
      const nextCount = (countMatch?.[1] ? parseInt(countMatch[1], 10) : 0) + 1
      const existingFeeTags = oldNotes.match(/\[RESCHEDULE_FEE_PAID:[^\]]+\]/g) || []
      appointmentData.paymentMethod =
        visitMeta.paymentMethod || appointmentData.paymentMethod
      appointmentData.paymentStatus =
        visitMeta.paymentStatus || appointmentData.paymentStatus
      appointmentData.paymentIntentId = visitMeta.paymentIntentId || null
      appointmentData.excludeAppointmentId = visitMeta.sourceId
      appointmentData.groupBookingId = visitMeta.groupBookingId || undefined
      appointmentData.offerId =
        visitMeta.offerId || appointmentData.offerId || undefined
      appointmentData.totalAmount =
        Number(visitMeta.sourceBooking?.totalAmount ?? visitMeta.sourceBooking?.total_amount) >= 0
          ? Number(visitMeta.sourceBooking.totalAmount ?? visitMeta.sourceBooking.total_amount)
          : appointmentData.totalAmount
      appointmentData.notes = [
        `[RESCHEDULED_FROM:${visitMeta.sourceId}]`,
        `[RESCHEDULE_COUNT:${Number.isFinite(nextCount) ? nextCount : 1}]`,
        ...existingFeeTags,
        isDemoMode() ? '[DEMO — not saved to database]' : '',
      ]
        .filter(Boolean)
        .join('\n')
      // Keep scheduled_* on services (do not strip) — by-service gaps
      appointmentData.stripServiceSchedule = false
      appointmentData.preserveServiceSchedule = true
    }

    let result
    // Guard: long carts must use multi-day create, never one mega appointment.
    // Skip when multi-day is already planned (package days, by-services daySelections,
    // or isMultiDay from unique service dates) — cash was blocked here while card
    // never reached this check. Still run for single-day long carts.
    // Also skip visit reschedule (same-day by-service with gaps is intentional).
    const alreadyMultiDayScheduled =
      Boolean(bookingData.deal?.total_days > 1) ||
      Boolean(bookingData.daySelections?.length > 1) ||
      Boolean(isMultiDay)
    const overflowGuard =
      !alreadyMultiDayScheduled && !bookingData.visitReschedule?.active
        ? evaluateDurationOverflow(
            bookingData.services,
            selectedSalon?.business_hours || salon?.businessHours || salon?.business_hours || null,
            {
              date:
                bookingData.date ||
                bookingData.daySelections?.[0]?.date ||
                null,
            }
          )
        : null
    if (overflowGuard?.needed) {
      setAlert({
        show: true,
        type: 'warning',
        title: 'Book across multiple days',
        message:
          overflowGuard.message +
          '\n\nGo back and continue with the multi-day schedule so each day is saved separately.',
      })
      return
    }

    if (bookingData.deal?.total_days > 1 || (bookingData.daySelections?.length > 1)) {
      const multiDayData = {
        userId: user?.id || (isDemoMode() ? DEMO_USER_ID : null),
        profileId: profile?.id || (isDemoMode() ? DEMO_USER_ID : null),
        salonId: resolvedSalonId,
        daySelections: bookingData.daySelections,
        services: bookingData.services.map((service, index) => {
          const perServicePro = perServiceProfessionals[index]
          const finalProfessional = perServicePro || service.professional || { id: selectedProfessionalId, name: selectedProfessionalData?.name }
          return {
            id: service.id,
            name: service.name,
            price: service.price,
            duration: service.duration,
            duration_minutes: parseServiceDurationMinutes(service),
            category_id: service.category_id,
            professional: finalProfessional,
            professional_id: finalProfessional.id || service.professional_id || selectedProfessionalId,
            day_number: service.day_number || 1,
            scheduled_start_time: service.scheduled_start_time || null,
            scheduled_end_time: service.scheduled_end_time || null,
            scheduled_date: service.scheduled_date || null,
          }
        }),
        totalAmount: totalAmount,
        paymentMethod: bookingData.paymentMethod || 'cash',
        paymentStatus:
          isDemoMode() && String(bookingData.paymentMethod || '').toLowerCase() === 'card'
            ? 'paid'
            : 'unpaid',
        status: 'confirmed',
        notes: isDemoMode() ? '[DEMO — multi-day, not saved to database]' : null,
        offerId: bookingData.deal?.isDurationSplit ? null : (bookingData.deal?.id || null),
        promoCode: bookingData.promoCode || (bookingData.deal ? null : bookingData.discountCode) || null,
      }

      if (bookingData.deal?.isDurationSplit && !isDemoMode()) {
        const previewDays = (bookingData.daySelections || [])
          .map((sel, idx) => ({
            dayNumber: idx + 1,
            date: sel?.date || '',
          }))
          .filter((d) => Boolean(d.date))

        const previewServices = (bookingData.services || []).map((s) => ({
          serviceId: String(s.id),
          dayNumber: Number(s.day_number) || 1,
          durationMinutes: parseServiceDurationMinutes(s),
        }))

        if (previewDays.length > 0) {
          const preview = await previewDurationSplit({
            salonId: resolvedSalonId,
            offerId: null,
            days: previewDays,
            services: previewServices,
          })

          if (!preview.ok) {
            setIsConfirming(false)
            setAlert({
              show: true,
              type: 'warning',
              title: 'Exceeds salon hours',
              message:
                preview.message ||
                'One or more days exceed salon business hours. Please adjust your day schedule.',
            })
            return
          }
        }
      }

      console.log('📅 Creating multi-day appointments:', multiDayData)
      result = await createMultiDayAppointments(multiDayData)
    } else {
      console.log(isDemoMode() ? '🎭 DEMO MODE — creating local appointment:' : '📅 Creating appointment in database:', appointmentData)
      result = await createAppointment(appointmentData)
    }

    if (!result.success) {
      // Use a warning instead of an error to avoid noisy red console logs
      console.warn('⚠️ Failed to create appointment:', result.error)

      const errorMessage =
        typeof result.error === 'string'
          ? result.error
          : result.error?.message || ''
      const errorLower = errorMessage.toLowerCase()

      if (isOutstandingFeesBlockError(result.error) || isOutstandingFeesBlockError({ message: errorMessage, details: result.errorDetails, code: result.errorCode })) {
        const { data: dues } = await fetchOutstandingFeesSummary({ force: true })
        setAlert({
          show: true,
          type: 'confirm',
          title: 'Outstanding fees',
          message:
            errorMessage ||
            'You have outstanding cancel and reschedule fees. Pay dues to unlock new bookings.',
          onConfirm: () => {
            setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
            openOutstandingFeesPayment(dues)
          },
          confirmText: 'Pay dues',
          cancelText: 'Not now',
          onCancel: () =>
            setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }),
        })
        return
      }
      
      // Check for different types of conflicts
      const isUserConflict =
        errorLower.includes('already have a booking') ||
        errorLower.includes('already have an appointment')
      
      const isSlotUnavailable =
        errorLower.includes('time slot is no longer available') ||
        errorLower.includes('no longer available') ||
        errorLower.includes('already booked') ||
        errorLower.includes('duplicate key value violates unique constraint') ||
        errorLower.includes('idx_appointment_segments_unique_exact_slot') ||
        errorLower.includes('idx_appointment_segments_exact_slot_unique') ||
        errorLower.includes('prevent_overlapping_appointments') ||
        result.error?.code === '23505' ||
        result.errorCode === '23505'

      if (isSlotUnavailable) {
        const preferServerMessage =
          /(?:is|are) no longer available at the selected time/i.test(errorMessage) ||
          /professional is already booked/i.test(errorMessage)

        setAlert({
          show: true,
          type: 'warning',
          title: 'Time Slot Unavailable',
          message: preferServerMessage
            ? errorMessage
            : 'This time slot is no longer available. Another user has already booked this time. Please select a different time slot.'
        })
      } else if (isUserConflict) {
        const finalConflictMsg = await resolveConflictErrorMessage(errorMessage, isMultiDay ? multiDayData : appointmentData)
        setAlert({
          show: true,
          type: 'warning',
          title: 'Existing Appointment',
          message: finalConflictMsg,
        })
      } else if (errorLower.includes('exceed') || errorLower.includes('closed') || errorLower.includes('salon open hours')) {
        setAlert({
          show: true,
          type: 'warning',
          title: 'Salon Hours Limit',
          message: errorMessage || 'Selected services exceed salon hours on that day.',
        })
      } else {
        setAlert({
          show: true,
          type: 'error',
          title: 'Booking Failed',
          message: result.error || 'Failed to create appointment. Please try again.'
        })
      }
      return
    }

    console.log('✅ Appointment created successfully:', result.data.id)

    const wasCashPackageReschedule = Boolean(rescheduleGroupBookingId)

    // Single-visit reschedule: close the replaced appointment (keep siblings if any)
    // Demo: demoAddAppointment also closes via exclude/RESCHEDULED_FROM; this is a safety net.
    if (visitMeta?.active && visitMeta?.sourceId) {
      try {
        const closeResult = await closeAppointmentForReschedule(
          visitMeta.sourceId,
          result?.data?.id || null,
        )
        if (!closeResult.success) {
          console.warn(
            '⚠️ New visit created but failed to close old appointment:',
            closeResult.error,
          )
        }
      } catch (closeErr) {
        console.warn('⚠️ Exception closing old appointment after visit reschedule:', closeErr)
      }
    }

    // Legacy package reschedule only: cancel old group when new group id is different
    if (rescheduleGroupBookingId) {
      const newGroupId =
        result.groupBookingId ||
        result.data?.group_booking_id ||
        result.data?.groupBookingId ||
        null
      if (newGroupId && String(newGroupId) !== String(rescheduleGroupBookingId)) {
        try {
          const cancelOld = await cancelAppointmentsByGroupBookingId(rescheduleGroupBookingId, {
            applyPolicy: false,
            reason: 'rescheduled',
          })
          if (!cancelOld.success) {
            console.warn('⚠️ New package booked but failed to cancel old package days:', cancelOld.error)
          } else {
            console.log('✅ Old package group cancelled after reschedule:', cancelOld.cancelledIds)
          }
        } catch (oldCancelError) {
          console.warn('⚠️ Exception cancelling old package after reschedule:', oldCancelError)
        }
      }
      setRescheduleGroupBookingId(null)
    }

    // Send notification for appointment booking (demo notifications stay local)
    if (user?.id) {
    try {
      const servicesList = bookingData.services.map(s => s.name).join(', ')
      const professionalName = selectedProfessionalData?.name || 'your specialist'
      await sendNotification(
        user.id,
        'Appointment Confirmed',
        `Your appointment for ${servicesList} with ${professionalName} on ${bookingData.date} at ${bookingData.time?.slot || bookingData.time} has been confirmed.`,
        NOTIFICATION_TYPES.APPOINTMENT_BOOKED,
        result.data.id
      )
    } catch (notifError) {
      console.warn('⚠️ Failed to send notification:', notifError)
      // Don't fail the booking if notification fails
    }
    } else if (isDemoMode()) {
      setAlert({
        show: true,
        type: 'success',
        title: 'Demo booking confirmed',
        message: 'Saved in local demo storage only — exit demo to clear it.'
      })
    }

    // Refresh appointments list
    if (user && isWebCustomer) {
      const appointmentsResult = await getUserAppointments(user.id, { upcomingOnly: true })
      if (appointmentsResult.success) {
        setAppointments(appointmentsResult.data || [])
      }
    }

    // Also add to local bookings for immediate UI update
    if (appointmentData.isMultiDay && result.allData) {
      const newBookings = result.allData.map(dbApt => ({
        ...dbApt,
        services: Array.isArray(dbApt.services) ? dbApt.services : bookingData.services,
        status: 'confirmed',
        createdAt: dbApt.created_at || new Date().toISOString(),
        statusUpdatedAt: dbApt.updated_at || new Date().toISOString(),
        professionalData: appointmentData.professionalData,
        professionalIds: appointmentData.professionalData?.professionalIds || [],
        time: dbApt.start_time || dbApt.appointment_time || bookingData.time
      }))
      setBookings(prev => [...prev, ...newBookings])
    } else {
      const newBooking = {
        id: result.data.id,
        ...bookingData,
        status: 'confirmed',
        createdAt: result.data.created_at,
        statusUpdatedAt: result.data.updated_at,
        professionalData: appointmentData.professionalData,
        professionalIds: appointmentData.professionalData?.professionalIds || []
      }
      setBookings(prev => [...prev, newBooking])
    }

    await favoriteCreatedAppointmentIfRequested(result.data || result.allData?.[0], bookingData)

    // Close modals
    setShowTeamBooking(false)
    setShowServiceBooking(false)
    clearPendingBookingDraft()
    clearPackageProfessionalDraft(bookingData?.deal?.id)
    setBookingData({
      specialist: null,
      services: [],
      date: '',
      time: null,
      paymentMethod: 'card',
      discountCode: '',
      discount: 0,
      deal: null,
      daySelections: [],
      schedulingMode: 'continuous',
      serviceTimeSelections: {},
      packageReschedule: null,
      visitReschedule: null,
      schedulingModeLocked: false,
      rescheduleGroupAppointments: null,
    })

    const wasVisitReschedule = Boolean(visitMeta?.active)
    const createdRows = Array.isArray(result?.allData)
      ? result.allData
      : result?.data
        ? [result.data]
        : []
    const mainRef =
      createdRows.find((r) => r?.main_reference_id || r?.main_booking?.reference_id)
        ?.main_reference_id ||
      createdRows.find((r) => r?.main_booking?.reference_id)?.main_booking?.reference_id ||
      null
    const bookingRefLine = mainRef
      ? ` Booking reference: ${mainRef}.`
      : createdRows[0]?.reference_id
        ? ` Booking reference: ${createdRows[0].reference_id}.`
        : ''

    // Clear Services sticky selection panel (selected services should not persist after a successful booking)
    clearStickyBookingCart()

    // Cash / demo paths confirm here; live card already alerts after Stripe.
    setAlert({
      show: true,
      type: 'success',
      title: wasCashPackageReschedule
        ? 'Package Rescheduled!'
        : wasVisitReschedule
          ? 'Appointment Rescheduled!'
          : isDemoMode()
            ? 'Demo booking confirmed'
            : 'Booking Confirmed!',
      message: wasCashPackageReschedule
        ? `Your package was rescheduled successfully.${bookingRefLine}`
        : wasVisitReschedule
          ? `Your appointment was rescheduled successfully.${bookingRefLine}`
          : isDemoMode()
            ? `Saved in local demo storage only — exit demo to clear it.${bookingRefLine}`
            : `Your appointment is booked. Please pay at the salon.${bookingRefLine}`,
    })
  }

  // Handle payment success - create appointment with paid status
  const handlePaymentSuccess = async (paymentResult) => {
    const pending = pendingAppointmentData
    if (!pending) {
      console.error('❌ No pending appointment data for payment success')
      setAlert({
        show: true,
        type: 'error',
        title: 'Error',
        message: 'Payment succeeded but booking data is missing. Please contact support.',
      })
      return
    }

    try {
      const appointmentData = {
        ...pending,
        paymentMethod: 'card',
        paymentStatus: 'paid',
        status: 'confirmed',
        paymentIntentId: paymentResult.paymentIntentId || null // Store payment intent ID for reference
      }

      console.log('📅 Creating appointment after payment:', {
        ...appointmentData,
        services: appointmentData.services?.length || 0,
        professionalId: appointmentData.professionalId,
        date: appointmentData.appointmentDate,
        time: appointmentData.startTime,
        isMultiDay: !!appointmentData.isMultiDay,
        hasHold: !!pending.paymentHold,
      })

      // Prefer confirming a pre-payment hold (locks the slot before Stripe charge).
      // Fall back to create-after-pay for older pending payloads / reschedule paths.
      const createPaidBooking = (payload) =>
        payload.isMultiDay
          ? createMultiDayAppointments(payload)
          : createAppointment(payload)

      let result = pending.paymentHold
        ? await confirmPaymentHold(
            pending.paymentHold,
            paymentResult.paymentIntentId || null,
            pending.notes || null,
          )
        : await createPaidBooking(appointmentData)
      let retryCount = 0
      const maxRetries = 2

      // Retry logic for transient errors (create-after-pay path only)
      while (!result.success && !pending.paymentHold && retryCount < maxRetries) {
        const errorMsg = result.error?.toLowerCase() || ''
        // Only retry for specific errors (not validation errors)
        if (errorMsg.includes('network') || errorMsg.includes('timeout') || errorMsg.includes('connection')) {
          retryCount++
          console.log(`🔄 Retrying appointment creation (attempt ${retryCount}/${maxRetries})...`)
          await new Promise(resolve => setTimeout(resolve, 400 * retryCount)) // Exponential backoff
          result = await createPaidBooking(appointmentData)
        } else {
          break // Don't retry for validation or business logic errors
        }
      }

      if (!result.success) {
        console.error('❌ Appointment creation failed after payment:', result.error)
        const errorMessage = String(result.error || '')
        const errorLower = errorMessage.toLowerCase()
        const isSlotUnavailable =
          errorLower.includes('time slot is no longer available') ||
          errorLower.includes('duplicate key value violates unique constraint') ||
          errorLower.includes('idx_appointment_segments_exact_slot_unique') ||
          errorLower.includes('idx_appointment_segments_unique_exact_slot') ||
          errorLower.includes('already booked')

        let refunded = false
        const hold = pending?.paymentHold
        const holdId = hold?.primaryId || hold?.holdIds?.[0] || null
        if (holdId) {
          try {
            const { processRefund } = await import('../services/refundService')
            // Cancel+refund once via API; do not also releasePaymentHold on the same id
            const refundResult = await processRefund(holdId, 'requested_by_customer')
            refunded = !!refundResult?.success
            if (!refunded) {
              await releasePaymentHold(hold)
            } else {
              const extraIds = (hold?.holdIds || []).filter((id) => id && id !== holdId)
              for (const id of extraIds) {
                try {
                  await api.cancelAppointment(id, { applyPolicy: true })
                } catch (extraErr) {
                  console.warn('Failed to cancel extra payment hold', id, extraErr)
                }
              }
            }
          } catch (refundErr) {
            console.warn('Automatic refund failed after booking error:', refundErr)
            await releasePaymentHold(hold)
          }
        } else {
          await releasePaymentHold(hold)
        }

        setAlert({
          show: true,
          type: isSlotUnavailable ? 'warning' : 'error',
          title: isSlotUnavailable ? 'Time Slot Unavailable' : 'Booking Failed',
          message: isSlotUnavailable
            ? (refunded
              ? 'This time slot is no longer available. Your payment has been refunded automatically. Please select a different time.'
              : 'This time slot is no longer available. If you were charged, contact support with payment ID: ' + (paymentResult.paymentIntentId || 'N/A') + '.')
            : (refunded
              ? (result.error || 'Payment was taken but booking failed, so a refund was issued.')
              : (result.error || 'Payment succeeded but booking failed. Please contact support with your payment ID: ' + (paymentResult.paymentIntentId || 'N/A') + '.')),
        })
        setShowPaymentModal(false)
        setPendingAppointmentData(null)
        return
      }

      console.log('✅ Appointment created successfully after payment (already paid):', result.data.id)

      await favoriteCreatedAppointmentIfRequested(result.data || result.allData?.[0], pending)

      // Package reschedule legacy: only cancel old group when the new booking is a different group.
      // Same-group replace (current path) must not cancel the whole group or new days are removed.
      const wasPackageReschedule = !!rescheduleGroupBookingId
      if (rescheduleGroupBookingId) {
        const newGroupId =
          result.groupBookingId ||
          result.data?.group_booking_id ||
          result.data?.groupBookingId ||
          null
        if (newGroupId && String(newGroupId) !== String(rescheduleGroupBookingId)) {
          try {
            const cancelOld = await cancelAppointmentsByGroupBookingId(rescheduleGroupBookingId, {
              applyPolicy: false,
              reason: 'rescheduled',
            })
            if (!cancelOld.success) {
              console.warn('⚠️ New package booked but failed to cancel old package days:', cancelOld.error)
            } else {
              console.log('✅ Old package group cancelled after paid reschedule:', cancelOld.cancelledIds)
            }
          } catch (oldCancelError) {
            console.warn('⚠️ Exception cancelling old package after paid reschedule:', oldCancelError)
          }
        }
        setRescheduleGroupBookingId(null)
        setPendingPackageReschedule(null)
      }

      const created = result.data
      const createdAll = result.allData || (created ? [created] : [])
      const bookingSnapshot = bookingData

      setShowPaymentModal(false)
      setPendingAppointmentData(null)
      setShowTeamBooking(false)
      setShowServiceBooking(false)
      setTeamBookingStep(1)
      setServiceBookingStep(1)
      clearPendingBookingDraft()
      clearPackageProfessionalDraft(bookingSnapshot?.deal?.id || bookingData?.deal?.id)
      setBookingData({
        specialist: null,
        services: [],
        date: '',
        time: null,
        paymentMethod: 'card',
        discountCode: '',
        discount: 0,
        deal: null,
        daySelections: [],
        schedulingMode: 'continuous',
        serviceTimeSelections: {},
      })

      const mainRefPaid =
        createdAll.find((r) => r?.main_reference_id || r?.main_booking?.reference_id)
          ?.main_reference_id ||
        createdAll.find((r) => r?.main_booking?.reference_id)?.main_booking?.reference_id ||
        result?.data?.main_reference_id ||
        result?.data?.main_booking?.reference_id ||
        null
      const paidRefLine = mainRefPaid
        ? ` Booking reference: ${mainRefPaid}.`
        : (createdAll[0] || result?.data)?.reference_id
          ? ` Booking reference: ${(createdAll[0] || result.data).reference_id}.`
          : ''

      clearStickyBookingCart()
      setAlert({
        show: true,
        type: 'success',
        title: wasPackageReschedule ? 'Package Rescheduled!' : 'Booking Confirmed!',
        message: wasPackageReschedule
          ? `Your package was rescheduled and payment is complete.${paidRefLine}`
          : `Your appointment is booked and payment is complete.${paidRefLine}`,
      })

      if (appointmentData.isMultiDay && createdAll.length > 0) {
        setBookings((prev) => [
          ...prev,
          ...createdAll.map((dbApt) => ({
            ...dbApt,
            services: Array.isArray(dbApt.services) ? dbApt.services : bookingSnapshot.services,
            status: 'confirmed',
            paymentStatus: dbApt.payment_status || 'paid',
            paymentMethod: dbApt.payment_method || 'card',
            payment_status: dbApt.payment_status || 'paid',
            payment_method: dbApt.payment_method || 'card',
            createdAt: dbApt.created_at,
            statusUpdatedAt: dbApt.updated_at,
            professionalData: pending.professionalData,
            professionalIds: pending.professionalData?.professionalIds || [],
            time: dbApt.start_time || dbApt.appointment_time || bookingSnapshot.time,
          })),
        ])
      } else {
        setBookings((prev) => [
          ...prev,
          {
            id: created.id,
            ...bookingSnapshot,
            status: 'confirmed',
            paymentStatus: created.payment_status || 'paid',
            paymentMethod: created.payment_method || 'card',
            payment_status: created.payment_status || 'paid',
            payment_method: created.payment_method || 'card',
            payment_intent_id: created.payment_intent_id || null,
            createdAt: created.created_at,
            statusUpdatedAt: created.updated_at,
            professionalData: pending.professionalData,
            professionalIds: pending.professionalData?.professionalIds || [],
          },
        ])
      }

      void (async () => {
        try {
          await recordAppointmentPayment({
            appointmentId: created.id,
            userId: user.id,
            paymentType: 'booking_charge',
            direction: 'charge',
            amountUSD: paymentResult.amountUSD,
            paymentIntentId: paymentResult.paymentIntentId,
            meta: {
              services: pending.services?.map((s) => s.name).join(', ') || '',
              professional_name: pending.professionalData?.primary?.name || '',
              appointment_date: pending.appointmentDate,
              appointment_time: pending.startTime,
            },
          })
        } catch (paymentRecordError) {
          console.warn('⚠️ Exception recording payment in appointment_payments:', paymentRecordError)
        }

        try {
          const servicesList = (pending.services || []).map((s) => s.name).join(', ')
          const professionalName = pending.professionalData?.primary?.name || 'your specialist'
          const date = pending.appointmentDate
          const timeStr = pending.startTime || ''
          const [hours, minutes] = timeStr.split(':')
          const hour24 = parseInt(hours) || 0
          const hour12 = hour24 === 0 ? 12 : hour24 > 12 ? hour24 - 12 : hour24
          const period = hour24 >= 12 ? 'PM' : 'AM'
          const time = `${hour12}:${minutes || '00'} ${period}`

          await Promise.allSettled([
            sendNotification(
              user.id,
              'Appointment Confirmed',
              `Your appointment for ${servicesList} with ${professionalName} on ${date} at ${time} has been confirmed.`,
              NOTIFICATION_TYPES.APPOINTMENT_BOOKED,
              created.id
            ),
            sendNotification(
              user.id,
              'Payment Successful',
              `Your payment of ${formatPrice(paymentResult.amountUSD, currency || 'USD')} has been processed successfully.`,
              NOTIFICATION_TYPES.PAYMENT_SUCCESS,
              created.id
            ),
          ])
        } catch (notifError) {
          console.warn('⚠️ Failed to send notifications:', notifError)
        }

        if (user && isWebCustomer) {
          try {
            const appointmentsResult = await getUserAppointments(user.id, { upcomingOnly: false })
            if (appointmentsResult.success) {
              setAppointments(appointmentsResult.data || [])
            }
          } catch (refreshError) {
            console.warn('⚠️ Failed to refresh appointments after payment:', refreshError)
          }
        }
      })()
    } catch (error) {
      console.error('❌ Exception creating appointment after payment:', error)
      console.error('❌ Error details:', {
        message: error.message,
        stack: error.stack,
        paymentIntentId: paymentResult?.paymentIntentId
      })

      let refunded = false
      const hold = pending?.paymentHold
      const holdId = hold?.primaryId || hold?.holdIds?.[0] || null
      if (holdId) {
        try {
          const { processRefund } = await import('../services/refundService')
          const refundResult = await processRefund(holdId, 'requested_by_customer')
          refunded = !!refundResult?.success
          if (!refunded) {
            await releasePaymentHold(hold)
          } else {
            const extraIds = (hold?.holdIds || []).filter((id) => id && id !== holdId)
            for (const id of extraIds) {
              try {
                await api.cancelAppointment(id, { applyPolicy: true })
              } catch (extraErr) {
                console.warn('Failed to cancel extra payment hold', id, extraErr)
              }
            }
          }
        } catch (refundErr) {
          console.warn('Automatic refund failed after booking exception:', refundErr)
          await releasePaymentHold(hold)
        }
      } else {
        await releasePaymentHold(hold)
      }

      setAlert({
        show: true,
        type: 'error',
        title: 'Booking Failed',
        message: refunded
          ? `Payment was taken but booking failed, so a refund was issued. ${error.message || ''}`
          : `Payment succeeded but booking failed due to an unexpected error: ${error.message || 'Unknown error'}. Please contact support with payment ID: ${paymentResult?.paymentIntentId || 'N/A'}.`,
      })
      setShowPaymentModal(false)
      setPendingAppointmentData(null)
    }
  }

  const openOutstandingFeesPayment = (summaryOrNull, closeSidebar) => {
    const amountUSD = Number(summaryOrNull?.totalUsd || 0)
    if (!(amountUSD > 0.009)) {
      setAlert({
        show: true,
        type: 'info',
        title: 'No dues',
        message: 'You have no outstanding cancel and reschedule fees to pay.',
      })
      return
    }
    const fees = Array.isArray(summaryOrNull?.fees) ? summaryOrNull.fees : []
    const feeIds = fees.map((f) => f.id).filter(Boolean)
    setPaymentMode('outstanding_fees')
    setRescheduleFeeContext({
      amountUSD,
      feeIds,
      fees,
      openFeeCount: summaryOrNull?.openFeeCount || fees.length || 0,
      userId: user?.id || null,
      openAppointmentCount: summaryOrNull?.openAppointmentCount || 0,
      softLimit: summaryOrNull?.softLimit || 3,
    })
    setRescheduleAfterFeeBooking(null)
    setPendingAppointmentData(null)
    setShowPaymentModal(true)
    if (typeof closeSidebar === 'function') closeSidebar()
  }

  const handleOutstandingFeesPaymentSuccess = async (paymentResult) => {
    const feeContext = rescheduleFeeContext
    const paymentIntentId = paymentResult?.paymentIntentId || paymentResult?.id
    setShowPaymentModal(false)
    setPaymentMode('booking')
    try {
      if (paymentIntentId && !String(paymentIntentId).startsWith('waived_')) {
        await confirmOutstandingFeesPayment({
          paymentIntentId,
          feeIds: feeContext?.feeIds || null,
        })
      } else {
        notifyOutstandingFeesChanged()
      }
      setRescheduleFeeContext(null)
      setAlert({
        show: true,
        type: 'success',
        title: 'Dues paid',
        message: 'Your outstanding fees were paid successfully. You can book again.',
      })
    } catch (err) {
      console.warn('Outstanding fees confirm failed after Stripe success:', err)
      setAlert({
        show: true,
        type: 'warning',
        title: 'Payment received',
        message:
          'Your card was charged, but confirming dues failed. Tap Pay dues again — we will retry confirm only (no second charge).',
        onConfirm: async () => {
          setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
          try {
            await confirmOutstandingFeesPayment({
              paymentIntentId,
              feeIds: feeContext?.feeIds || null,
            })
            setRescheduleFeeContext(null)
            setAlert({
              show: true,
              type: 'success',
              title: 'Dues paid',
              message: 'Your outstanding fees were confirmed successfully.',
            })
          } catch (retryErr) {
            setAlert({
              show: true,
              type: 'error',
              title: 'Confirm failed',
              message: retryErr?.message || 'Could not confirm dues payment. Please contact support.',
            })
          }
        },
        confirmText: 'Retry confirm',
      })
    }
  }

  // Triggered from NavigationWrapper when a reschedule fee needs to be charged for a card-paid booking
  const openRescheduleFeePayment = (booking, feeInfo, closeSidebar) => {
    const amountUSD =
      Number(feeInfo.feeAmountUSD) ||
      Number(feeInfo.feeAmount) ||
      0

    setPaymentMode('reschedule_fee')
    setRescheduleFeeContext({
      amountUSD,
      feePercentage: feeInfo.feePercentage,
      appointmentId: booking.id,
      userId: user?.id || null,
    })
    setRescheduleAfterFeeBooking(booking)
    setShowPaymentModal(true)

    // Close sidebar (if provided) so payment modal is on top of the main content
    if (typeof closeSidebar === 'function') {
      closeSidebar()
    }
  }

  // Handle payment success for reschedule fee (card-paid)
  // New flow: fee is charged AFTER the user picks the new slot(s).
  const handleRescheduleFeePaymentSuccess = async (paymentResult) => {
    const booking = rescheduleAfterFeeBooking
    const feeContext = rescheduleFeeContext
    const pendingCompletion =
      pendingRescheduleCompletionRef?.current || null
    setShowPaymentModal(false)
    setRescheduleAfterFeeBooking(null)

    if (!booking) {
      console.error('❌ Reschedule fee paid but no booking stored')
      setPendingPackageReschedule(null)
      if (typeof setPendingRescheduleCompletion === 'function') {
        setPendingRescheduleCompletion(null)
      }
      if (pendingRescheduleCompletionRef) {
        pendingRescheduleCompletionRef.current = null
      }
      return
    }

    try {
      if (
        paymentResult?.paymentIntentId &&
        !paymentResult?.waived &&
        !paymentResult?.feeAlreadyPaid &&
        !String(paymentResult.paymentIntentId).startsWith('waived_')
      ) {
        await api.confirmRescheduleFee(booking.id, paymentResult.paymentIntentId)
      }
    } catch (confirmErr) {
      console.warn('⚠️ Exception confirming reschedule with backend:', confirmErr)
      setAlert({
        show: true,
        type: 'warning',
        title: 'Payment received',
        message:
          'Your card was charged, but we could not confirm the fee on the appointment yet. Please wait a moment and try again — you should not be charged twice.',
      })
      return
    }

    try {
      await recordAppointmentPayment({
        appointmentId: booking.id,
        userId: feeContext?.userId || user?.id,
        paymentType: 'reschedule_fee',
        direction: 'charge',
        amountUSD: feeContext?.amountUSD || paymentResult.amountUSD,
        paymentIntentId: paymentResult.paymentIntentId,
        meta: {
          fee_percentage: feeContext?.feePercentage || null,
          reason: 'reschedule_inside_window',
        },
      })
    } catch (paymentRecordError) {
      console.warn('⚠️ Exception recording reschedule fee payment in appointment_payments:', paymentRecordError)
    }

    try {
      window.dispatchEvent(
        new CustomEvent('rescheduleFeePaid', {
          detail: {
            bookingId: booking.id,
            continueReschedule: true,
            pending: pendingCompletion,
          },
        }),
      )
    } catch (e) {
      console.error('Failed to dispatch rescheduleFeePaid event:', e)
    }

    // Package: dates already chosen — finish creating the new package now
    if (pendingCompletion?.type === 'package') {
      if (typeof setPendingRescheduleCompletion === 'function') {
        setPendingRescheduleCompletion(null)
      }
      if (pendingRescheduleCompletionRef) {
        pendingRescheduleCompletionRef.current = null
      }
      setBookingData((prev) => ({
        ...prev,
        packageReschedule: prev.packageReschedule
          ? { ...prev.packageReschedule, feeCharged: true }
          : prev.packageReschedule,
      }))
      await confirmBooking({ packageFeeHandled: true })
      return
    }

    // Single: NavigationWrapper listener completes with stored newDate/newTime
    if (pendingCompletion?.type === 'single') {
      return
    }

    // Legacy fallback: no pending completion (should be rare)
    const packagePayload = pendingPackageReschedule
    if (packagePayload) {
      setPendingPackageReschedule(null)
      openServiceBookingWithServices(packagePayload)
      setAlert({
        show: true,
        type: 'success',
        title: 'Fee paid',
        message: 'Reschedule fee received. Pick new dates and times for each package day.',
      })
    }
  }

  // Helper function to convert time to 24-hour format
  const convertTo24Hour = (time12h) => {
    if (!time12h) return '09:00:00'

    let raw = time12h
    if (typeof raw === 'object') {
      raw = raw.time || raw.slotStart || raw.start || raw.slot || ''
    }
    raw = String(raw || '').trim()
    if (!raw) return '09:00:00'

    // "2:15 PM - 3:45 PM" → use start
    if (raw.includes(' - ')) {
      raw = raw.split(' - ')[0].trim()
    }

    // Already 24h HH:MM or HH:MM:SS
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(raw) && !/[AP]M/i.test(raw)) {
      const [h, m] = raw.split(':')
      return `${String(parseInt(h, 10)).padStart(2, '0')}:${m || '00'}:00`
    }

    // "9:00 AM" / "09:00 PM"
    const parts = raw.split(/\s+/)
    const timePart = parts[0] || ''
    const period = (parts[1] || '').toUpperCase()
    const [hours, minutes] = timePart.split(':')
    let hour24 = parseInt(hours, 10)
    if (Number.isNaN(hour24)) return '09:00:00'

    if (period === 'PM' && hour24 !== 12) {
      hour24 += 12
    } else if (period === 'AM' && hour24 === 12) {
      hour24 = 0
    }

    return `${hour24.toString().padStart(2, '0')}:${minutes || '00'}:00`
  }


  return {
    confirmBooking,
    handlePaymentSuccess,
    openRescheduleFeePayment,
    handleRescheduleFeePaymentSuccess,
    openOutstandingFeesPayment,
    handleOutstandingFeesPaymentSuccess,
    checkBookingConflict,
    parseTimeSlotToMinutes,
    timeRangesOverlap,
    convertTo24Hour,
    isOutstandingFeesBlockError,
  }
}
