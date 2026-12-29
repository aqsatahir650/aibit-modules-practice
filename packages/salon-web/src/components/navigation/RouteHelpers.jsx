import React, { useState, useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { getWebAuthState } from '../../services/authService'
import PreparingWebsite from '../PreparingWebsite'

// Loading component for Suspense fallback
export const LoadingFallback = () => (
  <PreparingWebsite message="Loading page…" />
)

// After login/OAuth, return to the deals package page when booking was started there.
export const getPostAuthRedirectPath = () => {
  try {
    const path = sessionStorage.getItem('dealBookingReturnPath')
    if (path && path.startsWith('/offers')) return path
  } catch (_) {
    // no-op
  }
  return '/'
}

// OAuth is handled by authService / Google Identity; this route just resumes API auth.
export const AuthCallback = () => {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [isRedirecting, setIsRedirecting] = useState(false)
  
  useEffect(() => {
    if (user && !isRedirecting) {
      setIsRedirecting(true)
      navigate(getPostAuthRedirectPath(), { replace: true })
    }
  }, [user, navigate, isRedirecting])
  
  useEffect(() => {
    const handleCallback = async () => {
      if (isRedirecting) return

      const hash = window.location.hash
      if (hash.includes('type=recovery')) {
        navigate(`/reset-password${hash}`, { replace: true })
        return
      }

      const state = await getWebAuthState()
      setIsRedirecting(true)
      if (state.isAuthenticated) {
        navigate(getPostAuthRedirectPath(), { replace: true })
        return
      }
      setTimeout(() => navigate(getPostAuthRedirectPath(), { replace: true }), 500)
    }
    
    handleCallback()
  }, [navigate, isRedirecting])
  
  // Show loading state while processing (but redirect immediately if user exists)
  if (isRedirecting || user) {
    return <PreparingWebsite message="Redirecting…" />
  }

  return <PreparingWebsite message="Completing sign in…" />
}

// Scroll to top component for route changes
export const ScrollToTopOnRouteChange = () => {
  const { pathname, state } = useLocation()
  const prevPathRef = useRef(null)

  useEffect(() => {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual'
    }

    const scrollFlag = sessionStorage.getItem('_scroll_to_top')
    if (scrollFlag === 'true') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      document.documentElement.scrollTop = 0
      document.body.scrollTop = 0
      setTimeout(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
        document.documentElement.scrollTop = 0
        document.body.scrollTop = 0
      }, 10)
      sessionStorage.removeItem('_scroll_to_top')
    }

    if (pathname !== '/') {
      sessionStorage.setItem('_react_router_nav', 'true')
    }

    const prevPath = prevPathRef.current
    if (prevPath == null) {
      prevPathRef.current = pathname
      return
    }
    prevPathRef.current = pathname
    if (prevPath === pathname) return
    // Navigating to a home section (Professionals / About / Reviews) — do not jump to top
    if (state?.scrollTo) return

    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    document.documentElement.scrollTop = 0
    document.body.scrollTop = 0
  }, [pathname, state?.scrollTo])
  
  return null
}

/** Keeps deal booking on the package/deals URL instead of home. */
export const DealBookingLocationGuard = () => {
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    const goToDealPath = () => {
      try {
        const path = sessionStorage.getItem('dealBookingReturnPath')
        if (!path || !path.startsWith('/offers')) return
        const pathnameOnly = path.split('?')[0]
        if (location.pathname !== pathnameOnly) {
          navigate(path, { replace: true })
        }
      } catch (_) {
        // no-op
      }
    }
    window.addEventListener('ensureDealBookingPath', goToDealPath)
    return () => window.removeEventListener('ensureDealBookingPath', goToDealPath)
  }, [navigate, location.pathname])

  // Once we're back on the deals page with a pending offer, resume booking.
  useEffect(() => {
    try {
      const returnPath = sessionStorage.getItem('dealBookingReturnPath')
      if (!returnPath || !returnPath.startsWith('/offers')) return
      if (location.pathname !== returnPath.split('?')[0]) return
      const raw = sessionStorage.getItem('pendingBookOffer')
      if (!raw) return
      sessionStorage.removeItem('pendingBookOffer')
      window.dispatchEvent(new CustomEvent('bookPackageOffer', { detail: JSON.parse(raw) }))
    } catch (_) {
      // no-op
    }
  }, [location.pathname])

  return null
}

export const AppNavigateListener = () => {
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    const onNavigate = (event) => {
      const to = event?.detail?.to
      if (typeof to === 'string' && to) navigate(to)
    }
    window.addEventListener('app:navigate', onNavigate)
    return () => window.removeEventListener('app:navigate', onNavigate)
  }, [navigate])

  // After verify-email / reset-password, SPA navigate to "/" must still open login
  useEffect(() => {
    if (sessionStorage.getItem('open_login_after_reset') !== 'true') return
    sessionStorage.removeItem('open_login_after_reset')
    const message = sessionStorage.getItem('auth_success_message')
    if (message) sessionStorage.removeItem('auth_success_message')
    window.dispatchEvent(
      new CustomEvent('requireLogin', {
        detail: { message: message || '' },
      }),
    )
  }, [location.pathname])

  return null
}
