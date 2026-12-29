import React from 'react'
import { formatPrice, formatPriceFrom } from '../../utils/currencyUtils'
import { useCurrency } from '../../contexts/CurrencyContext'
import { getBookingProfessionalDisplay } from './dashboardUtils'
import { optimizeProfessionalImage } from '../../utils/imageUtils'

const FavoritesTab = ({
  favoriteTab,
  setFavoriteTab,
  favoriteServices,
  favoriteSpecialists,
  favoriteServicesWithAssociations,
  favoriteProfessionalsWithAssociations,
  favoriteAppointments,
  categories,
  currency,
  toggleFavorite,
  onBookNow,
  setSelectedFavoriteSpecialist,
  setShowFavoriteModal,
  navigate,
  onCloseSidebar,
  setBookingData,
  setShowServiceBooking,
  setServiceBookingStep,
  onRemoveFavoriteAppointment
}) => {
  // Some appointment payloads may contain raw numeric prices; always format with user's currency.
  const { currency: selectedCurrency } = useCurrency()
  const parseDurationMinutes = (duration, fallback = 60) => {
    if (typeof duration === 'number' && Number.isFinite(duration)) return duration
    if (typeof duration === 'string') {
      const match = duration.match(/\d+/)
      if (match) {
        const minutes = parseInt(match[0], 10)
        return Number.isFinite(minutes) ? minutes : fallback
      }
    }
    return fallback
  }

  const parsePriceNumber = (value, fallback = 0) => {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string') {
      // Extract first numeric value, supports formats like "from $ 12.00" or "Rs. 1,234"
      const cleaned = value.replace(/,/g, '')
      const match = cleaned.match(/-?\d+(\.\d+)?/)
      if (match) {
        const num = parseFloat(match[0])
        return Number.isFinite(num) ? num : fallback
      }
    }
    return fallback
  }

  const servicesToDisplay = (favoriteServices && favoriteServices.length > 0)
    ? favoriteServices
    : (favoriteServicesWithAssociations || [])

  const specialistsToDisplay = (favoriteSpecialists && favoriteSpecialists.length > 0)
    ? favoriteSpecialists
    : (favoriteProfessionalsWithAssociations || [])

  return (
    <div className="p-4 sm:p-6">
      {/* Tab Navigation */}
      <div className="flex gap-2 mb-6 bg-gray-100/50 rounded-xl p-1.5">
        <button
          onClick={() => setFavoriteTab('services')}
          className={`flex-1 px-4 py-2.5 font-semibold text-sm rounded-lg transition-all duration-200 ${
            favoriteTab === 'services'
              ? 'bg-white text-primary shadow-md'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <i className={`fas ${favoriteTab === 'services' ? 'fa-spa' : 'fa-spa'} mr-2`}></i>
          Services
        </button>
        <button
          onClick={() => setFavoriteTab('staff')}
          className={`flex-1 px-4 py-2.5 font-semibold text-sm rounded-lg transition-all duration-200 ${
            favoriteTab === 'staff'
              ? 'bg-white text-primary shadow-md'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <i className={`fas ${favoriteTab === 'staff' ? 'fa-users' : 'fa-users'} mr-2`}></i>
          Professionals
        </button>
        <button
          onClick={() => setFavoriteTab('appointments')}
          className={`flex-1 px-4 py-2.5 font-semibold text-sm rounded-lg transition-all duration-200 ${
            favoriteTab === 'appointments'
              ? 'bg-white text-primary shadow-md'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <i className={`fas ${favoriteTab === 'appointments' ? 'fa-calendar-check' : 'fa-calendar-check'} mr-2`}></i>
          Appointments
        </button>
      </div>

      {favoriteTab === 'services' ? (
        servicesToDisplay.length === 0 ? (
          <div className="text-center py-16 px-4">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-gradient-to-br from-purple-100 to-pink-100 mb-4">
              <i className="far fa-heart text-3xl text-purple-400"></i>
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">No favorite services yet</h3>
            <p className="text-sm text-gray-500 max-w-sm mx-auto">Tap the heart icon on any service to save it here for quick access.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {servicesToDisplay.map((service) => {
              // Get associated professional if available
              const associatedProfessional = service.associatedProfessional || null
              // Find the category for this service
              const serviceCategory = categories.find(cat => 
                cat.services?.some(s => String(s.id) === String(service.id))
              )
              
              // Normalize service data to handle different property names
              const getServiceDuration = () => {
                if (service.duration) {
                  // Already formatted like "50 min"
                  return service.duration
                }
                if (service.duration_minutes) {
                  // Number of minutes
                  return `${service.duration_minutes} min`
                }
                return 'N/A'
              }
              
              const getServicePrice = () => {
                if (service.price !== undefined && service.price !== null) {
                  return parseFloat(service.price)
                }
                if (service.price_from !== undefined && service.price_from !== null) {
                  return parseFloat(service.price_from)
                }
                if (service.base_price !== undefined && service.base_price !== null) {
                  return parseFloat(service.base_price)
                }
                return 0
              }
              
              const isServiceDeactivated = Boolean(service.isDeactivated || service.is_active === 0 || service.is_active === false)
              const isAssociatedProDeactivated = Boolean(
                service.associatedProfessionalDeactivated ||
                (associatedProfessional && (associatedProfessional.isDeactivated || associatedProfessional.is_active === 0 || associatedProfessional.is_active === false))
              )
              const isBookingBlocked = isServiceDeactivated
              const isProOnlyDeactivated = !isServiceDeactivated && isAssociatedProDeactivated

              return (
                <div key={service.id} className="group bg-white rounded-xl shadow-sm border border-gray-100 hover:shadow-lg hover:border-purple-200 transition-all duration-200 overflow-hidden">
                  <div className="p-5">
                    <div className="flex justify-between items-start mb-3">
                      <div className="flex-1 pr-3">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <h3 className={`font-bold text-lg ${isServiceDeactivated ? 'text-gray-500' : 'text-gray-900'}`}>{service.name}</h3>
                          {isServiceDeactivated && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-600 border border-gray-300">
                              Unavailable
                            </span>
                          )}
                          <button
                            onClick={() => toggleFavorite('services', service.id)}
                            className="w-7 h-7 rounded-full bg-red-50 text-red-500 flex items-center justify-center hover:bg-red-100 active:scale-95 transition-all duration-200 opacity-100 md:opacity-0 md:group-hover:opacity-100"
                            aria-label="Remove favorite service"
                          >
                            <i className="fas fa-heart text-xs"></i>
                          </button>
                        </div>
                        {serviceCategory && (
                          <p className="text-xs text-purple-600 font-medium mb-2">{serviceCategory.name}</p>
                        )}
                        {/* Show associated professional if available */}
                        {associatedProfessional && (
                          <div className="flex items-center gap-2 mt-2">
                            <div className={`flex items-center gap-2 px-2 py-1 rounded-lg ${isAssociatedProDeactivated ? 'bg-gray-100 text-gray-500 border border-gray-200' : 'bg-purple-50'}`}>
                              {associatedProfessional.image || associatedProfessional.image_url ? (
                                <img
                                  src={associatedProfessional.image || associatedProfessional.image_url}
                                  alt={associatedProfessional.name}
                                  className={`w-6 h-6 rounded-full object-cover ${isAssociatedProDeactivated ? 'grayscale' : ''}`}
                                  onError={(e) => {
                                    e.target.style.display = 'none'
                                  }}
                                />
                              ) : (
                                <div className={`w-6 h-6 rounded-full flex items-center justify-center ${isAssociatedProDeactivated ? 'bg-gray-200' : 'bg-purple-200'}`}>
                                  <i className={`fas fa-user text-xs ${isAssociatedProDeactivated ? 'text-gray-500' : 'text-purple-600'}`}></i>
                                </div>
                              )}
                              <span className={`text-xs font-medium ${isAssociatedProDeactivated ? 'text-gray-500' : 'text-purple-700'}`}>
                                {associatedProfessional.name}
                              </span>
                              {isAssociatedProDeactivated && (
                                <span className="text-[10px] font-semibold text-gray-500 bg-gray-200 px-1.5 py-0.5 rounded">
                                  Unavailable
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                    {service.description && (
                      <p className="text-sm text-gray-600 mb-4 line-clamp-2">{service.description}</p>
                    )}
                    <div className="flex items-center justify-between pt-3 border-t border-gray-100">
                      <div className="flex items-center gap-4 text-sm">
                        <span className="text-gray-500"><i className="far fa-clock mr-1.5"></i>{getServiceDuration()}</span>
                        <span className="text-primary font-bold text-base">{formatPriceFrom(getServicePrice(), currency)}</span>
                      </div>
                      <button
                        disabled={isBookingBlocked}
                        onClick={() => {
                          if (isBookingBlocked) {
                            alert('This service is currently unavailable.')
                            return
                          }

                          // Close sidebar first
                          if (onCloseSidebar) {
                            onCloseSidebar()
                          }
                          
                          // Prepare service data with associated professional
                          const serviceData = {
                            ...service,
                            // Ensure we have the required fields
                            duration: getServiceDuration(),
                            // IMPORTANT: keep booking data numeric, let modal format it for display
                            price: getServicePrice(),
                            price_from: getServicePrice(),
                            duration_minutes: parseDurationMinutes(service.duration_minutes ?? getServiceDuration(), 60),
                            group: serviceCategory?.name || service.category_name || 'Featured',
                            category_id: serviceCategory?.id || service.category_id || null,
                            category_name: serviceCategory?.name || service.category_name || null,
                            // Clear professional if deactivated so user picks a new one
                            professional: isProOnlyDeactivated ? null : associatedProfessional,
                            professional_id: isProOnlyDeactivated ? null : (associatedProfessional?.id || null)
                          }
                          
                          if (isProOnlyDeactivated) {
                            setTimeout(() => {
                              if (setBookingData && setShowServiceBooking && setServiceBookingStep) {
                                setBookingData({
                                  services: [serviceData],
                                  specialist: null,
                                  date: '',
                                  time: null,
                                  paymentMethod: 'card',
                                  discountCode: '',
                                  discount: 0
                                })
                                setServiceBookingStep(1)
                                setShowServiceBooking(true)
                              }
                            }, 150)
                          } else if (associatedProfessional && setBookingData && setShowServiceBooking && setServiceBookingStep) {
                            setTimeout(() => {
                              // Set booking data with service and professional pre-selected
                              setBookingData({
                                services: [serviceData],
                                specialist: associatedProfessional,
                                date: '',
                                time: null,
                                paymentMethod: 'card',
                                discountCode: '',
                                discount: 0
                              })
                              // Open booking modal at step 2 (date/time selection)
                              setServiceBookingStep(2)
                              setShowServiceBooking(true)
                            }, 150)
                          } else {
                            // Small delay to allow sidebar close animation
                            setTimeout(() => {
                              // Navigate to home page with service data
                              if (navigate) {
                                navigate('/', { 
                                  state: { 
                                    bookService: serviceData,
                                    scrollTo: 'services',
                                    scrollNonce: Date.now(),
                                  } 
                                })
                              } else if (onBookNow) {
                                onBookNow()
                              }
                            }, 150)
                          }
                        }}
                        className={
                          isBookingBlocked
                            ? "px-4 py-2 bg-gray-100 text-gray-400 rounded-lg cursor-not-allowed font-medium text-sm border border-gray-200"
                            : "brand-btn px-4 py-2 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-lg hover:from-purple-700 hover:to-pink-700 font-medium text-sm shadow-md hover:shadow-lg transform hover:scale-105 active:scale-95 transition-all duration-200 flex items-center gap-1.5"
                        }
                      >
                        {isServiceDeactivated ? (
                          'Unavailable'
                        ) : isProOnlyDeactivated ? (
                          <>
                            <i className="fas fa-user-edit text-xs"></i>
                            <span>Replace and Book</span>
                          </>
                        ) : (
                          'Book Now'
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )
      ) : favoriteTab === 'staff' ? (
        specialistsToDisplay.length === 0 ? (
          <div className="text-center py-16 px-4">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-gradient-to-br from-purple-100 to-pink-100 mb-4">
              <i className="far fa-heart text-3xl text-purple-400"></i>
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">No favorite professionals yet</h3>
            <p className="text-sm text-gray-500 max-w-sm mx-auto">Tap the heart icon on any professional to save them here for quick access.</p>
        </div>
      ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {specialistsToDisplay.map((specialist) => {
            // Get associated services if available
            const associatedServices = specialist.associatedServices || []
            
            const isStaffDeactivated = Boolean(specialist.isDeactivated || specialist.is_active === 0 || specialist.is_active === false)

            return (
            <div
              key={specialist.id}
              className="group bg-white rounded-xl overflow-hidden shadow-sm border border-gray-100 hover:shadow-lg hover:border-purple-200 transition-all duration-200"
            >
              <div className="relative h-40 overflow-hidden">
                <img
                  src={optimizeProfessionalImage(specialist.image_url || specialist.image, 'medium')}
                  alt={specialist.name}
                  className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ${isStaffDeactivated ? 'grayscale opacity-75' : ''}`}
                  loading="lazy"
                  width="400"
                  height="160"
                  onError={(e) => {
                    e.target.src = 'https://via.placeholder.com/400x300?text=No+Image'
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-transparent"></div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleFavorite('specialists', specialist.id)
                    }}
                  className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/90 backdrop-blur-sm text-red-500 flex items-center justify-center hover:bg-white hover:scale-110 active:scale-95 transition-all duration-200 shadow-md"
                    aria-label="Remove favorite specialist"
                  >
                  <i className="fas fa-heart text-xs"></i>
                  </button>
              </div>
              <div className="p-4">
                <div className="mb-3">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <h3 className={`font-bold text-lg ${isStaffDeactivated ? 'text-gray-500' : 'text-gray-900'}`}>
                      {specialist.name}
                    </h3>
                    {isStaffDeactivated && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-600 border border-gray-300">
                        Deactivated
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-purple-600 font-medium mb-2">
                    {specialist.specialty || specialist.role}
                  </p>
                  {/* Show associated services if available */}
                  {associatedServices && associatedServices.length > 0 && (
                    <div className="mt-2">
                      <p className="text-xs text-gray-500 mb-1.5">Selected Services:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {associatedServices.slice(0, 3).map((service, idx) => (
                          <span
                            key={service.id || idx}
                            className="inline-flex items-center px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 text-xs font-medium border border-purple-200"
                          >
                            {service.name || 'Service'}
                          </span>
                        ))}
                        {associatedServices.length > 3 && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-purple-100 text-purple-700 text-xs font-medium border border-purple-200">
                            +{associatedServices.length - 3} more
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex items-center mb-4">
                  <div className="flex text-yellow-400 text-xs">
                    {[...Array(5)].map((_, i) => (
                      <i
                        key={i}
                        className={
                          i < Math.floor(specialist.rating || 0)
                            ? 'fas fa-star'
                            : 'far fa-star'
                        }
                      ></i>
                    ))}
                  </div>
                  <span className="ml-2 text-xs text-gray-500">
                    {Number(specialist.rating || 0).toFixed(1)}
                    {(specialist.reviewCount > 0 || specialist.reviews > 0)
                      ? ` (${specialist.reviewCount || specialist.reviews} reviews)`
                      : ''}
                  </span>
                </div>
                <button
                  disabled={isStaffDeactivated}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (isStaffDeactivated) {
                      alert('This specialist is currently unavailable.')
                      return
                    }
                    
                    // Close sidebar first
                    if (onCloseSidebar) {
                      onCloseSidebar()
                    }
                    
                    // If we have associated services, skip to date/time step
                    if (associatedServices.length > 0 && setBookingData && setShowServiceBooking && setServiceBookingStep) {
                      setTimeout(() => {
                        // Prepare services with professional
                        const servicesWithProfessional = associatedServices.map(service => ({
                          ...service,
                          professional: specialist,
                          professional_id: specialist.id,
                          duration: typeof service.duration === 'string'
                            ? service.duration
                            : `${parseDurationMinutes(service.duration_minutes ?? service.duration, 60)} min`,
                          duration_minutes: parseDurationMinutes(service.duration_minutes ?? service.duration, 60),
                          price: parsePriceNumber(service.price ?? service.price_from ?? 0, 0),
                          price_from: parsePriceNumber(service.price_from ?? service.price ?? 0, 0)
                        }))
                        
                        // Set booking data with services and professional pre-selected
                        setBookingData({
                          services: servicesWithProfessional,
                          specialist: specialist,
                          date: '',
                          time: null,
                          paymentMethod: 'card',
                          discountCode: '',
                          discount: 0
                        })
                        // Open booking modal at step 2 (date/time selection)
                        setServiceBookingStep(2)
                        setShowServiceBooking(true)
                      }, 150)
                    } else {
                    // Prepare specialist data similar to FreshaApp
                    const specialistData = {
                      ...specialist,
                      // Normalize image field
                      image: specialist.image || specialist.image_url || null,
                      image_url: specialist.image_url || specialist.image || null,
                      specializations: specialist.specializations || [specialist.role] || [specialist.specialty] || ['Featured']
                    }
                    
                      // Small delay to allow sidebar close animation
                      setTimeout(() => {
                    // Navigate to home page with specialist data
                    if (navigate) {
                      navigate('/', { 
                        state: { 
                          bookSpecialist: specialistData.id,
                          specialist: specialistData,
                          scrollTo: 'services',
                          scrollNonce: Date.now(),
                        } 
                      })
                    } else if (onBookNow) {
                      // Fallback to onBookNow if navigate not available
                      onBookNow()
                        }
                      }, 150)
                    }
                  }}
                  className={
                    isStaffDeactivated
                      ? "w-full bg-gray-100 text-gray-400 py-2.5 px-4 rounded-lg cursor-not-allowed font-medium text-sm border border-gray-200"
                      : "brand-btn w-full bg-gradient-to-r from-purple-600 to-pink-600 text-white py-2.5 px-4 rounded-lg hover:from-purple-700 hover:to-pink-700 font-medium text-sm shadow-md hover:shadow-lg transform hover:scale-105 active:scale-95 transition-all duration-200"
                  }
                >
                  {isStaffDeactivated ? 'Unavailable' : 'Book Now'}
                </button>
              </div>
            </div>
            )
          })}
          </div>
        )
      ) : favoriteTab === 'appointments' ? (
        (favoriteAppointments && Array.isArray(favoriteAppointments) && favoriteAppointments.length > 0) ? (
          <div className="grid grid-cols-1 gap-4">
            {favoriteAppointments.map((favAppointment) => {
              // Handle both direct appointment_data and nested structure
              const appointmentData = favAppointment.appointment_data || favAppointment || {}
              const appointmentServices = appointmentData.services || []
              const appointmentSpecialist = appointmentData.specialist || appointmentData.professional || null
              const appointmentProfessionalDisplay = getBookingProfessionalDisplay({
                ...appointmentData,
                services: appointmentServices,
                professionalData:
                  appointmentData.professionalData ||
                  appointmentData.professional_data ||
                  appointmentData.professional_data_json ||
                  null,
                specialist: appointmentSpecialist
              })

              // Unique assigned pros (per-service first) for accurate multi-pro status
              const assignedPros = []
              const seenProKeys = new Set()
              const pushPro = (pro) => {
                if (!pro || pro.id === 'any') return
                const key = String(pro.id || pro.name || '')
                if (!key || seenProKeys.has(key)) return
                seenProKeys.add(key)
                assignedPros.push(pro)
              }
              appointmentServices.forEach((s) => {
                pushPro(s.selectedProfessional || s.assignedProfessional || s.professional)
              })
              if (assignedPros.length === 0) pushPro(appointmentSpecialist)

              const hasDeactivatedServices = Boolean(
                favAppointment.hasDeactivatedServices ||
                appointmentData.hasDeactivatedServices ||
                (appointmentServices.length > 0 &&
                  appointmentServices.some(
                    (s) => s.isDeactivated || s.is_active === 0 || s.is_active === false
                  ))
              )

              const hasDeactivatedProfessional = Boolean(
                assignedPros.some(
                  (p) => p.isDeactivated || p.is_active === 0 || p.is_active === false
                ) ||
                appointmentServices.some((s) => s.needsProfessionalReplacement)
              )

              const isServiceUnavailable = hasDeactivatedServices
              const isProOnlyDeactivated = !hasDeactivatedServices && hasDeactivatedProfessional
              const activeAssignedPro =
                assignedPros.find(
                  (p) => !p.isDeactivated && p.is_active !== 0 && p.is_active !== false
                ) || null

              return (
                <div key={favAppointment.id} className="group bg-white rounded-xl shadow-sm border border-gray-100 hover:shadow-lg hover:border-purple-200 transition-all duration-200 overflow-hidden">
                  <div className="p-5">
                    <div className="flex justify-between items-start mb-3">
                      <div className="flex-1 pr-3">
                        <div className="flex items-center gap-2 mb-2 flex-wrap">
                          <h3 className={`font-bold text-lg ${isServiceUnavailable ? 'text-gray-500' : 'text-gray-900'}`}>Favorite Appointment</h3>
                          {isServiceUnavailable && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-600 border border-gray-300">
                              Unavailable
                            </span>
                          )}
                          {isProOnlyDeactivated && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                              Specialist Unavailable
                            </span>
                          )}
                        </div>
                        {assignedPros.length > 0 ? (
                          <div className="flex items-center gap-2 mb-2 flex-wrap">
                            <p className={`text-sm font-medium ${isServiceUnavailable ? 'text-gray-400' : 'text-purple-600'}`}>
                              {assignedPros.map((pro, idx) => {
                                const proDown = Boolean(
                                  pro.isDeactivated || pro.is_active === 0 || pro.is_active === false
                                )
                                return (
                                  <span key={String(pro.id || pro.name || idx)}>
                                    {idx > 0 ? ', ' : ''}
                                    <span className={proDown ? 'text-gray-400 line-through' : ''}>
                                      {pro.name || 'Specialist'}
                                    </span>
                                  </span>
                                )
                              })}
                            </p>
                            {isProOnlyDeactivated && (
                              <span className="text-[10px] font-semibold text-gray-500 bg-gray-100 border border-gray-200 px-1.5 py-0.5 rounded">
                                Unavailable
                              </span>
                            )}
                          </div>
                        ) : (
                          <p className={`text-sm font-medium mb-2 ${isServiceUnavailable ? 'text-gray-400' : 'text-purple-600'}`}>
                            {appointmentProfessionalDisplay || appointmentSpecialist?.name || 'Any Specialist'}
                          </p>
                        )}
                      </div>
                      <button
                        onClick={async () => {
                          if (!onRemoveFavoriteAppointment) return
                          try {
                            await onRemoveFavoriteAppointment(favAppointment.id)
                          } catch (error) {
                            console.error('Error removing favorite appointment:', error)
                          }
                        }}
                        className="w-7 h-7 rounded-full bg-red-50 text-red-500 flex items-center justify-center hover:bg-red-100 active:scale-95 transition-all duration-200 opacity-100 md:opacity-0 md:group-hover:opacity-100"
                        aria-label="Remove favorite appointment"
                      >
                        <i className="fas fa-heart text-xs"></i>
                      </button>
                    </div>
                    
                    <div className="space-y-2 mb-4">
                      <p className="text-sm font-semibold text-gray-700">Services:</p>
                      {appointmentServices.map((service, idx) => {
                        const serviceDeactivated = Boolean(service.isDeactivated || service.is_active === 0 || service.is_active === false)
                        return (
                          <div key={idx} className="text-sm text-gray-600 flex items-center justify-between">
                            <span className={serviceDeactivated ? 'line-through text-gray-400' : ''}>
                              • {service.name || 'Service'}
                              {serviceDeactivated && (
                                <span className="ml-1.5 no-underline text-xs text-red-500 font-normal">(Unavailable)</span>
                              )}
                            </span>
                            {service.price && (
                              <span className={`font-semibold ${serviceDeactivated ? 'text-gray-400' : 'text-primary'}`}>
                                {formatPrice(parseFloat(service.price || 0), selectedCurrency)}
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                    
                    <button
                      disabled={isServiceUnavailable}
                      onClick={() => {
                        if (isServiceUnavailable) {
                          alert('This appointment cannot be booked because one or more services are currently unavailable.')
                          return
                        }

                        if (onCloseSidebar) {
                          onCloseSidebar()
                        }
                        
                        setTimeout(() => {
                          if (setBookingData && setShowServiceBooking && setServiceBookingStep) {
                            const normalizedAppointmentServices = (appointmentServices || []).map((s) => {
                              const assigned =
                                s.selectedProfessional ||
                                s.assignedProfessional ||
                                s.professional ||
                                appointmentSpecialist ||
                                null
                              const proDown = Boolean(
                                s.needsProfessionalReplacement ||
                                assigned?.isDeactivated ||
                                assigned?.is_active === 0 ||
                                assigned?.is_active === false
                              )
                              // Keep active pros; clear only deactivated ones for Replace flow
                              const keptPro = isProOnlyDeactivated && proDown ? null : assigned
                              return {
                                ...s,
                                duration: typeof s.duration === 'string'
                                  ? s.duration
                                  : (s.duration_minutes
                                      ? `${parseDurationMinutes(s.duration_minutes, 60)} min`
                                      : (typeof s.duration === 'number'
                                          ? `${parseDurationMinutes(s.duration, 60)} min`
                                          : '60 min')),
                                duration_minutes: parseDurationMinutes(s.duration_minutes ?? s.duration, 60),
                                price: parsePriceNumber(s.price ?? s.price_from ?? 0, 0),
                                price_from: parsePriceNumber(s.price_from ?? s.price ?? 0, 0),
                                professional: keptPro,
                                selectedProfessional: keptPro,
                                professional_id: keptPro?.id || null,
                              }
                            })

                            if (isProOnlyDeactivated) {
                              // Replace only missing specialists; keep active ones locked
                              setBookingData({
                                services: normalizedAppointmentServices,
                                specialist: activeAssignedPro,
                                date: '',
                                time: null,
                                paymentMethod: 'card',
                                discountCode: '',
                                discount: 0
                              })
                              setServiceBookingStep(1)
                              setShowServiceBooking(true)
                            } else {
                              // Normal booking: pre-fill specialist and open step 2 for date/time
                              setBookingData({
                                services: normalizedAppointmentServices,
                                specialist: activeAssignedPro || appointmentSpecialist,
                                date: '',
                                time: null,
                                paymentMethod: 'card',
                                discountCode: '',
                                discount: 0
                              })
                              setServiceBookingStep(2)
                              setShowServiceBooking(true)
                            }
                          }
                        }, 150)
                      }}
                      className={
                        isServiceUnavailable
                          ? "w-full px-4 py-2 bg-gray-100 text-gray-400 rounded-lg cursor-not-allowed font-medium text-sm border border-gray-200"
                          : "brand-btn w-full px-4 py-2 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-lg hover:from-purple-700 hover:to-pink-700 font-medium text-sm shadow-md hover:shadow-lg transform hover:scale-[1.02] active:scale-95 transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer"
                      }
                    >
                      {isServiceUnavailable ? (
                        'Unavailable'
                      ) : isProOnlyDeactivated ? (
                        <>
                          <i className="fas fa-user-edit text-xs"></i>
                          <span>Replace and Book</span>
                        </>
                      ) : (
                        'Book Now'
                      )}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="text-center py-16 px-4">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-gradient-to-br from-purple-100 to-pink-100 mb-4">
              <i className="far fa-calendar-check text-3xl text-purple-400"></i>
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">No favorite appointments yet</h3>
            <p className="text-sm text-gray-500 max-w-sm mx-auto">Favorite appointments from the review page to save them here for quick booking.</p>
          </div>
        )
      ) : null}
    </div>
  )
}

export default FavoritesTab
