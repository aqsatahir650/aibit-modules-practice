import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react'
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import { CurrencyProvider } from './contexts/CurrencyContext'
import { BrandThemeProvider } from './contexts/BrandThemeContext'
import ProtectedRoute from './components/auth/ProtectedRoute'
import Navigation from './components/Navigation'
import Hero from './components/Hero'
import Services from './components/Services'
import AllServicesPage from './components/AllServicesPage'
import AllProfessionalsPage from './components/AllProfessionalsPage'
import Team from './components/Team'
import About from './components/About'
import Reviews from './components/Reviews'
import Footer from './components/Footer'
import ResetPassword from './components/ResetPassword'
import VerifyResetCode from './components/VerifyResetCode'
import VerifyEmailCode from './components/VerifyEmailCode'
import AppResetPasswordBridge from './components/AppResetPasswordBridge'
import GlobalModals from './components/navigation/GlobalModals'
import { useBookingCreation } from './hooks/useBookingCreation'

// Lazy load heavy components for code splitting
const Dashboard = lazy(() => import('./components/Dashboard'))
const PrivacyPolicy = lazy(() => import('./components/PrivacyPolicy'))
const TermsOfService = lazy(() => import('./components/TermsOfService'))
const TermsOfUse = lazy(() => import('./components/TermsOfUse'))
const ContactPage = lazy(() => import('./components/ContactPage'))
const DeleteAccountPage = lazy(() => import('./components/DeleteAccountPage'))
const OffersPage = lazy(() => import('./components/OffersPage'))
const PackageDetailPage = lazy(() => import('./components/PackageDetailPage'))
import { getCategories } from './services/categoryService'
import { getServices } from './services/serviceService'
import { getProfessionals, clearProfessionalsCache, isServiceExcludedForProfessional, filterProfessionalsForService } from './services/professionalService'
import { getSalon } from './services/salonService'
import { useSalon } from './contexts/SalonContext'
import { getCancellationPolicy } from './services/cancellationPolicyService'
import { getReschedulePolicy } from './services/reschedulePolicyService'
import { getReviews, createReview, hasUserReviewedProfessionalForAppointment, recomputeAndPersistProfessionalRating, getReviewsByUser, getReviewsForUserAppointments } from './services/reviewService'
import { createAppointment, createMultiDayAppointments, getUserAppointments, getAvailableTimeSlots, findBestAvailableProfessional, cancelAppointment, cancelAppointmentsByGroupBookingId, updateAppointmentStatus, updateAppointmentPayment } from './services/appointmentService'
import { sendNotification, NOTIFICATION_TYPES, getNotifications, markNotificationAsRead, getUnreadNotificationCount, appendAdminCancellationReason } from './services/notificationService'
import { openNotificationDestination } from './utils/notificationNavigation'
import {
  readBookingCart,
  buildCartItem,
  findCategoryForService,
  mergeCartItems,
  cartToBookingServices,
  resolveCartSpecialist,
  dispatchRestoreBookingCart,
  BOOKING_CART_STORAGE_KEY,
  hydrateBookingCart,
  liveProfessionalForCart,
  hydrateBookingServices,
} from './utils/bookingCartUtils'
import { transformCategoriesWithServices, transformProfessionals, transformSalon, transformReviews, transformService, getProfileAvatarUrl } from './services/dataTransformer'
import { resolveMediaUrl } from './utils/mediaUrl'
import { belongsToSalon, getSelectedSalonId } from './utils/salonScope'
import { evaluateDurationOverflow, parseServiceDurationMinutes } from './utils/openHoursOverflow'
import { distributeServicesForMultiDay } from './utils/multiDayServices'
import DurationSplitModal from './components/booking/DurationSplitModal'
import PersistentCartModal from './components/booking/PersistentCartModal'
import { cartItemToBookingState } from './utils/cartItemHydrate'
import { getAllServices, convertAppointmentToBooking, formatDateForDisplay, formatTimeForDisplay, formatTimeFromDB, calculateBookingTotal, calculateBookingDuration, getPaymentStatus, isAppointmentExpired, isAppointmentAtLeastOneHourAway, getBookingProfessionalDisplay, getBookingProfessionalsForReview, getDealProfessionalsForReview, getDealReviewKey, areAllPackageVisitsCompleted, parseServiceDuration, calculateServiceTimeRange, parseAppointmentDateTime, formatRelativeTime, buildNotificationFromBooking, getDealRescheduleDateConstraints, getGroupBookingId, findDealSiblingBookings, getDealPrimaryBooking, resolvePackageDealForReschedule, isOfferDealBooking } from './components/Dashboard/dashboardUtils'
import { formatPrice } from './utils/currencyUtils'
import { useCurrency } from './contexts/CurrencyContext'
import { api, apiUrl, eventsUrl, getApiTokens, ensureValidSession, subscribeCatalogEvents } from './services/apiClient'
import { getWebAuthState } from './services/authService'
// RescheduleModal is now replaced by BookingModal with rescheduleMode prop
import { DEMO_USER_ID, isDemoMode } from './utils/demoMode'
import {
  savePendingBookingDraft,
  loadPendingBookingDraft,
  clearPendingBookingDraft,
} from './utils/pendingBookingDraft'
import {
  loadPackageProfessionalDraft,
  applyPackageProfessionalDraft,
} from './utils/packageBookingDraft'
import { clearBookingLocalState } from './utils/clearBookingLocalState'
import {
  SCHEDULING_MODE_PER_SERVICE,
  canUsePerServiceScheduling,
  applyScheduleToServices,
  earliestSelectionStart,
  serviceScheduleKey,
} from './utils/serviceScheduling'
import { buildOfferPolicyFields, getOfferPolicyFlags } from './utils/offerPackagePolicy'
import { buildDaySelectionsFromRescheduleGroup } from './utils/rescheduleSlotRules'
import {
  createPaymentHoldFromPending,
  confirmPaymentHold,
  releasePaymentHold,
} from './utils/paymentHoldUtils'
import {
  LoadingFallback,
  AuthCallback,
  ScrollToTopOnRouteChange,
  DealBookingLocationGuard,
  AppNavigateListener,
  getPostAuthRedirectPath,
} from './components/navigation/RouteHelpers'
import HomePage from './pages/HomePage'
import { useSolutionConfig } from './contexts/SolutionConfigContext'
import NavigationWrapper from './components/navigation/NavigationWrapper'
import PreparingWebsite from './components/PreparingWebsite'

function App() {
  const { user, profile, loading: authLoading, isWebCustomer, signOut } = useAuth()
  const { selectedSalon, salonId, salonReady } = useSalon()
  const { business, isEnabled } = useSolutionConfig()

  // Dynamically update browser tab title based on selected salon branch name
  useEffect(() => {
    document.title = business?.websiteTitle || `${business?.businessName || selectedSalon?.name || 'Salon'} - Book Your Perfect Experience`
    if (business?.faviconUrl) {
      const link = document.querySelector("link[rel='icon']")
      if (link) link.setAttribute('href', business.faviconUrl)
    }
    const siteName = business?.businessName || selectedSalon?.name || 'Salon'
    const description = business?.businessDescription || business?.tagline || `${siteName} - Book salon services online.`
    const setMeta = (selector, value) => {
      const el = document.querySelector(selector)
      if (el && value) el.setAttribute(el.hasAttribute('content') ? 'content' : 'href', value)
    }
    setMeta("meta[name='description']", description)
    setMeta("meta[name='author']", siteName)
    setMeta("meta[property='og:site_name']", siteName)
    setMeta("meta[property='og:title']", document.title)
    setMeta("meta[property='og:description']", description)
    setMeta("meta[name='twitter:title']", document.title)
    setMeta("meta[name='twitter:description']", description)
    const siteUrl = String(business?.customerWebUrl || window.location.origin || '').replace(/\/$/, '')
    if (siteUrl) {
      setMeta("link[rel='canonical']", `${siteUrl}/`)
      setMeta("meta[property='og:url']", `${siteUrl}/`)
    }
    const shareImage = business?.logoUrl || business?.faviconUrl
    if (shareImage) {
      const absoluteImage = /^https?:\/\//i.test(shareImage) ? shareImage : `${siteUrl}${shareImage.startsWith('/') ? shareImage : `/${shareImage}`}`
      setMeta("meta[property='og:image']", absoluteImage)
      setMeta("meta[name='twitter:image']", absoluteImage)
    }
  }, [selectedSalon, business])
  
  // OAuth is handled by authService; AuthContext resumes via getWebAuthState()
  
  // Explicitly handle OAuth callback on mount
  useEffect(() => {
    const handleOAuthCallback = async () => {
      const pathname = window.location.pathname
      const isResetPasswordRoute =
        pathname === '/reset-password' || pathname === '/resetpassword'
      const isAuthCallbackRoute = pathname === '/auth/callback'

      // Let ResetPassword and AuthCallback handle their own routes
      if (isResetPasswordRoute || isAuthCallbackRoute) return

      const hash = window.location.hash

      // Recovery links that land on the home page should go to the reset form
      if (hash.includes('type=recovery')) {
        window.location.replace(`/reset-password${window.location.search}${hash}`)
        return
      }

      // PKCE password-reset codes (not OAuth — OAuth uses /auth/callback)
      const code = new URL(window.location.href).searchParams.get('code')
      if (code) {
        window.location.replace(`/reset-password${window.location.search}${hash}`)
        return
      }

      // Check if URL contains OAuth tokens
      const isOAuthCallback = hash && (
        hash.includes('access_token=') || 
        hash.includes('error=')
      )
      
      if (isOAuthCallback) {
        const tokens = getApiTokens()
        const state = tokens.access ? await getWebAuthState() : { isAuthenticated: false, user: null }
        
        if (state.isAuthenticated && state.user) {
          window.history.replaceState(null, '', window.location.pathname)
        }
      }
    }
    
    handleOAuthCallback()
  }, []) // Only run on mount
  const [showAuth, setShowAuth] = useState(false)
  const [showPersistentCart, setShowPersistentCart] = useState(false)
  const [authMode, setAuthMode] = useState('login')
  const [showForgotPassword, setShowForgotPassword] = useState(false)
  const [authSuccessMessage, setAuthSuccessMessage] = useState('')

  useEffect(() => {
    if (sessionStorage.getItem('open_login_after_reset') === 'true') {
      sessionStorage.removeItem('open_login_after_reset')
      const message = sessionStorage.getItem('auth_success_message')
      if (message) {
        sessionStorage.removeItem('auth_success_message')
        setAuthSuccessMessage(message)
        setTimeout(() => setAuthSuccessMessage(''), 6000)
      }
      setAuthMode('login')
      setShowAuth(true)
    }
  }, [])

  // Open login modal in-place (e.g. Book on deals while signed out) — stay on current page
  useEffect(() => {
    const onRequireLogin = (event) => {
      setAuthMode('login')
      setShowAuth(true)
      pendingBookingRestoredRef.current = false
      const fromEvent = event?.detail?.message
      const fromStorage = sessionStorage.getItem('auth_success_message')
      if (fromStorage) sessionStorage.removeItem('auth_success_message')
      const message = fromEvent || fromStorage || ''
      if (message) {
        setAuthSuccessMessage(message)
        setTimeout(() => setAuthSuccessMessage(''), 6000)
      } else {
        setAuthSuccessMessage('')
      }
    }
    window.addEventListener('requireLogin', onRequireLogin)
    return () => window.removeEventListener('requireLogin', onRequireLogin)
  }, [])
  const [showTeamBooking, setShowTeamBooking] = useState(false)
  const [showServiceBooking, setShowServiceBooking] = useState(false)
  const [showCategoryPage, setShowCategoryPage] = useState(false)
  const [showSpecialistProfile, setShowSpecialistProfile] = useState(false)
  const [alert, setAlert] = useState({ show: false, type: 'info', title: '', message: '' })
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [selectedSpecialist, setSelectedSpecialist] = useState(null)
  const [durationSplitPlannerData, setDurationSplitPlannerData] = useState(null)
  const [favorites, setFavorites] = useState({ specialists: [], services: [] })
  // Favorite associations state
  const [favoriteServicesWithAssociations, setFavoriteServicesWithAssociations] = useState([])
  const [favoriteProfessionalsWithAssociations, setFavoriteProfessionalsWithAssociations] = useState([])
  const [favoriteAppointments, setFavoriteAppointments] = useState([])
  const isTogglingFavoriteRef = useRef(false)
  // Favorite modals
  const [showFavoriteServiceModal, setShowFavoriteServiceModal] = useState(false)
  const [showFavoriteProfessionalModal, setShowFavoriteProfessionalModal] = useState(false)
  const [pendingFavoriteService, setPendingFavoriteService] = useState(null)
  const [pendingFavoriteProfessional, setPendingFavoriteProfessional] = useState(null)
  const [bookings, setBookings] = useState([]) // Local bookings (for conflict checking)
  const [appointments, setAppointments] = useState([]) // Database appointments
  const allBookingsForConflicts = React.useMemo(() => {
    return [
      ...(appointments || []).map((apt) => convertAppointmentToBooking(apt)).filter(Boolean),
      ...(bookings || []).filter((b) => !appointments?.some((apt) => String(apt.id) === String(b.id)))
    ]
  }, [appointments, bookings])
  const [bookingData, setBookingData] = useState({
    specialist: null,
    services: [],
    date: '',
    time: null,
    paymentMethod: 'card',
    discountCode: '',
    discount: 0,
    deal: null,
    schedulingMode: 'continuous',
    serviceTimeSelections: {},
  })
  /** Package reschedule: cancel this group after new multi-day booking succeeds */
  const [rescheduleGroupBookingId, setRescheduleGroupBookingId] = useState(null)
  const [pendingPackageReschedule, setPendingPackageReschedule] = useState(null)
  const pendingPackageRescheduleRef = useRef(null)
  useEffect(() => {
    pendingPackageRescheduleRef.current = pendingPackageReschedule
  }, [pendingPackageReschedule])
  /** After user picks new slot(s), fee payment may run before completing reschedule */
  const pendingRescheduleCompletionRef = useRef(null)
  const [pendingRescheduleCompletion, setPendingRescheduleCompletion] = useState(null)
  useEffect(() => {
    pendingRescheduleCompletionRef.current = pendingRescheduleCompletion
  }, [pendingRescheduleCompletion])
  // Multi-category booking structure: [{category: {id, name}, services: [{service, professional}], ...}]
  const [multiCategoryBooking, setMultiCategoryBooking] = useState([])
  const [showMultiCategoryBooking, setShowMultiCategoryBooking] = useState(false)
  const [teamBookingStep, setTeamBookingStep] = useState(1)
  const [serviceBookingStep, setServiceBookingStep] = useState(1)
  const [showPaymentModal, setShowPaymentModal] = useState(false)
  const [paymentMode, setPaymentMode] = useState('booking') // 'booking' | 'reschedule_fee' | 'outstanding_fees'
  const [rescheduleFeeContext, setRescheduleFeeContext] = useState(null)
  const [rescheduleAfterFeeBooking, setRescheduleAfterFeeBooking] = useState(null)
  const [pendingAppointmentData, setPendingAppointmentData] = useState(null)
  const [cancellationPolicy, setCancellationPolicy] = useState(null)
  const [reschedulePolicy, setReschedulePolicy] = useState(null)
  const pendingBookingRestoredRef = useRef(false)

  // Handle account deactivation globally
  useEffect(() => {
    const handleAccountDeactivated = async (e) => {
      const rawMsg = e.detail?.message || ''
      const msg =
        !rawMsg || rawMsg === 'Account is inactive' || rawMsg.toLowerCase().includes('inactive')
          ? 'Your account has been deactivated by the administrator. Please contact support for assistance.'
          : rawMsg
      setAlert({
        show: true,
        type: 'error',
        title: 'Account Deactivated',
        message: msg,
      })
      if (user) {
        await signOut()
      }
    }
    window.addEventListener('account_deactivated', handleAccountDeactivated)
    return () => window.removeEventListener('account_deactivated', handleAccountDeactivated)
  }, [user, signOut])

  // Refresh token failed / reused after rotation → clear session quietly (do not force login modal)
  useEffect(() => {
    let handling = false
    const handleAuthSessionExpired = async () => {
      if (handling) return
      // Try Demo has no real tokens — ignore API 401 noise so booking stays in demo
      if (isDemoMode()) return
      handling = true
      try {
        if (user && !user._demo) {
          try {
            await signOut()
          } catch {
            /* tokens may already be cleared */
          }
        }
      } finally {
        setTimeout(() => {
          handling = false
        }, 1500)
      }
    }
    window.addEventListener('auth_session_expired', handleAuthSessionExpired)
    return () => window.removeEventListener('auth_session_expired', handleAuthSessionExpired)
  }, [user, signOut])

  // Keep booking draft in localStorage while a booking modal is open so Google/Facebook
  // OAuth (full page redirect) can restore services/professionals after login.
  useEffect(() => {
    if (!showServiceBooking && !showTeamBooking) return
    if (!bookingData?.services?.length) return
    // Cart Change pro/time is not an OAuth booking draft — saving it would
    // reopen Select Professional after the user closes the modal.
    if (bookingData?.editingCartItemId) return
    pendingBookingRestoredRef.current = false
    savePendingBookingDraft({
      bookingData,
      serviceBookingStep,
      teamBookingStep,
      showServiceBooking,
      showTeamBooking,
      userId: user?.id || null,
      returnPath: typeof window !== 'undefined' ? (window.location.pathname + window.location.search) : '/',
    })
  }, [
    bookingData,
    serviceBookingStep,
    teamBookingStep,
    showServiceBooking,
    showTeamBooking,
    user?.id,
  ])

  // Final flush right before OAuth redirect leaves the page
  useEffect(() => {
    const flush = () => {
      if (!showServiceBooking && !showTeamBooking) return
      if (!bookingData?.services?.length) return
      savePendingBookingDraft({
        bookingData,
        serviceBookingStep,
        teamBookingStep,
        showServiceBooking,
        showTeamBooking,
        userId: user?.id || null,
      })
    }
    window.addEventListener('flush-pending-booking-draft', flush)
    return () => window.removeEventListener('flush-pending-booking-draft', flush)
  }, [
    bookingData,
    serviceBookingStep,
    teamBookingStep,
    showServiceBooking,
    showTeamBooking,
    user?.id,
  ])

  // Drop booking drafts when the signed-in identity changes (logout, delete, new account).
  const bookingDraftUserIdRef = useRef(user?.id || null)
  useEffect(() => {
    const nextId = user?.id || null
    const prevId = bookingDraftUserIdRef.current
    if (prevId && prevId !== nextId) {
      clearBookingLocalState({ clearCart: false })
      pendingBookingRestoredRef.current = false
    }
    bookingDraftUserIdRef.current = nextId
  }, [user?.id])

  // One-time: purge legacy unscoped drafts left from before user-scoped storage.
  useEffect(() => {
    try {
      const raw = localStorage.getItem('pendingBookingDraft')
      if (raw) {
        const draft = JSON.parse(raw)
        if (draft && typeof draft === 'object' && draft.userId == null && draft.awaitingAuth !== true) {
          clearPendingBookingDraft()
        }
      }
    } catch {
      clearPendingBookingDraft()
    }
    // Drop bare-array package drafts (old format had no owner).
    try {
      const keys = []
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const key = sessionStorage.key(i)
        if (!key || !key.startsWith('packageBookingPros:')) continue
        try {
          const parsed = JSON.parse(sessionStorage.getItem(key))
          if (Array.isArray(parsed) || (parsed && typeof parsed === 'object' && parsed.userId == null)) {
            keys.push(key)
          }
        } catch {
          keys.push(key)
        }
      }
      keys.forEach((key) => sessionStorage.removeItem(key))
    } catch {
      /* ignore */
    }
  }, [])
  
  // Cancel/reschedule policy helpers live in NavigationWrapper via usePolicyPreviews (API)

  // Real data from Supabase
  const [categories, setCategories] = useState([])
  const [services, setServices] = useState([])
  const [specialists, setSpecialists] = useState([])
  const [salon, setSalon] = useState(null)
  const [reviews, setReviews] = useState([])
  const [dataLoading, setDataLoading] = useState(true)

  // After OAuth redirect or post-verification login, restore the in-progress booking once catalog data is ready.
  // Skip if a booking modal is already open (email/password login keeps React state).
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/verify-email')) return
    if (pendingBookingRestoredRef.current) return
    if (authLoading) return
    if (!user && !isDemoMode()) return
    if (!categories || categories.length === 0) return

    // If a new user does not have a preferred branch chosen yet, do NOT auto-open any booking modal
    if (user && !profile?.preferred_salon_id) {
      clearPendingBookingDraft()
      return
    }

    if (showServiceBooking || showTeamBooking) {
      clearPendingBookingDraft()
      return
    }

    const draft = loadPendingBookingDraft(undefined, user?.id || null, {
      allowGuestAuthHandoff: true,
    })
    if (!draft?.bookingData?.services?.length) return
    // Stale cart-edit drafts must never reopen Change professional.
    if (draft.bookingData?.editingCartItemId) {
      clearPendingBookingDraft()
      return
    }

    pendingBookingRestoredRef.current = true

    const restoredServices = (draft.bookingData.services || []).map((service) => {
      const professional = service.professional || service.selectedProfessional || null
      return {
        ...service,
        professional,
        selectedProfessional: service.selectedProfessional || professional,
        professional_id:
          service.professional_id ||
          (professional && professional.id !== 'any' ? professional.id : null),
      }
    })

    setBookingData((prev) => ({
      ...prev,
      ...draft.bookingData,
      services: restoredServices,
      daySelections: draft.bookingData.daySelections || prev.daySelections || [],
    }))
    if (draft.showTeamBooking) {
      setShowTeamBooking(true)
      setShowServiceBooking(false)
      setTeamBookingStep(draft.teamBookingStep || 2)
    } else {
      setShowServiceBooking(true)
      setShowTeamBooking(false)
      setServiceBookingStep(draft.serviceBookingStep || 2)
    }

    // Restore Services-page selection checks (professional borders / Selected buttons)
    try {
      const summary =
        (Array.isArray(draft.servicesBookingSummary) && draft.servicesBookingSummary.length > 0
          ? draft.servicesBookingSummary
          : restoredServices.map((service) => ({
              service: {
                id: service.id,
                name: service.name,
                price: service.price,
                duration: service.duration,
                description: service.description,
                category_id: service.category_id,
                category: service.category || null,
              },
              professional: service.professional || service.selectedProfessional || null,
              category: service.category
                ? { id: service.category.id, name: service.category.name }
                : null,
            })).filter((item) => item.service?.id && item.professional?.id))

      if (summary.length > 0) {
        localStorage.setItem('servicesBookingSummary', JSON.stringify(summary))
        window.dispatchEvent(new CustomEvent('restoreServicesBookingSummary', { detail: summary }))
      }
    } catch (e) {
      console.warn('Failed to restore services booking summary UI', e)
    }

    clearPendingBookingDraft()
    setAuthSuccessMessage('Welcome back! Your booking selections were restored.')
    setTimeout(() => setAuthSuccessMessage(''), 4000)
  }, [authLoading, user, categories, showServiceBooking, showTeamBooking])
  
  // Load favorite associations when favorites change (must be after services, categories, specialists are declared)
  useEffect(() => {
    const loadFavoriteAssociations = async () => {
      if (isTogglingFavoriteRef.current) return
      if (!user?.id && !isDemoMode()) return
      const favUserId = user?.id || DEMO_USER_ID
      
      try {
        const { getFavoriteServiceIds, getFavoriteProfessionalIds, getFavoriteAppointments } = await import('./services/favoritesService')
        const [servicesResult, professionalsResult, appointmentsResult] = await Promise.all([
          getFavoriteServiceIds(favUserId),
          getFavoriteProfessionalIds(favUserId),
          getFavoriteAppointments(favUserId)
        ])

        if (isTogglingFavoriteRef.current) return
        
        if (servicesResult.data && servicesResult.data.length > 0) {
          // Map service IDs with their professional associations (this branch only)
          const allServicesList = services && services.length > 0 ? services : getAllServices(categories)
          const servicesWithAssociations = servicesResult.data
            .map((fav) => {
              const matchedService = allServicesList.find(
                (s) => String(s.id) === String(fav.service_id),
              )
              // Must exist in this branch (or HQ shared) catalog — never keep other-branch-only rows
              const service = matchedService || (fav.isDeactivated ? fav : null)
              if (!service) return null
              const isServiceDeactivated = Boolean(
                fav.isDeactivated ||
                  fav.is_active === 0 ||
                  fav.is_active === false ||
                  (matchedService &&
                    (matchedService.is_active === 0 || matchedService.is_active === false)),
              )
              const matchedSpecialist = fav.professional_id
                ? specialists.find((s) => String(s.id) === String(fav.professional_id))
                : null
              // Linked pro only if on this branch; otherwise drop the link (keep service fav)
              const professional = matchedSpecialist || null
              const isProDeactivated = Boolean(
                professional &&
                  (professional.isDeactivated ||
                    professional.is_active === 0 ||
                    professional.is_active === false),
              )
              return {
                ...service,
                ...fav,
                id: String(fav.service_id),
                service_id: String(fav.service_id),
                name: service.name || fav.name || 'Service',
                price_from: service.price_from ?? fav.price_from,
                duration_minutes: service.duration_minutes ?? fav.duration_minutes,
                is_active: isServiceDeactivated ? 0 : 1,
                isDeactivated: isServiceDeactivated,
                associatedProfessional: professional,
                associatedProfessionalDeactivated: isProDeactivated,
              }
            })
            .filter(Boolean)
          setFavoriteServicesWithAssociations(servicesWithAssociations)
        } else {
          setFavoriteServicesWithAssociations([])
        }
        
        if (professionalsResult.data && professionalsResult.data.length > 0) {
          const allServicesList = services && services.length > 0 ? services : getAllServices(categories)
          const professionalsWithAssociations = professionalsResult.data
            .map((fav) => {
              const matchedSpecialist = specialists.find(
                (s) => String(s.id) === String(fav.professional_id),
              )
              // Must be on this branch's staff list (or already marked deactivated for this salon)
              if (!matchedSpecialist && !fav.isDeactivated) return null
              const professional = matchedSpecialist || fav
              const isDeactivated = Boolean(
                fav.isDeactivated ||
                  fav.is_active === 0 ||
                  fav.is_active === false ||
                  (matchedSpecialist &&
                    (matchedSpecialist.is_active === 0 || matchedSpecialist.is_active === false)),
              )
              const associatedServices = fav.service_ids
                ? allServicesList.filter(
                    (s) =>
                      Array.isArray(fav.service_ids) &&
                      fav.service_ids.map(String).includes(String(s.id)),
                  )
                : []
              return {
                ...professional,
                ...fav,
                id: String(fav.professional_id),
                professional_id: String(fav.professional_id),
                name: professional.name || fav.name || 'Professional',
                role: professional.role || fav.role || professional.specialty || fav.specialty || '',
                specialty: professional.specialty || fav.specialty || professional.role || fav.role || '',
                image: professional.image || professional.image_url || fav.image || fav.image_url || null,
                image_url: professional.image_url || professional.image || fav.image_url || fav.image || null,
                rating: professional.rating ?? fav.rating ?? 0,
                reviewCount:
                  professional.reviewCount ?? fav.reviewCount ?? fav.review_count ?? 0,
                is_active: isDeactivated ? 0 : 1,
                isDeactivated,
                associatedServices,
              }
            })
            .filter(Boolean)
          setFavoriteProfessionalsWithAssociations(professionalsWithAssociations)
        } else {
          setFavoriteProfessionalsWithAssociations([])
        }
        
        if (appointmentsResult.data) {
          setFavoriteAppointments(appointmentsResult.data || [])
        } else {
          setFavoriteAppointments([])
        }
      } catch (error) {
        console.error('Error loading favorite associations:', error)
      }
    }
    
    loadFavoriteAssociations()
  }, [user?.id, favorites?.services, favorites?.specialists, services, categories, specialists, salonId])

  // Handle "Book Again" from Cancelled (localStorage on cold load + custom event for SPA)
  useEffect(() => {
    const applyBookAgainPayload = (payload) => {
      if (!payload) return false

      // Deactivated-service Replace & Book: stay on /services catalog to add replacements.
      if (payload.openCatalog) {
        setBookingData((prev) => ({
          ...prev,
          services: Array.isArray(payload.services) ? payload.services : [],
          specialist: payload.specialist || { id: 'any', name: 'Any Specialist' },
          date: '',
          time: null,
          deal: null,
          daySelections: [],
          schedulingMode: 'continuous',
          serviceTimeSelections: {},
          fromCancelled: Boolean(payload.fromCancelled || payload.cancelledAppointmentId),
          cancelledAppointmentId: payload.cancelledAppointmentId || null,
          cancelledAppointment: payload.cancelledAppointment || null,
          replaceServicesHint: payload.replaceServicesHint || null,
          visitReschedule: null,
          packageReschedule: null,
          rescheduleGroupAppointments: null,
        }))
        setShowServiceBooking(false)
        try {
          window.dispatchEvent(new CustomEvent('app:navigate', { detail: { to: '/services' } }))
        } catch (_) {
          /* ignore */
        }
        return true
      }

      if (!Array.isArray(payload.services) || payload.services.length === 0) {
        return false
      }
      setBookingData((prev) => ({
        ...prev,
        services: payload.services,
        specialist: payload.specialist || null,
        date: '',
        time: null,
        deal: null,
        daySelections: [],
        schedulingMode: 'continuous',
        serviceTimeSelections: {},
        fromCancelled: Boolean(payload.fromCancelled || payload.cancelledAppointmentId),
        cancelledAppointmentId: payload.cancelledAppointmentId || null,
        cancelledAppointment: payload.cancelledAppointment || null,
        replaceServicesHint: null,
        // Clear reschedule context so Book Again is a fresh booking
        visitReschedule: null,
        packageReschedule: null,
        rescheduleGroupAppointments: null,
      }))
      setShowServiceBooking(true)
      // Replace & Book opens specialist step; normal Book Again goes to date/time
      setServiceBookingStep(Number(payload.serviceBookingStep) === 1 ? 1 : 2)
      return true
    }

    try {
      const raw = localStorage.getItem('bookAgainPayload')
      if (raw) {
        const payload = JSON.parse(raw)
        if (applyBookAgainPayload(payload)) {
          localStorage.removeItem('bookAgainPayload')
        } else {
          localStorage.removeItem('bookAgainPayload')
        }
      }
    } catch (error) {
      console.error('Failed to apply book-again payload', error)
      localStorage.removeItem('bookAgainPayload')
    }

    const onBookAgainEvent = (event) => {
      const payload = event?.detail
      if (applyBookAgainPayload(payload)) {
        try {
          localStorage.removeItem('bookAgainPayload')
        } catch (_) {
          /* ignore */
        }
      }
    }
    window.addEventListener('app:bookAgain', onBookAgainEvent)
    return () => window.removeEventListener('app:bookAgain', onBookAgainEvent)
  }, [])

  // If user abandons Replace & Book catalog and clears the cart, drop rebook flags
  // so a later normal /services booking is not treated as Book Again.
  useEffect(() => {
    const clearRebookContext = () => {
      setBookingData((prev) => {
        if (
          !prev?.fromCancelled &&
          !prev?.cancelledAppointmentId &&
          !prev?.cancelledAppointment &&
          !prev?.replaceServicesHint
        ) {
          return prev
        }
        return {
          ...prev,
          fromCancelled: false,
          cancelledAppointmentId: null,
          cancelledAppointment: null,
          replaceServicesHint: null,
        }
      })
    }
    window.addEventListener('clearServicesBookingSummary', clearRebookContext)
    return () => window.removeEventListener('clearServicesBookingSummary', clearRebookContext)
  }, [])

  useEffect(() => {
    const openCart = () => setShowPersistentCart(true)
    window.addEventListener('openPersistentCart', openCart)
    return () => window.removeEventListener('openPersistentCart', openCart)
  }, [])

  // Offer booking is opened from HomePage via location.state.bookOffer
  // (App sits outside the Router, so it does not re-render on SPA navigation).

  // Function to refresh professionals only (for after rating updates)
  const refreshProfessionals = React.useCallback(async () => {
    try {
      clearProfessionalsCache()
      const professionalsResult = await getProfessionals()
      
      if (professionalsResult.error) {
        console.error('Error refreshing professionals:', professionalsResult.error)
      } else {
        const transformedProfessionals = transformProfessionals(professionalsResult.data || [])
        setSpecialists(transformedProfessionals)
      }
    } catch (error) {
      console.error('Error in refreshProfessionals:', error)
    }
  }, [])

  // Shared function to load all data
  const loadAllData = React.useCallback(async ({ showOverlay = false } = {}) => {
      const overlaySafety = setTimeout(() => setDataLoading(false), 4000)
      try {
        if (showOverlay) {
          setDataLoading(true)
        }

        // Drop previous branch reviews immediately so they never flash on the new salon.
        setReviews([])

        const fetchCatalog = async () =>
          Promise.all([
            getCategories(),
            getServices(),
            getProfessionals(),
            getSalon(),
          ])

        let [categoriesResult, servicesResult, professionalsResult, salonResult] =
          await fetchCatalog()

        // New-tab / transient network: one quiet retry if catalog came back empty or errored.
        const catalogEmpty =
          !!(categoriesResult.error || servicesResult.error) ||
          (!(categoriesResult.data || []).length && !(servicesResult.data || []).length)
        if (catalogEmpty) {
          await new Promise((r) => setTimeout(r, 400))
          ;[categoriesResult, servicesResult, professionalsResult, salonResult] =
            await fetchCatalog()
        }

        if (categoriesResult.error) {
          console.error('❌ Error loading categories:', categoriesResult.error)
        }
        if (servicesResult.error) {
          console.error('❌ Error loading services:', servicesResult.error)
        }
        if (!categoriesResult.error && !servicesResult.error) {
          const transformedCategories = transformCategoriesWithServices(
            categoriesResult.data || [],
            servicesResult.data || []
          )
          setCategories(transformedCategories)
          setServices(servicesResult.data || [])
        } else if (!servicesResult.error && Array.isArray(servicesResult.data)) {
          setServices(servicesResult.data || [])
        }

        if (professionalsResult.error) {
          console.error('❌ Error loading professionals:', professionalsResult.error)
        } else {
          const transformedProfessionals = transformProfessionals(professionalsResult.data || [])
          setSpecialists(transformedProfessionals)
        }

        if (salonResult.error) {
          console.error('❌ Error loading salon:', salonResult.error)
        } else if (!salonResult.data) {
          // No salon row yet — keep existing local fallback
        } else {
          const transformedSalon = transformSalon(salonResult.data)
          if (transformedSalon) {
            setSalon(transformedSalon)
          }
        }

        const requestedSalonId = salonId
        getReviews(12, 0).then((reviewsResult) => {
          // Ignore stale responses after a branch switch.
          if (String(requestedSalonId || '') !== String(getSelectedSalonId() || '')) return
          if (reviewsResult.error) {
            console.error('❌ Error loading reviews:', reviewsResult.error)
            return
          }
          setReviews(
            transformReviews(reviewsResult.data || [], {
              user,
              profile,
            })
          )
        }).catch((error) => {
          console.error('❌ Exception while loading reviews:', error)
        })
      } catch (error) {
      console.error('❌ Exception while loading data:', error)
      } finally {
        clearTimeout(overlaySafety)
        setDataLoading(false)
      }
  }, [salonId])

  // Keep the logged-in user's review cards in sync when they change their profile photo
  useEffect(() => {
    if (!user?.id) return
    const avatar = resolveMediaUrl(getProfileAvatarUrl(profile, user), apiUrl())
    if (!avatar) return
    setReviews((prev) => {
      if (!prev?.length) return prev
      let changed = false
      const next = prev.map((review) => {
        if (String(review.userId) !== String(user.id) || review.image === avatar) return review
        changed = true
        return { ...review, image: avatar }
      })
      return changed ? next : prev
    })
  }, [user?.id, profile?.profile_image_url])

  // Track if data has been loaded to prevent multiple loads
  const dataLoadedRef = useRef(false)
  const loadTimeoutRef = useRef(null)
  const lastUserEmailRef = useRef(null)

  // Load catalog as soon as salon is ready — do not wait on auth (public endpoints).
  useEffect(() => {
    const currentUserEmail = user?.email || null

    if (loadTimeoutRef.current) {
      clearTimeout(loadTimeoutRef.current)
      loadTimeoutRef.current = null
    }

    if (!salonReady || !salonId) return

    const shouldReloadForUser = lastUserEmailRef.current !== currentUserEmail
    if (!dataLoadedRef.current || shouldReloadForUser) {
      const isFirstLoad = !dataLoadedRef.current
      dataLoadedRef.current = true
      lastUserEmailRef.current = currentUserEmail
      loadAllData({ showOverlay: isFirstLoad })
      return
    }

    // Auth still resolving on a new tab — keep a safety load if catalog stayed empty.
    if (authLoading) {
      loadTimeoutRef.current = setTimeout(() => {
        loadAllData({ showOverlay: categories.length === 0 })
      }, 2000)
    }
  }, [authLoading, user?.id, user?.email, isWebCustomer, loadAllData, salonReady, salonId])

  // If a new tab finished auth but catalog never populated, force one more fetch.
  const emptyCatalogRetryRef = useRef(false)
  useEffect(() => {
    if (authLoading || !salonReady || !salonId) return
    if (categories.length > 0 || specialists.length > 0) {
      emptyCatalogRetryRef.current = false
      return
    }
    if (emptyCatalogRetryRef.current) return
    emptyCatalogRetryRef.current = true
    const t = setTimeout(() => {
      loadAllData({ showOverlay: false })
    }, 600)
    return () => clearTimeout(t)
  }, [authLoading, salonReady, salonId, categories.length, specialists.length, loadAllData])

  useEffect(() => {
    const effectiveId = user?.id || (isDemoMode() ? DEMO_USER_ID : null)
    if (!effectiveId) return
    let active = true
    getUserAppointments(effectiveId, { allSalons: true })
      .then((res) => {
        if (active && res?.success && Array.isArray(res.data)) {
          setAppointments(res.data)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [user?.id])

  const lastLoadedSalonIdRef = useRef(null)
  useEffect(() => {
    if (!salonReady || !salonId) return
    if (lastLoadedSalonIdRef.current === salonId) return
    const hadSalon = lastLoadedSalonIdRef.current != null
    lastLoadedSalonIdRef.current = salonId
    // First salon selection OR branch switch — always load catalog for this salon.
    if (hadSalon) {
      setBookings([])
      setAppointments([])
      setReviews([])
    }
    dataLoadedRef.current = true
    emptyCatalogRetryRef.current = false
    loadAllData({ showOverlay: true })
  }, [salonReady, salonId, loadAllData])

  useEffect(() => {
    if (!salonReady) return

    let debounceTimer = null
    const refreshCatalog = () => {
      clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        clearProfessionalsCache()
        loadAllData({ showOverlay: false })
        window.dispatchEvent(new CustomEvent('refreshFavorites'))
      }, 250)
    }

    const unsubscribe = subscribeCatalogEvents(salonId, refreshCatalog)

    return () => {
      clearTimeout(debounceTimer)
      unsubscribe()
    }
  }, [salonReady, salonId, loadAllData])

  useEffect(() => {
    if (!specialists.length && !categories.length) return
    setBookingData((prev) => {
      const freezeCatalogPrices = Boolean(
        (prev.deal?.id && !prev.deal?.isDurationSplit) || prev.packageReschedule?.active
      )
      const specialist = liveProfessionalForCart(prev.specialist, specialists)
      const prevServices = prev.services || []
      const services = hydrateBookingServices(prevServices, specialists, categories, { freezeCatalogPrices })
      const specialistChanged = specialist !== prev.specialist
      const servicesChanged = services !== prevServices
      if (!specialistChanged && !servicesChanged) return prev
      const discount =
        prev.deal && !prev.deal.isDurationSplit
          ? Number(prev.deal?.pricing?.discount ?? prev.deal?.pricing?.discountAmount ?? prev.discount) || 0
          : prev.discount
      return { ...prev, specialist, services, discount }
    })
    setSelectedSpecialist((prev) => {
      if (!prev) return prev
      const live = liveProfessionalForCart(prev, specialists)
      return live === prev ? prev : live || prev
    })
    try {
      const cart = readBookingCart()
      if (cart.length) {
        const next = hydrateBookingCart(cart, specialists, categories)
        if (next !== cart) {
          localStorage.setItem(BOOKING_CART_STORAGE_KEY, JSON.stringify(next))
          dispatchRestoreBookingCart(next)
        }
      }
    } catch {
      /* ignore */
    }
  }, [specialists, categories])

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (loadTimeoutRef.current) {
        clearTimeout(loadTimeoutRef.current)
      }
    }
  }, [])

  // Only reset data loaded flag on actual logout (not temporary state changes)
  useEffect(() => {
    const currentUserEmail = user?.email || null
    
    // If user was logged in and now they're not (real logout)
    if (lastUserEmailRef.current !== null && currentUserEmail === null) {
      dataLoadedRef.current = false
      lastUserEmailRef.current = null
    }
  }, [user?.email])


  // Load favorites scoped to the selected branch (match app: other-branch favs stay hidden
  // unless the same service/pro exists in this catalog).
  useEffect(() => {
    let cancelled = false

    // Clear immediately on branch switch so Branch A favs do not flash on Branch B.
    setFavorites({ specialists: [], services: [] })
    setFavoriteServicesWithAssociations([])
    setFavoriteProfessionalsWithAssociations([])
    setFavoriteAppointments([])

    const loadFavorites = async () => {
      if (user?.id && isWebCustomer && !authLoading) {
        try {
          const { getAllFavorites } = await import('./services/favoritesService')
          const result = await getAllFavorites(user.id)
          if (cancelled) return

          if (!result.error) {
            const serviceIds = (result.services || [])
              .map((s) => s?.service_id)
              .filter(Boolean)

            const professionalIds = (result.professionals || [])
              .map((p) => p?.professional_id)
              .filter(Boolean)

            setFavorites({
              specialists: professionalIds,
              services: serviceIds,
            })
            setFavoriteAppointments(result.appointments || [])
          } else {
            console.error('❌ Error loading favorites:', result.error)
            setFavorites({ specialists: [], services: [] })
            setFavoriteAppointments([])
          }
        } catch (error) {
          if (!cancelled) {
            console.error('❌ Exception loading favorites:', error)
            setFavorites({ specialists: [], services: [] })
            setFavoriteAppointments([])
          }
        }
      } else if (!user) {
        setFavorites({ specialists: [], services: [] })
        setFavoriteAppointments([])
      }
    }

    loadFavorites()

    const handleRefresh = () => {
      loadFavorites()
    }
    window.addEventListener('refreshFavorites', handleRefresh)
    return () => {
      cancelled = true
      window.removeEventListener('refreshFavorites', handleRefresh)
    }
  }, [user?.id, isWebCustomer, authLoading, salonId])

  // Appointments initial load + cross-device sync live in NavigationWrapper (refreshAppointments + realtime)
  // to avoid duplicate fetches and list flicker when [user] reference changes on token refresh.

  // Load cancellation and reschedule policy (admin-controlled) once on app load
  useEffect(() => {
    if (!salonId) return
    const loadPolicies = async () => {
      try {
        const [cancelPolicy, reschedPolicy] = await Promise.all([
          getCancellationPolicy(salonId),
          getReschedulePolicy(salonId)
        ])
        setCancellationPolicy(cancelPolicy)
        setReschedulePolicy(reschedPolicy)
      } catch (error) {
        console.error('Error loading cancellation / reschedule policy:', error)
        setCancellationPolicy(null)
        setReschedulePolicy(null)
      }
    }

    loadPolicies()
  }, [salonId])

  // Note: Favorites are now stored in database only, not localStorage
  // Bookings are also stored in database (appointments table)

  // Handle auth success (login or register)
  const handleAuth = (result) => {
    if (result.success) {
      setShowAuth(false)
      pendingBookingRestoredRef.current = false
      if (result.message) {
        setAuthSuccessMessage(result.message)
      } else if (authMode === 'login') {
        setAuthSuccessMessage('Welcome back! You can now complete your booking.')
      } else {
        setAuthSuccessMessage('Account created successfully! You can now book appointments.')
      }
      setTimeout(() => setAuthSuccessMessage(''), 3000)
      
      // Do NOT clear bookingData on login. This allows guest users who started a booking
      // to keep their selected services and specialist after signing in.

      // Merge guest backend cart into user cart (source of truth for drafts).
      ;(async () => {
        try {
          const { mergeGuestCart } = await import('./services/cartService')
          const sid = selectedSalon?.id || salon?.id || getSelectedSalonId?.() || null
          if (sid) await mergeGuestCart(sid)
          window.dispatchEvent(new CustomEvent('timeless:cart-changed', { detail: { type: 'merge' } }))
        } catch (mergeErr) {
          console.warn('Cart merge after login skipped:', mergeErr?.message || mergeErr)
        }
      })()

      // Resume package booking after login without leaving the deals page.
      try {
        const raw = sessionStorage.getItem('pendingBookOffer')
        if (raw) {
          const returnPath = sessionStorage.getItem('dealBookingReturnPath')
          const returnPathname = returnPath ? returnPath.split('?')[0] : null
          if (returnPathname && returnPathname.startsWith('/offers') && window.location.pathname !== returnPathname) {
            window.dispatchEvent(new CustomEvent('ensureDealBookingPath'))
            return
          }
          const offer = JSON.parse(raw)
          if (offer) {
            if (categories?.length) {
              sessionStorage.removeItem('pendingBookOffer')
              setTimeout(() => handleHeroOfferRef.current?.(offer), 50)
            }
            // If catalog is still loading, pendingBookOffer is picked up by the categories effect.
          }
        }
      } catch (_) {
        sessionStorage.removeItem('pendingBookOffer')
      }
    }
  }

  const toggleFavorite = async (type, id) => {
    if (!user?.id && !isDemoMode()) {
      setAuthMode('login')
      setShowAuth(true)
      setAuthSuccessMessage('')
      return
    }

    const favUserId = user?.id || DEMO_USER_ID
    const targetIdStr = String(id)

    const prevList = Array.isArray(favorites?.[type]) ? favorites[type] : []
    const isFavorite = prevList.some(favId => String(favId) === targetIdStr)

    isTogglingFavoriteRef.current = true

    // Optimistically update UI count / IDs
    setFavorites(prev => ({
      ...prev,
      [type]: isFavorite 
        ? (prev[type] || []).filter(favId => String(favId) !== targetIdStr)
        : [...(prev[type] || []), id]
    }))

    // Optimistically update associations state immediately so UI updates without lag
    if (type === 'services') {
      if (isFavorite) {
        setFavoriteServicesWithAssociations(prev => 
          (prev || []).filter(item => String(item.id || item.service_id) !== targetIdStr)
        )
      } else {
        const allServicesList = services && services.length > 0 ? services : getAllServices(categories)
        const service = allServicesList.find(s => String(s.id) === targetIdStr)
        if (service) {
          const newFav = {
            ...service,
            id: targetIdStr,
            service_id: targetIdStr,
            name: service.name || 'Service',
            price_from: service.price_from ?? service.price ?? 0,
            duration_minutes: service.duration_minutes ?? service.duration ?? 60,
            is_active: service.is_active ?? 1,
            isDeactivated: Boolean(service.isDeactivated || service.is_active === 0 || service.is_active === false),
            associatedProfessional: null,
            associatedProfessionalDeactivated: false,
          }
          setFavoriteServicesWithAssociations(prev => {
            const filtered = (prev || []).filter(item => String(item.id || item.service_id) !== targetIdStr)
            return [...filtered, newFav]
          })
        }
      }
    } else if (type === 'specialists') {
      if (isFavorite) {
        setFavoriteProfessionalsWithAssociations(prev => 
          (prev || []).filter(item => String(item.id || item.professional_id) !== targetIdStr)
        )
      } else {
        const specialist = specialists.find(s => String(s.id) === targetIdStr)
        if (specialist) {
          const newFav = {
            ...specialist,
            id: targetIdStr,
            professional_id: targetIdStr,
            name: specialist.name || 'Professional',
            role: specialist.role || specialist.specialty || '',
            specialty: specialist.specialty || specialist.role || '',
            image: specialist.image || specialist.image_url || null,
            image_url: specialist.image_url || specialist.image || null,
            rating: specialist.rating ?? 0,
            reviewCount: specialist.reviewCount ?? specialist.review_count ?? 0,
            is_active: specialist.is_active ?? 1,
            isDeactivated: Boolean(specialist.isDeactivated || specialist.is_active === 0 || specialist.is_active === false),
            associatedServices: [],
          }
          setFavoriteProfessionalsWithAssociations(prev => {
            const filtered = (prev || []).filter(item => String(item.id || item.professional_id) !== targetIdStr)
            return [...filtered, newFav]
          })
        }
      }
    }

    try {
      const {
        addServiceToFavorites,
        removeServiceFromFavorites,
        addProfessionalToFavorites,
        removeProfessionalFromFavorites
      } = await import('./services/favoritesService')

      let result
      if (type === 'services') {
        result = isFavorite 
          ? await removeServiceFromFavorites(id, favUserId)
          : await addServiceToFavorites(id, favUserId, null)
      } else if (type === 'specialists') {
        result = isFavorite
          ? await removeProfessionalFromFavorites(id, favUserId)
          : await addProfessionalToFavorites(id, favUserId)
      }

      if (!result.success) {
        // Revert optimistic update on error
        setFavorites(prev => ({
          ...prev,
          [type]: prevList
        }))
        if (type === 'services') {
          if (!isFavorite) {
            setFavoriteServicesWithAssociations(prev => (prev || []).filter(item => String(item.id || item.service_id) !== targetIdStr))
          }
        } else if (type === 'specialists') {
          if (!isFavorite) {
            setFavoriteProfessionalsWithAssociations(prev => (prev || []).filter(item => String(item.id || item.professional_id) !== targetIdStr))
          }
        }
        console.error(`Failed to ${isFavorite ? 'remove' : 'add'} favorite:`, result.error)
      } else {
        // Send notification
        try {
          let itemName = ''
          if (type === 'services') {
            const allServicesList = services && services.length > 0 ? services : getAllServices(categories)
            const service = allServicesList.find(s => String(s.id) === targetIdStr)
            itemName = service?.name || 'service'
          } else if (type === 'specialists') {
            const specialist = specialists.find(s => String(s.id) === targetIdStr)
            itemName = specialist?.name || 'professional'
          }

          if (user?.id) {
            await sendNotification(
              user.id,
              isFavorite ? 'Removed from Favorites' : 'Added to Favorites',
              isFavorite ? `You removed ${itemName} from your favorites.` : `You added ${itemName} to your favorites.`,
              NOTIFICATION_TYPES.FAVORITE_ADDED, // Using FAVORITE_ADDED for both as per previous implementation
              id
            )
          }
        } catch (notifError) {
          console.warn('⚠️ Failed to send favorite notification:', notifError)
        }
      }
    } catch (error) {
      // Revert optimistic update on error
      setFavorites(prev => ({
        ...prev,
        [type]: prevList
      }))
      console.error(`Exception ${isFavorite ? 'removing' : 'adding'} favorite:`, error)
    } finally {
      isTogglingFavoriteRef.current = false
    }
  }

  // Handle service favorite confirmation (with professional)
  const handleFavoriteServiceConfirm = async (professional) => {
    if (!pendingFavoriteService || (!user?.id && !isDemoMode())) return

    const favUserId = user?.id || DEMO_USER_ID

    try {
      const { addServiceToFavorites } = await import('./services/favoritesService')
      const result = await addServiceToFavorites(pendingFavoriteService.id, favUserId, professional.id)

      if (result.success) {
        // Update favorites state
        setFavorites(prev => ({
          ...prev,
          services: [...(prev.services || []), pendingFavoriteService.id]
        }))

        // Refresh favorite associations to show the new favorite with its professional
        try {
          const { getFavoriteServiceIds } = await import('./services/favoritesService')
          const servicesResult = await getFavoriteServiceIds(favUserId)
          console.log('🔄 Refreshing favorite services associations:', servicesResult.data?.length || 0)
          if (servicesResult.data && servicesResult.data.length > 0) {
            const allServicesList = services && services.length > 0 ? services : getAllServices(categories)
            console.log('📋 Available services:', allServicesList.length, 'Specialists:', specialists.length)
            const servicesWithAssociations = servicesResult.data.map(fav => {
              const matchedService = allServicesList.find(s => s.id === fav.service_id)
              const service = matchedService || fav
              const isServiceDeactivated = Boolean(
                fav.isDeactivated ||
                fav.is_active === 0 ||
                fav.is_active === false ||
                (matchedService && (matchedService.is_active === 0 || matchedService.is_active === false))
              )
              const matchedSpecialist = fav.professional_id 
                ? specialists.find(s => s.id === fav.professional_id)
                : null
              const professional = matchedSpecialist || fav.associatedProfessional || (fav.professional_id ? { id: fav.professional_id, is_active: 0, isDeactivated: true } : null)
              const isProDeactivated = Boolean(
                fav.associatedProfessionalDeactivated ||
                (professional && (professional.isDeactivated || professional.is_active === 0 || professional.is_active === false))
              )
              return {
                ...service,
                ...fav,
                id: fav.service_id,
                name: service.name || fav.name || 'Service',
                price_from: service.price_from ?? fav.price_from,
                duration_minutes: service.duration_minutes ?? fav.duration_minutes,
                is_active: isServiceDeactivated ? 0 : 1,
                isDeactivated: isServiceDeactivated,
                associatedProfessional: professional,
                associatedProfessionalDeactivated: isProDeactivated,
              }
            }).filter(Boolean)
            console.log('✅ Updated favorite services with associations:', servicesWithAssociations.length)
            setFavoriteServicesWithAssociations(servicesWithAssociations)
          } else {
            console.log('⚠️ No favorite services found in database')
            setFavoriteServicesWithAssociations([])
          }
        } catch (refreshError) {
          console.error('❌ Error refreshing favorite associations:', refreshError)
        }

        // Send notification
        try {
          if (user?.id) {
          await sendNotification(
            user.id,
            'Added to Favorites',
            `You added ${pendingFavoriteService.name} with ${professional.name} to your favorites.`,
            NOTIFICATION_TYPES.FAVORITE_ADDED,
            pendingFavoriteService.id
          )
          }
        } catch (notifError) {
          console.warn('⚠️ Failed to send favorite notification:', notifError)
        }
      } else {
        console.error('Failed to add service to favorites:', result.error)
        setAlert({
          show: true,
          type: 'error',
          title: 'Error',
          message: 'Failed to add service to favorites. Please try again.'
        })
      }
    } catch (error) {
      console.error('Exception adding service to favorites:', error)
      setAlert({
        show: true,
        type: 'error',
        title: 'Error',
        message: 'An error occurred. Please try again.'
      })
    } finally {
      setPendingFavoriteService(null)
      setShowFavoriteServiceModal(false)
    }
  }

  // Handle professional favorite confirmation (with services)
  const handleFavoriteProfessionalConfirm = async (selectedServices) => {
    if (!pendingFavoriteProfessional || (!user?.id && !isDemoMode()) || !selectedServices || selectedServices.length === 0) return

    const favUserId = user?.id || DEMO_USER_ID

    try {
      const serviceIds = selectedServices.map(s => s.id)
      const { addProfessionalToFavorites } = await import('./services/favoritesService')
      const result = await addProfessionalToFavorites(pendingFavoriteProfessional.id, favUserId, serviceIds)

      if (result.success) {
        // Update favorites state
        setFavorites(prev => ({
          ...prev,
          specialists: [...(prev.specialists || []), pendingFavoriteProfessional.id]
        }))

        // Refresh favorite associations to show the new favorite with its services
        try {
          const { getFavoriteProfessionalIds } = await import('./services/favoritesService')
          const professionalsResult = await getFavoriteProfessionalIds(favUserId)
          console.log('🔄 Refreshing favorite professionals associations:', professionalsResult.data?.length || 0)
          if (professionalsResult.data && professionalsResult.data.length > 0) {
            const allServicesList = services && services.length > 0 ? services : getAllServices(categories)
            console.log('📋 Available services:', allServicesList.length, 'Specialists:', specialists.length)
            const professionalsWithAssociations = professionalsResult.data.map(fav => {
              const professional = specialists.find(s => s.id === fav.professional_id)
              const associatedServices = fav.service_ids
                ? allServicesList.filter(s => fav.service_ids.includes(s.id))
                : []
              if (!professional) {
                console.warn('⚠️ Professional not found:', fav.professional_id)
              }
              return professional ? { ...professional, associatedServices } : null
            }).filter(Boolean)
            console.log('✅ Updated favorite professionals with associations:', professionalsWithAssociations.length)
            setFavoriteProfessionalsWithAssociations(professionalsWithAssociations)
          } else {
            console.log('⚠️ No favorite professionals found in database')
            setFavoriteProfessionalsWithAssociations([])
          }
        } catch (refreshError) {
          console.error('❌ Error refreshing favorite associations:', refreshError)
        }

        // Send notification
        try {
          await sendNotification(
            user.id,
            'Added to Favorites',
            `You added ${pendingFavoriteProfessional.name} with ${selectedServices.length} service${selectedServices.length !== 1 ? 's' : ''} to your favorites.`,
            NOTIFICATION_TYPES.FAVORITE_ADDED,
            pendingFavoriteProfessional.id
          )
        } catch (notifError) {
          console.warn('⚠️ Failed to send favorite notification:', notifError)
        }
      } else {
        console.error('Failed to add professional to favorites:', result.error)
        setAlert({
          show: true,
          type: 'error',
          title: 'Error',
          message: 'Failed to add professional to favorites. Please try again.'
        })
      }
    } catch (error) {
      console.error('Exception adding professional to favorites:', error)
      setAlert({
        show: true,
        type: 'error',
        title: 'Error',
        message: 'An error occurred. Please try again.'
      })
    } finally {
      setPendingFavoriteProfessional(null)
      setShowFavoriteProfessionalModal(false)
    }
  }

  const openServiceBookingWithServices = ({
    services,
    specialist,
    startStep = 2,
    skipOverflowCheck = false,
    deal: forcedDeal = null,
    rescheduleGroupId = null,
    paymentMethod: forcedPaymentMethod = null,
    packageReschedule = null,
    rescheduleGroupAppointments = null,
    schedulingMode: forcedSchedulingMode = null,
    schedulingModeLocked = false,
    visitReschedule = null,
    fromCancelled = false,
    cancelledAppointmentId = null,
    cancelledAppointment = null,
  }) => {
    const businessHours =
      selectedSalon?.business_hours ||
      salon?.businessHours ||
      salon?.business_hours ||
      null

    const overflow = skipOverflowCheck
      ? null
      : evaluateDurationOverflow(services, businessHours)

    const startBooking = (finalServices, deal = null) => {
      const totalDays = Number(deal?.total_days) || 1
      const packedServices =
        totalDays > 1
          ? distributeServicesForMultiDay(finalServices, totalDays)
          : finalServices
      if (rescheduleGroupId) {
        setRescheduleGroupBookingId(rescheduleGroupId)
      }
      const lockedMethod =
        packageReschedule?.paymentMethod ||
        forcedPaymentMethod ||
        null
      setBookingData((prev) => ({
        ...prev,
        services: packedServices,
        specialist: specialist || prev.specialist || null,
        date: '',
        time: null,
        deal,
        discount: deal
          ? Number(deal?.pricing?.discount ?? deal?.pricing?.discountAmount ?? 0) || 0
          : 0,
        discountCode: deal?.isDurationSplit ? '' : (deal?.title || ''),
        paymentMethod: lockedMethod || prev.paymentMethod || 'card',
        packageReschedule: packageReschedule || null,
        visitReschedule: visitReschedule || null,
        fromCancelled: Boolean(fromCancelled),
        cancelledAppointmentId: fromCancelled ? cancelledAppointmentId || null : null,
        cancelledAppointment: fromCancelled ? cancelledAppointment || null : null,
        replaceServicesHint: null,
        schedulingMode:
          forcedSchedulingMode ||
          (visitReschedule?.active ? forcedSchedulingMode : null) ||
          prev.schedulingMode ||
          'continuous',
        schedulingModeLocked: Boolean(schedulingModeLocked || visitReschedule?.lockMode),
        serviceTimeSelections: {},
        rescheduleGroupAppointments: Array.isArray(rescheduleGroupAppointments)
          ? rescheduleGroupAppointments
          : packageReschedule?.originalDays || null,
        daySelections: (() => {
          if (totalDays <= 1) return []
          const group =
            (Array.isArray(rescheduleGroupAppointments) && rescheduleGroupAppointments) ||
            packageReschedule?.originalDays ||
            []
          if (packageReschedule?.active && group.length > 0) {
            // Prefill each day from sibling visit dates so Day 2 loads slots immediately
            return buildDaySelectionsFromRescheduleGroup(totalDays, group)
          }
          return Array.from({ length: totalDays }, () => ({ date: '', time: null }))
        })(),
      }))
      setShowCategoryPage(false)
      setShowMultiCategoryBooking(false)
      setShowTeamBooking(false)
      setShowServiceBooking(true)
      setServiceBookingStep(startStep)
    }

    if (forcedDeal?.total_days > 1) {
      startBooking(services, forcedDeal)
      return
    }

    if (overflow?.needed) {
      setAlert({
        show: true,
        type: 'confirm',
        title: 'Book across multiple days?',
        message: overflow.message,
        confirmText: `Continue with ${overflow.totalDays} days`,
        cancelText: 'Edit services',
        onConfirm: () => {
          setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
          setDurationSplitPlannerData({
            services: overflow.services,
            totalDays: overflow.totalDays,
            specialist,
            startStep,
            forcedPaymentMethod,
            rescheduleGroupId,
            packageReschedule,
          })
        },
        onCancel: () => {
          setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
          setTimeout(() => {
            const panel =
              document.getElementById('services-sticky-cart-panel') ||
              document.getElementById('services-mobile-sticky-cart')
            if (panel) {
              panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
              panel.classList.add('ring-4', 'ring-primary', 'ring-offset-2', 'animate-pulse')
              setTimeout(() => {
                panel.classList.remove('ring-4', 'ring-primary', 'ring-offset-2', 'animate-pulse')
              }, 2200)
            }
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('highlight-sticky-cart'))
            }
          }, 80)
        },
      })
      return
    }

    startBooking(services, null)
  }

  const handleOpenSplitPlanner = (customServices = null, customTotalDays = null) => {
    setDurationSplitPlannerData({
      services: customServices || bookingData.services || [],
      totalDays: customTotalDays || bookingData.deal?.total_days || 2,
      specialist: bookingData.specialist,
      startStep: 2,
      forcedPaymentMethod: bookingData.paymentMethod,
      rescheduleGroupId: rescheduleGroupBookingId,
      packageReschedule: pendingPackageReschedule,
    })
  }

  // Helper function to parse time slot string to minutes
  // Extracted Booking & Payment Creation Orchestration Hook
  const {
    confirmBooking,
    handlePaymentSuccess,
    openRescheduleFeePayment,
    handleRescheduleFeePaymentSuccess,
    openOutstandingFeesPayment,
    handleOutstandingFeesPaymentSuccess,
    checkBookingConflict,
    parseTimeSlotToMinutes,
    timeRangesOverlap,
    convertTo24Hour,
  } = useBookingCreation({
    user,
    profile,
    isWebCustomer,
    bookingData,
    setBookingData,
    allBookingsForConflicts,
    setBookings,
    setAppointments,
    specialists,
    categories,
    salonId,
    selectedSalon,
    salon,
    setAlert,
    setShowTeamBooking,
    setShowServiceBooking,
    setServiceBookingStep,
    setTeamBookingStep,
    showPaymentModal,
    setShowPaymentModal,
    pendingAppointmentData,
    setPendingAppointmentData,
    paymentMode,
    setPaymentMode,
    rescheduleFeeContext,
    setRescheduleFeeContext,
    rescheduleAfterFeeBooking,
    setRescheduleAfterFeeBooking,
    pendingPackageReschedule,
    setPendingPackageReschedule,
    pendingRescheduleCompletionRef,
    setPendingRescheduleCompletion,
    rescheduleGroupBookingId,
    setRescheduleGroupBookingId,
    setShowAuth,
    setAuthMode,
    openServiceBookingWithServices,
    clearPendingBookingDraft,
    savePendingBookingDraft,
  })

    const scrollToServices = () => {
    if (window.location.pathname === '/services') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    window.dispatchEvent(new CustomEvent('app:navigate', { detail: { to: '/services' } }))
  }

  /** Open specialist profile to pick services into the shared cart (mobile-like). */
  const openSpecialistForSharedCart = (specialist) => {
    if (!specialist) return
    setSelectedSpecialist(specialist)
    setShowSpecialistProfile(true)
    setShowTeamBooking(false)
  }

  /**
   * Merge professional-first service picks into the shared cart, keep other pros' lines,
   * then open the unified ServiceBookingModal (supports mixed professionals).
   */
  const continueTeamServicesIntoSharedCart = (selectedServices = [], specialist = null) => {
    const pro = specialist || bookingData.specialist
    if (!pro || !selectedServices.length) return

    const stampedItems = selectedServices.map((service) => {
      const category = findCategoryForService(categories, service)
      const linePro =
        service.professional ||
        service.selectedProfessional ||
        (pro.id !== 'any' ? pro : null) ||
        pro
      return buildCartItem(service, linePro, category)
    })

    const existing = readBookingCart()
    const selectedIds = new Set(stampedItems.map((item) => String(item.service.id)))
    const kept = existing.filter((item) => {
      const sid = String(item.service?.id)
      if (selectedIds.has(sid)) return false
      if (pro?.id && String(item.professional?.id) === String(pro.id)) return false
      return true
    })

    const merged = mergeCartItems(kept, stampedItems)
    try {
      localStorage.setItem(BOOKING_CART_STORAGE_KEY, JSON.stringify(merged))
    } catch (_) {
      // no-op
    }
    dispatchRestoreBookingCart(merged)

    setShowTeamBooking(false)
    setShowSpecialistProfile(false)
    setTeamBookingStep(1)

    openServiceBookingWithServices({
      services: cartToBookingServices(merged),
      specialist: resolveCartSpecialist(merged),
      startStep: 2,
    })
  }

  const handleHeroOfferRef = useRef(null)

  const openOfferBookingCheckout = (offer) => {
    const catalogServices = (categories || []).flatMap((cat) =>
      (cat.services || []).map((service) => ({
        ...service,
        category_id: service.category_id || cat.id,
        categoryName: cat.name,
      }))
    )
    const offerServices = (offer?.services || [])
      .map((service) => {
        // Id-only: HQ and branch can both have "Women's Haircut" with different ids.
        const fromCatalog = catalogServices.find(
          (item) => String(item.id) === String(service.id),
        )
        const transformed = transformService(service)
        if (!fromCatalog && !transformed) return null
        const nestedCategory =
          service.service_categories?.name ||
          service.service_categories?.[0]?.name ||
          null
        const categoryLabel =
          fromCatalog?.categoryName || nestedCategory || fromCatalog?.group || ''
        return {
          ...(fromCatalog || transformed),
          category_id:
            fromCatalog?.category_id ||
            service.category_id ||
            transformed?.category_id ||
            null,
          categoryName: categoryLabel,
          group: categoryLabel,
          day_number: service.day_number || 1,
          duration_minutes:
            service.duration_minutes ??
            fromCatalog?.duration_minutes ??
            (typeof service.duration_minutes === 'number' ? service.duration_minutes : undefined),
          duration:
            fromCatalog?.duration ||
            transformed?.duration ||
            (service.duration_minutes ? `${service.duration_minutes} min` : undefined),
        }
      })
      .filter(Boolean)
    if (offerServices.length === 0) {
      // Don't yank the user to the home services section for deals.
      console.warn('Deal booking: no matching services found for offer', offer?.id)
      return
    }
    const totalDays = Number(offer.total_days) || 1
    const distributedOfferServices = distributeServicesForMultiDay(offerServices, totalDays)
    const anySpecialist = {
      id: 'any',
      name: 'Any Professional',
      specialty: 'Fastest match',
      role: 'Fastest match',
      image: '',
      image_url: null,
      rating: 0,
    }
    // Package book: default Any, but restore picks if they closed and reopened the same deal.
    const draftRows = loadPackageProfessionalDraft(offer.id, user?.id || null)
    const servicesWithDefaults = distributedOfferServices.map((service) => ({
      ...service,
      professional: anySpecialist,
      selectedProfessional: anySpecialist,
      professional_id: null,
      allowAnyProfessional: true,
    }))
    const servicesWithAny = applyPackageProfessionalDraft(servicesWithDefaults, draftRows)
    const restoredSpecialist =
      servicesWithAny.find(
        (s) => s?.professional?.id && s.professional.id !== 'any'
      )?.professional ||
      servicesWithAny.find((s) => s?.professional?.id === 'any')?.professional ||
      anySpecialist
    const deal = {
      id: offer.id,
      salon_id: offer.salon_id,
      title: offer.title,
      discountPercent: Number(offer.discount_percent) || 0,
      serviceIds: servicesWithAny.map((service) => service.id),
      total_days: totalDays,
      pricing: offer.pricing || null,
      ...buildOfferPolicyFields(offer),
    }
    setBookingData((prev) => ({
      ...prev,
      specialist: restoredSpecialist,
      services: servicesWithAny,
      date: '',
      time: null,
      deal,
      discount: Number(deal?.pricing?.discount ?? deal?.pricing?.discountAmount ?? 0) || 0,
      discountCode: '',
      daySelections: totalDays > 1
        ? Array.from({ length: totalDays }, () => ({ date: '', time: null }))
        : [],
    }))
    setShowTeamBooking(false)
    setShowServiceBooking(true)
    setServiceBookingStep(1)
  }

  const handleHeroOffer = (offer) => {
    // If booking started on a deals page, stay there (don't open over home).
    try {
      const returnPath = sessionStorage.getItem('dealBookingReturnPath')
      if (
        returnPath &&
        returnPath.startsWith('/offers') &&
        window.location.pathname !== returnPath.split('?')[0]
      ) {
        try {
          sessionStorage.setItem('pendingBookOffer', JSON.stringify(offer))
        } catch (_) {
          // no-op
        }
        window.dispatchEvent(new CustomEvent('ensureDealBookingPath'))
        return
      }
    } catch (_) {
      // no-op
    }

    openOfferBookingCheckout(offer)
  }

  handleHeroOfferRef.current = handleHeroOffer

  useEffect(() => {
    const openBookOffer = (offer) => {
      if (!offer || typeof handleHeroOfferRef.current !== 'function') return
      if (!categories?.length) {
        try {
          sessionStorage.setItem('pendingBookOffer', JSON.stringify(offer))
        } catch (_) {
          // no-op
        }
        return
      }
      handleHeroOfferRef.current(offer)
    }

    const onBookPackageOffer = (event) => {
      openBookOffer(event?.detail)
    }

    window.addEventListener('bookPackageOffer', onBookPackageOffer)
    return () => window.removeEventListener('bookPackageOffer', onBookPackageOffer)
  }, [categories])

  useEffect(() => {
    if (!categories?.length) return
    if (!user && !isDemoMode()) return
    try {
      const raw = sessionStorage.getItem('pendingBookOffer')
      if (!raw) return

      // Prefer opening the booking modal on the deals page, not home.
      const returnPath = sessionStorage.getItem('dealBookingReturnPath')
      const returnPathname = returnPath ? returnPath.split('?')[0] : null
      if (returnPathname && returnPathname.startsWith('/offers') && window.location.pathname !== returnPathname) {
        window.dispatchEvent(new CustomEvent('ensureDealBookingPath'))
        return
      }

      sessionStorage.removeItem('pendingBookOffer')
      const offer = JSON.parse(raw)
      if (offer) handleHeroOfferRef.current?.(offer)
    } catch (_) {
      sessionStorage.removeItem('pendingBookOffer')
    }
  }, [categories, user])

  const handleSearchBooking = ({ service, specialist, date, time }) => {
    if (!service || !date || !time) return
    const serviceCategory = categories.find(cat => 
      cat.services.some(s => s.id === service.id)
    )?.name

    setBookingData(prev => ({
      ...prev,
      services: [service],
      serviceCategory,
      specialist: specialist || null,
      date,
      time,
      deal: null,
      discount: 0,
      discountCode: '',
    }))

    setShowTeamBooking(false)
    setShowServiceBooking(true)
    setServiceBookingStep(specialist ? 2 : 1)
  }

  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <BrandThemeProvider>
      <CurrencyProvider>
      <ScrollToTopOnRouteChange />
      <DealBookingLocationGuard />
      <AppNavigateListener />

      {/* Global loader overlay while initial catalog data is loading */}
      {dataLoading && categories.length === 0 && (
        <PreparingWebsite message="Loading your salon experience…" />
      )}

      <div className="bg-[var(--page-bg,#F5F8FF)]">
        <NavigationWrapper 
          user={user}
          appointments={appointments}
          favorites={favorites}
          specialists={specialists}
          categories={categories}
          services={services}
          toggleFavorite={toggleFavorite}
          scrollToServices={scrollToServices}
          setAuthMode={setAuthMode}
          setShowAuth={setShowAuth}
          bookings={bookings}
          setBookings={setBookings}
          setAppointments={setAppointments}
          setBookingData={setBookingData}
          setShowServiceBooking={setShowServiceBooking}
          setServiceBookingStep={setServiceBookingStep}
          favoriteServicesWithAssociations={favoriteServicesWithAssociations}
          favoriteProfessionalsWithAssociations={favoriteProfessionalsWithAssociations}
          setFavoriteServicesWithAssociations={setFavoriteServicesWithAssociations}
          setFavoriteProfessionalsWithAssociations={setFavoriteProfessionalsWithAssociations}
          favoriteAppointments={favoriteAppointments}
          setFavoriteAppointments={setFavoriteAppointments}
          cancellationPolicy={cancellationPolicy}
          reschedulePolicy={reschedulePolicy}
          openRescheduleFeePayment={openRescheduleFeePayment}
          openOutstandingFeesPayment={openOutstandingFeesPayment}
          openServiceBookingWithServices={openServiceBookingWithServices}
          rescheduleGroupBookingId={rescheduleGroupBookingId}
          setRescheduleGroupBookingId={setRescheduleGroupBookingId}
          pendingPackageReschedule={pendingPackageReschedule}
          setPendingPackageReschedule={setPendingPackageReschedule}
          pendingPackageRescheduleRef={pendingPackageRescheduleRef}
          pendingRescheduleCompletionRef={pendingRescheduleCompletionRef}
          setPendingRescheduleCompletion={setPendingRescheduleCompletion}
        />

        {authSuccessMessage && (
          <div
            className={`fixed ${showAuth || showForgotPassword ? 'top-5' : 'top-20'} left-1/2 transform -translate-x-1/2 z-[10050] animate-fade-in px-4 max-w-md w-auto pointer-events-none`}
          >
            <div className="bg-green-50 border border-green-300 text-green-800 px-5 py-3 rounded-xl shadow-2xl pointer-events-auto flex items-center justify-center gap-2.5 backdrop-blur-sm">
              <i className="fas fa-check-circle text-green-600 text-base shrink-0" aria-hidden="true"></i>
              <p className="text-sm font-medium leading-snug">{authSuccessMessage}</p>
            </div>
          </div>
        )}
        
        <main>
        <Routes>
          <Route path="/" element={
            <HomePage 
              scrollToServices={scrollToServices}
              onOfferClick={handleHeroOffer}
              onRequireLogin={() => {
                setAuthMode('login')
                setShowAuth(true)
              }}
              categories={categories}
              specialists={specialists}
              favoriteSpecialists={favorites.specialists}
              favoriteServices={favorites.services}
              bookings={bookings}
              onCategoryClick={(category) => {
                // This is now handled within Services component
                // Keep for backward compatibility but don't open modal
              }}
              onBookServiceFromFavorites={(serviceData) => {
                // Handle favorite service click - navigate to home and pre-select service
                // Don't open modal automatically - let user click "Book" on the service
                // The service will be pre-selected and highlighted in Services component
                // User can then click "Book" button on that service to proceed
              }}
              onBookSpecialistFromFavorites={(specialistData) => {
                openSpecialistForSharedCart(specialistData)
              }}
              onConfirmBooking={(bookingSummary) => {
                // Convert booking summary to booking data format
                // Ensure professional objects include all fields (especially image)
                const allServices = bookingSummary.map(item => ({
                  ...item.service,
                  professional: {
                    ...item.professional,
                    // Ensure image fields are preserved
                    image: item.professional.image || item.professional.image_url || null,
                    image_url: item.professional.image_url || item.professional.image || null,
                    role: item.professional.role || item.professional.specialty || null,
                    specialty: item.professional.specialty || item.professional.role || null
                  },
                  categoryName: item.category?.name || item.service?.category?.name
                }))
                
                // Determine top-level specialist (use first professional if all same, otherwise "any")
                const professionals = [...new Set(bookingSummary.map(item => item.professional.id))]
                const selectedSpecialist = professionals.length === 1 
                  ? {
                      ...bookingSummary[0].professional,
                      // Ensure image fields are preserved
                      image: bookingSummary[0].professional.image || bookingSummary[0].professional.image_url || null,
                      image_url: bookingSummary[0].professional.image_url || bookingSummary[0].professional.image || null
                    }
                  : { id: 'any', name: 'Any Specialist', image: null, image_url: null }
                
                openServiceBookingWithServices({
                  services: allServices,
                  specialist: selectedSpecialist,
                  startStep: 2,
                })
              }}
              onFavoriteSpecialist={(id) => toggleFavorite('specialists', id)}
              onFavoriteService={(id) => toggleFavorite('services', id)}
              onSpecialistClick={(specialist) => {
                openSpecialistForSharedCart(specialist)
              }}
              onBookClick={(specialist) => {
                openSpecialistForSharedCart(specialist)
              }}
              reviews={reviews}
              salon={salon}
            />
          } />
          <Route
            path="/services"
            element={
              <AllServicesPage
                  categories={categories}
                  specialists={specialists}
                  salon={salon}
                  favoriteServices={favorites.services}
                  onFavoriteService={(id) => toggleFavorite('services', id)}
                  onConfirmBooking={(bookingSummary) => {
                    // Same path as home Services — includes multi-day overflow prompt
                    const allServices = (bookingSummary || []).map((item) => ({
                      ...item.service,
                      professional: {
                        ...item.professional,
                        image: item.professional?.image || item.professional?.image_url || null,
                        image_url: item.professional?.image_url || item.professional?.image || null,
                        role: item.professional?.role || item.professional?.specialty || null,
                        specialty: item.professional?.specialty || item.professional?.role || null,
                      },
                      categoryName: item.category?.name || item.service?.category?.name,
                    }))
                    const professionals = [
                      ...new Set(
                        (bookingSummary || [])
                          .map((item) => item.professional?.id)
                          .filter(Boolean),
                      ),
                    ]
                    const selectedSpecialist =
                      professionals.length === 1
                        ? {
                            ...bookingSummary[0].professional,
                            image:
                              bookingSummary[0].professional.image ||
                              bookingSummary[0].professional.image_url ||
                              null,
                            image_url:
                              bookingSummary[0].professional.image_url ||
                              bookingSummary[0].professional.image ||
                              null,
                          }
                        : { id: 'any', name: 'Any Specialist', image: null, image_url: null }

                    openServiceBookingWithServices({
                      services: allServices,
                      specialist: selectedSpecialist,
                      startStep: 2,
                      fromCancelled: Boolean(bookingData?.fromCancelled),
                      cancelledAppointmentId: bookingData?.cancelledAppointmentId || null,
                      cancelledAppointment: bookingData?.cancelledAppointment || null,
                    })
                  }}
                />
            }
          />
          <Route
            path="/professionals"
            element={
              <AllProfessionalsPage
                specialists={specialists}
                categories={categories}
                salon={salon}
                favorites={favorites.specialists}
                onFavoriteClick={(id) => toggleFavorite('specialists', id)}
                onSpecialistClick={(specialist) => {
                  openSpecialistForSharedCart(specialist)
                }}
                onBookClick={(specialist) => {
                  openSpecialistForSharedCart(specialist)
                }}
                onConfirmBooking={(bookingSummary) => {
                  // Same Continue → booking modal path as Home / Services cart
                  const allServices = (bookingSummary || []).map((item) => ({
                    ...item.service,
                    professional: {
                      ...item.professional,
                      image: item.professional?.image || item.professional?.image_url || null,
                      image_url: item.professional?.image_url || item.professional?.image || null,
                      role: item.professional?.role || item.professional?.specialty || null,
                      specialty: item.professional?.specialty || item.professional?.role || null,
                    },
                    categoryName: item.category?.name || item.service?.category?.name,
                  }))
                  const professionals = [
                    ...new Set(
                      (bookingSummary || [])
                        .map((item) => item.professional?.id)
                        .filter(Boolean),
                    ),
                  ]
                  const selectedSpecialist =
                    professionals.length === 1
                      ? {
                          ...bookingSummary[0].professional,
                          image:
                            bookingSummary[0].professional.image ||
                            bookingSummary[0].professional.image_url ||
                            null,
                          image_url:
                            bookingSummary[0].professional.image_url ||
                            bookingSummary[0].professional.image ||
                            null,
                        }
                      : { id: 'any', name: 'Any Specialist', image: null, image_url: null }

                  openServiceBookingWithServices({
                    services: allServices,
                    specialist: selectedSpecialist,
                    startStep: 2,
                    fromCancelled: Boolean(bookingData?.fromCancelled),
                    cancelledAppointmentId: bookingData?.cancelledAppointmentId || null,
                    cancelledAppointment: bookingData?.cancelledAppointment || null,
                  })
                }}
              />
            }
          />
          <Route path="/app-reset-password" element={<AppResetPasswordBridge />} />
          <Route path="/verify-reset-code" element={<VerifyResetCode />} />
          <Route path="/verify-email" element={<VerifyEmailCode />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/resetpassword" element={<ResetPassword />} />
          <Route 
            path="/auth/callback" 
            element={<AuthCallback />}
          />
          <Route 
            path="/dashboard" 
            element={
              <ProtectedRoute>
                <Suspense fallback={<LoadingFallback />}>
                  <Dashboard 
                  user={user}
                  profile={profile}
                  bookings={bookings}
                  setBookings={setBookings}
                  refreshProfessionals={refreshProfessionals}
                  cancellationPolicy={cancellationPolicy}
                  reschedulePolicy={reschedulePolicy}
                  appointments={appointments}
                  setAppointments={setAppointments}
                  favorites={favorites}
                  toggleFavorite={toggleFavorite}
                  specialists={specialists}
                  categories={categories}
                  services={services}
                  favoriteAppointments={favoriteAppointments}
                  setFavoriteAppointments={setFavoriteAppointments}
                  favoriteServicesWithAssociations={favoriteServicesWithAssociations}
                  favoriteProfessionalsWithAssociations={favoriteProfessionalsWithAssociations}
                  onBookNow={() => {
                    window.dispatchEvent(new CustomEvent('app:navigate', { detail: { to: '/services' } }))
                  }}
                />
                </Suspense>
              </ProtectedRoute>
            } 
          />
          <Route
            path="/support"
            element={
              isEnabled('salon.support') ? (
                <Navigate to="/dashboard?tab=support" replace />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          <Route
            path="/privacypolicy"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <PrivacyPolicy />
              </Suspense>
            }
          />
          <Route path="/privacy-policy" element={<Navigate to="/privacypolicy" replace />} />
          <Route
            path="/termsofservice"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <TermsOfService />
              </Suspense>
            }
          />
          <Route path="/terms-of-service" element={<Navigate to="/termsofservice" replace />} />
          <Route
            path="/termsofuse"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <TermsOfUse />
              </Suspense>
            }
          />
          <Route path="/terms-of-use" element={<Navigate to="/termsofuse" replace />} />
          <Route
            path="/contact"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <ContactPage />
              </Suspense>
            }
          />
          <Route
            path="/delete-account"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <DeleteAccountPage />
              </Suspense>
            }
          />
          <Route path="/deleteaccount" element={<Navigate to="/delete-account" replace />} />
          <Route
            path="/offers/:campaignSlug/package/:packageId"
            element={
              isEnabled('salon.packages') ? (
              <Suspense fallback={<LoadingFallback />}>
                <PackageDetailPage />
              </Suspense>
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          <Route
            path="/offers/:campaignSlug"
            element={
              isEnabled('salon.packages') ? (
              <Suspense fallback={<LoadingFallback />}>
                <OffersPage />
              </Suspense>
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </main>

        <GlobalModals
          showAuth={showAuth}
          setShowAuth={setShowAuth}
          authMode={authMode}
          setAuthMode={setAuthMode}
          handleAuth={handleAuth}
          showForgotPassword={showForgotPassword}
          setShowForgotPassword={setShowForgotPassword}
          showCategoryPage={showCategoryPage}
          setShowCategoryPage={setShowCategoryPage}
          selectedCategory={selectedCategory}
          setSelectedCategory={setSelectedCategory}
          categories={categories}
          showSpecialistProfile={showSpecialistProfile}
          setShowSpecialistProfile={setShowSpecialistProfile}
          selectedSpecialist={selectedSpecialist}
          showTeamBooking={showTeamBooking}
          setShowTeamBooking={setShowTeamBooking}
          teamBookingStep={teamBookingStep}
          setTeamBookingStep={setTeamBookingStep}
          showServiceBooking={showServiceBooking}
          setShowServiceBooking={setShowServiceBooking}
          serviceBookingStep={serviceBookingStep}
          setServiceBookingStep={setServiceBookingStep}
          bookingData={bookingData}
          setBookingData={setBookingData}
          specialists={specialists}
          services={services}
          allBookingsForConflicts={allBookingsForConflicts}
          selectedSalon={selectedSalon}
          salon={salon}
          confirmBooking={confirmBooking}
          continueTeamServicesIntoSharedCart={continueTeamServicesIntoSharedCart}
          openServiceBookingWithServices={openServiceBookingWithServices}
          setRescheduleGroupBookingId={setRescheduleGroupBookingId}
          setPendingPackageReschedule={setPendingPackageReschedule}
          showMultiCategoryBooking={showMultiCategoryBooking}
          setShowMultiCategoryBooking={setShowMultiCategoryBooking}
          multiCategoryBooking={multiCategoryBooking}
          setMultiCategoryBooking={setMultiCategoryBooking}
          alert={alert}
          setAlert={setAlert}
          showPaymentModal={showPaymentModal}
          setShowPaymentModal={setShowPaymentModal}
          pendingAppointmentData={pendingAppointmentData}
          setPendingAppointmentData={setPendingAppointmentData}
          paymentMode={paymentMode}
          setPaymentMode={setPaymentMode}
          rescheduleFeeContext={rescheduleFeeContext}
          setRescheduleFeeContext={setRescheduleFeeContext}
          setRescheduleAfterFeeBooking={setRescheduleAfterFeeBooking}
          handleRescheduleFeePaymentSuccess={handleRescheduleFeePaymentSuccess}
          handleOutstandingFeesPaymentSuccess={handleOutstandingFeesPaymentSuccess}
          handlePaymentSuccess={handlePaymentSuccess}
          favorites={favorites}
          toggleFavorite={toggleFavorite}
          user={user}
          setFavoriteAppointments={setFavoriteAppointments}
          showFavoriteServiceModal={showFavoriteServiceModal}
          setShowFavoriteServiceModal={setShowFavoriteServiceModal}
          pendingFavoriteService={pendingFavoriteService}
          setPendingFavoriteService={setPendingFavoriteService}
          handleFavoriteServiceConfirm={handleFavoriteServiceConfirm}
          showFavoriteProfessionalModal={showFavoriteProfessionalModal}
          setShowFavoriteProfessionalModal={setShowFavoriteProfessionalModal}
          pendingFavoriteProfessional={pendingFavoriteProfessional}
          setPendingFavoriteProfessional={setPendingFavoriteProfessional}
          handleFavoriteProfessionalConfirm={handleFavoriteProfessionalConfirm}
          onOpenSplitPlanner={handleOpenSplitPlanner}
        />

        {durationSplitPlannerData && (
          <DurationSplitModal
            isOpen={Boolean(durationSplitPlannerData)}
            onClose={() => setDurationSplitPlannerData(null)}
            services={durationSplitPlannerData.services}
            initialTotalDays={durationSplitPlannerData.totalDays}
            businessHours={
              selectedSalon?.business_hours ||
              salon?.businessHours ||
              salon?.business_hours ||
              null
            }
            onConfirm={({ services: configuredServices, totalDays: finalDays }) => {
              const plan = durationSplitPlannerData
              setDurationSplitPlannerData(null)
              const splitDeal = {
                id: null,
                title: 'Multi-day booking',
                discountPercent: 0,
                serviceIds: configuredServices.map((s) => s.id).filter(Boolean),
                total_days: finalDays,
                isDurationSplit: true,
                isPackageOffer: false,
              }
              openServiceBookingWithServices({
                services: configuredServices,
                specialist: plan.specialist,
                startStep: 2,
                skipOverflowCheck: true,
                deal: splitDeal,
                paymentMethod: plan.forcedPaymentMethod,
                rescheduleGroupId: plan.rescheduleGroupId,
                packageReschedule: plan.packageReschedule,
              })
            }}
          />
        )}

        <PersistentCartModal
          show={showPersistentCart}
          onClose={() => setShowPersistentCart(false)}
          salonId={selectedSalon?.id || salon?.id || getSelectedSalonId()}
          currency={selectedSalon?.currency || salon?.currency || 'USD'}
          catalogServices={
            (services && services.length > 0
              ? services
              : getAllServices(categories)) || []
          }
          catalogProfessionals={specialists}
          onBooked={() => {
            window.dispatchEvent(new CustomEvent('refreshAppointments'))
          }}
          onEditItem={({ item, editor, service }) => {
            setShowPersistentCart(false)
            try {
              // Never restore a cart-edit as an OAuth booking draft.
              clearPendingBookingDraft()
              const hydrated = cartItemToBookingState(item, {
                categories,
                specialists,
                focusService: service,
              })
              if (!hydrated?.bookingPatch) {
                setAlert({
                  show: true,
                  type: 'warning',
                  title: 'Cannot edit',
                  message: 'Could not open this cart line for editing.',
                })
                setShowPersistentCart(true)
                return
              }
              const focusServiceId =
                hydrated.focusServiceId ||
                service?.serviceId ||
                service?.service_id ||
                null
              const startStep =
                editor === 'professional'
                  ? 1
                  : editor === 'datetime' || editor === 'offer'
                    ? 2
                    : hydrated.startStep
              setBookingData((prev) => ({
                ...prev,
                ...hydrated.bookingPatch,
                editingCartItemId: item.id || item.cartItemId || null,
                cartEditFocusServiceId: focusServiceId,
                cartEditFocusDayNumber: hydrated.focusDayNumber || 1,
                cartEditFocusServiceIndex: hydrated.focusServiceIndex ?? 0,
                cartEditSingleService: true,
                cartEditFocus: editor,
                // Used so closing Change pro without save returns to cart.
                returnToPersistentCart: true,
              }))
              setServiceBookingStep(startStep)
              setShowServiceBooking(true)
            } catch (err) {
              setAlert({
                show: true,
                type: 'error',
                title: 'Edit failed',
                message: err?.message || 'Could not open cart item editor.',
              })
              setShowPersistentCart(true)
            }
          }}
        />

      </div>
      </CurrencyProvider>
      </BrandThemeProvider>
    </Router>
  )
}

export default App

