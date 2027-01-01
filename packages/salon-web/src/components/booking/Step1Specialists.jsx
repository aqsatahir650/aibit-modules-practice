import React, { useEffect, useRef } from 'react'

/**
 * Step 1: Select Professional for each service.
 * Purely presentational — all state and handlers are passed from ServiceBookingModal.
 */
const Step1Specialists = ({
  booking,
  getServiceProfessional,
  getProfessionalsForService,
  selectProfessionalForService,
  professionalPickerIndex,
  setProfessionalPickerIndex,
}) => {
  const services = booking.services || []
  const focusIndex = Number(booking.cartEditFocusServiceIndex)
  const showOnlyFocused =
    Boolean(booking.editingCartItemId && booking.cartEditSingleService) &&
    Number.isFinite(focusIndex) &&
    focusIndex >= 0
  const visibleIndexes = showOnlyFocused
    ? [focusIndex]
    : services.map((_, index) => index)
  const openPickerRef = useRef(null)

  // Close dropdown when clicking outside it (still inside the modal is fine).
  useEffect(() => {
    if (professionalPickerIndex == null) return undefined

    const onPointerDown = (event) => {
      const node = openPickerRef.current
      if (node && !node.contains(event.target)) {
        setProfessionalPickerIndex(null)
      }
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
    }
  }, [professionalPickerIndex, setProfessionalPickerIndex])

  const renderServiceCard = (service, index) => {
    const current = getServiceProfessional(service)
    const options = getProfessionalsForService(service)
    const isUnstaffed = options.length === 0
    const isOpen = professionalPickerIndex === index
    const displayName =
      isUnstaffed
        ? 'Not available to book'
        : current?.id === 'any'
        ? 'Any Professional'
        : current?.name || 'Select professional'
    return (
      <div
        key={`${service.id || 'svc'}-d${service.day_number || 1}-${index}`}
        ref={isOpen ? openPickerRef : undefined}
        className="border border-gray-200 rounded-lg p-3 bg-gray-50 min-w-0"
      >
        <div className="flex items-start justify-between gap-2 mb-2">
          <p className="font-semibold text-sm text-gray-900 truncate">
            {Number(booking?.deal?.total_days) > 1
              ? `Day ${Number(service.day_number) || 1} · ${service.name}`
              : service.name}
          </p>
          {service.duration && (
            <p className="text-[10px] sm:text-xs text-gray-500 whitespace-nowrap">{service.duration}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => !isUnstaffed && setProfessionalPickerIndex(isOpen ? null : index)}
          disabled={isUnstaffed}
          className={`w-full flex items-center justify-between gap-2 bg-white border border-gray-200 rounded-lg px-3 py-2 text-left ${
            isUnstaffed ? 'opacity-70 cursor-not-allowed' : 'hover:border-primary transition'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            {current?.id === 'any' ? (
              <span className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                <i className="fas fa-user-friends text-primary text-xs"></i>
              </span>
            ) : current?.image || current?.image_url ? (
              <img
                src={current.image || current.image_url}
                alt=""
                className="w-8 h-8 rounded-full object-cover flex-shrink-0"
              />
            ) : (
              <span className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                <i className="fas fa-user text-primary text-xs"></i>
              </span>
            )}
            <span className="text-sm font-medium text-gray-900 truncate">{displayName}</span>
          </span>
          <i className={`fas fa-chevron-${isOpen ? 'up' : 'down'} text-gray-400 text-xs`}></i>
        </button>
        {isUnstaffed && (
          <p className="text-xs text-gray-500 mt-2">
            No specialist is assigned to this service at this location yet.
          </p>
        )}
        {isOpen && (
          <div className="mt-2 max-h-56 overflow-y-auto bg-white border border-gray-200 rounded-lg">
            {options.map((pro) => {
              const selected = (current?.id || null) === pro.id
              return (
                <button
                  key={pro.id}
                  type="button"
                  onClick={() => selectProfessionalForService(index, pro)}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-gray-50 ${
                    selected ? 'bg-primary/10 text-primary font-semibold' : ''
                  }`}
                >
                  {pro.id === 'any' ? (
                    <span className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <i className="fas fa-user-friends text-primary text-xs"></i>
                    </span>
                  ) : pro.image || pro.image_url ? (
                    <img
                      src={pro.image || pro.image_url}
                      alt=""
                      className="w-8 h-8 rounded-full object-cover flex-shrink-0"
                    />
                  ) : (
                    <span className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <i className="fas fa-user text-primary text-xs"></i>
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-gray-900">
                      {pro.id === 'any' ? 'Any Professional' : pro.name}
                    </span>
                    <span className="block text-[10px] text-gray-500">
                      {pro.id === 'any'
                        ? "We'll assign the best available specialist"
                        : pro.role || pro.specialty || 'Professional'}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  return (
    <div>
      <h3 className="text-xl sm:text-2xl font-bold mb-1">Select Professional</h3>
      <p className="text-xs sm:text-sm text-gray-600 mb-4">
        {showOnlyFocused
          ? 'Update the professional for this service, then save to cart.'
          : 'Choose a professional for each service. They can be different.'}
      </p>
      {(booking.deal?.title) && !booking.deal?.isDurationSplit && (
        <p className="text-xs sm:text-sm text-primary font-medium mb-3">
          {booking.deal.title}
          {booking.deal.discountPercent ? ` • ${booking.deal.discountPercent}% off` : ''}
        </p>
      )}
      {booking.deal?.isDurationSplit && booking.deal?.total_days > 1 && (
        <p className="text-xs sm:text-sm text-amber-800 font-medium mb-3">
          Multi-day booking · {booking.deal.total_days} days (not a package deal)
        </p>
      )}
      {visibleIndexes.length <= 1 ? (
        <div className="space-y-3 max-w-xl">
          {visibleIndexes.map((index) => renderServiceCard(services[index], index))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
          <div className="space-y-3 min-w-0">
            {visibleIndexes.map((index) =>
              index % 2 === 0 ? renderServiceCard(services[index], index) : null
            )}
          </div>
          <div className="space-y-3 min-w-0">
            {visibleIndexes.map((index) =>
              index % 2 === 1 ? renderServiceCard(services[index], index) : null
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default Step1Specialists
