import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useSalon } from '../contexts/SalonContext'
import { useSolutionConfig } from '../contexts/SolutionConfigContext'
import Sidebar from './Sidebar'
import SalonBranchDropdown from './SalonBranchDropdown'
import { savePreferredSalon } from '../services/preferredSalonService'
import { resolveMediaUrl } from '../utils/mediaUrl'
import { apiUrl } from '../services/apiClient'
import { groupBookingsForDisplay } from './Dashboard/dashboardUtils'
import { clearStickyBookingCart } from '../utils/bookingCartUtils'
import {
  getCart,
  getCartItemCount,
  subscribeCartChanged,
} from '../services/cartService'

const Navigation = ({ 
  user, 
  appointments = [], 
  favorites = { specialists: [], services: [] }, 
  favoriteAppointments = [],
  onAuthClick, 
  onAccountClick,
  // Sidebar props
  sidebarProps = {},
  // Notifications
  unreadNotificationCount = 0,
  onNotificationsClick
}) => {
  const [mobileMenu, setMobileMenu] = useState(false)
  const [showUserMenu, setShowUserMenu] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarType, setSidebarType] = useState(null) // 'favorites', 'bookings', or 'notifications'
  const [activeSection, setActiveSection] = useState('home')
  const [cartItemCount, setCartItemCount] = useState(0)
  const userMenuRef = useRef(null)
  const navigate = useNavigate()
  const { signOut, profile } = useAuth()
  const { salons, selectedSalon, selectSalon, salonId } = useSalon()
  const { isEnabled, business } = useSolutionConfig()
  const showBranchSwitcher = salons.length > 1 && business?.branchMode !== 'single' && isEnabled('salon.multibranch')

  const refreshCartCount = useCallback(async () => {
    try {
      const cart = await getCart(salonId || selectedSalon?.id)
      setCartItemCount(getCartItemCount(cart))
    } catch {
      /* keep last known count */
    }
  }, [salonId, selectedSalon?.id])

  useEffect(() => {
    refreshCartCount()
    return subscribeCartChanged(() => {
      refreshCartCount()
    })
  }, [refreshCartCount])

  // Logo resolution: branch logo → HQ logo → text fallback
  const hqSalon = salons.find((s) => s.is_hq)
  const rawLogoUrl = selectedSalon?.logo_url || hqSalon?.logo_url || null
  const resolvedLogoUrl = resolveMediaUrl(rawLogoUrl, apiUrl())
  const [logoFailed, setLogoFailed] = useState(false)

  useEffect(() => {
    setLogoFailed(false)
  }, [resolvedLogoUrl])

  // Match My Bookings → Upcoming tab: group multi-day packages as one card each.
  const upcomingNavCount = useMemo(() => {
    const list = Array.isArray(appointments) ? appointments : []
    const upcoming = list.filter((apt) => {
      if (
        salonId &&
        (apt.salon_id || apt.salonId) &&
        (apt.salon_id || apt.salonId) !== salonId
      ) {
        return false
      }
      if (
        apt.status === 'completed' ||
        apt.status === 'cancelled' ||
        apt.status === 'canceled' ||
        apt.status === 'no_show' ||
        apt.status === 'missed'
      ) {
        return false
      }
      return (
        apt.status === 'upcoming' ||
        apt.status === 'confirmed' ||
        apt.status === 'pending'
      )
    })
    return groupBookingsForDisplay(upcoming, list).length
  }, [appointments, salonId])

  const location = useLocation()

  const rawProfileImageUrl =
    profile?.profile_image_url ||
    user?.user_metadata?.avatar_url ||
    user?.user_metadata?.picture ||
    null
  const profileImageUrl = resolveMediaUrl(rawProfileImageUrl, apiUrl())
  const [avatarFailed, setAvatarFailed] = useState(false)

  useEffect(() => {
    setAvatarFailed(false)
  }, [profileImageUrl])

  const isResetPasswordRoute =
    location.pathname === '/reset-password' || location.pathname === '/resetpassword'
  const isVerifyResetCodeRoute = location.pathname === '/verify-reset-code'
  const isRecoveryAuthRoute = isResetPasswordRoute || isVerifyResetCodeRoute
  // Recovery flow creates a temporary session — don't show logged-in UI until password is changed
  const showAuthenticatedNav = user && !isRecoveryAuthRoute

  const clearServicesSelection = () => {
    clearStickyBookingCart()
  }

  const handleBranchSelect = (next) => {
    clearServicesSelection()
    selectSalon(next)
    // Persist as preferred branch so it stays consistent if localStorage is cleared
    if (user?.id && next?.id) {
      void savePreferredSalon(next.id)
    }
    // Deals/packages are salon-specific — leave offer pages so we don't show "not found"
    try {
      const path = window.location?.pathname || ''
      if (path.startsWith('/offers')) {
        navigate('/', { replace: true })
      }
    } catch (_) {
      /* ignore */
    }
  }

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        console.log('Clicked outside, closing dropdown')
        setShowUserMenu(false)
      }
    }

    if (showUserMenu) {
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [showUserMenu])

  useEffect(() => {
    const openBookingsSidebar = () => {
      setSidebarType('bookings')
      setSidebarOpen(true)
    }
    const openFavoritesSidebar = () => {
      setSidebarType('favorites')
      setSidebarOpen(true)
    }
    const openSupportFromNotification = () => {
      setSidebarOpen(false)
      setShowUserMenu(false)
      navigate('/dashboard?tab=support')
    }
    const openProfileFromNotification = () => {
      setSidebarOpen(false)
      setShowUserMenu(false)
      navigate('/dashboard?tab=profile')
    }
    window.addEventListener('openBookingsSidebar', openBookingsSidebar)
    window.addEventListener('openFavoritesSidebar', openFavoritesSidebar)
    window.addEventListener('openSupportFromNotification', openSupportFromNotification)
    window.addEventListener('openProfileFromNotification', openProfileFromNotification)
    return () => {
      window.removeEventListener('openBookingsSidebar', openBookingsSidebar)
      window.removeEventListener('openFavoritesSidebar', openFavoritesSidebar)
      window.removeEventListener('openSupportFromNotification', openSupportFromNotification)
      window.removeEventListener('openProfileFromNotification', openProfileFromNotification)
    }
  }, [navigate])

  const handleLogout = async () => {
    console.log('🚪 Logout button clicked in Navigation')
    
    // Force logout after 3 seconds no matter what
    const forceLogoutTimer = setTimeout(() => {
      console.log('⚠️ Force logout timeout - logging out anyway!')
      localStorage.clear()
      sessionStorage.clear()
      window.location.href = '/'
    }, 3000)
    
    try {
      console.log('🔄 Calling signOut...')
      const result = await signOut()
      console.log('📤 SignOut result:', result)
      
      // Clear localStorage
      console.log('🗑️ Clearing localStorage...')
      localStorage.clear()
      sessionStorage.clear()
      
      // Cancel force logout since we're doing it properly
      clearTimeout(forceLogoutTimer)
      
      console.log('🏠 Navigating to home...')
      // Navigate to home
      window.location.href = '/'
      
      console.log('✅ Logout complete')
    } catch (error) {
      console.error('❌ Error logging out:', error)
      // Cancel force logout timer
      clearTimeout(forceLogoutTimer)
      // Force logout anyway
      localStorage.clear()
      sessionStorage.clear()
      window.location.href = '/'
    }
  }

  const handleAccountClick = () => {
    // This function is not used anymore since we have dropdown
    // Keep it for backward compatibility
    if (user) {
      navigate('/dashboard')
    } else {
      onAuthClick()
    }
  }

  const scrollToHomeSection = (sectionId) => {
    // Home = page top (main). Other items scroll to their section under the fixed nav.
    if (sectionId === 'home') {
      window.scrollTo({ top: 0, left: 0, behavior: 'smooth' })
      return true
    }
    const el = document.getElementById(sectionId)
    if (!el) return false
    const navOffset = 80
    const top = el.getBoundingClientRect().top + window.scrollY - navOffset
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
    return true
  }

  const handleNavClick = (e, sectionId) => {
    e.preventDefault()
    const currentPath = window.location.pathname

    // Services opens a dedicated page (same as mobile All Services)
    if (sectionId === 'services') {
      setActiveSection('services')
      setMobileMenu(false)
      if (currentPath !== '/services') navigate('/services')
      else window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    // Professionals opens a dedicated page (same pattern as Services)
    if (sectionId === 'team') {
      setActiveSection('team')
      setMobileMenu(false)
      if (currentPath !== '/professionals') navigate('/professionals')
      else window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    // Home / About / Reviews → home page sections
    setActiveSection(sectionId)
    setMobileMenu(false)
    setShowUserMenu(false)

    const scrollNonce = Date.now()
    navigate('/', {
      replace: currentPath === '/',
      state: { scrollTo: sectionId, scrollNonce },
    })

    // Already on home: scroll immediately (and retry briefly if paint lags)
    if (currentPath === '/') {
      if (scrollToHomeSection(sectionId)) return
      let tries = 0
      const tick = () => {
        if (scrollToHomeSection(sectionId) || tries >= 20) return
        tries += 1
        window.setTimeout(tick, 50)
      }
      window.setTimeout(tick, 50)
    }
  }

  // Track active section based on scroll position (only on home page)
  useEffect(() => {
    const handleScroll = () => {
      if (window.location.pathname !== '/') {
        // Don't highlight sections on non-home routes
        return
      }

      // Use requestAnimationFrame to batch layout reads and avoid forced reflows
      requestAnimationFrame(() => {
        const sectionIds = ['home', 'services', 'team', 'about', 'reviews']
        
        // Batch all layout reads together to avoid forced reflows
        const scrollY = window.scrollY || window.pageYOffset
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight

        let bestSection = 'home'
        let bestScore = Number.POSITIVE_INFINITY

        // Collect all elements first, then read their layout properties together
        const elements = sectionIds.map(id => ({
          id,
          el: document.getElementById(id)
        })).filter(item => item.el !== null)

        // Batch all getBoundingClientRect calls
        const rects = elements.map(item => ({
          ...item,
          rect: item.el.getBoundingClientRect()
        }))

        // Now process all rects together
        rects.forEach(({ id, rect }) => {
          // Compute distance of section's top from top of viewport, adjusted by navbar height (~80px)
          const sectionTop = rect.top + scrollY
          const offsetTop = sectionTop - 80
          const distance = Math.abs(scrollY - offsetTop)

          // Also consider if section is currently within viewport
          const inView = rect.top < viewportHeight * 0.6 && rect.bottom > viewportHeight * 0.2
          const score = inView ? distance * 0.5 : distance

          if (score < bestScore) {
            bestScore = score
            bestSection = id
          }
        })

        setActiveSection(bestSection)
      })
    }

    // Only run on home page
    if (window.location.pathname === '/') {
      handleScroll()
      window.addEventListener('scroll', handleScroll)
      window.addEventListener('resize', handleScroll)
    }

    return () => {
      window.removeEventListener('scroll', handleScroll)
      window.removeEventListener('resize', handleScroll)
    }
  }, [])

  const getNavItemClasses = (id) => {
    const path = window.location.pathname
    const isActive =
      id === 'services'
        ? path === '/services' || (path === '/' && activeSection === 'services')
        : id === 'team'
          ? path === '/professionals' || (path === '/' && activeSection === 'team')
          : activeSection === id && path === '/'
    return [
      'px-2.5 xl:px-3.5 py-1.5 xl:py-2 rounded-full text-xs xl:text-sm font-medium cursor-pointer relative group transition-all duration-200 whitespace-nowrap',
      isActive
        ? 'text-primary bg-white shadow-sm'
        : 'text-gray-700 hover:text-primary hover:bg-white'
    ].join(' ')
  }

  const accountDisplayName =
    profile?.first_name || user?.user_metadata?.first_name || 'Account'

  return (
    <>
    <nav
      className="backdrop-blur-md shadow-lg border-b border-slate-200/60 fixed w-full top-0 z-50"
      style={{ backgroundColor: 'color-mix(in srgb, var(--page-bg, #F5F8FF) 95%, transparent)' }}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-3 h-16 sm:h-20 w-full min-w-0">
          {/* Left: brand + branch */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 lg:flex-none lg:max-w-[46%] xl:max-w-[42%]">
            <Link
              to="/"
              onClick={(e) => {
                // Keep services/professionals draft; if already on home, scroll to top.
                setMobileMenu(false)
                setShowUserMenu(false)
                if (window.location.pathname === '/') {
                  e.preventDefault()
                  setActiveSection('home')
                  window.scrollTo({ top: 0, left: 0, behavior: 'smooth' })
                }
              }}
              className="flex items-center min-w-0 transition-opacity hover:opacity-90"
              title={selectedSalon?.name || business?.businessName || 'Salon'}
            >
              <div className="relative flex items-center min-w-0 max-w-full">
                {resolvedLogoUrl && !logoFailed ? (
                  <img 
                    src={resolvedLogoUrl}
                    alt={`${selectedSalon?.name || business?.businessName || 'Salon'} logo`} 
                    width="166"
                    height="48"
                    className="h-9 w-auto max-w-[140px] sm:max-w-[200px] sm:h-11 object-contain"
                    onError={() => setLogoFailed(true)}
                  />
                ) : (
                  <div className="min-h-9 sm:min-h-11 flex items-center font-black tracking-tight text-sm sm:text-base lg:text-lg xl:text-xl text-primary leading-tight max-w-[11rem] sm:max-w-[16rem] lg:max-w-[18rem] xl:max-w-[22rem] whitespace-normal break-words">
                    {selectedSalon?.name || business?.businessName || 'Salon'}
                  </div>
                )}
              </div>
            </Link>
            {showBranchSwitcher && (
              <SalonBranchDropdown
                className="hidden md:block shrink-0"
                salons={salons}
                selectedSalon={selectedSalon}
                onSelect={handleBranchSelect}
              />
            )}
          </div>
          
          {/* Center links — desktop only (lg+) */}
          {!isRecoveryAuthRoute && (
          <div className="hidden lg:flex flex-1 justify-center min-w-0 px-2">
            <div className="flex items-center gap-0.5 xl:gap-1 bg-gray-50/80 rounded-full px-1.5 xl:px-2 py-1 backdrop-blur-sm max-w-full">
              <a 
                href="#home" 
                onClick={(e) => handleNavClick(e, 'home')} 
                className={getNavItemClasses('home')}
              >
                <span className="relative z-10">Home</span>
                <span
                  className={[
                    'absolute inset-0 bg-gradient-to-r from-purple-100 to-pink-100 rounded-full transition-opacity duration-200',
                    activeSection === 'home' && window.location.pathname === '/'
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100'
                  ].join(' ')}
                ></span>
              </a>
              <a 
                href="/services" 
                onClick={(e) => handleNavClick(e, 'services')} 
                className={getNavItemClasses('services')}
              >
                <span className="relative z-10">Services</span>
                <span
                  className={[
                    'absolute inset-0 bg-gradient-to-r from-purple-100 to-pink-100 rounded-full transition-opacity duration-200',
                    window.location.pathname === '/services' || (activeSection === 'services' && window.location.pathname === '/')
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100'
                  ].join(' ')}
                ></span>
              </a>
              <a 
                href="/professionals" 
                onClick={(e) => handleNavClick(e, 'team')} 
                className={getNavItemClasses('team')}
              >
                <span className="relative z-10">Professionals</span>
                <span
                  className={[
                    'absolute inset-0 bg-gradient-to-r from-purple-100 to-pink-100 rounded-full transition-opacity duration-200',
                    window.location.pathname === '/professionals' || (activeSection === 'team' && window.location.pathname === '/')
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100'
                  ].join(' ')}
                ></span>
              </a>
              <a 
                href="#about" 
                onClick={(e) => handleNavClick(e, 'about')} 
                className={getNavItemClasses('about')}
              >
                <span className="relative z-10">About</span>
                <span
                  className={[
                    'absolute inset-0 bg-gradient-to-r from-purple-100 to-pink-100 rounded-full transition-opacity duration-200',
                    activeSection === 'about' && window.location.pathname === '/'
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100'
                  ].join(' ')}
                ></span>
              </a>
              {isEnabled('salon.reviews') ? (
              <a 
                href="#reviews" 
                onClick={(e) => handleNavClick(e, 'reviews')} 
                className={getNavItemClasses('reviews')}
              >
                <span className="relative z-10">Reviews</span>
                <span
                  className={[
                    'absolute inset-0 bg-gradient-to-r from-purple-100 to-pink-100 rounded-full transition-opacity duration-200',
                    activeSection === 'reviews' && window.location.pathname === '/'
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100'
                  ].join(' ')}
                ></span>
              </a>
              ) : null}
            </div>
          </div>
          )}

          {/* Right actions */}
          <div className={`hidden lg:flex shrink-0 items-center gap-1.5 xl:gap-2 ${isRecoveryAuthRoute ? 'ml-auto' : ''}`}>
            {isRecoveryAuthRoute ? (
              <span className="text-sm text-gray-500 font-medium px-2">Password Reset</span>
            ) : showAuthenticatedNav ? (
              <>
                {/* Persistent booking cart */}
                {isEnabled('salon.cart') ? (
                <button
                  type="button"
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent('openPersistentCart'))
                  }}
                  className="relative p-2 rounded-lg text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition"
                  title="Cart"
                  aria-label={
                    cartItemCount > 0
                      ? `Open cart, ${cartItemCount} items`
                      : 'Open cart'
                  }
                >
                  <i className="fas fa-shopping-bag text-lg" />
                  {cartItemCount > 0 ? (
                    <span className="absolute -top-1 -right-1 !bg-red-600 !text-white text-xs font-bold rounded-full min-w-[1.25rem] h-5 flex items-center justify-center shadow-md px-1 leading-none">
                      {cartItemCount > 99 ? '99+' : cartItemCount}
                    </span>
                  ) : null}
                </button>
                ) : null}

                {/* Favorites Icon Button */}
                {isEnabled('salon.favorites') ? (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarType('favorites')
                    setSidebarOpen(true)
                    window.dispatchEvent(new CustomEvent('refreshFavorites'))
                  }}
                  className="relative w-9 h-9 xl:w-10 xl:h-10 flex items-center justify-center bg-white rounded-full hover:bg-gray-50 transition-all duration-200 shadow-md hover:shadow-lg transform hover:scale-110 active:scale-95 border border-gray-200"
                  title="Favorites"
                >
                  <i className="fas fa-heart text-primary text-base xl:text-lg"></i>
                  {((favorites?.specialists?.length > 0 || favorites?.services?.length > 0) || (favoriteAppointments && favoriteAppointments.length > 0)) && (
                    <span className="absolute -top-1 -right-1 !bg-red-600 !text-white text-xs font-bold rounded-full min-w-[1.25rem] h-5 flex items-center justify-center shadow-md px-1 leading-none">
                      {(favorites?.specialists?.length || 0) + (favorites?.services?.length || 0) + (favoriteAppointments?.length || 0)}
                    </span>
                  )}
                </button>
                ) : null}

                {/* Notifications Icon Button */}
                {isEnabled('salon.notifications') ? (
                <button
                  type="button"
                  onClick={() => {
                    if (onNotificationsClick) {
                      onNotificationsClick()
                    } else if (user) {
                      setSidebarType('notifications')
                      setSidebarOpen(true)
                    } else if (onAuthClick) {
                      onAuthClick()
                    }
                  }}
                  className="relative w-9 h-9 xl:w-10 xl:h-10 flex items-center justify-center bg-white rounded-full hover:bg-gray-50 transition-all duration-200 shadow-md hover:shadow-lg transform hover:scale-110 active:scale-95 border border-gray-200"
                  title="Notifications"
                >
                  <i className="fas fa-bell text-primary text-base xl:text-lg"></i>
                  {unreadNotificationCount > 0 && (
                    <span className="absolute -top-1 -right-1 !bg-red-600 !text-white text-xs font-bold rounded-full min-w-[1.25rem] h-5 flex items-center justify-center shadow-md px-1 leading-none">
                      {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
                    </span>
                  )}
                </button>
                ) : null}
                
                {/* Bookings Icon Button */}
                <button
                  type="button"
                  onClick={() => {
                    setSidebarType('bookings')
                    setSidebarOpen(true)
                  }}
                  className="relative w-9 h-9 xl:w-10 xl:h-10 flex items-center justify-center bg-white rounded-full hover:bg-gray-50 transition-all duration-200 shadow-md hover:shadow-lg transform hover:scale-110 active:scale-95 border border-gray-200"
                  title="My Bookings"
                >
                  <i className="fas fa-calendar-check text-primary text-base xl:text-lg"></i>
                  {upcomingNavCount > 0 ? (
                    <span className="absolute -top-1 -right-1 !bg-red-600 !text-white text-xs font-bold rounded-full min-w-[1.25rem] h-5 flex items-center justify-center shadow-md px-1 leading-none">
                      {upcomingNavCount}
                    </span>
                  ) : null}
                </button>
                
                {/* User Dropdown Button */}
                <div className="relative shrink-0" ref={userMenuRef}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    console.log('Dropdown clicked! Current state:', showUserMenu)
                    setShowUserMenu(!showUserMenu)
                  }}
                  className="brand-btn flex items-center max-w-[9.5rem] xl:max-w-[12rem] bg-gradient-to-r from-gray-900 to-gray-800 text-white pl-1.5 pr-2.5 xl:pl-2 xl:pr-3 py-1.5 xl:py-2 rounded-full hover:from-gray-800 hover:to-gray-700 transition-all duration-200 text-sm cursor-pointer shadow-lg hover:shadow-xl transform hover:scale-105 active:scale-95"
                >
                  {profileImageUrl && !avatarFailed ? (
                    <img 
                      src={profileImageUrl} 
                      alt="Profile" 
                      className="w-7 h-7 rounded-full mr-1.5 object-cover border-2 border-white/50 ring-2 ring-purple-500/30 shrink-0"
                      onError={() => setAvatarFailed(true)}
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-full mr-1.5 bg-gradient-to-br from-purple-400 to-pink-400 flex items-center justify-center shrink-0">
                      <i className="fas fa-user text-xs text-white"></i>
                    </div>
                  )}
                  <span className="font-medium truncate">{accountDisplayName}</span>
                  <i className={`fas fa-chevron-down ml-1.5 text-xs shrink-0 transition-transform duration-300 ${showUserMenu ? 'rotate-180' : ''}`}></i>
                </button>
                
                {showUserMenu && (
                  <div className="absolute right-0 mt-3 w-56 bg-white/95 backdrop-blur-md rounded-xl shadow-2xl border border-gray-200/50 py-2 z-[100] animate-slideDown overflow-hidden">
                    <div className="px-2">
                      <button
                        type="button"
                        onClick={() => {
                          console.log('Dashboard clicked')
                          navigate('/dashboard')
                          setShowUserMenu(false)
                        }}
                        className="w-full text-left px-4 py-3 text-gray-700 hover:bg-gradient-to-r hover:from-purple-50 hover:to-pink-50 transition-all duration-200 flex items-center rounded-lg group"
                      >
                        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-100 to-pink-100 flex items-center justify-center mr-3 group-hover:scale-110 transition-transform">
                          <i className="fas fa-th-large text-primary text-sm"></i>
                        </div>
                        <span className="font-medium">Dashboard</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          console.log('Settings clicked')
                          navigate('/dashboard?tab=settings')
                          setShowUserMenu(false)
                        }}
                        className="w-full text-left px-4 py-3 text-gray-700 hover:bg-gradient-to-r hover:from-purple-50 hover:to-pink-50 transition-all duration-200 flex items-center rounded-lg group"
                      >
                        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-100 to-pink-100 flex items-center justify-center mr-3 group-hover:scale-110 transition-transform">
                          <i className="fas fa-cog text-primary text-sm"></i>
                        </div>
                        <span className="font-medium">Settings</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigate('/dashboard?tab=support&compose=1')
                          setShowUserMenu(false)
                        }}
                        className="w-full text-left px-4 py-3 text-gray-700 hover:bg-gradient-to-r hover:from-purple-50 hover:to-pink-50 transition-all duration-200 flex items-center rounded-lg group"
                      >
                        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-100 to-pink-100 flex items-center justify-center mr-3 group-hover:scale-110 transition-transform">
                          <i className="fas fa-headset text-primary text-sm"></i>
                        </div>
                        <span className="font-medium">Support</span>
                      </button>
                    </div>
                    <div className="border-t border-gray-200 my-2"></div>
                    <div className="px-2">
                      <button
                        type="button"
                        onClick={() => {
                          console.log('Logout clicked')
                          handleLogout()
                        }}
                        className="w-full text-left px-4 py-3 text-red-600 hover:bg-gradient-to-r hover:from-red-50 hover:to-pink-50 transition-all duration-200 flex items-center rounded-lg group font-medium"
                      >
                        <div className="w-8 h-8 rounded-lg bg-red-100 flex items-center justify-center mr-3 group-hover:scale-110 transition-transform">
                          <i className="fas fa-sign-out-alt text-red-600 text-sm"></i>
                        </div>
                        <span>Logout</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
              </>
            ) : (
            <button 
                type="button"
                onClick={onAuthClick}
              className="brand-btn bg-gradient-to-r from-gray-900 to-gray-800 text-white px-5 lg:px-7 py-2.5 rounded-full hover:from-gray-800 hover:to-gray-700 transition-all duration-200 text-sm lg:text-base font-medium shadow-lg hover:shadow-xl transform hover:scale-105 active:scale-95"
            >
              <i className="fas fa-user mr-2"></i>
                <span>Sign In</span>
            </button>
            )}
          </div>
          
          {/* Mobile / tablet menu button — hidden on password reset page */}
          {!isRecoveryAuthRoute && (
          <button 
            onClick={() => setMobileMenu(!mobileMenu)} 
            className="lg:hidden text-gray-700 shrink-0 w-10 h-10 flex items-center justify-center rounded-lg hover:bg-gray-100 transition-all duration-200 hover:scale-110 active:scale-95"
            aria-label={mobileMenu ? 'Close menu' : 'Open menu'}
          >
            <i className={`fas ${mobileMenu ? 'fa-times' : 'fa-bars'} text-xl transition-transform duration-300`}></i>
          </button>
          )}
          {isRecoveryAuthRoute && (
            <span className="lg:hidden shrink-0 text-sm text-gray-500 font-medium">Password Reset</span>
          )}
        </div>
        
        {/* Mobile / tablet Menu */}
        {!isRecoveryAuthRoute && mobileMenu && (
          <div className="lg:hidden pb-4 pt-2 animate-slideDown border-t border-gray-100">
            {showBranchSwitcher && (
              <div className="px-1 py-3 border-b border-gray-100">
                <SalonBranchDropdown
                  className="w-full"
                  size="sm"
                  salons={salons}
                  selectedSalon={selectedSalon}
                  onSelect={(next) => {
                    handleBranchSelect(next)
                    setMobileMenu(false)
                  }}
                />
              </div>
            )}
            <div className="space-y-1">
              <a 
                href="#home" 
                onClick={(e) => handleNavClick(e, 'home')} 
                className="block px-4 py-3 text-gray-700 hover:text-primary hover:bg-gradient-to-r hover:from-purple-50 hover:to-pink-50 transition-all duration-200 cursor-pointer rounded-lg font-medium"
              >
                <i className="fas fa-home mr-3 text-primary"></i>Home
              </a>
              <a 
                href="/services" 
                onClick={(e) => handleNavClick(e, 'services')} 
                className="block px-4 py-3 text-gray-700 hover:text-primary hover:bg-gradient-to-r hover:from-purple-50 hover:to-pink-50 transition-all duration-200 cursor-pointer rounded-lg font-medium"
              >
                <i className="fas fa-spa mr-3 text-primary"></i>Services
              </a>
              <a 
                href="/professionals" 
                onClick={(e) => handleNavClick(e, 'team')} 
                className="block px-4 py-3 text-gray-700 hover:text-primary hover:bg-gradient-to-r hover:from-purple-50 hover:to-pink-50 transition-all duration-200 cursor-pointer rounded-lg font-medium"
              >
                <i className="fas fa-users mr-3 text-primary"></i>Professionals
              </a>
              <a 
                href="#about" 
                onClick={(e) => handleNavClick(e, 'about')} 
                className="block px-4 py-3 text-gray-700 hover:text-primary hover:bg-gradient-to-r hover:from-purple-50 hover:to-pink-50 transition-all duration-200 cursor-pointer rounded-lg font-medium"
              >
                <i className="fas fa-info-circle mr-3 text-primary"></i>About
              </a>
              {isEnabled('salon.reviews') ? (
              <a 
                href="#reviews" 
                onClick={(e) => handleNavClick(e, 'reviews')} 
                className="block px-4 py-3 text-gray-700 hover:text-primary hover:bg-gradient-to-r hover:from-purple-50 hover:to-pink-50 transition-all duration-200 cursor-pointer rounded-lg font-medium"
              >
                <i className="fas fa-star mr-3 text-primary"></i>Reviews
              </a>
              ) : null}
            </div>
            
            <div className="mt-4 pt-4 border-t border-gray-200">
              {isRecoveryAuthRoute ? (
                <p className="text-center text-sm text-gray-500 font-medium py-2">Password Reset</p>
              ) : showAuthenticatedNav ? (
                <>
                  {isEnabled('salon.cart') ? (
                  <button
                    type="button"
                    onClick={() => {
                      window.dispatchEvent(new CustomEvent('openPersistentCart'))
                      setMobileMenu(false)
                    }}
                    className="relative w-full flex items-center justify-center bg-white border border-gray-200 text-primary px-4 py-3 rounded-lg hover:bg-gray-50 transition-all duration-200 font-medium shadow-md hover:shadow-lg mb-2"
                  >
                    <i className="fas fa-shopping-bag mr-2" />
                    <span>Cart</span>
                    {cartItemCount > 0 ? (
                      <span className="ml-2 !bg-red-600 !text-white text-xs font-bold rounded-full px-2 py-0.5 leading-none">
                        {cartItemCount > 99 ? '99+' : cartItemCount}
                      </span>
                    ) : null}
                  </button>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    {isEnabled('salon.favorites') ? (
                    <button 
                      onClick={() => {
                        setSidebarType('favorites')
                        setSidebarOpen(true)
                        setMobileMenu(false)
                      }}
                      className="relative flex items-center justify-center bg-white border border-gray-200 text-primary px-4 py-3 rounded-lg hover:bg-gray-50 transition-all duration-200 font-medium shadow-md hover:shadow-lg"
                    >
                      <i className="fas fa-heart mr-2"></i>
                      <span>Favorites</span>
                      {((favorites?.specialists?.length > 0 || favorites?.services?.length > 0) || (favoriteAppointments && favoriteAppointments.length > 0)) && (
                        <span className="ml-2 !bg-red-600 !text-white text-xs font-bold rounded-full px-2 py-0.5 leading-none">
                          {(favorites?.specialists?.length || 0) + (favorites?.services?.length || 0) + (favoriteAppointments?.length || 0)}
                        </span>
                      )}
                    </button>
                    ) : null}
                    <button 
                      onClick={() => {
                        setSidebarType('bookings')
                        setSidebarOpen(true)
                        setMobileMenu(false)
                      }}
                      className="relative flex items-center justify-center bg-white border border-gray-200 text-primary px-4 py-3 rounded-lg hover:bg-gray-50 transition-all duration-200 font-medium shadow-md hover:shadow-lg"
                    >
                      <i className="fas fa-calendar-check mr-2"></i>
                      <span>Bookings</span>
                      {upcomingNavCount > 0 && (
                        <span className="ml-2 !bg-red-600 !text-white text-xs font-bold rounded-full px-2 py-0.5 leading-none">
                          {upcomingNavCount}
                        </span>
                      )}
                    </button>
                  </div>
                  {isEnabled('salon.notifications') ? (
                  <button
                    onClick={() => {
                      setSidebarType('notifications')
                      setSidebarOpen(true)
                      setMobileMenu(false)
                    }}
                    className="relative w-full flex items-center justify-center bg-white border border-gray-200 text-primary px-4 py-3 rounded-lg hover:bg-gray-50 transition-all duration-200 font-medium shadow-md hover:shadow-lg mb-2"
                  >
                    <i className="fas fa-bell mr-2"></i>
                    <span>Notifications</span>
                    {unreadNotificationCount > 0 && (
                      <span className="ml-2 !bg-red-600 !text-white text-xs font-bold rounded-full px-2 py-0.5 leading-none">
                        {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
                      </span>
                    )}
                  </button>
                  ) : null}
                  <button 
                    onClick={() => {
                      navigate('/dashboard')
                      setMobileMenu(false)
                    }}
                    className="brand-btn w-full bg-gradient-to-r from-gray-900 to-gray-800 text-white px-4 py-3 rounded-lg hover:from-gray-800 hover:to-gray-700 transition-all duration-200 text-left font-medium shadow-lg hover:shadow-xl transform hover:scale-[1.02] active:scale-95"
                  >
                    <i className="fas fa-th-large mr-2"></i>
                    <span>Dashboard</span>
                  </button>
                  <button 
                    onClick={() => {
                      navigate('/dashboard?tab=support&compose=1')
                      setMobileMenu(false)
                    }}
                    className="w-full mt-2 bg-white border border-gray-200 text-primary px-4 py-3 rounded-lg hover:bg-gray-50 transition-all duration-200 text-left font-medium shadow-md hover:shadow-lg"
                  >
                    <i className="fas fa-headset mr-2"></i>
                    <span>Support</span>
                  </button>
                  <button 
                    onClick={() => {
                      handleLogout()
                      setMobileMenu(false)
                    }}
                    className="w-full mt-2 bg-red-50 text-red-600 px-4 py-3 rounded-lg hover:bg-red-100 transition-all duration-200 text-left font-medium border border-red-200 hover:border-red-300"
                  >
                    <i className="fas fa-sign-out-alt mr-2"></i>
                    <span>Logout</span>
                  </button>
                </>
              ) : (
                <button 
                  onClick={() => {
                    onAuthClick()
                    setMobileMenu(false)
                  }}
                  className="brand-btn w-full bg-gradient-to-r from-gray-900 to-gray-800 text-white px-4 py-3 rounded-lg hover:from-gray-800 hover:to-gray-700 transition-all duration-200 font-medium shadow-lg hover:shadow-xl transform hover:scale-[1.02] active:scale-95"
                >
                  <i className="fas fa-user mr-2"></i>
                  <span>Sign In</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </nav>
    
    {/* Sidebar — same on home and dashboard so the navbar stays identical */}
    {showAuthenticatedNav && sidebarProps && Object.keys(sidebarProps).length > 0 && (
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => {
          setSidebarOpen(false)
          setSidebarType(null)
        }}
        type={sidebarType}
        {...sidebarProps}
      />
    )}
  </>
  )
}

export default Navigation

