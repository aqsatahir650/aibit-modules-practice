import React, { useState, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import Hero from '../components/Hero'
import Services from '../components/Services'
import Team from '../components/Team'
import About from '../components/About'
import Reviews from '../components/Reviews'
import Footer from '../components/Footer'
import { useSolutionConfig } from '../contexts/SolutionConfigContext'

/** Document navigation type is sticky for the whole SPA session — only use once. */
function readDocumentWasReloaded() {
  try {
    const nav = performance.getEntriesByType?.('navigation')?.[0]
    if (nav && typeof nav.type === 'string') return nav.type === 'reload'
    return performance.navigation?.type === 1
  } catch {
    return false
  }
}

const DOCUMENT_WAS_RELOADED = typeof window !== 'undefined' ? readDocumentWasReloaded() : false
/** Path at first JS load — used so F5 on `/services` does not treat Professionals nav as a home reload. */
const INITIAL_DOCUMENT_PATH = typeof window !== 'undefined' ? window.location.pathname : '/'
let homeColdStartHandled = false
/** When true, ignore leftover history scrollTo on the cold home mount after F5. */
let suppressStaleScrollToOnce = false

/**
 * HomePage Component with scroll restoration and deep-link routing.
 * Extracted from App.jsx for clean architecture.
 */
const HomePage = ({
  scrollToServices,
  categories,
  specialists,
  favoriteSpecialists,
  favoriteServices,
  bookings,
  onCategoryClick,
  onFavoriteSpecialist,
  onFavoriteService,
  onSpecialistClick,
  onBookClick,
  onConfirmBooking,
  onBookServiceFromFavorites,
  onBookSpecialistFromFavorites,
  onOfferClick,
  onRequireLogin,
  reviews,
  salon,
}) => {
  const { isEnabled } = useSolutionConfig()
  const location = useLocation()
  const processedStateRef = useRef(null)
  const scrolledToRef = useRef(null)
  const handlersRef = useRef({ onBookServiceFromFavorites, onBookSpecialistFromFavorites, specialists, onOfferClick })
  const [preSelectedService, setPreSelectedService] = useState(null)
  const savedScrollYRef = useRef(typeof window !== 'undefined' ? window.scrollY : 0)

  // Update handlers ref when they change
  useEffect(() => {
    handlersRef.current = { onBookServiceFromFavorites, onBookSpecialistFromFavorites, specialists, onOfferClick }
  }, [onBookServiceFromFavorites, onBookSpecialistFromFavorites, specialists, onOfferClick])

  // Cold start after F5 on `/`: open hero and drop leftover navbar scrollTo.
  // Must NOT run on later SPA remounts (e.g. Services → Professionals), or scrollTo is ignored.
  useEffect(() => {
    const prevRestoration = window.history.scrollRestoration
    try {
      window.history.scrollRestoration = 'manual'
    } catch {
      /* ignore */
    }

    const isColdStart = !homeColdStartHandled
    homeColdStartHandled = true

    const hasBookingDeepLink =
      location.state?.bookOffer ||
      location.state?.bookService ||
      location.state?.bookSpecialist ||
      location.state?.openServicesCart

    // Only pin to hero after F5 when the document itself loaded on `/`.
    // If the user refreshed `/services` then clicked Professionals, honor scrollTo.
    const forceHeroAfterReload =
      isColdStart && DOCUMENT_WAS_RELOADED && INITIAL_DOCUMENT_PATH === '/'
    const forceHeroNoTarget =
      isColdStart && !forceHeroAfterReload && !hasBookingDeepLink && !location.state?.scrollTo

    if (forceHeroAfterReload || forceHeroNoTarget) {
      if (forceHeroAfterReload) {
        suppressStaleScrollToOnce = true
        if (location.state?.scrollTo || location.state?.scrollNonce || window.location.hash) {
          window.history.replaceState(
            {
              ...(location.state && typeof location.state === 'object' ? location.state : {}),
              scrollTo: null,
              scrollNonce: null,
            },
            '',
            `${window.location.pathname}${window.location.search}`,
          )
        }
      }

      const goHero = () => {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      }
      goHero()
      const t1 = window.setTimeout(goHero, 0)
      const t2 = window.setTimeout(goHero, 50)
      const t3 = window.setTimeout(goHero, 150)
      const t4 = window.setTimeout(goHero, 400)

      return () => {
        clearTimeout(t1)
        clearTimeout(t2)
        clearTimeout(t3)
        clearTimeout(t4)
        try {
          window.history.scrollRestoration = prevRestoration || 'auto'
        } catch {
          /* ignore */
        }
      }
    }

    try {
      window.history.scrollRestoration = prevRestoration || 'auto'
    } catch {
      /* ignore */
    }
    return undefined
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- cold start / mount only

  useEffect(() => {
    // One-shot: ignore leftover scrollTo from history after a document reload of `/`.
    // Do not use performance.navigation.type on every remount — it stays "reload" all session
    // and was blocking Services → Professionals (and About/Reviews) section jumps.
    if (suppressStaleScrollToOnce) {
      suppressStaleScrollToOnce = false
      return undefined
    }

    const target = location.state?.scrollTo
    const nonce = location.state?.scrollNonce
    if (!target || nonce == null) return undefined
    const navKey = String(nonce)
    if (scrolledToRef.current === navKey) return undefined

    // Retry until the section is in the DOM (home remount / Strict Mode / slow paint).
    let cancelled = false
    let attempts = 0
    let timer = 0

    const tryScroll = () => {
      if (cancelled) return
      if (target === 'home') {
        scrolledToRef.current = navKey
        window.scrollTo({ top: 0, left: 0, behavior: 'smooth' })
        return
      }
      const el = document.getElementById(target)
      if (el) {
        scrolledToRef.current = navKey
        const navOffset = 80
        const top = el.getBoundingClientRect().top + window.scrollY - navOffset
        window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
        return
      }
      attempts += 1
      if (attempts < 40) {
        timer = window.setTimeout(tryScroll, 50)
      }
    }

    timer = window.setTimeout(tryScroll, 50)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [location.state?.scrollTo, location.state?.scrollNonce])

  useEffect(() => {
    let frame = 0
    let timer = 0
    const restoreTo = (y) => {
      if (Math.abs(window.scrollY - y) > 40) {
        window.scrollTo({ top: y, left: 0, behavior: 'instant' })
      }
    }
    const onVisibility = () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      if (document.visibilityState === 'hidden') {
        savedScrollYRef.current = window.scrollY
        return
      }
      const y = savedScrollYRef.current
      restoreTo(y)
      frame = requestAnimationFrame(() => restoreTo(y))
      timer = window.setTimeout(() => restoreTo(y), 180)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    const stateKey = location.state?.bookOffer
      ? `offer-${location.state.bookOffer?.id || 'unknown'}`
      : location.state?.bookService 
      ? `service-${location.state.bookService?.id || 'unknown'}`
      : location.state?.bookSpecialist 
      ? `specialist-${location.state.bookSpecialist}`
      : null
    
    // Wait for catalog data before applying an offer booking (services must resolve)
    if (location.state?.bookOffer && (!categories || categories.length === 0)) {
      return
    }

    // Only process if we haven't processed this state yet
    if (stateKey && processedStateRef.current !== stateKey) {
      processedStateRef.current = stateKey
      
      const { onBookServiceFromFavorites, onBookSpecialistFromFavorites, specialists, onOfferClick } = handlersRef.current

      // Handle "Book Now" from the offers campaign page
      if (location.state?.bookOffer && onOfferClick) {
        onOfferClick(location.state.bookOffer)
        window.history.replaceState({ ...location.state, bookOffer: null }, '')
      }
      
      // Handle favorite service click from Dashboard
      if (location.state?.bookService && onBookServiceFromFavorites) {
        // Store the service for Services component to use
        setPreSelectedService(location.state.bookService)
        onBookServiceFromFavorites(location.state.bookService)
        // Clear the state to prevent re-triggering
        window.history.replaceState({ ...location.state, bookService: null }, '')
        // Clear pre-selected service after a delay to allow Services component to process it
        setTimeout(() => {
          setPreSelectedService(null)
        }, 2000)
      }
      
      // Handle favorite specialist click from Dashboard
      if (location.state?.bookSpecialist && onBookSpecialistFromFavorites) {
        // Find specialist from specialists array
        const specialist = specialists.find(s => s.id === location.state.bookSpecialist) || location.state.specialist
        if (specialist) {
          onBookSpecialistFromFavorites(specialist)
          // Clear the state to prevent re-triggering
          window.history.replaceState({ ...location.state, bookSpecialist: null, specialist: null }, '')
        }
      }
    }
    
    // Reset processed state when location pathname changes (new navigation)
    if (!stateKey) {
      processedStateRef.current = null
      setPreSelectedService(null)
    }
  }, [location.pathname, location.state, categories])

  // Open login when redirected from a gated offers page
  useEffect(() => {
    if (location.pathname !== '/') return
    if (sessionStorage.getItem('open_login_for_offers') !== 'true') return
    sessionStorage.removeItem('open_login_for_offers')
    if (typeof onRequireLogin === 'function') onRequireLogin()
  }, [location.pathname, onRequireLogin])

  // After professional modal "view cart": keep sticky sidebar, don't open booking modal
  useEffect(() => {
    if (location.pathname !== '/') return
    if (sessionStorage.getItem('keepBookingCart') !== '1') return

    sessionStorage.removeItem('keepBookingCart')
    sessionStorage.removeItem('openBookingFromCart')

    const timer = setTimeout(() => {
      document.getElementById('services')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      window.dispatchEvent(new Event('expandServicesBookingCart'))
    }, 120)
    return () => clearTimeout(timer)
  }, [location.pathname, location.state])

  return (
    <>
      <Hero
        onBookNow={scrollToServices}
        onOfferClick={onOfferClick}
        onRequireLogin={onRequireLogin}
      />
      <Services 
        categories={categories}
        onCategoryClick={onCategoryClick}
        specialists={specialists}
        onConfirmBooking={onConfirmBooking}
        salon={salon}
        preSelectedService={preSelectedService}
        favoriteServices={favoriteServices}
        onFavoriteService={onFavoriteService}
      />
      <Team 
        specialists={specialists}
        favorites={favoriteSpecialists}
        onFavoriteClick={onFavoriteSpecialist}
        onSpecialistClick={onSpecialistClick}
        onBookClick={onBookClick}
      />
      <About salon={salon} />
      {isEnabled('salon.reviews') ? <Reviews reviews={reviews} /> : null}
      <Footer salon={salon} />
    </>
  )
}

export default HomePage
