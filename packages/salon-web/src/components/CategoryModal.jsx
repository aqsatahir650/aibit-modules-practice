import React, { useState } from 'react'
import { useCurrency } from '../contexts/CurrencyContext'
import { formatPrice } from '../utils/currencyUtils'

const CategoryModal = ({ category, onClose, onServiceSelect, favoriteServices = [], onToggleFavorite, specialists = [], multiCategoryMode = false, onAddMoreCategories, onProceedToDateTime, multiCategoryBooking = [] }) => {
  const { currency } = useCurrency()
  const [selectedServices, setSelectedServices] = useState([])
  const [selectedProfessional, setSelectedProfessional] = useState(null)
  const [showProfessionalSelection, setShowProfessionalSelection] = useState(false)

  const toggleService = (service) => {
    setSelectedServices(prev => {
      const isSelected = prev.some(s => s.id === service.id)
      if (isSelected) {
        return prev.filter(s => s.id !== service.id)
      } else {
        return [...prev, service]
      }
    })
  }

  const handleContinue = () => {
    if (selectedServices.length > 0) {
      if (multiCategoryMode) {
        // In multi-category mode, show professional selection
        setShowProfessionalSelection(true)
      } else {
        // Single category mode - proceed directly
      onServiceSelect(selectedServices)
      }
    }
  }

  const handleProfessionalSelect = (professional) => {
    setSelectedProfessional(professional)
  }

  const handleAddToBooking = () => {
    if (selectedServices.length > 0 && selectedProfessional) {
      // Pass services with professional to parent
      onServiceSelect({
        category: {
          id: category.id,
          name: category.name
        },
        services: selectedServices,
        professional: selectedProfessional
      })
      // Reset selection for next category
      setSelectedServices([])
      setSelectedProfessional(null)
      setShowProfessionalSelection(false)
    }
  }

  const handleProceedToDateTime = () => {
    if (onProceedToDateTime) {
      onProceedToDateTime()
    }
  }

  const isServiceSelected = (serviceId) => {
    return selectedServices.some(s => s.id === serviceId)
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-white border-b p-4 sm:p-6 flex justify-between items-center z-10">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold">{category.name}</h2>
            {selectedServices.length > 0 && !showProfessionalSelection && (
              <p className="text-sm text-gray-600 mt-1">
                {selectedServices.length} service{selectedServices.length !== 1 ? 's' : ''} selected
              </p>
            )}
            {showProfessionalSelection && selectedProfessional && (
              <p className="text-sm text-gray-600 mt-1">
                Professional: {selectedProfessional.name}
              </p>
            )}
            {multiCategoryMode && multiCategoryBooking && multiCategoryBooking.length > 0 && (
              <p className="text-xs text-primary mt-1">
                {multiCategoryBooking.length} categor{multiCategoryBooking.length !== 1 ? 'ies' : 'y'} added to booking
              </p>
            )}
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700" aria-label="Close modal">
            <i className="fas fa-times text-xl"></i>
          </button>
        </div>
        
        <div className="p-4 sm:p-6">
          <p className="text-base sm:text-lg text-gray-600 mb-6 sm:mb-8">
            {category.description}
          </p>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
            {category.services.map((service) => {
              const isSelected = isServiceSelected(service.id)
              const isFavorite = favoriteServices.includes(service.id)
              return (
                <div 
                  key={service.id} 
                  className={`bg-gray-50 rounded-lg p-4 sm:p-6 hover:shadow-lg transition ${
                    isSelected ? 'ring-2 ring-primary bg-primary/5' : ''
                  }`}
                >
                  <div className="flex justify-between items-start mb-3">
                    <div className="flex items-start gap-3 flex-1">
                      <div 
                        onClick={() => toggleService(service)}
                        className={`mt-1 w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 cursor-pointer ${
                        isSelected 
                          ? 'bg-primary border-primary' 
                          : 'border-gray-300'
                        }`}
                      >
                        {isSelected && (
                          <i className="fas fa-check text-white text-xs"></i>
                        )}
                      </div>
                      <h3 
                        onClick={() => toggleService(service)}
                        className="text-lg sm:text-xl font-bold text-gray-900 cursor-pointer flex-1"
                      >
                        {service.name}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onToggleFavorite && onToggleFavorite(service.id)
                        }}
                        aria-label="Toggle favorite service"
                        className="w-8 h-8 rounded-full flex items-center justify-center text-gray-500 hover:text-red-500 transition"
                      >
                        <i className={`${isFavorite ? 'fas' : 'far'} fa-heart text-lg ${isFavorite ? 'text-red-500' : ''}`}></i>
                      </button>
                    <span className="text-lg sm:text-xl font-bold text-primary">
                      {formatPrice(parseFloat(service.price || 0), currency)}
                    </span>
                    </div>
                  </div>
                  <p 
                    onClick={() => toggleService(service)}
                    className="text-sm sm:text-base text-gray-600 mb-3 ml-8 cursor-pointer"
                  >
                    {service.description}
                  </p>
                  <div className="flex items-center justify-between ml-8">
                    <span 
                      onClick={() => toggleService(service)}
                      className="text-xs sm:text-sm text-gray-500 cursor-pointer"
                    >
                      <i className="far fa-clock mr-1"></i>
                      {service.duration}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>

          {!showProfessionalSelection && selectedServices.length > 0 && (
            <div className="mt-6 pt-6 border-t flex justify-end gap-3">
              <button
                onClick={onClose}
                className="px-6 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handleContinue}
                className="brand-btn px-6 py-2 rounded-lg shadow-sm transition text-sm font-semibold flex items-center gap-2"
              >
                Continue with {selectedServices.length} service{selectedServices.length !== 1 ? 's' : ''}
                <i className="fas fa-arrow-right"></i>
              </button>
            </div>
          )}

          {/* Professional Selection (Multi-Category Mode) */}
          {showProfessionalSelection && multiCategoryMode && (() => {
            // Filter professionals by category specialization
            // Specializations are stored as array of category names (strings)
            const relevantProfessionals = specialists.filter(specialist => {
              if (specialist.id === 'any') return false
              
              // Check if professional has specializations
              if (!specialist.specializations || !Array.isArray(specialist.specializations) || specialist.specializations.length === 0) {
                return false
              }
              
              // Check if any specialization matches the current category name
              return specialist.specializations.some(spec => {
                // spec is a string (category name) from transformProfessional
                if (typeof spec === 'string') {
                  return spec.toLowerCase() === category.name.toLowerCase()
                }
                // Handle object format if it exists
                if (typeof spec === 'object' && spec !== null) {
                  const specName = spec.name || spec.category_name
                  const specId = spec.id || spec.category_id
                  return (specName && specName.toLowerCase() === category.name.toLowerCase()) ||
                         (specId && specId === category.id)
                }
                return false
              })
            })
            
            return (
              <div className="mt-6 pt-6 border-t">
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Select Professional for {category.name}</h3>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
                  {relevantProfessionals.length > 0 && (
                  <div
                    onClick={() => handleProfessionalSelect({ id: 'any', name: 'Any Specialist' })}
                    className={`p-4 rounded-lg border-2 cursor-pointer transition ${
                      selectedProfessional?.id === 'any'
                        ? 'border-primary bg-primary/10'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="text-center">
                      <div className="w-16 h-16 mx-auto mb-2 rounded-full bg-gray-200 flex items-center justify-center">
                        <i className="fas fa-users text-2xl text-gray-600"></i>
                      </div>
                      <p className="font-semibold text-gray-900">Any Specialist</p>
                      <p className="text-xs text-gray-500 mt-1">We'll assign the best available</p>
                    </div>
                  </div>
                  )}

                  {/* Professional options - filtered by category */}
                  {relevantProfessionals.length > 0 ? (
                    relevantProfessionals.map((specialist) => (
                      <div
                        key={specialist.id}
                        onClick={() => handleProfessionalSelect(specialist)}
                        className={`p-4 rounded-lg border-2 cursor-pointer transition ${
                          selectedProfessional?.id === specialist.id
                            ? 'border-primary bg-primary/10'
                            : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <div className="text-center">
                          <img
                            src={specialist.image}
                            alt={specialist.name}
                            className="w-16 h-16 mx-auto mb-2 rounded-full object-cover"
                            onError={(e) => {
                              e.target.style.display = 'none'
                              e.target.nextSibling.style.display = 'flex'
                            }}
                          />
                          <div className="w-16 h-16 mx-auto mb-2 rounded-full bg-gray-200 hidden items-center justify-center">
                            <i className="fas fa-user text-2xl text-gray-600"></i>
                          </div>
                          <p className="font-semibold text-gray-900">{specialist.name}</p>
                          <p className="text-xs text-gray-500 mt-1">{specialist.specialty || specialist.role}</p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="col-span-full text-center py-8 text-gray-500">
                      <i className="fas fa-info-circle text-2xl mb-2"></i>
                      <p className="font-medium text-gray-900">Not available to book</p>
                      <p className="text-sm mt-1">No specialist is assigned to this category at this location yet.</p>
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-3">
                  <button
                    onClick={() => setShowProfessionalSelection(false)}
                    className="px-6 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition text-sm font-semibold"
                  >
                    Back
                  </button>
                  <button
                    onClick={handleAddToBooking}
                    disabled={!selectedProfessional}
                    className="brand-btn px-6 py-2 rounded-lg shadow-sm transition text-sm font-semibold flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Add to Booking
                    <i className="fas fa-plus"></i>
                  </button>
                </div>
                
                {/* Show added categories summary and proceed button */}
                {multiCategoryBooking && multiCategoryBooking.length > 0 && (
                  <div className="mt-6 pt-6 border-t">
                    <div className="bg-gray-50 rounded-lg p-4 mb-4">
                      <h4 className="font-semibold text-gray-900 mb-2">Booking Summary</h4>
                      {multiCategoryBooking.map((item, index) => (
                        <div key={index} className="text-sm text-gray-600 mb-1">
                          <span className="font-medium">{item.category.name}:</span> {item.services.length} service{item.services.length !== 1 ? 's' : ''} with {item.services[0]?.professional?.name || 'Any Specialist'}
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between items-center">
                      <button
                        onClick={() => {
                          setShowProfessionalSelection(false)
                          setSelectedServices([])
                          setSelectedProfessional(null)
                          if (onAddMoreCategories) {
                            onAddMoreCategories()
                          }
                        }}
                        className="px-6 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition text-sm font-semibold"
                      >
                        Add More Categories
                      </button>
                      <button
                        onClick={handleProceedToDateTime}
                        className="brand-btn px-6 py-2 rounded-lg shadow-sm transition text-sm font-semibold flex items-center gap-2"
                      >
                        Proceed to Date & Time
                        <i className="fas fa-arrow-right"></i>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })()}
        </div>
      </div>
    </div>
  )
}

export default CategoryModal









