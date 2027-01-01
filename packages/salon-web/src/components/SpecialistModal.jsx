import React, { useMemo, useState, useEffect } from 'react'
import { optimizeProfessionalImage } from '../utils/imageUtils'
import { isServiceExcludedForProfessional } from '../services/professionalService'
import { formatPrice } from '../utils/currencyUtils'
import { useCurrency } from '../contexts/CurrencyContext'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import {
  readBookingCart,
  buildCartItem,
  findCategoryForService,
  dispatchMergeBookingCart,
  dispatchRemoveFromBookingCart,
} from '../utils/bookingCartUtils'

const SpecialistModal = ({
  specialist,
  favorites,
  categories = [],
  onClose,
  onFavoriteClick,
  onViewCart,
}) => {
  const { currency } = useCurrency()
  const [selectedByThisPro, setSelectedByThisPro] = useState({})
  useBodyScrollLock(true)

  const availableCategories = useMemo(() => {
    if (!specialist || !Array.isArray(categories)) return []

    return categories
      .map((category) => {
        const services = (category.services || []).filter((service) => {
          const categoryId = category.id || service.category_id
          // Prefer specialization + exclusion rules when present
          const specs = specialist.professional_specializations
          if (Array.isArray(specs) && specs.length > 0) {
            const hasSpec = specs.some(
              (spec) => String(spec.category_id) === String(categoryId),
            )
            if (!hasSpec) return false
            return !isServiceExcludedForProfessional(specialist, categoryId, service.id)
          }
          // Fallback: match category name against specializations list
          const names = (specialist.specializations || []).map((s) =>
            String(s).toLowerCase().trim(),
          )
          if (names.length === 0) return true
          const catName = String(category.name || '').toLowerCase().trim()
          const matches = names.some(
            (spec) => catName === spec || catName.includes(spec) || spec.includes(catName),
          )
          if (!matches) return false
          return !isServiceExcludedForProfessional(specialist, categoryId, service.id)
        })
        return { ...category, services }
      })
      .filter((category) => category.services.length > 0)
  }, [specialist, categories])

  useEffect(() => {
    if (!specialist?.id) return
    const cart = readBookingCart()
    const map = {}
    cart.forEach((item) => {
      if (String(item.professional?.id) === String(specialist.id) && item.service?.id) {
        map[item.service.id] = true
      }
    })
    setSelectedByThisPro(map)
  }, [specialist?.id])

  const selectedCount = Object.keys(selectedByThisPro).length

  const toggleService = (service, category) => {
    const serviceId = service.id
    const isSelected = !!selectedByThisPro[serviceId]

    if (isSelected) {
      setSelectedByThisPro((prev) => {
        const next = { ...prev }
        delete next[serviceId]
        return next
      })
      dispatchRemoveFromBookingCart(serviceId)
      return
    }

    const cat = category || findCategoryForService(categories, service)
    const item = buildCartItem(service, specialist, cat)
    setSelectedByThisPro((prev) => ({ ...prev, [serviceId]: true }))
    dispatchMergeBookingCart([item])
  }

  const handleDone = () => {
    onClose?.()
    // Only continue to cart/booking when services were selected; otherwise just close.
    if (selectedCount > 0 && typeof onViewCart === 'function') {
      // Allow modal close paint before revealing cart / opening booking
      setTimeout(() => onViewCart(), 50)
    }
  }

  const imageUrl = optimizeProfessionalImage(specialist?.image_url || specialist?.image, 'large')
  const path = typeof window !== 'undefined' ? window.location.pathname : '/'
  const hasStickyCart =
    path === '/' ||
    path === '' ||
    path === '/services' ||
    path === '/professionals'
  const doneLabel =
    selectedCount > 0
      ? hasStickyCart
        ? `Done — view cart (${selectedCount})`
        : `Done — continue (${selectedCount})`
      : 'Close'

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 overscroll-none"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col relative overflow-hidden shadow-2xl overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Close (Cross) Button - remains fixed at top right while scrolling */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 z-30 bg-white/90 hover:bg-white text-gray-700 hover:text-gray-900 rounded-full w-10 h-10 flex items-center justify-center shadow-lg transition duration-200 border border-black/5 hover:scale-105 active:scale-95"
          aria-label="Close modal"
        >
          <i className="fas fa-times text-gray-700"></i>
        </button>

        {/* Scrollable Modal Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain">
          {/* Specialist Image Frame */}
          <div className="relative w-full h-80 sm:h-96 md:h-[420px] bg-gray-100 overflow-hidden">
            {imageUrl ? (
              <img
                src={imageUrl}
                alt={specialist.name}
                className="w-full h-full object-cover"
                style={{ objectPosition: 'center 20%' }}
                loading="lazy"
                width="800"
                height="500"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-gray-100 text-gray-400">
                <i className="fas fa-user text-6xl text-gray-300"></i>
              </div>
            )}
          </div>

          <div className="p-6 sm:p-8">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-2">
                  {specialist.name}
                </h2>
                <p className="text-base sm:text-lg text-primary mb-2">
                  {specialist.role || specialist.specialty}
                </p>
                <div className="flex items-center">
                  <div className="flex text-yellow-400">
                    {[...Array(5)].map((_, i) => (
                      <i
                        key={i}
                        className={i < Math.floor(specialist.rating || 0) ? 'fas fa-star' : 'far fa-star'}
                      ></i>
                    ))}
                  </div>
                  <span className="ml-2 text-sm text-gray-600">
                    {Number(specialist.rating || 0).toFixed(1)}
                  </span>
                </div>
              </div>
              <button
                onClick={onFavoriteClick}
                className="bg-gray-100 rounded-full w-12 h-12 flex items-center justify-center hover:bg-gray-200 transition"
                aria-label={favorites.includes(specialist.id) ? 'Remove from favorites' : 'Add to favorites'}
              >
                <i
                  className={`text-xl ${
                    favorites.includes(specialist.id)
                      ? 'fas fa-heart text-red-500'
                      : 'far fa-heart text-gray-600'
                  }`}
                ></i>
              </button>
            </div>

            {specialist.bio && (
              <p className="text-base sm:text-lg text-gray-600 mb-6">{specialist.bio}</p>
            )}

            {(specialist.specializations && specialist.specializations.length > 0) && (
              <div className="mb-6">
                <h3 className="text-lg sm:text-xl font-bold text-gray-900 mb-3">Specializations</h3>
                <div className="flex flex-wrap gap-2">
                  {specialist.specializations.map((specialization, index) => (
                    <span
                      key={index}
                      className="px-4 py-2 rounded-full text-sm font-medium"
                      style={{ backgroundColor: '#f1f5f9', color: '#475569' }}
                    >
                      {specialization}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mb-6">
              <h3 className="text-lg sm:text-xl font-bold text-gray-900 mb-2">
                Book with {specialist.name}
              </h3>
              <p className="text-sm text-gray-600 mb-4">
                Select services to add to your cart. You can also keep services already chosen with other professionals.
              </p>

              {availableCategories.length === 0 ? (
                <p className="text-sm text-gray-500 py-4">No services available for this specialist.</p>
              ) : (
                <div className="space-y-4">
                  {availableCategories.map((category) => (
                    <div key={category.id}>
                      <h4 className="font-semibold text-gray-800 mb-2 text-sm sm:text-base">
                        {category.name}
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {category.services.map((service) => {
                          const selected = !!selectedByThisPro[service.id]
                          return (
                            <button
                              key={service.id}
                              type="button"
                              onClick={() => toggleService(service, category)}
                              className={`text-left rounded-lg p-3 border-2 transition ${
                                selected
                                  ? 'border-primary bg-primary/10 ring-2 ring-primary/40'
                                  : 'border-gray-200 bg-gray-50 hover:border-gray-300'
                              }`}
                            >
                              <div className="flex justify-between items-start gap-2 mb-1">
                                <span className="font-semibold text-sm text-gray-900">
                                  {service.name}
                                </span>
                                <span className="font-bold text-primary text-sm whitespace-nowrap">
                                  {formatPrice(parseFloat(service.price || 0), currency)}
                                </span>
                              </div>
                              {service.description && (
                                <p className="text-xs text-gray-600 mb-1 line-clamp-2">
                                  {service.description}
                                </p>
                              )}
                              <div className="flex items-center justify-between">
                                <span className="text-xs text-gray-500">
                                  <i className="far fa-clock mr-1"></i>
                                  {service.duration}
                                </span>
                                {selected && (
                                  <span className="text-xs font-semibold text-primary">
                                    <i className="fas fa-check mr-1"></i>
                                    In cart
                                  </span>
                                )}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {(specialist.recentReviews && specialist.recentReviews.length > 0) && (
              <div className="mb-6">
                <h3 className="text-lg sm:text-xl font-bold text-gray-900 mb-4">Recent Reviews</h3>
                <div className="space-y-4">
                  {specialist.recentReviews.map((review, index) => (
                    <div key={index} className="bg-gray-50 rounded-lg p-4">
                      <div className="flex justify-between items-start mb-2">
                        <div>
                          <p className="font-semibold text-gray-900">{review.name}</p>
                          <div className="flex text-yellow-400 text-sm">
                            {[...Array(5)].map((_, i) => (
                              <i
                                key={i}
                                className={i < review.rating ? 'fas fa-star' : 'far fa-star'}
                              ></i>
                            ))}
                          </div>
                        </div>
                        <span className="text-xs text-gray-500">{review.date}</span>
                      </div>
                      <p className="text-sm text-gray-600">{review.comment}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Fixed Footer with Done Button - always visible and pinned at bottom */}
        <div className="p-4 sm:px-6 sm:py-4 bg-white border-t border-gray-100 flex-shrink-0 z-20 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]">
          <button
            type="button"
            onClick={handleDone}
            className="w-full brand-btn py-3 rounded-lg shadow-sm transition text-base sm:text-lg font-semibold hover:opacity-95 active:scale-[0.99]"
          >
            {doneLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export default SpecialistModal
