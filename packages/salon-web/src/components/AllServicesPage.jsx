import React, { useCallback, useEffect, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import Services from './Services'

/**
 * Dedicated all-services page (matches mobile AllServices screen).
 * Reuses the shared Services booking UI with full list + search.
 */
const AllServicesPage = ({
  categories = [],
  specialists = [],
  salon = null,
  favoriteServices = [],
  onFavoriteService = null,
  onConfirmBooking,
}) => {
  const navigate = useNavigate()
  const location = useLocation()
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search])
  const initialQuery =
    (typeof searchParams.get('q') === 'string' && searchParams.get('q')) ||
    (typeof location.state?.query === 'string' ? location.state.query : '') ||
    ''
  // Prefer durable URL (?category=) so refresh keeps the selection; fall back to router state.
  const initialCategoryId =
    searchParams.get('category') ?? location.state?.categoryId ?? null
  const preSelectedService = location.state?.bookService || null

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  // If we landed via router state only (no ?category=), write it into the URL once
  // so a refresh still restores the same chip.
  useEffect(() => {
    const fromState = location.state?.categoryId
    if (fromState == null || fromState === '') return
    if (searchParams.get('category')) return
    const next = new URLSearchParams(location.search)
    next.set('category', String(fromState))
    navigate(`/services?${next.toString()}`, { replace: true, state: location.state })
  }, [location.state, location.search, searchParams, navigate])

  const syncCategoryInUrl = useCallback(
    (category) => {
      const next = new URLSearchParams(location.search)
      if (!category || category.id == null || String(category.id) === '__all__') {
        next.delete('category')
      } else {
        next.set('category', String(category.id))
      }
      const qs = next.toString()
      const target = `/services${qs ? `?${qs}` : ''}`
      const current = `${location.pathname}${location.search}`
      if (target === current) return
      navigate(target, { replace: true, state: location.state })
    },
    [navigate, location.pathname, location.search, location.state],
  )

  return (
    <div className="min-h-screen bg-[var(--page-bg,#F5F8FF)] pt-16 sm:pt-20 pb-8">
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

          {/* Centered hero — title only */}
          <div className="flex flex-col items-center text-center mb-8 sm:mb-10 pt-4 sm:pt-6 pb-2">
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-slate-900 tracking-tight leading-tight">
              Our <span className="text-primary">Services</span>
            </h1>
            <p className="mt-3 sm:mt-4 text-base sm:text-lg lg:text-xl text-slate-500 max-w-xl mx-auto">
              Browse all salon services and book your appointment.
            </p>
          </div>
        </div>
      </div>

      <Services
        variant="page"
        categories={categories}
        specialists={specialists}
        salon={salon}
        favoriteServices={favoriteServices}
        onFavoriteService={onFavoriteService}
        onConfirmBooking={onConfirmBooking}
        preSelectedService={preSelectedService}
        initialQuery={initialQuery}
        initialCategoryId={initialCategoryId}
        onCategoryClick={syncCategoryInUrl}
      />
    </div>
  )
}

export default AllServicesPage
