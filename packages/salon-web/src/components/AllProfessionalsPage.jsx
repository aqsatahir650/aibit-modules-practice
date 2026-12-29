import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Team from './Team'
import ServicesStickyCart from './services/ServicesStickyCart'
import useSharedBookingCart from '../hooks/useSharedBookingCart'
import { cartProfessionalName, clearStickyBookingCart } from '../utils/bookingCartUtils'
import { formatPrice as formatPriceUtil } from '../utils/currencyUtils'
import { useCurrency } from '../contexts/CurrencyContext'

/**
 * Dedicated professionals page (same pattern as All Services).
 * Professional → pick services → Done → same sticky cart → Continue booking.
 */
const AllProfessionalsPage = ({
  specialists = [],
  categories = [],
  salon = null,
  favorites = [],
  onFavoriteClick,
  onSpecialistClick,
  onBookClick,
  onConfirmBooking,
}) => {
  const navigate = useNavigate()
  const location = useLocation()
  const { currency } = useCurrency()
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search])
  const initialQuery =
    (typeof searchParams.get('q') === 'string' && searchParams.get('q')) || ''
  const [query, setQuery] = useState(initialQuery)
  const openedFocusRef = useRef(null)

  const {
    bookingSummary,
    isMobilePanelExpanded,
    setIsMobilePanelExpanded,
    stickyPanelRef,
    handleRemoveFromBooking,
    calculateTotal,
    hasCart,
  } = useSharedBookingCart({
    categories,
    specialists,
    scrollTargetId: 'professionals-booking-cart',
  })

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  useEffect(() => {
    setQuery(initialQuery)
  }, [initialQuery])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = Array.isArray(specialists) ? specialists : []
    if (!q) return list
    return list.filter((member) => {
      const name = String(member?.name || '').toLowerCase()
      const role = String(member?.role || member?.specialty || member?.title || '').toLowerCase()
      const specs = Array.isArray(member?.specializations)
        ? member.specializations.join(' ').toLowerCase()
        : ''
      return name.includes(q) || role.includes(q) || specs.includes(q)
    })
  }, [specialists, query])

  useEffect(() => {
    const focusId = location.state?.focusProfessionalId
    if (focusId == null || focusId === '') return
    if (openedFocusRef.current === String(focusId)) return
    const member = (specialists || []).find((s) => String(s.id) === String(focusId))
    if (!member) return
    openedFocusRef.current = String(focusId)
    onSpecialistClick?.(member)
  }, [location.state?.focusProfessionalId, specialists, onSpecialistClick])

  const onSearchChange = (value) => {
    setQuery(value)
    const next = new URLSearchParams(location.search)
    const trimmed = value.trim()
    if (trimmed) next.set('q', trimmed)
    else next.delete('q')
    const qs = next.toString()
    const target = `/professionals${qs ? `?${qs}` : ''}`
    const current = `${location.pathname}${location.search}`
    if (target === current) return
    navigate(target, { replace: true, state: location.state })
  }

  const formatPrice = (price) => formatPriceUtil(price, currency)
  const formatDuration = (duration) => {
    if (!duration) return ''
    if (typeof duration === 'string' && duration.includes('min')) return duration
    if (typeof duration === 'number') return `${duration} mins`
    return duration
  }

  const handleProceedToBooking = () => {
    if (bookingSummary.length === 0) {
      alert('Please add at least one service to booking')
      return
    }
    if (typeof onConfirmBooking === 'function') {
      onConfirmBooking(bookingSummary)
    }
  }

  return (
    <div
      className={`min-h-screen bg-[var(--page-bg,#F5F8FF)] pt-16 sm:pt-20 ${
        hasCart ? 'pb-32 lg:pb-8' : 'pb-8'
      }`}
    >
      <div className="px-3 sm:px-4 md:px-6 lg:px-8 pt-4 sm:pt-6">
        <div className="max-w-7xl mx-auto">
          <button
            type="button"
            onClick={() => {
              if (window.history.length > 1) navigate(-1)
              else navigate('/')
            }}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-primary transition-colors mb-4 sm:mb-5"
          >
            <i className="fas fa-arrow-left text-xs" />
            Back to Home
          </button>

          <div className="flex flex-col items-center text-center mb-8 sm:mb-10 pt-4 sm:pt-6 pb-2">
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-slate-900 tracking-tight leading-tight">
              Our <span className="text-primary">Professionals</span>
            </h1>
            <p className="mt-3 sm:mt-4 text-base sm:text-lg lg:text-xl text-slate-500 max-w-xl mx-auto">
              Meet the team and book with the specialist you want.
            </p>
          </div>

          <div className="relative mb-2 sm:mb-4 max-w-3xl mx-auto">
            <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search professionals..."
              className="w-full pl-11 pr-10 py-3.5 rounded-full border border-slate-200/80 bg-white text-sm text-slate-800 shadow-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/40"
              aria-label="Search professionals"
            />
            {query ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                aria-label="Clear search"
              >
                <i className="fas fa-times-circle text-sm" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <section
        id="professionals-booking-cart"
        className="px-3 sm:px-4 md:px-6 lg:px-8 py-2 sm:py-4 w-full max-w-full overflow-x-hidden"
      >
        <div
          className={`max-w-7xl mx-auto w-full ${
            hasCart
              ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)] lg:gap-5 xl:gap-6 lg:items-start'
              : ''
          }`}
        >
          <div className="min-w-0">
            {specialists.length > 0 && filtered.length === 0 ? (
              <div className="text-center py-16 px-4">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-purple-100 mb-4">
                  <i className="fas fa-search text-2xl text-purple-600" />
                </div>
                <h2 className="text-xl font-semibold text-gray-900 mb-2">
                  No matching professionals
                </h2>
                <p className="text-gray-600 max-w-md mx-auto">
                  Try another name or specialty.
                </p>
              </div>
            ) : (
              <Team
                key={query.trim().toLowerCase()}
                variant="page"
                embedded
                compact={hasCart}
                specialists={filtered}
                favorites={favorites}
                onFavoriteClick={onFavoriteClick}
                onSpecialistClick={onSpecialistClick}
                onBookClick={onBookClick}
              />
            )}
          </div>

          <ServicesStickyCart
            bookingSummary={bookingSummary}
            salon={salon}
            specialists={specialists}
            stickyPanelRef={stickyPanelRef}
            formatPrice={formatPrice}
            formatDuration={formatDuration}
            cartProfessionalName={cartProfessionalName}
            handleRemoveFromBooking={handleRemoveFromBooking}
            handleClearCart={() => {
              clearStickyBookingCart()
            }}
            calculateTotal={calculateTotal}
            handleProceedToBooking={handleProceedToBooking}
            isMobilePanelExpanded={isMobilePanelExpanded}
            setIsMobilePanelExpanded={setIsMobilePanelExpanded}
            compact
          />
        </div>
      </section>
    </div>
  )
}

export default AllProfessionalsPage
