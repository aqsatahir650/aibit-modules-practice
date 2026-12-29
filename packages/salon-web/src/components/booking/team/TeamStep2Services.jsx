import React from 'react'

export default function TeamStep2Services({
  step,
  rescheduleMode,
  booking,
  onContinueFromServices,
  getFilteredServices,
  toggleService,
  isServiceSelected,
  formatPriceDisplay,
  setStep,
}) {
  return (
    <>
          {step === 2 && !rescheduleMode && (
            <div>
              <h3 className="text-lg sm:text-xl font-bold mb-2">
                Select Services
              </h3>
              {booking.specialist && (
                <p className="text-xs sm:text-sm text-gray-600 mb-2">
                  Services available with <span className="font-semibold">{booking.specialist.name}</span>
                  {typeof onContinueFromServices === 'function' && (
                    <span className="block mt-1 text-gray-500">
                      These are added to your shared cart — services with other professionals stay selected.
                    </span>
                  )}
                </p>
              )}
              <div className="space-y-2">
                {getFilteredServices().length > 0 ? (
                  getFilteredServices().map((category) => (
                    <div key={category.id}>
                      <h4 className="font-bold text-sm sm:text-base mb-2">
                        {category.name}
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-2">
                        {category.services.map((service) => (
                          <div
                            key={service.id}
                            onClick={() => toggleService(service)}
                            className={`bg-gray-50 rounded-lg p-2 sm:p-3 cursor-pointer hover:shadow-md transition border-2 ${
                              isServiceSelected(service.id)
                                ? 'ring-2 ring-secondary bg-gray-100 border-secondary'
                                : 'border-gray-200'
                            }`}
                          >
                            <div className="flex justify-between items-start mb-1">
                              <h5 className="font-semibold text-xs sm:text-sm">
                                {service.name}
                              </h5>
                              <span className="font-bold text-primary text-xs sm:text-sm">
                                {formatPriceDisplay(parseFloat(service.price || 0))}
                              </span>
                            </div>
                            {service.description && (
                            <p className="text-[10px] sm:text-xs text-gray-600 mb-1 line-clamp-2">
                              {service.description}
                            </p>
                            )}
                            <span className="text-[10px] sm:text-xs text-gray-500">
                              <i className="far fa-clock mr-1"></i>
                              {service.duration}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-center py-8">
                    <p className="text-gray-600 mb-4">
                      No services available for this specialist at the moment.
                    </p>
                    <button
                      onClick={() => setStep(1)}
                      className="brand-btn px-4 py-2 rounded-lg shadow-sm transition"
                    >
                      Choose Different Specialist
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
          
    </>
  )
}
