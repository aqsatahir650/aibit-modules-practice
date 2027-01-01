import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { getChildOffers, getParentOffers } from '../services/heroOfferService'
import { useCurrency } from '../contexts/CurrencyContext'
import { formatPrice } from '../utils/currencyUtils'
import { useSalon } from '../contexts/SalonContext'
import { useAuth } from '../hooks/useAuth'
import { isDemoMode } from '../utils/demoMode'
import { slugify } from './OffersPage'
import PreparingWebsite from './PreparingWebsite'
import {
  buildSelectedServicesFromOffer,
  calculatePackagePricing,
  formatPackageDuration,
  formatServiceDurationMinutes,
  getServiceRoleLabel,
  formatOfferValidityRange,
} from '../utils/packageOfferUtils'
import { getEligibleProfessionalsForService, getProfessionals } from '../services/professionalService'
import { getServices } from '../services/serviceService'
import { getCategories } from '../services/categoryService'

const PackageDetailPage = () => {
  const { campaignSlug, packageId } = useParams()
  const navigate = useNavigate()
  const { currency } = useCurrency()
  const { salonId, salonReady } = useSalon()
  const { user } = useAuth()

  const [offer, setOffer] = useState(null)
  const [parentOffer, setParentOffer] = useState(null)
  const [specialists, setSpecialists] = useState([])
  const [catalogServices, setCatalogServices] = useState([])
  const [categories, setCategories] = useState([])
  const [loadingPros, setLoadingPros] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [packageId])

  useEffect(() => {
    if (!campaignSlug || !packageId || !salonId || !salonReady) return

    let cancelled = false

    const loadProfessionalsAndCatalog = async () => {
      setLoadingPros(true)
      try {
        const [prosResult, servicesResult, categoriesResult] = await Promise.all([
          getProfessionals(),
          getServices(),
          getCategories(),
        ])
        if (cancelled) return
        setSpecialists(Array.isArray(prosResult?.data) ? prosResult.data : [])
        setCatalogServices(Array.isArray(servicesResult?.data) ? servicesResult.data : [])
        setCategories(Array.isArray(categoriesResult?.data) ? categoriesResult.data : [])
      } catch (err) {
        console.error('PackageDetailPage professionals/catalog error:', err)
      } finally {
        if (!cancelled) setLoadingPros(false)
      }
    }

    const loadOffer = async () => {
      try {
        setLoading(true)
        setError(null)

        const { data: parentRows, error: parentError } = await getParentOffers(salonId)
        if (parentError) throw parentError
        if (cancelled) return

        const matchedParent = (parentRows || []).find(
          (o) => slugify(o.title) === campaignSlug,
        )
        if (!matchedParent) {
          // Branch has no matching campaign — go home instead of a dead-end error page
          if (!cancelled) navigate('/', { replace: true })
          return
        }

        setParentOffer(matchedParent)

        const result = await getChildOffers(matchedParent.id, matchedParent.salon_id || salonId)
        if (result.error) throw result.error
        if (cancelled) return

        const matched = (result.data || []).find((o) => String(o.id) === String(packageId))
        if (!matched) {
          if (!cancelled) navigate('/', { replace: true })
          return
        }

        setOffer(matched)
      } catch (err) {
        console.error('PackageDetailPage load error:', err)
        if (!cancelled) setError('Failed to load package details.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    // Catalog + pros do not depend on the offer lookup, so both run at once
    // and the specialists section resolves independently of the page spinner.
    loadProfessionalsAndCatalog()
    loadOffer()

    return () => {
      cancelled = true
    }
  }, [campaignSlug, packageId, salonId, salonReady, navigate])

  const services = offer?.services || []
  const pricing = useMemo(
    () => calculatePackagePricing(services, offer?.discount_percent, offer?.pricing),
    [services, offer?.discount_percent, offer?.pricing],
  )
  const totalDuration = useMemo(() => formatPackageDuration(services), [services])
  const validityLabel = useMemo(
    () => formatOfferValidityRange(offer, parentOffer),
    [offer, parentOffer],
  )

  const categoryNameById = useMemo(() => {
    const map = new Map()
    for (const cat of categories || []) {
      if (cat?.id != null) map.set(String(cat.id), cat.name || '')
    }
    return map
  }, [categories])

  const professionalRows = useMemo(() => {
    return services.map((service) => {
      const enriched =
        buildSelectedServicesFromOffer({ services: [service] }, catalogServices, categories)[0] ||
        service
      const eligible = getEligibleProfessionalsForService(
        specialists,
        enriched,
        categories,
        categoryNameById,
      )
      return {
        key: `${service.id || 'svc'}-d${service.day_number || 1}`,
        role: getServiceRoleLabel(enriched),
        serviceName: service.name,
        eligibleCount: eligible.length,
        available: eligible.length > 0,
      }
    })
  }, [services, specialists, catalogServices, categories, categoryNameById])

  const professionalSummary = useMemo(() => {
    if (!professionalRows.length) {
      return {
        title: 'Professionals',
        detail: "You'll choose your professional for each service on the next step.",
      }
    }
    const availableCount = professionalRows.filter((row) => row.available).length
    const total = professionalRows.length
    if (availableCount === total) {
      return {
        title: 'All professionals are available',
        detail: "You'll choose your professional for each service on the next step.",
      }
    }
    if (availableCount === 0) {
      return {
        title: 'Professionals assigned at booking',
        detail: "You'll choose your professional for each service on the next step.",
      }
    }
    return {
      title: `Professionals available for ${availableCount} of ${total} services`,
      detail: "You'll choose your professional for each service on the next step.",
    }
  }, [professionalRows])

  const handleBook = () => {
    if (!offer) return
    // Always remember this deals page so booking/login never dumps the user on home.
    try {
      sessionStorage.setItem(
        'dealBookingReturnPath',
        `${window.location.pathname}${window.location.search || ''}`,
      )
    } catch (_) {
      // no-op
    }
    // Guests can browse deals; booking requires login — stay on this page after auth.
    if (!user && !isDemoMode()) {
      try {
        sessionStorage.setItem('pendingBookOffer', JSON.stringify(offer))
      } catch (_) {
        // no-op
      }
      window.dispatchEvent(new CustomEvent('requireLogin'))
      return
    }
    window.dispatchEvent(new CustomEvent('bookPackageOffer', { detail: offer }))
  }

  if (loading) {
    return <PreparingWebsite message="Loading package details…" />
  }

  if (error || !offer) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[var(--page-bg,#F5F8FF)] pt-20 px-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center border border-slate-100">
          <div className="text-red-500 text-5xl mb-4">
            <i className="fas fa-exclamation-circle" />
          </div>
          <h2 className="text-2xl font-bold text-slate-800 mb-2">Package Not Found</h2>
          <p className="text-slate-600 mb-6">{error || 'This package could not be located.'}</p>
          <button
            type="button"
            onClick={() => navigate(`/offers/${campaignSlug}`, { replace: true })}
            className="w-full bg-black hover:bg-slate-800 text-white font-medium py-3 rounded-xl transition duration-200"
          >
            Back to deals
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[var(--page-bg,#F5F8FF)] pb-20 pt-16 sm:pt-20 font-sans w-full max-w-full overflow-x-hidden">
      {/* Purple hero — color block like mobile, no image */}
      <div className="relative w-full max-w-full overflow-hidden bg-gradient-to-br from-purple-600 via-purple-600 to-purple-500">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.12),transparent_55%)]" />

        <div className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-5 pb-8 sm:pb-10">
          <button
            type="button"
            onClick={() => navigate(`/offers/${campaignSlug}`, { replace: true })}
            className="inline-flex items-center gap-2 text-white/90 hover:text-white text-xs font-bold uppercase tracking-wider bg-white/15 hover:bg-white/25 px-4 py-2 rounded-full backdrop-blur-sm transition-all duration-300 border border-white/20 mb-3"
          >
            <i className="fas fa-arrow-left text-[10px]" /> Back to deals
          </button>

          {parentOffer?.title ? (
            <p className="text-white/75 text-xs font-semibold uppercase tracking-wider mb-2">
              {parentOffer.title}
            </p>
          ) : null}

          <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
            <div className="max-w-2xl">
              <h1 className="mb-2 flex items-start gap-2 sm:gap-2.5 text-2xl sm:text-3xl md:text-4xl font-black text-white tracking-wide">
                <i
                  className="fas fa-star shrink-0 text-white/90 text-[0.42em] mt-[0.55em] leading-none"
                  aria-hidden
                />
                <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                  {offer.title}
                </span>
              </h1>
              {offer.subtitle ? (
                <p className="text-white/90 text-sm sm:text-base font-medium leading-relaxed">
                  {offer.subtitle}
                </p>
              ) : null}
              {validityLabel ? (
                <div className="mt-4 flex items-start gap-3 rounded-xl bg-white/10 border border-white/20 px-3 py-3 max-w-lg">
                  <span className="w-10 h-10 rounded-full bg-white/20 text-white flex items-center justify-center shrink-0">
                    <i className="far fa-calendar-check text-sm" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-white text-sm">Deal validity</p>
                    <p className="text-white/85 text-xs sm:text-sm mt-0.5 leading-relaxed">{validityLabel}</p>
                  </div>
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-3 mt-4">
                {offer.total_days > 1 ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-white text-xs font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    Multi-day · {offer.total_days} days
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1.5 text-white/90 text-sm">
                  <i className="far fa-clock text-xs" />
                  Duration: {totalDuration}
                </span>
              </div>
            </div>

            <div className="shrink-0">
              <div className="flex items-baseline gap-3 flex-wrap">
                <span className="text-3xl sm:text-4xl font-black text-white">
                  {formatPrice(pricing.discounted, currency)}
                </span>
                {pricing.discountPercent > 0 ? (
                  <span className="text-lg line-through text-white/55 font-semibold">
                    {formatPrice(pricing.original, currency)}
                  </span>
                ) : null}
              </div>
              {pricing.savings > 0 ? (
                <div className="inline-flex items-center gap-2 bg-white/20 rounded-full px-3 py-1.5 text-xs font-bold text-white mt-3">
                  <i className="fas fa-tag" />
                  You save {pricing.discountPercent}% ({formatPrice(pricing.savings, currency)})
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Breadcrumb */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-6">
        <nav className="text-sm text-slate-500" aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <button type="button" onClick={() => navigate('/')} className="hover:text-purple-600 transition">
                Home
              </button>
            </li>
            <li className="text-slate-300">/</li>
            <li>
              <button
                type="button"
                onClick={() => navigate(`/offers/${campaignSlug}`, { replace: true })}
                className="hover:text-purple-600 transition"
              >
                {parentOffer?.title || 'Deals'}
              </button>
            </li>
            <li className="text-slate-300">/</li>
            <li className="text-slate-800 font-semibold truncate max-w-[200px] sm:max-w-none">{offer.title}</li>
          </ol>
        </nav>
      </div>

      {/* Two-column web layout */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-8 sm:mt-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 lg:gap-10">
          {/* Main column */}
          <div className="lg:col-span-2 space-y-8">
            <section className="bg-white rounded-2xl border border-slate-100 shadow-[0_4px_20px_rgba(0,0,0,0.03)] overflow-hidden">
              <div className="px-6 py-5 border-b border-slate-100">
                <h2 className="text-lg font-bold text-slate-900">What&apos;s included</h2>
                <p className="text-sm text-slate-500 mt-1">
                  {services.length} service{services.length !== 1 ? 's' : ''} in this package
                </p>
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 sm:border-t-0">
                {services.map((service, index) => {
                  const isOddLast =
                    services.length % 2 === 1 && index === services.length - 1
                  const enriched =
                    buildSelectedServicesFromOffer(
                      { services: [service] },
                      catalogServices,
                      categories,
                    )[0] || service
                  const categoryLabel =
                    enriched.categoryName || enriched.group || getServiceRoleLabel(enriched)
                  return (
                  <li
                    key={`${service.id || 'svc'}-d${service.day_number || 1}-${index}`}
                    className={`flex gap-4 px-6 py-5 hover:bg-[var(--page-bg,#F5F8FF)]/50 transition border-b border-slate-100 ${
                      index % 2 === 0 ? 'sm:border-r' : ''
                    } ${isOddLast ? 'sm:border-r-0' : ''}`}
                  >
                    <span className="w-9 h-9 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                      <i className="fas fa-check text-xs" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900">{service.name}</p>
                      {categoryLabel && categoryLabel !== 'Specialist' ? (
                        <p className="text-xs font-semibold text-purple-700 mt-1">{categoryLabel}</p>
                      ) : null}
                      {service.description ? (
                        <p className="text-sm text-slate-500 mt-1 leading-relaxed line-clamp-2">{service.description}</p>
                      ) : null}
                      <p className="text-xs text-slate-400 mt-2">
                        {formatServiceDurationMinutes(service.duration_minutes)}
                        {offer.total_days > 1 && service.day_number ? ` · Day ${service.day_number}` : ''}
                      </p>
                    </div>
                  </li>
                  )
                })}
              </ul>
            </section>

            <section className="bg-white rounded-2xl border border-slate-100 shadow-[0_4px_20px_rgba(0,0,0,0.03)] overflow-hidden">
              <div className="px-6 py-5 border-b border-slate-100 bg-purple-50/40">
                <h2 className="text-lg font-bold text-slate-900">Professional</h2>
                <p className="text-sm text-slate-500 mt-1">
                  You&apos;ll choose your professional for each service on the next step
                </p>
              </div>
              {loadingPros ? (
                <div className="flex justify-center py-10">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-600" />
                </div>
              ) : (
                <div className="px-6 py-6 flex items-start gap-4">
                  <span className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <i className="fas fa-user-check text-sm" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">{professionalSummary.title}</p>
                    <p className="text-sm text-slate-500 mt-1 leading-relaxed">
                      {professionalSummary.detail}
                    </p>
                  </div>
                </div>
              )}
            </section>

            <div className="hidden lg:flex items-start gap-3 rounded-xl border border-purple-100 bg-purple-50/60 px-5 py-4 text-sm text-purple-900">
              <i className="far fa-calendar-check mt-0.5 text-purple-600" />
              <p>
                Select your preferred date and time after booking. Package pricing and discount are applied automatically at checkout.
              </p>
            </div>
          </div>

          {/* Sidebar — sticky while scrolling main content */}
          <aside className="lg:col-span-1 lg:sticky lg:top-20 lg:self-start z-20 w-full">
            <div className="bg-white rounded-2xl border border-slate-100 shadow-[0_4px_24px_rgba(0,0,0,0.06)] overflow-hidden">
              <div className="px-6 py-5 border-b border-slate-100 bg-[var(--page-bg,#F5F8FF)]/50">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">Package total</p>
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="text-3xl font-black text-purple-600">
                    {formatPrice(pricing.discounted, currency)}
                  </span>
                  {pricing.discountPercent > 0 ? (
                    <span className="text-base line-through text-slate-400 font-medium">
                      {formatPrice(pricing.original, currency)}
                    </span>
                  ) : null}
                </div>
                {pricing.savings > 0 ? (
                  <p className="text-sm font-semibold text-emerald-600 mt-2">
                    You save {formatPrice(pricing.savings, currency)} ({pricing.discountPercent}% off)
                  </p>
                ) : null}
              </div>

              <div className="px-6 py-5 space-y-3 text-sm border-b border-slate-100">
                {validityLabel ? (
                  <div className="flex items-start gap-3 rounded-xl bg-emerald-50/70 border border-emerald-100 px-3 py-3">
                    <span className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 border border-emerald-100">
                      <i className="far fa-calendar-check text-xs" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900">Deal validity</p>
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{validityLabel}</p>
                    </div>
                  </div>
                ) : null}
                <div className="flex justify-between">
                  <span className="text-slate-500">Total duration</span>
                  <span className="font-semibold text-slate-800">{totalDuration}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Services</span>
                  <span className="font-semibold text-slate-800">{services.length}</span>
                </div>
                {pricing.discountPercent > 0 ? (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Original price</span>
                    <span className="line-through text-slate-400">{formatPrice(pricing.original, currency)}</span>
                  </div>
                ) : null}
              </div>

              <div className="p-6 space-y-3">
                <button
                  type="button"
                  onClick={handleBook}
                  className="w-full bg-black hover:bg-slate-800 text-white font-bold py-3.5 px-6 rounded-xl shadow-md hover:shadow-lg active:scale-[0.99] transition-all duration-200 flex items-center justify-center gap-2"
                >
                  Book this package
                  <i className="fas fa-arrow-right text-sm" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/offers/${campaignSlug}`, { replace: true })}
                  className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-3 px-6 rounded-xl transition"
                >
                  View other packages
                </button>
              </div>
            </div>

            <div className="lg:hidden mt-6 flex items-start gap-3 rounded-xl border border-purple-100 bg-purple-50/60 px-5 py-4 text-sm text-purple-900">
              <i className="far fa-calendar-check mt-0.5 text-purple-600" />
              <p>
                Select your preferred date and time after booking. Package pricing and discount are applied automatically.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}

export default PackageDetailPage
