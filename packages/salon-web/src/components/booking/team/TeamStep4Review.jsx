import React, { useEffect, useMemo, useState } from 'react'
import {
  calculateServiceTimeRange,
  getBookingTaxBreakdown,
  parseServiceDuration,
} from '../../Dashboard/dashboardUtils'
import { fetchReschedulePreview, feeInfoFromPreview } from '../../../utils/cancelPolicy'
import { useSolutionConfig } from '../../../contexts/SolutionConfigContext'

export default function TeamStep4Review({
  step,
  rescheduleMode,
  rescheduleChoice,
  originalAppointment,
  booking,
  setBooking,
  getServiceProfessional,
  isAnySpecialist = () => false,
  calculateSubtotal,
  calculateSubtotalUSD,
  calculateTax,
  taxPercent,
  calculateTotal,
  formatPriceDisplay,
  calculateDuration,
  taxPolicy,
  categories = [],
  specialists = [],
  quoteError = null,
  quoteLoading = false,
}) {
  const { isAvailable } = useSolutionConfig()
  const cardPaymentsAvailable = isAvailable('salon.payments.online')
  const effectiveTaxPercent = (() => {
    if (taxPercent != null && Number(taxPercent) > 0) return Number(taxPercent)
    if (booking?.taxPercent != null && Number(booking.taxPercent) > 0) return Number(booking.taxPercent)
    if (booking?.deal?.pricing?.taxPercent != null && Number(booking.deal.pricing.taxPercent) > 0) {
      return Number(booking.deal.pricing.taxPercent)
    }
    if (taxPolicy?.enabled && taxPolicy?.percentage != null && Number(taxPolicy.percentage) > 0) {
      return Number(taxPolicy.percentage)
    }
    return 0
  })()

  const formattedTaxPercent =
    effectiveTaxPercent > 0
      ? Number(Number(effectiveTaxPercent).toFixed(2)).toString()
      : null

  const anySpecialist = typeof isAnySpecialist === 'function' ? isAnySpecialist() : Boolean(isAnySpecialist)
  const subtotalUsdFallback =
    typeof calculateSubtotalUSD === 'function' ? calculateSubtotalUSD() : 0

  const [rescheduleFeeInfo, setRescheduleFeeInfo] = useState(null)

  const isReviewStep =
    (step === 4 && !rescheduleMode) ||
    (rescheduleMode && step === 2 && rescheduleChoice === 'datetime') ||
    (rescheduleMode && step === 3 && rescheduleChoice === 'professional')

  useEffect(() => {
    if (!rescheduleMode || !isReviewStep || !originalAppointment?.id) {
      setRescheduleFeeInfo(null)
      return undefined
    }
    let cancelled = false
    ;(async () => {
      try {
        const preview = await fetchReschedulePreview(originalAppointment.id)
        if (cancelled) return
        const mapped = feeInfoFromPreview(preview)
        const feeAmount = Number(preview?.fee?.feeAmount ?? mapped.feeAmountUSD) || 0
        const feePct =
          preview?.policy?.fee_percentage != null
            ? Number(preview.policy.fee_percentage)
            : feeAmount > 0 && Number(preview?.totalAmount) > 0
              ? Math.round((feeAmount / Number(preview.totalAmount)) * 10000) / 100
              : null
        setRescheduleFeeInfo({
          appliesFee: feeAmount > 0,
          feeAmount,
          feePercentage: feePct,
          feeAlreadyPaid: false,
          feeAlreadyPaidMessage: null,
          isCardPaid:
            String(originalAppointment.paymentMethod || originalAppointment.payment_method || '').toLowerCase() ===
              'card' &&
            String(originalAppointment.paymentStatus || originalAppointment.payment_status || '').toLowerCase() ===
              'paid',
        })
      } catch {
        if (!cancelled) setRescheduleFeeInfo(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [rescheduleMode, isReviewStep, originalAppointment?.id])

  const appointmentBreakdown = (() => {
    if (!rescheduleMode || !originalAppointment) return null
    const totalPaid =
      Number(originalAppointment.totalAmount ?? originalAppointment.total_amount) ||
      subtotalUsdFallback ||
      0
    return getBookingTaxBreakdown(originalAppointment, totalPaid)
  })()

  const resolveAutoAssignedForService = (service) => {
    if (service?.assignedProfessional?.id && service.assignedProfessional.id !== 'any') {
      return service.assignedProfessional
    }
    const catalogCategory = (categories || []).find((c) =>
      String(c.id) === String(service?.category_id) ||
      c.services?.some((s) => String(s.id) === String(service?.id))
    )
    const catName = (
      catalogCategory?.name ||
      service?.categoryName ||
      service?.category_name ||
      service?.group ||
      ''
    ).toLowerCase().trim()

    const eligible = (specialists || []).filter((sp) => {
      if (!sp || sp.id === 'any') return false
      if (catName && catName !== 'featured') {
        const specs = (sp.specializations || []).map((s) => String(s).toLowerCase().trim())
        const matches = specs.some((spec) => spec === catName || spec.includes(catName) || catName.includes(spec))
        if (!matches) return false
      }
      return true
    })

    if (!eligible.length) return null

    const slotPros = booking.time?.availableProfessionals
    if (slotPros && slotPros.length > 0) {
      const matched = eligible.find((p) =>
        slotPros.some((ap) => String(typeof ap === 'object' ? ap?.id : ap) === String(p.id))
      )
      if (matched) return matched
    }
    return eligible[0]
  }

  const servicePros = (booking.services || [])
    .map((s) =>
      (getServiceProfessional(s)?.id && getServiceProfessional(s).id !== 'any'
        ? getServiceProfessional(s)
        : null) ||
      s.assignedProfessional ||
      (anySpecialist ? resolveAutoAssignedForService(s) : null)
    )
    .filter((p) => p && p.id && p.id !== 'any')

  const uniqueProIds = [...new Set(servicePros.map((p) => String(p.id)))]
  const hasMultiplePros = uniqueProIds.length > 1
  const resolvedSinglePro = uniqueProIds.length === 1 ? servicePros[0] : null
  const serviceIsAutoAssigned = (s) => {
    const p = getServiceProfessional(s)
    // Explicit customer pick after going back must not keep the Auto Assigned badge.
    if (
      p?.id &&
      p.id !== 'any' &&
      p.name !== 'Any Specialist' &&
      s?.allowAnyProfessional !== true &&
      !s?.isAutoAssigned &&
      !s?.wasAnySpecialist
    ) {
      return false
    }
    return Boolean(
      s?.isAutoAssigned ||
      s?.wasAnySpecialist ||
      s?.allowAnyProfessional ||
      p?.id === 'any' ||
      p?.name === 'Any Specialist' ||
      p?.isAutoAssigned
    )
  }
  const hasAutoAssignedSignal = Boolean(
    anySpecialist ||
    (booking.services || []).some((s) => serviceIsAutoAssigned(s)) ||
    ((!(booking.services || []).length) &&
      (booking.isAutoAssigned ||
        booking.wasAnySpecialist ||
        booking.specialist?.id === 'any' ||
        booking.specialist?.name === 'Any Specialist'))
  )
  const isAutoAssigned = Boolean(resolvedSinglePro && hasAutoAssignedSignal)

  const headerName = hasMultiplePros
    ? 'Multiple specialists'
    : resolvedSinglePro
      ? resolvedSinglePro.name
      : anySpecialist
        ? 'Any Specialist'
        : booking.specialist?.name

  const rawRole = hasMultiplePros
    ? 'Each service has its own professional'
    : resolvedSinglePro
      ? resolvedSinglePro.role || resolvedSinglePro.specialty || 'Professional'
      : anySpecialist
        ? "We'll assign the best available specialist"
        : booking.specialist?.role || booking.specialist?.specialty || ''

  // Avoid "Test" / "Test" when role is the same as the professional name
  const headerRole =
    rawRole &&
    String(rawRole).trim().toLowerCase() !== String(headerName || '').trim().toLowerCase()
      ? rawRole
      : hasMultiplePros || (anySpecialist && !resolvedSinglePro)
        ? rawRole
        : ''

  const displayImage =
    resolvedSinglePro?.image ||
    resolvedSinglePro?.image_url ||
    booking.specialist?.image ||
    booking.specialist?.image_url

  // Chain each service's own window from the selected start (do not repeat the full block).
  const serviceTimeRanges = useMemo(() => {
    const list = booking.services || []
    let cumulative = 0
    return list.map((service) => {
      const dur =
        (typeof service?.duration_minutes === 'number' && service.duration_minutes > 0
          ? Math.floor(service.duration_minutes)
          : parseServiceDuration(service?.duration)) || 0
      const range = calculateServiceTimeRange(booking.time, cumulative, dur)
      cumulative += dur
      return range
    })
  }, [booking.services, booking.time])

  return (
    <>
      {isReviewStep && (
        <div>
          <div>
            {rescheduleMode && originalAppointment && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-2 mb-2">
                <h4 className="font-semibold text-blue-900 mb-1 text-xs">
                  <i className="fas fa-info-circle mr-1"></i>Current Appointment
                </h4>
                <div className="text-xs text-blue-800 space-y-0.5">
                  <p>
                    <span className="font-medium">Date:</span> {originalAppointment.date || 'N/A'}
                  </p>
                  <p>
                    <span className="font-medium">Time:</span>{' '}
                    {originalAppointment.time?.slot || originalAppointment.start_time || 'N/A'}
                  </p>
                  {originalAppointment.services && originalAppointment.services.length > 0 && (
                    <p>
                      <span className="font-medium">Services:</span>{' '}
                      {originalAppointment.services.map((s) => s.name || s.service_name).join(', ')}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="bg-gray-50 rounded-lg p-2.5 mb-2">
              <div className="flex items-center mb-2 pb-2 border-b">
                {hasMultiplePros ? (
                  <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center mr-2.5 shrink-0">
                    <i className="fas fa-users text-sm"></i>
                  </div>
                ) : !resolvedSinglePro && anySpecialist ? (
                  <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center mr-2.5 shrink-0">
                    <i className="fas fa-user-check text-sm"></i>
                  </div>
                ) : displayImage ? (
                  <img
                    src={displayImage}
                    alt={headerName || 'Specialist'}
                    className="w-10 h-10 rounded-full object-cover mr-2.5"
                    onError={(e) => {
                      e.target.style.display = 'none'
                      if (e.target.nextSibling) {
                        e.target.nextSibling.style.display = 'flex'
                      }
                    }}
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-gray-200 text-gray-500 flex items-center justify-center mr-2.5 shrink-0">
                    <i className="fas fa-user text-sm"></i>
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-bold text-sm text-gray-900 truncate">{headerName}</h4>
                    {isAutoAssigned && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-700">
                        Auto Assigned
                      </span>
                    )}
                  </div>
                  {headerRole ? (
                    <p className="text-xs text-primary font-medium truncate mt-0.5">{headerRole}</p>
                  ) : null}
                </div>
              </div>

              <div className="pt-2 mb-2 border-t border-gray-100">
                <h5 className="font-semibold text-xs text-gray-400 uppercase tracking-wide">
                  SELECTED SERVICE{booking.services?.length > 1 ? 'S' : ''}
                </h5>
              </div>

              <div className="space-y-3 mb-3">
                {(booking.services || []).map((service, index) => {
                  const professional =
                    (getServiceProfessional(service)?.id && getServiceProfessional(service).id !== 'any'
                      ? getServiceProfessional(service)
                      : null) ||
                    service.assignedProfessional ||
                    (anySpecialist ? resolveAutoAssignedForService(service) : null)

                  const professionalName = professional?.name || ''
                  const professionalRole = professional?.role || professional?.specialty || ''
                  const isServiceAutoAssigned = serviceIsAutoAssigned(service)

                  // Format schedule line: with Cole Harrington - 2026-10-24 - 9:00 AM - 10:00 AM (Barber)
                  // Use this service's chained window, not the full appointment slot.
                  const scheduleParts = []
                  if (professionalName && professionalName !== 'Any Specialist') {
                    scheduleParts.push(`with ${professionalName}`)
                  }
                  if (booking.date) {
                    scheduleParts.push(booking.date)
                  }
                  const range = serviceTimeRanges[index] || {}
                  const slotLabel =
                    range.start && range.end
                      ? `${range.start} - ${range.end}`
                      : booking.time?.slot || booking.time || ''
                  if (slotLabel) {
                    scheduleParts.push(slotLabel)
                  }
                  const scheduleText =
                    scheduleParts.join(' - ') +
                    (professionalRole && professionalName !== 'Any Specialist' ? ` (${professionalRole})` : '')

                  const rawDuration = service.duration || `${service.duration_minutes || 60}min`
                  const cleanDuration = rawDuration.replace(/\s+/g, '')

                  return (
                    <div key={service.id || index} className="space-y-0.5">
                      <div className="flex justify-between items-center gap-2">
                        <h4 className="font-bold text-sm text-gray-900 truncate">{service.name}</h4>
                        {service.price != null && Number(service.price) > 0 && (
                          <span className="font-bold text-sm text-gray-900 whitespace-nowrap">
                            {formatPriceDisplay(Number(service.price))}
                          </span>
                        )}
                      </div>
                      {scheduleText && (
                        <p className="text-xs text-gray-500">
                          {scheduleText}
                        </p>
                      )}
                      {isServiceAutoAssigned && (
                        <div className="flex items-center gap-1 flex-wrap pt-0.5">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-700">
                            Auto Assigned
                          </span>
                        </div>
                      )}
                      <p className="text-xs text-gray-400 pt-0.5">
                        {cleanDuration}
                      </p>
                    </div>
                  )
                })}
              </div>

              <div className="flex justify-between items-center gap-3 pt-3 mb-2 pb-2 border-t border-gray-100 text-xs">
                <span className="text-gray-600 font-medium">
                  {booking.date}
                  {booking.time?.slot ? ` · ${booking.time.slot}` : ''}
                </span>
                <span className="font-bold text-gray-900 whitespace-nowrap">
                  {typeof calculateDuration === 'function' ? calculateDuration() : ''}
                </span>
              </div>

              {(!rescheduleMode && (quoteError || quoteLoading)) && (
                <div
                  className={`mb-3 rounded-lg border px-3 py-2.5 text-sm ${
                    quoteError
                      ? 'border-red-200 bg-red-50 text-red-800'
                      : 'border-gray-200 bg-gray-50 text-gray-600'
                  }`}
                  role="alert"
                >
                  {quoteError ? (
                    <>
                      <p className="font-semibold flex items-center gap-2">
                        <i className="fas fa-exclamation-circle" aria-hidden="true" />
                        Unavailable
                      </p>
                      <p className="mt-1 text-xs text-red-700">{quoteError}</p>
                    </>
                  ) : (
                    <p className="flex items-center gap-2 text-xs">
                      <i className="fas fa-spinner fa-spin" aria-hidden="true" />
                      Loading pricing…
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-0.5 text-xs">
                {rescheduleMode && originalAppointment && appointmentBreakdown ? (
                  <>
                    {(() => {
                      const isCardPaid =
                        String(
                          originalAppointment.paymentMethod ||
                            originalAppointment.payment_method ||
                            '',
                        ).toLowerCase() === 'card' &&
                        String(
                          originalAppointment.paymentStatus ||
                            originalAppointment.payment_status ||
                            '',
                        ).toLowerCase() === 'paid'
                      const isPaid =
                        isCardPaid ||
                        String(
                          originalAppointment.paymentStatus ||
                            originalAppointment.payment_status ||
                            '',
                        ).toLowerCase() === 'paid'
                      const feeAmount = Number(rescheduleFeeInfo?.feeAmount) || 0
                      const feePct = rescheduleFeeInfo?.feePercentage
                      const policyFeeApplies = feeAmount > 0

                      return (
                        <>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 pt-0.5">
                            {isPaid
                              ? 'Appointment (already paid)'
                              : 'Appointment (unpaid · cash)'}
                          </p>
                          <div className="flex justify-between">
                            <span className="text-gray-600">Subtotal</span>
                            <span className="font-medium">
                              {formatPriceDisplay(appointmentBreakdown.subtotal)}
                            </span>
                          </div>
                          {appointmentBreakdown.discount > 0 && (
                            <div className="flex justify-between text-green-600">
                              <span>Discount</span>
                              <span className="font-medium">
                                -{formatPriceDisplay(appointmentBreakdown.discount)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between items-center">
                            <span className="text-gray-600 flex items-center gap-1.5">
                              <span>Tax</span>
                              {formattedTaxPercent && appointmentBreakdown.tax > 0 && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold brand-chip bg-primary/10 text-primary border border-primary/20">
                                  ({formattedTaxPercent}%)
                                </span>
                              )}
                            </span>
                            <span className="font-medium">
                              {formatPriceDisplay(appointmentBreakdown.tax)}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-600">Appointment total</span>
                            <span className="font-medium">
                              {formatPriceDisplay(appointmentBreakdown.total)}
                            </span>
                          </div>

                          {!rescheduleFeeInfo ? (
                            <p className="text-[10px] text-gray-500 mt-2">
                              Checking reschedule policy…
                            </p>
                          ) : !policyFeeApplies ? (
                            <p className="text-[10px] text-blue-800 bg-blue-50 border border-blue-200 rounded px-2 py-1 mt-2">
                              No reschedule fee — outside the fee window.
                            </p>
                          ) : (
                            <>
                              <div className="flex justify-between items-center pt-2">
                                <span className="text-gray-600 flex items-center gap-1.5">
                                  <span>Reschedule fee</span>
                                  {feePct != null && Number(feePct) > 0 && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/60">
                                      ({Number(feePct)}%)
                                    </span>
                                  )}
                                </span>
                                <span className="font-medium">
                                  {formatPriceDisplay(feeAmount)}
                                </span>
                              </div>
                              <p className="text-[10px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                                {isCardPaid
                                  ? 'This fee will be charged when you confirm. Your original appointment payment is unchanged.'
                                  : 'This fee will be added to your outstanding dues when you confirm — not included in the appointment total. Pay anytime from My Appointments or at the salon.'}
                              </p>
                            </>
                          )}

                          <div className="flex justify-between text-sm font-bold pt-1.5 border-t mt-1">
                            <span>{isPaid ? 'Already paid' : 'Pay at salon'}</span>
                            <span className="text-primary">
                              {formatPriceDisplay(appointmentBreakdown.total)}
                            </span>
                          </div>
                          <div className="flex justify-between text-sm font-bold">
                            <span>
                              {isCardPaid
                                ? 'Amount due'
                                : policyFeeApplies
                                  ? 'Fee → outstanding dues'
                                  : 'Amount due now'}
                            </span>
                            <span
                              className={
                                (isCardPaid ? feeAmount : policyFeeApplies ? feeAmount : 0) > 0
                                  ? 'text-amber-700'
                                  : 'text-primary'
                              }
                            >
                              {formatPriceDisplay(
                                isCardPaid
                                  ? feeAmount > 0
                                    ? feeAmount
                                    : 0
                                  : policyFeeApplies
                                    ? feeAmount
                                    : 0,
                              )}
                            </span>
                          </div>
                          {!isPaid && (
                            <p className="text-[10px] text-gray-500 pt-1">
                              Appointment total stays unpaid — still pay at the salon. Reschedule
                              fee is separate outstanding dues.
                            </p>
                          )}
                        </>
                      )
                    })()}
                  </>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span className="text-gray-600">Subtotal</span>
                      <span className="font-medium">{calculateSubtotal()}</span>
                    </div>

                    {(() => {
                      const discountVal =
                        Number(booking.discount) ||
                        (booking.deal?.pricing?.discount ? Number(booking.deal.pricing.discount) : 0) ||
                        (booking.deal?.discountPercent
                          ? Math.round(
                              ((parseFloat(String(calculateSubtotal()).replace(/[^0-9.]/g, '') || 0) *
                                Number(booking.deal.discountPercent)) /
                                100) *
                                100,
                            ) / 100
                          : 0)
                      const discountLbl = booking.deal?.title
                        ? booking.deal.title
                        : booking.discountCode || 'Discount'
                      if (discountVal <= 0) return null
                      return (
                        <div className="flex justify-between text-green-600">
                          <span>{discountLbl}</span>
                          <span className="font-medium">-{formatPriceDisplay(discountVal)}</span>
                        </div>
                      )
                    })()}

                    <div className="flex justify-between items-center">
                      <span className="text-gray-600 flex items-center gap-1.5">
                        <span>Tax</span>
                        {formattedTaxPercent && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold brand-chip bg-primary/10 text-primary border border-primary/20">
                            ({formattedTaxPercent}%)
                          </span>
                        )}
                      </span>
                      <span className="font-medium">{calculateTax()}</span>
                    </div>

                    <div className="flex justify-between text-sm font-bold pt-1.5 border-t mt-1">
                      <span>Total</span>
                      <span className="text-primary">{calculateTotal()}</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {!rescheduleMode && (
              <div>
                <h5 className="font-semibold mb-1 text-xs text-gray-500 uppercase tracking-wide">
                  Payment
                </h5>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-gray-50 p-1">
                  {cardPaymentsAvailable && (
                  <button
                    type="button"
                    onClick={() => setBooking({ ...booking, paymentMethod: 'card' })}
                    className={`w-full py-1.5 px-2 rounded-md border transition text-center text-xs font-medium ${
                      booking.paymentMethod === 'card'
                        ? 'border-gray-800 bg-white shadow-sm'
                        : 'border-transparent bg-transparent hover:bg-white/70'
                    }`}
                  >
                    <i className="fas fa-credit-card mr-1.5 text-primary"></i>
                    Card
                  </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setBooking({ ...booking, paymentMethod: 'cash' })}
                    className={`w-full py-1.5 px-2 rounded-md border transition text-center text-xs font-medium ${
                      booking.paymentMethod === 'cash'
                        ? 'border-gray-800 bg-white shadow-sm'
                        : 'border-transparent bg-transparent hover:bg-white/70'
                    }`}
                  >
                    <i className="fas fa-money-bill-wave mr-1.5 text-primary"></i>
                    Cash
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
