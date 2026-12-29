import React, { useEffect, useState } from 'react'
import { optimizeProfessionalImage } from '../../utils/imageUtils'
import { fetchReschedulePreview, feeInfoFromPreview } from '../../utils/cancelPolicy'
import { useSolutionConfig } from '../../contexts/SolutionConfigContext'

/**
 * Step 3: Review & Confirm booking.
 * Presentational for normal booking; package reschedule also loads a live fee preview
 * so Review matches mobile (fee charged on confirm, not in package total).
 */
const Step3Review = ({
  booking,
  setBooking,
  // Professional assignment state
  assignedProfessional,
  serviceAssignments,
  loadingAssignment,
  // Data
  specialists,
  categories,
  // Helpers
  serviceWantsAnyProfessional,
  resolveBookingProfessionalId,
  liveBookingService,
  getServiceReviewSchedule,
  // Pricing
  calculateSubtotal,
  calculateTax,
  taxPercent,
  taxPolicy,
  calculateDiscount,
  calculateDiscountUSD,
  calculateTotal,
  calculateTotalDuration,
  formatPriceDisplay,
  applyDiscount,
  quoteError = null,
  quoteLoading = false,
  // Offer/payment
  getAllowedPaymentMethodsForOffer,
}) => {
  const { isAvailable } = useSolutionConfig()
  const cardPaymentsAvailable = isAvailable('salon.payments.online')
  useEffect(() => {
    if (!cardPaymentsAvailable && booking?.paymentMethod === 'card') {
      setBooking({ ...booking, paymentMethod: 'cash' })
    }
  }, [cardPaymentsAvailable, booking, setBooking])
  const resolveServiceProObject = (service) => {
    const candidates = [
      service?.assignedProfessional,
      service?.finalizedProfessional,
      service?.professional,
      service?.selectedProfessional,
    ]
    return candidates.find((pro) => pro?.id && pro.id !== 'any') || null
  }

  const discountValue = (() => {
    if (typeof calculateDiscountUSD === 'function') {
      const val = calculateDiscountUSD()
      if (val != null && !isNaN(val) && Number(val) > 0) return Number(val)
    }
    if (booking.discount != null && Number(booking.discount) > 0) {
      return Number(booking.discount)
    }
    if (booking.deal?.pricing?.discount != null && Number(booking.deal.pricing.discount) > 0) {
      return Number(booking.deal.pricing.discount)
    }
    if (booking.deal?.discountPercent) {
      const sub = parseFloat(String(calculateSubtotal()).replace(/[^0-9.]/g, '') || 0)
      return Math.round(((sub * Number(booking.deal.discountPercent)) / 100) * 100) / 100
    }
    return 0
  })()

  const discountLabel = booking.deal?.title
    ? booking.deal.title
    : (booking.discountCode || 'Discount')

  const packageReschedule = booking.packageReschedule
  const isPackageReschedule = Boolean(packageReschedule?.active)
  const isPackageCardPaid =
    isPackageReschedule &&
    String(packageReschedule?.paymentMethod || booking.paymentMethod || '').toLowerCase() === 'card' &&
    String(packageReschedule?.paymentStatus || '').toLowerCase() === 'paid'

  const [livePackageFee, setLivePackageFee] = useState(null)

  const previewAppointmentId =
    packageReschedule?.originalDays?.[0]?.id ||
    booking.rescheduleGroupAppointments?.[0]?.id ||
    null

  useEffect(() => {
    // Preview fee for card + cash — settlement differs at confirm time
    if (!isPackageReschedule || !previewAppointmentId || packageReschedule?.feeCharged) {
      setLivePackageFee(null)
      return undefined
    }
    let cancelled = false
    ;(async () => {
      try {
        const preview = await fetchReschedulePreview(previewAppointmentId)
        if (cancelled) return
        const mapped = feeInfoFromPreview(preview)
        const feeAmount = Number(preview?.fee?.feeAmount ?? mapped.feeAmountUSD) || 0
        const feePct =
          preview?.policy?.fee_percentage != null
            ? Number(preview.policy.fee_percentage)
            : 0
        setLivePackageFee({
          feeAmount,
          feePercentage: feePct,
        })
        // Keep confirm-time charge in sync with what Review shows
        if (typeof setBooking === 'function' && feeAmount > 0) {
          setBooking((prev) => {
            if (!prev?.packageReschedule?.active) return prev
            const prevAmount = Number(prev.packageReschedule.feeAmount) || 0
            const prevPct = Number(prev.packageReschedule.feePercentage) || 0
            const nextPct = feePct || prevPct
            if (prevAmount === feeAmount && prevPct === nextPct) return prev
            return {
              ...prev,
              packageReschedule: {
                ...prev.packageReschedule,
                feeAmount,
                feePercentage: nextPct,
              },
            }
          })
        }
      } catch {
        if (!cancelled) setLivePackageFee(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [
    isPackageReschedule,
    previewAppointmentId,
    packageReschedule?.feeCharged,
    setBooking,
  ])

  const packageRescheduleFeeAmount =
    Number(livePackageFee?.feeAmount) > 0
      ? Number(livePackageFee.feeAmount)
      : Number(packageReschedule?.feeAmount) || 0
  const packageRescheduleFeePct =
    livePackageFee?.feePercentage != null && Number(livePackageFee.feePercentage) > 0
      ? Number(livePackageFee.feePercentage)
      : Number(packageReschedule?.feePercentage) || 0
  const showPackageRescheduleFee =
    isPackageReschedule &&
    packageRescheduleFeeAmount > 0 &&
    !packageReschedule?.feeCharged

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

  const effectiveReviewDate = (() => {
    if (booking.deal?.total_days > 1) return null
    const serviceDates = (booking.services || [])
      .map((s, idx) => {
        const key = `${s.id || s.name}|d${Number(s.day_number) || 1}|i${idx}`
        return booking.serviceTimeSelections?.[key]?.date || s.scheduled_date
      })
      .filter(Boolean)
      .sort()
    return serviceDates[0] || booking.date || ''
  })()

  // Professional header section
  const renderProfessionalHeader = () => {
    const servicesWithAssigned = booking.services
      .map((s) => resolveServiceProObject(s))
      .filter(Boolean)

    const uniqueProfessionals = [...new Set(
      servicesWithAssigned.map((prof) => String(prof.id))
    )]
    
    const hasMultipleProfessionals = uniqueProfessionals.length > 1
    const serviceHasAny = booking.services.some((service) =>
      serviceWantsAnyProfessional(service, booking.specialist?.id)
    )
    // "Any Specialist" header only while nothing is resolved yet
    const hasAnySpecialist = servicesWithAssigned.length === 0 && (
      booking.specialist?.id === 'any' || serviceHasAny
    )
    
    // Show assigned professional ONLY if "Any Specialist" flow is active
    if (hasAnySpecialist) {
      let displayProfessional = assignedProfessional
      
      // If not assigned yet, try to find a relevant professional synchronously as fallback
      if (!displayProfessional && booking.date && booking.time) {
        const serviceCategories = [...new Set(
          booking.services
            .map(s => s.category_id || s.category?.id || s.category?.name || s.category_name)
            .filter(Boolean)
        )]

        const categoryIdToName = new Map(
          (categories || []).map(cat => [cat.id, cat.name])
        )

        const categoryNames = [...new Set(
          booking.services
            .map(s => {
              if (s.category?.name) return s.category.name
              if (s.category_id && categoryIdToName.has(s.category_id)) {
                return categoryIdToName.get(s.category_id)
              }
              if (s.category_name) return s.category_name
              return null
            })
            .filter(Boolean)
        )]
        
        const relevantProfessionals = specialists.filter(spec => {
          if (spec.id === 'any') return false
          if (!spec.specializations || !Array.isArray(spec.specializations)) return false
          return spec.specializations.some(specItem => {
            if (typeof specItem === 'string') {
              return categoryNames.some(catName => catName.toLowerCase() === specItem.toLowerCase())
            }
            if (typeof specItem === 'object') {
              const specName = specItem.name || specItem.category_name
              return categoryNames.some(catName => specName && catName.toLowerCase() === specName.toLowerCase())
            }
            return false
          })
        })
        
        if (relevantProfessionals.length > 0) {
          displayProfessional = {
            id: relevantProfessionals[0].id,
            name: relevantProfessionals[0].name,
            specialty: relevantProfessionals[0].role || relevantProfessionals[0].specialty,
            role: relevantProfessionals[0].role || relevantProfessionals[0].specialty,
            image: relevantProfessionals[0].image || relevantProfessionals[0].image_url,
            image_url: relevantProfessionals[0].image_url || relevantProfessionals[0].image
          }
        }
      }
      
      if (displayProfessional && displayProfessional.name) {
        const displayImage = displayProfessional.image || displayProfessional.image_url
        return (
          <div className="flex items-center mb-2 pb-2 border-b">
            {displayImage ? (
              <img
                src={displayImage}
                alt={displayProfessional.name}
                className="w-8 h-8 rounded-full object-cover mr-2"
                onError={(e) => {
                  e.target.style.display = 'none'
                  if (e.target.nextSibling) {
                    e.target.nextSibling.style.display = 'flex'
                  }
                }}
              />
            ) : null}
            {!displayImage && (
              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center mr-2">
                <i className="fas fa-user text-xs text-primary"></i>
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h4 className="font-semibold text-sm truncate">
                  {displayProfessional.name}
                </h4>
                <span className="inline-flex items-center px-1.5 py-0 rounded text-[10px] font-medium bg-blue-100 text-blue-800">
                  Auto Assigned
                </span>
              </div>
              <p className="text-xs text-primary truncate">
                {displayProfessional.specialty || displayProfessional.role || 'Professional'}
              </p>
            </div>
          </div>
        )
      }
    } else if (hasAnySpecialist && loadingAssignment) {
      return (
        <div className="mb-2 pb-2 border-b">
          <div className="flex items-center gap-2">
            <i className="fas fa-spinner fa-spin text-blue-600 text-sm"></i>
            <h4 className="font-semibold text-sm">
              Finding best specialist...
            </h4>
          </div>
          <p className="text-xs text-gray-600 mt-0.5">
            Please wait while we find the best available specialist
          </p>
        </div>
      )
    } else if (hasAnySpecialist && !assignedProfessional && !loadingAssignment) {
      return (
        <div className="mb-2 pb-2 border-b">
          <h4 className="font-semibold text-sm">
            Any Specialist
          </h4>
          <p className="text-xs text-gray-600">
            We'll assign the best available specialist
          </p>
        </div>
      )
    } else if (hasMultipleProfessionals || servicesWithAssigned.length > 0) {
      // Build distinct professional objects from resolved per-service pros
      const proMap = new Map()
      booking.services.forEach((service) => {
        const resolved = resolveServiceProObject(service)
        if (!resolved?.id) return
        const fullProfessional = specialists.find(
          (s) => String(s.id) === String(resolved.id)
        )
        const professionalWithImage = fullProfessional
          ? {
              ...resolved,
              image:
                fullProfessional.image ||
                fullProfessional.image_url ||
                resolved.image ||
                resolved.image_url,
              image_url:
                fullProfessional.image_url ||
                fullProfessional.image ||
                resolved.image_url ||
                resolved.image,
            }
          : resolved
        proMap.set(String(resolved.id), professionalWithImage)
      })
      const pros = [...proMap.values()]
      if (pros.length === 0) return null
      return (
        <div className="mb-2 pb-2 border-b">
          <h4 className="font-semibold text-sm mb-1">
            {pros.length} Professional{pros.length > 1 ? 's' : ''} Selected
          </h4>
          <div className="flex flex-wrap gap-1.5">
            {pros.map(pro => (
              <span
                key={pro.id}
                className="inline-flex items-center px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 text-[11px] font-medium border border-blue-200"
              >
                {pro.id === 'any' ? (
                  <i className="fas fa-users mr-1"></i>
                ) : (
                  <>
                    {pro.image || pro.image_url ? (
                      <img
                        src={pro.image || pro.image_url}
                        alt={pro.name}
                        className="w-4 h-4 rounded-full object-cover mr-1"
                      />
                    ) : (
                      <i className="fas fa-user mr-1"></i>
                    )}
                  </>
                )}
                {pro.name}
              </span>
            ))}
          </div>
        </div>
      )
    } else if (booking.specialist && booking.specialist.id !== 'any') {
      // Try to get full professional data from specialists array to ensure image is available
      const fullSpecialist = specialists.find(s => s.id === booking.specialist.id)
      const specialistWithImage = fullSpecialist ? {
        ...booking.specialist,
        image: fullSpecialist.image || fullSpecialist.image_url || booking.specialist.image || booking.specialist.image_url,
        image_url: fullSpecialist.image_url || fullSpecialist.image || booking.specialist.image_url || booking.specialist.image
      } : booking.specialist
      
      const specialistImage = specialistWithImage?.image || specialistWithImage?.image_url
      return (
        <div className="flex items-center mb-2 pb-2 border-b">
          {specialistImage ? (
            <img
              src={optimizeProfessionalImage(specialistImage, 'small')}
              alt={specialistWithImage?.name}
              className="w-8 h-8 rounded-full object-cover mr-2"
              loading="lazy"
              width="32"
              height="32"
              onError={(e) => {
                e.target.style.display = 'none'
                if (e.target.nextSibling) {
                  e.target.nextSibling.style.display = 'flex'
                }
              }}
            />
          ) : null}
          {!specialistImage && (
            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center mr-2">
              <i className="fas fa-user text-xs text-primary"></i>
            </div>
          )}
          <div className="min-w-0">
            <h4 className="font-semibold text-sm truncate">
              {specialistWithImage?.name}
            </h4>
            <p className="text-xs text-primary truncate">
              {specialistWithImage?.specialty || specialistWithImage?.role || 'Professional'}
            </p>
          </div>
        </div>
      )
    } else if (booking.specialist && booking.specialist.id === 'any') {
      // Handle "Any Professional" case at top level
      return (
        <div className="flex items-center mb-2 pb-2 border-b">
          <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center mr-2">
            <i className="fas fa-user-friends text-xs text-primary"></i>
          </div>
          <div>
            <h4 className="font-semibold text-sm">
              {booking.specialist?.name || 'Any Specialist'}
            </h4>
            <p className="text-xs text-primary">
              We'll assign the best available specialist
            </p>
          </div>
        </div>
      )
    }
    return null
  }

  // Services list with schedule
  const renderServicesList = () => {
    const serviceSchedule = getServiceReviewSchedule()
    return booking.services.map((rawService, index) => {
      const service = liveBookingService(rawService)
      const stillWantsAny =
        service.allowAnyProfessional === true ||
        service.professional?.id === 'any' ||
        service.selectedProfessional?.id === 'any'

      // Customer pick (Ahmad) must beat a stale auto-assign (Hina) after going back.
      const customerPick = stillWantsAny
        ? null
        : [service.professional, service.selectedProfessional].find(
            (pro) => pro?.id && pro.id !== 'any'
          )

      const autoFromService = [
        service.assignedProfessional,
        service.finalizedProfessional,
      ].find((pro) => pro?.id && pro.id !== 'any')

      const resolvedPro = customerPick || (stillWantsAny ? autoFromService : null) || [
        service.professional,
        service.selectedProfessional,
        service.assignedProfessional,
        service.finalizedProfessional,
      ].find((pro) => pro?.id && pro.id !== 'any')

      const explicitServiceProfessional = resolvedPro
        ? {
            ...resolvedPro,
            image: resolvedPro.image || resolvedPro.image_url || null,
            image_url: resolvedPro.image_url || resolvedPro.image || null,
          }
        : null

      // Auto-assigned professional for this service (from "Any Professional" flow)
      // Ignore sticky map entries once the customer picked a specific pro.
      const autoAssignedProfessional = stillWantsAny
        ? ((serviceAssignments[`${service.id || service.name}|${index}`] &&
            serviceAssignments[`${service.id || service.name}|${index}`].id)
            ? serviceAssignments[`${service.id || service.name}|${index}`]
            : (serviceAssignments[service.id] && serviceAssignments[service.id].id
              ? serviceAssignments[service.id]
              : autoFromService || null))
        : null

      const serviceProfessional = explicitServiceProfessional || autoAssignedProfessional || booking.specialist
      
      let professionalName = 'Any Specialist'
      let isAutoAssigned = false
      let professionalRole = null
      
      if (explicitServiceProfessional && explicitServiceProfessional.name) {
        professionalName = explicitServiceProfessional.name
        professionalRole = explicitServiceProfessional.role || explicitServiceProfessional.specialty || null
        isAutoAssigned = Boolean(stillWantsAny && (
          autoAssignedProfessional ||
          autoFromService
        ))
      } else {
        const isAnySpecialistForThisService =
          (!explicitServiceProfessional && (serviceProfessional?.id === 'any' || booking.specialist?.id === 'any' || serviceWantsAnyProfessional(service, booking.specialist?.id)))
        
        if (isAnySpecialistForThisService) {
          if (autoAssignedProfessional && autoAssignedProfessional.name) {
            professionalName = autoAssignedProfessional.name
            professionalRole = autoAssignedProfessional.role || autoAssignedProfessional.specialty || null
            isAutoAssigned = true
          } else if (assignedProfessional && assignedProfessional.name) {
            professionalName = assignedProfessional.name
            professionalRole = assignedProfessional.role || assignedProfessional.specialty || null
            isAutoAssigned = true
          } else if (serviceProfessional?.name && serviceProfessional.id !== 'any') {
            professionalName = serviceProfessional.name
            professionalRole = serviceProfessional.role || serviceProfessional.specialty || null
          } else if (booking.specialist?.name && booking.specialist.id !== 'any') {
            professionalName = booking.specialist.name
            professionalRole = booking.specialist.role || booking.specialist.specialty || null
          } else {
            professionalName = 'Any Specialist'
            professionalRole = null
          }
        } else if (serviceProfessional?.name) {
          professionalName = serviceProfessional.name
          professionalRole = serviceProfessional.role || serviceProfessional.specialty || null
        } else if (booking.specialist?.name && booking.specialist.id !== 'any') {
          professionalName = booking.specialist.name
          professionalRole = booking.specialist.role || booking.specialist.specialty || null
        }
      }
      const schedule = serviceSchedule.get(`${service.id ?? service.name}|${index}`)
      const scheduleParts = []
      scheduleParts.push(`with ${professionalName}`)
      if (schedule?.dayNumber) scheduleParts.push(`Day ${schedule.dayNumber}`)
      if (schedule?.date) scheduleParts.push(schedule.date)
      if (schedule?.start && schedule?.end) {
        scheduleParts.push(`${schedule.start} - ${schedule.end}`)
      } else if (service.duration) {
        scheduleParts.push(service.duration)
      }
      
      return (
        <div
          key={`${service.id ?? service.name}-d${service.day_number || 1}-${index}`}
          className="flex justify-between items-start text-sm pb-1.5 border-b border-gray-200/80 last:border-b-0 last:pb-0"
        >
          <div className="flex-1 min-w-0 pr-2">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium text-sm truncate">{service.name}</p>
              <span className="font-semibold text-sm whitespace-nowrap">{formatPriceDisplay(parseFloat(service.price || 0))}</span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {scheduleParts.join(' · ')}
              {professionalRole && professionalName !== 'Any Specialist' && professionalName !== 'Any Professional'
                ? ` (${professionalRole})`
                : ''}
            </p>
            {(isAutoAssigned || (explicitServiceProfessional && explicitServiceProfessional.id === 'any')) && (
              <div className="flex items-center gap-1 flex-wrap mt-0.5">
                {isAutoAssigned && (
                  <span className="inline-flex items-center px-1.5 py-0 rounded text-[10px] font-medium bg-blue-100 text-blue-700">
                    Auto Assigned
                  </span>
                )}
                {explicitServiceProfessional && explicitServiceProfessional.id === 'any' && (
                  <span className="inline-flex items-center px-1.5 py-0 rounded text-[10px] font-medium bg-gray-100 text-gray-700">
                    Any Professional
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )
    })
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Scrollable review content */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-0.5">
        <div className="bg-gray-50 rounded-lg p-2.5 mb-2">
          {/* Professional Summary */}
          {renderProfessionalHeader()}

          <div className="space-y-1.5 mb-2 pb-2 border-b">
            <h5 className="font-semibold text-xs text-gray-500 uppercase tracking-wide">
              Selected Service{booking.services.length > 1 ? 's' : ''}
            </h5>
            {renderServicesList()}
          </div>

          <div className="space-y-1 mb-2 pb-2 border-b text-xs">
            {booking.deal?.total_days > 1 ? (
              <div className="space-y-1">
                <p className="font-semibold text-slate-700 text-[10px] uppercase tracking-wider">
                  {booking.deal?.isDurationSplit ? 'Appointment days' : 'Package days'}
                </p>
                {(booking.daySelections || []).map((daySel, dIdx) => (
                  <div key={dIdx} className="flex justify-between gap-2">
                    <span className="text-gray-600">Day {dIdx + 1}</span>
                    <span className="text-right font-medium text-gray-900">
                      {daySel?.date} · {daySel?.time?.slot || 'Not scheduled'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex justify-between gap-3">
                <span className="text-gray-600">
                  {effectiveReviewDate || booking.date}
                  {booking.time?.slot ? ` · ${booking.time.slot}` : ''}
                </span>
                <span className="font-medium text-gray-900 whitespace-nowrap">
                  {calculateTotalDuration()}
                </span>
              </div>
            )}
          </div>

          {(quoteError || quoteLoading) && (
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
                  <p className="mt-1 text-xs text-red-700">
                    {quoteError}
                  </p>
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
            <div className="flex justify-between">
              <span className="text-gray-600">Subtotal</span>
              <span className="font-medium">{calculateSubtotal()}</span>
            </div>

            {discountValue > 0 && (
              <div className="flex justify-between text-green-600">
                <span>{discountLabel}</span>
                <span className="font-medium">
                  -{formatPriceDisplay(discountValue)}
                </span>
              </div>
            )}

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

            {isPackageReschedule && (
              <p className="text-[11px] text-gray-500 pt-1.5 border-t mt-1">
                {String(packageReschedule.paymentStatus || '').toLowerCase() === 'paid'
                  ? 'Original package payment is kept — you are not charged again.'
                  : 'Original payment method is kept for this package reschedule.'}
              </p>
            )}
          </div>

          {showPackageRescheduleFee && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                <i className="fas fa-receipt text-[11px]" aria-hidden="true" />
                <span>Reschedule fee</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-amber-900/80 flex items-center gap-1.5">
                  <span>
                    {packageRescheduleFeePct > 0
                      ? `${packageRescheduleFeePct}% salon fee`
                      : 'Salon fee'}
                  </span>
                </span>
                <span className="font-semibold text-amber-950">
                  {formatPriceDisplay(packageRescheduleFeeAmount)}
                </span>
              </div>
              <p className="text-[10px] text-amber-900/80">
                {isPackageCardPaid
                  ? 'Charged when you confirm — not included in package total.'
                  : 'Added to outstanding dues when you confirm — not included in package total. Pay anytime from Appointments or at the salon.'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Static Total + Payment — stays above footer actions */}
      <div className="flex-shrink-0 bg-white pt-2.5 border-t mt-1">
        <div className="flex justify-between text-sm font-bold mb-2 px-0.5">
          <span>{isPackageReschedule ? 'Package total' : 'Total'}</span>
          <span className="text-primary">{calculateTotal()}</span>
        </div>

        <h5 className="font-semibold mb-1 text-xs text-gray-500 uppercase tracking-wide">
          Payment
        </h5>
        {isPackageReschedule ? (
          <div className="space-y-2">
            <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="text-gray-600">
                  {(packageReschedule.paymentMethod || booking.paymentMethod) === 'card'
                    ? 'Package · Card'
                    : 'Package · Cash'}
                </span>
                <span className="font-semibold text-gray-900">
                  {String(packageReschedule.paymentStatus || '').toLowerCase() === 'paid'
                    ? 'Already paid'
                    : 'Unchanged'}
                </span>
              </div>
            </div>
            {showPackageRescheduleFee && (
              <div className="flex justify-between text-sm font-bold px-0.5">
                <span>Amount due</span>
                <span className="text-amber-700">
                  {formatPriceDisplay(packageRescheduleFeeAmount)}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="flex gap-1.5 bg-gray-100 p-0.5 rounded-lg">
            {cardPaymentsAvailable && getAllowedPaymentMethodsForOffer(booking.deal).includes('card') && (
              <button
                type="button"
                onClick={() =>
                  setBooking({ ...booking, paymentMethod: 'card' })
                }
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
            {getAllowedPaymentMethodsForOffer(booking.deal).includes('cash') && (
              <button
                type="button"
                onClick={() =>
                  setBooking({ ...booking, paymentMethod: 'cash' })
                }
                className={`w-full py-1.5 px-2 rounded-md border transition text-center text-xs font-medium ${
                  booking.paymentMethod === 'cash'
                    ? 'border-gray-800 bg-white shadow-sm'
                    : 'border-transparent bg-transparent hover:bg-white/70'
                }`}
              >
                <i className="fas fa-money-bill-wave mr-1.5 text-primary"></i>
                Cash
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default Step3Review
