import React, { useEffect, useRef } from 'react'

function safeImageSrc(value) {
  return typeof value === 'string' && value && value !== '[object Promise]' ? value : null
}

export default function TeamStep1Specialist({
  rescheduleMode,
  booking,
  setBooking,
  setStep,
  getFilteredSpecialists,
  handleAnySpecialistSelect,
  isAnySpecialist,
  formatPriceDisplay,
  rescheduleChoice,
  step,
  getServiceProfessional,
  getProfessionalsForService,
  selectProfessionalForService,
  professionalPickerIndex,
  setProfessionalPickerIndex,
}) {
  const openPickerRef = useRef(null)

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

  return (
    <>
      {step === 1 && !rescheduleMode && (
        <div>
          <h3 className="text-lg sm:text-xl font-bold mb-2">
            {rescheduleMode ? 'Change Professional' : 'Choose Your Specialist'}
          </h3>
          {!rescheduleMode && booking.services && booking.services.length > 0 && (
            <p className="text-xs sm:text-sm text-gray-600 mb-2">
              Specialists available for:{' '}
              <span className="font-semibold">{booking.services.map((s) => s.name).join(', ')}</span>
            </p>
          )}
          {rescheduleMode && booking.services && booking.services.length > 0 && (
            <p className="text-xs sm:text-sm text-gray-600 mb-2">
              Current services:{' '}
              <span className="font-semibold">{booking.services.map((s) => s.name).join(', ')}</span>
            </p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3">
            {getFilteredSpecialists().length > 0 && (
              <div
                onClick={handleAnySpecialistSelect}
                className={`bg-gray-50 rounded-lg p-2 sm:p-3 cursor-pointer hover:shadow-lg transition border-2 ${
                  isAnySpecialist()
                    ? 'ring-2 ring-secondary border-secondary'
                    : 'border-gray-200'
                }`}
              >
                <div className="w-full h-24 sm:h-32 overflow-hidden rounded-lg mb-2 bg-primary/10 flex items-center justify-center">
                  <i className="fas fa-user-friends text-3xl sm:text-4xl text-primary"></i>
                </div>
                <h4 className="font-bold text-xs sm:text-sm mb-1">Any Specialist</h4>
                <p className="text-[10px] sm:text-xs text-primary mb-1">
                  We'll assign the best available specialist
                </p>
                <div className="flex items-center text-[10px] sm:text-xs">
                  <i className="fas fa-check-circle text-green-500 mr-1"></i>
                  <span className="text-gray-600">Available</span>
                </div>
              </div>
            )}

            {getFilteredSpecialists().length > 0 ? (
              getFilteredSpecialists().map((specialist) => {
                const imageSrc = safeImageSrc(specialist.image || specialist.image_url)
                return (
                  <div
                    key={specialist.id}
                    onClick={() => setBooking({ ...booking, specialist })}
                    className={`bg-gray-50 rounded-lg p-2 sm:p-3 cursor-pointer hover:shadow-lg transition border-2 ${
                      booking.specialist?.id === specialist.id
                        ? 'ring-2 ring-primary border-primary bg-primary/5'
                        : 'border-gray-200'
                    }`}
                  >
                    <div className="w-full h-24 sm:h-32 overflow-hidden rounded-lg mb-2">
                      {imageSrc ? (
                        <img
                          src={imageSrc}
                          alt={specialist.name}
                          className="w-full h-full object-cover object-top"
                          onError={(e) => {
                            e.target.style.display = 'none'
                            if (e.target.nextSibling) {
                              e.target.nextSibling.style.display = 'flex'
                            }
                          }}
                        />
                      ) : null}
                      {!imageSrc && (
                        <div className="w-full h-full bg-primary/10 flex items-center justify-center">
                          <i className="fas fa-user text-3xl sm:text-4xl text-primary"></i>
                        </div>
                      )}
                    </div>
                    <h4 className="font-bold text-xs sm:text-sm mb-1">{specialist.name}</h4>
                    <p className="text-[10px] sm:text-xs text-primary mb-1">
                      {specialist.role || specialist.specialty}
                    </p>
                    {typeof formatPriceDisplay === 'function' && specialist.price != null ? (
                      <p className="text-[10px] text-gray-500 mb-1">
                        {formatPriceDisplay(specialist.price)}
                      </p>
                    ) : null}
                    <div className="flex items-center text-[10px] sm:text-xs">
                      <div className="flex text-yellow-400">
                        {[...Array(5)].map((_, i) => (
                          <i
                            key={i}
                            className={`text-[8px] sm:text-xs ${
                              i < Math.floor(specialist.rating || 0) ? 'fas fa-star' : 'far fa-star'
                            }`}
                          ></i>
                        ))}
                      </div>
                      <span className="ml-1 text-gray-600">
                        {specialist.rating != null
                          ? Number(specialist.rating || 0).toFixed(1)
                          : '0.0'}
                      </span>
                    </div>
                  </div>
                )
              })
            ) : (
              <div className="col-span-full text-center py-8">
                <p className="text-gray-600 mb-4">
                  No specialists available for the selected service at the moment.
                </p>
                <button
                  onClick={() => {
                    setBooking({ ...booking, services: [] })
                    setStep(1)
                  }}
                  className="brand-btn px-4 py-2 rounded-lg shadow-sm transition"
                >
                  Select Different Service
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {rescheduleMode && step === 1 && rescheduleChoice === 'professional' && (
        <div>
          <h3 className="text-lg sm:text-xl font-bold mb-2">Change Professional</h3>
          <p className="text-xs sm:text-sm text-gray-600 mb-4">
            Choose a professional for each service. They can be different.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            {(booking.services || []).map((service, index) => {
              const current =
                typeof getServiceProfessional === 'function' ? getServiceProfessional(service) : null
              const options =
                typeof getProfessionalsForService === 'function'
                  ? getProfessionalsForService(service)
                  : []
              const isUnstaffed = options.length === 0
              const isOpen = professionalPickerIndex === index
              const displayName = isUnstaffed
                ? 'Not available to book'
                : current?.id === 'any'
                  ? 'Any Specialist'
                  : current?.name || 'Select professional'
              const currentImage = safeImageSrc(current?.image || current?.image_url)
              return (
                <div
                  key={service.id || index}
                  ref={isOpen ? openPickerRef : undefined}
                  className="border border-gray-200 rounded-lg p-3 bg-gray-50 min-w-0 self-start w-full"
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <p className="font-semibold text-sm text-gray-900 truncate">{service.name}</p>
                    {service.duration && (
                      <p className="text-[10px] sm:text-xs text-gray-500 whitespace-nowrap">
                        {service.duration}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      !isUnstaffed && setProfessionalPickerIndex(isOpen ? null : index)
                    }
                    disabled={isUnstaffed}
                    className={`w-full flex items-center justify-between gap-2 bg-white border border-gray-200 rounded-lg px-3 py-2 text-left ${
                      isUnstaffed ? 'opacity-70 cursor-not-allowed' : 'hover:border-primary transition'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {currentImage ? (
                        <img
                          src={currentImage}
                          alt=""
                          className="w-8 h-8 rounded-full object-cover flex-shrink-0"
                        />
                      ) : (
                        <span className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                          <i className="fas fa-user text-primary text-xs"></i>
                        </span>
                      )}
                      <span className="text-sm font-medium text-gray-900 truncate">
                        {displayName}
                      </span>
                    </span>
                    <i className={`fas fa-chevron-${isOpen ? 'up' : 'down'} text-gray-400 text-xs`}></i>
                  </button>
                  {isUnstaffed && (
                    <p className="text-xs text-gray-500 mt-2">
                      No specialist is assigned to this service at this location yet.
                    </p>
                  )}
                  {isOpen && (
                    <div className="mt-2 max-h-48 overflow-y-auto bg-white border border-gray-200 rounded-lg">
                      {options.map((pro) => {
                        const selected =
                          (current?.id || null) === (pro.id === 'any' ? 'any' : pro.id) ||
                          (!current && pro.id === 'any')
                        const proImage = safeImageSrc(pro.image || pro.image_url)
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
                            ) : proImage ? (
                              <img
                                src={proImage}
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
                                {pro.id === 'any' ? 'Any Specialist' : pro.name}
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
            })}
          </div>
        </div>
      )}
    </>
  )
}
